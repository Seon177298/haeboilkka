// 명소에서 보이는 고층 건물·탑·등대의 윤곽을 data/s/<id>.json 으로 만든다. 자료: OpenStreetMap (ODbL)
// 층수나 높이가 적힌 것만 쓴다. 명소를 추가했을 때만 실행한다.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { nodeDem } from './dem-node.mjs';
import { Dem, skyline as ridge, unpackHorizon } from '../js/horizon.js';
import { SKY_N } from '../js/skyline.js';
const root = new URL('..', import.meta.url);
const R = Math.PI / 180, RAD = 6000;
await mkdir(new URL('data/s/', root), { recursive: true });
const spots = JSON.parse(await readFile(new URL('data/spots.json', root)));
const only = process.argv.slice(2);
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const SERVERS = ['https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass-api.de/api/interpreter'];
async function ask(q) {
  for (let i = 0; i < 6; i++) {
    try {
      const r = await fetch(SERVERS[i % 2], { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'sunrise-spot-builder/0.1' }, signal: AbortSignal.timeout(60000) });
      if (r.ok) return (await r.json()).elements;
    } catch {}
    await wait(4000 * (i + 1));
  }
  throw new Error('Overpass 응답 없음');
}
// 광안대교. 앵커리지와 주탑(105m)의 위치는 OpenStreetMap, 상판 높이(30~40m)와 케이블 처짐은 어림값이다.
// 칸마다 [칸, 상판 위, 상판 아래, 케이블 높이각×100]
function gwangan(s, eye) {
  const P = [[35.13720, 129.11950], [35.14252, 129.12534], [35.14388, 129.12667], [35.14742, 129.13009], [35.14886, 129.13143], [35.1598, 129.1351]];
  const kx = 111320 * Math.cos(s.lat * R), ky = 110940, out = new Map();
  for (let i = 0; i < P.length - 1; i++) for (let j = 0; j <= 3000; j++) {
    const u = j / 3000, x = (P[i][1] + (P[i + 1][1] - P[i][1]) * u - s.lon) * kx, y = (P[i][0] + (P[i + 1][0] - P[i][0]) * u - s.lat) * ky;
    const d = Math.hypot(x, y), a = (z) => Math.round((Math.atan2(z - (d * d * 0.87) / 12742000 - eye, d) / R) * 100);
    const cable = i === 1 ? 40 + 65 * u * u : i === 2 ? 45 + 60 * (2 * u - 1) ** 2 : i === 3 ? 40 + 65 * (1 - u) ** 2 : 0;
    out.set(Math.floor((((Math.atan2(x, y) / R + 360) % 360) / 360) * SKY_N), [a(40), a(30), cable ? a(cable) : -9900]);
  }
  return [...out].sort((a, b) => a[0] - b[0]).flat(2);
}
const dem = nodeDem();
for (const s of spots) {
  if (only.length && !only.includes(s.id)) continue;
  try {
    const a = `(around:${RAD},${s.lat},${s.lon})`;
    const el = await ask(`[out:json][timeout:50];(way[building]["building:levels"~"^([7-9]|[1-9][0-9]+)$"]${a};way[building][height]${a};nwr[man_made~"^(tower|lighthouse)$"]${a};);out geom tags;`);
    const h = unpackHorizon(JSON.parse(await readFile(new URL(`data/h/${s.id}.json`, root))));
    const list = [];
    for (const e of el) {
      const t = e.tags ?? {};
      const g = e.geometry ?? (e.lat ? [e] : e.members?.find((m) => m.geometry)?.geometry);
      const H = parseFloat(t.height) || parseFloat(t['building:levels']) * 3.1 || (t.man_made === 'lighthouse' ? 12 : 0);
      if (g && H >= 9 && H < 600) list.push([g, H]);
    }
    await dem.ensure(new Set(list.map(([g]) => Dem.key(g[0].lat, g[0].lon, 13))));
    const near = new Map(), far = new Map();
    const kx = 111320 * Math.cos(s.lat * R), ky = 110940;
    for (const [g, H] of list) {
      let p = g.map((q) => [(q.lon - s.lon) * kx, (q.lat - s.lat) * ky]);
      if (p.length < 3) { const [x, y] = p[0], w = 3; p = [[x - w, y - w], [x + w, y - w], [x + w, y + w], [x - w, y + w]]; }
      const d = Math.min(...p.map((q) => Math.hypot(...q)));
      if (d < 80) continue;
      const az = p.map((q) => Math.atan2(q[0], q[1]) / R);
      const c = az[0], rel = az.map((v) => ((v - c + 540) % 360) - 180);
      const base = Math.max(0, dem.at(g[0].lat, g[0].lon, 13));
      const top = Math.atan2(base + H - (d * d * 0.87) / 12742000 - h.eye, d) / R;
      const layer = d < 1800 ? near : far, step = 360 / SKY_N;
      for (let i = Math.floor((c + Math.min(...rel)) / step); i <= Math.floor((c + Math.max(...rel)) / step); i++) {
        const k = ((i % SKY_N) + SKY_N) % SKY_N;
        if (top <= ridge(h, k * step) - 0.02 && d > 3000) continue;
        if (!(layer.get(k)?.[0] >= top)) layer.set(k, [top, d]);
      }
    }
    // [시작 칸, 칸 수, 높이각×100, 거리(10m)] 로 줄여 적는다
    const pack = (m) => {
      const out = [];
      for (const k of [...m.keys()].sort((x, y) => x - y)) {
        const v = [Math.round(m.get(k)[0] * 100), Math.round(m.get(k)[1] / 10)], l = out.at(-1);
        if (l && l[0] + l[1] === k && l[2] === v[0] && l[3] === v[1]) l[1]++;
        else out.push([k, 1, ...v]);
      }
      return out.flat();
    };
    const o = { near: pack(near), far: pack(far) };
    if (s.id === 'gwangalli') o.bridge = gwangan(s, h.eye);
    await writeFile(new URL(`data/s/${s.id}.json`, root), JSON.stringify(o));
    console.log(s.name, `건물 ${list.length}`, `윤곽 ${o.near.length / 4 + o.far.length / 4}`);
  } catch (e) { console.log('실패', s.id, e.message); }
  await wait(1500);
}

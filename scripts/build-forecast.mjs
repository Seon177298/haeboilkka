// 명소 전체의 예보 요약을 data/forecast.json 으로 만든다. GitHub Actions가 6시간마다 실행한다.
import { readFile, writeFile } from 'node:fs/promises';
import { unpackHorizon } from '../js/horizon.js';
import { kstDate } from '../js/sun.js';
import { sightPoints, judge, judgeTime, parseEnsemble, ensembleUrl, groundUrl, groundAt } from '../js/forecast.js';
const root = new URL('..', import.meta.url);
const DAYS = 14;
// 무료 한도(분당 600)를 넘지 않도록 남은 양을 보고 기다린다
let cost = 0;
const get = async (u) => {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(u, { signal: AbortSignal.timeout(45000) });
      const j = await r.json();
      if (r.status === 429) { await wait(61000); throw new Error(j.reason); }
      if (!r.ok) throw new Error(j.reason ?? r.status);
      cost += Number(r.headers.get('x-ratelimit-cost') ?? 0);
      if (Number(r.headers.get('x-ratelimit-remaining') ?? 999) < 130) await wait(Math.min(61000, Math.max(0, Number(r.headers.get('x-ratelimit-reset')) * 1000 - Date.now()) + 1000));
      return Array.isArray(j) ? j : [j];
    } catch (e) {
      if (i >= 3) throw e;
      await wait(2000 * 2 ** i);
    }
  }
};
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

const spots = JSON.parse(await readFile(new URL('data/spots.json', root)));
const dates = Array.from({ length: DAYS }, (_, i) => kstDate(Date.now() + i * 86400e3));
const cell = (p) => p.map((x) => (Math.round(x * 4) / 4).toFixed(2)).join(',');
const rows = [];
const cells = { low: new Map(), mid: new Map() };
for (const s of spots) {
  const h = unpackHorizon(JSON.parse(await readFile(new URL(`data/h/${s.id}.json`, root))));
  for (const kind of ['rise', 'set']) {
    if (!s.for.includes(kind)) continue;
    // 2주 동안 해 방향 변화는 몇 도뿐이라 가운데 날짜의 시선 지점을 함께 쓴다
    const mid = sightPoints(s.lat, s.lon, h, dates[DAYS >> 1], kind);
    const days = dates.map((d) => sightPoints(s.lat, s.lon, h, d, kind)?.t ?? null);
    const row = { id: s.id, kind, low: cell(mid.low), mid: cell(mid.mid), days };
    cells.low.set(row.low); cells.mid.set(row.mid);
    rows.push(row);
  }
}
const ground = new Map();
const spotList = spots;
for (const ss of chunk(spotList, 12)) (await get(groundUrl(ss.map((s) => [s.lat, s.lon])))).forEach((j, i) => ground.set(ss[i].id, j));
for (const layer of ['low', 'mid'])
  for (const ks of chunk([...cells[layer].keys()], 8))
    (await get(ensembleUrl(ks.map((k) => k.split(',').map(Number)), layer))).forEach((j, i) => cells[layer].set(ks[i], parseEnsemble(j)));
const out = { made: Date.now(), dates, spots: {} };
for (const r of rows) {
  (out.spots[r.id] ??= {})[r.kind] = r.days.map((t) => {
    if (t == null) return null;
    const j = judge(cells.low.get(r.low), cells.mid.get(r.mid), judgeTime(t, r.kind));
    return { t: Math.round(t / 60000), ...(j && { v: [j.clear, j.part, j.hidden], c: j.cloud, b: j.by }), ...groundAt(ground.get(r.id), t) };
  });
}
const text = JSON.stringify(out);
await writeFile(new URL('data/forecast.json', root), text);
console.log(`지점 ${cells.low.size + cells.mid.size}곳, 호출 비용 ${cost | 0}, 파일 ${(text.length / 1024) | 0}KB`);
const k = dates.indexOf('2027-01-01');
if (k >= 0) for (const r of rows) { const x = out.spots[r.id][r.kind][k]; console.log(r.id.padEnd(12), r.kind, new Date(x.t * 60000 + 324e5).toISOString().slice(11, 16), JSON.stringify(x.v), '구름', JSON.stringify(x.c), x.temp + '℃', x.wind + 'm/s'); }

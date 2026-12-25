// 명소마다 지형 윤곽을 계산해 data/h/<id>.json 으로 저장한다. 명소를 추가하거나 좌표를 바꿨을 때만 실행한다.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { nodeDem } from './dem-node.mjs';
import { buildHorizon, packHorizon, skyline, destination, dip } from '../js/horizon.js';
import { sunEvents, sunPosition, hhmm } from '../js/sun.js';
const root = new URL('..', import.meta.url);
const spots = JSON.parse(await readFile(new URL('data/spots.json', root)));
await mkdir(new URL('data/h/', root), { recursive: true });
const dem = nodeDem();
const only = process.argv.slice(2);
for (const s of spots) {
  if (only.length && !only.includes(s.id)) continue;
  let { lat, lon } = s;
  if (s.summit) { // 정상은 좌표 오차가 커서 reach(기본 120)m 안의 가장 높은 곳에 선다
    await dem.ensure(new Set([0, 90, 180, 270].map((a) => dem.constructor.key(...destination(lat, lon, a, s.reach ?? 120), 13))));
    let best = -1;
    for (let r = 0; r <= (s.reach ?? 120); r += 20) for (let a = 0; a < 360; a += 30) {
      const p = destination(s.lat, s.lon, a, r), h = dem.at(p[0], p[1], 13);
      if (h > best) { best = h; [lat, lon] = p; }
    }
  }
  const h = await buildHorizon(dem, lat, lon, { near: s.near });
  await writeFile(new URL(`data/h/${s.id}.json`, root), JSON.stringify(packHorizon(h)));
  const d = '2027-01-01', cal = sunEvents(d, lat, lon), vis = sunEvents(d, lat, lon, (a) => skyline(h, a));
  const line = s.for.map((k) => `${k} 달력 ${hhmm(cal[k])} 실제 ${hhmm(vis[k])} 방위 ${sunPosition(cal[k], lat, lon).az.toFixed(0)} 지형 ${skyline(h, sunPosition(cal[k], lat, lon).az).toFixed(2)}° (수평선 ${(-dip(h.eye)).toFixed(2)})`).join(' / ');
  console.log(s.name, `눈높이 ${h.eye.toFixed(0)}m`, line);
}

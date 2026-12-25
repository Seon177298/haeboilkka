// 판정 기준 점검: 지난 예보로 낸 판정과 위성이 관측한 햇빛(직달일사)을 비교한다.
// 세계기상기구 일조 기준(직달일사 120W/m² 이상)을 "해가 났다"로 본다. 해가 아주 낮을 때는 위성값이 부정확해 일출 1~2시간 뒤 값을 쓴다.
import { readFile } from 'node:fs/promises';
import { unpackHorizon } from '../js/horizon.js';
import { sightPoints, transmit, CLEAR, PART } from '../js/forecast.js';
import { sunEvents, kstDate } from '../js/sun.js';
const root = new URL('..', import.meta.url);
const spots = JSON.parse(await readFile(new URL('data/spots.json', root)));
const pick = ['jeongdongjin', 'ganjeolgot', 'homigot', 'seongsan', 'naksan', 'hyangiram', 'haeundae', 'namsan', 'jirisan', 'waemok'];
const end = kstDate(Date.now() - 4 * 864e5), start = kstDate(Date.now() - 94 * 864e5);
// 동시 요청 제한을 지키려고 한 번에 두 개씩만 보낸다
let free = 2; const line = [];
const enter = () => (free ? (free--, null) : new Promise((ok) => line.push(ok)));
const leave = () => (line.length ? line.shift()() : free++);
const get = async (u) => { await enter(); try { return await ask(u); } finally { leave(); } };
const ask = async (u) => { const r = await fetch(u, { signal: AbortSignal.timeout(50000) }); const j = await r.json(); if (!r.ok) throw new Error(j.reason); return j.hourly; };
const q = (p, v, x = '') => `latitude=${p[0].toFixed(3)}&longitude=${p[1].toFixed(3)}&start_date=${start}&end_date=${end}&hourly=${v}&timeformat=unixtime${x}`;
const tab = { 또렷: [0, 0], '구름 사이': [0, 0], '안 보임': [0, 0] };
let miss = 0;
await Promise.all(pick.map(async (id) => {
  const s = spots.find((x) => x.id === id);
  const h = unpackHorizon(JSON.parse(await readFile(new URL(`data/h/${id}.json`, root))));
  const m = sightPoints(s.lat, s.lon, h, kstDate(Date.now() - 49 * 864e5), 'rise');
  const F = 'https://historical-forecast-api.open-meteo.com/v1/forecast?', X = '&models=ecmwf_ifs025';
  const [lo, mi, ob] = await Promise.all([get(F + q(m.low, 'cloud_cover_low,precipitation', X)), get(F + q(m.mid, 'cloud_cover_mid,cloud_cover_high', X)), get('https://satellite-api.open-meteo.com/v1/archive?' + q([s.lat, s.lon], 'direct_normal_irradiance'))]);
  for (let t = Date.parse(start); t <= Date.parse(end); t += 864e5) {
    const rise = sunEvents(kstDate(t), s.lat, s.lon).rise / 1000;
    const i = lo.time.findIndex((x) => x >= rise + 3600), k = ob.time.findIndex((x) => x >= rise + 7200);
    const o = ob.direct_normal_irradiance[k];
    if (i < 0 || k < 0 || o == null || lo.cloud_cover_low[i] == null || mi.cloud_cover_mid[i] == null) { miss++; continue; }
    const v = transmit(lo.cloud_cover_low[i], mi.cloud_cover_mid[i], mi.cloud_cover_high[i], (lo.precipitation[i] ?? 0) * 3);
    const c = tab[v >= CLEAR ? '또렷' : v >= PART ? '구름 사이' : '안 보임'];
    c[0]++; if (o >= 120) c[1]++;
  }
}));
console.log(`${start}~${end}, 명소 ${pick.length}곳, 빠진 날 ${miss}`);
for (const [k, [n, s]] of Object.entries(tab)) console.log(k, `${n}번 중 해가 난 날 ${s}번 (${n ? Math.round((s / n) * 100) : 0}%)`);

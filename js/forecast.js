// 51개 앙상블 예보(ECMWF)로 "그 방향 하늘에서 해가 보일지"를 센다. 브라우저와 Node에서 함께 쓴다.
import { sunEvents, apparentSun, kstMidnight, SUN_RADIUS } from './sun.js';
import { skyline, destination } from './horizon.js';

const R = Math.PI / 180;
const EARTH = 6371000;
export const MEMBERS = 51;
// 지점마다 필요한 값만 요청해 무료 한도를 아낀다
const VARS = { low: ['cloud_cover_low', 'precipitation'], mid: ['cloud_cover_mid', 'cloud_cover_high'] };

// 고도각 el(°)로 바라본 시선이 높이 h(m)에 닿는 수평 거리(m). 지구 곡률을 반영한다.
export function reach(el, h, eye) {
  const t = Math.tan(el * R);
  const k = 1 / (2 * EARTH);
  return (-t + Math.sqrt(t * t + 4 * k * Math.max(h - eye, 50))) / (2 * k);
}

// 해가 지평선에서 2° 올라온(내려가기 전) 때를 기준으로 시선이 통과하는 지점들.
export function sightPoints(lat, lon, horizon, date, kind) {
  const ev = sunEvents(date, lat, lon, (a) => skyline(horizon, a));
  const t = ev[kind];
  if (t == null) return null;
  const az = apparentSun(t, lat, lon).az;
  const el = Math.max(skyline(horizon, az), 0) + 1.5;
  const at = (h) => destination(lat, lon, az, Math.min(120000, Math.max(3000, reach(el, h, horizon.eye))));
  return { t, az, low: at(1200), mid: at(4000) };
}

// 구름이 낀 비율 → 햇빛이 통과할 몫. 비스듬히 보면 구름 틈이 겹쳐 좁아지므로 낮은 구름은 1.5제곱.
export function transmit(low, mid, high, rain) {
  const v = (1 - low / 100) ** 1.5 * (1 - 0.75 * (mid / 100)) * (1 - 0.25 * (high / 100));
  return rain > 0.3 ? v * 0.2 : v; // 3시간 강수량(mm)
}
export const CLEAR = 0.6;
export const PART = 0.25;

const interp = (arr, i, u) => {
  const a = arr[i];
  const b = arr[i + 1] ?? a;
  return a == null ? null : a + ((b ?? a) - a) * u;
};

/** @param loc 저층/중층 지점의 앙상블 hourly 자료, t: 판정 시각(ms) */
export function judge(lowLoc, midLoc, t) {
  const times = lowLoc.time;
  let i = -1;
  while (i + 1 < times.length && times[i + 1] <= t) i++;
  if (i < 0 || i >= times.length - 1) return null;
  const u = (t - times[i]) / (times[i + 1] - times[i]);
  let clear = 0, part = 0, hidden = 0;
  const sum = [0, 0, 0];
  const by = [0, 1, 2].map(() => [0, 0, 0, 0]); // 결과별 평균 구름 (장면 그리기용)
  let n = 0;
  for (let m = 0; m < MEMBERS; m++) {
    const L = interp(lowLoc.low[m], i, u);
    const M = interp(midLoc.mid[m], i, u);
    const H = interp(midLoc.high[m], i, u);
    if (L == null || M == null || H == null) continue;
    const v = transmit(L, M, H, lowLoc.rain[m][i + 1] ?? 0);
    n++;
    const k = v >= CLEAR ? 0 : v >= PART ? 1 : 2;
    if (k === 0) clear++;
    else if (k === 1) part++;
    else hidden++;
    by[k][0] += L; by[k][1] += M; by[k][2] += H; by[k][3]++;
    sum[0] += L; sum[1] += M; sum[2] += H;
  }
  if (n < 30) return null;
  return { n, clear, part, hidden, cloud: sum.map((x) => Math.round(x / n)), by: by.map((b) => (b[3] ? b.slice(0, 3).map((x) => Math.round(x / b[3])) : null)) };
}
// 순위용 점수: 또렷이 보이는 예보 1점, 구름 사이로 보이는 예보 0.5점
export const score = (j) => (j ? (j.clear + j.part * 0.5) / j.n : -1);

export function parseEnsemble(j) {
  const h = j.hourly;
  const pick = (v) => h[v] && [h[v], ...Array.from({ length: MEMBERS - 1 }, (_, i) => h[`${v}_member${String(i + 1).padStart(2, '0')}`])];
  return { time: h.time.map((x) => x * 1000), low: pick('cloud_cover_low'), mid: pick('cloud_cover_mid'), high: pick('cloud_cover_high'), rain: pick('precipitation') };
}

export function ensembleUrl(points, layer, days = 15) {
  const q = new URLSearchParams({
    latitude: points.map((p) => p[0].toFixed(2)).join(','),
    longitude: points.map((p) => p[1].toFixed(2)).join(','),
    hourly: VARS[layer].join(','),
    models: 'ecmwf_ifs025',
    temporal_resolution: 'hourly_3',
    timeformat: 'unixtime',
    forecast_days: String(days),
    cell_selection: 'nearest',
  });
  return 'https://ensemble-api.open-meteo.com/v1/ensemble?' + q;
}

export function groundUrl(points, days = 15) {
  const q = new URLSearchParams({
    latitude: points.map((p) => p[0].toFixed(3)).join(','),
    longitude: points.map((p) => p[1].toFixed(3)).join(','),
    hourly: 'temperature_2m,apparent_temperature,wind_speed_10m,visibility',
    wind_speed_unit: 'ms',
    timeformat: 'unixtime',
    forecast_days: String(days),
  });
  return 'https://api.open-meteo.com/v1/forecast?' + q;
}
export function groundAt(j, t) {
  const h = j.hourly;
  const i = h.time.findIndex((x) => Math.abs(x * 1000 - t) <= 1800e3);
  if (i < 0 || h.temperature_2m[i] == null) return null;
  return {
    temp: Math.round(h.temperature_2m[i]),
    feels: Math.round(h.apparent_temperature[i]),
    wind: Math.round(h.wind_speed_10m[i]),
    vis: h.visibility[i] == null ? null : Math.round(h.visibility[i] / 1000),
  };
}
// 판정 기준 시각: 해가 막 보인 뒤(지기 전) 10분
export const judgeTime = (t, kind) => t + (kind === 'rise' ? 1 : -1) * 600e3;

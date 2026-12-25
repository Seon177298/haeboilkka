// 태양 위치 계산 (Meeus 저정밀식, 오차 약 0.01°). 각도는 모두 도(°), 방위각은 진북 기준 시계 방향.
const R = Math.PI / 180;
const mod = (x, n) => ((x % n) + n) % n;

export function sunPosition(ms, lat, lon) {
  const jd = ms / 86400000 + 2440587.5;
  const T = (jd + 69 / 86400 - 2451545) / 36525; // 역학시 보정 69초
  const L0 = 280.46646 + T * (36000.76983 + T * 0.0003032);
  const M = (357.52911 + T * (35999.05029 - T * 0.0001537)) * R;
  const C =
    (1.914602 - T * (0.004817 + T * 0.000014)) * Math.sin(M) +
    (0.019993 - T * 0.000101) * Math.sin(2 * M) +
    0.000289 * Math.sin(3 * M);
  const om = (125.04 - 1934.136 * T) * R;
  const lam = (L0 + C - 0.00569 - 0.00478 * Math.sin(om)) * R;
  const eps = (23.4392911 - 0.0130042 * T + 0.00256 * Math.cos(om)) * R;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
  const dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const gmst = 280.46061837 + 360.98564736629 * (jd - 2451545);
  const H = mod(gmst + lon - ra / R, 360) * R;
  const p = lat * R;
  const alt = Math.asin(Math.sin(p) * Math.sin(dec) + Math.cos(p) * Math.cos(dec) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(p) - Math.tan(dec) * Math.cos(p));
  return { alt: alt / R, az: mod(az / R + 180, 360) };
}

// 대기 굴절(°). 실제 고도를 넣으면 눈에 보이는 고도와의 차이를 준다 (Sæmundsson).
export function refraction(alt) {
  if (alt < -2) return 0.6 * Math.max(0, (alt + 5) / 3);
  return 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * R) / 60;
}

export const SUN_RADIUS = 0.2666;

export function apparentSun(ms, lat, lon) {
  const s = sunPosition(ms, lat, lon);
  return { alt: s.alt + refraction(s.alt), az: s.az };
}

// 한국 날짜(YYYY-MM-DD)의 자정(KST) → epoch ms
export const kstMidnight = (d) => Date.parse(d + 'T00:00:00+09:00');

export function kstDate(ms) {
  return new Date(ms + 9 * 3600e3).toISOString().slice(0, 10);
}
export function hhmm(ms) {
  if (ms == null) return '--:--';
  return new Date(Math.round(ms / 60000) * 60000 + 9 * 3600e3).toISOString().slice(11, 16);
}

function bisect(f, a, b) {
  const fa = f(a) > 0;
  for (let i = 0; i < 24; i++) {
    const m = (a + b) / 2;
    if (f(m) > 0 === fa) a = m;
    else b = m;
  }
  return (a + b) / 2;
}

// 해의 윗부분이 horizonAt(az)(°) 위로 나오는/사라지는 시각.
// horizonAt을 생략하면 달력의 일출·일몰(해발 0m 수평선, 굴절 34′ + 반지름 16′ = -0.833°).
export function sunEvents(date, lat, lon, horizonAt) {
  const t0 = kstMidnight(date);
  const f = horizonAt
    ? (t) => {
        const s = apparentSun(t, lat, lon);
        return s.alt + SUN_RADIUS - horizonAt(s.az);
      }
    : (t) => sunPosition(t, lat, lon).alt + 0.833;
  let rise = null;
  let set = null;
  const step = 120e3;
  let prev = f(t0);
  for (let t = t0 + step; t <= t0 + 86400e3; t += step) {
    const v = f(t);
    if (prev <= 0 && v > 0 && rise == null) rise = bisect(f, t - step, t);
    if (prev > 0 && v <= 0) set = bisect(f, t - step, t);
    prev = v;
  }
  return { rise, set };
}

// 고도 자료(Terrarium 타일)로 "그 자리에서 본" 지형 윤곽을 계산한다. 브라우저와 Node에서 함께 쓴다.
const R = Math.PI / 180;
const EARTH = 6371000;
const K = 0.13; // 지표 부근 빛의 굴절 계수
export const AZ_N = 720; // 0.5° 간격
// 거리 띠(m). 가까운 산은 진하게, 먼 산은 흐리게 그리기 위해 나눈다.
export const BANDS = [
  [200, 1500],
  [1500, 5000],
  [5000, 15000],
  [15000, 90000],
];
export const NONE = -99;
// 물·땅 구분: 방위 1° × 거리 80칸(200m~90km, 로그 간격)
export const MASK_AZ = 360;
export const MASK_D = 80;
export const maskBin = (d) => Math.min(MASK_D - 1, Math.max(0, Math.floor((Math.log(d / 200) / Math.log(450)) * MASK_D)));
export const TILE_URL = (z, x, y) =>
  `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

export function tileXY(lat, lon, z) {
  const n = 2 ** z;
  const s = Math.sin(lat * R);
  return [((lon + 180) / 360) * n, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n];
}

export function destination(lat, lon, az, d) {
  const a = d / EARTH;
  const p = lat * R;
  const p2 = Math.asin(Math.sin(p) * Math.cos(a) + Math.cos(p) * Math.sin(a) * Math.cos(az * R));
  const l2 =
    lon * R +
    Math.atan2(
      Math.sin(az * R) * Math.sin(a) * Math.cos(p),
      Math.cos(a) - Math.sin(p) * Math.sin(p2)
    );
  return [p2 / R, l2 / R];
}

const zoomFor = (d) => (d < 4000 ? 13 : d < 18000 ? 11 : 9);

// loadTile(z,x,y) → 256×256 Float32Array(고도 m) 또는 null
export class Dem {
  constructor(loadTile) {
    this.load = loadTile;
    this.cache = new Map();
  }
  async ensure(keys) {
    const todo = [...keys].filter((k) => !this.cache.has(k));
    let i = 0;
    const work = async () => {
      while (i < todo.length) {
        const k = todo[i++];
        const [z, x, y] = k.split('/').map(Number);
        this.cache.set(k, await this.load(z, x, y));
      }
    };
    await Promise.all(Array.from({ length: 10 }, work));
  }
  static key(lat, lon, z) {
    const [x, y] = tileXY(lat, lon, z);
    return `${z}/${Math.floor(x)}/${Math.floor(y)}`;
  }
  at(lat, lon, z) {
    const [fx, fy] = tileXY(lat, lon, z);
    const tx = Math.floor(fx);
    const ty = Math.floor(fy);
    const t = this.cache.get(`${z}/${tx}/${ty}`);
    if (!t) return 0;
    const px = Math.min(254.999, Math.max(0, (fx - tx) * 256 - 0.5));
    const py = Math.min(254.999, Math.max(0, (fy - ty) * 256 - 0.5));
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const u = px - x0;
    const v = py - y0;
    const g = (x, y) => t[y * 256 + x];
    return (
      (g(x0, y0) * (1 - u) + g(x0 + 1, y0) * u) * (1 - v) +
      (g(x0, y0 + 1) * (1 - u) + g(x0 + 1, y0 + 1) * u) * v
    );
  }
}

const distances = (() => {
  const a = [];
  for (let d = 200; d < 90000; d += Math.max(15, d * 0.018)) a.push(d);
  return a;
})();

export const dip = (h) => (Math.sqrt((2 * Math.max(h, 0) * (1 - K)) / EARTH) / R);

/** @returns {{ground:number, eye:number, bands:Float32Array[], water:Uint8Array}} */
export async function buildHorizon(dem, lat, lon, { eyeAbove = 1.7, near = 200 } = {}) {
  const keys = new Set([Dem.key(lat, lon, 13)]);
  const pts = [];
  for (let i = 0; i < AZ_N; i++) {
    for (const d of distances) {
      const z = zoomFor(d);
      const p = destination(lat, lon, (i * 360) / AZ_N, d);
      keys.add(Dem.key(p[0], p[1], z));
      pts.push(p[0], p[1]);
    }
  }
  await dem.ensure(keys);
  const ground = Math.max(0, dem.at(lat, lon, 13));
  const eye = Math.max(ground, 1) + eyeAbove;
  const bands = BANDS.map(() => new Float32Array(AZ_N).fill(NONE));
  const water = new Uint8Array(MASK_AZ * MASK_D);
  const seen = new Uint8Array(MASK_AZ * MASK_D);
  let j = 0;
  for (let i = 0; i < AZ_N; i++) {
    const row = ((i >> 1) % MASK_AZ) * MASK_D;
    let last = 0;
    for (const d of distances) {
      const h = dem.at(pts[j++], pts[j++], zoomFor(d));
      const m = maskBin(d);
      if (!(i & 1)) {
        // 거리 칸 사이가 비면 앞 칸 값으로 채운다
        for (let q = last + 1; q < m; q++) if (!seen[row + q]) water[row + q] = water[row + last];
        if (!seen[row + m]) { water[row + m] = h <= 1.2 ? 1 : 0; seen[row + m] = 1; }
        last = m;
      }
      if (h <= 2.5 || d < near) continue; // 바다·갯벌, 그리고 발밑 지형
      const drop = (d * d * (1 - K)) / (2 * EARTH);
      const el = Math.atan2(h - drop - eye, d) / R;
      const b = BANDS.findIndex(([a, c]) => d >= a && d < c);
      if (el > bands[b][i]) bands[b][i] = el;
    }
  }
  return { ground, eye, bands, water };
}

// 방위각 az에서 하늘이 시작되는 고도(°)
export function skyline(h, az) {
  const f = (((az % 360) + 360) % 360) * (AZ_N / 360);
  const i = Math.floor(f) % AZ_N;
  const k = (i + 1) % AZ_N;
  const u = f - Math.floor(f);
  const base = -dip(h.eye);
  const top = (n) => h.bands.reduce((m, b) => Math.max(m, b[n]), base);
  return top(i) * (1 - u) + top(k) * u;
}

export function packHorizon(h) {
  return {
    ground: Math.round(h.ground),
    eye: +h.eye.toFixed(1),
    bands: h.bands.map((b) => Array.from(b, (v) => (v === NONE ? -9900 : Math.round(v * 100)))),
    water: Array.from({ length: h.water.length / 4 }, (_, i) => (h.water[i * 4] * 8 + h.water[i * 4 + 1] * 4 + h.water[i * 4 + 2] * 2 + h.water[i * 4 + 3]).toString(16)).join(''),
  };
}
export function unpackHorizon(p) {
  return {
    ground: p.ground,
    eye: p.eye,
    bands: p.bands.map((b) => Float32Array.from(b, (v) => (v === -9900 ? NONE : v / 100))),
    water: Uint8Array.from({ length: p.water.length * 4 }, (_, i) => (parseInt(p.water[i >> 2], 16) >> (3 - (i & 3))) & 1),
  };
}

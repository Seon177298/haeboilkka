import { inflateSync } from 'node:zlib';
import { TILE_URL, Dem } from '../js/horizon.js';

// 8비트 RGB/RGBA PNG만 읽는 작은 해독기 (외부 패키지를 쓰지 않기 위함)
export function decodePng(buf) {
  let o = 8, w = 0, h = 0, ch = 3;
  const id = [];
  while (o < buf.length) {
    const n = buf.readUInt32BE(o);
    const type = buf.toString('latin1', o + 4, o + 8);
    const d = buf.subarray(o + 8, o + 8 + n);
    if (type === 'IHDR') {
      w = d.readUInt32BE(0); h = d.readUInt32BE(4);
      if (d[8] !== 8 || ![2, 6].includes(d[9]) || d[12]) throw new Error('지원하지 않는 PNG');
      ch = d[9] === 6 ? 4 : 3;
    } else if (type === 'IDAT') id.push(d);
    o += 12 + n;
  }
  const raw = inflateSync(Buffer.concat(id));
  const st = w * ch;
  const out = Buffer.alloc(st * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (st + 1)];
    for (let x = 0; x < st; x++) {
      const v = raw[y * (st + 1) + 1 + x];
      const a = x >= ch ? out[y * st + x - ch] : 0;
      const b = y ? out[(y - 1) * st + x] : 0;
      const c = x >= ch && y ? out[(y - 1) * st + x - ch] : 0;
      let p = 0;
      if (f === 1) p = a;
      else if (f === 2) p = b;
      else if (f === 3) p = (a + b) >> 1;
      else if (f === 4) {
        const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[y * st + x] = v + p;
    }
  }
  return { w, h, ch, data: out };
}
export async function loadTile(z, x, y) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(TILE_URL(z, x, y), { signal: AbortSignal.timeout(15000) });
      if (r.status === 404 || r.status === 403) return null;
      if (!r.ok) throw new Error(r.status);
      const p = decodePng(Buffer.from(await r.arrayBuffer()));
      const a = new Float32Array(65536);
      for (let k = 0; k < 65536; k++) a[k] = p.data[k * p.ch] * 256 + p.data[k * p.ch + 1] + p.data[k * p.ch + 2] / 256 - 32768;
      return a;
    } catch (e) { if (i === 2) throw new Error(`타일 ${z}/${x}/${y}: ${e.message}`); }
  }
}
export const nodeDem = () => new Dem(loadTile);

// Generates the extension icons as PNGs, no dependencies.
// Mark: green rounded square (the one action colour) + white check (applied) + a small
// highlighter-yellow spark (the AI doing the work). Same drawing as the side panel's brand SVG.
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Coordinates in the 64-unit space of the SVG, normalized to 0..1.
const N = (v) => v / 64;
const inRoundedSquare = (u, v) => {
  const lo = N(2), hi = N(62), r = N(16);
  if (u < lo || u > hi || v < lo || v > hi) return false;
  const cx = Math.min(Math.max(u, lo + r), hi - r);
  const cy = Math.min(Math.max(v, lo + r), hi - r);
  return Math.hypot(u - cx, v - cy) <= r;
};
const CHECK = [[N(18), N(34)], [N(27), N(43)], [N(46), N(22)]];
const onCheck = (u, v, half) => Math.min(
  distToSegment(u, v, ...CHECK[0], ...CHECK[1]),
  distToSegment(u, v, ...CHECK[1], ...CHECK[2]),
) <= half;
// 4-point spark around (50, 16): outer radius 9, inner 2.6*√2.
const SPARK = (() => {
  const cx = N(50), cy = N(16), ro = N(9), ri = N(3.7);
  return Array.from({ length: 8 }, (_, i) => {
    const a = (Math.PI / 4) * i - Math.PI / 2;
    const r = i % 2 ? ri : ro;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
})();
const inPolygon = (u, v, pts) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i]; const [xj, yj] = pts[j];
    if ((yi > v) !== (yj > v) && u < ((xj - xi) * (v - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const nearPolygon = (u, v, pts, w) => pts.some((p, i) => distToSegment(u, v, ...p, ...pts[(i + 1) % pts.length]) <= w);

const GREEN = [0, 168, 45], WHITE = [255, 255, 255], YELLOW = [255, 217, 25], INK = [20, 20, 20];

function colorAt(u, v, size) {
  // Thicker strokes at tiny sizes so the mark stays readable at 16px.
  const small = size <= 16;
  const outline = N(small ? 1.8 : 1.2);
  if (inPolygon(u, v, SPARK)) return YELLOW;
  if (nearPolygon(u, v, SPARK, outline)) return INK;
  if (!inRoundedSquare(u, v)) return null;
  if (onCheck(u, v, N(small ? 4.4 : 3.5))) return WHITE;
  return GREEN;
}

function icon(size) {
  const rows = [];
  const SS = 4; // supersampling for smooth edges
  for (let y = 0; y < size; y++) {
    const row = [0];
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const c = colorAt((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size, size);
        if (!c) continue;
        r += c[0]; g += c[1]; b += c[2]; a += 1;
      }
      const n = SS * SS;
      row.push(a ? Math.round(r / a) : 0, a ? Math.round(g / a) : 0, a ? Math.round(b / a) : 0, Math.round((a / n) * 255));
    }
    rows.push(Buffer.from(row));
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

mkdirSync('src/icons', { recursive: true });
for (const size of [16, 32, 48, 128]) writeFileSync(`src/icons/icon${size}.png`, icon(size));
console.log('icons written');

// Maakt het ML-app-icoon (groen op zwart) als PNG, zonder extra pakketten.
// Gebruik: node tools/maak-icoon.mjs   → icon-192.png en icon-512.png
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

// Letters als dikke lijnen met ronde uiteinden (coördinaten 0..1)
const DX = 0.015;
const LIJNEN = [
  // M
  [0.285, 0.36, 0.285, 0.64], [0.285, 0.36, 0.385, 0.52], [0.385, 0.52, 0.485, 0.36], [0.485, 0.36, 0.485, 0.64],
  // L
  [0.575, 0.36, 0.575, 0.64], [0.575, 0.64, 0.715, 0.64],
].map(([a, b, c, d]) => [a + DX, b, c + DX, d]);
const DIK = 0.03;          // halve lijndikte
const RING_R = 0.385, RING_DIK = 0.009;

function afstandLijn(px, py, [x1, y1, x2, y2]) {
  const vx = x2 - x1, vy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / (vx * vx + vy * vy)));
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}
const meng = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

function pixel(x, y) {
  // Achtergrond: zwart met een heel zacht groen schijnsel in het midden
  const r = Math.hypot(x - 0.5, y - 0.5);
  let kleur = meng([22, 44, 32], [8, 10, 9], Math.min(1, r / 0.6));
  // Dunne groene ring
  const ring = Math.abs(r - RING_R) - RING_DIK;
  if (ring < 0) kleur = meng(kleur, [30, 140, 85], 0.85);
  // Letters: groen verloop van licht (boven) naar dieper groen (onder)
  const d = Math.min(...LIJNEN.map(l => afstandLijn(x, y, l))) - DIK;
  if (d < 0) kleur = meng([74, 240, 150], [18, 185, 100], (y - 0.33) / 0.34);
  return kleur;
}

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; }
  return (crc ^ 0xffffffff) >>> 0;
}
function blok(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(maat) {
  const S = 4;                                   // 4x4 supersampling voor gladde randen
  const rij = maat * 3 + 1, ruw = Buffer.alloc(rij * maat);
  for (let j = 0; j < maat; j++) {
    ruw[j * rij] = 0;
    for (let i = 0; i < maat; i++) {
      let som = [0, 0, 0];
      for (let a = 0; a < S; a++) for (let b = 0; b < S; b++) {
        const k = pixel((i + (a + 0.5) / S) / maat, (j + (b + 0.5) / S) / maat);
        som = som.map((v, n) => v + k[n]);
      }
      som.forEach((v, n) => { ruw[j * rij + 1 + i * 3 + n] = Math.round(v / (S * S)); });
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(maat, 0); ihdr.writeUInt32BE(maat, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), blok('IHDR', ihdr), blok('IDAT', deflateSync(ruw, { level: 9 })), blok('IEND', Buffer.alloc(0))]);
}
for (const m of [192, 512]) writeFileSync(`icon-${m}.png`, png(m));
console.log('icon-192.png en icon-512.png gemaakt');

import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

function roundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.abs(px - cx) - (hw - r);
  const dy = Math.abs(py - cy) - (hh - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}

function rot(px, py, cx, cy, deg) {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const x = px - cx, y = py - cy;
  return [cx + x * c - y * s, cy + x * s + y * c];
}

// Target crosshair ring + exact diamond pip symbolizing precision bidding in Oh Hell
function inTargetDiamond(x, y) {
  const r = Math.hypot(x, y);
  const ring = Math.abs(r - 0.36) < 0.065;
  const diamond = Math.abs(x) * 1.15 + Math.abs(y) < 0.24;
  return { ring, diamond };
}

function inExclaim(x, y) {
  const stem = Math.abs(x) < 0.062 && y > -0.44 && y < 0.14;
  const dot = Math.hypot(x, y - 0.32) < 0.072;
  return stem || dot;
}

function renderPNG(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const bg = [0x2e, 0x4f, 0x41];       // Deep pine felt
  const bgDark = [0x1c, 0x33, 0x2a];   // Vignette
  const cardBack = [0xe8, 0xe2, 0xd4]; // Warm linen back card
  const cardFront = [0xfb, 0xf9, 0xf4];// Ivory card
  const border = [0xc9, 0xc0, 0xae];
  const crimson = [0xb8, 0x32, 0x27];  // Oh Hell accent
  const gold = [0xc9, 0x97, 0x33];     // Trump gold crown
  const ink = [0x22, 0x20, 0x1d];

  const ss = 2;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x + (sx + 0.5) / ss) / size;
          const v = (y + (sy + 0.5) / ss) / size;
          const rad = Math.hypot(u - 0.5, v - 0.5);
          const t = Math.min(1, rad / 0.72);
          let col = [
            bg[0] + (bgDark[0] - bg[0]) * t * 0.55,
            bg[1] + (bgDark[1] - bg[1]) * t * 0.55,
            bg[2] + (bgDark[2] - bg[2]) * t * 0.55
          ];

          // Tilted trump indicator back card
          const [bx, by] = rot(u, v, 0.40, 0.53, -15);
          const dBack = roundedRect(bx, by, 0.40, 0.53, 0.21, 0.29, 0.04);
          if (dBack < 0) {
            col = dBack > -0.012 ? border : cardBack;
            if (dBack < -0.032) {
              const inner = roundedRect(bx, by, 0.40, 0.53, 0.16, 0.24, 0.02);
              if (inner > -0.01 && inner < 0) col = gold;
            }
          }

          // Front precision-bid card
          const [fx, fy] = rot(u, v, 0.56, 0.49, 7);
          const dFrontShadow = roundedRect(fx - 0.015, fy - 0.02, 0.56, 0.49, 0.22, 0.30, 0.042);
          if (dFrontShadow < 0 && roundedRect(fx, fy, 0.56, 0.49, 0.22, 0.30, 0.042) >= 0) {
            col = [col[0] * 0.6, col[1] * 0.6, col[2] * 0.6];
          }
          const dFront = roundedRect(fx, fy, 0.56, 0.49, 0.22, 0.30, 0.042);
          if (dFront < 0) {
            col = dFront > -0.012 ? border : cardFront;
            const px = (fx - 0.56) / 0.24;
            const py = (fy - 0.49) / 0.24;
            const td = inTargetDiamond(px, py);
            if (td.ring) col = ink;
            if (td.diamond) col = crimson;
            if (inExclaim(px, py + 0.02) && td.diamond) col = cardFront;
            // Corner gold trump diamonds
            const dx1 = Math.abs(fx - 0.425) + Math.abs(fy - 0.285);
            if (dx1 < 0.036) col = gold;
            const dx2 = Math.abs(fx - 0.695) + Math.abs(fy - 0.695);
            if (dx2 < 0.036) col = gold;
          }

          rAcc += col[0]; gAcc += col[1]; bAcc += col[2];
        }
      }
      const off = y * (size * 3 + 1) + 1 + x * 3;
      raw[off] = Math.round(rAcc / (ss * ss));
      raw[off + 1] = Math.round(gAcc / (ss * ss));
      raw[off + 2] = Math.round(bAcc / (ss * ss));
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(size), u32(size), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  writeFileSync(`icons/app-${n}.png`, renderPNG(n));
}
console.log('Generated icons: 180, 192, 512');

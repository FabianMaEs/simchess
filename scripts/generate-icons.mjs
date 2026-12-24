import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const outDir = path.join(projectRoot, 'public', 'icons');

fs.mkdirSync(outDir, { recursive: true });

// Tabla CRC32 precalculada para chunks PNG
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filtro None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Geometría normalizada en espacio [0, 100] x [0, 100]
// Motivo: tablero minimalista 2x2 sutil + silueta geométrica de torre (rook) en tono marfil
const BG = [44, 42, 38];       // #2c2a26
const TILE = [58, 55, 49];     // #3a3731 (contraste sutil de escaque)
const ACCENT = [129, 150, 99]; // #819663 (verde ajedrez clásico suave)
const IVORY = [246, 244, 239]; // #f6f4ef

function inRect(x, y, x0, y0, w, h) {
  return x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h;
}

function inRoundedRect(x, y, x0, y0, w, h, r) {
  const cx = Math.max(x0 + r, Math.min(x, x0 + w - r));
  const cy = Math.max(y0 + r, Math.min(y, y0 + h - r));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}

function inRook(x, y) {
  // Almenas superiores (3 dientes)
  if (inRect(x, y, 32, 20, 9, 11)) return true;
  if (inRect(x, y, 45.5, 20, 9, 11)) return true;
  if (inRect(x, y, 59, 20, 9, 11)) return true;
  // Base de la corona
  if (inRect(x, y, 32, 27, 36, 10)) return true;
  // Cuello
  if (inRoundedRect(x, y, 36, 36, 28, 7, 2)) return true;
  // Cuerpo ligeramente acampanado (trapecio)
  if (y >= 41 && y <= 65) {
    const t = (y - 41) / 24;
    const halfW = 12 + t * 5;
    if (Math.abs(x - 50) <= halfW) return true;
  }
  // Collar inferior
  if (inRoundedRect(x, y, 30, 64, 40, 8, 2.5)) return true;
  // Pedestal base
  if (inRoundedRect(x, y, 25, 72, 50, 9, 3)) return true;
  return false;
}

function sampleColor(nx, ny, maskable) {
  // Para maskable, escalamos el motivo dentro de la zona segura central (~66%)
  let mx = nx;
  let my = ny;
  if (maskable) {
    const scale = 0.66;
    mx = 50 + (nx - 50) / scale;
    my = 50 + (ny - 50) / scale;
  } else {
    // Esquinas redondeadas suaves solo fuera de maskable
    if (!inRoundedRect(nx, ny, 0, 0, 100, 100, 22)) {
      return [0, 0, 0, 0];
    }
  }

  // Fondo con patrón de tablero 2x2 sutil en la parte interior
  let r = BG[0];
  let g = BG[1];
  let b = BG[2];

  const isBoardCellA = (mx >= 0 && mx < 50 && my >= 0 && my < 50);
  const isBoardCellB = (mx >= 50 && mx <= 100 && my >= 50 && my <= 100);
  if (!maskable && (isBoardCellA || isBoardCellB)) {
    r = TILE[0];
    g = TILE[1];
    b = TILE[2];
  } else if (maskable && mx >= 0 && mx <= 100 && my >= 0 && my <= 100 && (isBoardCellA || isBoardCellB)) {
    r = TILE[0];
    g = TILE[1];
    b = TILE[2];
  }

  // Acento sutil (franja verde oliva en la base del pedestal)
  if (inRoundedRect(mx, my, 27, 79.5, 46, 3.2, 1.5)) {
    return [ACCENT[0], ACCENT[1], ACCENT[2], 255];
  }

  if (inRook(mx, my)) {
    return [IVORY[0], IVORY[1], IVORY[2], 255];
  }

  return [r, g, b, 255];
}

function renderIcon(size, maskable = false) {
  const rgba = Buffer.alloc(size * size * 4);
  const sub = 4; // supersampling 4x4 para bordes nítidos
  const invSub2 = 1 / (sub * sub);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const nx = ((x + (sx + 0.5) / sub) / size) * 100;
          const ny = ((y + (sy + 0.5) / sub) / size) * 100;
          const [cr, cg, cb, ca] = sampleColor(nx, ny, maskable);
          const a = ca / 255;
          sr += cr * a;
          sg += cg * a;
          sb += cb * a;
          sa += ca;
        }
      }
      const avgA = sa * invSub2;
      const idx = (y * size + x) * 4;
      if (avgA > 0) {
        const normA = avgA / 255;
        rgba[idx] = Math.round(Math.min(255, (sr * invSub2) / normA));
        rgba[idx + 1] = Math.round(Math.min(255, (sg * invSub2) / normA));
        rgba[idx + 2] = Math.round(Math.min(255, (sb * invSub2) / normA));
        rgba[idx + 3] = Math.round(avgA);
      } else {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      }
    }
  }

  return encodePng(size, size, rgba);
}

const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" role="img" aria-label="Ajedrez">
  <rect width="100" height="100" rx="22" fill="#2c2a26"/>
  <path d="M22 0h28v50H0V22A22 22 0 0 1 22 0Zm28 50h50v28a22 22 0 0 1-22 22H50V50Z" fill="#3a3731"/>
  <rect x="27" y="79.5" width="46" height="3.2" rx="1.5" fill="#819663"/>
  <path d="M32 20h9v7h4.5v-7h9v7H59v-7h9v17h-4v4l5 24h1a2.5 2.5 0 0 1 2.5 2.5v3a2.5 2.5 0 0 1-2.5 2.5h2a3 3 0 0 1 3 3v3a3 3 0 0 1-3 3H28a3 3 0 0 1-3-3v-3a3 3 0 0 1 3-3h2a2.5 2.5 0 0 1-2.5-2.5v-3A2.5 2.5 0 0 1 30 64h1l5-24v-4h-4V20Z" fill="#f6f4ef"/>
</svg>
`;

fs.writeFileSync(path.join(outDir, 'icon.svg'), iconSvg, 'utf8');
console.log('Generado: public/icons/icon.svg');

for (const [name, size, maskable] of [
  ['icon-192.png', 192, false],
  ['icon-512.png', 512, false],
  ['icon-maskable-512.png', 512, true],
]) {
  const png = renderIcon(size, maskable);
  const dest = path.join(outDir, name);
  fs.writeFileSync(dest, png);
  console.log(`Generado: public/icons/${name} (${png.length} bytes)`);
}

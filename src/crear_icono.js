// Genera public/icono.ico (un disco de vinilo) sin librerías externas.
const fs = require('fs');
const path = require('path');

function pixel(x, y, n) {
  const c = (n - 1) / 2, d = Math.hypot(x - c, y - c) / (n / 2); // 0 centro, 1 borde
  const aa = (edge, v) => Math.max(0, Math.min(1, (edge - v) * n / 1.5)); // antialias
  const disco = aa(0.97, d);
  if (disco <= 0) return [0, 0, 0, 0];
  if (d < 0.07) return [246, 244, 239, 255];            // agujero (color fondo claro)
  if (d < 0.36) return [42, 55, 180, Math.round(255 * disco)]; // etiqueta roja (BGR)
  const surco = (n >= 32 && Math.sin(d * 70) > 0.6) ? 48 : 28; // surcos
  const brillo = Math.max(0, 1 - Math.abs(Math.atan2(y - c, x - c) + 2.3) * 1.4) * 40;
  const v = Math.round(surco + brillo);
  return [v, v, v, Math.round(255 * disco)];
}

function bmp(n) {
  const header = Buffer.alloc(40);
  header.writeUInt32LE(40, 0); header.writeInt32LE(n, 4); header.writeInt32LE(n * 2, 8);
  header.writeUInt16LE(1, 12); header.writeUInt16LE(32, 14);
  const px = Buffer.alloc(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const [b, g, r, a] = pixel(x, y, n), o = ((n - 1 - y) * n + x) * 4; // filas de abajo hacia arriba
    px[o] = b; px[o + 1] = g; px[o + 2] = r; px[o + 3] = a;
  }
  const mask = Buffer.alloc(Math.ceil(n / 32) * 4 * n); // máscara AND vacía (usa alfa)
  return Buffer.concat([header, px, mask]);
}

const tamanos = [16, 24, 32, 48, 64, 128];
const imgs = tamanos.map(bmp);
const dir = Buffer.alloc(6 + 16 * tamanos.length);
dir.writeUInt16LE(1, 2); dir.writeUInt16LE(tamanos.length, 4);
let off = dir.length;
tamanos.forEach((n, i) => {
  const e = 6 + i * 16;
  dir[e] = n; dir[e + 1] = n; dir.writeUInt16LE(1, e + 4); dir.writeUInt16LE(32, e + 6);
  dir.writeUInt32LE(imgs[i].length, e + 8); dir.writeUInt32LE(off, e + 12);
  off += imgs[i].length;
});
const out = path.join(__dirname, '..', 'public', 'icono.ico');
fs.writeFileSync(out, Buffer.concat([dir, ...imgs]));
console.log('Ícono creado:', out);

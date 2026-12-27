// Genera public/icono.ico (un disco de vinilo) sin librerías externas.
const fs = require('fs');
const path = require('path');

// Disco negro con borde claro y etiqueta roja grande: se ve sobre la barra oscura y sobre fondo claro, también en 16 px
function pixel(x, y, n) {
  const c = (n - 1) / 2, d = Math.hypot(x - c, y - c) / (n / 2); // 0 centro, 1 borde
  const aa = (edge, v) => Math.max(0, Math.min(1, (edge - v) * n / 1.5)); // antialias
  const fuera = aa(0.99, d);
  if (fuera <= 0) return [0, 0, 0, 0];
  const borde = Math.max(1.2, n / 18) / (n / 2);                       // ancho del borde claro (al menos 1 px)
  if (d > 0.99 - borde) return [239, 244, 246, Math.round(255 * fuera)]; // borde crema (BGR)
  if (d < Math.max(0.09, 1.3 / n)) return [239, 244, 246, 255];          // agujero
  if (d < 0.46) return [40, 50, 215, 255];                             // etiqueta roja
  const surco = (n >= 32 && Math.sin(d * 70) > 0.6) ? 58 : 34;        // surcos
  const brillo = Math.max(0, 1 - Math.abs(Math.atan2(y - c, x - c) + 2.3) * 1.4) * 45;
  const v = Math.round(surco + brillo);
  return [v, v, v, 255];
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

const tamanos = [16, 20, 24, 32, 40, 48, 64, 128, 256];
const imgs = tamanos.map(bmp);
const dir = Buffer.alloc(6 + 16 * tamanos.length);
dir.writeUInt16LE(1, 2); dir.writeUInt16LE(tamanos.length, 4);
let off = dir.length;
tamanos.forEach((n, i) => {
  const e = 6 + i * 16;
  dir[e] = n & 255; dir[e + 1] = n & 255; // 256 se anota como 0 dir.writeUInt16LE(1, e + 4); dir.writeUInt16LE(32, e + 6);
  dir.writeUInt32LE(imgs[i].length, e + 8); dir.writeUInt32LE(off, e + 12);
  off += imgs[i].length;
});
const out = path.join(__dirname, '..', 'public', 'icono.ico');
fs.writeFileSync(out, Buffer.concat([dir, ...imgs]));
console.log('Ícono creado:', out);

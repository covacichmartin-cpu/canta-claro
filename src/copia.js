// Copias de seguridad de los datos (base + fotos; las fotos van a una carpeta tapas común a todas las copias).
// Destino: Documentos\Canta Claro 2019 - Copias\<fecha hora motivo>\
// Se hacen al cerrar el programa, al apretar F9, antes de cada actualización y una vez por día.
// Se acumulan: cada una en su carpeta con fecha y hora, nunca se borran solas.
const fs = require('fs');
const path = require('path');
const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const { DB_PATH, DATA_DIR } = require('./db');

const COPIAS_DIR = process.env.DISQUERIA_COPIAS || path.join(os.homedir(), 'Documents', 'Canta Claro 2019 - Copias');

const dos = (n) => String(n).padStart(2, '0');
function sello(d = new Date()) {
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${dos(d.getHours())}.${dos(d.getMinutes())}.${dos(d.getSeconds())}`;
}

function listarCopias() {
  if (!fs.existsSync(COPIAS_DIR)) return [];
  return fs.readdirSync(COPIAS_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(COPIAS_DIR, d.name, 'disqueria.db')))
    .map((d) => ({ nombre: d.name, ruta: path.join(COPIAS_DIR, d.name), motivo: d.name.split(' ').slice(2).join(' ') }))
    .sort((a, b) => b.nombre.localeCompare(a.nombre));
}

/** motivo: 'manual' | 'diaria' | 'antes de actualizar' */
function hacerCopia(motivo = 'manual') {
  if (!fs.existsSync(DB_PATH)) throw new Error('Todavía no hay datos para copiar');
  const destino = path.join(COPIAS_DIR, `${sello()} ${motivo}`);
  fs.mkdirSync(destino, { recursive: true });
  // VACUUM INTO hace una copia consistente aunque el programa esté abierto y trabajando
  const db = new DatabaseSync(DB_PATH);
  try { db.exec(`VACUUM INTO '${path.join(destino, 'disqueria.db').replace(/'/g, "''")}'`); } finally { db.close(); }
  // Las fotos de tapa son miles y no cambian: van a una sola carpeta "tapas" común a todas las copias,
  // y en cada copia se agregan solo las nuevas (si no, cada copia ocuparía gigas).
  const tapas = path.join(DATA_DIR, 'tapas');
  const tapasCopia = path.join(COPIAS_DIR, 'tapas');
  if (fs.existsSync(tapas)) {
    fs.mkdirSync(tapasCopia, { recursive: true });
    // Rápido aunque haya miles: se lista la copia una sola vez y solo se miran las fotos nuevas o cambiadas
    // desde la última copia (la fecha queda en .ultima). Ante la duda, se copia.
    const marca = path.join(tapasCopia, '.ultima');
    let desde = 0;
    try { desde = Number(fs.readFileSync(marca, 'utf8')) || 0; } catch {}
    const inicio = Date.now(), hay = new Set(fs.readdirSync(tapasCopia));
    for (const n of fs.readdirSync(tapas)) {
      const o = path.join(tapas, n);
      try { if (!hay.has(n) || fs.statSync(o).mtimeMs >= desde - 60000) fs.copyFileSync(o, path.join(tapasCopia, n)); } catch {}
    }
    try { fs.writeFileSync(marca, String(inicio)); } catch {}
  }
  fs.writeFileSync(path.join(destino, 'LEEME.txt'),
    `Copia de seguridad de Canta Claro (${motivo}), ${new Date().toLocaleString('es-AR')}.\r\n` +
    `Para recuperarla: cerrar el programa y copiar disqueria.db a\r\n${DATA_DIR}\r\n` +
    `Las fotos de tapa de todas las copias están juntas en\r\n${tapasCopia}\r\n(copiar esa carpeta tapas al mismo lugar).\r\n` +
    `(antes, borrar disqueria.db-wal y disqueria.db-shm si existen).\r\n`);
  // Las copias se acumulan: no se borra ninguna (pedido del dueño)
  const bytes = fs.statSync(path.join(destino, 'disqueria.db')).size;
  return { ruta: destino, bytes };
}

/** Copia diaria: solo si la última copia tiene más de 20 horas */
function copiaDiariaSiHaceFalta() {
  const ultima = listarCopias()[0];
  if (ultima) {
    const t = fs.statSync(path.join(ultima.ruta, 'disqueria.db')).mtimeMs;
    if (Date.now() - t < 20 * 3600 * 1000) return null;
  }
  return hacerCopia('diaria');
}

module.exports = { hacerCopia, copiaDiariaSiHaceFalta, listarCopias, COPIAS_DIR };

if (require.main === module) {
  if (process.argv[2] === '--diaria') {
    try { const c = copiaDiariaSiHaceFalta(); if (c) console.log('Copia diaria hecha en', c.ruta); } catch (e) { console.error('No se pudo hacer la copia diaria:', e.message); }
  } else {
    const r = hacerCopia(process.argv[2] || 'manual');
    console.log('Copia hecha en', r.ruta);
  }
}

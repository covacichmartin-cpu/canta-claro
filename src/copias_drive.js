// Copias de seguridad en el Drive de Canta Claro, para ver desde otra compu la base de una computadora del negocio.
//   <Drive>\Canta Claro - Copias\_canta_claro.json          marca: así se encuentra la carpeta, tenga la letra que tenga el Drive
//   <Drive>\Canta Claro - Copias\<Nombre>\_compu.json       qué computadora manda ahí (una sola por nombre)
//   <Drive>\Canta Claro - Copias\<Nombre>\<fecha hora>.db.gz  la base comprimida
//   <Drive>\Canta Claro - Copias\<Nombre>\tapas\             solo las fotos que no venían en el instalador
// - Manda solo la computadora donde se activó a mano (F9). Las demás no mandan nada: no se mezclan.
// - Lo que se manda es la última copia LOCAL ya terminada: sin Drive o sin internet el programa sigue igual y se manda después.
// - En el Drive queda la última copia de cada día (30 días) y una por mes. En la computadora no se borra ninguna.
// Todo lo que toca el Drive corre en un proceso aparte: si el Drive se cuelga, el programa no.
const fs = require('fs');
const path = require('path');
const os = require('os');
const zlib = require('zlib');
const crypto = require('crypto');
const { pipeline } = require('stream/promises');
const { spawn } = require('child_process');
const { DATA_DIR } = require('./db');

const CARPETA = 'Canta Claro - Copias', MARCA = '_canta_claro.json', COMPU = '_compu.json';
const MIO = path.join(DATA_DIR, 'copias_drive.json'); // {nombre, id, enviada, fecha, error}: está solo en la compu que manda
const NOMBRE_COPIA = /^(\d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.\d{2})\.db\.gz$/;
const leerJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const emisor = () => leerJson(MIO);
const anotar = (cambios) => fs.writeFileSync(MIO, JSON.stringify({ ...emisor(), ...cambios }, null, 1));

// ---------- lo que corre en el proceso aparte ----------
function raiz() {
  const fija = process.env.CANTACLARO_DRIVE;
  if (fija) return fija.toLowerCase() !== 'no' && fs.existsSync(path.join(fija, CARPETA, MARCA)) ? path.join(fija, CARPETA) : null;
  const lugares = [];
  for (const l of 'GHIJKLMNOPQRSTUVWXYZDEF') lugares.push(`${l}:\\Mi unidad`, `${l}:\\My Drive`);
  try { for (const n of fs.readdirSync(os.homedir())) if (/^(Mi unidad|My Drive)/i.test(n)) lugares.push(path.join(os.homedir(), n)); } catch {}
  const d = lugares.find((x) => fs.existsSync(path.join(x, CARPETA, MARCA)));
  return d ? path.join(d, CARPETA) : null;
}
const copiasDe = (dir) => fs.readdirSync(dir).filter((n) => NOMBRE_COPIA.test(n)).sort().reverse();
function estado() {
  const dir = raiz();
  if (!dir) return { carpeta: null, bases: [] };
  const bases = fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => {
    const c = leerJson(path.join(dir, d.name, COMPU));
    return { nombre: d.name, compu: c?.pc || null, id: c?.id || null, ultima: copiasDe(path.join(dir, d.name))[0]?.match(NOMBRE_COPIA)[1] || null };
  });
  return { carpeta: dir, bases };
}
function base(nombre) {
  const e = estado();
  if (!e.carpeta) throw new Error('No se encuentra el Drive de Canta Claro en esta computadora. Fijate que Google Drive esté abierto y con la cuenta de Canta Claro.');
  const b = e.bases.find((x) => x.nombre === nombre);
  if (!b) throw new Error(`En el Drive no está la carpeta de ${nombre}`);
  return { ...b, dir: path.join(e.carpeta, b.nombre) };
}

function activar({ nombre, reemplazar }) {
  const b = base(nombre);
  if (b.id && b.id !== emisor()?.id && !reemplazar) return { ocupada: b.compu };
  const id = crypto.randomUUID();
  fs.writeFileSync(path.join(b.dir, COMPU), JSON.stringify({ pc: os.hostname(), id, desde: new Date().toISOString() }, null, 1));
  fs.writeFileSync(MIO, JSON.stringify({ nombre, id }, null, 1));
  return { ok: true };
}

async function enviar() {
  const yo = emisor();
  if (!yo?.id) return { nada: true };
  const candado = path.join(DATA_DIR, 'copias_drive.enviando');
  try { if (Date.now() - fs.statSync(candado).mtimeMs < 15 * 60 * 1000) return { nada: true }; } catch {}
  fs.writeFileSync(candado, String(process.pid));
  try {
    // La copia local está completa cuando ya tiene su LEEME (es lo último que se escribe)
    const ultima = require('./copia').listarCopias().find((c) => /^\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d/.test(c.nombre) && fs.existsSync(path.join(c.ruta, 'LEEME.txt')));
    const b = base(yo.nombre);
    if (b.id !== yo.id) throw new Error(`Las copias de ${yo.nombre} ahora las manda otra computadora (${b.compu || 'sin nombre'}): esta no manda más`);
    if (ultima && ultima.nombre !== yo.enviada) {
      const sello = ultima.nombre.slice(0, 19), destino = path.join(b.dir, sello + '.db.gz'), parte = destino + '.parte';
      await pipeline(fs.createReadStream(path.join(ultima.ruta, 'disqueria.db')), zlib.createGzip(), fs.createWriteStream(parte));
      fs.renameSync(parte, destino);
      anotar({ enviada: ultima.nombre, fecha: new Date().toISOString(), error: null });
      limpiar(b.dir);
    }
    enviarTapas(b.dir);
    anotar({ error: null });
    return { ok: true };
  } catch (e) { anotar({ error: e.message }); throw e; }
  finally { fs.rmSync(candado, { force: true }); }
}
/** Deja la última de cada día (los 30 días más nuevos con copia) y la última de cada mes */
function limpiar(dir) {
  const dias = new Set(), meses = new Set();
  for (const n of copiasDe(dir)) {
    const dia = n.slice(0, 10), mes = n.slice(0, 7);
    const queda = (!dias.has(dia) && dias.size < 30) || !meses.has(mes);
    dias.add(dia); meses.add(mes);
    if (!queda) fs.rmSync(path.join(dir, n), { force: true });
  }
  for (const n of fs.readdirSync(dir)) if (n.endsWith('.parte')) fs.rmSync(path.join(dir, n), { force: true });
}
/** Las fotos del instalador ya las tiene la otra compu: se mandan solo las nuevas o cambiadas */
function enviarTapas(dir) {
  const lista = path.join(DATA_DIR, 'tapas_incluidas.txt'), local = path.join(DATA_DIR, 'tapas');
  if (!fs.existsSync(lista) || !fs.existsSync(local)) return;
  const venian = new Set(fs.readFileSync(lista, 'utf8').split(/\r?\n/)), desde = fs.statSync(lista).mtimeMs, destino = path.join(dir, 'tapas');
  fs.mkdirSync(destino, { recursive: true });
  const alla = new Set(fs.readdirSync(destino));
  for (const n of fs.readdirSync(local)) {
    if (!/\.(jpe?g|png|webp|gif)$/i.test(n)) continue;
    const t = fs.statSync(path.join(local, n)).mtimeMs;
    if (venian.has(n) && t <= desde) continue;
    if (!alla.has(n) || fs.statSync(path.join(destino, n)).mtimeMs < t - 2000) fs.copyFileSync(path.join(local, n), path.join(destino, n));
  }
}

/** Baja la última copia a una carpeta aparte y controla que esté sana. Si la última está dañada, usa la anterior. */
async function traer({ nombre, destino }) {
  const b = base(nombre), copias = copiasDe(b.dir);
  if (!copias.length) throw new Error(`Todavía no llegó ninguna copia de ${nombre}`);
  fs.mkdirSync(destino, { recursive: true });
  let falla;
  for (const n of copias.slice(0, 3)) {
    const f = path.join(destino, 'disqueria.db');
    try {
      await pipeline(fs.createReadStream(path.join(b.dir, n)), zlib.createGunzip(), fs.createWriteStream(f));
      const { DatabaseSync } = require('node:sqlite');
      const db = new DatabaseSync(f);
      try {
        if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('la copia está dañada');
        return { sello: n.match(NOMBRE_COPIA)[1], articulos: db.prepare('SELECT COUNT(*) n FROM articulos').get().n, tapas: path.join(b.dir, 'tapas') };
      } finally { db.close(); }
    } catch (e) { falla = e; }
  }
  throw new Error('No se pudo leer la copia: ' + falla.message);
}

// ---------- lo que usa el servidor ----------
/** Pide algo al proceso aparte. Si el Drive no contesta en ese tiempo, da error y el programa sigue. */
function pedir(orden, datos = {}, ms = 20000) {
  return new Promise((ok, no) => {
    const p = spawn(process.execPath, ['--no-warnings', __filename, orden, JSON.stringify(datos)], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
    let s = '';
    const t = setTimeout(() => { p.kill(); no(new Error('Google Drive no contesta. Probá de nuevo en un rato.')); }, ms);
    p.stdout.on('data', (d) => { s += d; });
    p.on('error', (e) => { clearTimeout(t); no(e); });
    p.on('close', () => {
      clearTimeout(t);
      let r; try { r = JSON.parse(s); } catch { return no(new Error('No se pudo leer el Drive')); }
      if (r.error) no(new Error(r.error)); else ok(r);
    });
  });
}
/** Manda la última copia sin esperar: sigue aunque el programa se cierre */
function enviarAparte() {
  if (!emisor()?.id) return;
  try { spawn(process.execPath, ['--no-warnings', __filename, 'enviar'], { detached: true, windowsHide: true, stdio: 'ignore', cwd: DATA_DIR }).unref(); }
  catch (e) { console.error('No se pudo mandar la copia al Drive:', e.message); }
}
/** Deja de mandar copias desde esta compu (las que están en el Drive quedan) */
const desactivar = () => fs.rmSync(MIO, { force: true });

module.exports = { emisor, pedir, enviarAparte, desactivar };

if (require.main === module) {
  const orden = { estado, activar, enviar, traer }[process.argv[2]];
  const tope = setTimeout(() => process.exit(1), 14 * 60 * 1000); // nunca queda colgado para siempre
  Promise.resolve().then(() => orden(process.argv[3] ? JSON.parse(process.argv[3]) : {}))
    .then((r) => r, (e) => ({ error: e.message }))
    .then((r) => { clearTimeout(tope); process.stdout.write(JSON.stringify(r)); });
}

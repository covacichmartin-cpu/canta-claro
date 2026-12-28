// Tapas compartidas entre las compus, en una carpeta del Drive: CANTACLARO2019\TAPAS COMPARTIDAS.
// Cada PC sigue teniendo sus fotos en su disco (anda igual sin Drive); acá se copian las que bajó y se traen las que
// bajaron las otras. Nunca se borra ni se mueve ninguna foto de la PC. Stock, ventas y precios NO pasan por acá.
//   <código>-<huella>_tapa.jpg / _contratapa.jpg : las fotos. Van por código de artículo, no por id (el id de un alta
//                                                  nueva puede ser de otro disco en otra PC).
//   _estado\<PC>.json : qué discos ya buscó cada PC (también los no encontrados). Cada PC escribe solo el suyo.
// Otra carpeta: variable CANTACLARO_TAPAS_COMPARTIDAS ("no" = no compartir). La versión instalada (config.ini) no comparte.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { DATA_DIR } = require('./db');

const fsp = fs.promises;
const LOCAL = path.join(DATA_DIR, 'tapas');
const RAIZ = path.join(__dirname, '..', '..');
const PC = (process.env.CANTACLARO_PC || os.hostname()).replace(/[^\w-]/g, '_');
const CADA = 10 * 60 * 1000;
const huella = (s) => crypto.createHash('sha1').update(s).digest();

function carpeta() {
  const v = process.env.CANTACLARO_TAPAS_COMPARTIDAS;
  if (v) return v.toLowerCase() === 'no' ? null : v;
  return fs.existsSync(path.join(RAIZ, 'config.ini')) ? null : path.join(RAIZ, 'TAPAS COMPARTIDAS');
}

/** Nombre del artículo en la carpeta común: igual en todas las PCs */
function claveDe(a) {
  const cod = String(a.cod_art).toUpperCase();
  const id = a.origen === 'nuevo' ? [cod, a.upc, a.artista, a.titulo].join('|').toUpperCase() : cod;
  return `${cod.replace(/[^A-Z0-9-]+/g, '_').slice(0, 60)}-${huella(id).toString('hex').slice(0, 8)}`;
}
const NOMBRE = /^(.+-[0-9a-f]{8})_(tapa|contratapa)\.jpg$/; // deja afuera los .parte y los "(1)" que arma Drive

function esFoto(b) {
  if (b.length < 1000) return false;
  const h = b.subarray(0, 12).toString('latin1');
  return h.startsWith('\xff\xd8\xff') || h.startsWith('\x89PNG') || h.startsWith('GIF8') || (h.startsWith('RIFF') && h.endsWith('WEBP'));
}

function crear(db) {
  const DIR = carpeta();
  const ESTADO = DIR && path.join(DIR, '_estado');
  const estado = { activo: !!DIR, carpeta: DIR, subidas: 0, traidas: 0, ultima: null, error: null };
  let enDrive = new Set(); // nombres de archivo que hay en la carpeta común
  let origenes = new Map(); // clave -> de dónde salió la foto, según las otras PCs
  let ultimoEstado = '', colgada = null, n = 0;

  // Si Drive no contesta, no se espera para siempre ni se le siguen mandando pedidos
  async function drive(f, ms = 90000) {
    if (colgada) throw new Error('Google Drive no contesta');
    const p = f();
    let t;
    try {
      return await Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(Object.assign(new Error('Google Drive no contesta'), { lento: true })), ms); })]);
    } catch (e) {
      if (e.lento) { colgada = p; const fin = () => { colgada = null; }; p.then(fin, fin); }
      throw e;
    } finally { clearTimeout(t); }
  }
  // Primero a un archivo aparte y después se le pone el nombre: nadie ve una foto a medias
  async function escribir(destino, datos) {
    const parte = `${destino}.${PC}-${process.pid}-${++n}.parte`;
    try { await fsp.writeFile(parte, datos); await fsp.rename(parte, destino); }
    catch (e) { await fsp.rm(parte, { force: true }).catch(() => {}); throw e; }
  }
  const existe = (f) => fsp.access(f).then(() => true, () => false);

  async function subir(a, cual, reemplazar = false) {
    if (!a[cual]) return false;
    const nombre = `${claveDe(a)}_${cual}.jpg`;
    if (!reemplazar && enDrive.has(nombre)) return false;
    const datos = await fsp.readFile(path.join(LOCAL, a[cual])).catch(() => null);
    if (!datos || !esFoto(datos)) return false;
    const destino = path.join(DIR, nombre);
    const hecha = await drive(async () => {
      if (!reemplazar && await existe(destino)) return false; // la subió otra PC: queda esa
      await escribir(destino, datos);
      return true;
    });
    enDrive.add(nombre);
    if (hecha) estado.subidas++;
    return hecha;
  }

  /** Trae una foto de la carpeta común a esta PC. Nunca pisa una que ya esté. */
  async function bajarUna(id, clave, cual) {
    const datos = await drive(() => fsp.readFile(path.join(DIR, `${clave}_${cual}.jpg`)));
    if (!esFoto(datos)) return false;
    const a = db.prepare('SELECT * FROM articulos WHERE id = ?').get(id);
    if (!a || claveDe(a) !== clave) return false;
    if (cual === 'tapa' && a.tapa_via === 'descartada' && !a.tapa) return false; // la sacaron a mano en esta PC
    const archivo = a[cual] || `${id}_${cual}.jpg`;
    const destino = path.join(LOCAL, archivo);
    if (a[cual] && fs.existsSync(destino)) return false;
    fs.mkdirSync(LOCAL, { recursive: true });
    const parte = `${destino}.drive.parte`;
    fs.writeFileSync(parte, datos); fs.renameSync(parte, destino);
    if (!a[cual]) {
      const o = origenes.get(clave) || {};
      if (cual === 'tapa') db.prepare('UPDATE articulos SET tapa = ?, mb_release = ?, tapa_via = ? WHERE id = ?').run(archivo, o.t || null, o.v || null, id);
      else db.prepare('UPDATE articulos SET contratapa = ?, contratapa_origen = ? WHERE id = ?').run(archivo, o.c || null, id);
    }
    estado.traidas++;
    return true;
  }

  /** Antes de buscar un disco en internet: si otra PC ya bajó la foto, se trae. Devuelve true si trajo algo. */
  async function traer(a) {
    if (!DIR) return false;
    let algo = false;
    try {
      const clave = claveDe(a);
      for (const cual of ['tapa', 'contratapa']) {
        if (a[cual]) continue;
        const nombre = `${clave}_${cual}.jpg`;
        if (!enDrive.has(nombre) && !await drive(() => existe(path.join(DIR, nombre)), 15000)) continue;
        enDrive.add(nombre);
        if (await bajarUna(a.id, clave, cual)) algo = true;
      }
    } catch (e) { estado.error = e.message; }
    return algo;
  }

  /** Después de bajar una foto de internet: dejarla enseguida para las demás PCs */
  async function publicar(id, { reemplazar = false } = {}) {
    if (!DIR) return;
    try {
      const a = db.prepare('SELECT * FROM articulos WHERE id = ?').get(id);
      if (a) for (const cual of ['tapa', 'contratapa']) await subir(a, cual, reemplazar);
    } catch (e) { estado.error = e.message; } // la próxima pasada la vuelve a intentar
  }

  /** Tapa descartada a mano: se borra de la carpeta común solo si es la misma foto que había en esta PC */
  async function descartar(a, cuales) {
    if (!DIR) return;
    try {
      for (const cual of cuales) {
        if (!a[cual]) continue;
        const nombre = `${claveDe(a)}_${cual}.jpg`, comun = path.join(DIR, nombre);
        const mia = await fsp.readFile(path.join(LOCAL, a[cual])).catch(() => null);
        const suya = await drive(() => fsp.readFile(comun)).catch(() => null);
        if (mia && suya && mia.equals(suya)) { await drive(() => fsp.rm(comun, { force: true })); enDrive.delete(nombre); }
      }
    } catch (e) { estado.error = e.message; }
  }

  /** Lo que ya buscaron las otras PCs (aunque no lo hayan encontrado) no se vuelve a buscar acá */
  async function leerMarcas(porClave) {
    const o = new Map(), rondas = new Map();
    for (const f of await drive(() => fsp.readdir(ESTADO))) {
      if (!/^[\w-]+\.json$/.test(f) || f === PC + '.json') continue;
      let d;
      try { d = JSON.parse(await drive(() => fsp.readFile(path.join(ESTADO, f), 'utf8'))); } catch (e) { if (e.lento) throw e; continue; }
      for (const [clave, x] of Object.entries(d?.discos || {})) {
        const r = Number(x.r);
        if (r >= 2 && r <= 4) rondas.set(clave, Math.max(rondas.get(clave) || 0, r));
        const y = o.get(clave) || {};
        for (const k of ['t', 'v', 'c']) if (!y[k] && typeof x[k] === 'string') y[k] = x[k];
        o.set(clave, y);
      }
    }
    origenes = o;
    const marca = db.prepare("UPDATE articulos SET tapa_buscada = COALESCE(tapa_buscada, datetime('now','localtime')), tapa_ronda = ? WHERE id = ? AND COALESCE(tapa_ronda, 0) < ?");
    const dato = db.prepare('UPDATE articulos SET mb_release = ?, tapa_via = ? WHERE id = ? AND tapa IS NOT NULL AND mb_release IS NULL');
    db.exec('BEGIN');
    try {
      for (const [clave, r] of rondas) { const a = porClave.get(clave); if (a && (a.tapa_ronda || 0) < r) marca.run(r, a.id, r); }
      for (const [clave, y] of o) { const a = porClave.get(clave); if (a && a.tapa && !a.mb_release && y.t) dato.run(y.t, y.v || null, a.id); }
      db.exec('COMMIT');
    } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
  }

  async function escribirMarcas() {
    const discos = {};
    for (const a of db.prepare('SELECT * FROM articulos WHERE tapa_ronda IS NOT NULL OR tapa IS NOT NULL').all()) {
      const x = {};
      if (a.tapa_ronda) x.r = a.tapa_ronda;
      if (a.tapa && a.mb_release) { x.t = a.mb_release; if (a.tapa_via) x.v = a.tapa_via; }
      if (a.contratapa && a.contratapa_origen) x.c = a.contratapa_origen;
      if (Object.keys(x).length) discos[claveDe(a)] = x;
    }
    const s = JSON.stringify(discos);
    if (s === ultimoEstado) return;
    await drive(() => escribir(path.join(ESTADO, PC + '.json'), `{"pc":"${PC}","fecha":"${new Date().toISOString()}","discos":${s}}`));
    ultimoEstado = s;
  }

  /** Una pasada completa. listo(): ya se sabe qué tienen las otras PCs, se puede empezar a buscar. */
  async function pasada(listo = () => {}) {
    await drive(() => fsp.mkdir(ESTADO, { recursive: true }));
    const nombres = await drive(() => fsp.readdir(DIR));
    enDrive = new Set(nombres.filter((x) => NOMBRE.test(x)));
    const arts = db.prepare('SELECT id, cod_art, origen, upc, artista, titulo, tapa, contratapa, mb_release, tapa_ronda, stock FROM articulos').all();
    const porClave = new Map(arts.map((a) => [claveDe(a), a]));
    await leerMarcas(porClave);
    listo();
    const aca = new Set(await fsp.readdir(LOCAL).catch(() => []));
    // 1) lo que bajó esta PC y falta en la carpeta común
    for (const a of arts) for (const cual of ['tapa', 'contratapa']) if (a[cual] && aca.has(a[cual])) await subir(a, cual);
    await escribirMarcas();
    // 2) lo que bajaron las otras y falta acá: solo discos CON STOCK (pedido del dueño), primero las tapas.
    //    El stock se mira de nuevo en cada pasada: si un disco pasa a tener, entra en la siguiente.
    for (const nombre of [...enDrive].sort((x, y) => x.endsWith('_contratapa.jpg') - y.endsWith('_contratapa.jpg'))) {
      const [, clave, cual] = nombre.match(NOMBRE);
      const a = porClave.get(clave);
      if (a && a.stock > 0 && !(a[cual] && aca.has(a[cual]))) {
        // Si Windows tiene ocupado ese archivo, se deja esa foto para la próxima pasada y se sigue con las demás
        try { await bajarUna(a.id, clave, cual); } catch (e) { if (!['ENOENT', 'EBUSY', 'EPERM', 'EACCES'].includes(e.code)) throw e; }
      }
    }
    for (const x of nombres) if (x.includes(`.${PC}-`) && x.endsWith('.parte') && !x.includes(`.${PC}-${process.pid}-`)) await drive(() => fsp.rm(path.join(DIR, x), { force: true }));
    estado.ultima = new Date().toISOString();
    estado.error = null;
  }

  /** Arranca las pasadas (una ahora y después cada 10 minutos). Se resuelve cuando ya se puede buscar, o a los 2 minutos. */
  function arrancar() {
    if (!DIR) return Promise.resolve();
    return new Promise((ok) => {
      const tope = setTimeout(ok, 2 * 60 * 1000);
      const listo = () => { clearTimeout(tope); ok(); };
      const vuelta = async () => {
        try { await pasada(listo); } catch (e) { estado.error = e.message; console.error('Tapas compartidas:', e.message); }
        listo();
        setTimeout(vuelta, CADA).unref();
      };
      vuelta();
    });
  }

  // Cada PC recorre la lista en un sentido, así dos abiertas a la vez no buscan lo mismo
  const sentido = huella(PC)[0] % 2 ? 'ASC' : 'DESC';
  return { estado, arrancar, pasada, traer, publicar, descartar, sentido };
}

module.exports = { crear, claveDe };

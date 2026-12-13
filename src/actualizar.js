// Actualización automática del PROGRAMA (nunca toca los datos).
// La lanza INICIAR.vbs antes de abrir el sistema. Si algo falla, deja todo como estaba.
//   node src/actualizar.js            -> busca y aplica una versión nueva. Sale con: 10 actualizó, 0 ya estaba al día,
//                                        20 no pudo consultar, 21 sin fuente, 22 falló (queda la versión de antes)
//   También la usa el botón Actualizar (F12), a través del servidor.
//   node src/actualizar.js --revertir -> vuelve a la versión anterior
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR } = require('./db');

const APP = path.join(__dirname, '..');
const DIR = path.join(DATA_DIR, 'actualizacion');
const NUEVA = path.join(DIR, 'nueva');
const ANTERIOR = path.join(DIR, 'anterior');
const LOG = path.join(DIR, 'registro.log');

fs.mkdirSync(DIR, { recursive: true });
const log = (s) => { const l = `[${new Date().toLocaleString('es-AR')}] ${s}`; console.log(l); fs.appendFileSync(LOG, l + '\r\n'); };
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const leerJson = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; } };
const comparar = (a, b) => {
  const x = String(a).split(/\D+/).map(Number), y = String(b).split(/\D+/).map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; }
  return 0;
};

function fuenteConfigurada(local) {
  if (process.env.CANTACLARO_FUENTE) return process.env.CANTACLARO_FUENTE;
  if (local?.fuente) return local.fuente;
  return leerJson(path.join(APP, 'package.json'))?.cantaClaro?.fuenteActualizaciones || '';
}

async function traer(fuente, rel, ms = 20000) {
  if (/^https?:\/\//i.test(fuente)) {
    const url = fuente.replace(/\/?$/, '/') + rel.split('/').map(encodeURIComponent).join('/') + '?t=' + Date.now();
    const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'Cache-Control': 'no-cache' } });
    if (!r.ok) throw new Error(`${r.status} al bajar ${rel}`);
    return Buffer.from(await r.arrayBuffer());
  }
  return fs.readFileSync(path.join(fuente, ...rel.split('/'))); // carpeta (Drive, pendrive, red)
}

async function actualizar() {
  const local = leerJson(path.join(APP, 'version.json')) || { version: '0', archivos: {} };
  const fuente = fuenteConfigurada(local);
  if (!fuente) { console.log('Sin fuente de actualizaciones configurada.'); return 21; }

  let remota;
  try { remota = JSON.parse((await traer(fuente, 'version.json', 6000)).toString('utf8').replace(/^\uFEFF/, '')); }
  catch (e) { log(`No se pudo consultar si hay versión nueva (${e.message}). Se sigue con la ${local.version}.`); return 20; }
  if (!remota?.archivos || comparar(remota.version, local.version) <= 0) return 0;

  log(`Hay versión nueva: ${local.version} -> ${remota.version}`);
  // 1) bajar a una carpeta aparte y verificar cada archivo
  fs.rmSync(NUEVA, { recursive: true, force: true });
  const cambian = Object.keys(remota.archivos).filter((f) => local.archivos?.[f] !== remota.archivos[f] || !fs.existsSync(path.join(APP, f)));
  for (const f of cambian) {
    const buf = await traer(fuente, f);
    if (sha(buf) !== remota.archivos[f]) throw new Error(`El archivo ${f} llegó dañado`);
    fs.mkdirSync(path.dirname(path.join(NUEVA, f)), { recursive: true });
    fs.writeFileSync(path.join(NUEVA, f), buf);
  }
  const sobran = Object.keys(local.archivos || {}).filter((f) => !(f in remota.archivos));

  // 2) copia de seguridad de los datos
  try { const c = require('./copia').hacerCopia('antes de actualizar'); log('Copia de seguridad: ' + c.ruta); }
  catch (e) { log('Aviso: no se pudo hacer la copia de datos: ' + e.message); }

  // 3) guardar la versión actual del programa para poder volver atrás
  fs.rmSync(ANTERIOR, { recursive: true, force: true });
  fs.mkdirSync(ANTERIOR, { recursive: true });
  const nuevos = [];
  for (const f of [...cambian, ...sobran]) {
    const actual = path.join(APP, f);
    if (fs.existsSync(actual)) { fs.mkdirSync(path.dirname(path.join(ANTERIOR, f)), { recursive: true }); fs.copyFileSync(actual, path.join(ANTERIOR, f)); }
    else nuevos.push(f);
  }
  if (fs.existsSync(path.join(APP, 'version.json'))) fs.copyFileSync(path.join(APP, 'version.json'), path.join(ANTERIOR, 'version.json'));
  fs.writeFileSync(path.join(ANTERIOR, '_nuevos.json'), JSON.stringify(nuevos));

  // 4) reemplazar
  try {
    for (const f of cambian) { fs.mkdirSync(path.dirname(path.join(APP, f)), { recursive: true }); fs.copyFileSync(path.join(NUEVA, f), path.join(APP, f)); }
    for (const f of sobran) fs.rmSync(path.join(APP, f), { force: true });
    fs.writeFileSync(path.join(APP, 'version.json'), JSON.stringify({ ...remota, fuente: remota.fuente || fuente }, null, 1));
  } catch (e) {
    log('Falló al reemplazar archivos (' + e.message + '): se vuelve a la versión anterior');
    revertir();
    return 22;
  }
  fs.writeFileSync(path.join(DIR, 'ultima.json'), JSON.stringify({ de: local.version, a: remota.version, fecha: new Date().toISOString(), notas: remota.notas || '' }));
  fs.rmSync(NUEVA, { recursive: true, force: true });
  log(`Actualizado a la versión ${remota.version} (${cambian.length} archivos)`);
  return 10;
}

function revertir() {
  if (!fs.existsSync(path.join(ANTERIOR, 'version.json'))) { log('No hay versión anterior guardada para volver.'); return 1; }
  const nuevos = leerJson(path.join(ANTERIOR, '_nuevos.json')) || [];
  for (const f of nuevos) fs.rmSync(path.join(APP, f), { force: true });
  const copiar = (dir, rel = '') => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = path.join(rel, e.name);
      if (e.isDirectory()) copiar(dir, r);
      else if (e.name !== '_nuevos.json') { fs.mkdirSync(path.dirname(path.join(APP, r)), { recursive: true }); fs.copyFileSync(path.join(dir, r), path.join(APP, r)); }
    }
  };
  copiar(ANTERIOR);
  const v = leerJson(path.join(APP, 'version.json'))?.version;
  fs.writeFileSync(path.join(DIR, 'ultima.json'), JSON.stringify({ revertida: true, a: v, fecha: new Date().toISOString() }));
  log(`La versión nueva no arrancó: se volvió a la ${v}`);
  return 0;
}

if (process.argv.includes('--revertir')) process.exit(revertir());
actualizar().then((c) => process.exit(c)).catch((e) => { log('Actualización cancelada, sigue la versión actual: ' + e.message); process.exit(22); });

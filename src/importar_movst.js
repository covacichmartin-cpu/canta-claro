// Historial completo de movimientos de stock de CHALTEN (MOV_ST, 2004 a 20/09/2019).
// - Se vincula con los artículos por COD_ART (código exacto). Los movimientos de códigos que no existen se cuentan y se saltean.
// - NO cambia el stock de ningún artículo: es solo historial (stock_resultante queda vacío).
// - Reemplaza los movimientos CHALTEN cargados antes desde copias parciales (2018-2019), que tenían cantidades dañadas.
// - Lo llama el servidor solo al abrir, si el archivo está y todavía no se cargó (con copia de seguridad antes),
//   y también se puede correr a mano:  node src/importar_movst.js [--prueba]   (el programa tiene que estar cerrado)
// El .dbf solo se lee.
const fs = require('fs');
const path = require('path');
const { readDbf } = require('./dbf');

const DIR_2019 = process.env.CHALTEN_2019_DIR || path.join(__dirname, '..', '..', 'BACKUP-2019');
const ARCHIVO = path.join(DIR_2019, 'MOV_ST.dbf');
const CLAVE = 'movst_completo'; // en la tabla config: firma del archivo ya cargado

// Tipos de comprobante de MOV_ST (interpretación a partir de los datos y de MOV_CAJA):
//   1 = factura A, 2 = factura B, G = factura B (punto de venta 2), 3 = remito / comprobante interno (sin importe en caja),
//   8 = ingreso de mercadería (proveedor / remito), C = consignación (nombre de la persona).
const TIPOS_CHALTEN = ['venta_chalten', 'mov_chalten', 'remito_chalten', 'ingreso_chalten'];

function firma(archivo = ARCHIVO) {
  const st = fs.statSync(archivo);
  return `${st.size}`;
}

function pendiente(db, archivo = ARCHIVO) {
  if (!fs.existsSync(archivo)) return false;
  try {
    const v = db.prepare('SELECT valor FROM config WHERE clave = ?').get(CLAVE);
    return !v || v.valor !== firma(archivo);
  } catch { return true; }
}

function clasificar(r) {
  const t = r.TIPO, c = r.CANTIDAD || 0, d = (r.DESCRIPC || '').replace(/"/g, '');
  if (t === '1' || t === '2' || t === 'G') {
    const letra = (r.DESCRIPC || '').match(/^"(\w)"/)?.[1] || (t === '1' ? 'A' : 'B');
    const num = d.replace(/^\w(?=\d)/, '');
    return c < 0 ? ['venta_chalten', `factura ${letra} ${num}`] : ['mov_chalten', `devolución factura ${letra} ${num}`];
  }
  if (t === '3') return ['remito_chalten', `remito ${d}`];
  if (t === '8') return ['ingreso_chalten', c < 0 ? `salida a proveedor ${d}` : `ingreso ${d}`];
  if (t === 'C') return ['mov_chalten', `consignación ${d}`];
  return ['mov_chalten', `comprobante ${t} ${d}`.trim()];
}

/** Carga los movimientos dentro de una transacción ya abierta por quien llama. Devuelve un resumen. */
function cargar(db, archivo = ARCHIVO) {
  const t = readDbf(archivo);
  try { db.exec('ALTER TABLE movimientos_stock ADD COLUMN importe REAL'); } catch {}
  const idDe = new Map(db.prepare('SELECT id, cod_art FROM articulos').all().map((a) => [a.cod_art, a.id]));
  db.exec(`DELETE FROM movimientos_stock WHERE tipo IN (${TIPOS_CHALTEN.map((x) => `'${x}'`).join(',')})`);
  const ins = db.prepare('INSERT INTO movimientos_stock (articulo_id, fecha, tipo, cantidad, stock_resultante, nota, importe) VALUES (?,?,?,?,NULL,?,?)');
  const filas = t.rows.filter((r) => r.FECHA && r.COD_ART && /^[\x20-\x7e\u00a0-\uffff]+$/.test(r.COD_ART))
    .map((r, i) => [r, i]).sort((a, b) => a[0].FECHA.localeCompare(b[0].FECHA) || a[1] - b[1]).map(([r]) => r);
  const res = { archivo, registros: t.rows.length, invalidos: t.rows.length - filas.length, cargados: 0, sin_articulo: 0,
    codigos_sin_articulo: 0, desde: null, hasta: null, por_tipo: {}, ejemplos_sin_articulo: [] };
  const sinArt = new Map();
  for (const r of filas) {
    const id = idDe.get(r.COD_ART);
    if (!id) { res.sin_articulo++; sinArt.set(r.COD_ART, (sinArt.get(r.COD_ART) || 0) + 1); continue; }
    const [tipo, comp] = clasificar(r);
    const imp = r.MS_IMPORTE ? r.MS_IMPORTE : null;
    ins.run(id, r.FECHA, tipo, Math.round(r.CANTIDAD || 0), `CHALTEN ${comp}${imp ? ' · $' + imp : ''}`, imp);
    res.cargados++;
    res.por_tipo[tipo] = (res.por_tipo[tipo] || 0) + 1;
    if (!res.desde || r.FECHA < res.desde) res.desde = r.FECHA;
    if (!res.hasta || r.FECHA > res.hasta) res.hasta = r.FECHA;
  }
  res.codigos_sin_articulo = sinArt.size;
  res.ejemplos_sin_articulo = [...sinArt].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([c, n]) => `${c} (${n})`);
  db.exec('CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT)');
  db.prepare('INSERT OR REPLACE INTO config (clave, valor) VALUES (?, ?)').run(CLAVE, firma(archivo));
  db.prepare("INSERT OR REPLACE INTO config (clave, valor) VALUES ('movst_cargado', datetime('now','localtime'))").run();
  return res;
}

function guardarResultado(res) {
  try {
    const { COPIAS_DIR } = require('./copia');
    fs.mkdirSync(COPIAS_DIR, { recursive: true });
    const f = path.join(COPIAS_DIR, 'carga_movimientos_resultado.txt');
    fs.writeFileSync(f, `Carga de movimientos Canta Claro (sistema viejo) ${new Date().toLocaleString('es-AR')}\r\n${JSON.stringify(res, null, 2).replace(/\n/g, '\r\n')}\r\n`);
    return f;
  } catch { return null; }
}

/** Para el arranque del programa: si hace falta, copia de seguridad + carga. Devuelve el resumen o null. */
function cargarSiFalta(db, avisar = console.log) {
  if (!pendiente(db)) return null;
  avisar('Cargando el historial de movimientos de Canta Claro (sistema viejo, 2004-2019)...');
  const { hacerCopia } = require('./copia');
  const c = hacerCopia('antes de cargar movimientos Canta Claro');
  avisar('Copia de seguridad: ' + c.ruta);
  const t0 = Date.now();
  db.exec('BEGIN');
  let res;
  try { res = cargar(db); db.exec('COMMIT'); } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
  res.copia = c.ruta;
  res.segundos = Math.round((Date.now() - t0) / 1000);
  res.resultado_en = guardarResultado(res);
  avisar('Movimientos de Canta Claro (sistema viejo) cargados: ' + JSON.stringify(res));
  return res;
}

module.exports = { cargar, cargarSiFalta, pendiente, ARCHIVO, TIPOS_CHALTEN };

if (require.main === module) {
  const { abrir } = require('./db');
  const prueba = process.argv.includes('--prueba');
  if (!fs.existsSync(ARCHIVO)) { console.error('No encuentro ' + ARCHIVO); process.exit(1); }
  const db = abrir();
  if (prueba) {
    db.exec('BEGIN');
    const res = cargar(db);
    db.exec('ROLLBACK');
    console.log(JSON.stringify(res, null, 2)); console.log('PRUEBA: no se guardó nada.');
  } else {
    try { db.exec("DELETE FROM config WHERE clave = 'movst_completo'"); } catch {}
    console.log(JSON.stringify(cargarSiFalta(db), null, 2));
  }
  db.close();
}

// Carga la base CHALTEN de 2019 (recuperada) sobre la base actual, sin perder lo hecho en el sistema nuevo.
// - Artículos: se actualizan por código (se conservan fotos, precios por canal, web/ML y artículos dados de alta acá).
//   Los artículos que ya no están en 2019 se borran, salvo que tengan fotos, precios propios, movimientos, etc.
//   Si en 2019 un código aparece repetido con otro disco, el otro se carga como "<código> (2)".
// - Precios (lista Público) y códigos de precio: los de 2019 reemplazan a los de 2017.
// - Stock: existencia de CHALTEN al 20/09/2019 (sucursal 16); los negativos quedan en 0.
// - Movimientos de stock (MOV_ST: el completo 2004-2019 si está, si no las copias parciales 2018-2019) y movimientos de caja (MOV_CAJA, 2004-2019) como historial.
// Los .dbf solo se leen. Antes de tocar nada hace una copia de seguridad.
// Uso: node src/importar2019.js [carpeta]            (el programa tiene que estar cerrado)
//      node src/importar2019.js [carpeta] --prueba   (hace todo y deshace al final; no cambia nada)
const fs = require('fs');
const path = require('path');
const { readDbf } = require('./dbf');
const { abrir, ESQUEMA, VISTA, DB_PATH, normalizar } = require('./db');

const args = process.argv.slice(2);
const PRUEBA = args.includes('--prueba');
const DIR = args.find((a) => !a.startsWith('--')) || path.join(__dirname, '..', '..', 'BACKUP-2019');
const HASTA = '2019-09-20';
const FUENTES = {
  articulo: 'ARTICULO.DBF',
  stock: 'STOCK.DBF',
  precios: 'PRECIOS.DBF',
  codpr: 'COD_PR.DBF',
  sellos: 'SELLOS.DBF',
  movst: ['MST_TMP.DBF', 'MSTT.DBF', 'MSTR.DBF', 'MSTS.DBF'],
  caja: 'MOV_CAJA.DBF',
};

const leer = (n) => {
  const p = path.join(DIR, n);
  if (!fs.existsSync(p)) throw new Error(`No encuentro ${p}`);
  return readDbf(p);
};

// Lee también los registros marcados como borrados (para la caja de 2018-2019, que quedó así)
function leerConBorrados(n) {
  const p = path.join(DIR, n);
  const t = readDbf(p);
  const buf = fs.readFileSync(p);
  const h = buf.readUInt16LE(8), rl = buf.readUInt16LE(10);
  const borrados = [];
  for (let i = 0; i < t.total; i++) {
    const s = h + i * rl;
    if (s + rl > buf.length) break;
    if (buf[s] !== 0x2a) continue;
    const copia = Buffer.from(buf.slice(s, s + rl)); copia[0] = 0x20;
    const tmp = Buffer.concat([buf.slice(0, h), copia]); tmp.writeUInt32LE(1, 4);
    const f = path.join(require('os').tmpdir(), 'cc_reg.dbf'); fs.writeFileSync(f, tmp);
    borrados.push(readDbf(f).rows[0]);
  }
  return { vivos: t.rows, borrados };
}

const fechaOk = (f) => (f && f >= '1980-01-01' && f <= '2019-09-21' ? f : null);
const fechaDe = (r) => [fechaOk(r.ULT_VENTA), fechaOk(r.FECHA_ALTA)].filter(Boolean).sort().pop() || '';

function main() {
  if (!fs.existsSync(DB_PATH)) throw new Error(`No hay base en ${DB_PATH}`);
  console.log(`Leyendo CHALTEN 2019 de ${DIR} (solo lectura)...`);
  const art = leer(FUENTES.articulo), stk = leer(FUENTES.stock), pre = leer(FUENTES.precios), cod = leer(FUENTES.codpr);
  const sel = leer(FUENTES.sellos);

  if (!PRUEBA) {
    const { hacerCopia } = require('./copia');
    const c = hacerCopia('antes de cargar 2019');
    console.log('Copia de seguridad:', c.ruta);
  }

  const db = abrir();
  db.exec(ESQUEMA);
  for (const c of ['tapa', 'contratapa', 'mb_release', 'origen']) { try { db.exec(`ALTER TABLE articulos ADD COLUMN ${c} TEXT`); } catch {} }
  for (const c of ['discogs_neto', 'discogs_precio_manual', 'precio_ml']) { try { db.exec(`ALTER TABLE articulos ADD COLUMN ${c} REAL`); } catch {} }
  db.exec('CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT)');
  db.exec(VISTA);
  const uno = (s, ...a) => db.prepare(s).get(...a);
  const antes = {
    articulos: uno('SELECT COUNT(*) n FROM articulos').n,
    con_stock: uno('SELECT COUNT(*) n FROM articulos WHERE stock > 0').n,
    fotos: uno('SELECT COUNT(*) n FROM articulos WHERE tapa IS NOT NULL').n,
    nuevos: uno("SELECT COUNT(*) n FROM articulos WHERE origen = 'nuevo'").n,
    precios: uno('SELECT COUNT(*) n FROM precios').n,
  };

  db.exec('BEGIN');
  try {
    // ---------- Precios ----------
    const insC = db.prepare('INSERT INTO codigos_precio (cod_precio, tipo, sello, serie, costo) VALUES (?,?,?,?,?) ON CONFLICT(cod_precio) DO UPDATE SET tipo=excluded.tipo, sello=excluded.sello, serie=excluded.serie, costo=excluded.costo');
    const codigos2019 = new Set();
    for (const r of cod.rows) if (r.COD_PRECIO) { insC.run(r.COD_PRECIO, r.TIPO || null, r.SELLO || null, r.SERIE || null, r.PR_COSTO); codigos2019.add(r.COD_PRECIO); }
    db.exec('DELETE FROM precios WHERE lista = 1');
    const insP = db.prepare('INSERT OR REPLACE INTO precios (cod_precio, lista, precio) VALUES (?,?,?)');
    const insC0 = db.prepare('INSERT OR IGNORE INTO codigos_precio (cod_precio) VALUES (?)');
    let nPrecios = 0;
    for (const r of pre.rows) if (r.COD_PRECIO && r.LISTA === 1 && r.PRECIO != null) {
      insC0.run(r.COD_PRECIO); codigos2019.add(r.COD_PRECIO); insP.run(r.COD_PRECIO, 1, r.PRECIO); nPrecios++;
    }

    // ---------- Stock 2019 por código (sucursal 16) ----------
    const stock = new Map(), filasStock = new Map();
    for (const r of stk.rows) {
      if (!r.COD_ART) continue;
      stock.set(r.COD_ART, (stock.get(r.COD_ART) || 0) + (r.EXISTENCIA || 0));
      filasStock.set(r.COD_ART, (filasStock.get(r.COD_ART) || 0) + 1);
    }

    // ---------- Artículos ----------
    const grupos = new Map();
    let sinCodigo = 0;
    art.rows.forEach((r, i) => {
      if (!r.COD_ART) { sinCodigo++; return; }
      r._i = i;
      if (!grupos.has(r.COD_ART)) grupos.set(r.COD_ART, []);
      grupos.get(r.COD_ART).push(r);
    });
    const actuales = new Map(db.prepare('SELECT id, cod_art, artista, titulo, origen FROM articulos').all().map((a) => [a.cod_art, a]));
    const cargar = []; // [codigoFinal, registro, existencia]
    let repetidos = 0;
    for (const [codigo, regs] of grupos) {
      if (regs.length === 1) { cargar.push([codigo, regs[0], stock.has(codigo) ? stock.get(codigo) : (regs[0].EXIST_TOT ?? 0)]); continue; }
      repetidos += regs.length - 1;
      const viejo = actuales.get(codigo);
      const mismo = (r) => viejo && normalizar(r.ARTISTA) === normalizar(viejo.artista) && normalizar(r.TITULO) === normalizar(viejo.titulo);
      const orden = [...regs].sort((a, b) => (mismo(b) - mismo(a)) || fechaDe(b).localeCompare(fechaDe(a)) || (b._i - a._i));
      // Mismo disco repetido: se queda uno solo. Discos distintos con el mismo código: se cargan todos.
      const vistos = new Set();
      let n = 1;
      for (const r of orden) {
        const clave = normalizar(r.ARTISTA + '|' + r.TITULO);
        if (vistos.has(clave)) continue;
        vistos.add(clave);
        cargar.push([n === 1 ? codigo : `${codigo} (${n})`, r, r.EXIST_TOT ?? 0]); // en repetidos, la existencia de cada ficha
        n++;
      }
    }

    const upd = db.prepare(`UPDATE articulos SET tipo=?, sello_nro=?, artista=?, titulo=?, upc=?, prodno_arg=?, prodno_usa=?, genero=?, cod_precio=?,
      stock=?, stock_2017=?, precio_ficha_2017=?, ult_venta=?, fecha_alta=?, busqueda=?, actualizado=datetime('now','localtime') WHERE id=?`);
    const ins = db.prepare(`INSERT INTO articulos (cod_art, tipo, sello_nro, artista, titulo, upc, prodno_arg, prodno_usa, genero, cod_precio,
      stock, stock_2017, precio_ficha_2017, ult_venta, fecha_alta, busqueda, actualizado) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?, datetime('now','localtime'))`);
    const idDe = new Map(); // código CHALTEN original -> id del artículo principal
    let actualizados = 0, nuevos2019 = 0, negativos = 0, respetadosNuevos = 0;
    const codigosCargados = new Set();
    for (const [codigo, r, existencia] of cargar) {
      const ex = Math.round(existencia || 0);
      if (ex < 0) negativos++;
      const vals = [r.TIPO, r.SELLO_NRO, r.ARTISTA, r.TITULO, r.ST_UPCCODE || null, r.PRODNO_ARG || null, r.PRODNO_USA || null,
        r.ST_GENERO || null, r.COD_PRECIO || null, Math.max(0, ex), ex, r.PRECIO || null, fechaOk(r.ULT_VENTA), fechaOk(r.FECHA_ALTA),
        normalizar([r.ARTISTA, r.TITULO, r.SELLO_NRO, codigo, r.ST_UPCCODE, r.PRODNO_ARG, r.ST_GENERO].join(' '))];
      const viejo = actuales.get(codigo);
      let id;
      if (viejo && viejo.origen === 'nuevo') { respetadosNuevos++; continue; } // un alta del sistema nuevo no se pisa
      if (viejo) { upd.run(...vals, viejo.id); id = viejo.id; actualizados++; }
      else { id = Number(ins.run(codigo, ...vals).lastInsertRowid); nuevos2019++; }
      codigosCargados.add(codigo);
      if (codigo === r.COD_ART) idDe.set(codigo, id);
    }

    // Artículos que ya no están en CHALTEN 2019
    const protegido = `(origen IS 'nuevo' OR tapa IS NOT NULL OR contratapa IS NOT NULL OR publicado_web IS 1 OR ml_estado IS NOT NULL
      OR precio_propio IS NOT NULL OR precio_ml IS NOT NULL OR discogs_neto IS NOT NULL OR discogs_precio_manual IS NOT NULL
      OR EXISTS (SELECT 1 FROM movimientos_stock m WHERE m.articulo_id = articulos.id))`;
    const sobran = db.prepare('SELECT id, cod_art FROM articulos').all().filter((a) => !codigosCargados.has(a.cod_art));
    const sobranIds = new Set(sobran.map((a) => a.id));
    const conservados = db.prepare(`SELECT id, cod_art, artista, titulo FROM articulos WHERE ${protegido}`).all().filter((a) => sobranIds.has(a.id));
    const del = db.prepare(`DELETE FROM articulos WHERE id = ? AND NOT ${protegido}`);
    let borrados = 0;
    for (const a of sobran) borrados += Number(del.run(a.id).changes);

    // Códigos de precio de 2017 que no están en 2019 y ya no usa ningún artículo
    const delC = db.prepare('DELETE FROM codigos_precio WHERE cod_precio = ? AND cod_precio NOT IN (SELECT cod_precio FROM precios) AND cod_precio NOT IN (SELECT cod_precio FROM articulos WHERE cod_precio IS NOT NULL)');
    for (const c of db.prepare('SELECT cod_precio FROM codigos_precio').all()) if (!codigos2019.has(c.cod_precio)) delC.run(c.cod_precio);

    // ---------- Movimientos de stock 2018-2019 ----------
    // Hay varias copias parciales de MOV_ST: se juntan sin duplicar (para cada movimiento, la mayor cantidad de veces que aparece en una copia).
    const veces = new Map();
    for (const f of FUENTES.movst) {
      if (!fs.existsSync(path.join(DIR, f))) continue;
      const local = new Map();
      for (const r of leer(f).rows) {
        const k = JSON.stringify([r.FECHA, r.TIPO, r.DESCRIPC, r.COD_ART, r.CANTIDAD, r.MS_IMPORTE]);
        local.set(k, (local.get(k) || 0) + 1);
      }
      for (const [k, n] of local) veces.set(k, Math.max(veces.get(k) || 0, n));
    }
    const movs = [];
    for (const [k, n] of veces) for (let i = 0; i < n; i++) movs.push(JSON.parse(k));
    movs.sort((a, b) => (a[0] || '').localeCompare(b[0] || ''));
    db.exec("DELETE FROM movimientos_stock WHERE tipo IN ('venta_chalten', 'mov_chalten', 'stock_chalten')");
    const insM = db.prepare('INSERT INTO movimientos_stock (articulo_id, fecha, tipo, cantidad, stock_resultante, nota) VALUES (?,?,?,?,NULL,?)');
    let nMov = 0, movSinArt = 0;
    for (const [fecha, tipo, desc, codigo, cant, imp] of movs) {
      const id = idDe.get(codigo);
      if (!id || !fecha) { movSinArt++; continue; }
      const comp = tipo === '2' ? `factura ${desc.replace(/"/g, '')}` : `comprobante ${desc}`;
      insM.run(id, fecha, cant < 0 ? 'venta_chalten' : 'mov_chalten', cant || 0, `CHALTEN ${comp}${imp ? ' · $' + imp : ''}`);
      nMov++;
    }
    // Una línea por artículo con stock, para que la ficha muestre de dónde salió
    const insS = db.prepare(`INSERT INTO movimientos_stock (articulo_id, fecha, tipo, cantidad, stock_resultante, nota)
      SELECT id, '${HASTA} 23:59:00', 'stock_chalten', stock, stock, 'Stock de CHALTEN al 20/09/2019' FROM articulos WHERE stock > 0 AND origen IS NULL`);
    insS.run();
    // Si está el MOV_ST completo (2004-2019), reemplaza a las copias parciales de arriba
    const movst = require('./importar_movst');
    const movCompleto = fs.existsSync(movst.ARCHIVO) ? movst.cargar(db) : null;

    // ---------- Sellos ----------
    db.exec('CREATE TABLE IF NOT EXISTS sellos (sello TEXT PRIMARY KEY, distr_arg TEXT, distr_ext TEXT, nro_cuenta TEXT)');
    const insSe = db.prepare('INSERT OR REPLACE INTO sellos VALUES (?,?,?,?)');
    for (const r of sel.rows) if (r.SELLO) insSe.run(r.SELLO, r.DISTR_ARG || null, r.DISTR_EXT || null, r.NRO_CUENTA || null);

    // ---------- Caja CHALTEN (historial, solo consulta) ----------
    db.exec(`CREATE TABLE IF NOT EXISTS caja_chalten (
      id INTEGER PRIMARY KEY, fecha TEXT, hora TEXT, tipo TEXT, identific TEXT, forma_pago TEXT, descripc TEXT,
      importe REAL, importe_us REAL, sucursal INTEGER, punto_venta INTEGER, neto REAL, imp_int REAL, iva REAL, iva_rni REAL, costo REAL,
      cliente TEXT, direccion TEXT, localidad TEXT, cat_iva TEXT, cuit TEXT,
      borrado_en_chalten INTEGER NOT NULL DEFAULT 0)`);
    db.exec('DELETE FROM caja_chalten');
    const caja = leerConBorrados(FUENTES.caja);
    const insK = db.prepare('INSERT INTO caja_chalten (fecha, hora, tipo, identific, forma_pago, descripc, importe, importe_us, sucursal, punto_venta, neto, imp_int, iva, iva_rni, costo, cliente, direccion, localidad, cat_iva, cuit, borrado_en_chalten) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const filasCaja = [...caja.vivos.map((r) => [r, 0]), ...caja.borrados.map((r) => [r, 1])]
      .sort((a, b) => ((a[0].FECHA || '') + (a[0].HORA || '')).localeCompare((b[0].FECHA || '') + (b[0].HORA || '')));
    for (const [r, b] of filasCaja) insK.run(r.FECHA, r.HORA || null, r.TIPO || null, r.IDENTIFIC || null, r.FORMA_PAGO || null, r.DESCRIPC || null,
      r.IMPORTE_AU, r.IMPORTE_US, r.SUC_NRO, r.SUC_PV, r.MC_NGR, r.MC_II, r.MC_IVA18, r.MC_IVA9, r.MC_COSTO,
      r.MC_COMPR || null, r.MC_DIRECC || null, r.MC_LOCALID || null, r.MC_CATIVA || null, r.MC_CUIT || null, b);
    db.exec('CREATE INDEX IF NOT EXISTS ix_caja_fecha ON caja_chalten(fecha)');

    db.prepare("INSERT OR REPLACE INTO config (clave, valor) VALUES ('chalten_hasta', ?)").run(HASTA);
    db.prepare("INSERT OR REPLACE INTO config (clave, valor) VALUES ('chalten_importado', datetime('now','localtime'))").run();

    const despues = {
      articulos: uno('SELECT COUNT(*) n FROM articulos').n,
      con_stock: uno('SELECT COUNT(*) n FROM articulos WHERE stock > 0').n,
      unidades: uno('SELECT COALESCE(SUM(stock),0) n FROM articulos WHERE stock > 0').n,
      fotos: uno('SELECT COUNT(*) n FROM articulos WHERE tapa IS NOT NULL').n,
      nuevos: uno("SELECT COUNT(*) n FROM articulos WHERE origen = 'nuevo'").n,
      sin_precio: uno('SELECT COUNT(*) n FROM v_articulos WHERE precio_publico IS NULL').n,
      sin_precio_con_stock: uno('SELECT COUNT(*) n FROM v_articulos WHERE precio_publico IS NULL AND stock > 0').n,
      ult_venta: uno('SELECT MAX(ult_venta) f FROM articulos').f,
    };
    const fotosMal = db.prepare('SELECT cod_art, artista, titulo, tapa FROM articulos WHERE tapa IS NOT NULL').all();

    const resumen = {
      prueba: PRUEBA, antes, despues,
      articulos_2019: { registros: art.rows.length, sin_codigo: sinCodigo, actualizados, agregados: nuevos2019, codigos_repetidos: repetidos,
        cargados_con_codigo_2: cargar.filter(([c]) => / \(\d+\)$/.test(c)).length, stock_negativo_a_0: negativos, altas_nuevas_respetadas: respetadosNuevos },
      borrados_no_estan_en_2019: borrados,
      conservados_no_estan_en_2019: conservados.map((a) => `${a.cod_art} ${a.artista} - ${a.titulo}`),
      precios_lista_publico: nPrecios,
      movimientos_stock_chalten: nMov, movimientos_sin_articulo: movSinArt,
      movimientos_completos_2004_2019: movCompleto,
      caja_chalten: { vivos: caja.vivos.length, recuperados_de_borrados: caja.borrados.length },
      sellos: sel.rows.length,
      fotos: fotosMal.map((a) => `${a.cod_art}: ${a.artista} - ${a.titulo}`),
    };
    console.log(JSON.stringify(resumen, null, 2));
    if (PRUEBA) { db.exec('ROLLBACK'); console.log('PRUEBA: no se guardó nada.'); }
    else { db.exec('COMMIT'); console.log('Listo: base CHALTEN 2019 cargada.'); }
  } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
  db.close();
}

main();

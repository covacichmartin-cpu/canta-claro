// Importa artículos y precios de CHALTEN (.dbf) a SQLite.
// Los .dbf se LEEN solamente; nunca se modifican.
// Uso: node src/importar.js            (si la base ya existe, no hace nada)
//      node src/importar.js --forzar   (borra la base y vuelve a importar: se pierden los cambios hechos)
const fs = require('fs');
const path = require('path');
const { readDbf } = require('./dbf');
const { abrir, ESQUEMA, VISTA, DB_PATH, VENTAS_DIR, normalizar } = require('./db');

function main() {
  const forzar = process.argv.includes('--forzar');
  if (fs.existsSync(DB_PATH) && !forzar) {
    console.log(`La base ya existe en ${DB_PATH}. Para reimportar desde cero: node src/importar.js --forzar`);
    return;
  }
  for (const ext of ['', '-wal', '-shm']) fs.rmSync(DB_PATH + ext, { force: true });

  const f = (n) => {
    const p = path.join(VENTAS_DIR, n);
    if (!fs.existsSync(p)) throw new Error(`No encuentro ${p}`);
    return readDbf(p);
  };
  console.log(`Leyendo tablas de ${VENTAS_DIR} (solo lectura)...`);
  const art = f('ARTICULO.DBF'), pre = f('PRECIOS.DBF'), cod = f('COD_PR.DBF'), lpr = f('COD_LPR.DBF'), stk = f('STOCK.DBF');

  const db = abrir();
  db.exec(ESQUEMA);
  db.exec(VISTA);
  db.exec('BEGIN');
  const insL = db.prepare('INSERT OR REPLACE INTO listas (lista, nombre) VALUES (?, ?)');
  for (const r of lpr.rows) insL.run(r.LISTA, r.DESCRIPC);

  const insC = db.prepare('INSERT OR IGNORE INTO codigos_precio (cod_precio, tipo, sello, serie, costo) VALUES (?,?,?,?,?)');
  for (const r of cod.rows) if (r.COD_PRECIO) insC.run(r.COD_PRECIO, r.TIPO, r.SELLO, r.SERIE, r.PR_COSTO);

  const insP = db.prepare('INSERT OR REPLACE INTO precios (cod_precio, lista, precio) VALUES (?,?,?)');
  let precios = 0;
  for (const r of pre.rows) if (r.COD_PRECIO && r.LISTA && r.PRECIO != null) {
    insC.run(r.COD_PRECIO, null, null, null, null); // por si el código no está en COD_PR
    insP.run(r.COD_PRECIO, r.LISTA, r.PRECIO); precios++;
  }

  const stock2017 = new Map();
  for (const r of stk.rows) stock2017.set(r.COD_ART, (stock2017.get(r.COD_ART) || 0) + (r.EXISTENCIA || 0));

  const insA = db.prepare(`INSERT OR IGNORE INTO articulos
    (cod_art, tipo, sello_nro, artista, titulo, upc, prodno_arg, prodno_usa, genero, cod_precio,
     stock, stock_2017, precio_ficha_2017, ult_venta, fecha_alta, busqueda, actualizado)
    VALUES (?,?,?,?,?,?,?,?,?,?, NULL,?,?,?,?,?, datetime('now','localtime'))`);
  let ok = 0, dup = 0;
  for (const r of art.rows) {
    if (!r.COD_ART) continue;
    const ult = r.ULT_VENTA && r.ULT_VENTA <= '2017-12-31' ? r.ULT_VENTA : null; // hay fechas basura (ej. 2222)
    const busq = normalizar([r.ARTISTA, r.TITULO, r.SELLO_NRO, r.COD_ART, r.ST_UPCCODE, r.PRODNO_ARG, r.ST_GENERO].join(' '));
    const res = insA.run(r.COD_ART, r.TIPO, r.SELLO_NRO, r.ARTISTA, r.TITULO, r.ST_UPCCODE || null, r.PRODNO_ARG || null,
      r.PRODNO_USA || null, r.ST_GENERO || null, r.COD_PRECIO || null,
      stock2017.has(r.COD_ART) ? stock2017.get(r.COD_ART) : (r.EXIST_TOT ?? null),
      r.PRECIO || null, ult, r.FECHA_ALTA, busq);
    if (res.changes) ok++; else dup++;
  }
  db.exec('COMMIT');

  const sinPrecio = db.prepare('SELECT COUNT(*) n FROM v_articulos WHERE precio_publico IS NULL').get().n;
  console.log(`Listo. Base: ${DB_PATH}`);
  console.log(`  Artículos importados: ${ok} (borrados en CHALTEN, omitidos: ${art.deleted}; códigos repetidos: ${dup})`);
  console.log(`  Precios de lista: ${precios} | Artículos sin precio de lista: ${sinPrecio}`);
  console.log(`  Stock actual: vacío ("sin contar") en todos. El stock de 2017 queda como referencia.`);
  db.close();
}

main();

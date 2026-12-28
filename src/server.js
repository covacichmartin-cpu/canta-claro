// Servidor web local: API JSON + archivos de /public. Sin dependencias externas.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { abrir, ESQUEMA, VISTA, DB_PATH, DATA_DIR, normalizar } = require('./db');
const discogs = require('./discogs');
const usuarios = require('./usuarios');
const drive = require('./copias_drive');
const licencia = require('./licencia');
const SOLO_VER = process.env.CANTACLARO_SOLO_VER || ''; // nombre de la base ajena, cuando se abre solo para mirar (ver_base.js)

if (!fs.existsSync(DB_PATH)) {
  console.log('No hay base todavía: importando desde el sistema viejo de Canta Claro...');
  require('child_process').execFileSync(process.execPath, ['--no-warnings', path.join(__dirname, 'armar2019.js')], { stdio: 'inherit' });
}
// Base CHALTEN 2019: si en esta PC todavía no se cargó, se carga sola (el importador hace copia de seguridad antes)
try {
  const { DatabaseSync } = require('node:sqlite');
  const d0 = new DatabaseSync(DB_PATH);
  let falta2019;
  try { falta2019 = !d0.prepare("SELECT valor FROM config WHERE clave = 'chalten_hasta'").get(); } catch { falta2019 = true; }
  d0.close();
  const dir2019 = process.env.CHALTEN_2019_DIR || path.join(__dirname, '..', '..', 'BACKUP-2019');
  if (falta2019 && fs.existsSync(path.join(dir2019, 'ARTICULO.DBF'))) {
    console.log('Falta la base 2019 de Canta Claro (sistema viejo) en esta PC: cargándola...');
    require('child_process').execFileSync(process.execPath, ['--no-warnings', path.join(__dirname, 'importar2019.js'), dir2019], { stdio: 'inherit' });
  }
} catch (e) { console.error('No se pudo cargar la base 2019 de Canta Claro (sistema viejo):', e.message); }
const db = abrir();
db.exec(ESQUEMA);
const tapas = require('./buscar_tapas');
tapas.columnas(db); // tapa, contratapa y de dónde salieron
try { db.exec('ALTER TABLE articulos ADD COLUMN origen TEXT'); } catch {}
for (const c of ['discogs_neto', 'discogs_precio_manual', 'precio_ml']) { try { db.exec(`ALTER TABLE articulos ADD COLUMN ${c} REAL`); } catch {} }
// Precio sugerido 2026/2027 (prueba de precios de mercado): no pisa Público ni ML/Web
try { db.exec('ALTER TABLE articulos ADD COLUMN precio_2026 REAL'); } catch {}
try { db.exec('ALTER TABLE articulos ADD COLUMN precio_2026_nota TEXT'); } catch {}
for (const [c, t] of [['moneda', "TEXT DEFAULT 'ARS'"], ['comision_dev', 'REAL']]) { try { db.exec(`ALTER TABLE pedidos ADD COLUMN ${c} ${t}`); } catch {} }
db.exec(VISTA);
db.exec('CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT)');
// Importe de cada movimiento (las ventas de CHALTEN lo traen en la nota: "... · $380")
try { db.exec('ALTER TABLE movimientos_stock ADD COLUMN importe REAL'); } catch {}
db.exec(`UPDATE movimientos_stock SET importe = CAST(substr(nota, instr(nota, ' · $') + 4) AS REAL)
  WHERE importe IS NULL AND tipo LIKE '%chalten' AND instr(nota, ' · $') > 0`);
db.exec('CREATE INDEX IF NOT EXISTS ix_mov_fecha ON movimientos_stock(fecha)');
db.exec('CREATE INDEX IF NOT EXISTS ix_mov_art ON movimientos_stock(articulo_id)');
// Historial completo de movimientos CHALTEN 2004-2019: si el archivo está y todavía no se cargó en esta PC, se carga solo (copia antes)
try { require('./importar_movst').cargarSiFalta(db); } catch (e) { console.error('No se pudo cargar el historial de movimientos de Canta Claro (sistema viejo):', e.message); }
const TAPAS = path.join(DATA_DIR, 'tapas');
// Tapas compartidas entre las PCs por el Drive. Si algo falla, el programa sigue con las de esta PC.
let compartidas = { estado: { activo: false }, sentido: 'ASC', arrancar: async () => {}, traer: async () => false, publicar: async () => {}, descartar: async () => {} };
try { compartidas = require('./tapas_compartidas').crear(db); } catch (e) { console.error('Sin tapas compartidas:', e.message); }

const PORT = Number(process.env.PORT) || 3019;
const PUBLIC = path.join(__dirname, '..', 'public');
const TIPOS = { CD: 'CD', CS: 'Casete', DV: 'DVD', VI: 'Video', LP: 'Vinilo', LB: 'Libro', OT: 'Otros', DD: 'DD' };

// ---------- helpers ----------
function send(res, code, data) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
function body(req) {
  return new Promise((ok, fail) => {
    let s = '';
    req.on('data', (c) => (s += c));
    req.on('end', () => { try { ok(s ? JSON.parse(s) : {}); } catch (e) { fail(e); } });
  });
}
const num = (v) => (v === '' || v === null || v === undefined ? null : Number(v));
const articulo = (id) => db.prepare('SELECT * FROM v_articulos WHERE id = ?').get(id);
const guardarPdf = (nombre, pdf) => {
  try {
    const dir = process.env.DISQUERIA_LISTADOS || path.join(require('os').homedir(), 'Documents', 'Canta Claro - Listados');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, nombre), pdf);
    return path.join(dir, nombre);
  } catch (e) { console.error('No se pudo guardar la copia del listado:', e.message); return ''; }
};
const selloHora = (d = new Date()) => `${d.toISOString().slice(0, 10)} ${String(d.getHours()).padStart(2, '0')}.${String(d.getMinutes()).padStart(2, '0')}.${String(d.getSeconds()).padStart(2, '0')}`;

const CAMPOS = { sello: 'sello_nro', artista: 'artista', titulo: 'titulo', upc: 'upc', codprecio: 'cod_precio' };

function filtros(q) {
  const where = [], args = [];
  const texto = (q.get('q') || '').trim();
  if (texto) {
    const col = CAMPOS[q.get('campo')];
    if (col) {
      // Búsqueda "a la DOS": por un campo, empezando por lo tecleado (como el SEEK de CHALTEN)
      where.push(`UPPER(${col}) LIKE ?`); args.push(normalizar(texto) + '%');
    } else {
      for (const w of normalizar(texto).split(/\s+/).filter(Boolean)) { where.push('busqueda LIKE ?'); args.push(`%${w}%`); }
    }
  }
  if (q.get('desde')) { where.push('UPPER(artista) >= ?'); args.push(q.get('desde').toUpperCase()); }
  if (q.get('hasta')) { where.push('UPPER(artista) <= ?'); args.push(q.get('hasta').toUpperCase() + '￿'); }
  // tipo y género aceptan varios valores separados por "|" (ej. CD|DV)
  for (const [param, col] of [['tipo', 'tipo'], ['genero', 'genero']]) {
    const vals = (q.get(param) || '').split('|').map((s) => s.trim()).filter(Boolean);
    if (vals.length) { where.push(`${col} IN (${vals.map(() => '?').join(',')})`); args.push(...vals); }
  }
  const st = q.get('stock');
  if (st === 'con') where.push('stock > 0');
  if (st === 'sin') where.push('stock = 0');
  if (st === 'nocontado') where.push('stock IS NULL');
  if (st === 'ref2017') where.push('stock IS NULL AND stock_2017 > 0');
  if (q.get('web') === '1') where.push('publicado_web = 1');
  if (q.get('ml') === '1') where.push('ml_estado IS NOT NULL');
  if (q.get('foto') === '1') where.push('tapa IS NOT NULL');
  if (q.get('foto') === '0') where.push('tapa IS NULL');
  if (q.get('foto') === 'revisar') where.push("tapa_via = 'revisar'");
  if (q.get('foto') === 'pack') where.push(`tapa IS NULL AND ${PACK}`);
  if (q.get('p2026') === '1') where.push('precio_2026 IS NOT NULL');
  if (q.get('barras') === '1') where.push("TRIM(COALESCE(upc, '')) <> ''");
  if (q.get('barras') === '0') where.push("TRIM(COALESCE(upc, '')) = ''");
  return { sql: where.length ? 'WHERE ' + where.join(' AND ') : '', args };
}
const ORDEN = {
  artista: 'artista COLLATE NOCASE, titulo COLLATE NOCASE',
  titulo: 'titulo COLLATE NOCASE, artista COLLATE NOCASE',
  sello: 'sello_nro COLLATE NOCASE, tipo',
  upc: 'upc',
  codprecio: 'cod_precio COLLATE NOCASE, artista COLLATE NOCASE',
  genero: 'genero COLLATE NOCASE, artista COLLATE NOCASE, titulo COLLATE NOCASE',
  tiposello: 'tipo, sello_nro COLLATE NOCASE',
  reciente: 'ult_venta DESC NULLS LAST',
  precio: 'precio_publico DESC NULLS LAST',
  precio2026: 'precio_2026 DESC NULLS LAST, artista COLLATE NOCASE',
  actualizado: 'actualizado DESC',
  confoto: '(tapa IS NULL), artista COLLATE NOCASE, titulo COLLATE NOCASE',
  sinfoto: '(tapa IS NOT NULL), artista COLLATE NOCASE, titulo COLLATE NOCASE',
  stockgenero: "(COALESCE(TRIM(genero), '') = ''), genero COLLATE NOCASE, artista COLLATE NOCASE, titulo COLLATE NOCASE",
};

// ---------- listado por tipo y compañía, con totales ----------
// La compañía es lo que va antes del número en "Sello / Nº" (ej. "EMI 8217572" → EMI), tal cual está cargado.
const ordenTipos = Object.keys(TIPOS), puestoTipo = (t) => (ordenTipos.includes(t) ? ordenTipos.indexOf(t) : 99); // los tipos que no están en la lista van al final
const compania = (x) => String(x.sello_nro || '').trim().split(/\s+/)[0].toUpperCase() || 'SIN COMPAÑÍA';
function totalesPorCompania(filas, campoPrecio) {
  const cmp = new Intl.Collator('es', { numeric: true }).compare;
  for (const x of filas) x.compania = compania(x);
  // sort es estable: dentro de cada compañía queda el orden por artista y título que trae la consulta
  filas.sort((a, b) => puestoTipo(a.tipo) - puestoTipo(b.tipo) || cmp(a.tipo || '', b.tipo || '') || cmp(a.compania, b.compania));
  const cero = () => ({ articulos: 0, unidades: 0, centavos: 0, sinPrecio: 0 });
  const general = cero(), tipos = [];
  for (const x of filas) {
    let t = tipos.at(-1);
    if (!t || t.tipo !== x.tipo) tipos.push(t = { tipo: x.tipo, nombre: TIPOS[x.tipo] || x.tipo || 'SIN TIPO', ...cero(), companias: [] });
    let c = t.companias.at(-1);
    if (!c || c.compania !== x.compania) t.companias.push(c = { compania: x.compania, ...cero(), filas: [] });
    c.filas.push(x);
    const u = x.stock || 0, precio = campoPrecio ? x[campoPrecio] : null;
    for (const s of [c, t, general]) {
      s.articulos++; s.unidades += u;
      if (precio != null) s.centavos += Math.round(precio * 100) * u; else if (u) s.sinPrecio++;
    }
  }
  return { general, tipos };
}

// Lo que se le mandaría a la API de Mercado Libre (simulado: no se conecta)
function itemMl(a) {
  const pics = [a.tapa, a.contratapa].filter(Boolean).map((f) => ({ source: `http://localhost:${PORT}/tapas/${f}` }));
  return {
    title: `${a.artista} - ${a.titulo} (${TIPOS[a.tipo] || a.tipo})`.slice(0, 60),
    category_id: 'MLA (a definir según el tipo)',
    price: a.precio_venta_ml,
    currency_id: 'ARS',
    available_quantity: Math.max(0, a.stock || 0),
    buying_mode: 'buy_it_now',
    condition: 'new',
    listing_type_id: 'gold_special',
    pictures: pics,
    attributes: [
      { id: 'ARTIST', value_name: a.artista },
      { id: 'ALBUM_NAME', value_name: a.titulo },
      ...(a.upc ? [{ id: 'GTIN', value_name: a.upc }] : []),
    ],
    seller_custom_field: a.cod_art,
  };
}

function registrarPedido(canal, items) {
  if (!Array.isArray(items) || !items.length) throw new Error('El pedido no tiene artículos');
  const cfg = discogs.leerConfig(db);
  db.exec('BEGIN');
  try {
    let total = 0;
    const detalle = [];
    for (const it of items) {
      const a = articulo(Number(it.id));
      const cant = Math.max(1, Number(it.cantidad) || 1);
      if (!a) throw new Error('No existe el artículo ' + it.id);
      const precio = a.precio_venta_ml;
      if (precio == null) throw new Error(`Sin precio: ${a.artista} - ${a.titulo}`);
      if ((a.stock || 0) < cant) throw new Error(`Sin stock suficiente: ${a.artista} - ${a.titulo} (hay ${a.stock ?? 'sin contar'})`);
      const nuevo = a.stock - cant;
      db.prepare('UPDATE articulos SET stock = ? WHERE id = ?').run(nuevo, a.id);
      db.prepare('INSERT INTO movimientos_stock (articulo_id, tipo, cantidad, stock_resultante) VALUES (?,?,?,?)').run(a.id, 'venta_' + canal, -cant, nuevo);
      total += precio * cant;
      detalle.push({ id: a.id, descripcion: `${a.artista} - ${a.titulo}`, cantidad: cant, precio });
    }
    total = Math.round(total * 100) / 100;
    const pct = canal === 'ml' ? cfg.dev_ml_pct : cfg.dev_web_pct;
    const com = Math.round(total * pct) / 100;
    const r = db.prepare("INSERT INTO pedidos (canal, total, detalle, moneda, comision_dev) VALUES (?,?,?,'ARS',?)").run(canal, total, JSON.stringify(detalle), com);
    db.exec('COMMIT');
    return { pedido: Number(r.lastInsertRowid), total };
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// ---------- lista de movimientos ----------
// Son más de 450.000: para poder ir a cualquier punto de la lista sin esperar, la primera vez que se pide un filtro
// se guarda en memoria el orden completo (solo los números de movimiento) y los totales; después cada tanda es inmediata.
// Los movimientos solo se agregan, nunca se modifican: si hay uno nuevo, cambia el último id y se arma de nuevo.
const listasMov = new Map();
function listaMovimientos(clave, conTexto, sqlW, args, orden) {
  const ultimo = db.prepare('SELECT MAX(id) u FROM movimientos_stock').get().u;
  let l = listasMov.get(clave);
  listasMov.delete(clave);
  if (!l || l.ultimo !== ultimo) {
    const union = conTexto || orden.startsWith('a.') ? 'JOIN articulos a ON a.id = m.articulo_id' : '';
    const ids = Int32Array.from(db.prepare(`SELECT m.id FROM movimientos_stock m ${union} ${sqlW} ORDER BY ${orden}`).all(...args), (x) => x.id);
    // Buscar un texto es lo más lento: para los totales se usan los que ya se encontraron, sin buscar de nuevo
    const totales = conTexto
      ? db.prepare(`SELECT ${TOTALES_MOV} FROM movimientos_stock m WHERE m.id IN (SELECT value FROM json_each(?))`).get(`[${ids.join(',')}]`)
      : db.prepare(`SELECT ${TOTALES_MOV} FROM movimientos_stock m ${sqlW}`).get(...args);
    l = { ultimo, ids, totales };
  }
  listasMov.set(clave, l); // la más usada queda última; se guardan las 6 más recientes
  if (listasMov.size > 6) listasMov.delete(listasMov.keys().next().value);
  return l;
}
const TOTALES_MOV = `COUNT(*) n,
        COALESCE(-SUM(CASE WHEN m.tipo LIKE 'venta%' THEN m.cantidad END), 0) vendidas,
        COALESCE(SUM(CASE WHEN m.cantidad > 0 AND m.tipo NOT IN ('recuento', 'stock_chalten') THEN m.cantidad END), 0) entradas,
        COALESCE(SUM(CASE WHEN m.tipo LIKE 'venta%' THEN m.importe END), 0) importe,
        MIN(substr(m.fecha, 1, 10)) primera, MAX(substr(m.fecha, 1, 10)) ultima`;

// ---------- API ----------
async function api(req, res, m, p, q) {
  let r;
  const con = req.sesion; // { usuario, rol } o null si no ingresó

  // ---------- ingreso ----------
  if (m === 'GET' && p === '/api/ingreso') {
    const primera = !usuarios.hay();
    return send(res, 200, { primera, sugerido: primera ? usuarios.sugerido() : '', usuarios: primera ? [] : usuarios.leer().map((u) => u.nombre) });
  }
  if (m === 'POST' && ['/api/ingresar', '/api/primera-vez'].includes(p)) {
    if (SOLO_VER || !pideIngreso()) return send(res, 409, { error: 'Acá no hace falta ingresar' });
    const b = await body(req);
    try {
      if (p === '/api/primera-vez') { usuarios.primeraVez(b); b.usuario = 'admin'; }
      else if (!usuarios.hay()) return send(res, 409, { error: 'Primero hay que crear las contraseñas' });
      ponerSesion(res, await usuarios.ingresar(b.usuario, b.clave));
      return send(res, 200, { ok: true });
    } catch (e) { return send(res, e.codigo || 500, { error: e.message }); }
  }
  if (m === 'POST' && p === '/api/salir') { usuarios.cerrarSesion(galleta(req)); return send(res, 200, { ok: true }); }
  if (!con && !SIN_INGRESO.has(p)) return send(res, 401, { error: 'Hay que ingresar con usuario y contraseña' });
  if (con && !SIN_INGRESO.has(p)) { const no = usuarios.motivo(con.rol, m, p) || licencia.motivo(m, p); if (no) return send(res, 403, { error: no }); }
  if (m === 'GET' && p === '/api/sesion') return send(res, 200, { ...con, instalada: usuarios.instalada(), licencia: licencia.licencia(), solo_ver: SOLO_VER || null, copia_del: process.env.CANTACLARO_SOLO_VER_FECHA || null });

  // Usuarios (solo admin)
  if (p === '/api/usuarios' && usuarios.hay()) {
    if (m === 'GET') return send(res, 200, usuarios.leer().map((u) => ({ nombre: u.nombre, rol: u.rol })));
    if (m === 'PUT' || m === 'DELETE') {
      const b = await body(req);
      try { if (m === 'PUT') usuarios.guardar(b.nombre, b.clave); else usuarios.borrar(b.nombre); }
      catch (e) { return send(res, e.codigo || 500, { error: e.message }); }
      // al cambiar la propia contraseña no hace falta volver a ingresar
      if (m === 'PUT' && String(b.nombre).trim().toLowerCase() === con.usuario) ponerSesion(res, usuarios.abrirSesion(con.usuario, con.rol));
      return send(res, 200, { ok: true });
    }
  }

  // Copias en el Drive de Canta Claro (solo admin)
  if (p.startsWith('/api/drive')) {
    if (SOLO_VER) return send(res, 200, { carpeta: null, bases: [], emisor: null });
    try {
      if (m === 'GET' && p === '/api/drive') {
        const e = await drive.pedir('estado'), yo = drive.emisor();
        return send(res, 200, { carpeta: e.carpeta, emisor: yo && { nombre: yo.nombre, fecha: yo.fecha || null, enviada: yo.enviada || null, error: yo.error || null },
          bases: e.bases.map(({ nombre, compu, ultima }) => ({ nombre, compu, ultima })) });
      }
      const b = await body(req);
      if (m === 'POST' && p === '/api/drive/activar') {
        const x = await drive.pedir('activar', { nombre: String(b.nombre || ''), reemplazar: !!b.reemplazar });
        if (x.ok) drive.enviarAparte();
        return send(res, 200, x);
      }
      if (m === 'POST' && p === '/api/drive/desactivar') { drive.desactivar(); return send(res, 200, { ok: true }); }
      if (m === 'POST' && p === '/api/drive/traer') return send(res, 200, await require('./ver_base').abrirBase(String(b.nombre || ''), DATA_DIR));
    } catch (e) { return send(res, 502, { error: e.message }); }
  }

  // Mientras se apaga no se lo da por abierto (así el acceso directo arranca otro en vez de abrir una ventana vacía)
  if (m === 'GET' && p === '/api/meta' && apagando) return send(res, 503, { error: 'Se está cerrando' });
  if (m === 'GET' && p === '/api/meta') {
    if (!con) return send(res, 200, { ok: true }); // el acceso directo pregunta solo si está andando
    return send(res, 200, {
      tipos: db.prepare('SELECT tipo, COUNT(*) n FROM articulos GROUP BY tipo ORDER BY n DESC').all().map((t) => ({ ...t, nombre: TIPOS[t.tipo] || t.tipo })),
      generos: db.prepare("SELECT genero, COUNT(*) n FROM articulos WHERE genero IS NOT NULL AND genero <> '' GROUP BY genero ORDER BY genero").all(),
      tipos_todos: Object.entries(TIPOS).map(([tipo, nombre]) => ({ tipo, nombre })),
      resumen: db.prepare(`SELECT COUNT(*) total,
          SUM(stock IS NOT NULL) contados, SUM(stock > 0) con_stock,
          SUM(publicado_web) en_web, SUM(ml_estado IS NOT NULL) en_ml,
          (SELECT COUNT(*) FROM pedidos) pedidos FROM articulos`).get(),
    });
  }

  if (m === 'GET' && p === '/api/articulos') {
    const f = filtros(q);
    // La lista se carga de a tandas mientras se baja (offset = cuántas filas ya hay en pantalla)
    const lim = Math.min(Number(q.get('limite')) || 50, 5000), pag = Math.max(Number(q.get('pagina')) || 1, 1);
    const off = q.has('offset') ? Math.max(Number(q.get('offset')) || 0, 0) : (pag - 1) * lim;
    const orden = ORDEN[q.get('orden')] || ORDEN.artista;
    const total = db.prepare(`SELECT COUNT(*) n FROM v_articulos ${f.sql}`).get(...f.args).n;
    const filas = db.prepare(`SELECT id, cod_art, tipo, artista, titulo, sello_nro, genero, cod_precio,
        precio_publico, precio_mayorista, precio_propio, precio_ml, precio_venta_ml, discogs_neto, discogs_precio_manual, stock, stock_2017, publicado_web, ml_estado, tapa,
        precio_2026, precio_2026_nota
        FROM v_articulos ${f.sql} ORDER BY ${orden}, id LIMIT ? OFFSET ?`).all(...f.args, lim, off);
    const cfg = discogs.leerConfig(db);
    for (const x of filas) x.discogs_precio = discogs.deArticulo(x, cfg)?.precio ?? null;
    return send(res, 200, { total, pagina: pag, limite: lim, filas });
  }

  // ---------- Movimientos de stock (todos, con filtros) ----------
  if (m === 'GET' && (p === '/api/movimientos' || p === '/api/movimientos.pdf')) {
    const where = [], args = [];
    const desde = q.get('desde'), hasta = q.get('hasta');
    if (/^\d{4}-\d{2}-\d{2}$/.test(desde || '')) { where.push('substr(m.fecha, 1, 10) >= ?'); args.push(desde); }
    if (/^\d{4}-\d{2}-\d{2}$/.test(hasta || '')) { where.push('substr(m.fecha, 1, 10) <= ?'); args.push(hasta); }
    const tipo = q.get('tipo');
    if (tipo === 'venta') where.push("m.tipo LIKE 'venta%'");
    if (tipo === 'remito') where.push("m.tipo = 'remito_chalten'");
    if (tipo === 'salida') where.push("m.cantidad < 0");
    if (tipo === 'ingreso') where.push("m.tipo = 'ingreso_chalten'");
    const artId = Number(q.get('articulo'));
    if (artId > 0) { where.push('m.articulo_id = ?'); args.push(artId); }
    if (tipo === 'entrada') where.push("m.cantidad > 0 AND m.tipo NOT IN ('recuento', 'stock_chalten')");
    if (tipo === 'ajuste') where.push("m.tipo = 'ajuste'");
    if (tipo === 'recuento') where.push("m.tipo IN ('recuento', 'stock_chalten')");
    if (q.get('origen') === 'chalten') where.push("m.tipo LIKE '%chalten'");
    if (q.get('origen') === 'nuevo') where.push("m.tipo NOT LIKE '%chalten'");
    const palabras = normalizar(q.get('q') || '').split(/\s+/).filter(Boolean);
    for (const w of palabras) { where.push('(a.busqueda LIKE ? OR m.nota LIKE ?)'); args.push(`%${w}%`, `%${w}%`); }
    const sqlW = where.length ? 'WHERE ' + where.join(' AND ') : '';
    const orden = q.get('orden') === 'viejos' ? 'm.fecha, m.id' : q.get('orden') === 'artista' ? 'a.artista COLLATE NOCASE, a.titulo COLLATE NOCASE, m.fecha, m.id' : 'm.fecha DESC, m.id DESC';
    const desdeSql = `FROM movimientos_stock m JOIN articulos a ON a.id = m.articulo_id ${sqlW}`;
    const cols = 'm.id, m.articulo_id, m.fecha, m.tipo, m.cantidad, m.stock_resultante, m.nota, m.importe, a.tipo tipo_art, a.sello_nro, a.artista, a.titulo';
    if (p === '/api/movimientos') {
      // La pantalla es una sola lista: pide de a tandas desde cualquier posición (offset)
      const lim = Math.min(Math.max(Math.trunc(Number(q.get('limite'))) || 50, 1), 500), off = Math.max(Math.trunc(Number(q.get('offset'))) || 0, 0);
      const l = listaMovimientos(JSON.stringify([sqlW, args, orden]), palabras.length > 0, sqlW, args, orden);
      const ids = [...l.ids.subarray(off, off + lim)];
      const porId = new Map(ids.length ? db.prepare(`SELECT ${cols} FROM movimientos_stock m JOIN articulos a ON a.id = m.articulo_id
        WHERE m.id IN (${ids.join(',')})`).all().map((x) => [x.id, x]) : []);
      return send(res, 200, { total: l.totales.n, totales: l.totales, offset: off, limite: lim, filas: ids.map((id) => porId.get(id)) });
    }
    const tot = db.prepare(`SELECT ${TOTALES_MOV} ${desdeSql}`).get(...args);
    const filas = db.prepare(`SELECT ${cols} ${desdeSql} ORDER BY ${orden} LIMIT 50000`).all(...args);
    const fmt = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const NOMBRE_MOV = { venta_chalten: 'factura Canta Claro', remito_chalten: 'remito Canta Claro', ingreso_chalten: 'ingreso Canta Claro', mov_chalten: 'mov. Canta Claro', stock_chalten: 'stock Canta Claro', venta_web: 'venta web', venta_ml: 'venta ML', venta_discogs: 'venta Discogs' };
    for (const x of filas) { x.fecha = String(x.fecha).slice(0, 10).split('-').reverse().join('/'); x.mov = NOMBRE_MOV[x.tipo] || x.tipo; }
    const fecha = (s) => (s ? s.split('-').reverse().join('/') : '');
    const filt = [];
    if (desde || hasta) filt.push(`Fechas: ${fecha(desde) || 'inicio'} a ${fecha(hasta) || 'hoy'}`);
    if (tipo) filt.push('Tipo: ' + ({ venta: 'ventas con factura', remito: 'remitos', salida: 'todas las salidas', ingreso: 'ingresos de mercadería', entrada: 'entradas', ajuste: 'ajustes', recuento: 'recuentos' }[tipo] || tipo));
    if (artId > 0) { const a = db.prepare('SELECT artista, titulo FROM articulos WHERE id = ?').get(artId); if (a) filt.push(`Artículo: ${a.artista} - ${a.titulo}`); }
    if (q.get('origen')) filt.push(q.get('origen') === 'chalten' ? 'Canta Claro (sistema viejo)' : 'Sistema nuevo');
    if (q.get('q')) filt.push(`Buscando: ${q.get('q')}`);
    const ahora = new Date();
    const { pdf } = require('./pdf').listadoPdf({
      titulo: 'Canta Claro · Movimientos de stock',
      subtitulo: `${ahora.toLocaleDateString('es-AR')} · ${tot.n.toLocaleString('es-AR')} movimientos · vendidas ${tot.vendidas} u. · entradas ${tot.entradas} u. · ventas $ ${fmt.format(tot.importe)}${filt.length ? ' · ' + filt.join(' · ') : ''}`,
      pie: tot.n > filas.length ? `Se muestran los primeros ${filas.length} movimientos.` : '',
      columnas: [
        { titulo: 'Fecha', ancho: 50, campo: 'fecha' },
        { titulo: 'Movimiento', ancho: 62, campo: 'mov' },
        { titulo: 'Sello / Nº', ancho: 70, campo: 'sello_nro' },
        { titulo: 'Artista', ancho: 120, campo: 'artista' },
        { titulo: 'Título', ancho: 120, campo: 'titulo' },
        { titulo: 'Cant.', ancho: 28, campo: 'cantidad', derecha: true },
        { titulo: 'Importe', ancho: 50, campo: 'importe', derecha: true, formato: (v) => (v == null ? '' : '$ ' + fmt.format(v)) },
        { titulo: 'Comprobante / nota', ancho: 110, campo: 'nota', formato: (v) => String(v || '').replace(/^CHALTEN /, '').replace(/CHALTEN/g, 'Canta Claro').replace(/ · \$.*$/, '') },
      ],
      filas: filas.length ? filas : [{ artista: 'No hay movimientos con esos filtros' }],
    });
    const nombre = `Movimientos ${selloHora(ahora)}.pdf`;
    guardarPdf(nombre, pdf);
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${nombre}"` });
    return res.end(pdf);
  }

  // Listado para imprimir / PDF (sin paginar, con tope)
  if (m === 'GET' && p === '/api/listado') {
    const f = filtros(q);
    const orden = ORDEN[q.get('orden')] || ORDEN.artista;
    const total = db.prepare(`SELECT COUNT(*) n FROM v_articulos ${f.sql}`).get(...f.args).n;
    const filas = db.prepare(`SELECT tipo, sello_nro, artista, titulo, genero, cod_precio, upc, precio_publico, precio_mayorista, stock
      FROM v_articulos ${f.sql} ORDER BY ${orden} LIMIT 20000`).all(...f.args);
    return send(res, 200, { total, filas });
  }

  // Listado en PDF generado directo (rápido, sin la vista previa de impresión)
  if (m === 'GET' && p === '/api/listado.pdf') {
    const f = filtros(q);
    const ordenKey = q.get('orden') || 'artista';
    const filas = db.prepare(`SELECT tipo, sello_nro, artista, titulo, genero, precio_publico, precio_mayorista, precio_venta_ml, stock, discogs_neto, discogs_precio_manual, precio_2026
      FROM v_articulos ${f.sql} ORDER BY ${ORDEN[ordenKey] || ORDEN.artista}`).all(...f.args);
    const cfgD = discogs.leerConfig(db);
    for (const x of filas) x.discogs_precio = discogs.deArticulo(x, cfgD)?.precio ?? null;
    const fmt = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const dolares = (n) => (n == null ? '—' : 'US$ ' + fmt.format(n));
    const precios = q.get('precios') || 'publico';
    const pesos = (n) => (n == null ? '—' : '$ ' + fmt.format(n));
    const porGenero = ordenKey === 'genero';
    const soloTotales = ordenKey === 'tipociatot', porCia = ordenKey === 'tipocia' || soloTotales;
    const columnas = [
      { titulo: 'Tipo', ancho: 22, campo: 'tipo' },
      { titulo: 'Sello / Nº', ancho: 72, campo: 'sello_nro' },
      { titulo: 'Artista', ancho: 150, campo: 'artista' },
      { titulo: 'Título', ancho: 170, campo: 'titulo' },
      ...(porGenero ? [] : [{ titulo: 'Género', ancho: 70, campo: 'genero' }]),
      ...(['publico', 'ambos'].includes(precios) ? [{ titulo: 'Público', ancho: 52, campo: 'precio_publico', derecha: true, formato: pesos }] : []),
      ...(precios !== 'no' ? [{ titulo: 'Precio 2026/27', ancho: 62, campo: 'precio_2026', derecha: true, negrita: true, formato: pesos }] : []),
      ...(['ml', 'canales'].includes(precios) ? [{ titulo: 'ML / Web', ancho: 56, campo: 'precio_venta_ml', derecha: true, formato: pesos }] : []),
      ...(['discogs', 'canales'].includes(precios) ? [{ titulo: 'Discogs', ancho: 56, campo: 'discogs_precio', derecha: true, formato: dolares }] : []),
      ...(precios === 'ambos' ? [{ titulo: 'Mayorista', ancho: 52, campo: 'precio_mayorista', derecha: true, formato: pesos }] : []),
      { titulo: 'Stock', ancho: 30, campo: 'stock', derecha: true, formato: (v) => (v == null ? '—' : String(v)) },
    ];
    const filt = [];
    if (q.get('tipo')) filt.push('Tipo: ' + q.get('tipo').split('|').map((t) => TIPOS[t] || t).join(', '));
    if (q.get('genero')) filt.push('Género: ' + q.get('genero').split('|').join(', '));
    if (q.get('desde') || q.get('hasta')) filt.push(`Artista: ${q.get('desde') || 'A'} a ${q.get('hasta') || 'Z'}`);
    const st = { con: 'con stock', sin: 'stock 0', nocontado: 'sin contar', ref2017: 'sin contar con stock en el sistema viejo' }[q.get('stock')];
    if (st) filt.push('Stock: ' + st);
    if (q.get('foto')) filt.push(q.get('foto') === '1' ? 'con tapa' : 'sin tapa');
    const ordTxt = { artista: 'artista / título', genero: 'género / artista', tiposello: 'tipo / sello', titulo: 'título', tipocia: 'tipo / compañía / artista', tipociatot: 'tipo / compañía', stockgenero: 'tipo / género / artista / título', valorizado: 'tipo / sello / número / artista / título' }[ordenKey] || ordenKey;
    const ahora = new Date();
    // Por tipo y compañía: se intercalan los renglones de total (o van solo los totales)
    let filasPdf = filas, columnasPdf = columnas, pieTotales = '';
    if (porCia) {
      const enDolares = precios === 'discogs';
      const campoPrecio = { ml: 'precio_venta_ml', canales: 'precio_venta_ml', discogs: 'discogs_precio', no: null }[precios];
      const { general, tipos } = totalesPorCompania(filas, campoPrecio === undefined ? 'precio_publico' : campoPrecio);
      const n = (v) => v.toLocaleString('es-AR'), plata = (s) => (enDolares ? dolares : pesos)(s.centavos / 100);
      const cuantos = (v, uno, varios) => `${n(v)} ${v === 1 ? uno : varios}`;
      const detalle = (s) => `${cuantos(s.articulos, 'artículo', 'artículos')}  ·  ${cuantos(s.unidades, 'unidad', 'unidades')}${precios === 'no' ? '' : '  ·  ' + plata(s)}`;
      const nombrePrecio = { ml: 'Mercado Libre / web', canales: 'Mercado Libre / web', discogs: 'Discogs' }[precios] || 'Público';
      if (precios !== 'no') pieTotales = `Importe = unidades en stock × precio ${nombrePrecio}.${general.sinPrecio ? ` ${cuantos(general.sinPrecio, 'artículo con stock no tiene', 'artículos con stock no tienen')} precio y no ${general.sinPrecio === 1 ? 'suma' : 'suman'} importe.` : ''}`;
      filasPdf = [];
      for (const t of tipos) {
        for (const c of t.companias) {
          if (soloTotales) filasPdf.push({ ...c, filas: null, nombre: t.nombre });
          else filasPdf.push(...c.filas, { _total: 1, etiqueta: `Total ${c.compania} (${t.nombre})`, detalle: detalle(c) });
        }
        filasPdf.push(soloTotales ? { ...t, _total: 2, compania: 'TOTAL ' + t.nombre.toUpperCase() } : { _total: 2, etiqueta: 'TOTAL ' + t.nombre.toUpperCase(), detalle: detalle(t) });
      }
      filasPdf.push(soloTotales ? { ...general, _total: 3, compania: 'TOTAL GENERAL' } : { _total: 3, etiqueta: 'TOTAL GENERAL', detalle: detalle(general) });
      if (soloTotales) columnasPdf = [
        { titulo: 'Compañía', ancho: 200, campo: 'compania' },
        { titulo: 'Artículos', ancho: 80, campo: 'articulos', derecha: true, formato: n },
        { titulo: 'Unidades en stock', ancho: 110, campo: 'unidades', derecha: true, formato: n },
        ...(precios === 'no' ? [] : [{ titulo: 'Importe', ancho: 130, campo: 'centavos', derecha: true, formato: (v, f) => plata(f) }]),
      ];
      else columnasPdf = columnas.filter((c) => c.campo !== 'tipo').map((c) => (c.campo === 'precio_2026' ? { ...c, ancho: 76 } : c));
    }
    // Valorizado: tipo / sello / número / artista / título / cantidad / precio Público, con totales por sello y por tipo
    const valorizado = ordenKey === 'valorizado';
    if (valorizado) {
      const n = (v) => v.toLocaleString('es-AR'), cmp = new Intl.Collator('es', { numeric: true }).compare;
      for (const x of filas) x.nro = String(x.sello_nro || '').trim().split(/\s+/).slice(1).join(' ');
      filas.sort((a, b) => cmp(a.nro, b.nro) || cmp(a.artista || '', b.artista || '') || cmp(a.titulo || '', b.titulo || ''));
      const { general, tipos } = totalesPorCompania(filas, 'precio_publico'); // ordena por tipo y sello, y suma
      const total = (nivel, texto, s) => ({ _total: nivel, artista: texto, titulo: `${n(s.articulos)} ${s.articulos === 1 ? 'artículo' : 'artículos'}`, stock: s.unidades, importe: s.centavos / 100 });
      filasPdf = [];
      for (const t of tipos) {
        for (const c of t.companias) {
          for (const x of c.filas) filasPdf.push({ ...x, tipo: t.nombre, importe: x.precio_publico == null ? null : Math.round(x.precio_publico * 100) * (x.stock || 0) / 100 });
          filasPdf.push(total(1, `Total ${c.compania} (${t.nombre})`, c));
        }
        filasPdf.push(total(2, 'TOTAL ' + t.nombre.toUpperCase(), t));
      }
      filasPdf.push(total(3, 'TOTAL GENERAL', general));
      pieTotales = `Importe = cantidad × precio Público.${general.sinPrecio ? ` Artículos con stock sin precio (no suman): ${n(general.sinPrecio)}.` : ''}`;
      columnasPdf = [
        { titulo: 'Tipo', ancho: 34, campo: 'tipo' },
        { titulo: 'Sello', ancho: 48, campo: 'compania' },
        { titulo: 'Nº', ancho: 56, campo: 'nro' },
        { titulo: 'Artista', ancho: 152, campo: 'artista' },
        { titulo: 'Título', ancho: 158, campo: 'titulo' },
        { titulo: 'Cant.', ancho: 34, campo: 'stock', derecha: true, formato: (v) => (v == null ? '—' : n(v)) },
        { titulo: 'Precio', ancho: 52, campo: 'precio_publico', derecha: true, formato: (v, f) => (f._total ? '' : pesos(v)) },
        { titulo: 'Importe', ancho: 66, campo: 'importe', derecha: true, formato: pesos },
      ];
    }
    // Stock por tipo, dentro de cada tipo por género: artista, título y cantidad, sin ningún valor
    const stockGenero = ordenKey === 'stockgenero', generoDe = (x) => (x.genero || '').trim() || 'SIN GÉNERO', tipoDe = (x) => TIPOS[x.tipo] || x.tipo || 'SIN TIPO';
    if (stockGenero) {
      const n = (v) => v.toLocaleString('es-AR'), cuantos = (v, uno, varios) => `${n(v)} ${v === 1 ? uno : varios}`;
      const total = (nivel, etiqueta, s) => ({ _total: nivel, etiqueta, detalle: `${cuantos(s.articulos, 'artículo', 'artículos')}  ·  ${cuantos(s.unidades, 'unidad', 'unidades')}` });
      const general = { articulos: 0, unidades: 0 };
      // sort es estable: dentro de cada tipo queda el orden por género, artista y título que trae la consulta
      filas.sort((a, b) => puestoTipo(a.tipo) - puestoTipo(b.tipo) || String(a.tipo || '').localeCompare(String(b.tipo || '')));
      let t = null, g = null;
      const cerrarGenero = () => { if (g) filasPdf.push(total(1, `Total ${g.nombre} (${t.nombre})`, g)); g = null; };
      const cerrarTipo = () => { cerrarGenero(); if (t) filasPdf.push(total(2, 'TOTAL ' + t.nombre.toUpperCase(), t)); t = null; };
      filasPdf = [];
      for (const x of filas) {
        if (t && t.nombre !== tipoDe(x)) cerrarTipo();
        if (g && g.nombre !== generoDe(x)) cerrarGenero();
        t ??= { nombre: tipoDe(x), articulos: 0, unidades: 0 };
        g ??= { nombre: generoDe(x), articulos: 0, unidades: 0 };
        for (const s of [g, t, general]) { s.articulos++; s.unidades += x.stock || 0; }
        filasPdf.push(x);
      }
      cerrarTipo();
      filasPdf.push(total(3, 'TOTAL GENERAL', general));
      columnasPdf = [
        { titulo: 'Tipo', ancho: 46, campo: 'tipo', formato: (v) => TIPOS[v] || v },
        { titulo: 'Artista', ancho: 220, campo: 'artista' },
        { titulo: 'Título', ancho: 240, campo: 'titulo' },
        { titulo: 'Cantidad', ancho: 60, campo: 'stock', derecha: true, formato: (v) => (v == null ? '—' : n(v)) },
      ];
    }
    const { pdf, paginas } = require('./pdf').listadoPdf({
      titulo: valorizado ? 'Canta Claro · Stock valorizado a precio Público' : stockGenero ? 'Canta Claro · Stock por tipo y género' : porCia ? `Canta Claro · ${soloTotales ? 'Totales' : 'Listado'} por tipo y compañía` : 'Canta Claro · Listado de artículos',
      subtitulo: `${ahora.toLocaleDateString('es-AR')} · ${filas.length.toLocaleString('es-AR')} artículos · Orden: ${ordTxt}${filt.length ? ' · ' + filt.join(' · ') : ''}`,
      pie: [q.get('pie'), pieTotales].filter(Boolean).join(' · '), columnas: columnasPdf, filas: filasPdf, repetirGrupo: porCia || stockGenero,
      grupo: stockGenero ? (x) => `${tipoDe(x)} · ${generoDe(x)}` : porGenero ? (x) => x.genero || 'SIN GÉNERO' : soloTotales ? (x) => x.nombre : porCia ? (x) => `${TIPOS[x.tipo] || x.tipo || 'SIN TIPO'} · ${x.compania}` : null,
    });
    // Copia en Documentos\Canta Claro - Listados
    const nombre = `Listado ${selloHora(ahora)}.pdf`;
    const guardado = guardarPdf(nombre, pdf);
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${nombre}"`, 'X-Paginas': paginas, 'X-Guardado': encodeURIComponent(guardado) });
    return res.end(pdf);
  }

  // Alta de artículo nuevo
  if (m === 'POST' && p === '/api/articulos') {
    const b = await body(req);
    const may = (s) => String(s || '').trim().toUpperCase().replace(/\s+/g, ' ');
    const tipo = may(b.tipo) || 'CD', sello = may(b.sello_nro), artista = may(b.artista), titulo = may(b.titulo);
    const upc = String(b.upc || '').trim() || null, genero = may(b.genero) || null, codPrecio = may(b.cod_precio) || null;
    if (!sello) return send(res, 400, { error: 'Falta el sello y número' });
    if (!artista) return send(res, 400, { error: 'Falta el artista' });
    const cod = tipo + sello; // mismo formato que CHALTEN (ej. "CD" + "UNI 73752")
    if (db.prepare('SELECT 1 FROM articulos WHERE cod_art = ?').get(cod)) return send(res, 409, { error: `Ya existe un artículo con el código ${cod}` });
    if (upc) {
      const otro = db.prepare('SELECT artista, titulo FROM articulos WHERE upc = ?').get(upc);
      if (otro && !b.confirmar) return send(res, 409, { error: `Ese código de barras ya lo tiene ${otro.artista} - ${otro.titulo}. Si es correcto, apretá F10 de nuevo para guardarlo igual.` });
    }
    if (con.rol !== 'admin') b.publicado_web = false; // publicar es de admin
    const stock = num(b.stock);
    let aviso = null;
    if (codPrecio && !db.prepare('SELECT 1 FROM codigos_precio WHERE cod_precio = ?').get(codPrecio)) aviso = `El código de precio ${codPrecio} no existe todavía: el artículo queda sin precio de lista.`;
    db.exec('BEGIN');
    try {
      const r = db.prepare(`INSERT INTO articulos (cod_art, tipo, sello_nro, artista, titulo, upc, prodno_arg, genero, cod_precio, precio_propio,
        stock, publicado_web, origen, fecha_alta, busqueda, actualizado)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?, 'nuevo', date('now','localtime'), ?, datetime('now','localtime'))`)
        .run(cod, tipo, sello, artista, titulo, upc, sello, genero, codPrecio, num(b.precio_propio), stock, b.publicado_web ? 1 : 0,
          normalizar([artista, titulo, sello, cod, upc, sello, genero].join(' ')));
      const id = Number(r.lastInsertRowid);
      if (stock != null) db.prepare("INSERT INTO movimientos_stock (articulo_id, tipo, cantidad, stock_resultante, nota) VALUES (?, 'recuento', ?, ?, 'alta de artículo')").run(id, stock, stock);
      db.exec('COMMIT');
      if (stock > 0) buscadorTapas.despertar(); // buscarle la tapa enseguida
      return send(res, 200, { ...articulo(id), aviso });
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  if ((r = p.match(/^\/api\/articulos\/(\d+)$/))) {
    const id = Number(r[1]);
    const a = articulo(id);
    if (!a) return send(res, 404, { error: 'No existe el artículo' });
    if (m === 'GET') {
      const movs = db.prepare('SELECT * FROM movimientos_stock WHERE articulo_id = ? ORDER BY fecha DESC, id DESC LIMIT 30').all(id);
      const movTot = db.prepare(`SELECT COUNT(*) n, COALESCE(-SUM(CASE WHEN cantidad < 0 AND tipo NOT IN ('recuento', 'stock_chalten') THEN cantidad END), 0) salidas,
        COALESCE(SUM(CASE WHEN cantidad > 0 AND tipo NOT IN ('recuento', 'stock_chalten') THEN cantidad END), 0) entradas,
        MIN(substr(fecha, 1, 10)) primera, MAX(CASE WHEN cantidad < 0 THEN substr(fecha, 1, 10) END) ult_salida FROM movimientos_stock WHERE articulo_id = ?`).get(id);
      const mismoCodigo = a.cod_precio ? db.prepare('SELECT COUNT(*) n FROM articulos WHERE cod_precio = ?').get(a.cod_precio).n : 0;
      const cfg = discogs.leerConfig(db);
      return send(res, 200, { ...a, tipo_nombre: TIPOS[a.tipo] || a.tipo, movimientos: movs, movimientos_total: movTot, articulos_mismo_codigo: mismoCodigo,
        discogs: discogs.deArticulo(a, cfg, q.get('destino') || 'usa'), paquete: discogs.paqueteDeTipo(a.tipo), config: cfg });
    }
    if (m === 'PUT') {
      const b = await body(req);
      if ('publicado_web' in b && con.rol !== 'admin') return send(res, 403, { error: 'Publicar en la web lo puede hacer solo el usuario admin' });
      db.exec('BEGIN');
      try {
        const campos = ['artista', 'titulo', 'genero', 'upc', 'cod_precio'];
        for (const c of campos) if (c in b) db.prepare(`UPDATE articulos SET ${c} = ? WHERE id = ?`).run(b[c] || null, id);
        if ('precio_propio' in b) db.prepare('UPDATE articulos SET precio_propio = ? WHERE id = ?').run(num(b.precio_propio), id);
        if ('precio_2026_nota' in b) db.prepare('UPDATE articulos SET precio_2026_nota = ? WHERE id = ?').run(String(b.precio_2026_nota || '').trim() || null, id);
        for (const c of ['precio_ml', 'discogs_neto', 'discogs_precio_manual', 'precio_2026'])
          if (c in b) db.prepare(`UPDATE articulos SET ${c} = ? WHERE id = ?`).run(num(b[c]) > 0 ? num(b[c]) : null, id);
        if ('publicado_web' in b) db.prepare('UPDATE articulos SET publicado_web = ? WHERE id = ?').run(b.publicado_web ? 1 : 0, id);
        if ('stock' in b) {
          const nuevo = num(b.stock);
          if (nuevo !== a.stock) {
            db.prepare('UPDATE articulos SET stock = ? WHERE id = ?').run(nuevo, id);
            db.prepare('INSERT INTO movimientos_stock (articulo_id, tipo, cantidad, stock_resultante, nota) VALUES (?,?,?,?,?)')
              .run(id, a.stock === null ? 'recuento' : 'ajuste', a.stock === null ? (nuevo ?? 0) : (nuevo ?? 0) - a.stock, nuevo, b.nota || null);
          }
        }
        const x = articulo(id);
        db.prepare('UPDATE articulos SET busqueda = ?, actualizado = datetime(\'now\',\'localtime\') WHERE id = ?')
          .run(normalizar([x.artista, x.titulo, x.sello_nro, x.cod_art, x.upc, x.prodno_arg, x.genero].join(' ')), id);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
      if (num(b.stock) > 0) buscadorTapas.despertar(); // si no tenía tapa, buscarla enseguida
      return send(res, 200, articulo(id));
    }
  }

  // Precio de lista de un código de precio (afecta a todos los artículos con ese código)
  if (m === 'PUT' && p === '/api/precios') {
    const b = await body(req);
    const cod = String(b.cod_precio || '').trim(), lista = Number(b.lista), precio = num(b.precio);
    if (!cod || ![1, 2].includes(lista) || precio == null || isNaN(precio)) return send(res, 400, { error: 'Faltan datos del precio' });
    db.prepare('INSERT OR IGNORE INTO codigos_precio (cod_precio) VALUES (?)').run(cod);
    db.prepare('INSERT INTO precios (cod_precio, lista, precio) VALUES (?,?,?) ON CONFLICT(cod_precio, lista) DO UPDATE SET precio = excluded.precio').run(cod, lista, precio);
    db.prepare("UPDATE articulos SET actualizado = datetime('now','localtime') WHERE cod_precio = ?").run(cod);
    return send(res, 200, { ok: true });
  }

  if (m === 'GET' && p === '/api/codigos-precio') {
    const t = String(q.get('q') || '').trim().toUpperCase();
    const filas = db.prepare(`SELECT c.cod_precio, c.costo,
        (SELECT COUNT(*) FROM articulos a WHERE a.cod_precio = c.cod_precio) articulos,
        (SELECT precio FROM precios WHERE cod_precio = c.cod_precio AND lista = 1) publico,
        (SELECT precio FROM precios WHERE cod_precio = c.cod_precio AND lista = 2) mayorista
      FROM codigos_precio c ${t ? 'WHERE c.cod_precio LIKE ?' : ''} ORDER BY c.cod_precio LIMIT 300`).all(...(t ? [`%${t}%`] : []));
    return send(res, 200, filas);
  }

  // Cómo va la búsqueda automática de tapas
  if (m === 'GET' && p === '/api/tapas/estado') {
    // Todo cuenta solo los discos con stock (los casetes no se buscan)
    const ronda = buscadorTapas.conDiscogs() ? 3 : 2;
    const c = db.prepare(`SELECT SUM(tapa IS NOT NULL) con_foto, SUM(contratapa IS NOT NULL) con_contratapa,
        SUM(tapa_via = 'revisar') para_revisar,
        SUM(${faltaBuscar(ronda)}) pendientes, SUM(${faltaFlojo(ronda)} AND NOT ${PACK}) pendientes_flojo,
        SUM(tapa IS NULL AND NOT ${faltaBuscar(ronda)} AND NOT ${faltaFlojo(ronda)} AND NOT ${PACK}) no_encontradas,
        SUM(tapa IS NULL AND ${PACK}) packs
      FROM articulos WHERE COALESCE(stock, 0) > 0 AND tipo <> 'CS'`).get();
    c.pendientes_stock = c.pendientes; // nombre viejo
    const discogs = !tapas.leerClave() ? 'falta' : buscadorTapas.claveMala ? 'mala' : 'ok';
    return send(res, 200, { ...c, ...buscadorTapas.estado, discogs, compartidas: compartidas.estado });
  }

  // Clave de Discogs para buscar fotos: se prueba, se guarda solo en esta PC y nunca se devuelve
  if (m === 'PUT' && p === '/api/tapas/clave-discogs') {
    const b = await body(req);
    try { await tapas.guardarClave(b.clave); }
    catch (e) { return send(res, e.claveMala ? 400 : 502, { error: e.claveMala ? 'Discogs no acepta esa clave. Fijate que esté copiada completa.' : 'No se pudo probar la clave (¿hay internet?)' }); }
    buscadorTapas.claveMala = false;
    buscadorTapas.despertar();
    return send(res, 200, { ok: true });
  }

  // Tapa "para revisar": ok = es la de este disco; si no, se saca y no vuelve a aparecer
  if (m === 'POST' && (r = p.match(/^\/api\/tapas\/(\d+)\/revision$/))) {
    const id = Number(r[1]);
    const a = articulo(id);
    if (!a) return send(res, 404, { error: 'No existe el artículo' });
    if (a.tapa_via !== 'revisar') return send(res, 409, { error: 'Esta tapa no estaba para revisar' });
    const b = await body(req);
    if (b.ok) {
      db.prepare("UPDATE articulos SET tapa_via = 'revisada' WHERE id = ?").run(id);
      return send(res, 200, { ok: true });
    }
    // la contratapa se saca solo si vino con esa misma tapa
    const conContra = a.contratapa && a.contratapa_origen && a.contratapa_origen === a.mb_release;
    await compartidas.descartar(a, conContra ? ['tapa', 'contratapa'] : ['tapa']);
    for (const f of [a.tapa, conContra ? a.contratapa : null]) if (f) fs.rmSync(path.join(TAPAS, f), { force: true });
    db.prepare(`UPDATE articulos SET tapa = NULL, mb_release = NULL, tapa_via = 'descartada', tapa_ronda = MAX(COALESCE(tapa_ronda, 0), 4)${conContra ? ', contratapa = NULL, contratapa_origen = NULL' : ''} WHERE id = ?`).run(id);
    return send(res, 200, { ok: true });
  }

  // Foto propia: la pantalla la manda achicada y en JPG. Reemplaza a la tapa que hubiera.
  if (m === 'PUT' && (r = p.match(/^\/api\/tapas\/(\d+)\/foto$/))) {
    const id = Number(r[1]);
    if (!articulo(id)) return send(res, 404, { error: 'No existe el artículo' });
    if (Number(req.headers['content-length'] || 0) > 12e6) return send(res, 413, { error: 'La foto es demasiado grande' });
    const foto = Buffer.from(String((await body(req)).imagen || '').replace(/^data:image\/jpeg;base64,/, ''), 'base64');
    if (foto.length < 1000 || foto[0] !== 0xff || foto[1] !== 0xd8 || foto[2] !== 0xff) return send(res, 400, { error: 'Ese archivo no es una foto que se pueda usar' });
    const nombre = `${id}_tapa.jpg`, destino = path.join(TAPAS, nombre);
    fs.mkdirSync(TAPAS, { recursive: true });
    fs.writeFileSync(destino + '.parte', foto); fs.renameSync(destino + '.parte', destino);
    db.prepare("UPDATE articulos SET tapa = ?, mb_release = 'propia', tapa_via = 'propia', actualizado = datetime('now','localtime') WHERE id = ?").run(nombre, id);
    compartidas.publicar(id, { reemplazar: true });
    return send(res, 200, { ok: true });
  }

  // Fotos de tapa de un artículo, en todos los lugares (los casetes no se buscan)
  if (m === 'POST' && (r = p.match(/^\/api\/tapas\/(\d+)$/))) {
    const id = Number(r[1]);
    const a = articulo(id);
    if (!a) return send(res, 404, { error: 'No existe el artículo' });
    if (a.tipo === 'CS') return send(res, 400, { error: 'Para casetes no se buscan fotos' });
    let fotos;
    try { fotos = await tapas.procesar(db, a, { sinDiscogs: !buscadorTapas.conDiscogs(), completar: a.tapa_via === 'propia' }); } catch (e) { return send(res, 502, { error: e.sinInternet ? 'No hay internet para buscar las fotos' : 'No se pudo buscar ahora, probá en un rato: ' + e.message }); }
    if (fotos.claveMala) buscadorTapas.claveMala = true;
    buscadorTapas.marcar(id, fotos);
    if (fotos.tapa || fotos.contratapa) compartidas.publicar(id, { reemplazar: true }); // pedida a mano: reemplaza a la del Drive
    const x = articulo(id);
    return send(res, 200, { encontro: fotos.tapa, tapa: x.tapa, contratapa: x.contratapa });
  }

  // Mercado Libre (simulado)
  if ((r = p.match(/^\/api\/ml\/(\d+)$/))) {
    const id = Number(r[1]);
    const a = articulo(id);
    if (!a) return send(res, 404, { error: 'No existe el artículo' });
    if (m === 'GET') return send(res, 200, { item: itemMl(a), estado: a.ml_estado, item_id: a.ml_item_id });
    if (m === 'POST') {
      db.prepare("UPDATE articulos SET ml_estado = 'simulado', ml_item_id = ?, actualizado = datetime('now','localtime') WHERE id = ?").run('MLA-SIM-' + id, id);
      return send(res, 200, { aviso: 'Publicado en Mercado Libre (simulado): no se mandó nada a ML', item: itemMl(articulo(id)) });
    }
    if (m === 'DELETE') {
      db.prepare("UPDATE articulos SET ml_estado = NULL, ml_item_id = NULL, actualizado = datetime('now','localtime') WHERE id = ?").run(id);
      return send(res, 200, { ok: true });
    }
  }

  // Pedidos / ventas (web y ML simulado)
  if (p === '/api/pedidos') {
    if (m === 'GET') {
      const filas = db.prepare('SELECT * FROM pedidos ORDER BY id DESC LIMIT 500').all();
      for (const x of filas) { try { x.detalle = JSON.parse(x.detalle); } catch { x.detalle = []; } }
      return send(res, 200, filas);
    }
    if (m === 'POST') {
      const b = await body(req);
      const canal = b.canal === 'ml' ? 'ml' : 'web';
      try { return send(res, 200, registrarPedido(canal, b.items)); } catch (e) { return send(res, 409, { error: e.message }); }
    }
  }

  // Discogs: comisiones y costos
  if (p === '/api/discogs/config') {
    if (m === 'GET') return send(res, 200, discogs.leerConfig(db));
    if (m === 'PUT') return send(res, 200, discogs.guardarConfig(db, await body(req)));
  }
  if (m === 'GET' && p === '/api/discogs/calcular') {
    const cfg = discogs.leerConfig(db);
    const paquete = q.get('paquete') || 'chico', destino = q.get('destino') || 'usa';
    let calculo = null;
    if (num(q.get('precio')) > 0) calculo = { manual: true, neto: num(q.get('neto')), ...discogs.desglose(num(q.get('precio')), cfg, paquete, destino) };
    else if (num(q.get('neto')) > 0) calculo = { manual: false, ...discogs.calcular(num(q.get('neto')), cfg, paquete, destino) };
    return send(res, 200, { calculo, config: cfg });
  }
  if (m === 'POST' && (r = p.match(/^\/api\/discogs\/venta\/(\d+)$/))) {
    const a = articulo(Number(r[1]));
    if (!a) return send(res, 404, { error: 'No existe el artículo' });
    const b = await body(req);
    const cfg = discogs.leerConfig(db);
    const c = discogs.deArticulo(a, cfg, b.destino || 'usa');
    if (!c) return send(res, 400, { error: 'El artículo no tiene precio de Discogs' });
    if (!((a.stock || 0) > 0)) return send(res, 409, { error: `Sin stock para vender (hay ${a.stock ?? 'sin contar'})` });
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE articulos SET stock = ? WHERE id = ?').run(a.stock - 1, a.id);
      db.prepare("INSERT INTO movimientos_stock (articulo_id, tipo, cantidad, stock_resultante, nota) VALUES (?, 'venta_discogs', -1, ?, ?)").run(a.id, a.stock - 1, `US$ ${c.total} · ${c.destino_txt}`);
      const detalle = [{ id: a.id, descripcion: `${a.artista} - ${a.titulo}`, cantidad: 1, precio: c.precio, envio: c.envio, destino: c.destino }];
      const pr = db.prepare("INSERT INTO pedidos (canal, total, detalle, moneda, comision_dev) VALUES ('discogs', ?, ?, 'USD', ?)").run(c.total, JSON.stringify(detalle), c.comDev);
      db.exec('COMMIT');
      return send(res, 200, { pedido: Number(pr.lastInsertRowid), calculo: c });
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  // Comisión del desarrollador por mes
  if (m === 'GET' && p === '/api/comisiones') {
    if (!discogs.leerConfig(db).ver_comisiones) return send(res, 200, []);
    return send(res, 200, db.prepare(`SELECT substr(fecha, 1, 7) mes, COUNT(*) ventas,
        ROUND(SUM(CASE WHEN COALESCE(moneda, 'ARS') = 'ARS' THEN comision_dev END), 2) comision_ars,
        ROUND(SUM(CASE WHEN moneda = 'USD' THEN comision_dev END), 2) comision_usd
      FROM pedidos WHERE comision_dev IS NOT NULL GROUP BY mes ORDER BY mes DESC`).all());
  }
  if (m === 'GET' && p === '/api/comisiones.pdf') {
    if (!discogs.leerConfig(db).ver_comisiones) return send(res, 404, { error: 'No disponible' });
    const mes = /^\d{4}-\d{2}$/.test(q.get('mes') || '') ? q.get('mes') : new Date().toISOString().slice(0, 7);
    const cfg = discogs.leerConfig(db);
    const fmt = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const plata = (mon) => (v) => (v == null ? '—' : (mon === 'USD' ? 'US$ ' : '$ ') + fmt.format(v));
    const CANAL = { ml: 'Mercado Libre', web: 'Web', discogs: 'Discogs' };
    const filas = [], totales = {};
    for (const x of db.prepare("SELECT * FROM pedidos WHERE substr(fecha, 1, 7) = ? AND comision_dev IS NOT NULL ORDER BY canal, id").all(mes)) {
      let det = []; try { det = JSON.parse(x.detalle); } catch {}
      const mon = x.moneda || 'ARS';
      const base = x.canal === 'discogs' ? det.reduce((s, i) => s + (i.precio || 0) * (i.cantidad || 1), 0) : x.total;
      filas.push({ grupo: CANAL[x.canal] || x.canal, fecha: String(x.fecha).slice(0, 10).split('-').reverse().join('/'), pedido: x.id,
        descripcion: det.map((i) => `${i.cantidad} × ${i.descripcion}`).join(' / '),
        base: plata(mon)(base), cobrado: plata(mon)(x.total), comision: plata(mon)(x.comision_dev) });
      totales[mon] = Math.round(((totales[mon] || 0) + x.comision_dev) * 100) / 100;
    }
    const totTxt = Object.entries(totales).map(([mon, v]) => plata(mon)(v)).join(' + ') || '0';
    if (filas.length) filas.push({ grupo: 'TOTAL A COBRAR', descripcion: 'Total del mes', comision: totTxt });
    const [anio, mm] = mes.split('-');
    const nombreMes = new Date(Number(anio), Number(mm) - 1, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
    const { pdf } = require('./pdf').listadoPdf({
      titulo: `Canta Claro · Comisión del desarrollador · ${nombreMes}`,
      subtitulo: `${filas.length ? filas.length - 1 : 0} ventas · Mercado Libre ${cfg.dev_ml_pct}% · Web ${cfg.dev_web_pct}% · Discogs ${cfg.desarrollador_pct}% · A cobrar: ${totTxt}`,
      pie: `Generado el ${new Date().toLocaleString('es-AR')}`,
      columnas: [
        { titulo: 'Fecha', ancho: 70, campo: 'fecha' },
        { titulo: 'Nº', ancho: 26, campo: 'pedido', derecha: true },
        { titulo: 'Artículo', ancho: 230, campo: 'descripcion' },
        { titulo: 'Base', ancho: 66, campo: 'base', derecha: true },
        { titulo: 'Cobrado', ancho: 66, campo: 'cobrado', derecha: true },
        { titulo: 'Comisión', ancho: 80, campo: 'comision', derecha: true },
      ],
      filas: filas.length ? filas : [{ descripcion: 'No hubo ventas con comisión este mes' }],
      grupo: filas.length ? (x) => x.grupo : null,
    });
    const nombre = `Comision ${mes}.pdf`;
    guardarPdf(nombre, pdf);
    res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="${nombre}"` });
    return res.end(pdf);
  }

  // Tienda web: artículos publicados
  if (m === 'GET' && p === '/api/tienda') {
    const where = ['publicado_web = 1'], args = [];
    for (const w of normalizar(q.get('q') || '').split(/\s+/).filter(Boolean)) { where.push('busqueda LIKE ?'); args.push(`%${w}%`); }
    if (q.get('tipo')) { where.push('tipo = ?'); args.push(q.get('tipo')); }
    const lim = 24, pag = Math.max(Number(q.get('pagina')) || 1, 1);
    const sql = 'WHERE ' + where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) n FROM v_articulos ${sql}`).get(...args).n;
    const filas = db.prepare(`SELECT id, tipo, artista, titulo, genero, precio_venta_ml precio_publico, stock, tapa, contratapa
      FROM v_articulos ${sql} ORDER BY artista COLLATE NOCASE, titulo COLLATE NOCASE LIMIT ? OFFSET ?`).all(...args, lim, (pag - 1) * lim);
    for (const x of filas) x.tipo_nombre = TIPOS[x.tipo] || x.tipo;
    return send(res, 200, { total, pagina: pag, limite: lim, filas });
  }

  // Copia de seguridad manual
  if (m === 'POST' && p === '/api/copia') {
    const { hacerCopia } = require('./copia');
    const c = hacerCopia('manual');
    drive.enviarAparte();
    return send(res, 200, { ...c, drive: drive.emisor()?.nombre || null });
  }

  // Versión del programa, última copia y aviso de actualización (se muestra una vez)
  if (m === 'GET' && p === '/api/version') {
    const leer = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
    const v = leer(path.join(__dirname, '..', 'version.json')) || {};
    const fAviso = path.join(DATA_DIR, 'actualizacion', 'ultima.json');
    const aviso = leer(fAviso);
    if (aviso) { try { fs.rmSync(fAviso, { force: true }); } catch {} }
    let ultima = null;
    try { ultima = require('./copia').listarCopias()[0]?.nombre || null; } catch {}
    return send(res, 200, { version: v.version || '—', fecha: v.fecha || null, ultima_copia: ultima, aviso });
  }

  // Botón Actualizar (F12): busca una versión nueva del programa. Nunca toca los datos (antes hace una copia).
  if (m === 'POST' && p === '/api/actualizar') {
    const r = require('child_process').spawnSync(process.execPath, ['--no-warnings', path.join(__dirname, 'actualizar.js')], { encoding: 'utf8', timeout: 5 * 60 * 1000, env: process.env });
    if (r.stdout) console.log(r.stdout.trim());
    const leer = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; } };
    const version = leer(path.join(__dirname, '..', 'version.json')).version || '—';
    const resultado = r.status === 10 ? 'actualizado' : r.status === 0 ? 'al_dia' : 'sin_conexion';
    if (resultado === 'actualizado') { try { fs.rmSync(path.join(DATA_DIR, 'actualizacion', 'ultima.json'), { force: true }); } catch {} }
    return send(res, 200, { resultado, version });
  }

  // Apagado (lo llama INICIAR.vbs al cerrar la ventana, y DETENER.vbs)
  // Contesta enseguida, deja de atender (libera el puerto) y recién ahí guarda la copia al cerrar y termina
  // Ventanas abiertas: cada página mantiene abierta esta conexión. Mientras haya una, el sistema no se apaga.
  if (m === 'GET' && p === '/api/vivo') {
    if (apagando) return send(res, 503, { error: 'Se está cerrando' });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': hola\n\n');
    ventanas.add(res);
    esperandoHasta = 0;
    revisarApagado();
    const ping = setInterval(() => { try { res.write(': sigo\n\n'); } catch {} }, 20000);
    req.on('close', () => { clearInterval(ping); ventanas.delete(res); revisarApagado(); });
    return;
  }
  // El acceso directo avisa que va a abrir una ventana: no apagar mientras se abre, y apagar cuando se cierre la última
  if (m === 'POST' && p === '/api/abriendo') {
    if (apagando) return send(res, 503, { error: 'Se está cerrando' });
    autoApagar = true;
    esperandoHasta = Date.now() + 1000 * Math.min(Math.max(Number(q.get('seg')) || 60, 60), 600);
    revisarApagado();
    return send(res, 200, { ok: true });
  }
  if (m === 'GET' && p === '/api/abierto') {
    const si = !apagando && (ventanas.size > 0 || Date.now() < esperandoHasta);
    return send(res, si ? 200 : 409, { abierto: si, ventanas: ventanas.size });
  }
  if (m === 'POST' && p === '/api/apagar') {
    // ?ya=1 (DETENER.vbs, instalador): apagar aunque haya ventanas abiertas
    if (q.get('ya')) { send(res, 200, { ok: true }); apagarYa(); return; }
    pedidoApagar = true;
    revisarApagado();
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { error: 'No existe ' + p });
}

// ---------- búsqueda automática de tapas ----------
// Mientras el programa está abierto, va bajando de a una las tapas que faltan (cada sitio pide ir despacio).
// Primero los que tienen stock, después los que tienen código de barras. Los casetes no se buscan (pedido del dueño).
// Solo se buscan los discos CON STOCK (pedido del dueño): si uno pasa a tener stock, entra en la búsqueda.
// tapa_ronda dice hasta dónde se buscó cada uno: 2 = en todos lados menos Discogs, 3 = también en Discogs,
// 4 = también la segunda búsqueda, menos estricta (lo que encuentra queda "para revisar").
// Al cargar la clave de Discogs (F8) se vuelve a pasar, solo por Discogs, por los que quedaron sin tapa o sin contratapa.
// Lo ya buscado no se repite solo (F9 en la ficha lo reintenta).
const faltaBuscar = (ronda) => `(COALESCE(stock, 0) > 0 AND tipo <> 'CS' AND COALESCE(tapa_ronda, 0) < ${ronda} AND (tapa IS NULL${ronda === 3 ? " OR (contratapa IS NULL AND length(upc) IN (12, 13) AND upc NOT GLOB '*[^0-9]*')" : ''}))`;
const PACK = "(UPPER(TRIM(COALESCE(sello_nro, ''))) LIKE 'PACK %' OR UPPER(artista || ' ' || titulo) LIKE '%EN OFERTA%' OR UPPER(artista || ' ' || titulo) LIKE '%PELICULA OFERTA%' OR UPPER(artista || ' ' || titulo) LIKE '%TEMPORADA COMPLETA%' OR UPPER(artista || ' ' || titulo) LIKE '%EN PACK%')";
const faltaFlojo = (ronda) => `(COALESCE(stock, 0) > 0 AND tipo <> 'CS' AND tapa IS NULL AND COALESCE(tapa_ronda, 0) >= ${ronda} AND COALESCE(tapa_ronda, 0) < 4)`;
const buscadorTapas = {
  estado: { activo: process.env.CANTACLARO_SIN_TAPAS !== '1', buscadas: 0, encontradas: 0, contratapas: 0, actual: null, error: null },
  claveMala: false,
  conDiscogs() { return !this.claveMala && !!tapas.leerClave(); },
  marcar(id, r, flojo = false) {
    const ronda = flojo ? 4 : r && r.conDiscogs && !r.claveMala ? 3 : 2;
    db.prepare("UPDATE articulos SET tapa_buscada = datetime('now','localtime'), tapa_ronda = MAX(COALESCE(tapa_ronda, 0), ?) WHERE id = ?").run(ronda, id);
  },
  despertar: () => {},
  async correr() {
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));
    const siguiente = (ronda) => db.prepare(`SELECT * FROM articulos WHERE ${faltaBuscar(ronda)}
      ORDER BY (COALESCE(stock, 0) > 0) DESC, (tapa IS NULL) DESC, (tipo IN ('CD', 'LP')) DESC, (length(upc) IN (12, 13) AND upc NOT GLOB '*[^0-9]*') DESC, id ${compartidas.sentido} LIMIT 1`).get();
    const siguienteFlojo = (ronda) => db.prepare(`SELECT * FROM articulos WHERE ${faltaFlojo(ronda)} AND NOT ${PACK}
      ORDER BY (tipo IN ('CD', 'LP')) DESC, id ${compartidas.sentido} LIMIT 1`).get();
    const st = this.estado;
    let fallos = 0, ultimoFallo = null;
    await espera(15000); // que primero arranque tranquilo el programa
    await compartidas.arrancar(); // ver primero qué bajaron las otras PCs
    while (st.activo) {
      if (licencia.licencia()?.vencida) { st.activo = false; break; } // vencida: no se cambia nada
      const conDiscogs = this.conDiscogs();
      let a = siguiente(conDiscogs ? 3 : 2), flojo = false;
      if (!a) { a = siguienteFlojo(conDiscogs ? 3 : 2); flojo = !!a; }
      if (!a) { // no queda nada: mirar de nuevo en 5 minutos (por si algún disco pasó a tener stock), o al cargar la clave de Discogs
        st.actual = null;
        await Promise.race([espera(5 * 60 * 1000), new Promise((r) => { this.despertar = r; })]);
        continue;
      }
      st.actual = `${a.artista} - ${a.titulo}`;
      const anotar = (r) => { if (r?.tapa) st.encontradas++; if (r?.contratapa) st.contratapas++; };
      if (await compartidas.traer(a)) continue; // ya la bajó otra PC
      try {
        const r = flojo ? await tapas.procesarFlojo(db, a, { sinDiscogs: !conDiscogs }) : await tapas.procesar(db, a, { tocarActualizado: false, completar: true, sinDiscogs: !conDiscogs, soloDiscogs: conDiscogs && (a.tapa_ronda === 2 || !!a.tapa) });
        if (r.claveMala) this.claveMala = true; // se sigue sin Discogs hasta que carguen una clave buena
        this.marcar(a.id, r, flojo);
        await compartidas.publicar(a.id);
        st.buscadas++; anotar(r);
        st.error = null; fallos = 0;
      } catch (e) {
        // Sin internet: esperar, sin dar por buscado el disco. Si anda internet y el mismo disco falla 3 veces, se saltea.
        st.error = e.message; st.sin_internet = !!e.sinInternet;
        anotar(e.res);
        if (!e.sinInternet) {
          fallos = ultimoFallo === a.id ? fallos + 1 : 1; ultimoFallo = a.id;
          if (fallos >= 3) { this.marcar(a.id, e.res, flojo); fallos = 0; }
        }
        await espera(e.sinInternet ? 60 * 1000 : 10 * 1000);
      }
    }
  },
};

// ---------- archivos ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
function archivo(res, base, rel) {
  const f = path.normalize(path.join(base, rel));
  if (!f.startsWith(base) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('No existe'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(f).pipe(res);
}

let apagando = false;
// Apagado: cuando no queda ninguna ventana abierta (unos segundos de gracia, por si se vuelve a abrir enseguida).
// Contesta al instante y la copia de seguridad se hace después, ya sin atender pedidos.
const ventanas = new Set();
let pedidoApagar = false, autoApagar = false, esperandoHasta = 0, timerApagar = null;
function revisarApagado() {
  clearTimeout(timerApagar); timerApagar = null;
  if (apagando || ventanas.size > 0 || !(pedidoApagar || autoApagar)) return;
  timerApagar = setTimeout(() => {
    if (ventanas.size > 0) return;
    if (Date.now() < esperandoHasta) return revisarApagado();
    apagarYa();
  }, Math.max(3000, esperandoHasta - Date.now()));
}
function apagarYa() {
  if (apagando) return;
  apagando = true;
  servidor.close();
  for (const v of ventanas) { try { v.end(); } catch {} }
  setTimeout(() => {
    if (!SOLO_VER) {
      try { const c = require('./copia').hacerCopia('al cerrar'); console.log('Copia al cerrar:', c.ruta); } catch (e) { console.error('No se pudo hacer la copia al cerrar:', e.message); }
      drive.enviarAparte();
    }
    try { db.close(); } catch {}
    process.exit(0);
  }, 200);
}
// ---------- ingreso ----------
// La galleta lleva el puerto en el nombre: en localhost se comparten entre puertos y no se tienen que pisar.
const GALLETA = 'cc_' + PORT;
const galleta = (req) => (String(req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${GALLETA}=([0-9a-f]+)`)) || [])[1];
const ponerSesion = (res, t) => res.setHeader('Set-Cookie', `${GALLETA}=${t}; Path=/; HttpOnly; SameSite=Strict`);
const pideIngreso = () => usuarios.hay() || usuarios.instalada();
// Lo que usan el acceso directo y la pantalla de ingreso, antes de poner la contraseña
const SIN_INGRESO = new Set(['/api/meta', '/api/vivo', '/api/abriendo', '/api/abierto', '/api/apagar']);
function sesionDe(req) {
  if (!SOLO_VER && !pideIngreso()) return { usuario: null, rol: 'admin' };
  return usuarios.sesion(galleta(req)) || null;
}
const SIN_PAGINA = /^\/(styles\.css|icono\.ico|comun\.js|ingreso\.js)$/; // lo único que se ve sin ingresar
const CARPETAS_TAPAS = [TAPAS, ...(process.env.CANTACLARO_TAPAS_DE || '').split('|').filter(Boolean)];

const servidor = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  const p = decodeURIComponent(u.pathname), m = req.method;
  try {
    // Base ajena: se entra con la llave que armó el programa que la abrió
    if (SOLO_VER && p === '/' && u.searchParams.get('llave') && u.searchParams.get('llave') === process.env.CANTACLARO_LLAVE) {
      ponerSesion(res, usuarios.abrirSesion(null, 'mirar'));
      res.writeHead(302, { Location: '/' }); return res.end();
    }
    req.sesion = sesionDe(req);
    if (p.startsWith('/api/')) return await api(req, res, m, p, u.searchParams);
    if (!req.sesion && !SIN_PAGINA.test(p)) {
      if (SOLO_VER || !['/', '/index.html', '/tienda', '/tienda/'].includes(p)) { res.writeHead(403); return res.end('Hay que ingresar'); }
      return archivo(res, PUBLIC, 'ingreso.html');
    }
    if (p.startsWith('/tapas/')) return archivo(res, CARPETAS_TAPAS.find((d) => fs.existsSync(path.join(d, path.basename(p)))) || TAPAS, p.slice(7));
    if (p === '/' || p === '/index.html') return archivo(res, PUBLIC, 'index.html');
    if (p === '/tienda' || p === '/tienda/') return archivo(res, PUBLIC, 'tienda.html');
    return archivo(res, PUBLIC, p.slice(1));
  } catch (e) {
    console.error(e);
    try { db.exec('ROLLBACK'); } catch {}
    if (!res.headersSent) send(res, 500, { error: e.message });
  }
});

servidor.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`\n  El sistema ya está abierto en otra ventana (puerto ${PORT}).`);
    process.exit(0);
  }
  throw e;
});

servidor.listen(PORT, '127.0.0.1', () => {
  console.log('\n  Disquería Canta Claro - prototipo local');
  console.log(`  Administración:  http://localhost:${PORT}/`);
  console.log(`  Tienda web:      http://localhost:${PORT}/tienda`);
  console.log(`  Base de datos:   ${DB_PATH}`);
  console.log('  (Cerrá esta ventana o apretá Ctrl+C para apagarlo)\n');
  // La copia diaria va en un proceso aparte: la primera vez copia todas las fotos y no tiene que trabar la pantalla
  if (!SOLO_VER) try { require('child_process').spawn(process.execPath, ['--no-warnings', path.join(__dirname, 'copia.js'), '--diaria'], { stdio: 'inherit', windowsHide: true }); } catch (e) { console.error('No se pudo hacer la copia diaria:', e.message); }
  // Por si la última copia no llegó a salir (sin internet, o se apagó la compu enseguida)
  if (!SOLO_VER) setTimeout(() => drive.enviarAparte(), 60 * 1000);
  if (licencia.licencia()?.vencida) buscadorTapas.estado.activo = false;
  if (buscadorTapas.estado.activo) buscadorTapas.correr().catch((e) => console.error('Búsqueda de tapas detenida:', e.message));
});

process.on('SIGINT', () => {
  if (!SOLO_VER) try { const c = require('./copia').hacerCopia('al cerrar'); console.log('Copia al cerrar:', c.ruta); } catch {}
  process.exit(0);
});

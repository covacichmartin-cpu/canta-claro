// Conexión y esquema de la base SQLite del nuevo sistema.
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

// La base vive en el disco local (no en Google Drive): SQLite y la sincronización de Drive no se llevan bien.
const DATA_DIR = process.env.DISQUERIA_DATA || path.join(process.env.LOCALAPPDATA || require('os').homedir(), 'CantaClaro2019');
const DB_PATH = path.join(DATA_DIR, 'disqueria.db');
const VENTAS_DIR = process.env.CHALTEN_DIR || path.join(__dirname, '..', '..', 'BACKUP-2019');

function normalizar(s) {
  return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
}

function abrir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  return db;
}

const ESQUEMA = `
CREATE TABLE IF NOT EXISTS listas (
  lista INTEGER PRIMARY KEY,
  nombre TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS codigos_precio (
  cod_precio TEXT PRIMARY KEY,
  tipo TEXT, sello TEXT, serie TEXT,
  costo REAL
);
CREATE TABLE IF NOT EXISTS precios (
  cod_precio TEXT NOT NULL,
  lista INTEGER NOT NULL REFERENCES listas(lista),
  precio REAL NOT NULL,
  PRIMARY KEY (cod_precio, lista)
);
CREATE TABLE IF NOT EXISTS articulos (
  id INTEGER PRIMARY KEY,
  cod_art TEXT NOT NULL UNIQUE,
  tipo TEXT,
  sello_nro TEXT,
  artista TEXT,
  titulo TEXT,
  upc TEXT,
  prodno_arg TEXT,
  prodno_usa TEXT,
  genero TEXT,
  cod_precio TEXT,
  precio_propio REAL,          -- si tiene valor, pisa el precio de lista Público para este artículo
  stock INTEGER,               -- NULL = todavía no se contó
  stock_2017 INTEGER,          -- referencia del sistema viejo, no usar para vender
  precio_ficha_2017 REAL,      -- campo PRECIO de ARTICULO.DBF, solo referencia
  ult_venta TEXT,
  fecha_alta TEXT,
  publicado_web INTEGER NOT NULL DEFAULT 0,
  ml_estado TEXT,              -- NULL | 'simulado'
  ml_item_id TEXT,
  tapa TEXT,                   -- archivo de imagen en <datos>/tapas
  contratapa TEXT,
  mb_release TEXT,             -- id del release en MusicBrainz de donde salieron las fotos
  origen TEXT,                 -- NULL = vino de CHALTEN; 'nuevo' = dado de alta en este sistema
  precio_ml REAL,              -- precio de venta en Mercado Libre y web (pesos); vacío = usa el Público
  discogs_neto REAL,           -- lo que se quiere recibir limpio por Discogs (US$)
  discogs_precio_manual REAL,  -- precio de Discogs cargado a mano (US$); pisa el calculado
  busqueda TEXT,               -- texto normalizado para buscar
  actualizado TEXT
);
CREATE INDEX IF NOT EXISTS ix_art_tipo ON articulos(tipo);
CREATE INDEX IF NOT EXISTS ix_art_genero ON articulos(genero);
CREATE INDEX IF NOT EXISTS ix_art_codprecio ON articulos(cod_precio);
CREATE TABLE IF NOT EXISTS movimientos_stock (
  id INTEGER PRIMARY KEY,
  articulo_id INTEGER NOT NULL REFERENCES articulos(id),
  fecha TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  tipo TEXT NOT NULL,          -- recuento | ajuste | venta_web | venta_ml
  cantidad INTEGER NOT NULL,   -- delta (+/-); en recuento, el valor contado
  stock_resultante INTEGER,
  nota TEXT
);
CREATE TABLE IF NOT EXISTS pedidos (
  id INTEGER PRIMARY KEY,
  fecha TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  canal TEXT NOT NULL,         -- web | ml
  total REAL NOT NULL,
  detalle TEXT NOT NULL,       -- JSON con los ítems
  moneda TEXT DEFAULT 'ARS',
  comision_dev REAL            -- comisión del desarrollador (ventas Discogs)
);
`;

// La vista se recrea en cada arranque (después de agregar columnas nuevas)
const VISTA = `
DROP VIEW IF EXISTS v_articulos;
CREATE VIEW v_articulos AS
SELECT a.*,
  COALESCE(a.precio_propio, p1.precio) AS precio_publico,
  p2.precio AS precio_mayorista,
  p1.precio AS precio_lista_publico,
  COALESCE(a.precio_ml, a.precio_propio, p1.precio) AS precio_venta_ml,
  c.costo AS costo
FROM articulos a
LEFT JOIN precios p1 ON p1.cod_precio = a.cod_precio AND p1.lista = 1
LEFT JOIN precios p2 ON p2.cod_precio = a.cod_precio AND p2.lista = 2
LEFT JOIN codigos_precio c ON c.cod_precio = a.cod_precio;
`;

module.exports = { abrir, ESQUEMA, VISTA, DB_PATH, DATA_DIR, VENTAS_DIR, normalizar };

// Calculadora de precios para vender en Discogs (en dólares).
// A partir de lo que el dueño quiere recibir limpio por un disco, calcula el precio a publicar
// y el envío a cobrar, descontando comisiones y el costo real del correo.
// El correo se carga en PESOS (tarifa de Correo Argentino) según paquete y destino, y se pasa a dólares
// con el tipo de cambio configurado.
const DEFAULT = {
  discogs_pct: 9,       // comisión de Discogs (sobre disco + envío)
  paypal_pct: 5,        // comisión de cobro (PayPal / Discogs Payments) (sobre disco + envío)
  desarrollador_pct: 0, // comisión del desarrollador (sobre el precio del disco): ver COMISIONES abajo
  tipo_cambio: 1652,    // pesos por dólar (MEP compra)
  correo_chico_usa: 54800,   // CD / casete / DVD (hasta 500 g) a EE. UU., en pesos
  correo_chico_europa: 57500, // ídem a Europa
  correo_grande_usa: 87000,   // LP / libro (hasta 1 kg) a EE. UU., en pesos
  correo_grande_europa: 90400, // ídem a Europa
  redondeo: 0.01,       // redondear hacia arriba a múltiplos de esto (0.01, 0.10, 0.50, 1)
  dev_ml_pct: 0,        // comisión del desarrollador sobre ventas por Mercado Libre
  dev_web_pct: 0,       // comisión del desarrollador sobre ventas por la web propia
};
const DESTINOS = { usa: 'EE. UU.', europa: 'Europa' };
const PAQUETES = { chico: 'CD, casete o DVD (hasta 500 g)', grande: 'LP o libro (hasta 1 kg)' };
const paqueteDeTipo = (tipo) => (['LP', 'LB'].includes(String(tipo || '').toUpperCase()) ? 'grande' : 'chico');

// Las comisiones del desarrollador no van en el programa: salen de un archivo comisiones.json que está solo en las
// PCs que las usan, en la carpeta de arriba del programa (ej. {"desarrollador_pct": 5, "dev_ml_pct": 5, "dev_web_pct": 5}).
// Sin ese archivo valen 0 y no se muestran en ninguna pantalla.
const COMISIONES = ['desarrollador_pct', 'dev_ml_pct', 'dev_web_pct'];
const ARCHIVO_COMISIONES = require('path').join(__dirname, '..', '..', 'comisiones.json');
function comisionesLocales() {
  try { return JSON.parse(require('fs').readFileSync(ARCHIVO_COMISIONES, 'utf8').replace(/^\uFEFF/, '')); } catch { return null; }
}

function leerConfig(db) {
  db.exec('CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT)');
  const cfg = { ...DEFAULT };
  const locales = comisionesLocales();
  for (const k of COMISIONES) if (locales && locales[k] !== '' && !isNaN(Number(locales[k]))) cfg[k] = Number(locales[k]);
  for (const r of db.prepare("SELECT clave, valor FROM config WHERE clave LIKE 'cfg.%'").all()) {
    const k = r.clave.slice(4);
    if (COMISIONES.includes(k) && !locales) continue; // sin el archivo, las comisiones son 0 aunque la base tenga otras
    if (k in cfg && r.valor !== '' && !isNaN(Number(r.valor))) cfg[k] = Number(r.valor);
  }
  cfg.ver_comisiones = !!locales;
  return cfg;
}

function guardarConfig(db, valores) {
  db.exec('CREATE TABLE IF NOT EXISTS config (clave TEXT PRIMARY KEY, valor TEXT)');
  const st = db.prepare('INSERT INTO config (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor');
  const locales = comisionesLocales();
  for (const k of Object.keys(DEFAULT)) if ((locales || !COMISIONES.includes(k)) && k in valores && valores[k] !== '' && !isNaN(Number(valores[k]))) st.run('cfg.' + k, String(Number(valores[k])));
  return leerConfig(db);
}

const arriba = (v, paso) => { const p = paso > 0 ? paso : 0.01; return Math.round(Math.ceil(v / p - 1e-9) * p * 100) / 100; };
const r2 = (v) => Math.round(v * 100) / 100;

/** Costo real del correo en dólares y en pesos */
function correo(cfg, paquete = 'chico', destino = 'usa') {
  const p = PAQUETES[paquete] ? paquete : 'chico', d = DESTINOS[destino] ? destino : 'usa';
  const pesos = cfg[`correo_${p}_${d}`];
  return { paquete: p, destino: d, pesos, dolares: r2(pesos / cfg.tipo_cambio) };
}

/** neto: dólares que se quieren recibir limpios por el disco */
function calcular(neto, cfg, paquete, destino) {
  neto = Number(neto);
  if (!(neto > 0)) return null;
  const cobro = (cfg.discogs_pct + cfg.paypal_pct) / 100;   // se cobra sobre disco + envío
  const dev = cfg.desarrollador_pct / 100;                  // solo sobre el disco
  if (cobro + dev >= 1) throw new Error('Las comisiones suman 100% o más');
  const precio = arriba(neto / (1 - cobro - dev), cfg.redondeo);
  return { neto, ...desglose(precio, cfg, paquete, destino) };
}

/** Qué pasa con la plata si el disco se publica a "precio" (sirve también para precios cargados a mano) */
function desglose(precio, cfg, paquete, destino) {
  precio = Number(precio);
  const c = correo(cfg, paquete, destino);
  const cobro = (cfg.discogs_pct + cfg.paypal_pct) / 100;
  const envio = arriba(c.dolares / (1 - cobro), cfg.redondeo);
  const total = r2(precio + envio);
  const comDiscogs = r2(total * cfg.discogs_pct / 100);
  const comPaypal = r2(total * cfg.paypal_pct / 100);
  const comDev = r2(precio * cfg.desarrollador_pct / 100);
  const queda = r2(total - comDiscogs - comPaypal - comDev - c.dolares);
  return { precio, envio, total, comDiscogs, comPaypal, comDev, correo: c.dolares, correo_pesos: c.pesos,
    paquete: c.paquete, destino: c.destino, paquete_txt: PAQUETES[c.paquete], destino_txt: DESTINOS[c.destino], queda };
}

/** Precio final de Discogs de un artículo: el cargado a mano o, si no hay, el calculado desde el neto.
 *  El precio del disco no depende del destino; el envío sí. */
function deArticulo(a, cfg, destino = 'usa') {
  const paquete = paqueteDeTipo(a.tipo);
  if (a.discogs_precio_manual > 0) return { manual: true, neto: a.discogs_neto || null, ...desglose(a.discogs_precio_manual, cfg, paquete, destino) };
  if (a.discogs_neto > 0) return { manual: false, ...calcular(a.discogs_neto, cfg, paquete, destino) };
  return null;
}

module.exports = { DEFAULT, DESTINOS, PAQUETES, paqueteDeTipo, leerConfig, guardarConfig, correo, calcular, desglose, deArticulo };

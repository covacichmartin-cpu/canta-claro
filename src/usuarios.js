// Ingreso con usuario y contraseña.
// - rol "admin": todo. rol "carga": consulta todo, y crea y modifica artículos, stock, precios y tapas (nada más).
// - Los usuarios están en <datos>\usuarios.json, solo en esa PC: no van en la base ni en las copias, y nunca en el programa.
//   La contraseña no se guarda: se guarda su huella (scrypt con sal).
// - Versión instalada (hay config.ini): el ingreso es obligatorio; la primera vez pide crear las contraseñas.
//   Sin config.ini y sin usuarios.json: se usa sin ingreso, como siempre.
// - Si se pierde la contraseña de admin: con el programa cerrado, borrar usuarios.json y volver a crearlas al abrir.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { DATA_DIR } = require('./db');

const ARCHIVO = path.join(DATA_DIR, 'usuarios.json');
const CONFIG = path.join(__dirname, '..', '..', 'config.ini');
const instalada = () => fs.existsSync(CONFIG);
const hay = () => fs.existsSync(ARCHIVO);
const norm = (s) => String(s || '').trim().toLowerCase();
const error = (msg, codigo = 400) => Object.assign(new Error(msg), { codigo });

/** Nombre propuesto para el segundo usuario: USUARIO=... en config.ini (lo escribe el instalador) */
function sugerido() {
  try { return norm(fs.readFileSync(CONFIG, 'latin1').match(/^\s*USUARIO\s*=(.*)$/im)?.[1]); } catch { return ''; }
}

function leer() {
  if (!hay()) return [];
  try { return JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')).usuarios || []; }
  catch { throw error('El archivo de usuarios está dañado. Con el programa cerrado, borralo y volvé a crear las contraseñas: ' + ARCHIVO, 500); }
}
function escribir(usuarios) {
  const parte = ARCHIVO + '.parte';
  fs.writeFileSync(parte, JSON.stringify({ usuarios }, null, 1));
  fs.renameSync(parte, ARCHIVO);
}
const huella = (clave, sal) => crypto.scryptSync(String(clave), sal, 32).toString('hex');

function armar(nombre, rol, clave) {
  nombre = norm(nombre); clave = String(clave || '');
  if (!/^[a-z0-9ñáéíóúü._-]{2,20}$/.test(nombre)) throw error('El usuario tiene que tener entre 2 y 20 letras o números, sin espacios');
  if (clave.length < 4) throw error(`La contraseña de ${nombre} tiene que tener 4 letras o números como mínimo`);
  if (norm(clave) === nombre) throw error(`La contraseña de ${nombre} no puede ser igual al usuario`);
  const sal = crypto.randomBytes(16).toString('hex');
  return { nombre, rol, sal, hash: huella(clave, sal) };
}

/** Primera vez: el admin y, si se quiere, un segundo usuario de carga */
function primeraVez({ clave, otro, claveOtro }) {
  if (hay()) throw error('Las contraseñas ya están creadas', 409);
  const lista = [armar('admin', 'admin', clave)];
  if (norm(otro)) {
    if (norm(otro) === 'admin') throw error('El segundo usuario no se puede llamar admin');
    if (String(clave) === String(claveOtro)) throw error('Las dos contraseñas tienen que ser distintas');
    lista.push(armar(otro, 'carga', claveOtro));
  }
  escribir(lista);
}
/** Cambia la contraseña de un usuario, o crea uno de carga */
function guardar(nombre, clave) {
  const lista = leer(), i = lista.findIndex((u) => u.nombre === norm(nombre));
  const u = armar(nombre, i >= 0 ? lista[i].rol : 'carga', clave);
  if (i >= 0) lista[i] = u; else lista.push(u);
  escribir(lista);
  cerrarDe(u.nombre);
}
function borrar(nombre) {
  const lista = leer(), u = lista.find((x) => x.nombre === norm(nombre));
  if (!u) throw error('No existe ese usuario', 404);
  if (u.rol === 'admin') throw error('El usuario admin no se puede borrar');
  escribir(lista.filter((x) => x !== u));
  cerrarDe(u.nombre);
}

// ---------- sesiones (en memoria: al cerrar el programa se vuelve a pedir la contraseña) ----------
const sesiones = new Map();
const abrirSesion = (usuario, rol) => { const t = crypto.randomBytes(24).toString('hex'); sesiones.set(t, { usuario, rol }); return t; };
const cerrarSesion = (t) => sesiones.delete(t);
const cerrarDe = (nombre) => { for (const [t, s] of sesiones) if (s.usuario === nombre) sesiones.delete(t); };

async function ingresar(nombre, clave) {
  const u = leer().find((x) => x.nombre === norm(nombre));
  const bien = u && crypto.timingSafeEqual(Buffer.from(huella(clave, u.sal), 'hex'), Buffer.from(u.hash, 'hex'));
  if (!bien) { await new Promise((r) => setTimeout(r, 800)); throw error('El usuario o la contraseña no son correctos', 401); }
  return abrirSesion(u.nombre, u.rol);
}

// Lo que puede cambiar el rol "carga". Todo lo que no está acá es solo de admin.
const DE_CARGA = [
  ['POST', /^\/api\/articulos$/], ['PUT', /^\/api\/articulos\/\d+$/], ['PUT', /^\/api\/precios$/],
  ['POST', /^\/api\/tapas\/\d+(\/revision)?$/], ['PUT', /^\/api\/tapas\/\d+\/foto$/],
  ['POST', /^\/api\/copia$/], ['POST', /^\/api\/actualizar$/], // las copias y la actualización andan con cualquier usuario
];
const CONSULTAS_ADMIN = /^\/api\/(drive|usuarios|comisiones)/;
/** Devuelve '' si puede, o el motivo */
function motivo(rol, metodo, ruta) {
  if (rol === 'admin') return '';
  if (metodo === 'GET') return CONSULTAS_ADMIN.test(ruta) ? 'Eso es solo para el usuario admin' : '';
  if (rol === 'carga' && DE_CARGA.some(([m, r]) => m === metodo && r.test(ruta))) return '';
  return rol === 'mirar' ? 'Esta base es solo para mirar: acá no se cambia nada' : 'Eso lo puede hacer solo el usuario admin';
}

module.exports = { instalada, hay, sugerido, leer, primeraVez, guardar, borrar, ingresar, abrirSesion, cerrarSesion, sesion: (t) => sesiones.get(t), motivo };

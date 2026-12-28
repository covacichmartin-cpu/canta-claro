// Abre la base de otra computadora, solo para mirar, en un programa aparte (otro puerto y otra carpeta de datos).
// Lo lanza el servidor con "Traer base de...": la base de esta computadora no se toca.
const fs = require('fs');
const path = require('path');
const net = require('net');
const crypto = require('crypto');
const { spawn } = require('child_process');

const puertoLibre = () => new Promise((ok, no) => {
  const s = net.createServer();
  s.on('error', no);
  s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); });
});

/** Trae la última copia de "nombre" y arranca el programa aparte. Devuelve la dirección para abrir. */
async function abrirBase(nombre, dataDir) {
  const { pedir } = require('./copias_drive');
  const otras = path.join(dataDir, 'otras bases');
  // las que se trajeron antes ya no sirven (si alguna sigue abierta, Windows no deja borrarla y queda para la próxima)
  try { for (const n of fs.readdirSync(otras)) { try { fs.rmSync(path.join(otras, n), { recursive: true, force: true }); } catch {} } } catch {}
  const destino = path.join(otras, `${nombre} ${Date.now()}`);
  const r = await pedir('traer', { nombre, destino }, 5 * 60 * 1000);
  const puerto = await puertoLibre(), llave = crypto.randomBytes(24).toString('hex');
  const listados = process.env.DISQUERIA_LISTADOS || path.join(require('os').homedir(), 'Documents', 'Canta Claro - Listados');
  const p = spawn(process.execPath, ['--no-warnings', __filename], {
    cwd: path.join(__dirname, '..'), detached: true, windowsHide: true, stdio: 'ignore',
    env: { ...process.env, PORT: String(puerto), DISQUERIA_DATA: destino, CANTACLARO_SOLO_VER: nombre, CANTACLARO_SOLO_VER_FECHA: r.sello, CANTACLARO_LLAVE: llave,
      CANTACLARO_SIN_TAPAS: '1', CANTACLARO_TAPAS_COMPARTIDAS: 'no', CHALTEN_2019_DIR: path.join(destino, 'no hay'),
      DISQUERIA_LISTADOS: path.join(listados, 'Base de ' + nombre), CANTACLARO_TAPAS_DE: [r.tapas, path.join(dataDir, 'tapas')].join('|') },
  });
  p.unref();
  let murio = false;
  p.on('exit', () => { murio = true; });
  for (let i = 0; i < 120 && !murio; i++) {
    await new Promise((ok) => setTimeout(ok, 250));
    try {
      // que espere hasta 10 minutos a que se abra la ventana; después se apaga sola al cerrarla
      if ((await fetch(`http://127.0.0.1:${puerto}/api/abriendo?seg=600`, { method: 'POST' })).ok) return { url: `http://localhost:${puerto}/?llave=${llave}`, sello: r.sello, articulos: r.articulos };
    } catch {}
  }
  throw new Error('No se pudo abrir la base de ' + nombre);
}

module.exports = { abrirBase };
if (require.main === module) require('./server');

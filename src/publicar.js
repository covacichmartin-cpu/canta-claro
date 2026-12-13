// Prepara una versión nueva para publicar: numera la versión y arma version.json
// con la huella (sha256) de cada archivo del programa.
// Uso: node src/publicar.js "qué cambió (opcional)"
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const APP = path.join(__dirname, '..');
// Lo que forma parte del programa. Los datos (base, fotos, copias) NUNCA se publican: viven en otra carpeta.
const INCLUIR = ['src', 'public', 'INICIAR.vbs', 'DETENER.vbs', 'INICIAR.bat', 'package.json', 'LEEME.md'];

function archivos(rel) {
  const abs = path.join(APP, rel);
  if (!fs.existsSync(abs)) return [];
  if (fs.statSync(abs).isFile()) return [rel.split(path.sep).join('/')];
  return fs.readdirSync(abs).flatMap((n) => archivos(path.join(rel, n)));
}

const lista = INCLUIR.flatMap(archivos).filter((f) => !/(^|\/)(_|\.)/.test(f.split('/').pop()) || f.endsWith('.gitkeep'));
const anterior = (() => { try { return JSON.parse(fs.readFileSync(path.join(APP, 'version.json'), 'utf8').replace(/^\uFEFF/, '')); } catch { return {}; } })();
const pkg = JSON.parse(fs.readFileSync(path.join(APP, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));

const d = new Date(), hoy = `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
const n = anterior.version?.startsWith(hoy + '.') ? Number(anterior.version.split('.')[3]) + 1 : 1;
const version = `${hoy}.${n}`;

const manifiesto = {
  version,
  fecha: d.toISOString(),
  notas: process.argv.slice(2).join(' '),
  fuente: pkg.cantaClaro?.fuenteActualizaciones || anterior.fuente || '',
  archivos: Object.fromEntries(lista.sort().map((f) => [f, crypto.createHash('sha256').update(fs.readFileSync(path.join(APP, f))).digest('hex')])),
};
fs.writeFileSync(path.join(APP, 'version.json'), JSON.stringify(manifiesto, null, 1));
console.log(`Versión ${version} lista (${lista.length} archivos).`);
if (!manifiesto.fuente) console.log('AVISO: falta configurar "fuenteActualizaciones" en package.json; las PCs no van a saber de dónde bajarla.');

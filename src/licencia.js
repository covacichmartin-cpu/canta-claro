// Vencimiento de la versión instalada (la que tiene config.ini). La carpeta de Drive no vence.
// - El día VENCE inclusive todavía funciona todo. Después queda solo para consultar: no se borra ni se esconde ningún dato,
//   y siguen andando los listados, las copias de seguridad y la actualización.
// - Para renovar: cambiar la fecha y publicar una versión nueva. Las PCs la toman al abrir el programa o con F12.
const VENCE = '2027-03-27';
const AVISO_DIAS = 15;
const { instalada } = require('./usuarios');

/** null si no corresponde; si no, { vence, dias, vencida, avisar }. dias = cuántos faltan (0 = vence hoy) */
function licencia(hoy = new Date()) {
  if (process.env.CANTACLARO_SOLO_VER || !instalada()) return null;
  const [a, m, d] = VENCE.split('-').map(Number);
  const dias = Math.round((Date.UTC(a, m - 1, d) - Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())) / 864e5);
  return { vence: VENCE, dias, vencida: dias < 0, avisar: dias <= AVISO_DIAS };
}

// Lo que sigue andando después del vencimiento, además de consultar
const SIGUE = /^\/api\/(copia|actualizar|usuarios|drive\/.+)$/;
const fecha = VENCE.split('-').reverse().join('/');
const motivo = (metodo, ruta) => (metodo !== 'GET' && !SIGUE.test(ruta) && licencia()?.vencida
  ? `La licencia venció el ${fecha}: se puede consultar todo, pero no hacer cambios` : '');

module.exports = { licencia, motivo };

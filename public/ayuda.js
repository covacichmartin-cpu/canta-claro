// Ayuda del programa (F1 o el botón de arriba): explicaciones por tarea, para leer y seguir con el teclado.
// Se abre encima de lo que se esté haciendo y al cerrarla queda todo como estaba, aunque haya un alta a medio cargar.
// Para agregar o corregir un tema alcanza con tocar la lista TEMAS. Contar solo lo que el programa hace de verdad.
//   'texto' = párrafo · { pasos: [...] } = pasos numerados · { ojo: '...' } = recuadro de atención · { sub: '...' } = subtítulo
//   Adentro de los textos: [F2] se dibuja como tecla y **así** sale en negrita.
const TEMAS = [
  { id: 'basico', titulo: 'Para empezar', bloques: [
    'La pantalla principal es el **Catálogo**: la lista de todos los discos. Al abrir el programa ya estás ahí, con el cursor listo para buscar.',
    { pasos: [
      'Escribí lo que buscás. La lista cambia sola mientras escribís.',
      'Bajá o subí con las flechas [↓] [↑]. El disco elegido queda con un recuadro rojo.',
      'Apretá [Enter] para abrir la ficha del disco.',
      'Apretá [Esc] para volver a la lista.',
    ] },
    { sub: 'Tres cosas para no perderse' },
    '**La barra negra de abajo** muestra qué hace cada tecla en la pantalla donde estás. También se puede tocar con el mouse.',
    '**[Esc] siempre vuelve para atrás.** Si no sabés dónde estás, apretalo hasta ver el Catálogo.',
    '**[F1] abre esta ayuda** en cualquier pantalla. Al cerrarla seguís donde estabas, sin perder lo que estabas cargando.',
  ] },
  { id: 'buscar', titulo: 'Cómo busco un disco', bloques: [
    { sub: 'La forma más fácil' },
    'En el Catálogo escribí cualquier palabra: artista, título, sello o código. Podés poner varias, en cualquier orden. Por ejemplo: **GARDEL TANGO**.',
    { sub: 'Buscar por una sola cosa' },
    'Estas teclas buscan lo que **empieza** con lo que escribas:',
    { pasos: [
      '[F2] Sello y número. Ejemplo: SNY 465',
      '[F3] Artista, primero el apellido. Ejemplo: TORRES, DIEGO',
      '[F4] Título',
      '[F5] Código de barras: pasá el lector o escribí los números',
      '[F6] Código de precio. Ejemplo: CD BMG 31',
    ], sinNumeros: true },
    'Para volver a buscar en todo, apretá [Esc]. Si hay algo escrito, la primera vez borra lo escrito y la segunda vuelve a buscar en todo.',
    { sub: 'Achicar la lista con los filtros' },
    { pasos: [
      'Apretá [Tab] para ir pasando por los filtros: tipo, género, stock, el que dice «Todos» y el orden.',
      'Elegí con las flechas [↓] [↑]. La lista cambia sola.',
      'Apretá [Enter] o [Esc] para volver a la lista.',
    ] },
    'Para moverte rápido: [RePág] y [AvPág] suben y bajan una pantalla. [Ctrl]+[Inicio] va al principio y [Ctrl]+[Fin] al final.',
  ] },
  { id: 'noaparece', titulo: 'No encuentro un disco', bloques: [
    'Casi siempre es por un filtro. **Al abrir, el programa muestra solo los discos con stock y con tapa.** Si el disco está en cero o no tiene foto, no aparece hasta que cambies el filtro.',
    { pasos: [
      'Apretá [Esc] dos veces, para borrar lo escrito y buscar en todo.',
      'Apretá [Tab] cuatro veces, hasta el filtro que dice «Con stock y tapa».',
      'Subí con [↑] hasta **Cualquier stock**.',
      'Fijate que los demás filtros digan **Todos los tipos**, **Todos los géneros** y **Todos**.',
      'Apretá [Enter] para volver a la lista y buscá de nuevo.',
    ] },
    'Si sigue sin aparecer, probá con una sola palabra, o por el código de barras con [F5].',
    { ojo: 'Los filtros quedan puestos hasta que los cambies o cierres el programa.' },
  ] },
  { id: 'ficha', titulo: 'La ficha de un disco', bloques: [
    'Parate en el disco y apretá [Enter]. La ficha se abre a la derecha, con las fotos, los datos, los precios, el stock y los últimos movimientos.',
    { pasos: [
      '[Tab] pasa al casillero siguiente, y [Mayús]+[Tab] al anterior. El cursor arranca en Stock.',
      '[Enter] guarda el casillero de precio o de stock donde estás.',
      '[F2] muestra la tapa en grande y [F3] la contratapa. Se cierran con [Esc].',
      '[F7] muestra todos los movimientos de ese disco.',
      '[F9] busca las fotos de ese disco en internet.',
      '[Esc] cierra la ficha y vuelve a la lista.',
    ], sinNumeros: true },
    { ojo: 'Cada casillero se guarda por separado. Si cambiás un número y salís con [Esc] sin apretar [Enter], ese cambio no queda.' },
  ] },
  { id: 'stock', titulo: 'Cómo cambio el stock', bloques: [
    { pasos: [
      'Buscá el disco y apretá [Enter]. El cursor ya queda en **Stock actual**.',
      'Escribí la cantidad que hay ahora.',
      'Apretá [Enter]. Aparece el aviso «Stock guardado».',
      'Apretá [Esc] para volver a la lista.',
    ] },
    { sub: 'Vendí un disco en el mostrador' },
    'El programa todavía no tiene una pantalla para la venta de mostrador. Se descuenta a mano: si había 3 y vendiste 1, poné **2**.',
    { sub: 'Dejar anotado por qué' },
    'Después de la cantidad apretá [Tab], escribí una nota (por ejemplo «venta mostrador»), apretá [Tab] otra vez y [Enter] sobre el botón Guardar. El cambio queda en Movimientos con su fecha y la nota.',
    { ojo: 'Se escribe la cantidad **que queda**, no la que vendiste.' },
  ] },
  { id: 'precios', titulo: 'Cómo cambio un precio', bloques: [
    'La mayoría de los discos toma el precio de su **código de precio**. Muchos discos comparten el mismo código, así que hay dos formas de cambiarlo.',
    { sub: 'Solo a un disco' },
    { pasos: [
      'Abrí la ficha con [Enter].',
      'Andá al casillero **Precio propio**, con el mouse o con [Mayús]+[Tab].',
      'Escribí el precio y apretá [Enter].',
    ] },
    'Para que vuelva a usar el precio de la lista, borrá el Precio propio y apretá [Enter].',
    { sub: 'A todos los que tienen el mismo código' },
    { pasos: [
      'Arriba, con el mouse, entrá en **Listas de precios**.',
      'Buscá el código. Al lado dice cuántos artículos lo usan.',
      'Cambiá el precio **Público** o **Mayorista** y apretá [Enter].',
      'Volvé al Catálogo con [Esc].',
    ] },
    { ojo: 'Cambiar un código cambia el precio de **todos** los discos que lo usan. Mirá antes cuántos son.' },
    { sub: 'Los otros precios de la ficha' },
    '**Precio 2026/2027** es una sugerencia según el mercado. No cambia ningún otro precio.',
    '**Mercado Libre y web** es el precio para esos canales. Si está vacío, se usa el Público.',
  ] },
  { id: 'alta', titulo: 'Cómo cargo un disco nuevo', bloques: [
    'Primero buscalo, por si ya está cargado. Mirá el tema «No encuentro un disco».',
    { pasos: [
      'En el Catálogo apretá [Ins] (en algunos teclados dice Insert).',
      'Completá los casilleros. [Enter] pasa al siguiente y [↑] vuelve al anterior.',
      'Son obligatorios **Sello y número** y **Artista**, con el apellido primero: TORRES, DIEGO.',
      'Poné el **código de precio**. Si existe, abajo te muestra cuánto vale. Si no tiene, usá **Precio propio**.',
      'Poné el **stock inicial**.',
      'Apretá [F10] para guardar.',
    ] },
    'Después queda listo para cargar otro, con el mismo tipo, género y código de precio. Para salir, [Esc].',
    'Si avisa que ese código de barras ya lo tiene otro disco, revisalo. Si está bien, apretá [F10] de nuevo.',
    { ojo: 'Revisá bien antes de guardar: por ahora el artista, el título y el sello no se pueden corregir después desde el programa.' },
  ] },
  { id: 'revisar', titulo: 'Cómo reviso las tapas', bloques: [
    'Cuando el programa no está seguro de una tapa, la deja **para revisar**. Vos decidís si es la del disco. Abajo de la lista dice cuántas hay.',
    { sub: 'Encontrar las que hay que revisar' },
    { pasos: [
      'En el Catálogo, apretá [Tab] cinco veces, hasta el filtro que dice «Todos». Es el que está al lado del filtro de stock.',
      'Bajá con [↓] hasta **Tapa para revisar (búsqueda floja)**.',
      'Apretá [Enter] para volver a la lista.',
    ] },
    { sub: 'Revisar una por una' },
    { pasos: [
      'Apretá [Enter] para abrir el primer disco.',
      'Compará la foto con el artista y el título. [F2] la muestra en grande, y [Esc] la cierra.',
      'Si es la tapa, apretá [F4]. Queda aprobada.',
      'Si no es, apretá [F8]. La foto se saca y esa no vuelve a aparecer.',
      'Con cualquiera de las dos pasa solo al disco siguiente.',
    ] },
    'Podés parar cuando quieras con [Esc] y seguir otro día: lo que ya revisaste queda guardado.',
    { sub: 'Al terminar' },
    'Cuando no quedan más, la lista dice «No hay resultados». Volvé a poner ese filtro en **Todos**: si no, no vas a ver los demás discos.',
    { ojo: 'Si tenés la tapa abierta en grande, cerrala con [Esc] antes de apretar [F4] o [F8].' },
  ] },
  { id: 'tapas', titulo: 'Cómo se buscan las tapas', bloques: [
    'Las tapas se buscan **solas** en internet mientras el programa está abierto. No hay que hacer nada, y podés seguir trabajando.',
    'Se buscan solo los discos **con stock**. Los casetes no se buscan. Si un disco pasa a tener stock, entra solo.',
    'Abajo de la lista dice cuántos discos tienen tapa y cuántos quedan. Si cerrás el programa, sigue la próxima vez desde donde quedó.',
    { sub: 'Buscar la de un disco ahora' },
    { pasos: ['Abrí la ficha con [Enter].', 'Apretá [F9] y esperá unos segundos.'] },
    { sub: 'Los que quedaron sin foto' },
    'En el filtro de stock elegí **Con stock, sin tapa**. Los packs y ofertas tienen su propio filtro: **Packs y ofertas sin foto**.',
    { sub: 'Cargar una foto sacada por vos' },
    { pasos: ['Sacale la foto a la tapa y pasala a esta computadora.', 'Abrí la ficha del disco con [Enter] y apretá [F6].', 'Elegí la foto y apretá Abrir. Aparece el aviso «Foto guardada».'] },
    'Si el disco ya tenía tapa, la tuya la reemplaza.',
    { sub: 'Si abajo dice que falta la clave de Discogs, o que no anda' },
    'Sin esa clave se encuentran menos fotos. Se carga con [F8], en el último casillero, y se guarda con [F10]. Ahí mismo explica cómo conseguirla: es gratis.',
  ] },
  { id: 'listado', titulo: 'Cómo imprimo un listado', bloques: [
    { pasos: [
      'En el Catálogo apretá [F7].',
      'Tildá los tipos y géneros que quieras con la barra espaciadora. Las flechas se mueven entre ellos. Si no tildás nada, salen todos.',
      '[Enter] pasa al casillero siguiente: artista desde y hasta, stock, orden y precios.',
      'Abajo dice cuántos artículos y cuántas páginas son. Miralo antes de seguir.',
      'Apretá [F10]. El listado se abre en otra ventana.',
      'Para imprimir, en esa ventana apretá [Ctrl]+[P].',
    ] },
    'Para que salga solo lo que tenés, en **Stock** elegí «Solo con stock».',
    'En **Orden** hay listados especiales: con totales por compañía, stock por género sin precios, y valorizado (cuánto vale el stock).',
    'Cada listado queda guardado también en Documentos, en la carpeta de Listados de Canta Claro.',
  ] },
  { id: 'movimientos', titulo: 'Cómo veo los movimientos', bloques: [
    'Acá está todo lo que entró y salió, desde 2004: lo del sistema viejo y lo nuevo.',
    { sub: 'De todos los discos' },
    { pasos: [
      'En el Catálogo apretá [F11].',
      'Escribí un artista, un título o un número de comprobante para buscar.',
      'Con [Tab] pasás a los demás filtros: fechas, tipo de movimiento, sistema viejo o nuevo, y orden.',
      '[↑] [↓] [RePág] [AvPág] mueven la lista.',
      '[F7] arma un PDF con lo que estás viendo.',
      '[Esc] vuelve al Catálogo.',
    ] },
    { sub: 'De un solo disco' },
    'Abrí la ficha con [Enter] y apretá [F7]. El primer [Esc] muestra los de todos los discos y el segundo vuelve al Catálogo.',
  ] },
  { id: 'discogs', titulo: 'Cuánto pedir en Discogs', bloques: [
    'La calculadora dice a qué precio publicar un disco en Discogs para que te quede limpia la plata que querés.',
    { pasos: [
      'En el Catálogo apretá [F8].',
      'Escribí cuántos dólares querés recibir limpios.',
      'Elegí el paquete y a dónde va.',
      'Mirá el resultado: el precio a publicar y el envío a cobrar.',
      'Salí con [Esc].',
    ] },
    'Más abajo están los costos: el dólar, el correo y los porcentajes. Mantenelos al día y guardalos con [F10], porque se usan en todo el programa.',
    { sub: 'Dejarlo anotado en un disco' },
    'En la ficha, en **Precios de venta por canal**, está el casillero «Discogs: quiero recibir limpio». Escribí el monto y apretá [Enter].',
    { sub: 'Cuando vendiste uno' },
    'En la ficha, el botón **Registrar venta por Discogs** descuenta 1 del stock y la anota en la pantalla Ventas.',
    { ojo: 'El programa no publica en Discogs: hace la cuenta y lleva el registro. Publicar se hace en la página de Discogs.' },
  ] },
  { id: 'ingreso', titulo: 'Usuario y contraseña', bloques: [
    'Si el programa pide usuario y contraseña al abrir:',
    { pasos: ['Fijate que arriba esté tu usuario. Si no es, elegilo con [↑] [↓] y apretá [Enter].', 'Escribí la contraseña y apretá [Enter].'] },
    { sub: 'Qué puede hacer cada uno' },
    '**admin** puede hacer todo.',
    '**Los demás usuarios** pueden consultar todo, y crear y modificar artículos, stock, precios y tapas. También pueden hacer copias de seguridad y actualizar el programa.',
    'Registrar ventas, publicar en la web o en Mercado Libre, y cambiar los costos de Discogs es solo de admin. Esos botones no les aparecen.',
    { sub: 'Cambiar de usuario o de contraseña' },
    'Tocá el botón con tu nombre, arriba a la derecha. Ahí se sale para entrar con otro usuario. Las contraseñas las cambia admin, en ese mismo lugar.',
    { ojo: 'La contraseña se pide cada vez que se abre el programa. Si te la olvidaste, pedísela a quien usa admin.' },
  ] },
  { id: 'licencia', titulo: 'Vencimiento de la licencia', bloques: [
    'El programa instalado tiene fecha de vencimiento. Quince días antes aparece un aviso arriba, con la fecha.',
    'Si vence, **no se pierde nada**: se puede buscar, ver las fichas, imprimir listados y hacer copias de seguridad. Lo que no se puede es cargar ni modificar.',
    { pasos: ['Para renovarla, avisale a quien te instaló el programa.', 'Cuando te diga que ya está, cerrá el programa y volvé a abrirlo con internet.'] },
  ] },
  { id: 'copia', titulo: 'Cómo hago una copia de seguridad', bloques: [
    { pasos: [
      'En el Catálogo apretá [F9], o tocá el botón azul de arriba.',
      'Esperá a que diga «Copia de seguridad hecha». Ahí mismo te muestra en qué carpeta quedó.',
      'Apretá [Enter].',
    ] },
    { sub: 'También se hacen solas' },
    'El programa hace una copia cada vez que lo cerrás, una por día y antes de cada actualización. No se borra ninguna: cada una tiene su fecha y hora.',
    { ojo: 'Las copias quedan en esta misma computadora. De vez en cuando conviene pasar la carpeta a un pendrive, por si la computadora se rompe.' },
    { sub: 'Copias en el Drive de Canta Claro' },
    'Se puede hacer que cada copia se mande también al Drive de Canta Claro. Lo activa admin una sola vez, en la computadora del negocio: apretá [F9] y tocá «Esta es la computadora de…».',
    'Si en ese momento no hay internet, la copia queda en la computadora y sale sola más tarde. En el Drive queda la última copia de cada día.',
    'Para **recuperar** una copia pedí ayuda. Adentro de cada una hay un archivo LEEME con los pasos.',
  ] },
  { id: 'traer', titulo: 'Cómo veo la base de otra computadora', bloques: [
    'Sirve para mirar desde otra computadora lo que se cargó en la del negocio. Solo lo ve admin, y hace falta tener el Drive de Canta Claro.',
    { pasos: [
      'Tocá el botón verde **Traer base de…**, arriba. Puede tardar un minuto.',
      'Te dice de qué día y hora es la copia. Apretá [Enter] para abrirla.',
      'Se abre otra ventana, con una franja verde arriba. Buscá y mirá como siempre.',
      'Para terminar, cerrá esa ventana.',
    ] },
    { ojo: 'Es solo para mirar: ahí no se cambia nada, y los datos de tu computadora no se tocan. Muestra cómo estaba todo en la última copia que llegó al Drive, no lo de este momento.' },
  ] },
  { id: 'actualizar', titulo: 'Cómo actualizo el programa', bloques: [
    'Normalmente no hay que hacer nada: cada vez que lo abrís, el programa se fija si hay una versión nueva y la instala.',
    { sub: 'Hacerlo a mano' },
    { pasos: [
      'En el Catálogo apretá [F12] y esperá unos segundos.',
      'Si dice «Ya está al día», no hay nada más que hacer.',
      'Si dice «Programa actualizado», cerrá el programa y volvé a abrirlo.',
    ] },
    'Actualizar no toca los discos, los precios ni el stock, y antes se guarda una copia de seguridad. Si no hay internet, el programa funciona igual con la versión que tiene.',
    'Arriba a la derecha dice qué versión tenés.',
  ] },
  { id: 'cerrar', titulo: 'Cómo abro y cierro', bloques: [
    { sub: 'Abrir' },
    'Doble clic en el ícono de **Canta Claro** del escritorio, una sola vez. Puede tardar un poco, porque primero busca si hay una versión nueva.',
    { sub: 'Cerrar' },
    'Cerrá la ventana con la X de arriba a la derecha, o con [Alt]+[F4]. El programa guarda solo una copia de seguridad y se apaga.',
    { ojo: 'Antes de apagar la computadora, cerrá el programa y esperá unos segundos, para que termine de guardar la copia.' },
    'Si estaba buscando tapas, no se pierde nada: sigue la próxima vez que lo abras.',
  ] },
  { id: 'todaviano', titulo: 'Lo que todavía no hace', bloques: [
    'Para que no te confundas con cosas que se ven en la pantalla:',
    { pasos: [
      '**Mercado Libre no está conectado.** Los botones que dicen «simulado» son una prueba: no publican nada ni traen ventas. Ojo: «Simular venta en ML» sí descuenta 1 del stock.',
      '**La tienda web no está en internet.** «Ver tienda» muestra una prueba que solo se ve en esta computadora. Si hacés una compra ahí, también descuenta stock.',
      '**No hay pantalla de venta de mostrador.** Se descuenta el stock a mano, en la ficha.',
      '**No se corrigen el artista, el título ni el sello** de un disco ya cargado.',
      '**No se pueden cargar fotos propias**, sacadas con una cámara o un celular.',
    ], sinNumeros: true },
  ] },
  { id: 'teclas', titulo: 'Todas las teclas', bloques: [{ teclas: true }] },
];

const conFormato = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]/g, '<kbd>$1</kbd>');
function bloqueAyuda(b) {
  if (typeof b === 'string') return `<p>${conFormato(b)}</p>`;
  if (b.sub) return `<h3>${conFormato(b.sub)}</h3>`;
  if (b.ojo) return `<p class="ojo"><b>Ojo:</b> ${conFormato(b.ojo)}</p>`;
  if (b.teclas) return tablaTeclas();
  const lista = b.sinNumeros ? 'ul' : 'ol';
  return `<${lista}>${b.pasos.map((x) => `<li>${conFormato(x)}</li>`).join('')}</${lista}>`;
}

// La parte de la lista sale de la tabla TECLAS (teclado.js), así nunca queda distinta de lo que hace el programa
function tablaTeclas() {
  const fila = (k, t) => `<tr><td>${conFormato(k)}</td><td>${conFormato(t)}</td></tr>`;
  const grupo = (t, filas) => `<tr><th colspan="2">${esc(t)}</th></tr>${filas.map(([k, x]) => fila(k, x)).join('')}`;
  return `<table class="ayuda">
    ${grupo('En el Catálogo', [
      ...TECLAS.map((t) => [`[${t.etiqueta || t.tecla}]`, t.texto + (/^F[2-6]$/.test(t.tecla) ? ' (busca lo que empieza con lo que escribas)' : '')]),
      ['[↑] [↓]', 'Moverse por la lista'],
      ['[RePág] [AvPág]', 'Subir o bajar una pantalla'],
      ['[Ctrl]+[Inicio] / [Fin]', 'Principio o final de la lista'],
      ['[Tab]', 'Pasar por los filtros ([Enter] o [Esc] vuelven a la lista)'],
    ])}
    ${grupo('En la ficha de un disco', [
      ['[Tab]', 'Pasar al casillero siguiente (el cursor arranca en Stock)'],
      ['[Enter]', 'Guardar el casillero donde estás'],
      ['[F2] / [F3]', 'Ver grande la tapa o la contratapa'],
      ['[F4] / [F8]', 'Tapa para revisar: es esta / no es'],
      ['[F7]', 'Todos los movimientos del disco'],
      ['[F9]', 'Buscar tapa y contratapa'],
      ['[F6]', 'Cargar una foto tuya como tapa'],
      ['[Esc]', 'Volver a la lista'],
    ])}
    ${grupo('En Movimientos', [
      ['[Tab] / [Enter]', 'Pasar de un filtro a otro'],
      ['[↑] [↓] [RePág] [AvPág]', 'Mover la lista'],
      ['[Ctrl]+[Inicio] / [Fin]', 'Principio o final'],
      ['[F7]', 'PDF con los filtros elegidos'],
      ['[F9]', 'Copia de seguridad'],
      ['[Esc]', 'Quitar el filtro de un disco / volver al Catálogo'],
    ])}
    ${grupo('Al cargar un disco o armar un listado', [
      ['[Enter]', 'Casillero siguiente'],
      ['[↑]', 'Casillero anterior'],
      ['[F10] o [Ctrl]+[W]', 'Guardar o generar'],
      ['[Esc]', 'Cancelar'],
    ])}
  </table>`;
}

const cajaAyuda = document.createElement('div');
cajaAyuda.className = 'ayuda-fondo';
cajaAyuda.hidden = true;
cajaAyuda.innerHTML = `<div class="ayuda-caja" role="dialog" aria-label="Ayuda" tabindex="-1">
  <div class="ayuda-cab"><h2>Ayuda</h2>
    <span><kbd>↑</kbd> <kbd>↓</kbd> elegir el tema &nbsp; <kbd>RePág</kbd> <kbd>AvPág</kbd> leer más &nbsp; <kbd>Esc</kbd> cerrar</span>
    <button type="button" class="btn" id="ayuda-cerrar" tabindex="-1">Cerrar ✕</button></div>
  <nav id="ayuda-temas"></nav>
  <article id="ayuda-texto"></article></div>`;
document.body.append(cajaAyuda);

let temaAyuda = 0, volverA = null;
const ayudaAbierta = () => !cajaAyuda.hidden;
function verTema(i) {
  temaAyuda = Math.max(0, Math.min(TEMAS.length - 1, i));
  const t = TEMAS[temaAyuda];
  $('#ayuda-temas').innerHTML = TEMAS.map((x, j) => `<button type="button" tabindex="-1" data-i="${j}" class="${j === temaAyuda ? 'on' : ''}">${esc(x.titulo)}</button>`).join('');
  $('#ayuda-temas .on').scrollIntoView({ block: 'nearest' });
  $('#ayuda-texto').innerHTML = `<h2>${esc(t.titulo)}</h2>${t.bloques.map(bloqueAyuda).join('')}`;
  $('#ayuda-texto').scrollTop = 0;
}
/** Tema que corresponde a lo que hay en pantalla, para abrir la ayuda directamente ahí */
function temaSegunPantalla() {
  if (!$('#modal').hidden) {
    const t = $('#modal-caja h2')?.textContent || '';
    if (/^Alta/.test(t)) return 'alta';
    if (/^Listado/.test(t)) return 'listado';
    if (/Discogs/.test(t)) return 'discogs';
    if (/copia/i.test(t)) return 'copia';
    if (/actualiz/i.test(t)) return 'actualizar';
  }
  if (fichaAbierta()) return $('#bt-ok') ? 'revisar' : 'ficha';
  if (!$('#v-movimientos').hidden) return 'movimientos';
  if (!$('#v-precios').hidden) return 'precios';
  if ($('#extra').value === 'revisar') return 'revisar';
  return null;
}
function ayuda(id) {
  if (!ayudaAbierta()) volverA = document.activeElement;
  cajaAyuda.hidden = false;
  const i = TEMAS.findIndex((t) => t.id === (id || temaSegunPantalla()));
  verTema(i >= 0 ? i : temaAyuda); // en el Catálogo abre en el último tema que se leyó
  $('.ayuda-caja').focus();
}
function cerrarAyuda() {
  cajaAyuda.hidden = true;
  (volverA && volverA !== document.body && volverA.isConnected ? volverA : fichaAbierta() ? $('#st') : $('#q')).focus();
}

// Va antes que el teclado del resto del programa: con la ayuda abierta, ninguna tecla llega a lo que hay atrás
window.addEventListener('keydown', (e) => {
  const k = e.key;
  if (!ayudaAbierta()) {
    if (k === 'F1') { e.preventDefault(); e.stopImmediatePropagation(); ayuda(); }
    return;
  }
  e.stopImmediatePropagation();
  const texto = $('#ayuda-texto'), pantalla = texto.clientHeight * 0.85;
  const hacer = {
    Escape: cerrarAyuda, F1: cerrarAyuda,
    ArrowDown: () => verTema(temaAyuda + 1), ArrowUp: () => verTema(temaAyuda - 1),
    PageDown: () => texto.scrollBy(0, pantalla), PageUp: () => texto.scrollBy(0, -pantalla),
    Home: () => verTema(0), End: () => verTema(TEMAS.length - 1),
  }[k];
  if (hacer) { e.preventDefault(); hacer(); }
  else if (/^F\d+$/.test(k) && !e.altKey || ['Tab', 'Enter', ' '].includes(k)) e.preventDefault(); // Alt+F4 sigue cerrando el programa
}, true);
// Al tocar con el mouse, el teclado sigue en la ayuda
cajaAyuda.addEventListener('mousedown', (e) => { if (e.target === cajaAyuda) { e.preventDefault(); cerrarAyuda(); } });
$('#ayuda-temas').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { verTema(Number(b.dataset.i)); $('.ayuda-caja').focus(); } });
$('#ayuda-cerrar').onclick = cerrarAyuda;
$('#btn-ayuda').onclick = () => ayuda();

// Manejo con teclado "estilo DOS" + alta de artículos + listados.
// Para cambiar qué hace cada tecla, alcanza con tocar la tabla TECLAS.

const MODOS = {
  '':        { nombre: 'Buscar en todo',          ayuda: 'cualquier palabra de artista, título, sello o código', orden: null },
  sello:     { nombre: 'Buscar por SELLO / Nº',   ayuda: 'empezá por el sello, ej. SNY 465',  orden: 'sello' },
  artista:   { nombre: 'Buscar por ARTISTA',      ayuda: 'apellido primero, ej. TORRES, DIEGO', orden: 'artista' },
  titulo:    { nombre: 'Buscar por TÍTULO',       ayuda: 'empezá por el título, ej. TODOS EXITOS', orden: 'titulo' },
  upc:       { nombre: 'Buscar por CÓD. BARRAS',  ayuda: 'pasá el lector o tecleá los números', orden: 'upc' },
  codprecio: { nombre: 'Buscar por CÓD. PRECIO',  ayuda: 'ej. CD BMG 31', orden: 'codprecio' },
};

// Teclas de la lista (orden de búsquedas igual al de CHALTEN: sello, artista, título, barras, precio)
const TECLAS = [
  { tecla: 'F1', texto: 'Ayuda', hacer: () => ayuda() },
  { tecla: 'F2', texto: 'Sello/Nº', hacer: () => modo('sello') },
  { tecla: 'F3', texto: 'Artista', hacer: () => modo('artista') },
  { tecla: 'F4', texto: 'Título', hacer: () => modo('titulo') },
  { tecla: 'F5', texto: 'Cód.barras', hacer: () => modo('upc') },
  { tecla: 'F6', texto: 'Cód.precio', hacer: () => modo('codprecio') },
  { tecla: 'F7', texto: 'Listado/PDF', hacer: () => listado() },
  { tecla: 'F8', texto: 'Calc. Discogs', hacer: () => calculadora() },
  { tecla: 'F9', texto: 'Copia seg.', hacer: () => copiaSeguridad() },
  { tecla: 'F11', texto: 'Movimientos', hacer: () => irA('movimientos') },
  { tecla: 'F12', texto: 'Actualizar', hacer: () => actualizarPrograma() },
  { tecla: 'Insert', etiqueta: 'Ins', texto: 'Alta', hacer: () => alta() },
  { tecla: 'Enter', etiqueta: 'Enter', texto: 'Ver/modif.', hacer: () => abrirCursor() },
  { tecla: 'Escape', etiqueta: 'Esc', texto: 'Volver / buscar en todo', hacer: () => escape() },
];

// ---------- modo de búsqueda ----------
function modo(campo) {
  estado.campo = campo;
  const m = MODOS[campo];
  $('#modo').textContent = m.nombre;
  $('#modo').classList.toggle('activo', !!campo);
  $('#q').placeholder = m.ayuda;
  $('#q').value = '';
  if (m.orden) $('#orden').value = m.orden;
  $('#q').focus();
  buscar();
}
$('#modo').onclick = () => ayuda();

// ---------- barra de teclas ----------
function pintarTeclas(lista) {
  $('#teclas').innerHTML = lista.map((t, i) =>
    `<button type="button" data-i="${i}"><kbd>${esc(t.etiqueta || t.tecla)}</kbd>${esc(t.texto)}</button>`).join('');
  $('#teclas').onclick = (e) => { const b = e.target.closest('button'); if (b) lista[b.dataset.i].hacer(); };
}
const TECLAS_FICHA = [
  { tecla: 'Esc', texto: 'Volver a la lista', hacer: () => cerrarFicha() },
  { tecla: 'Tab', texto: 'Pasar de casillero', hacer: () => {} },
  { tecla: 'Enter', texto: 'Guardar el casillero', hacer: () => {} },
  { tecla: 'F7', texto: 'Movimientos del artículo', hacer: () => $('#vermovs') && $('#vermovs').click() },
  { tecla: 'F2', texto: 'Ver tapa', hacer: () => verFoto('Tapa') },
  { tecla: 'F3', texto: 'Ver contratapa', hacer: () => verFoto('Contratapa') },
  { tecla: 'F9', texto: 'Buscar fotos', hacer: () => $('#btapas') && $('#btapas').click() },
  { tecla: 'F4', texto: 'Tapa bien', hacer: () => $('#bt-ok') && $('#bt-ok').click() },
  { tecla: 'F8', texto: 'Tapa no es', hacer: () => $('#bt-no') && $('#bt-no').click() },
];
const TECLAS_MOV = [
  { tecla: 'Esc', texto: 'Volver al catálogo', hacer: () => escapeMov() },
  { tecla: 'Tab', texto: 'Pasar de filtro', hacer: () => {} },
  { tecla: 'RePág', texto: 'Subir una pantalla', hacer: () => moverMovs('-pantalla') },
  { tecla: 'AvPág', texto: 'Bajar una pantalla', hacer: () => moverMovs('pantalla') },
  { tecla: 'Ctrl+Inicio', texto: 'Principio', hacer: () => moverMovs('inicio') },
  { tecla: 'Ctrl+Fin', texto: 'Final', hacer: () => moverMovs('fin') },
  { tecla: 'F7', texto: 'PDF', hacer: () => movPdf() },
  { tecla: 'F9', texto: 'Copia seg.', hacer: () => copiaSeguridad() },
];
function escapeMov() {
  if (mov.articulo) { movFiltroArticulo(null); buscarMovs(); }
  else irA('catalogo');
}
const TECLAS_FORM = [
  { tecla: 'Enter', texto: 'Siguiente casillero', hacer: () => {} },
  { tecla: '↑', texto: 'Casillero anterior', hacer: () => {} },
  { tecla: 'F10', texto: 'Guardar', hacer: () => formGuardar && formGuardar() },
  { tecla: 'Esc', texto: 'Cancelar', hacer: () => cerrarModal() },
];
function teclasSegunPantalla() {
  if (!$('#modal').hidden) pintarTeclas(TECLAS_FORM);
  else if (fichaAbierta()) pintarTeclas(TECLAS_FICHA);
  else if (!$('#v-movimientos').hidden) pintarTeclas(TECLAS_MOV);
  else pintarTeclas(TECLAS);
}
new MutationObserver(teclasSegunPantalla).observe($('#drawer'), { attributes: true, attributeFilter: ['class'] });
new MutationObserver(teclasSegunPantalla).observe($('#modal'), { attributes: true, attributeFilter: ['hidden'] });

// ---------- acciones de la lista ----------
function abrirCursor() {
  const tr = filasLista()[estado.cursor];
  if (tr) abrirFicha(Number(tr.dataset.id), true);
}
function escape() {
  if ($('#q').value) { $('#q').value = ''; buscar(); }
  else if (estado.campo) modo('');
  $('#q').focus();
}
function moverCursor(delta) {
  const n = filasLista().length;
  const nuevo = estado.cursor + delta;
  // al pasar el borde de lo cargado, se trae la tanda siguiente (o la anterior) y se sigue
  if ((nuevo >= n && hayMas()) || (nuevo < 0 && hayAntes())) {
    const abs = estado.ini + nuevo;
    (nuevo < 0 ? cargarAntes() : cargarMas()).then(() => { estado.cursor = abs - estado.ini; marcarCursor(); });
    return;
  }
  estado.cursor = Math.max(0, Math.min(n - 1, nuevo));
  marcarCursor();
}
// cuántas filas entran en la pantalla (para Re Pág / Av Pág)
function filasPorPantalla() {
  const tw = $('#v-catalogo .tablewrap'), tr = filasLista()[0];
  return tr ? Math.max(1, Math.floor(tw.clientHeight / tr.offsetHeight) - 2) : 10;
}
function enCatalogo() { return !$('#v-catalogo').hidden; }

// ---------- teclado global ----------
document.addEventListener('keydown', (e) => {
  const k = e.key;
  const enCampo = ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName) && document.activeElement.id !== 'q';

  // Formularios (alta / listado)
  if (!$('#modal').hidden) {
    if (k === 'Escape') { e.preventDefault(); cerrarModal(); }
    else if (k === 'F10' || (e.ctrlKey && k.toLowerCase() === 'w')) { e.preventDefault(); formGuardar && formGuardar(); }
    else if (/^F\d+$/.test(k)) e.preventDefault();
    return;
  }

  // Ficha de artículo abierta
  if (fichaAbierta()) {
    if (k === 'Escape') { e.preventDefault(); cerrarFicha(); }
    else if (k === 'F2') { e.preventDefault(); verFoto('Tapa'); }
    else if (k === 'F3') { e.preventDefault(); verFoto('Contratapa'); }
    else if (k === 'F9') { e.preventDefault(); $('#btapas') && $('#btapas').click(); }
    else if (k === 'F4') { e.preventDefault(); $('#bt-ok') && $('#bt-ok').click(); }
    else if (k === 'F8') { e.preventDefault(); $('#bt-no') && $('#bt-no').click(); }
    else if (k === 'F7') { e.preventDefault(); $('#vermovs') && $('#vermovs').click(); }
    else if (/^F\d+$/.test(k)) e.preventDefault();
    return;
  }

  // Pantalla de movimientos
  if (!$('#v-movimientos').hidden) {
    if (k === 'Escape') { e.preventDefault(); escapeMov(); }
    else if (k === 'F7') { e.preventDefault(); movPdf(); }
    else if (k === 'F9') { e.preventDefault(); copiaSeguridad(); }
    else if (/^F\d+$/.test(k)) e.preventDefault();
    else if (k === 'PageDown') { e.preventDefault(); moverMovs('pantalla'); }
    else if (k === 'PageUp') { e.preventDefault(); moverMovs('-pantalla'); }
    else if (e.ctrlKey && k === 'Home') { e.preventDefault(); moverMovs('inicio'); }
    else if (e.ctrlKey && k === 'End') { e.preventDefault(); moverMovs('fin'); }
    else if ((k === 'ArrowDown' || k === 'ArrowUp') && document.activeElement?.tagName !== 'SELECT') { e.preventDefault(); moverMovs(k === 'ArrowDown' ? 1 : -1); }
    else if (k === 'Enter' && ['INPUT', 'SELECT'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      const cs = [...document.querySelectorAll('#v-movimientos .filters input, #v-movimientos .filters select')];
      cs[(cs.indexOf(document.activeElement) + 1) % cs.length].focus();
    }
    return;
  }

  if (e.ctrlKey && k.toLowerCase() === 'm' && enCatalogo()) { e.preventDefault(); irA('movimientos'); return; }
  if (!enCatalogo()) { if (k === 'Escape') irA('catalogo'); return; }

  // Teclas de función (bloqueamos las del navegador: F5 recargar, F3 buscar, F7, etc.)
  const t = TECLAS.find((x) => x.tecla === k && /^F\d+$|^Insert$/.test(k));
  if (t) { e.preventDefault(); t.hacer(); return; }
  if (/^F\d+$/.test(k)) { e.preventDefault(); return; }
  if (enCampo) return; // en un filtro (select) dejamos que las flechas funcionen normal

  switch (k) {
    case 'ArrowDown': e.preventDefault(); moverCursor(1); break;
    case 'ArrowUp': e.preventDefault(); moverCursor(-1); break;
    case 'PageDown': e.preventDefault(); moverCursor(filasPorPantalla()); break;
    case 'PageUp': e.preventDefault(); moverCursor(-filasPorPantalla()); break;
    case 'Enter': e.preventDefault(); abrirCursor(); break;
    case 'Escape': e.preventDefault(); escape(); break;
    default:
      // cualquier letra o número va derecho al buscador, esté donde esté el foco
      if (k.length === 1 && !e.ctrlKey && !e.altKey && document.activeElement.id !== 'q') $('#q').focus();
  }
});
// Inicio / Fin dentro del buscador sirven para el texto; con Ctrl van al principio/fin de la lista
document.addEventListener('keydown', (e) => {
  if (!e.ctrlKey || !enCatalogo() || fichaAbierta() || !$('#modal').hidden) return;
  if (e.key === 'Home') { e.preventDefault(); irAlPrincipio(); }
  if (e.key === 'End') { e.preventDefault(); irAlFinal(); }
});

// ---------- ventana (modal) ----------
let formGuardar = null;
function abrirModal(html, alGuardar) {
  $('#modal-caja').innerHTML = html;
  $('#modal').hidden = false;
  formGuardar = alGuardar;
  $('#modal-caja').querySelectorAll('[data-cerrar]').forEach((b) => b.onclick = cerrarModal);
  $('#modal-caja').querySelectorAll('[data-guardar]').forEach((b) => b.onclick = () => formGuardar && formGuardar());
  setTimeout(() => camposModal()[0]?.focus(), 30);
}
// Enter = siguiente casillero (como en DOS); flecha arriba = anterior
const camposModal = () => [...$('#modal-caja').querySelectorAll('input:not([type=hidden]):not([disabled]), select')];
$('#modal-caja').addEventListener('keydown', (e) => {
  const cs = camposModal(), i = cs.indexOf(e.target);
  if (i < 0) return;
  // Grupos de casillas: flechas se mueven dentro del grupo, Enter salta al casillero que sigue al grupo
  const grupo = e.target.closest('[data-grupo]');
  if (grupo && /^Arrow/.test(e.key)) {
    e.preventDefault();
    const cajas = [...grupo.querySelectorAll('input')], j = cajas.indexOf(e.target);
    const d = (e.key === 'ArrowDown' || e.key === 'ArrowRight') ? 1 : -1;
    cajas[Math.max(0, Math.min(cajas.length - 1, j + d))].focus();
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    let k = i + 1;
    if (grupo) while (k < cs.length && grupo.contains(cs[k])) k++;
    if (k >= cs.length) formGuardar && formGuardar(); else { cs[k].focus(); cs[k].select?.(); }
  } else if (e.key === 'ArrowUp' && e.target.tagName === 'INPUT' && !e.target.list) {
    e.preventDefault(); if (i > 0) { cs[i - 1].focus(); cs[i - 1].select?.(); }
  }
});
function cerrarModal() { $('#modal').hidden = true; formGuardar = null; (fichaAbierta() ? $('#st') : $('#q')).focus(); }
$('#modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') cerrarModal(); });

// ---------- F2 / F3 en la ficha: foto en grande ----------
function verFoto(cual) {
  const img = $(`#drawer .fotos img[alt="${cual}"]`);
  if (!img) return toast(`Este artículo no tiene ${cual.toLowerCase()}`, true);
  abrirModal(`<h2>${cual}</h2><img class="foto-grande" src="${esc(img.getAttribute('src'))}" alt="${cual}">
    <div class="acciones"><button class="btn primary" data-cerrar>Cerrar (Esc)</button></div>`, cerrarModal);
  setTimeout(() => $('#modal-caja [data-cerrar]')?.focus(), 40);
}

// ---------- F1: ayuda ----------
function ayuda() {
  abrirModal(`
    <h2>Teclas del sistema</h2>
    <table class="ayuda">
      <tr><th colspan="2">En la lista</th></tr>
      ${TECLAS.map((t) => `<tr><td><kbd>${esc(t.etiqueta || t.tecla)}</kbd></td><td>${esc(t.texto)}${MODOS[{ F2: 'sello', F3: 'artista', F4: 'titulo', F5: 'upc', F6: 'codprecio' }[t.tecla]] ? ' (busca lo que empieza con lo que escribas)' : ''}</td></tr>`).join('')}
      <tr><td><kbd>↑</kbd> <kbd>↓</kbd></td><td>Moverse por la lista</td></tr>
      <tr><td><kbd>RePág</kbd> <kbd>AvPág</kbd></td><td>Subir / bajar una pantalla (la lista es una sola, sin páginas)</td></tr>
      <tr><td><kbd>Ctrl</kbd>+<kbd>Inicio</kbd> / <kbd>Fin</kbd></td><td>Principio / final de la lista</td></tr>
      <tr><th colspan="2">En la ficha de un artículo</th></tr>
      <tr><td><kbd>Tab</kbd></td><td>Pasar al casillero siguiente (el cursor arranca en Stock)</td></tr>
      <tr><td><kbd>Enter</kbd></td><td>Guardar el casillero donde estás</td></tr>
      <tr><td><kbd>F7</kbd></td><td>Ver todos los movimientos del artículo</td></tr>
      <tr><td><kbd>F9</kbd></td><td>Buscar tapa y contratapa</td></tr>
      <tr><td><kbd>F2</kbd> / <kbd>F3</kbd></td><td>Ver grande la tapa / la contratapa</td></tr>
      <tr><td><kbd>F4</kbd> / <kbd>F8</kbd></td><td>Tapa para revisar: es esta / no es (la saca y pasa al disco siguiente)</td></tr>
      <tr><th colspan="2">En Movimientos (F11)</th></tr>
      <tr><td><kbd>Tab</kbd> / <kbd>Enter</kbd></td><td>Pasar de un filtro a otro (fechas, tipo, origen, orden, buscar)</td></tr>
      <tr><td><kbd>RePág</kbd> <kbd>AvPág</kbd></td><td>Subir / bajar una pantalla (la lista es una sola, sin páginas) · <kbd>↑</kbd> <kbd>↓</kbd> de a una fila</td></tr>
      <tr><td><kbd>Ctrl</kbd>+<kbd>Inicio</kbd> / <kbd>Fin</kbd></td><td>Principio / final de todos los movimientos</td></tr>
      <tr><td><kbd>F7</kbd></td><td>PDF con los filtros elegidos</td></tr>
      <tr><td><kbd>Esc</kbd></td><td>Quitar el filtro de artículo / volver al catálogo</td></tr>
      <tr><td><kbd>Esc</kbd></td><td>Volver a la lista</td></tr>
      <tr><th colspan="2">En el alta y en los listados</th></tr>
      <tr><td><kbd>Enter</kbd></td><td>Siguiente casillero</td></tr>
      <tr><td><kbd>↑</kbd></td><td>Casillero anterior</td></tr>
      <tr><td><kbd>F10</kbd> o <kbd>Ctrl</kbd>+<kbd>W</kbd></td><td>Guardar / generar</td></tr>
      <tr><td><kbd>Esc</kbd></td><td>Cancelar</td></tr>
    </table>
    <p class="note">Con el mouse también se puede hacer todo: la barra de abajo tiene un botón por cada tecla.</p>
    <div class="acciones"><button class="btn primary" data-cerrar>Cerrar (Esc)</button></div>`, cerrarModal);
}

// ---------- Ins: alta de artículo ----------
let ultimaAlta = { tipo: 'CD', genero: '', cod_precio: '' };
function alta(msg) {
  const m = estado.meta;
  const tipos = (m?.tipos_todos || [{ tipo: 'CD', nombre: 'CD' }]).map((t) => `<option value="${t.tipo}" ${t.tipo === ultimaAlta.tipo ? 'selected' : ''}>${t.tipo} - ${esc(t.nombre)}</option>`).join('');
  const generos = (m?.generos || []).map((g) => `<option value="${esc(g.genero)}">`).join('');
  abrirModal(`
    <h2>Alta de artículo nuevo</h2>
    ${msg ? `<p class="ok-msg">${msg}</p>` : ''}
    <form class="form-dos" onsubmit="return false">
      <label>Tipo</label><select name="tipo">${tipos}</select>
      <label>Sello y número</label><input name="sello_nro" placeholder="ej. SNY 465802" autocomplete="off">
      <label>Artista</label><input name="artista" placeholder="APELLIDO, NOMBRE" autocomplete="off">
      <label>Título</label><input name="titulo" autocomplete="off">
      <label>Código de barras</label><input name="upc" inputmode="numeric" placeholder="(opcional) pasá el lector" autocomplete="off">
      <label>Género</label><input name="genero" list="dl-generos" value="${esc(ultimaAlta.genero)}" autocomplete="off"><datalist id="dl-generos">${generos}</datalist>
      <label>Código de precio</label><div><input name="cod_precio" list="dl-codpr" value="${esc(ultimaAlta.cod_precio)}" autocomplete="off" placeholder="ej. CD BMG 31"><datalist id="dl-codpr"></datalist><small id="precio-cod" class="muted"></small></div>
      <label>Precio propio</label><input name="precio_propio" type="number" step="0.01" placeholder="(si no tiene código de precio)">
      <label>Stock inicial</label><input name="stock" type="number" step="1" placeholder="cantidad contada">
      <label>Publicar en la web</label><select name="publicado_web"><option value="0">No</option><option value="1">Sí</option></select>
    </form>
    <p class="note">Código que se va a crear: <b id="cod-nuevo">—</b></p>
    <div class="acciones"><button class="btn" data-cerrar>Cancelar (Esc)</button><button class="btn primary" data-guardar>Guardar (F10)</button></div>`, guardarAlta);

  const f = $('#modal-caja form');
  const codigo = () => { $('#cod-nuevo').textContent = (f.tipo.value + f.sello_nro.value.trim().toUpperCase().replace(/\s+/g, ' ')) || '—'; };
  f.tipo.onchange = codigo; f.sello_nro.oninput = codigo; codigo();
  for (const n of ['sello_nro', 'artista', 'titulo', 'genero', 'cod_precio']) f[n].addEventListener('input', () => { const p = f[n].selectionStart; f[n].value = f[n].value.toUpperCase(); f[n].setSelectionRange(p, p); });
  const verPrecio = debounce(async () => {
    const v = f.cod_precio.value.trim();
    if (!v) { $('#precio-cod').textContent = ''; return; }
    const lista = await api('/api/codigos-precio?q=' + encodeURIComponent(v));
    $('#dl-codpr').innerHTML = lista.map((c) => `<option value="${esc(c.cod_precio)}">${pesos(c.publico)}</option>`).join('');
    const exacto = lista.find((c) => c.cod_precio === v.toUpperCase());
    $('#precio-cod').textContent = exacto ? `Público ${pesos(exacto.publico)}` : (lista.length ? '' : 'No existe ese código');
  }, 200);
  f.cod_precio.addEventListener('input', verPrecio); verPrecio();
  setTimeout(() => f.sello_nro.focus(), 40);
}
let confirmarUpc = false;
async function guardarAlta() {
  const f = $('#modal-caja form');
  const datos = Object.fromEntries(new FormData(f));
  datos.publicado_web = datos.publicado_web === '1';
  datos.confirmar = confirmarUpc;
  try {
    const a = await api('/api/articulos', { method: 'POST', body: datos });
    confirmarUpc = false;
    ultimaAlta = { tipo: datos.tipo, genero: datos.genero, cod_precio: datos.cod_precio };
    cargarMeta(); buscar(true);
    alta(`Guardado: ${esc(a.cod_art)} · ${esc(a.artista)} - ${esc(a.titulo)}${a.aviso ? `<br><b>${esc(a.aviso)}</b>` : ''}<br>Podés cargar otro, o Esc para salir.`);
  } catch (e) {
    confirmarUpc = /F10 de nuevo/.test(e.message);
    toast(e.message, true);
  }
}

// ---------- F7: listado / PDF ----------
function listado() {
  const m = estado.meta;
  const opt = (lista, val, txt, sel) => lista.map((x) => `<option value="${esc(x[val])}" ${x[val] === sel ? 'selected' : ''}>${esc(txt(x))}</option>`).join('');
  abrirModal(`
    <h2>Listado para imprimir o guardar en PDF</h2>
    <form class="form-dos" onsubmit="return false">
      <label>Tipos</label><div class="checks" data-grupo="tipo">${(m?.tipos || []).map((t) =>
        `<label><input type="checkbox" name="tipo" value="${esc(t.tipo)}" ${t.tipo === $('#tipo').value ? 'checked' : ''}> ${esc(t.nombre)} <small>(${entero(t.n)})</small></label>`).join('')}</div>
      <label>Géneros</label><div class="checks generos" data-grupo="genero">${(m?.generos || []).map((g) =>
        `<label><input type="checkbox" name="genero" value="${esc(g.genero)}" ${g.genero === $('#genero').value ? 'checked' : ''}> ${esc(g.genero)}</label>`).join('')}</div>
      <span></span><small class="muted">Sin tildar nada = todos. Barra espaciadora tilda/destilda, flechas se mueven, Enter pasa al siguiente casillero.</small>
      <label>Artista desde</label><input name="desde" placeholder="ej. A  (vacío = desde el principio)" autocomplete="off">
      <label>Artista hasta</label><input name="hasta" placeholder="ej. C  (vacío = hasta el final)" autocomplete="off">
      <label>Stock</label><select name="stock">
        <option value="">Todos</option><option value="con">Solo con stock</option><option value="con-tapa">Con stock y tapa</option><option value="con-sintapa">Con stock, sin tapa</option><option value="sin">Stock 0</option>
        <option value="nocontado">Sin contar</option><option value="ref2017">Sin contar, con stock en el sistema viejo</option></select>
      <label>Orden</label><select name="orden">
        <option value="artista">Artista / título</option><option value="genero">Género / artista</option>
        <option value="tiposello">Tipo / sello / número</option><option value="titulo">Título</option>
        <option value="tipocia">Tipo y compañía, con totales</option><option value="tipociatot">Tipo y compañía, SOLO los totales</option>
        <option value="stockgenero">Stock por tipo y género: artista, título y cantidad (sin valores)</option>
        <option value="valorizado">Valorizado: tipo, sello, Nº, artista, título, cantidad y precio Público</option></select>
      <label>Precios</label><select name="precios">
        <option value="publico">Público (lista)</option><option value="ml">Mercado Libre / web</option><option value="discogs">Discogs (US$)</option><option value="canales">Mercado Libre y Discogs</option><option value="ambos">Público y Mayorista</option><option value="no">Sin precios</option></select>
      <label>Texto al pie</label><input name="pie" autocomplete="off" placeholder="(opcional)">
    </form>
    <p class="note" id="cuenta-listado">&nbsp;</p>
    <div class="acciones"><button class="btn" data-cerrar>Cancelar (Esc)</button><button class="btn primary" data-guardar>Generar (F10)</button></div>`, generarListado);
  const f = $('#modal-caja form');
  for (const n of ['desde', 'hasta']) f[n].addEventListener('input', () => { f[n].value = f[n].value.toUpperCase(); });
  const contar = debounce(async () => {
    const d = await api('/api/articulos?limite=1&' + paramsListado(f));
    $('#cuenta-listado').textContent = `${entero(d.total)} artículos` + (f.orden.value === 'tipociatot' ? ' · salen solo los totales' : ` · unas ${entero(Math.max(1, Math.ceil(d.total / (f.orden.value === 'tipocia' ? 62 : 76))))} páginas`);
  }, 250);
  // El listado de stock es de lo que hay: se pone solo "Solo con stock" (se puede cambiar)
  f.orden.addEventListener('change', () => { if (['stockgenero', 'valorizado'].includes(f.orden.value) && !f.stock.value) f.stock.value = 'con'; });
  f.addEventListener('input', contar); f.addEventListener('change', contar); contar();
}
function paramsListado(f) {
  const p = new URLSearchParams();
  for (const n of ['tipo', 'genero']) {
    const vals = [...f.querySelectorAll(`input[name=${n}]:checked`)].map((c) => c.value);
    if (vals.length) p.set(n, vals.join('|'));
  }
  for (const n of ['desde', 'hasta', 'stock', 'orden', 'precios', 'pie']) if (f[n].value.trim()) p.set(n, f[n].value.trim());
  return stockYTapa(p).toString();
}
function generarListado() {
  const f = $('#modal-caja form');
  // El PDF se arma en el servidor (segundos, aunque sean cientos de páginas) y se abre en el visor,
  // desde donde se imprime o se guarda. También queda una copia en Documentos\Canta Claro - Listados.
  window.open('/api/listado.pdf?' + paramsListado(f), '_blank', 'width=1000,height=800');
  cerrarModal();
  toast('Generando el PDF… se abre en una ventana nueva. Queda una copia en Documentos › Canta Claro - Listados');
}

$('#btn-listado').onclick = () => listado();

// ---------- F10: calculadora de Discogs y comisiones ----------
async function calculadora() {
  const cfg = await api('/api/discogs/config');
  const fotos = await api('/api/tapas/estado');
  const campo = (n, txt, v, paso = '0.01') => `<label>${txt}</label><input name="${n}" type="number" step="${paso}" value="${v}">`;
  abrirModal(`
    <h2>Calculadora de Discogs</h2>
    <form class="form-dos" onsubmit="return false">
      <label><b>Quiero recibir limpio US$</b></label><input name="neto" type="number" step="0.01" value="50">
      <label>Paquete</label><select name="paquete"><option value="chico">CD, casete o DVD (hasta 500 g)</option><option value="grande">LP o libro (hasta 1 kg)</option></select>
      <label>Envío a</label><select name="destino"><option value="usa">EE. UU.</option><option value="europa">Europa</option></select>
    </form>
    <div id="calc-res"></div>
    <h3 style="margin:16px 0 8px;font-size:14px">Costos (se aplican a todo el sistema)</h3>
    <form class="form-dos" id="calc-cfg" onsubmit="return false">
      ${campo('discogs_pct', 'Discogs %', cfg.discogs_pct)}
      ${campo('paypal_pct', 'PayPal / cobro %', cfg.paypal_pct)}
      ${campo('tipo_cambio', 'Dólar (pesos por US$)', cfg.tipo_cambio)}
      ${campo('correo_chico_usa', 'Correo CD/casete/DVD a EE. UU. $', cfg.correo_chico_usa, '1')}
      ${campo('correo_chico_europa', 'Correo CD/casete/DVD a Europa $', cfg.correo_chico_europa, '1')}
      ${campo('correo_grande_usa', 'Correo LP/libro a EE. UU. $', cfg.correo_grande_usa, '1')}
      ${campo('correo_grande_europa', 'Correo LP/libro a Europa $', cfg.correo_grande_europa, '1')}
      <label>Redondear hacia arriba</label><select name="redondeo">${[[0.01, 'al centavo'], [0.1, 'a 10 centavos'], [0.5, 'a 50 centavos'], [1, 'al dólar']]
        .map(([v, t]) => `<option value="${v}" ${Number(cfg.redondeo) === v ? 'selected' : ''}>${t}</option>`).join('')}</select>
      ${cfg.ver_comisiones ? `${campo('desarrollador_pct', 'Comisión desarrollador Discogs %', cfg.desarrollador_pct)}
      ${campo('dev_ml_pct', 'Comisión desarrollador Mercado Libre %', cfg.dev_ml_pct)}
      ${campo('dev_web_pct', 'Comisión desarrollador web %', cfg.dev_web_pct)}` : `<input type="hidden" name="desarrollador_pct" value="${cfg.desarrollador_pct}">`}
    </form>
    <h3 style="margin:16px 0 8px;font-size:14px">Clave de Discogs para buscar tapas y contratapas</h3>
    <form class="form-dos" onsubmit="return false">
      <label>Clave (token)</label><input id="clave-discogs" type="password" autocomplete="off" placeholder="${{ ok: 'ya está cargada; pegá otra para cambiarla', mala: 'la que está no anda: pegá una nueva', falta: 'pegala acá y apretá F10' }[fotos.discogs]}">
    </form>
    <p class="note">Es gratis: en discogs.com, con tu cuenta abierta, entrá a Settings → Developers → Generate new token (<a href="https://www.discogs.com/settings/developers" target="_blank">abrir esa página</a>). Queda guardada solo en esta computadora.</p>
    <div class="acciones"><button class="btn" data-cerrar>Cerrar (Esc)</button><button class="btn primary" data-guardar>Guardar (F10)</button></div>`, async () => {
      try {
        const clave = $('#clave-discogs').value.trim();
        if (clave) {
          await api('/api/tapas/clave-discogs', { method: 'PUT', body: { clave } });
          $('#clave-discogs').value = ''; $('#clave-discogs').placeholder = 'ya está cargada; pegá otra para cambiarla';
          estadoTapas();
        }
        await api('/api/discogs/config', { method: 'PUT', body: Object.fromEntries(new FormData($('#calc-cfg'))) });
        toast(clave ? 'Clave de Discogs guardada: ya se buscan fotos ahí' : 'Costos guardados'); buscar(true);
      } catch (e) { toast(e.message, true); }
    });
  const recalcular = debounce(async () => {
    const neto = Number($('#modal-caja [name=neto]').value);
    const c = Object.fromEntries([...new FormData($('#calc-cfg'))].map(([k, v]) => [k, Number(v)]));
    if (!(neto > 0)) { $('#calc-res').innerHTML = ''; return; }
    const cobro = (c.discogs_pct + c.paypal_pct) / 100, paso = c.redondeo > 0 ? c.redondeo : 0.01;
    const arriba = (v) => Math.round(Math.ceil(v / paso - 1e-9) * paso * 100) / 100;
    if (cobro + c.desarrollador_pct / 100 >= 1) { $('#calc-res').innerHTML = '<p class="note">Las comisiones suman 100% o más.</p>'; return; }
    const sel = (n) => $('#modal-caja [name=' + n + ']').value;
    const r = calcLocal(arriba(neto / (1 - cobro - c.desarrollador_pct / 100)), c, neto, sel('paquete'), sel('destino'));
    r.manual = false;
    $('#calc-res').innerHTML = desgloseHtml(r, c);
  }, 120);
  $('#modal-caja').querySelectorAll('form').forEach((f) => { f.addEventListener('input', recalcular); f.addEventListener('change', recalcular); });
  recalcular();
  setTimeout(() => { const n = $('#modal-caja [name=neto]'); n.focus(); n.select(); }, 40);
}

// ---------- F9: copia de seguridad ----------
let copiando = false;
async function copiaSeguridad() {
  if (copiando) return;
  copiando = true;
  const b = $('#btn-copia'), txt = b.innerHTML;
  b.disabled = true; b.textContent = '💾 Copiando…';
  abrirModal('<h2>Copia de seguridad</h2><p style="font-size:16px">Guardando todos los datos y las fotos… esperá unos segundos.</p>', null);
  try {
    const r = await api('/api/copia', { method: 'POST' });
    abrirModal(`<h2>✔ Copia de seguridad hecha</h2>
      <p style="font-size:16px">Se guardó en:<br><b>${esc(r.ruta)}</b></p>
      <p class="note">Además, el programa hace una copia sola cada vez que se cierra, y antes de cada actualización. Las copias se acumulan, cada una con su fecha y hora.</p>
      <div class="acciones"><button class="btn primary" data-cerrar>Aceptar (Enter / Esc)</button></div>`, cerrarModal);
    setTimeout(() => $('#modal-caja [data-cerrar]')?.focus(), 50);
    cargarVersion();
  } catch (e) {
    abrirModal(`<h2>⚠ No se pudo hacer la copia</h2><p style="font-size:16px">${esc(e.message)}</p>
      <div class="acciones"><button class="btn primary" data-cerrar>Aceptar (Esc)</button></div>`, cerrarModal);
  } finally { copiando = false; b.disabled = false; b.innerHTML = txt; }
}
$('#btn-copia').onclick = () => copiaSeguridad();

// ---------- F12: buscar una versión nueva del programa (nunca toca los datos) ----------
let actualizando = false;
async function actualizarPrograma() {
  if (actualizando) return;
  actualizando = true;
  const aceptar = (titulo, texto) => {
    abrirModal(`<h2>${titulo}</h2><p style="font-size:16px">${texto}</p>
      <div class="acciones"><button class="btn primary" data-cerrar>Aceptar (Enter / Esc)</button></div>`, cerrarModal);
    setTimeout(() => $('#modal-caja [data-cerrar]')?.focus(), 50);
  };
  abrirModal('<h2>Actualizar el programa</h2><p style="font-size:16px">Buscando si hay una versión nueva… esperá unos segundos.</p>', null);
  try {
    const r = await api('/api/actualizar', { method: 'POST' });
    if (r.resultado === 'actualizado') aceptar('✔ Programa actualizado', `Se instaló la versión <b>${esc(r.version)}</b>. Antes se guardó una copia de los datos.<br><br><b>Cerrá esta ventana y volvé a abrir el programa</b> para usar la versión nueva.`);
    else if (r.resultado === 'al_dia') aceptar('✔ Ya está al día', `Tenés la última versión (<b>${esc(r.version)}</b>). No hizo falta cambiar nada.`);
    else aceptar('⚠ No se pudo buscar', 'No se pudo consultar si hay una versión nueva. Fijate que haya internet y probá de nuevo más tarde. El programa sigue funcionando igual.');
  } catch (e) {
    aceptar('⚠ No se pudo actualizar', esc(e.message) + '<br>El programa sigue funcionando igual.');
  } finally { actualizando = false; }
}

// ---------- versión y aviso de actualización ----------
async function cargarVersion() {
  try {
    const v = await api('/api/version');
    $('#version').textContent = 'versión ' + v.version;
    $('#version').title = v.ultima_copia ? `Última copia de seguridad: ${v.ultima_copia}` : 'Todavía no hay copias de seguridad';
    if (v.aviso && !v.aviso.revertida) toast(`El programa se actualizó a la versión ${v.aviso.a}${v.aviso.notas ? ': ' + v.aviso.notas : ''}`);
    if (v.aviso?.revertida) toast('Hubo una actualización que no funcionó: el programa volvió solo a la versión anterior.', true);
  } catch {}
}
cargarVersion();
teclasSegunPantalla();

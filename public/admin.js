const estado = { total: 0, ini: 0, fin: 0, curTr: null, sel: null, campo: '', cursor: 0, meta: null };

async function cargarMeta() {
  const m = await api('/api/meta');
  estado.meta = m;
  const r = m.resumen;
  $('#stats').innerHTML = [
    [entero(r.total), 'artículos'],
    [entero(r.contados), 'contados'],
    [entero(r.con_stock), 'con stock'],
    [entero(r.en_web), 'en la web'],
    [entero(r.en_ml), 'en ML (simulado)'],
    [entero(r.pedidos), 'ventas registradas'],
  ].map(([b, s]) => `<div class="stat"><b>${b}</b><small>${s}</small></div>`).join('');
  if ($('#tipo').options.length === 1) {
    for (const t of m.tipos) $('#tipo').add(new Option(`${t.nombre} (${entero(t.n)})`, t.tipo));
    for (const g of m.generos) $('#genero').add(new Option(`${g.genero} (${entero(g.n)})`, g.genero));
  }
}

function stockTag(a) {
  if (a.stock == null) return `<span class="tag warn" title="Stock en Canta Claro (sistema viejo): ${a.stock_2017 ?? '—'}">sin contar</span>`;
  return a.stock > 0 ? `<b>${a.stock}</b>` : '<span class="muted">0</span>';
}

// "Con stock y tapa" / "Con stock, sin tapa" son dos filtros juntos: stock y foto
function stockYTapa(p) {
  const s = p.get('stock');
  if (s === 'con-tapa' || s === 'con-sintapa') { p.set('stock', 'con'); if (!['revisar', 'pack'].includes(p.get('foto'))) p.set('foto', s === 'con-tapa' ? '1' : '0'); }
  return p;
}
function filtrosActuales() {
  const p = new URLSearchParams({ q: $('#q').value, campo: estado.campo, tipo: $('#tipo').value, genero: $('#genero').value, stock: $('#stock').value, orden: $('#orden').value });
  if ($('#extra').value === 'web') p.set('web', '1');
  if ($('#extra').value === 'ml') p.set('ml', '1');
  if ($('#extra').value === 'foto') p.set('foto', '1');
  if ($('#extra').value === 'sinfoto') p.set('foto', '0');
  if (['revisar', 'pack'].includes($('#extra').value)) p.set('foto', $('#extra').value);
  if ($('#extra').value === 'barras') p.set('barras', '1');
  if ($('#extra').value === 'sinbarras') p.set('barras', '0');
  if ($('#extra').value === 'p2026') p.set('p2026', '1');
  return stockYTapa(p);
}

// La lista es una sola tira con scroll, sin páginas. Para que ande liviana con 60.000 artículos, en pantalla
// hay como mucho MAXIMO filas: al bajar se agregan abajo (y se sacan las de arriba), al subir al revés.
// estado.ini = posición (en toda la lista) de la primera fila que hay en pantalla; estado.fin = la de después de la última.
const TANDA = 200, MAXIMO = 1000;
let busquedaN = 0;
let cargando = null;

function filaHtml(a) {
  return `
    <tr data-id="${a.id}" class="${a.id === estado.sel ? 'sel' : ''}">
      <td><span class="tag">${esc(a.tipo)}</span></td>
      <td class="wrap">${esc(a.artista)}</td>
      <td class="wrap">${esc(a.titulo)}</td>
      <td>${esc(a.sello_nro)}</td>
      <td class="muted">${esc(a.genero)}</td>
      <td class="num">${pesos(a.precio_publico)}${a.precio_propio != null ? ' <span class="tag" title="Precio propio del artículo">P</span>' : ''}</td>
      <td class="num p2026" title="${esc(a.precio_2026_nota || '')}">${a.precio_2026 != null ? pesos(a.precio_2026) : '—'}</td>
      <td class="num">${a.precio_ml != null ? pesos(a.precio_ml) : `<span class="muted">${pesos(a.precio_venta_ml)}</span>`}</td>
      <td class="num">${a.discogs_precio != null ? usd(a.discogs_precio) : '<span class="muted">—</span>'}</td>
      <td class="num">${stockTag(a)}</td>
      <td class="mini">${a.tapa ? `<img src="/tapas/${esc(a.tapa)}" alt="" loading="lazy">` : '<span class="nofoto" title="Sin foto"></span>'}</td>
      <td>${a.publicado_web ? '<span class="tag ok">web</span> ' : ''}${a.ml_estado ? '<span class="tag ml">ML</span>' : ''}</td>
    </tr>`;
}

function infoLista() {
  const t = estado.total;
  $('#info').textContent = !t ? 'Sin resultados' : `Artículo ${entero(estado.ini + estado.cursor + 1)} de ${entero(t)}`;
}
const hayMas = () => estado.fin < estado.total;
const hayAntes = () => estado.ini > 0;
const tablaLista = () => $('#v-catalogo .tablewrap');
const traer = (offset, limite) => { const p = filtrosActuales(); p.set('offset', offset); p.set('limite', limite); return api('/api/articulos?' + p); };

/** Muestra la lista arrancando en la posición "desde" y deja el cursor en "cursorAbs" (posición en toda la lista) */
async function mostrarDesde(desde, cantidad, cursorAbs, n) {
  const d = await traer(desde, cantidad);
  if (n !== busquedaN) return false; // llegó una búsqueda más nueva mientras tanto
  estado.total = d.total; estado.ini = desde; estado.fin = desde + d.filas.length;
  $('#filas').innerHTML = d.filas.map(filaHtml).join('') || '<tr><td colspan="12" class="muted">No hay resultados.</td></tr>';
  estado.curTr = null;
  estado.cursor = Math.max(0, Math.min(cursorAbs - desde, d.filas.length - 1));
  return true;
}

/** modo: nada = búsqueda nueva desde arriba; true = recargar lo que ya está (después de guardar); 'fin' = ir a la última fila */
async function buscar(modo) {
  const n = ++busquedaN;
  cargando = null;
  const tw = tablaLista();
  if (modo === true) {
    const scroll = tw.scrollTop;
    if (!(await mostrarDesde(estado.ini, Math.max(estado.fin - estado.ini, TANDA), estado.ini + estado.cursor, n))) return;
    tw.scrollTop = scroll; marcarCursor(false);
  } else if (modo === 'fin') {
    const tot = (await traer(0, 1)).total;
    if (n !== busquedaN) return;
    const desde = Math.max(0, tot - TANDA);
    if (!(await mostrarDesde(desde, TANDA, tot - 1, n))) return;
    marcarCursor();
  } else {
    if (!(await mostrarDesde(0, TANDA, 0, n))) return;
    tw.scrollTop = 0; marcarCursor(false);
  }
  infoLista();
}
function irAlFinal() { buscar('fin'); }
function irAlPrincipio() { if (hayAntes()) buscar(); else { estado.cursor = 0; marcarCursor(); } }

/** Agrega la tanda siguiente abajo; si quedan demasiadas filas saca las de arriba */
function cargarMas() {
  if (!hayMas()) return Promise.resolve();
  if (cargando) return cargando;
  const n = busquedaN;
  cargando = traer(estado.fin, TANDA).then((d) => {
    if (n !== busquedaN) return;
    estado.total = d.total;
    const tbody = $('#filas'), tw = tablaLista();
    tbody.insertAdjacentHTML('beforeend', d.filas.map(filaHtml).join(''));
    estado.fin += d.filas.length;
    if (!d.filas.length) estado.total = estado.fin;
    const sobran = tbody.rows.length - MAXIMO;
    if (sobran > 0) {
      const alto = tbody.rows[sobran].offsetTop - tbody.rows[0].offsetTop;
      for (let i = 0; i < sobran; i++) tbody.rows[0].remove();
      tw.scrollTop -= alto;
      estado.ini += sobran; estado.cursor = Math.max(0, estado.cursor - sobran);
    }
  }).finally(() => { if (n === busquedaN) { cargando = null; infoLista(); } });
  return cargando;
}

/** Agrega la tanda anterior arriba (al subir); si quedan demasiadas filas saca las de abajo */
function cargarAntes() {
  if (!hayAntes()) return Promise.resolve();
  if (cargando) return cargando;
  const n = busquedaN;
  const desde = Math.max(0, estado.ini - TANDA);
  cargando = traer(desde, estado.ini - desde).then((d) => {
    if (n !== busquedaN) return;
    const tbody = $('#filas'), tw = tablaLista();
    const antes = tbody.scrollHeight;
    tbody.insertAdjacentHTML('afterbegin', d.filas.map(filaHtml).join(''));
    tw.scrollTop += tbody.scrollHeight - antes;
    estado.ini = desde; estado.cursor += d.filas.length;
    const sobran = tbody.rows.length - MAXIMO;
    for (let i = 0; i < sobran; i++) tbody.rows[tbody.rows.length - 1].remove();
    if (sobran > 0) { estado.fin -= sobran; estado.cursor = Math.min(estado.cursor, tbody.rows.length - 1); }
  }).finally(() => { if (n === busquedaN) { cargando = null; infoLista(); } });
  return cargando;
}

// Con la rueda o la barra: cerca del final trae lo que sigue, cerca del principio lo anterior
tablaLista().addEventListener('scroll', (e) => {
  const tw = e.currentTarget;
  if (tw.scrollTop + tw.clientHeight > tw.scrollHeight - 1500) cargarMas();
  else if (tw.scrollTop < 1000) cargarAntes();
});

// Fila resaltada para manejar la lista con las flechas
function filasLista() { return [...document.querySelectorAll('#filas tr[data-id]')]; }
function marcarCursor(scroll = true) {
  const tbody = $('#filas');
  const n = tbody.rows.length;
  if (!n || !tbody.rows[0].dataset.id) return;
  estado.cursor = Math.max(0, Math.min(estado.cursor, n - 1));
  const tr = tbody.rows[estado.cursor];
  tbody.querySelectorAll('tr.cur').forEach((x) => x !== tr && x.classList.remove('cur'));
  tr.classList.add('cur');
  estado.curTr = tr;
  if (scroll) tr.scrollIntoView({ block: 'nearest' });
  infoLista();
  // si el cursor se acerca a un borde de lo cargado, traer más antes de que llegue
  if (n - estado.cursor < 40) cargarMas();
  else if (estado.cursor < 40) cargarAntes();
}

// De dónde salió una foto, con el enlace a la página del disco
function fuenteFoto(origen) {
  if (origen === 'propia') return 'foto propia';
  const [lugar, num] = String(origen).includes(':') ? origen.split(':') : ['mb', origen];
  const [nombre, url] = { itunes: ['Apple Music', 'https://music.apple.com/ar/album/'], deezer: ['Deezer', 'https://www.deezer.com/album/'], discogs: ['Discogs', 'https://www.discogs.com/release/'] }[lugar] || ['MusicBrainz', 'https://musicbrainz.org/release/'];
  return `<a href="${url}${esc(num)}" target="_blank" tabindex="-1">${nombre}</a>`;
}

// Foto propia: se achica acá (las del celular pesan mucho) y se manda en JPG
async function achicarFoto(archivo) {
  const img = await createImageBitmap(archivo).catch(() => { throw new Error('No se pudo abrir esa foto. Probá con una en JPG o PNG.'); });
  const k = Math.min(1, 1200 / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const x = c.getContext('2d');
  x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.88);
}

async function abrirFicha(id, foco) {
  estado.sel = id;
  document.querySelectorAll('#filas tr').forEach((tr) => tr.classList.toggle('sel', Number(tr.dataset.id) === id));
  const a = await api('/api/articulos/' + id);
  const ml = await api('/api/ml/' + id);
  const movs = a.movimientos.map((m) => `<tr><td>${esc(fechaMov(m.fecha))}</td><td>${esc(NOMBRE_MOV[m.tipo] || m.tipo)}</td><td class="num">${m.cantidad > 0 && !['recuento', 'stock_chalten'].includes(m.tipo) ? '+' : ''}${m.cantidad}</td><td class="num">${m.stock_resultante ?? '—'}</td><td class="muted">${esc(String(m.nota || '').replace(/CHALTEN/g, 'Canta Claro'))}</td></tr>`).join('');
  $('#drawer').innerHTML = `
    <div class="head">
      <h2>${esc(a.artista)}<small>${esc(a.titulo)} · ${esc(a.tipo_nombre)}</small></h2>
      <button class="btn" id="cerrar">✕</button>
    </div>
    <section>
      <h3>Fotos</h3>
      <div class="fotos">
        ${a.tapa ? `<figure><img src="/tapas/${esc(a.tapa)}?v=${Date.now()}" alt="Tapa"><figcaption>Tapa <kbd>F2</kbd></figcaption></figure>` : ''}
        ${a.contratapa ? `<figure><img src="/tapas/${esc(a.contratapa)}?v=${Date.now()}" alt="Contratapa"><figcaption>Contratapa <kbd>F3</kbd></figcaption></figure>` : ''}
        ${a.tapa ? '' : '<p class="muted" style="margin:0">Sin fotos todavía.</p>'}
      </div>
      ${a.tapa_via === 'revisar' ? `<div class="row revisar-tapa" style="margin-top:8px"><b>¿Es la tapa de este disco?</b>
        <button class="btn primary" id="bt-ok">Sí, es esta <kbd>F4</kbd></button>
        <button class="btn" id="bt-no">No es, sacarla <kbd>F8</kbd></button></div>` : ''}
      <div class="row" style="margin-top:8px" ${a.tipo === 'CS' ? 'hidden' : ''}><button class="btn" id="btapas">${a.tapa ? 'Volver a buscar las fotos' : 'Buscar tapa y contratapa'} <kbd>F9</kbd></button></div>
      <div class="row" style="margin-top:8px"><button class="btn" id="bfoto">${a.tapa ? 'Cambiar la tapa por una foto mía' : 'Cargar una foto mía'} <kbd>F6</kbd></button><input type="file" id="ffoto" accept="image/*" hidden></div>
      ${a.tapa && a.mb_release ? `<p class="note">Tapa: ${fuenteFoto(a.mb_release)}${a.contratapa ? ` · Contratapa: ${fuenteFoto(a.contratapa_origen || a.mb_release)}` : ''}.${a.tapa_via === 'nombre' ? ' <b>Se encontró por artista y título, no por código de barras: fijate que sea el mismo disco.</b>' : ''}${a.tapa_via === 'revisar' ? ' <b class="revisar">PARA REVISAR: salió de la segunda búsqueda, menos estricta. Puede ser de otra edición o de otro disco.</b>' : ''}</p>` : ''}
    </section>
    <section>
      <h3>Datos</h3>
      <dl class="kv">
        <dt>Código artículo</dt><dd>${esc(a.cod_art)}</dd>
        <dt>Sello / Nº</dt><dd>${esc(a.sello_nro)}</dd>
        <dt>UPC / EAN</dt><dd>${esc(a.upc) || '<span class="muted">—</span>'}</dd>
        <dt>Prod. ARG / USA</dt><dd>${esc(a.prodno_arg) || '—'} / ${esc(a.prodno_usa) || '—'}</dd>
        <dt>Género</dt><dd>${esc(a.genero) || '—'}</dd>
        <dt>Última venta</dt><dd>${esc(a.ult_venta) || '—'} <span class="muted">(sistema viejo)</span></dd>
      </dl>
    </section>
    <section>
      <h3>Precio</h3>
      <dl class="kv" style="margin-bottom:10px">
        <dt>Código de precio</dt><dd>${esc(a.cod_precio) || '—'} <span class="muted">(${entero(a.articulos_mismo_codigo)} artículos lo usan)</span></dd>
        <dt>Costo</dt><dd>${pesos(a.costo)}</dd>
      </dl>
      <div class="row"><label>Lista Público</label><input type="number" step="0.01" id="lp1" value="${a.precio_lista_publico ?? ''}" ${a.cod_precio ? '' : 'disabled'}>
        <button class="btn" id="glp1" ${a.cod_precio ? '' : 'disabled'}>Guardar en el código</button></div>
      <div class="row"><label>Lista Mayorista</label><input type="number" step="0.01" id="lp2" value="${a.precio_mayorista ?? ''}" ${a.cod_precio ? '' : 'disabled'}>
        <button class="btn" id="glp2" ${a.cod_precio ? '' : 'disabled'}>Guardar en el código</button></div>
      <p class="note">Cambiar la lista afecta a los ${entero(a.articulos_mismo_codigo)} artículos con el código «${esc(a.cod_precio)}».</p>
      <div class="row" style="margin-top:12px"><label>Precio propio</label><input type="number" step="0.01" id="pp" value="${a.precio_propio ?? ''}" placeholder="(usa la lista)">
        <button class="btn" id="gpp">Guardar solo para este</button></div>
      <p class="note">Si cargás un precio propio, pisa la lista Público solo para este artículo. Dejalo vacío para volver a la lista. Precio que figuraba en la ficha del sistema viejo (2019): ${pesos(a.precio_ficha_2017)}.</p>
    </section>
    <section class="p2026-ficha">
      <h3>Precio 2026/2027</h3>
      <div class="row"><label><b>Precio 2026/2027 $</b></label><input type="number" step="1" id="p26" value="${a.precio_2026 ?? ''}" placeholder="(sin precio)" style="font-weight:700">
        <button class="btn" id="gp26">Guardar</button></div>
      <div class="row"><label>Referencia</label><input type="text" id="p26n" value="${esc(a.precio_2026_nota || '')}" placeholder="fuente / confianza" style="flex:1">
        <button class="btn" id="gp26n">Guardar</button></div>
      <p class="note">Precio sugerido según el mercado actual (Mercado Libre / Discogs). No cambia el precio Público ni el de Mercado Libre / web.</p>
    </section>
    <section class="canales-precio">
      <h3>Precios de venta por canal</h3>
      <div class="row"><label>Mercado Libre y web $</label><input type="number" step="0.01" id="pml" value="${a.precio_ml ?? ''}" placeholder="${a.precio_publico != null ? 'usa el Público: ' + a.precio_publico : ''}">
        <button class="btn" id="gpml">Guardar</button></div>
      <div class="row"><label>Discogs: quiero recibir limpio US$</label><input type="number" step="0.01" id="dneto" value="${a.discogs_neto ?? ''}">
        <button class="btn" id="gdneto">Guardar</button></div>
      <div class="row"><label>o precio a mano US$</label><input type="number" step="0.01" id="dman" value="${a.discogs_precio_manual ?? ''}" placeholder="(opcional)">
        <button class="btn" id="gdman">Guardar</button></div>
      <div class="row"><label>Envío a</label><select id="ddest"><option value="usa">EE. UU.</option><option value="europa">Europa</option></select>
        <span class="muted" style="font-size:12px">paquete: ${a.paquete === 'grande' ? 'LP o libro (hasta 1 kg)' : 'CD, casete o DVD (hasta 500 g)'}</span></div>
      <div id="desglose">${desgloseHtml(a.discogs, a.config)}</div>
      <div class="row solo-admin" style="margin-top:8px"><button class="btn" id="dvender" ${a.discogs && a.stock > 0 ? '' : 'disabled'}>Registrar venta por Discogs</button>
        <span class="muted" style="font-size:12px">descuenta 1 del stock y anota la comisión</span></div>
    </section>
    <section>
      <h3>Stock (único para todos los canales)</h3>
      <div class="row"><label>Stock actual</label><input type="number" step="1" id="st" value="${a.stock ?? ''}" placeholder="sin contar">
        <input type="text" id="stnota" placeholder="Nota (opcional)" style="flex:1">
        <button class="btn primary" id="gst">Guardar</button></div>
      <p class="note">Stock en el sistema viejo al 20/09/2019: ${a.stock_2017 ?? '—'}. Conviene confirmarlo con un recuento.</p>
      ${a.movimientos_total?.n ? `<p class="note">Movimientos: <b>${entero(a.movimientos_total.n)}</b> desde ${esc(fechaMov(a.movimientos_total.primera))} · salieron ${entero(a.movimientos_total.salidas)} u. · entraron ${entero(a.movimientos_total.entradas)} u.${a.movimientos_total.ult_salida ? ' · última salida ' + esc(fechaMov(a.movimientos_total.ult_salida)) : ''}${a.movimientos_total.n > a.movimientos.length ? ` (abajo, los últimos ${a.movimientos.length})` : ''}</p>
        <div class="row"><button class="btn" id="vermovs">Ver todos los movimientos de este artículo <kbd>F7</kbd></button></div>` : '<p class="note">Sin movimientos registrados.</p>'}
      ${movs ? `<table style="margin-top:8px"><thead><tr><th>Fecha</th><th>Mov.</th><th class="num">Cant.</th><th class="num">Queda</th><th>Nota</th></tr></thead><tbody>${movs}</tbody></table>` : ''}
    </section>
    <section class="solo-admin">
      <h3>Canales de venta</h3>
      <div class="row"><label><input type="checkbox" id="web" ${a.publicado_web ? 'checked' : ''}> Publicado en la tienda web</label></div>
      <div class="row">
        ${a.ml_estado ? `<span class="tag ml">ML simulado · ${esc(a.ml_item_id)}</span><button class="btn" id="mlquitar">Quitar de ML</button>` : '<button class="btn" id="mlpub">Publicar en Mercado Libre (simulado)</button>'}
        <button class="btn" id="mlvender" ${a.ml_estado && a.stock > 0 ? '' : 'disabled'} title="Simula que entró una venta por ML">Simular venta en ML</button>
      </div>
      <p class="note">Esto no se conecta con Mercado Libre: muestra lo que se le mandaría a la API.</p>
      <pre class="json">${esc(JSON.stringify(ml.item, null, 2))}</pre>
    </section>`;
  $('#drawer').classList.add('open');
  $('#cerrar').onclick = cerrarFicha;
  if ($('#vermovs')) $('#vermovs').onclick = () => verMovimientosDe(a);
  // para revisar: la foto a la vista (si no, la ficha queda a la altura del stock)
  const verLaFoto = () => { if (a.tapa_via === 'revisar') $('#drawer').scrollTop = 0; };
  if (foco) setTimeout(() => { $('#st').focus(); $('#st').select(); verLaFoto(); }, 50); else verLaFoto();
  for (const [inp, btn] of [['#p26', '#gp26'], ['#p26n', '#gp26n'], ['#pp', '#gpp'], ['#lp1', '#glp1'], ['#lp2', '#glp2'], ['#pml', '#gpml'], ['#dneto', '#gdneto'], ['#dman', '#gdman']])
    $(inp).addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $(btn).click(); } });

  const guardar = async (b, msg) => {
    try { await api('/api/articulos/' + id, { method: 'PUT', body: b }); toast(msg); refrescar(id); } catch (e) { toast(e.message, true); }
  };
  const lista = async (n, input) => {
    if (input.value === '') return toast('Ingresá un precio', true);
    try { await api('/api/precios', { method: 'PUT', body: { cod_precio: a.cod_precio, lista: n, precio: input.value } }); toast(`Lista actualizada para ${entero(a.articulos_mismo_codigo)} artículos`); refrescar(id); } catch (e) { toast(e.message, true); }
  };
  $('#glp1').onclick = () => lista(1, $('#lp1'));
  $('#glp2').onclick = () => lista(2, $('#lp2'));
  if ($('#bt-ok')) { $('#bt-ok').onclick = () => revisarTapa(id, true); $('#bt-no').onclick = () => revisarTapa(id, false); }
  $('#btapas').onclick = async (e) => {
    const b = $('#btapas'), antes = b.innerHTML;
    b.disabled = true; b.textContent = 'Buscando… (puede tardar unos segundos)';
    try { const r = await api('/api/tapas/' + id, { method: 'POST' }); toast(r.encontro ? 'Fotos encontradas' : 'No se encontraron fotos', !r.encontro); refrescar(id); }
    catch (er) { toast(er.message, true); b.disabled = false; b.innerHTML = antes; }
  };
  $('#bfoto').onclick = () => $('#ffoto').click();
  $('#ffoto').onchange = async () => {
    const f = $('#ffoto').files[0];
    if (!f) return;
    try { await api(`/api/tapas/${id}/foto`, { method: 'PUT', body: { imagen: await achicarFoto(f) } }); toast('Foto guardada'); refrescar(id); estadoTapas(); }
    catch (e) { toast(e.message, true); }
  };
  $('#gpp').onclick = () => guardar({ precio_propio: $('#pp').value }, 'Precio guardado');
  $('#gp26').onclick = () => guardar({ precio_2026: $('#p26').value }, 'Precio 2026/2027 guardado');
  $('#gp26n').onclick = () => guardar({ precio_2026_nota: $('#p26n').value }, 'Referencia guardada');
  $('#gpml').onclick = () => guardar({ precio_ml: $('#pml').value }, 'Precio de Mercado Libre y web guardado');
  $('#gdneto').onclick = () => guardar({ discogs_neto: $('#dneto').value }, 'Neto de Discogs guardado');
  $('#gdman').onclick = () => guardar({ discogs_precio_manual: $('#dman').value }, 'Precio de Discogs guardado');
  // vista previa del cálculo mientras se escribe
  const previa = debounce(async () => {
    const man = Number($('#dman').value), neto = Number($('#dneto').value);
    if (!(man > 0) && !(neto > 0)) { $('#desglose').innerHTML = desgloseHtml(null, a.config); return; }
    const p = new URLSearchParams({ neto: neto > 0 ? neto : '', precio: man > 0 ? man : '', paquete: a.paquete, destino: $('#ddest').value });
    const r = await api('/api/discogs/calcular?' + p);
    $('#desglose').innerHTML = desgloseHtml(r.calculo, r.config);
  }, 200);
  $('#dneto').addEventListener('input', previa); $('#dman').addEventListener('input', previa); $('#ddest').addEventListener('change', previa);
  $('#dvender').onclick = async () => {
    try { const r = await api('/api/discogs/venta/' + id, { method: 'POST', body: { destino: $('#ddest').value } }); toast(`Venta Discogs #${r.pedido}: ${usd(r.calculo.total)} · comisión ${usd(r.calculo.comDev)}`); refrescar(id); }
    catch (e) { toast(e.message, true); }
  };
  $('#gst').onclick = () => guardar({ stock: $('#st').value, nota: $('#stnota').value }, 'Stock guardado');
  $('#st').onkeydown = (e) => { if (e.key === 'Enter') $('#gst').click(); };
  $('#web').onchange = (e) => guardar({ publicado_web: e.target.checked }, e.target.checked ? 'Publicado en la web' : 'Quitado de la web');
  if ($('#mlpub')) $('#mlpub').onclick = async () => { const r = await api('/api/ml/' + id, { method: 'POST' }); toast(r.aviso); refrescar(id); };
  if ($('#mlquitar')) $('#mlquitar').onclick = async () => { await api('/api/ml/' + id, { method: 'DELETE' }); toast('Quitado de ML (simulado)'); refrescar(id); };
  $('#mlvender').onclick = async () => {
    try { const r = await api('/api/pedidos', { method: 'POST', body: { canal: 'ml', items: [{ id, cantidad: 1 }] } }); toast(`Venta ML simulada #${r.pedido}: ${pesos(r.total)}`); refrescar(id); } catch (e) { toast(e.message, true); }
  };
}

// Desglose de una venta por Discogs (mismas cuentas que src/discogs.js)
const DESTINOS_TXT = { usa: 'EE. UU.', europa: 'Europa' };
const PAQUETES_TXT = { chico: 'CD, casete o DVD (hasta 500 g)', grande: 'LP o libro (hasta 1 kg)' };
function calcLocal(precio, cfg, neto, paquete = 'chico', destino = 'usa') {
  const r2 = (v) => Math.round(v * 100) / 100, paso = cfg.redondeo > 0 ? cfg.redondeo : 0.01;
  const arriba = (v) => Math.round(Math.ceil(v / paso - 1e-9) * paso * 100) / 100;
  const pesosCorreo = cfg[`correo_${paquete}_${destino}`], correo = r2(pesosCorreo / cfg.tipo_cambio);
  const envio = arriba(correo / (1 - (cfg.discogs_pct + cfg.paypal_pct) / 100));
  const total = r2(precio + envio), comDiscogs = r2(total * cfg.discogs_pct / 100), comPaypal = r2(total * cfg.paypal_pct / 100), comDev = r2(precio * cfg.desarrollador_pct / 100);
  return { manual: true, neto, precio, envio, total, comDiscogs, comPaypal, comDev, correo, correo_pesos: pesosCorreo,
    paquete_txt: PAQUETES_TXT[paquete], destino_txt: DESTINOS_TXT[destino], queda: r2(total - comDiscogs - comPaypal - comDev - correo) };
}
function desgloseHtml(c, cfg) {
  if (!c) return '<p class="note">Cargá cuánto querés recibir limpio y el sistema calcula el precio a publicar en Discogs.</p>';
  return `<table class="desglose">
    <tr class="dest"><td>Precio a publicar en Discogs${c.manual ? ' (a mano)' : ''}</td><td class="num">${usd(c.precio)}</td></tr>
    <tr class="dest"><td>Envío a cobrar (internacional)</td><td class="num">${usd(c.envio)}</td></tr>
    <tr><td>El comprador paga</td><td class="num">${usd(c.total)}</td></tr>
    <tr><td>− Comisión Discogs (${cfg.discogs_pct}%)</td><td class="num">${usd(c.comDiscogs)}</td></tr>
    <tr><td>− Cobro PayPal (${cfg.paypal_pct}%)</td><td class="num">${usd(c.comPaypal)}</td></tr>
    ${cfg.ver_comisiones ? `<tr><td>− Comisión del desarrollador (${cfg.desarrollador_pct}% del disco)</td><td class="num">${usd(c.comDev)}</td></tr>` : ''}
    <tr><td>− Correo${c.destino_txt ? ` a ${c.destino_txt}` : ''}${c.correo_pesos ? ` ($ ${entero(c.correo_pesos)} al cambio de ${entero(cfg.tipo_cambio)})` : ''}</td><td class="num">${usd(c.correo)}</td></tr>
    <tr class="total"><td>Te queda limpio</td><td class="num">${usd(c.queda)}</td></tr>
  </table>`;
}

function refrescar(id) {
  const enfocado = document.activeElement && document.activeElement.id;
  abrirFicha(id).then(() => { if (enfocado && $('#' + enfocado)) $('#' + enfocado).focus(); });
  buscar(true); cargarMeta();
}
// Tapas "para revisar": aprobar o sacar, y pasar enseguida al disco que sigue en la lista
let revisando = false;
async function revisarTapa(id, ok) {
  if (revisando) return;
  revisando = true;
  try {
    const filas = filasLista(), i = filas.findIndex((tr) => Number(tr.dataset.id) === id);
    const sigue = i >= 0 && filas[i + 1] ? Number(filas[i + 1].dataset.id) : null;
    await api(`/api/tapas/${id}/revision`, { method: 'POST', body: { ok } });
    toast(ok ? 'Tapa aprobada' : 'Tapa sacada: no vuelve a aparecer');
    await buscar(true); cargarMeta(); estadoTapas();
    if (sigue && filasLista().some((tr) => Number(tr.dataset.id) === sigue)) {
      estado.cursor = filasLista().findIndex((tr) => Number(tr.dataset.id) === sigue); marcarCursor(false);
      await abrirFicha(sigue);
    } else if (ok) await abrirFicha(id); else cerrarFicha();
  } catch (e) { toast(e.message, true); }
  finally { revisando = false; }
}
function fichaAbierta() { return $('#drawer').classList.contains('open'); }
function cerrarFicha() {
  $('#drawer').classList.remove('open'); estado.sel = null;
  document.querySelectorAll('#filas tr.sel').forEach((tr) => tr.classList.remove('sel'));
  $('#q').focus();
}

// Listas de precios
async function buscarPrecios() {
  const d = await api('/api/codigos-precio?q=' + encodeURIComponent($('#qp').value));
  $('#filasp').innerHTML = d.map((c) => `<tr data-cod="${esc(c.cod_precio)}">
    <td>${esc(c.cod_precio)}</td><td class="num">${entero(c.articulos)}</td><td class="num muted">${pesos(c.costo)}</td>
    <td class="num"><input type="number" step="0.01" value="${c.publico ?? ''}" data-l="1" style="width:110px"></td>
    <td class="num"><input type="number" step="0.01" value="${c.mayorista ?? ''}" data-l="2" style="width:110px"></td></tr>`).join('');
}
$('#filasp').addEventListener('change', async (e) => {
  const inp = e.target, cod = inp.closest('tr').dataset.cod;
  if (inp.value === '') return;
  try { await api('/api/precios', { method: 'PUT', body: { cod_precio: cod, lista: inp.dataset.l, precio: inp.value } }); toast(`«${cod}» actualizado`); } catch (er) { toast(er.message, true); }
});
$('#filasp').addEventListener('click', (e) => e.stopPropagation());

async function cargarPedidos() {
  const d = await api('/api/pedidos');
  const CANAL = { ml: ['ml', 'Mercado Libre'], web: ['ok', 'Web'], discogs: ['dg', 'Discogs'] };
  $('#filaspe').innerHTML = d.map((p) => `<tr><td>${p.id}</td><td>${esc(p.fecha)}</td><td><span class="tag ${(CANAL[p.canal] || [])[0] || ''}">${(CANAL[p.canal] || [])[1] || esc(p.canal)}</span></td>
    <td class="wrap">${p.detalle.map((i) => `${i.cantidad} × ${esc(i.descripcion)}`).join('<br>')}</td><td class="num">${p.moneda === 'USD' ? usd(p.total) : pesos(p.total)}</td></tr>`).join('')
    || '<tr><td colspan="5" class="muted">Todavía no hay ventas.</td></tr>';
  const verCom = (await api('/api/discogs/config')).ver_comisiones;
  document.querySelector('#v-pedidos .comisiones').hidden = !verCom;
  if (!verCom) return;
  const com = await api('/api/comisiones');
  $('#filascom').innerHTML = com.map((c) => `<tr><td>${esc(c.mes)}</td><td class="num">${c.ventas}</td><td class="num">${c.comision_ars != null ? pesos(c.comision_ars) : '—'}</td>
    <td class="num">${c.comision_usd != null ? usd(c.comision_usd) : '—'}</td><td><button class="btn verde chico" data-mes="${esc(c.mes)}">PDF del mes</button></td></tr>`).join('')
    || `<tr><td colspan="5" class="muted">Todavía no hay ventas con comisión. <button class="btn chico" data-mes="${new Date().toISOString().slice(0, 7)}">PDF de este mes</button></td></tr>`;
}

$('#filascom').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-mes]');
  if (b) window.open('/api/comisiones.pdf?mes=' + b.dataset.mes, '_blank', 'width=1000,height=800');
});

// ---------- Movimientos de stock ----------
const NOMBRE_MOV = { venta_chalten: 'factura Canta Claro', remito_chalten: 'remito Canta Claro', ingreso_chalten: 'ingreso Canta Claro', mov_chalten: 'mov. Canta Claro',
  stock_chalten: 'stock Canta Claro', venta_web: 'venta web', venta_ml: 'venta ML', venta_discogs: 'venta Discogs' };
const fechaMov = (f) => (f ? String(f).slice(0, 10).split('-').reverse().join('/') : '—');
// Una sola lista con todos los movimientos, sin páginas. La barra de la derecha representa la lista entera:
// en pantalla se dibujan solo las filas que se ven (más un margen) y se van pidiendo de a tandas al moverse.
const mov = { total: 0, articulo: null, tandas: new Map(), pidiendo: new Set() };
const MOV_TANDA = 200, MOV_MARGEN = 15;
const MOV_ALTO = 34; // alto de cada fila en pixeles (el mismo que en styles.css, #v-movimientos tbody tr.fila)
function paramsMov() {
  const p = new URLSearchParams({ desde: $('#mv-desde').value, hasta: $('#mv-hasta').value, tipo: $('#mv-tipo').value, origen: $('#mv-origen').value, orden: $('#mv-orden').value, q: $('#mv-q').value });
  if (mov.articulo) p.set('articulo', mov.articulo.id);
  for (const [k, v] of [...p]) if (!v) p.delete(k);
  return p;
}
const tablaMov = () => $('#v-movimientos .tablewrap');
const traerMovs = (tanda) => { const p = paramsMov(); p.set('offset', tanda * MOV_TANDA); p.set('limite', MOV_TANDA); return api('/api/movimientos?' + p); };

function filaMov(m) {
  if (!m) return '<tr class="fila"><td colspan="9" class="muted">Cargando…</td></tr>';
  const nota = String(m.nota || '').replace(/^CHALTEN /, '').replace(/CHALTEN/g, 'Canta Claro').replace(/ · \$.*$/, '');
  return `<tr class="fila" data-art="${m.articulo_id}">
    <td>${fechaMov(m.fecha)}</td><td>${esc(NOMBRE_MOV[m.tipo] || m.tipo)}</td><td><span class="tag">${esc(m.tipo_art)}</span></td><td><div>${esc(m.sello_nro)}</div></td>
    <td><div>${esc(m.artista)}</div></td><td><div>${esc(m.titulo)}</div></td>
    <td class="num">${m.cantidad > 0 && !['recuento', 'stock_chalten'].includes(m.tipo) ? '+' : ''}${m.cantidad}</td>
    <td class="num">${m.importe != null ? pesos(m.importe) : ''}</td><td class="muted"><div>${esc(nota)}</div></td></tr>`;
}

let movN = 0;
async function buscarMovs() {
  const n = ++movN;
  mov.tandas.clear(); mov.pidiendo.clear(); mov.total = 0;
  $('#mv-info').textContent = 'Buscando…';
  let d;
  try { d = await traerMovs(0); } catch (e) { if (n === movN) { $('#mv-info').textContent = ''; toast(e.message, true); } return; }
  if (n !== movN) return; // llegó una búsqueda más nueva mientras tanto
  mov.total = d.total; mov.tandas.set(0, d.filas);
  const t = d.totales;
  $('#mv-stats').innerHTML = [[entero(t.n), 'movimientos'], [entero(t.vendidas), 'u. vendidas (factura)'], [entero(t.entradas), 'u. entradas'], [pesos(t.importe), 'importe ventas'],
    [t.primera ? fechaMov(t.primera) + ' a ' + fechaMov(t.ultima) : '—', 'fechas']].map(([b, s]) => `<div class="stat"><b>${b}</b><small>${s}</small></div>`).join('');
  tablaMov().scrollTop = 0;
  dibujarMovs();
}

// Medidas de la lista. Los navegadores no pasan de unos 33 millones de pixeles de alto: si con el zoom se llegara
// a ese tope, la barra se achica (escala < 1) pero se sigue llegando a la última fila.
function medidasMov() {
  const tw = tablaMov();
  const visible = Math.max(MOV_ALTO, tw.clientHeight - $('#v-movimientos thead').offsetHeight);
  const real = mov.total * MOV_ALTO, alto = Math.min(real, Math.floor(30e6 / Math.max(1, window.devicePixelRatio || 1)));
  return { tw, visible, real, alto, escala: real > visible && alto > visible ? (alto - visible) / (real - visible) : 1 };
}
function dibujarMovs() {
  if (!mov.total) {
    if (mov.tandas.size) { $('#mv-filas').innerHTML = '<tr><td colspan="9" class="muted">No hay movimientos con esos filtros.</td></tr>'; $('#mv-info').textContent = 'Sin resultados'; }
    return;
  }
  const { tw, visible, alto, escala } = medidasMov();
  const arriba = tw.scrollTop / escala; // pixeles de lista que quedaron arriba
  const primera = Math.min(mov.total - 1, Math.floor(arriba / MOV_ALTO)), ultima = Math.min(mov.total, Math.ceil((arriba + visible) / MOV_ALTO));
  const ini = Math.max(0, primera - MOV_MARGEN), fin = Math.min(mov.total, ultima + MOV_MARGEN);
  let html = '';
  for (let i = ini; i < fin; i++) html += filaMov(mov.tandas.get(Math.floor(i / MOV_TANDA))?.[i % MOV_TANDA]);
  const antes = Math.max(0, tw.scrollTop - (arriba - ini * MOV_ALTO)), despues = Math.max(0, alto - antes - (fin - ini) * MOV_ALTO);
  const hueco = (h) => `<tr class="hueco"><td colspan="9" style="height:${h}px"></td></tr>`;
  $('#mv-filas').innerHTML = hueco(antes) + html + hueco(despues);
  $('#mv-info').textContent = `Movimientos ${entero(primera + 1)} a ${entero(ultima)} de ${entero(mov.total)}`;
  pedirMovs(Math.floor(ini / MOV_TANDA), Math.floor((fin - 1) / MOV_TANDA));
}

// Pide las tandas que faltan para lo que se está viendo. Espera un instante: si se está arrastrando la barra, no pide todo lo que pasa.
let movEspera;
function pedirMovs(desde, hasta) {
  clearTimeout(movEspera);
  const faltan = [];
  for (let t = desde; t <= hasta; t++) if (!mov.tandas.has(t)) faltan.push(t);
  if (!faltan.length) return;
  movEspera = setTimeout(() => {
    const n = movN;
    for (const t of faltan) {
      if (mov.pidiendo.has(t)) continue;
      mov.pidiendo.add(t);
      traerMovs(t).then((d) => {
        if (n !== movN) return;
        if (d.total !== mov.total) return buscarMovs(); // entró un movimiento nuevo: la lista cambió
        mov.tandas.set(t, d.filas);
        if (mov.tandas.size > 30) mov.tandas.delete(mov.tandas.keys().next().value); // no acumular en memoria
        mov.pidiendo.delete(t);
        dibujarMovs();
      }).catch((e) => { if (n === movN) { mov.pidiendo.delete(t); toast(e.message, true); } });
    }
  }, 60);
}
let movCuadro = 0;
const redibujarMovs = () => { if (!movCuadro) movCuadro = requestAnimationFrame(() => { movCuadro = 0; if (!$('#v-movimientos').hidden) dibujarMovs(); }); };
tablaMov().addEventListener('scroll', redibujarMovs);
window.addEventListener('resize', redibujarMovs);

/** Mueve la lista: cantidad de filas (+/-), 'pantalla' / '-pantalla', 'inicio' o 'fin' */
function moverMovs(cuanto) {
  const { tw, visible, escala } = medidasMov();
  if (cuanto === 'inicio') tw.scrollTop = 0;
  else if (cuanto === 'fin') tw.scrollTop = tw.scrollHeight;
  else {
    const pantalla = Math.max(1, Math.floor(visible / MOV_ALTO) - 1); // queda una fila de la pantalla anterior como referencia
    const filas = cuanto === 'pantalla' ? pantalla : cuanto === '-pantalla' ? -pantalla : cuanto;
    tw.scrollTop += filas * MOV_ALTO * escala;
  }
}
function movFiltroArticulo(a) {
  mov.articulo = a ? { id: a.id, texto: `${a.artista} - ${a.titulo}` } : null;
  $('#mv-art').hidden = !a;
  $('#mv-art').textContent = a ? 'Artículo: ' + mov.articulo.texto + '  ✕' : '';
}
$('#mv-art').onclick = () => { movFiltroArticulo(null); buscarMovs(); };
function verMovimientosDe(a) {
  if (fichaAbierta()) cerrarFicha();
  movFiltroArticulo(a);
  $('#mv-q').value = '';
  irA('movimientos');
}
const nuevaMov = () => buscarMovs();
$('#mv-q').addEventListener('input', debounce(nuevaMov));
['mv-desde', 'mv-hasta', 'mv-tipo', 'mv-origen', 'mv-orden'].forEach((id) => $('#' + id).addEventListener('change', nuevaMov));
function movPdf() {
  window.open('/api/movimientos.pdf?' + paramsMov(), '_blank', 'width=1000,height=800');
  toast('Generando el PDF… queda una copia en Documentos › Canta Claro - Listados');
}
$('#mv-pdf').onclick = movPdf;
$('#mv-filas').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-art]');
  if (tr) abrirFicha(Number(tr.dataset.art));
});

// Navegación
function irA(vista) {
  document.querySelectorAll('header nav button').forEach((x) => x.classList.toggle('on', x.dataset.vista === vista));
  for (const v of ['catalogo', 'precios', 'pedidos', 'movimientos']) $('#v-' + v).hidden = v !== vista;
  if (vista === 'precios') buscarPrecios();
  if (vista === 'pedidos') cargarPedidos();
  if (vista === 'movimientos') { buscarMovs(); setTimeout(() => $('#mv-q').focus(), 30); }
  if (vista === 'catalogo') $('#q').focus();
  if (typeof teclasSegunPantalla === 'function') teclasSegunPantalla();
}
document.querySelectorAll('header nav button[data-vista]').forEach((b) => b.onclick = () => irA(b.dataset.vista));

const nueva = () => buscar();
$('#q').addEventListener('input', debounce(nueva));
['tipo', 'genero', 'stock', 'extra', 'orden'].forEach((id) => $('#' + id).addEventListener('change', nueva));
$('#filas').addEventListener('click', (e) => {
  const tr = e.target.closest('tr[data-id]');
  if (!tr) return;
  estado.cursor = filasLista().indexOf(tr); marcarCursor(false);
  abrirFicha(Number(tr.dataset.id));
});
$('#qp').addEventListener('input', debounce(buscarPrecios));

// Cómo va la búsqueda automática de tapas (se hace sola mientras el programa está abierto)
async function estadoTapas() {
  try {
    const t = await api('/api/tapas/estado');
    // Solo los discos con stock: son los únicos que se buscan
    const faltan = (t.pendientes || 0) + (t.pendientes_flojo || 0);
    $('#tapas-estado').textContent = `Discos con stock: ${entero(t.con_foto)} con tapa` +
      (t.para_revisar ? ` (${entero(t.para_revisar)} para revisar)` : '') + ` · ${entero(t.con_contratapa)} con contratapa` +
      (t.activo && faltan ? ` · buscando ${t.pendientes ? '' : 'de nuevo, menos estricto, '}(quedan ${entero(faltan)})${!t.error ? '' : t.sin_internet ? ' · no hay internet, sigue sola cuando vuelva' : ' · un sitio de fotos no contestó, reintenta sola'}` : '') +
      (t.no_encontradas ? ` · ${entero(t.no_encontradas)} sin encontrar` : '') +
      (t.packs ? ` · ${entero(t.packs)} packs para sacar foto` : '') +
      (t.discogs === 'mala' ? ' · la clave de Discogs no anda (F8)' : t.discogs === 'falta' ? ' · falta la clave de Discogs (F8)' : '');
  } catch {}
}
estadoTapas();
setInterval(estadoTapas, 60 * 1000);

cargarMeta();
buscar();

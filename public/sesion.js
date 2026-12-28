// Quién está usando el programa y qué puede hacer, usuarios, y las copias en el Drive de Canta Claro ("Traer base de...").
// Los permisos los controla el servidor; acá solo se esconde lo que ese usuario no puede usar (clase solo-admin).
let SESION = { rol: 'admin' };
const fechaCopia = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)} a las ${s.slice(11, 16).replace('.', ':')}` : '');
function soloMirar() {
  if (SESION.rol !== 'mirar') return false;
  toast('Esta base es solo para mirar: acá no se cambia nada', true);
  return true;
}
(async () => {
  SESION = await api('/api/sesion');
  document.body.classList.add('rol-' + SESION.rol);
  if (SESION.usuario) {
    const b = $('#btn-usuario');
    b.hidden = false; b.textContent = '👤 ' + SESION.usuario; b.title = 'Salir o cambiar contraseñas';
    b.onclick = modalUsuario;
  }
  const l = SESION.licencia;
  if (l?.avisar) {
    const f = l.vence.split('-').reverse().join('/');
    $('#licencia').hidden = false;
    $('#licencia').classList.toggle('vencida', l.vencida);
    $('#licencia').innerHTML = l.vencida
      ? `<b>La licencia venció el ${f}.</b> Se puede consultar todo, pero no hacer cambios. Tus datos están guardados. Para renovarla, avisale a quien te instaló el programa.`
      : `<b>La licencia vence ${l.dias === 0 ? 'hoy' : l.dias === 1 ? 'mañana' : `en ${l.dias} días`} (${f}).</b> Para renovarla, avisale a quien te instaló el programa.`;
  }
  if (SESION.solo_ver) {
    document.title = 'Base de ' + SESION.solo_ver;
    $('#solo-ver').hidden = false;
    $('#solo-ver').innerHTML = `BASE DE <b>${esc(SESION.solo_ver.toUpperCase())}</b> · copia del ${esc(fechaCopia(SESION.copia_del))} · solo para mirar`;
  } else if (SESION.rol === 'admin') botonTraer();
})().catch((e) => console.error(e));

// ---------- usuario ----------
async function modalUsuario() {
  const cerrar = '<button class="btn" data-salir>Salir (cambiar de usuario)</button><button class="btn" data-cerrar>Cerrar (Esc)</button>';
  const salir = () => { $('#modal-caja [data-salir]').onclick = async () => { await api('/api/salir', { method: 'POST' }); location.reload(); }; };
  if (SESION.rol !== 'admin') {
    abrirModal(`<h2>Usuario ${esc(SESION.usuario)}</h2><p style="font-size:16px">Podés consultar todo, y crear y modificar artículos, stock, precios y tapas.</p>
      <p class="note">La contraseña la cambia el usuario admin.</p><div class="acciones">${cerrar}</div>`, cerrarModal);
    return salir();
  }
  const lista = await api('/api/usuarios');
  abrirModal(`<h2>Usuarios</h2>
    <p class="note">Hay: ${lista.map((u) => `<b>${esc(u.nombre)}</b> (${u.rol === 'admin' ? 'puede todo' : 'artículos, stock, precios y tapas'})`).join(' · ')}</p>
    <form class="form-dos" onsubmit="return false">
      <label>Usuario</label><div><input name="nombre" list="dl-usuarios" autocomplete="off" placeholder="uno de los de arriba, o uno nuevo"><datalist id="dl-usuarios">${lista.map((u) => `<option value="${esc(u.nombre)}">`).join('')}</datalist></div>
      <label>Contraseña nueva</label><input name="clave" type="password" autocomplete="new-password">
      <label>Otra vez</label><input name="clave2" type="password" autocomplete="new-password">
    </form>
    <p class="note">Si el usuario no existe, se crea: va a poder cargar artículos, stock, precios y tapas.</p>
    <div class="acciones">${lista.filter((u) => u.rol !== 'admin').map((u) => `<button class="btn" data-borrar="${esc(u.nombre)}">Borrar ${esc(u.nombre)}</button>`).join('')}${cerrar}<button class="btn primary" data-guardar>Guardar (F10)</button></div>`, async () => {
    const f = $('#modal-caja form');
    if (f.clave.value !== f.clave2.value) return toast('Las dos contraseñas no son iguales', true);
    try { await api('/api/usuarios', { method: 'PUT', body: { nombre: f.nombre.value, clave: f.clave.value } }); toast('Contraseña guardada'); cerrarModal(); } catch (e) { toast(e.message, true); }
  });
  salir();
  $('#modal-caja').querySelectorAll('[data-borrar]').forEach((b) => { b.onclick = async () => {
    if (!b.dataset.seguro) { b.dataset.seguro = 1; b.textContent = `¿Seguro? Borrar ${b.dataset.borrar}`; return; }
    try { await api('/api/usuarios', { method: 'DELETE', body: { nombre: b.dataset.borrar } }); toast('Usuario borrado'); modalUsuario(); } catch (e) { toast(e.message, true); }
  }; });
}

// ---------- Traer base de... ----------
const aviso = (titulo, texto, botones = '<button class="btn primary" data-cerrar>Aceptar (Esc)</button>') => {
  abrirModal(`<h2>${titulo}</h2><p style="font-size:16px">${texto}</p><div class="acciones">${botones}</div>`, cerrarModal);
  setTimeout(() => $('#modal-caja .acciones .primary')?.focus(), 50);
};
async function botonTraer() {
  const d = await api('/api/drive').catch(() => null);
  // La compu que manda sus copias no lo muestra; la instalada, solo si ya hay algo para traer
  const bases = d && !d.emisor ? d.bases.filter((b) => b.ultima || !SESION.instalada) : [];
  if (!bases.length) return;
  const b = $('#btn-traer');
  b.hidden = false;
  b.textContent = bases.length === 1 ? `📥 Traer base de ${bases[0].nombre}` : '📥 Traer base de…';
  b.title = 'Abre aparte la última copia que llegó al Drive, sin tocar los datos de esta computadora';
  b.onclick = () => {
    if (bases.length === 1) return traerBase(bases[0].nombre);
    aviso('Traer base de…', '¿Cuál querés ver?', bases.map((x) => `<button class="btn primary" data-base="${esc(x.nombre)}">${esc(x.nombre)}</button>`).join('') + '<button class="btn" data-cerrar>Cancelar (Esc)</button>');
    $('#modal-caja').querySelectorAll('[data-base]').forEach((x) => { x.onclick = () => traerBase(x.dataset.base); });
  };
}
async function traerBase(nombre) {
  aviso(`Traer base de ${esc(nombre)}`, 'Buscando la última copia en el Drive… puede tardar un minuto.', '');
  try {
    const r = await api('/api/drive/traer', { method: 'POST', body: { nombre } });
    aviso(`✔ Base de ${esc(nombre)}`, `Es la copia del <b>${esc(fechaCopia(r.sello))}</b>, con ${entero(r.articulos)} artículos.<br><br>Se abre en otra ventana, solo para mirar. Tus datos no se tocan.`,
      '<button class="btn" data-cerrar>Cancelar (Esc)</button><button class="btn primary" data-abrir>Abrir (Enter)</button>');
    $('#modal-caja [data-abrir]').onclick = () => { window.open(r.url, '_blank', 'width=1280,height=800'); cerrarModal(); };
  } catch (e) { aviso('⚠ No se pudo traer', esc(e.message)); }
}

// ---------- F9: mandar las copias de esta computadora al Drive (se activa una sola vez, en la compu del negocio) ----------
async function opcionesDrive() {
  if (SESION.rol !== 'admin' || !SESION.instalada) return;
  const d = await api('/api/drive').catch(() => null), caja = $('#copia-drive');
  if (!d || !caja) return;
  if (d.emisor) {
    caja.innerHTML = `<h3>Copias en el Drive</h3><p class="note">Esta computadora manda sus copias como base de <b>${esc(d.emisor.nombre)}</b>. ${d.emisor.enviada ? `La última que salió es la del ${esc(fechaCopia(d.emisor.enviada))}.` : 'Todavía no salió ninguna.'}
      ${d.emisor.error ? `<br><b class="revisar">Falta mandar: ${esc(d.emisor.error)}</b>` : ''}</p><button class="btn" data-parar>Dejar de mandar</button>`;
    caja.querySelector('[data-parar]').onclick = async () => { try { await api('/api/drive/desactivar', { method: 'POST' }); opcionesDrive(); } catch (e) { toast(e.message, true); } };
  } else if (!d.carpeta) {
    caja.innerHTML = '<h3>Copias en el Drive</h3><p class="note">En esta computadora no está el Drive de Canta Claro. Para mandar las copias ahí, instalá Google Drive, entrá con la cuenta de Canta Claro y volvé a apretar <kbd>F9</kbd>.</p>';
  } else {
    caja.innerHTML = `<h3>Copias en el Drive</h3><p class="note">Se activa solo en la computadora que usa el negocio. Desde ahí, cada copia se manda también al Drive de Canta Claro.</p>
      ${d.bases.map((b) => `<button class="btn" data-activar="${esc(b.nombre)}">Esta es la computadora de ${esc(b.nombre)}</button>`).join(' ')}`;
    caja.querySelectorAll('[data-activar]').forEach((b) => { b.onclick = async () => {
      b.disabled = true;
      try {
        const r = await api('/api/drive/activar', { method: 'POST', body: { nombre: b.dataset.activar, reemplazar: !!b.dataset.seguro } });
        if (r.ocupada) { b.disabled = false; b.dataset.seguro = 1; b.textContent = `Ahora las manda ${r.ocupada}. Tocá de nuevo para que las mande esta`; return; }
        toast('Listo: la copia ya está saliendo para el Drive'); $('#btn-traer').hidden = true; opcionesDrive();
      } catch (e) { toast(e.message, true); b.disabled = false; }
    }; });
  }
}

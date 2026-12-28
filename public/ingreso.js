// Pantalla de ingreso, y la de la primera vez (crear las contraseñas). Todo con teclado: Enter pasa al casillero siguiente.
const f = $('#ingreso');
const decir = (t) => { $('#error').textContent = t || ''; };
const recordado = () => { try { return localStorage.getItem('usuario') || ''; } catch { return ''; } };

async function pantalla() {
  const d = await api('/api/ingreso');
  if (d.primera) {
    f.innerHTML = `<h1>Canta Claro</h1><h2>Primera vez: crear las contraseñas</h2>
      <p class="note">Las elige y las anota quien instala el programa. Quedan solo en esta computadora.</p>
      <fieldset><legend>Usuario <b>admin</b> (puede hacer todo)</legend>
        <label>Contraseña</label><input name="clave" type="password" autocomplete="new-password">
        <label>Otra vez</label><input name="clave2" type="password" autocomplete="new-password"></fieldset>
      <fieldset><legend>Usuario del negocio (artículos, stock, precios y tapas)</legend>
        <label>Usuario</label><input name="otro" value="${esc(d.sugerido)}" placeholder="su nombre, sin espacios">
        <label>Contraseña</label><input name="claveOtro" type="password" autocomplete="new-password">
        <label>Otra vez</label><input name="claveOtro2" type="password" autocomplete="new-password"></fieldset>
      <p id="error" class="error" role="alert"></p><button class="btn primary">Guardar y entrar</button>`;
  } else {
    const antes = recordado();
    f.innerHTML = `<h1>Canta Claro</h1>
      <label>Usuario</label><select name="usuario">${d.usuarios.map((u) => `<option ${u === antes ? 'selected' : ''}>${esc(u)}</option>`).join('')}</select>
      <label>Contraseña</label><input name="clave" type="password" autocomplete="off">
      <p id="error" class="error" role="alert"></p><button class="btn primary">Entrar (Enter)</button>`;
  }
  f.clave.focus();
}

f.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.target.tagName === 'BUTTON') return;
  e.preventDefault();
  const cs = [...f.querySelectorAll('input, select')], sig = cs[cs.indexOf(e.target) + 1];
  if (sig) { sig.focus(); sig.select?.(); } else f.requestSubmit();
});
f.addEventListener('submit', async (e) => {
  e.preventDefault();
  decir('');
  const b = f.querySelector('button'), d = Object.fromEntries(new FormData(f));
  if ('clave2' in d) {
    if (d.clave !== d.clave2) { decir('Las dos contraseñas de admin no son iguales'); return f.clave.focus(); }
    if (d.claveOtro !== d.claveOtro2) { decir('Las dos contraseñas del usuario del negocio no son iguales'); return f.claveOtro.focus(); }
  }
  b.disabled = true;
  try {
    await api('clave2' in d ? '/api/primera-vez' : '/api/ingresar', { method: 'POST', body: d });
    try { localStorage.setItem('usuario', d.usuario || 'admin'); } catch {}
    location.reload();
  } catch (er) { decir(er.message); b.disabled = false; if (!('clave2' in d)) { f.clave.value = ''; f.clave.focus(); } }
});
pantalla().catch((e) => { f.innerHTML = `<h1>Canta Claro</h1><p class="error">${esc(e.message)}</p>`; });

// Utilidades compartidas entre administración y tienda

// Avisa al sistema que esta ventana sigue abierta (al cerrarse la última, el sistema se apaga solo y guarda la copia)
try { new EventSource('/api/vivo'); } catch {}
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pesos = (n) => (n == null ? '—' : '$ ' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const usd = (n) => (n == null ? '—' : 'US$ ' + Number(n).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const entero = (n) => Number(n || 0).toLocaleString('es-AR');

async function api(url, opts = {}) {
  const r = await fetch(url, {
    ...opts,
    headers: { 'Content-Type': 'application/json' },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (r.status === 401 && !['/api/ingresar', '/api/primera-vez'].includes(url)) { location.reload(); return new Promise(() => {}); } // se cerró la sesión
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Error ' + r.status);
  return data;
}

let toastT;
function toast(msg, err) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.className = 'toast'), 3200);
}

function debounce(fn, ms = 250) {
  let t;
  return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}

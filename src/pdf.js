// Generador de PDF mínimo para listados (texto en tabla), sin librerías externas.
// Usa las fuentes estándar Helvetica / Helvetica-Bold (no hace falta incrustarlas).
const zlib = require('zlib');

// Anchos de Helvetica (1/1000 em) para ASCII 32..126
const W = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const ancho = (s, size, bold) => {
  let w = 0;
  for (const ch of s) { const c = ch.charCodeAt(0); w += (c >= 32 && c <= 126 ? W[c - 32] : 640); }
  return (w * size * (bold ? 1.05 : 1)) / 1000;
};
// Recorta el texto para que entre en el ancho de la columna
function recortar(s, max, size, bold) {
  s = String(s ?? '');
  const k = (size * (bold ? 1.05 : 1)) / 1000, lim = max - 1000 * k; // reservamos lugar para "…"
  let w = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    w += (c >= 32 && c <= 126 ? W[c - 32] : 640) * k;
    if (w > max) { // no entra: cortamos donde todavía cabe con los puntos suspensivos
      let j = i, ww = w;
      while (j > 0 && ww > lim) { j--; const cc = s.charCodeAt(j); ww -= (cc >= 32 && cc <= 126 ? W[cc - 32] : 640) * k; }
      return s.slice(0, j).trimEnd() + '…';
    }
  }
  return s;
}
// Texto a bytes WinAnsi escapado para PDF
const CP1252 = { '…': '\x85', '—': '\x97', '–': '\x96', '€': '\x80', '‘': '\x91', '’': '\x92', '“': '\x93', '”': '\x94' };
const txt = (s) => String(s).replace(/[…—–€‘’“”]/g, (c) => CP1252[c])
  .replace(/[^\x20-\xFF]/g, '?').replace(/[\\()]/g, (c) => '\\' + c);

/**
 * columnas: [{ titulo, ancho, campo, derecha, formato }]
 * filas: array de objetos; grupo(f) opcional devuelve el título de grupo (con repetirGrupo se repite al pasar de página)
 * Una fila con _total (1 = compañía, 2 = tipo, 3 = general) es un renglón de total, en negrita:
 *   si tiene etiqueta, va como texto (etiqueta a la izquierda, detalle a la derecha); si no, usa las columnas.
 */
function listadoPdf({ titulo, subtitulo, pie, columnas, filas, grupo, repetirGrupo }) {
  const PW = 595.28, PH = 841.89, M = 28, SIZE = 7.2, LH = 9.6;
  const totalAncho = columnas.reduce((s, c) => s + c.ancho, 0);
  const escala = (PW - 2 * M) / totalAncho;
  let x = M; for (const c of columnas) { c.x = x; c.w = c.ancho * escala; x += c.w; }

  const paginas = [];
  let ops = null, y = 0;
  const nuevaPagina = () => {
    ops = []; paginas.push(ops);
    y = PH - M;
    ops.push(`BT /F2 12 Tf 1 0 0 1 ${M} ${y - 10} Tm (${txt(titulo)}) Tj ET`);
    ops.push(`BT /F1 7.5 Tf 0.3 g 1 0 0 1 ${M} ${y - 21} Tm (${txt(recortar(subtitulo, PW - 2 * M - 60, 7.5))}) Tj 0 g ET`);
    y -= 34;
    ops.push(`BT /F2 ${SIZE} Tf`);
    for (const c of columnas) {
      const t = c.titulo.toUpperCase(), tx = c.derecha ? c.x + c.w - 3 - ancho(t, SIZE, true) : c.x + 2;
      ops.push(`1 0 0 1 ${tx.toFixed(2)} ${y} Tm (${txt(t)}) Tj`);
    }
    ops.push('ET');
    ops.push(`0.8 w ${M} ${y - 3} m ${PW - M} ${y - 3} l S`);
    y -= LH + 2;
  };
  nuevaPagina();
  let grupoActual;
  const tituloGrupo = (g) => {
    y -= 3;
    ops.push(`BT /F2 8.5 Tf 1 0 0 1 ${M} ${y} Tm (${txt(g)}) Tj ET`);
    ops.push(`0.4 w ${M} ${y - 2.5} m ${PW - M} ${y - 2.5} l S`);
    y -= LH + 1;
  };
  for (let i = 0; i < filas.length; i++) {
    const f = filas[i];
    if (f._total) {
      if (y < M + 14) nuevaPagina();
      ops.push(`${[0, 0.9, 0.8, 0.7][f._total]} g ${M} ${(y - 2.6).toFixed(2)} ${(PW - 2 * M).toFixed(2)} ${LH} re f 0 g`);
      ops.push(`BT /F2 ${SIZE} Tf`);
      const poner = (t, x) => ops.push(`1 0 0 1 ${x.toFixed(2)} ${y.toFixed(2)} Tm (${txt(t)}) Tj`);
      if (f.etiqueta) {
        const largo = ancho(f.detalle, SIZE, true);
        poner(recortar(f.etiqueta, PW - 2 * M - largo - 15, SIZE, true), M + 2);
        poner(f.detalle, PW - M - 3 - largo);
      } else {
        for (const c of columnas) {
          const v = recortar((c.formato ? c.formato(f[c.campo], f) : f[c.campo]) ?? '', c.w - 5, SIZE, true);
          if (v) poner(v, c.derecha ? c.x + c.w - 3 - ancho(v, SIZE, true) : c.x + 2);
        }
      }
      ops.push('ET');
      y -= LH + (f._total > 1 ? 5 : 1);
      continue;
    }
    if (grupo) {
      const g = grupo(f);
      if (g !== grupoActual) {
        if (y < M + 3 * LH) nuevaPagina();
        grupoActual = g;
        tituloGrupo(g);
      }
    }
    if (y < M + 14) { nuevaPagina(); if (grupo && repetirGrupo) tituloGrupo(grupoActual + ' (continúa)'); }
    if (i % 2) ops.push(`0.95 g ${M} ${(y - 2.6).toFixed(2)} ${(PW - 2 * M).toFixed(2)} ${LH} re f 0 g`);
    ops.push(`BT /F1 ${SIZE} Tf`);
    for (const c of columnas) {
      let v = c.formato ? c.formato(f[c.campo], f) : f[c.campo];
      v = recortar(v ?? '', c.w - 5, SIZE, c.negrita);
      if (!v) continue;
      const tx = c.derecha ? c.x + c.w - 3 - ancho(v, SIZE, c.negrita) : c.x + 2;
      ops.push(`${c.negrita ? `/F2 ${SIZE} Tf ` : ''}1 0 0 1 ${tx.toFixed(2)} ${y.toFixed(2)} Tm (${txt(v)}) Tj${c.negrita ? ` /F1 ${SIZE} Tf` : ''}`);
    }
    ops.push('ET');
    y -= LH;
  }
  // pie y número de página
  paginas.forEach((o, i) => {
    const np = `Página ${i + 1} de ${paginas.length}`;
    o.push(`BT /F1 7 Tf 0.3 g 1 0 0 1 ${(PW - M - ancho(np, 7)).toFixed(2)} ${M - 14} Tm (${txt(np)}) Tj ET`);
    if (pie) o.push(`BT /F1 7 Tf 0.3 g 1 0 0 1 ${M} ${M - 14} Tm (${txt(recortar(pie, PW - 2 * M - 80, 7))}) Tj ET`);
  });

  // ---- armado del archivo PDF ----
  const objs = [];
  const add = (b) => { objs.push(b); return objs.length; };
  const catalogo = add(null), raiz = add(null);
  const f1 = add(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>', 'latin1'));
  const f2 = add(Buffer.from('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>', 'latin1'));
  const kids = [];
  for (const o of paginas) {
    const data = zlib.deflateSync(Buffer.from(o.join('\n'), 'latin1'));
    const cont = add(Buffer.concat([Buffer.from(`<< /Length ${data.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), data, Buffer.from('\nendstream', 'latin1')]));
    kids.push(add(Buffer.from(`<< /Type /Page /Parent ${raiz} 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${cont} 0 R >>`, 'latin1')));
  }
  objs[catalogo - 1] = Buffer.from(`<< /Type /Catalog /Pages ${raiz} 0 R >>`, 'latin1');
  objs[raiz - 1] = Buffer.from(`<< /Type /Pages /Kids [${kids.map((k) => k + ' 0 R').join(' ')}] /Count ${kids.length} >>`, 'latin1');

  const partes = [Buffer.from('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n', 'latin1')];
  let pos = partes[0].length;
  const offsets = [];
  objs.forEach((b, i) => {
    offsets.push(pos);
    const head = Buffer.from(`${i + 1} 0 obj\n`, 'latin1'), tail = Buffer.from('\nendobj\n', 'latin1');
    partes.push(head, b, tail);
    pos += head.length + b.length + tail.length;
  });
  const xref = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('') +
    `trailer\n<< /Size ${objs.length + 1} /Root ${catalogo} 0 R >>\nstartxref\n${pos}\n%%EOF\n`;
  partes.push(Buffer.from(xref, 'latin1'));
  return { pdf: Buffer.concat(partes), paginas: paginas.length };
}

module.exports = { listadoPdf };

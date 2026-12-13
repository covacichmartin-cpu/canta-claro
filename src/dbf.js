// Lector mínimo de tablas .dbf (dBase III / Clipper). Solo lectura: nunca escribe el archivo.
const fs = require('fs');

// Tabla CP850 (DOS Latin-1) para los bytes 128..255
const CP850 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´­±‗¾¶§÷¸°¨·¹³²■ ';

function decode(buf) {
  let s = '';
  for (const c of buf) s += c < 128 ? String.fromCharCode(c) : CP850[c - 128];
  return s;
}

function readDbf(path) {
  const buf = fs.readFileSync(path); // lectura completa, el archivo original no se toca
  const count = buf.readUInt32LE(4);
  const headerLen = buf.readUInt16LE(8);
  const recLen = buf.readUInt16LE(10);
  const fields = [];
  let off = 1;
  for (let p = 32; buf[p] !== 0x0d; p += 32) {
    const name = buf.slice(p, p + 11).toString('latin1').replace(/\0.*$/, '');
    fields.push({ name, type: String.fromCharCode(buf[p + 11]), len: buf[p + 16], dec: buf[p + 17], off });
    off += buf[p + 16];
  }
  const rows = [];
  let deleted = 0;
  for (let i = 0; i < count; i++) {
    const start = headerLen + i * recLen;
    if (start + recLen > buf.length) break;
    const rec = buf.slice(start, start + recLen);
    if (rec[0] === 0x2a) { deleted++; continue; } // registro borrado
    const row = {};
    for (const f of fields) {
      const raw = decode(rec.slice(f.off, f.off + f.len)).trim();
      if (f.type === 'N' || f.type === 'F') row[f.name] = raw === '' ? null : Number(raw);
      else if (f.type === 'L') row[f.name] = /^[TtYy]$/.test(raw);
      else if (f.type === 'D') row[f.name] = /^\d{8}$/.test(raw) ? `${raw.slice(0, 4)}-${raw.slice(4, 6)}-${raw.slice(6, 8)}` : null;
      else row[f.name] = raw;
    }
    rows.push(row);
  }
  return { fields, rows, deleted, total: count };
}

module.exports = { readDbf };

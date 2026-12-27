// Busca tapa y contratapa de un artículo en varios lugares, en este orden:
//   por código de barras: MusicBrainz / Cover Art Archive -> Discogs -> Apple Music -> Deezer
//   por artista + título: Discogs -> MusicBrainz -> Deezer -> Apple Music
// Solo MusicBrainz y Discogs tienen contratapa. Discogs necesita una clave gratuita (se carga con F8);
// sin la clave se saltea y se busca en los demás.
// Uso: node src/buscar_tapas.js 5          -> 5 CDs al azar que tengan UPC
//      node src/buscar_tapas.js id 123 456 -> artículos puntuales
// El servidor también la usa para la búsqueda automática (ver buscadorTapas en server.js).
const fs = require('fs');
const path = require('path');
const { abrir, DATA_DIR } = require('./db');

const UA = 'CatalogoDiscosLocal/1.0';
const TAPAS = path.join(DATA_DIR, 'tapas');
const ARCHIVO_CLAVE = path.join(DATA_DIR, 'clave_discogs.txt');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- consultas, cada sitio a su ritmo ----------
// Milisegundos entre consulta y consulta (MusicBrainz: 1 por segundo; Discogs: 60 por minuto; Apple: unas 20 por minuto)
const RITMO = { 'musicbrainz.org': 1200, 'api.discogs.com': 1100, 'itunes.apple.com': 3200, 'api.deezer.com': 250 };
const proximo = {};
async function turno(host) {
  const t = Math.max(Date.now(), proximo[host] || 0);
  proximo[host] = t + (RITMO[host] || 0);
  await espera(t - Date.now());
}

async function json(url, { clave, intento = 1 } = {}) {
  const host = new URL(url).host;
  await turno(host);
  const headers = { 'User-Agent': UA, Accept: 'application/json' };
  if (clave) headers.Authorization = `Discogs token=${clave}`;
  const r = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
  // Discogs avisa cuántas consultas quedan en el minuto: si quedan pocas, se frena antes de pasarse
  const quedan = r.headers.get('x-discogs-ratelimit-remaining');
  if (quedan !== null && Number(quedan) <= 2) proximo[host] = Math.max(proximo[host] || 0, Date.now() + 20000);
  if (r.status === 404) return null;
  if (r.status === 401 && host === 'api.discogs.com') throw Object.assign(new Error('Discogs no acepta la clave'), { claveMala: true });
  // servidor ocupado: esperar y reintentar (MusicBrainz contesta "ocupado" seguido y pide reintentar al segundo)
  const mb = host === 'musicbrainz.org';
  if ([503, 429, 403].includes(r.status) && intento < (mb ? 8 : 4)) {
    await espera((mb ? 500 : 20000) * intento);
    return json(url, { clave, intento: intento + 1 });
  }
  if (!r.ok) throw new Error(`${r.status} en ${host}`);
  return r.json();
}

async function bajar(url, destino) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`${r.status} bajando imagen`);
  const datos = Buffer.from(await r.arrayBuffer());
  if (!/^image\//.test(r.headers.get('content-type') || 'image/') || datos.length < 1000) throw new Error('lo que se bajó no es una foto');
  // primero a un archivo aparte, así un corte de luz o de internet no deja una foto a medias
  fs.writeFileSync(destino + '.parte', datos);
  fs.renameSync(destino + '.parte', destino);
}

/** true si no anda internet (y no solo el sitio que falló) */
async function sinInternet() {
  for (const u of ['https://api.deezer.com/infos', 'https://musicbrainz.org/']) {
    try { await fetch(u, { method: 'HEAD', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15000) }); return false; } catch {}
  }
  return true;
}

// ---------- clave de Discogs (queda solo en esta PC, en un archivo aparte de la base) ----------
function leerClave() { try { return fs.readFileSync(ARCHIVO_CLAVE, 'utf8').trim(); } catch { return ''; } }
/** Prueba la clave contra Discogs y, si sirve, la guarda. Vacía = borrarla. */
async function guardarClave(clave) {
  clave = String(clave || '').trim();
  if (!clave) { fs.rmSync(ARCHIVO_CLAVE, { force: true }); return; }
  if (!/^[\x21-\x7e]+$/.test(clave)) throw Object.assign(new Error('La clave tiene espacios o letras raras'), { claveMala: true });
  await json('https://api.discogs.com/oauth/identity', { clave });
  fs.writeFileSync(ARCHIVO_CLAVE, clave);
}

// ---------- comparación de nombres ----------
const simple = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
// Palabras de 4 letras o más, sin acentos: comparación floja, para cuando ya coincidió el código de barras
const palabras = (s) => simple(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
const parecidos = (a, b) => { const B = new Set(palabras(b)); return palabras(a).some((w) => B.has(w)); };

const artistaAlDerecho = (s) => String(s || '').replace(/^([^,]*), (.*)$/, '$2 $1'); // "CARDEI, LUIS" -> "LUIS CARDEI"
/** Título sin las aclaraciones del catálogo: "(IMPORT)", "(D:81')", "2CD:"... */
function tituloLimpio(a) {
  const t = String(a.titulo || '').replace(/\([^)]*(\)|$)/g, ' ').replace(/\b\d* ?(CD|DVD|LP)'?S?\b[:.]?/gi, ' ')
    .replace(/\bC\//gi, 'CON ').replace(/\bBS\.? ?AS\.?/gi, 'BUENOS AIRES ').replace(/\s+/g, ' ').trim();
  return /^IDEM\b/i.test(t) ? artistaAlDerecho(a.artista) : t;
}
const VACIAS = new Set('the a an of and y e de del la el los las lo en in on to con by for o or un una al'.split(' '));
const claves = (s) => simple(s).replace(/['´`’]/g, '').split(/[^a-z0-9]+/).filter((w) => w && !VACIAS.has(w));
// Títulos que se repiten en muchos discos distintos del mismo artista: por nombre no se puede saber cuál es
const GENERICAS = new Set(('grandes exitos exito mejor mejores best greatest hits hit collection coleccion platinum gold golden oro serie series antologia anthology '
  + 'live vivo concert concierto super superexitos essential esencial very ultimate definitive todos all time original originales album albums classic classics clasicos years anos canciones songs obras completas vol volumen volume unplugged recital idolos historia').split(' '));
const igual = (x, y) => x === y || (x.length >= 4 && y.length >= 4 && !/\d/.test(x + y) && (x.startsWith(y) || y.startsWith(x)));
const cobertura = (A, B) => (A.length ? A.filter((x) => B.some((y) => igual(x, y))).length / A.length : 0);

/** Comparación estricta, para las búsquedas por nombre: más vale no poner foto que poner la de otro disco */
function mismoDisco(a, artista, titulo) {
  const mioT = claves(tituloLimpio(a)), mioA = claves(a.artista);
  if (!mioT.length || !mioA.length || mioT.every((w) => GENERICAS.has(w) || /^\d+$/.test(w))) return false;
  const suT = claves(String(titulo || '').replace(/[([][^)\]]*(remaster|edition|edicion|deluxe|version|bonus|explicit)[^)\]]*[)\]]/gi, ' '));
  const suA = claves(artista);
  // El apellido (lo que va antes de la coma) tiene que estar
  const apellido = claves(String(a.artista).split(',')[0]);
  if (cobertura(apellido, suA) < (apellido.length > 2 ? 0.6 : 1) || cobertura(mioA, suA) < 0.6) return false;
  // Los números tienen que ser los mismos ("Vol. 1" no es "Vol. 2")
  const numeros = (l) => l.filter((w) => /^\d+$/.test(w)).sort().join(' ');
  const cortado = String(a.titulo).length >= 30; // el sistema viejo cortaba los títulos largos
  if (!cortado && numeros(mioT) !== numeros(suT)) return false;
  if (cortado && numeros(mioT).split(' ').some((n) => n && !suT.includes(n))) return false;
  return cobertura(mioT, suT) >= 0.8 && (cobertura(suT, mioT) >= 0.75 || (cortado && mioT.length >= 3));
}

// ---------- tipo de disco ----------
const FORMATO = { CD: /CD/i, DV: /DVD/i, BR: /Blu-?ray/i, LP: /Vinyl|\bLP\b/i, VI: /VHS/i };
const FORMATO_DISCOGS = { CD: 'CD', DV: 'DVD', BR: 'Blu-ray', LP: 'Vinyl', VI: 'VHS' };
const esMusica = (a) => ['CD', 'LP'].includes(a.tipo);
// Por nombre, un DVD no puede llevar la tapa del CD que se llama igual (ni al revés)
const formatoSirve = (a, formatos) => (a.tipo === 'CD' || a.tipo === 'LP'
  ? !formatos.length || formatos.some((f) => /CD|Vinyl|LP|Digital|File|Cassette/i.test(f)) && !formatos.some((f) => /DVD-Video|VHS|^DVD$/i.test(f) && !formatos.some((g) => /CD/i.test(g)))
  : !!FORMATO[a.tipo] && formatos.some((f) => FORMATO[a.tipo].test(f)));
const formatoExacto = (a, formatos) => formatos.some((f) => FORMATO[a.tipo]?.test(f));

const tieneUpc = (a) => /^\d{12,13}$/.test(a.upc || '');
// El mismo código puede estar anotado con 12 números o con 13 (un cero adelante)
const codigos = (a) => [a.upc, a.upc.length === 12 ? '0' + a.upc : a.upc.startsWith('0') ? a.upc.slice(1) : null].filter(Boolean);

// ---------- MusicBrainz + Cover Art Archive (tapa y contratapa) ----------
const q = (s) => '"' + String(s).replace(/["\\]/g, ' ').trim() + '"';
async function musicbrainz(a, porNombre) {
  const query = porNombre ? `release:(${q(tituloLimpio(a))}) AND artist:(${q(artistaAlDerecho(a.artista))})` : `barcode:(${codigos(a).join(' OR ')})`;
  const d = await json(`https://musicbrainz.org/ws/2/release/?fmt=json&limit=10&query=${encodeURIComponent(query)}`);
  let rels = (d?.releases || []).filter((r) => r.score >= (porNombre ? 70 : 90));
  if (porNombre) {
    const fmts = (r) => (r.media || []).map((m) => m.format).filter(Boolean);
    rels = rels.filter((r) => mismoDisco(a, (r['artist-credit'] || []).map((c) => `${c.name} ${c.artist?.name || ''}`).join(' '), r.title) && formatoSirve(a, fmts(r)))
      .sort((x, y) => formatoExacto(a, fmts(y)) - formatoExacto(a, fmts(x)));
  }
  return fotosMusicbrainz(rels);
}
// Recorre los candidatos hasta encontrar uno con imágenes (prefiere el que tenga contratapa)
async function fotosMusicbrainz(rels) {
  let mejor = null;
  const url = (i) => (i.thumbnails?.['500'] || i.thumbnails?.large || i.image).replace(/^http:/, 'https:');
  for (const r of rels.slice(0, 5)) {
    const imgs = (await json(`https://coverartarchive.org/release/${r.id}`).catch(() => null))?.images || [];
    const front = imgs.find((i) => i.front), back = imgs.find((i) => i.back);
    if (front && (!mejor || (back && !mejor.contra))) mejor = { lugar: 'MusicBrainz', origen: r.id, tapa: url(front), contra: back ? url(back) : null };
    if (front && back) break;
  }
  return mejor;
}

// ---------- Discogs (tapa y contratapa; necesita clave) ----------
/** Discogs no dice cuál foto es la contratapa: se reconoce por la forma. Si no hay una clara, no se pone ninguna. */
function contratapaDiscogs(a, imagenes) {
  const otras = imagenes.slice(1).filter((i) => i.width > 0 && i.height > 0 && i.uri);
  const forma = (i) => i.width / i.height;
  if (a.tipo === 'CD') return otras.find((i) => forma(i) >= 1.12 && forma(i) <= 1.4) || null; // 15 x 11,8 cm; el disco y el librito son cuadrados
  if (['DV', 'BR', 'VI'].includes(a.tipo)) return otras.find((i) => forma(i) >= 0.5 && forma(i) <= 0.85) || null; // parada, como la tapa
  if (a.tipo === 'LP') return otras[0] && forma(otras[0]) > 0.9 && forma(otras[0]) < 1.1 ? otras[0] : null;
  return null;
}
async function discogs(a, porNombre, clave) {
  const p = new URLSearchParams({ type: 'release', per_page: '10' });
  if (porNombre) {
    if (!FORMATO_DISCOGS[a.tipo]) return null;
    p.set('artist', artistaAlDerecho(a.artista)); p.set('release_title', tituloLimpio(a)); p.set('format', FORMATO_DISCOGS[a.tipo]);
  } else p.set('barcode', a.upc);
  const d = await json('https://api.discogs.com/database/search?' + p, { clave });
  const rels = (d?.results || []).filter((r) => {
    if (!porNombre) return parecidos(`${a.artista} ${a.titulo}`, r.title);
    const [artista, ...titulo] = String(r.title).split(' - ');
    return mismoDisco(a, artista, titulo.join(' - '));
  });
  return fotosDiscogs(a, rels, clave);
}
async function fotosDiscogs(a, rels, clave) {
  let mejor = null;
  for (const r of rels.slice(0, 3)) {
    const imgs = ((await json(`https://api.discogs.com/releases/${r.id}`, { clave }))?.images || []).filter((i) => i.uri);
    if (!imgs.length) continue;
    imgs.sort((x, y) => (y.type === 'primary') - (x.type === 'primary'));
    const contra = contratapaDiscogs(a, imgs);
    if (!mejor || (contra && !mejor.contra)) mejor = { lugar: 'Discogs', origen: 'discogs:' + r.id, tapa: imgs[0].uri, contra: contra?.uri || null };
    if (contra) break;
  }
  return mejor;
}

// ---------- Apple Music y Deezer (solo tapa) ----------
// Hay sellos que repitieron códigos: con el código solo no alcanza, tiene que coincidir alguna palabra del artista o del título.
async function apple(a, porNombre) {
  const d = await json(porNombre
    ? 'https://itunes.apple.com/search?' + new URLSearchParams({ term: `${artistaAlDerecho(a.artista)} ${tituloLimpio(a)}`, entity: 'album', country: 'ar', limit: '15' })
    : `https://itunes.apple.com/lookup?upc=${a.upc}&entity=album&country=ar`);
  const r = (d?.results || []).find((x) => x.artworkUrl100 && (porNombre ? mismoDisco(a, x.artistName, x.collectionName)
    : parecidos(a.titulo, x.collectionName) || parecidos(a.artista, x.artistName)));
  return r ? { lugar: 'Apple Music', origen: 'itunes:' + r.collectionId, tapa: r.artworkUrl100.replace(/\/\d+x\d+bb\./, '/600x600bb.'), contra: null } : null;
}

async function deezer(a, porNombre) {
  const consulta = async (u) => {
    const d = await json('https://api.deezer.com/' + u);
    if (d?.error && d.error.code !== 800) throw new Error('Deezer: ' + (d.error.message || d.error.type)); // 800 = no está
    return d?.error ? null : d;
  };
  const conFoto = (x) => x?.md5_image && x.cover_big; // sin md5_image la foto es un cuadrado gris
  let r = null;
  if (porNombre) {
    const limpio = (s) => s.replace(/"/g, ' ');
    const d = await consulta('search/album?' + new URLSearchParams({ q: `artist:"${limpio(artistaAlDerecho(a.artista))}" album:"${limpio(tituloLimpio(a))}"`, limit: '15' }));
    r = (d?.data || []).find((x) => conFoto(x) && mismoDisco(a, x.artist?.name, x.title));
  } else {
    for (const c of codigos(a)) {
      const x = await consulta('album/upc:' + c);
      if (conFoto(x) && (parecidos(a.titulo, x.title) || parecidos(a.artista, x.artist?.name))) { r = x; break; }
    }
  }
  return r ? { lugar: 'Deezer', origen: 'deezer:' + r.id, tapa: r.cover_big, contra: null } : null;
}

// Apple y Deezer son de apoyo: si uno falla, se lo deja descansar 10 minutos y se sigue con los demás
const descansa = {};
async function deApoyo(nombre, f) {
  if ((descansa[nombre] || 0) > Date.now()) return null;
  try { return await f(); } catch { descansa[nombre] = Date.now() + 10 * 60 * 1000; return null; }
}

/**
 * Busca las fotos de un artículo, las baja y las anota en la base.
 * completar: no toca lo que ya hay, solo busca lo que falta (lo usa la búsqueda automática).
 * soloDiscogs: los demás lugares ya se miraron antes; mirar solo Discogs.
 */
async function procesar(db, a, { tocarActualizado = true, completar = false, soloDiscogs = false, sinDiscogs = false } = {}) {
  const clave = sinDiscogs ? '' : leerClave();
  const res = { id: a.id, cod_art: a.cod_art, desc: `${a.artista} - ${a.titulo}`, upc: a.upc, via: null, tapa: false, contratapa: false, conDiscogs: !!clave };
  const errores = [];
  let tapa = null, contra = null; // { lugar, origen, url, via }
  const faltaTapa = () => !tapa && !(completar && a.tapa);
  const faltaContra = () => !contra && !(completar && a.contratapa);
  const probar = async (f, via) => {
    let r = null;
    try { r = await f(); } catch (e) { errores.push(e); }
    if (!r) return;
    if (faltaTapa()) tapa = { ...r, url: r.tapa, via };
    if (r.contra && faltaContra()) contra = { ...r, url: r.contra, via };
  };

  if (tieneUpc(a)) {
    if (!soloDiscogs) await probar(() => musicbrainz(a, false), 'codigo');
    if (clave && (faltaTapa() || faltaContra())) await probar(() => discogs(a, false, clave), 'codigo');
    if (!soloDiscogs && faltaTapa()) await probar(() => deApoyo('apple', () => apple(a, false)), 'codigo');
    if (!soloDiscogs && faltaTapa()) await probar(() => deApoyo('deezer', () => deezer(a, false)), 'codigo');
  }
  // Por nombre solo si no apareció la tapa: la contratapa tiene que ser de la misma edición
  if (a.artista && tituloLimpio(a)) {
    if (clave && faltaTapa()) await probar(() => discogs(a, true, clave), 'nombre');
    if (!soloDiscogs && faltaTapa()) await probar(() => musicbrainz(a, true), 'nombre');
    if (!soloDiscogs && esMusica(a) && faltaTapa()) await probar(() => deApoyo('deezer', () => deezer(a, true)), 'nombre');
    if (!soloDiscogs && esMusica(a) && faltaTapa()) await probar(() => deApoyo('apple', () => apple(a, true)), 'nombre');
  }

  fs.mkdirSync(TAPAS, { recursive: true });
  const toca = tocarActualizado ? ", actualizado = datetime('now','localtime')" : '';
  if (tapa) {
    const archivo = `${a.id}_tapa.jpg`;
    try {
      await bajar(tapa.url, path.join(TAPAS, archivo));
      db.prepare(`UPDATE articulos SET tapa = ?, mb_release = ?, tapa_via = ?${toca} WHERE id = ?`).run(archivo, tapa.origen, tapa.via, a.id);
      Object.assign(res, { tapa: true, via: tapa.via, lugar: tapa.lugar });
    } catch (e) { errores.push(e); }
  }
  if (contra && (res.tapa || a.tapa)) {
    const archivo = `${a.id}_contratapa.jpg`;
    try {
      await bajar(contra.url, path.join(TAPAS, archivo));
      db.prepare(`UPDATE articulos SET contratapa = ?, contratapa_origen = ?${toca} WHERE id = ?`).run(archivo, contra.origen, a.id);
      Object.assign(res, { contratapa: true, lugarContra: contra.lugar });
    } catch (e) { errores.push(e); }
  }
  // Si algo falló y todavía falta la tapa (o falló Discogs), avisar para que se reintente
  const mala = errores.find((e) => e.claveMala);
  if (mala) res.claveMala = true;
  const otros = errores.filter((e) => !e.claveMala);
  if (otros.length && !res.tapa) throw Object.assign(new Error(otros[0].message), { res, sinInternet: await sinInternet() });
  return res;
}

// ---------- segunda búsqueda, menos estricta ----------
// Para los discos con stock que la búsqueda normal no encontró. Prueba por sello y número y por artista + título
// escritos de otra forma. Lo que encuentra queda con tapa_via = 'revisar': hay que mirar que sea el mismo disco.
// Los packs y ofertas ("3 CD EN PACK", "3 PELICULAS EN OFERTA") no son un disco puntual: no se buscan, hay que sacarles foto.
const esPack = (a) => /^PACK\b/i.test(String(a.sello_nro || '').trim()) || /\b(EN OFERTA|PELICULA OFERTA|TEMPORADA COMPLETA|EN PACK)\b/i.test(`${a.artista} ${a.titulo}`);
const esPelicula = (a) => ['DV', 'BR', 'VI'].includes(a.tipo) && (a.genero === 'BANDAS DE SONIDO' || /D:\s?\d|\b[A-Z]\.[A-Z]+\//.test(a.titulo || ''));
const RELLENO = new Set('varios various artists artist interpretes interprete import importado imp exitos temas cd cds dvd vol volumen volume'.split(' '));
const volumen = (s) => (simple(s).match(/\bvol(?:umen|ume)?\.?\s*(\d+)/) || [])[1] || '';
/** Comparación floja: alcanza con que coincida la mayor parte de las palabras de artista y título juntas */
function parecidoFlojo(a, artista, titulo) {
  const util = (w) => !RELLENO.has(w) && (w.length > 1 || /\d/.test(w));
  const mio = [...new Set(claves(`${artistaAlDerecho(a.artista)} ${tituloLimpio(a)}`))].filter(util);
  const suyo = claves(`${artista} ${titulo}`), suArtista = claves(artista), suTitulo = claves(titulo);
  if (!mio.length || !suyo.length) return false;
  const iguales = mio.filter((x) => suyo.some((y) => igual(x, y)));
  if (iguales.length < Math.min(2, mio.length) || iguales.length / mio.length < 0.6) return false;
  const delTitulo = claves(tituloLimpio(a)).filter(util), delArtista = claves(a.artista).filter(util);
  const variosEllos = suArtista.some((w) => /^(various|varios|variou?s?|artistas)$/.test(w));
  if (delTitulo.length) {
    // las palabras del título tienen que estar en SU título ("UNICOS" no es "Grandes Éxitos" del mismo artista)
    if (cobertura(delTitulo, suTitulo) < 0.6) return false;
    // y el artista en su artista (o en el título, si es un compilado de varios)
    if (delArtista.length && cobertura(delArtista, variosEllos ? suyo : suArtista) < 0.5) return false;
  } else {
    // compilado sin título propio ("20 GRANDES EXITOS DE DISNEY - VARIOS"): tienen que estar las palabras que no son de relleno
    const propias = delArtista.filter((w) => !GENERICAS.has(w) && !/^\d+$/.test(w));
    if (propias.length && cobertura(propias, suyo) < 0.8) return false;
  }
  if (String(a.artista).includes(',') && cobertura(claves(String(a.artista).split(',')[0]), suArtista.length ? suArtista : suyo) < 1) return false; // el apellido tiene que estar
  // los números tienen que coincidir: "32 ARIAS" no es otra recopilación, "Día 5" no es este disco
  const mios = claves(a.titulo), numsMios = delTitulo.filter((w) => /^\d+$/.test(w));
  if (numsMios.some((w) => !suyo.includes(w))) return false;
  if (suTitulo.some((w) => /^\d{1,3}$/.test(w) && !mios.includes(w) && !claves(a.artista).includes(w))) return false;
  const v1 = volumen(a.titulo), v2 = volumen(titulo);
  return !(v1 && v2 && v1 !== v2);
}
/** Películas: el catálogo tiene el nombre de la película en "artista" y los actores en "título" */
function mismaPelicula(a, nombre) {
  const mio = claves(a.artista).filter((w) => !RELLENO.has(w)), suyo = claves(nombre);
  return mio.length > 0 && cobertura(mio, suyo) >= 0.85 && cobertura(suyo.filter((w) => !/^\d{4}$/.test(w)), mio) >= 0.6;
}
const separar = (t) => { const [artista, ...titulo] = String(t).split(' - '); return [artista, titulo.join(' - ')]; };

async function flojoDiscogs(a, clave) {
  // a) por sello y número (el número de catálogo de la edición)
  const numero = String(a.sello_nro || '').trim().split(/\s+/).slice(1).join(' ');
  if (numero && /\d/.test(numero) && numero.replace(/\D/g, '').length >= 3) {
    const d = await json('https://api.discogs.com/database/search?' + new URLSearchParams({ type: 'release', per_page: '15', catno: numero }), { clave });
    // con el mismo número de catálogo alcanza con que coincida el artista (el título suele estar mal escrito o cortado)
    const rels = (d?.results || []).filter((x) => parecidoFlojo(a, ...separar(x.title)) || parecidos(String(a.artista).split(',')[0], separar(x.title)[0]));
    const f = await fotosDiscogs(a, rels, clave);
    if (f) return { ...f, lugar: 'Discogs (sello y número)' };
  }
  // b) artista y título como texto libre
  const p = new URLSearchParams({ type: 'release', per_page: '15', q: `${artistaAlDerecho(a.artista)} ${tituloLimpio(a)}` });
  if (FORMATO_DISCOGS[a.tipo]) p.set('format', FORMATO_DISCOGS[a.tipo]);
  const d = await json('https://api.discogs.com/database/search?' + p, { clave });
  return fotosDiscogs(a, (d?.results || []).filter((x) => parecidoFlojo(a, ...separar(x.title))), clave);
}
async function flojoMusicbrainz(a) {
  const texto = `${artistaAlDerecho(a.artista)} ${tituloLimpio(a)}`.replace(/[^\p{L}\p{N} ]+/gu, ' ').trim();
  const d = await json(`https://musicbrainz.org/ws/2/release/?fmt=json&limit=15&query=${encodeURIComponent(texto)}`);
  const fmts = (r) => (r.media || []).map((m) => m.format).filter(Boolean);
  return fotosMusicbrainz((d?.releases || []).filter((r) => parecidoFlojo(a, (r['artist-credit'] || []).map((c) => c.name).join(' '), r.title) && formatoSirve(a, fmts(r))));
}
async function flojoApple(a) {
  const peli = esPelicula(a);
  const d = await json('https://itunes.apple.com/search?' + new URLSearchParams(peli
    ? { term: a.artista, media: 'movie', entity: 'movie', country: 'ar', limit: '15' }
    : { term: `${artistaAlDerecho(a.artista)} ${tituloLimpio(a)}`, entity: 'album', country: 'ar', limit: '25' }));
  const r = (d?.results || []).find((x) => x.artworkUrl100 && (peli ? mismaPelicula(a, x.trackName) : parecidoFlojo(a, x.artistName, x.collectionName)));
  return r ? { lugar: peli ? 'Apple TV (afiche de la película)' : 'Apple Music', origen: 'itunes:' + (r.collectionId || r.trackId), tapa: r.artworkUrl100.replace(/\/\d+x\d+bb\./, '/600x600bb.'), contra: null } : null;
}
async function flojoDeezer(a) {
  const d = await json('https://api.deezer.com/search/album?' + new URLSearchParams({ q: `${artistaAlDerecho(a.artista)} ${tituloLimpio(a)}`, limit: '25' }));
  const r = (d?.data || []).find((x) => x.md5_image && x.cover_big && parecidoFlojo(a, x.artist?.name, x.title));
  return r ? { lugar: 'Deezer', origen: 'deezer:' + r.id, tapa: r.cover_big, contra: null } : null;
}

/** Segunda búsqueda de un disco sin tapa. Devuelve lo mismo que procesar(); res.pack = es un pack (no se busca). */
async function procesarFlojo(db, a, { sinDiscogs = false } = {}) {
  const clave = sinDiscogs ? '' : leerClave();
  const res = { id: a.id, via: null, tapa: false, contratapa: false, conDiscogs: !!clave, pack: esPack(a) };
  if (res.pack || a.tapa) return res;
  const errores = [];
  let hallado = null;
  const fuentes = [];
  if (clave) fuentes.push(() => flojoDiscogs(a, clave));
  if (!esPelicula(a)) fuentes.push(() => flojoMusicbrainz(a));
  if (esMusica(a)) fuentes.push(() => deApoyo('deezer', () => flojoDeezer(a)));
  fuentes.push(() => deApoyo('apple', () => flojoApple(a)));
  for (const f of fuentes) {
    try { hallado = await f(); } catch (e) { if (e.claveMala) res.claveMala = true; else errores.push(e); }
    if (hallado) break;
  }
  if (hallado) {
    fs.mkdirSync(TAPAS, { recursive: true });
    const archivo = `${a.id}_tapa.jpg`;
    try {
      await bajar(hallado.tapa, path.join(TAPAS, archivo));
      db.prepare("UPDATE articulos SET tapa = ?, mb_release = ?, tapa_via = 'revisar' WHERE id = ? AND tapa IS NULL").run(archivo, hallado.origen, a.id);
      Object.assign(res, { tapa: true, via: 'revisar', lugar: hallado.lugar });
      if (hallado.contra) {
        const c = `${a.id}_contratapa.jpg`;
        await bajar(hallado.contra, path.join(TAPAS, c));
        db.prepare('UPDATE articulos SET contratapa = ?, contratapa_origen = ? WHERE id = ? AND contratapa IS NULL').run(c, hallado.origen, a.id);
        res.contratapa = true;
      }
    } catch (e) { errores.push(e); }
  }
  if (errores.length && !res.tapa) throw Object.assign(new Error(errores[0].message), { res, sinInternet: await sinInternet() });
  return res;
}

// Columnas que usa la búsqueda. tapa_ronda: 2 = ya se buscó en todos lados menos Discogs; 3 = también en Discogs;
// 4 = también se le hizo la segunda búsqueda, menos estricta.
function columnas(db) {
  for (const c of ['tapa TEXT', 'contratapa TEXT', 'mb_release TEXT', 'tapa_buscada TEXT', 'tapa_via TEXT', 'contratapa_origen TEXT', 'tapa_ronda INTEGER']) {
    try { db.exec(`ALTER TABLE articulos ADD COLUMN ${c}`); } catch {}
  }
}

async function main() {
  const db = abrir();
  columnas(db);
  const args = process.argv.slice(2);
  let arts;
  // Los casetes (CS) no se buscan: pedido del dueño
  if (args[0] === 'id') arts = args.slice(1).map((id) => db.prepare("SELECT * FROM articulos WHERE id = ? AND tipo <> 'CS'").get(Number(id))).filter(Boolean);
  else {
    const n = Number(args[0]) || 5;
    arts = db.prepare(`SELECT * FROM articulos WHERE tipo = 'CD' AND length(upc) IN (12,13) AND upc NOT GLOB '*[^0-9]*'
      ORDER BY random() LIMIT ?`).all(n);
  }
  for (const a of arts) {
    process.stdout.write(`${a.artista} - ${a.titulo} (UPC ${a.upc || '—'})... `);
    try {
      const r = await procesar(db, a);
      console.log(r.tapa ? `tapa${r.contratapa ? ' + contratapa' : ''} (${r.lugar}, por ${r.via})` : 'no encontrado');
    } catch (e) { console.log('error: ' + e.message); }
  }
}

module.exports = { procesar, procesarFlojo, esPack, parecidoFlojo, mismaPelicula, columnas, leerClave, guardarClave, mismoDisco, contratapaDiscogs };

if (require.main === module) main();

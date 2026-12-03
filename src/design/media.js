// Motores de midia do Design Studio SEM dependencias externas: PNG (codec + operacoes de raster), WAV (mixagem PCM16), PDF (escritor),
// glTF 2.0 (cena 3D) e legendas SRT/VTT. Tudo local e deterministico; nenhum modelo de IA e usado aqui.
import zlib from 'node:zlib';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });

// ---------------- PNG ----------------
const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'ascii'), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, crc]); };
export const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// img: {w,h,data:Uint8Array RGBA}
export function encodePng({ w, h, data }) {
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w * h > 16_000_000 || data.length !== w * h * 4) throw bad('BAD_REQUEST', 'imagem invalida');
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) { raw[y * (w * 4 + 1)] = 0; Buffer.from(data.buffer, data.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1); }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([PNG_SIG, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// Decodifica PNG 8 bits (RGB/RGBA/cinza/cinza+alfa), nao entrelacado. Limites contra "bomba de descompressao".
export function decodePng(buf) {
  if (buf.length < 33 || !buf.subarray(0, 8).equals(PNG_SIG)) throw bad('BAD_REQUEST', 'nao e PNG');
  let off = 8; let ihdr = null; const idat = [];
  while (off + 12 <= buf.length) {
    const len = buf.readUInt32BE(off); const type = buf.toString('ascii', off + 4, off + 8); const data = buf.subarray(off + 8, off + 8 + len);
    if (off + 12 + len > buf.length) throw bad('BAD_REQUEST', 'PNG truncado');
    if (crc32(buf.subarray(off + 4, off + 8 + len)) !== buf.readUInt32BE(off + 8 + len)) throw bad('BAD_REQUEST', 'PNG com CRC invalido');
    if (type === 'IHDR') ihdr = { w: data.readUInt32BE(0), h: data.readUInt32BE(4), depth: data[8], color: data[9], interlace: data[12] };
    else if (type === 'IDAT') idat.push(data); else if (type === 'IEND') break;
    off += 12 + len;
  }
  if (!ihdr || ihdr.depth !== 8 || ihdr.interlace !== 0 || ![0, 2, 4, 6].includes(ihdr.color)) throw bad('BAD_REQUEST', 'PNG nao suportado (use 8 bits, sem entrelacamento)');
  if (ihdr.w < 1 || ihdr.h < 1 || ihdr.w * ihdr.h > 16_000_000) throw bad('BAD_REQUEST', 'dimensoes fora do limite');
  const bpp = { 0: 1, 2: 3, 4: 2, 6: 4 }[ihdr.color]; const stride = ihdr.w * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat), { maxOutputLength: (stride + 1) * ihdr.h + 1024 });
  if (raw.length < (stride + 1) * ihdr.h) throw bad('BAD_REQUEST', 'PNG incompleto');
  const out = Buffer.alloc(stride * ihdr.h);
  for (let y = 0; y < ihdr.h; y++) {
    const f = raw[y * (stride + 1)]; const row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)); const prev = y ? out.subarray((y - 1) * stride, y * stride) : Buffer.alloc(stride);
    const cur = out.subarray(y * stride, (y + 1) * stride);
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0; const b = prev[i]; const c = i >= bpp ? prev[i - bpp] : 0; let v = row[i];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1; else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a); const pb = Math.abs(p - b); const pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; } else if (f !== 0) throw bad('BAD_REQUEST', 'filtro PNG invalido');
      cur[i] = v & 255;
    }
  }
  const rgba = new Uint8Array(ihdr.w * ihdr.h * 4);
  for (let p = 0; p < ihdr.w * ihdr.h; p++) {
    const s = p * bpp; const d = p * 4;
    if (ihdr.color === 6) { rgba[d] = out[s]; rgba[d + 1] = out[s + 1]; rgba[d + 2] = out[s + 2]; rgba[d + 3] = out[s + 3]; }
    else if (ihdr.color === 2) { rgba[d] = out[s]; rgba[d + 1] = out[s + 1]; rgba[d + 2] = out[s + 2]; rgba[d + 3] = 255; }
    else if (ihdr.color === 0) { rgba[d] = rgba[d + 1] = rgba[d + 2] = out[s]; rgba[d + 3] = 255; }
    else { rgba[d] = rgba[d + 1] = rgba[d + 2] = out[s]; rgba[d + 3] = out[s + 1]; }
  }
  return { w: ihdr.w, h: ihdr.h, data: rgba };
}
export const solid = (w, h, [r, g, b, a = 255]) => { const data = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { data[i * 4] = r; data[i * 4 + 1] = g; data[i * 4 + 2] = b; data[i * 4 + 3] = a; } return { w, h, data }; };
export const gradient = (w, h, c1, c2) => { const img = solid(w, h, c1); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const t = (x + y) / Math.max(1, w + h - 2); for (let k = 0; k < 3; k++) img.data[(y * w + x) * 4 + k] = Math.round(c1[k] + (c2[k] - c1[k]) * t); } return img; };

// Operacoes de raster nao destrutivas (a lista de operacoes e o documento; o original nunca e alterado).
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const RASTER_OPS = ['crop', 'resize', 'brightness', 'contrast', 'grayscale', 'invert', 'flip', 'rotate90', 'mask', 'blur', 'sepia', 'opacity'];
export function applyRasterOps(img, ops) {
  let cur = { w: img.w, h: img.h, data: Uint8Array.from(img.data) };
  for (const op of ops) {
    const { w, h, data } = cur;
    if (op.op === 'crop') {
      const { x, y, w: cw, h: ch } = op; if (![x, y, cw, ch].every(Number.isInteger) || x < 0 || y < 0 || cw < 1 || ch < 1 || x + cw > w || y + ch > h) throw bad('BAD_REQUEST', 'crop fora da imagem');
      const out = new Uint8Array(cw * ch * 4); for (let j = 0; j < ch; j++) out.set(data.subarray(((y + j) * w + x) * 4, ((y + j) * w + x + cw) * 4), j * cw * 4); cur = { w: cw, h: ch, data: out };
    } else if (op.op === 'resize') {
      const { w: nw, h: nh } = op; if (![nw, nh].every(Number.isInteger) || nw < 1 || nh < 1 || nw * nh > 16_000_000) throw bad('BAD_REQUEST', 'resize invalido');
      const out = new Uint8Array(nw * nh * 4); for (let j = 0; j < nh; j++) for (let i = 0; i < nw; i++) { const sx = Math.min(w - 1, Math.floor(((i + 0.5) * w) / nw)); const sy = Math.min(h - 1, Math.floor(((j + 0.5) * h) / nh)); out.set(data.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (j * nw + i) * 4); } cur = { w: nw, h: nh, data: out };
    } else if (op.op === 'brightness') { const v = clamp(op.value, -255, 255); for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) data[i * 4 + k] = clamp(data[i * 4 + k] + v, 0, 255); }
    else if (op.op === 'contrast') { const f = clamp(op.value, 0, 4); for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) data[i * 4 + k] = clamp(Math.round((data[i * 4 + k] - 128) * f + 128), 0, 255); }
    else if (op.op === 'grayscale') { for (let i = 0; i < w * h; i++) { const g = Math.round(0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2]); data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = g; } }
    else if (op.op === 'sepia') { for (let i = 0; i < w * h; i++) { const r = data[i * 4]; const g = data[i * 4 + 1]; const b = data[i * 4 + 2]; data[i * 4] = clamp(Math.round(r * 0.393 + g * 0.769 + b * 0.189), 0, 255); data[i * 4 + 1] = clamp(Math.round(r * 0.349 + g * 0.686 + b * 0.168), 0, 255); data[i * 4 + 2] = clamp(Math.round(r * 0.272 + g * 0.534 + b * 0.131), 0, 255); } }
    else if (op.op === 'invert') { for (let i = 0; i < w * h; i++) for (let k = 0; k < 3; k++) data[i * 4 + k] = 255 - data[i * 4 + k]; }
    else if (op.op === 'opacity') { const f = clamp(op.value, 0, 1); for (let i = 0; i < w * h; i++) data[i * 4 + 3] = Math.round(data[i * 4 + 3] * f); }
    else if (op.op === 'flip') { const out = new Uint8Array(data.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const sx = op.axis === 'h' ? w - 1 - x : x; const sy = op.axis === 'v' ? h - 1 - y : y; out.set(data.subarray((sy * w + sx) * 4, (sy * w + sx) * 4 + 4), (y * w + x) * 4); } if (!['h', 'v'].includes(op.axis)) throw bad('BAD_REQUEST', 'flip.axis'); cur = { w, h, data: out }; }
    else if (op.op === 'rotate90') { const out = new Uint8Array(data.length); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.set(data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4), (x * h + (h - 1 - y)) * 4); cur = { w: h, h: w, data: out }; }
    else if (op.op === 'mask') { // mascara elipse/retangulo arredondado: fora da forma fica transparente (nao destrutivo no documento)
      if (!['ellipse', 'rect'].includes(op.shape)) throw bad('BAD_REQUEST', 'mask.shape'); const cx = (w - 1) / 2; const cy = (h - 1) / 2;
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const inside = op.shape === 'rect' ? true : ((x - cx) / (w / 2)) ** 2 + ((y - cy) / (h / 2)) ** 2 <= 1; if (!inside) data[(y * w + x) * 4 + 3] = 0; }
    } else if (op.op === 'blur') { // blur de caixa 3x3 repetido `passes` vezes (maximo 5)
      for (let pass = 0; pass < clamp(op.passes ?? 1, 1, 5); pass++) { const src = Uint8Array.from(cur.data); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 4; k++) { let s = 0; let n = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; const yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += src[(yy * w + xx) * 4 + k]; n++; } } cur.data[(y * w + x) * 4 + k] = Math.round(s / n); } }
    } else throw bad('BAD_REQUEST', `operacao ${op.op} desconhecida`);
  }
  return cur;
}
export const magicKind = (b) => (b.length > 8 && b.subarray(0, 8).equals(PNG_SIG) ? 'png' : b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'jpeg' : b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP' ? 'webp' : b.length > 6 && ['GIF87a', 'GIF89a'].includes(b.toString('ascii', 0, 6)) ? 'gif' : null);

// ---------------- WAV (PCM 16 bits mono) ----------------
export function mixWav({ sampleRate = 22050, tracks }) {
  let total = 0; for (const t of tracks) for (const c of t.clips) total = Math.max(total, c.start + c.dur);
  if (total <= 0 || total > 120) throw bad('BAD_REQUEST', 'duracao deve ficar entre 0 e 120 s');
  const n = Math.round(total * sampleRate); const mix = new Float64Array(n);
  for (const t of tracks) { if (t.mute) continue; for (const c of t.clips) {
    if (c.kind === 'silence') continue; const s0 = Math.round(c.start * sampleRate); const len = Math.round(c.dur * sampleRate); const fi = Math.round((c.fadeIn ?? 0) * sampleRate); const fo = Math.round((c.fadeOut ?? 0) * sampleRate);
    for (let i = 0; i < len && s0 + i < n; i++) { let g = (c.gain ?? 1) * (t.gain ?? 1); if (fi && i < fi) g *= i / fi; if (fo && len - i <= fo) g *= (len - i) / fo; mix[s0 + i] += g * Math.sin((2 * Math.PI * c.freq * i) / sampleRate); }
  } }
  const pcm = Buffer.alloc(n * 2); let peak = 0; for (let i = 0; i < n; i++) { const v = clamp(mix[i], -1, 1); peak = Math.max(peak, Math.abs(mix[i])); pcm.writeInt16LE(Math.round(v * 32767), i * 2); }
  const head = Buffer.alloc(44); head.write('RIFF', 0); head.writeUInt32LE(36 + pcm.length, 4); head.write('WAVE', 8); head.write('fmt ', 12); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(sampleRate, 24); head.writeUInt32LE(sampleRate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(pcm.length, 40);
  return { wav: Buffer.concat([head, pcm]), durationSec: total, clipped: peak > 1 };
}
// Forma de onda (picos por coluna) para a UI e para testes
export function waveformPeaks(wav, columns = 64) { const n = (wav.length - 44) / 2; const out = []; for (let c = 0; c < columns; c++) { let p = 0; for (let i = Math.floor((c * n) / columns); i < Math.floor(((c + 1) * n) / columns); i++) p = Math.max(p, Math.abs(wav.readInt16LE(44 + i * 2))); out.push(Math.round((p / 32767) * 1000) / 1000); } return out; }

// ---------------- legendas ----------------
const pad = (n, l = 2) => String(n).padStart(l, '0');
const tc = (sec, sep) => { const ms = Math.round(sec * 1000); return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor((ms % 3_600_000) / 60_000))}:${pad(Math.floor((ms % 60_000) / 1000))}${sep}${pad(ms % 1000, 3)}`; };
export const toSrt = (cues) => cues.map((c, i) => `${i + 1}\n${tc(c.start, ',')} --> ${tc(c.start + c.dur, ',')}\n${c.text}\n`).join('\n');
export const toVtt = (cues) => `WEBVTT\n\n${cues.map((c) => `${tc(c.start, '.')} --> ${tc(c.start + c.dur, '.')}\n${c.text}\n`).join('\n')}`;

// ---------------- PDF (texto e formas; Helvetica padrao, sem fontes embutidas) ----------------
const pdfEsc = (s) => String(s).replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, '?');
const hexRgb = (h) => { const m = /^#([0-9a-f]{6})/i.exec(h ?? ''); if (!m) return [0, 0, 0]; const n = parseInt(m[1], 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
// pages: [{w,h,items:[{type:'rect'|'text'|'line', x,y,w,h,fill,stroke,text,fontSize}]}] com origem no canto superior esquerdo
export function writePdf(pages, { title = 'Documento' } = {}) {
  const objs = []; const add = (s) => { objs.push(s); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>'); add(''); const font = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); const info = add(`<< /Title (${pdfEsc(title)}) /Producer (Tentacle Design Studio) >>`);
  const kids = [];
  for (const pg of pages) {
    const cmds = [];
    for (const it of pg.items) {
      const y = pg.h - it.y - (it.h ?? 0);
      if (it.type === 'rect') { const [r, g, b] = hexRgb(it.fill ?? '#000000'); cmds.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg ${it.x} ${y} ${it.w} ${it.h} re f`); if (it.stroke) { const [sr, sg, sb] = hexRgb(it.stroke); cmds.push(`${sr.toFixed(3)} ${sg.toFixed(3)} ${sb.toFixed(3)} RG ${it.x} ${y} ${it.w} ${it.h} re S`); } }
      else if (it.type === 'line') { const [r, g, b] = hexRgb(it.stroke ?? '#000000'); cmds.push(`${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG ${it.x} ${pg.h - it.y} m ${it.x + it.w} ${pg.h - it.y - it.h} l S`); }
      else if (it.type === 'text') { const [r, g, b] = hexRgb(it.fill ?? '#000000'); const fs = it.fontSize ?? 16; cmds.push(`BT /F1 ${fs} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg ${it.x} ${pg.h - it.y - fs} Td (${pdfEsc(it.text)}) Tj ET`); }
    }
    const stream = cmds.join('\n'); const content = add(`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);
    kids.push(add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pg.w} ${pg.h}] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${content} 0 R >>`));
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`;
  let out = '%PDF-1.4\n'; const offsets = [];
  objs.forEach((o, i) => { offsets.push(Buffer.byteLength(out)); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = Buffer.byteLength(out); out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

// ---------------- glTF 2.0 (primitivas: box, plane, sphere) ----------------
function boxGeo() {
  const faces = [[[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]], [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]], [[1, 0, 0], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]], [[-1, 0, 0], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]], [[0, 1, 0], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]], [[0, -1, 0], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]]];
  const pos = []; const nor = []; const idx = []; faces.forEach(([n, vs], f) => { vs.forEach((v) => { pos.push(v[0] / 2, v[1] / 2, v[2] / 2); nor.push(...n); }); idx.push(f * 4, f * 4 + 1, f * 4 + 2, f * 4, f * 4 + 2, f * 4 + 3); }); return { pos, nor, idx };
}
const planeGeo = () => ({ pos: [-0.5, 0, 0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, -0.5], nor: [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], idx: [0, 1, 2, 0, 2, 3] });
function sphereGeo(seg = 16, ring = 12) {
  const pos = []; const nor = []; const idx = [];
  for (let y = 0; y <= ring; y++) for (let x = 0; x <= seg; x++) { const th = (y / ring) * Math.PI; const ph = (x / seg) * 2 * Math.PI; const v = [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; pos.push(v[0] / 2, v[1] / 2, v[2] / 2); nor.push(...v); }
  for (let y = 0; y < ring; y++) for (let x = 0; x < seg; x++) { const a = y * (seg + 1) + x; const b = a + seg + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); } return { pos, nor, idx };
}
const GEO = { box: boxGeo, plane: planeGeo, sphere: sphereGeo };
const hex3 = (h) => hexRgb(h);
export function buildGltf(scene) {
  const buffers = []; const views = []; const accessors = []; const meshes = []; const nodes = []; const materials = []; let byteLen = 0;
  const geoCache = new Map();
  const pushBuf = (buf, target) => { const pad4 = (4 - (byteLen % 4)) % 4; if (pad4) { buffers.push(Buffer.alloc(pad4)); byteLen += pad4; } views.push({ buffer: 0, byteOffset: byteLen, byteLength: buf.length, target }); buffers.push(buf); byteLen += buf.length; return views.length - 1; };
  for (const o of scene.objects) {
    if (!GEO[o.type]) throw bad('BAD_REQUEST', `primitiva ${o.type}`);
    if (!geoCache.has(o.type)) {
      const g = GEO[o.type](); const pa = Float32Array.from(g.pos); const na = Float32Array.from(g.nor); const ia = Uint16Array.from(g.idx);
      const xs = g.pos.filter((_, i) => i % 3 === 0); const ys = g.pos.filter((_, i) => i % 3 === 1); const zs = g.pos.filter((_, i) => i % 3 === 2);
      const pv = pushBuf(Buffer.from(pa.buffer), 34962); accessors.push({ bufferView: pv, componentType: 5126, count: pa.length / 3, type: 'VEC3', min: [Math.min(...xs), Math.min(...ys), Math.min(...zs)], max: [Math.max(...xs), Math.max(...ys), Math.max(...zs)] }); const pAcc = accessors.length - 1;
      const nv = pushBuf(Buffer.from(na.buffer), 34962); accessors.push({ bufferView: nv, componentType: 5126, count: na.length / 3, type: 'VEC3' }); const nAcc = accessors.length - 1;
      const iv = pushBuf(Buffer.from(ia.buffer), 34963); accessors.push({ bufferView: iv, componentType: 5123, count: ia.length, type: 'SCALAR' }); const iAcc = accessors.length - 1;
      geoCache.set(o.type, { pAcc, nAcc, iAcc });
    }
    const c = geoCache.get(o.type); const [r, g, b] = hex3(o.material?.color ?? '#cccccc');
    materials.push({ name: `${o.id}-mat`, pbrMetallicRoughness: { baseColorFactor: [r, g, b, 1], metallicFactor: o.material?.metallic ?? 0, roughnessFactor: o.material?.roughness ?? 0.8 } });
    meshes.push({ name: o.id, primitives: [{ attributes: { POSITION: c.pAcc, NORMAL: c.nAcc }, indices: c.iAcc, material: materials.length - 1 }] });
    const q = eulerToQuat(o.rotation ?? [0, 0, 0]); nodes.push({ name: o.id, mesh: meshes.length - 1, translation: o.position ?? [0, 0, 0], rotation: q, scale: o.scale ?? [1, 1, 1] });
  }
  const cam = scene.camera ?? { position: [0, 1, 5], fov: 50 }; nodes.push({ name: 'camera', camera: 0, translation: cam.position });
  const bin = Buffer.concat(buffers);
  return { asset: { version: '2.0', generator: 'Tentacle Design Studio' }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, materials, accessors, bufferViews: views, buffers: [{ byteLength: bin.length, uri: `data:application/octet-stream;base64,${bin.toString('base64')}` }], cameras: [{ type: 'perspective', perspective: { yfov: (cam.fov * Math.PI) / 180, znear: 0.1, zfar: 1000, aspectRatio: 1.7778 } }] };
}
function eulerToQuat([x, y, z]) { const r = (d) => (d * Math.PI) / 360; const cx = Math.cos(r(x)); const sx = Math.sin(r(x)); const cy = Math.cos(r(y)); const sy = Math.sin(r(y)); const cz = Math.cos(r(z)); const sz = Math.sin(r(z)); return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz]; }
// glTF binario (GLB): cabecalho + chunk JSON (padding espacos) + chunk BIN (padding zeros). O buffer embutido (data URI) vira o chunk BIN.
export function toGlb(g) {
  const bin = Buffer.from(g.buffers[0].uri.split(',')[1], 'base64'); const j = { ...g, buffers: [{ byteLength: bin.length }] }; let jb = Buffer.from(JSON.stringify(j)); jb = Buffer.concat([jb, Buffer.alloc((4 - (jb.length % 4)) % 4, 0x20)]); const bb = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const h = Buffer.alloc(12); h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(12 + 8 + jb.length + 8 + bb.length, 8); const c1 = Buffer.alloc(8); c1.writeUInt32LE(jb.length, 0); c1.writeUInt32LE(0x4e4f534a, 4); const c2 = Buffer.alloc(8); c2.writeUInt32LE(bb.length, 0); c2.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([h, c1, jb, c2, bb]);
}
// Verificador independente de glTF (limites de acessores/bufferViews/indices) usado pelos testes e pelo export.
export function checkGltf(g) {
  const errs = []; const bin = Buffer.from(g.buffers[0].uri.split(',')[1], 'base64'); if (bin.length !== g.buffers[0].byteLength) errs.push('byteLength');
  for (const v of g.bufferViews) if (v.byteOffset + v.byteLength > bin.length || v.byteOffset % 4) errs.push('bufferView');
  const sizeOf = { 5126: 4, 5123: 2 }; const comps = { SCALAR: 1, VEC3: 3 };
  for (const a of g.accessors) { const v = g.bufferViews[a.bufferView]; if (a.count * comps[a.type] * sizeOf[a.componentType] > v.byteLength) errs.push('accessor'); }
  for (const m of g.meshes) for (const p of m.primitives) { const ia = g.accessors[p.indices]; const v = g.bufferViews[ia.bufferView]; const arr = new Uint16Array(bin.buffer.slice(bin.byteOffset + v.byteOffset, bin.byteOffset + v.byteOffset + ia.count * 2)); const vc = g.accessors[p.attributes.POSITION].count; for (const i of arr) if (i >= vc) { errs.push('indice fora'); break; } }
  return errs;
}

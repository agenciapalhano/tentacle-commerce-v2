// Modelo de documentos do Design Studio: validacao por ambiente (DS-02..DS-15), render SVG, rasterizador simples e exportadores.
// Documentos sao dados puros e versionaveis; nada aqui executa codigo do usuario. Cores aceitam token de marca ($brand.nome).
import { encodePng, decodePng, applyRasterOps, solid, gradient, RASTER_OPS, mixWav, toSrt, toVtt, writePdf, buildGltf, checkGltf, toGlb } from './media.js';
import { cleanPage } from '../builder.js';

export const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
export const ENVS = Object.freeze({
  'DS-02': { name: 'Brand Studio', kind: 'scene2d' }, 'DS-03': { name: 'Graphic Studio', kind: 'scene2d' }, 'DS-04': { name: 'UI/UX Studio', kind: 'scene2d' }, 'DS-05': { name: 'Image Studio', kind: 'image' },
  'DS-06': { name: 'Web Design', kind: 'web' }, 'DS-07': { name: 'Video Studio', kind: 'video' }, 'DS-08': { name: 'Motion Studio', kind: 'motion' }, 'DS-09': { name: '3D Studio', kind: 'scene3d' },
  'DS-10': { name: 'Audio Studio', kind: 'audio' }, 'DS-11': { name: 'Social Design', kind: 'scene2d' }, 'DS-12': { name: 'Presentation Studio', kind: 'slides' }, 'DS-13': { name: 'Campaign Studio', kind: 'campaign' },
  'DS-14': { name: 'Template Studio', kind: 'template' }, 'DS-15': { name: 'Prototype Studio', kind: 'prototype' },
});
// Lacunas declaradas por ambiente (exibidas na UI e no relatorio; nada disto e prometido como pronto)
export const LIMITS = Object.freeze({
  'DS-02': ['PDF do manual e SVG/tokens sao reais; fontes licenciadas dependem de upload com licenca', 'PNG de logotipo com texto/curvas nao e rasterizado'],
  'DS-03': ['sem operacoes booleanas de vetor, CMYK, ICC, bleed ou PDF/X', 'PNG so rasteriza retangulos, elipses e imagens PNG'],
  'DS-04': ['sem auto layout nem integracao Penpot (candidato nao avaliado)', 'handoff gera tokens e verificacao de contraste; codigo gerado nao existe'],
  'DS-05': ['sem inpainting/outpainting/upscale/geracao por IA (dependem de Image Gateway, GPU e licencas)', 'operacoes locais de raster sobre PNG'],
  'DS-06': ['usa o motor de sanitizacao do Site Studio; elementos de formulario sao removidos (decisao de seguranca pendente), sem Puck/Motion/WebGL'],
  'DS-07': ['render real depende de ffmpeg no host; sem ffmpeg o job fica bloqueado', 'sem proxy, transcricao (whisper.cpp) nem importacao de midia externa'],
  'DS-08': ['sem Lottie, GSAP ou render 3D; PNG por quadro so com formas simples'],
  'DS-09': ['viewport/edicao 3D no navegador nao implementados; so cena de primitivas e export glTF', 'sem Blender'],
  'DS-10': ['so tons sinteticos e silencio; sem gravacao, efeitos ou importacao de audio'],
  'DS-11': ['sem publicacao em redes; so pecas e formatos'],
  'DS-12': ['PPTX nativo editavel (texto, formas, tabelas, imagens PNG/JPEG/GIF); sem notas do orador, animacoes/transicoes, WebP nem graficos nativos'],
  'DS-13': ['sem disparo/publicacao; so conceito, briefing, pecas e revisao'],
  'DS-14': ['templates por editor com slots; sem marketplace'],
  'DS-15': ['simulacao identificada; sem handoff de codigo gerado'],
});
const ID = /^[\w-]{1,40}$/; const COLOR = /^(#[0-9a-fA-F]{3,8}|\$[a-z][\w.-]{0,40}|none|transparent)$/; const PATH_D = /^[MmLlHhVvCcSsQqTtAaZz0-9eE+\-., ]{1,4000}$/;
const FONTS = ['sans-serif', 'serif', 'monospace'];
const num = (v, f, lo = -100000, hi = 100000) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw bad('BAD_REQUEST', f); return v; };
const str = (v, f, max = 500) => { if (typeof v !== 'string' || v.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(v)) throw bad('BAD_REQUEST', f); return v; };
const id = (v, f) => { if (typeof v !== 'string' || !ID.test(v)) throw bad('BAD_REQUEST', f); return v; };
const color = (v, f) => { if (typeof v !== 'string' || !COLOR.test(v)) throw bad('BAD_REQUEST', f); return v; };
const uniq = (arr, f) => { const s = new Set(arr.map((x) => x.id)); if (s.size !== arr.length) throw bad('BAD_REQUEST', `${f} com id duplicado`); };

export function validateItem(it, f = 'item') {
  if (!it || typeof it !== 'object') throw bad('BAD_REQUEST', f);
  id(it.id, `${f}.id`); if (!['rect', 'ellipse', 'line', 'path', 'text', 'image', 'table'].includes(it.type)) throw bad('BAD_REQUEST', `${f}.type`);
  const o = { id: it.id, type: it.type, x: num(it.x ?? 0, `${f}.x`), y: num(it.y ?? 0, `${f}.y`), rotation: num(it.rotation ?? 0, `${f}.rotation`, -360, 360), opacity: num(it.opacity ?? 1, `${f}.opacity`, 0, 1), hidden: Boolean(it.hidden), locked: Boolean(it.locked) };
  if (it.name != null) o.name = str(it.name, `${f}.name`, 80); if (it.groupId != null) o.groupId = id(it.groupId, `${f}.groupId`); if (it.artboard != null) o.artboard = id(it.artboard, `${f}.artboard`);
  if (it.fill != null) o.fill = color(it.fill, `${f}.fill`); if (it.stroke != null) o.stroke = color(it.stroke, `${f}.stroke`); if (it.strokeWidth != null) o.strokeWidth = num(it.strokeWidth, `${f}.strokeWidth`, 0, 1000);
  if (it.component != null) o.component = id(it.component, `${f}.component`); if (it.variant != null) o.variant = id(it.variant, `${f}.variant`);
  if (it.slot != null) o.slot = { name: id(it.slot.name, `${f}.slot.name`), kind: ['text', 'image', 'color'].includes(it.slot.kind) ? it.slot.kind : (() => { throw bad('BAD_REQUEST', `${f}.slot.kind`); })() };
  if (['rect', 'ellipse', 'image'].includes(o.type)) { o.w = num(it.w ?? 0, `${f}.w`, 0, 100000); o.h = num(it.h ?? 0, `${f}.h`, 0, 100000); if (o.type === 'rect' && it.radius != null) o.radius = num(it.radius, `${f}.radius`, 0, 10000); }
  if (o.type === 'line') { o.x2 = num(it.x2 ?? 0, `${f}.x2`); o.y2 = num(it.y2 ?? 0, `${f}.y2`); }
  if (o.type === 'path') { if (typeof it.d !== 'string' || !PATH_D.test(it.d)) throw bad('BAD_REQUEST', `${f}.d`); o.d = it.d; }
  if (o.type === 'text') { o.text = str(it.text ?? '', `${f}.text`); o.fontSize = num(it.fontSize ?? 16, `${f}.fontSize`, 1, 1000); o.fontFamily = str(it.fontFamily ?? 'sans-serif', `${f}.fontFamily`, 60); o.fontWeight = [400, 700].includes(it.fontWeight) ? it.fontWeight : 400; o.align = ['start', 'middle', 'end'].includes(it.align) ? it.align : 'start'; }
  if (o.type === 'image') o.assetId = id(it.assetId, `${f}.assetId`);
  if (o.type === 'table') {
    if (!Array.isArray(it.rows) || !it.rows.length || it.rows.length > 30 || it.rows.some((r) => !Array.isArray(r) || r.length !== it.rows[0].length || r.length < 1 || r.length > 12)) throw bad('BAD_REQUEST', `${f}.rows`);
    o.rows = it.rows.map((r) => r.map((c) => str(String(c ?? ''), `${f}.rows`, 200))); o.w = num(it.w ?? 400, `${f}.w`, 1, 100000); o.rowH = num(it.rowH ?? 32, `${f}.rowH`, 4, 1000); o.fontSize = num(it.fontSize ?? 14, `${f}.fontSize`, 1, 200);
    if (it.headerFill != null) o.headerFill = color(it.headerFill, `${f}.headerFill`); if (it.colW != null) { if (!Array.isArray(it.colW) || it.colW.length !== o.rows[0].length) throw bad('BAD_REQUEST', `${f}.colW`); o.colW = it.colW.map((v) => num(v, `${f}.colW`, 1, 100000)); }
  }
  return o;
}
const canvasOf = (c) => { if (!c || typeof c !== 'object') throw bad('BAD_REQUEST', 'canvas'); return { w: num(c.w, 'canvas.w', 1, 20000), h: num(c.h, 'canvas.h', 1, 20000), bg: c.bg == null ? '#ffffff' : color(c.bg, 'canvas.bg'), dpi: c.dpi == null ? 72 : num(c.dpi, 'canvas.dpi', 36, 1200) }; };
const items2d = (items) => { if (!Array.isArray(items) || items.length > 2000) throw bad('BAD_REQUEST', 'items'); const out = items.map((x, i) => validateItem(x, `items[${i}]`)); uniq(out, 'items'); return out; };

export const SOCIAL_FORMATS = Object.freeze({ 'post-quadrado': { w: 1080, h: 1080, safe: 60 }, 'post-retrato': { w: 1080, h: 1350, safe: 60 }, story: { w: 1080, h: 1920, safe: 250 }, capa: { w: 1640, h: 624, safe: 80 }, carrossel: { w: 1080, h: 1350, safe: 60 } });

// ---------------- validadores por tipo de ambiente ----------------
export function validateDoc(env, d) {
  const kind = ENVS[env]?.kind; if (!kind) throw bad('BAD_REQUEST', 'ambiente');
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw bad('BAD_REQUEST', 'documento');
  if (kind === 'scene2d') {
    const out = { canvas: canvasOf(d.canvas ?? { w: 1080, h: 1080 }), items: items2d(d.items ?? []) };
    if (env === 'DS-02') { out.brand = { name: str(d.brand?.name ?? 'Marca', 'brand.name', 80) }; out.manual = { sections: (d.manual?.sections ?? []).slice(0, 30).map((s) => ({ title: str(s.title, 'manual.title', 80), body: str(s.body ?? '', 'manual.body', 2000) })) }; }
    if (env === 'DS-04') { const ab = d.artboards ?? []; if (!Array.isArray(ab) || ab.length > 50) throw bad('BAD_REQUEST', 'artboards'); out.artboards = ab.map((a) => ({ id: id(a.id, 'artboard.id'), name: str(a.name ?? a.id, 'artboard.name', 80), x: num(a.x ?? 0, 'artboard.x'), y: num(a.y ?? 0, 'artboard.y'), w: num(a.w, 'artboard.w', 1, 20000), h: num(a.h, 'artboard.h', 1, 20000), bg: a.bg == null ? '#ffffff' : color(a.bg, 'artboard.bg') })); uniq(out.artboards, 'artboards'); for (const it of out.items) if (it.artboard && !out.artboards.some((a) => a.id === it.artboard)) throw bad('BAD_REQUEST', `artboard ${it.artboard} inexistente`);
      const cp = d.components ?? []; if (!Array.isArray(cp) || cp.length > 100) throw bad('BAD_REQUEST', 'components'); out.components = cp.map((c) => ({ id: id(c.id, 'component.id'), name: str(c.name ?? c.id, 'component.name', 80), variants: (c.variants ?? []).slice(0, 20).map((v) => ({ id: id(v.id, 'variant.id'), fill: v.fill == null ? undefined : color(v.fill, 'variant.fill') })) })); }
    if (env === 'DS-11') { const fm = d.format ?? 'post-quadrado'; if (!SOCIAL_FORMATS[fm]) throw bad('BAD_REQUEST', 'format'); out.format = fm; out.canvas = { ...out.canvas, w: SOCIAL_FORMATS[fm].w, h: SOCIAL_FORMATS[fm].h }; }
    return out;
  }
  if (kind === 'image') {
    const s = d.source ?? { kind: 'synthetic', w: 320, h: 200, from: [30, 90, 160], to: [220, 160, 60] }; let source;
    if (s.kind === 'asset') source = { kind: 'asset', assetId: id(s.assetId, 'source.assetId') };
    else if (s.kind === 'synthetic') source = { kind: 'synthetic', w: num(s.w, 'source.w', 1, 2000), h: num(s.h, 'source.h', 1, 2000), from: (s.from ?? [0, 0, 0]).map((v) => num(v, 'from', 0, 255)), to: (s.to ?? [255, 255, 255]).map((v) => num(v, 'to', 0, 255)) };
    else throw bad('BAD_REQUEST', 'source.kind');
    const ops = d.ops ?? []; if (!Array.isArray(ops) || ops.length > 50) throw bad('BAD_REQUEST', 'ops');
    return { source, ops: ops.map((o) => { if (!RASTER_OPS.includes(o?.op)) throw bad('BAD_REQUEST', `operacao ${o?.op}`); return { ...o }; }), rights: d.rights ? { owner: str(d.rights.owner ?? '', 'rights.owner', 80), license: str(d.rights.license ?? '', 'rights.license', 80) } : null };
  }
  if (kind === 'web') {
    const pages = d.pages ?? []; if (!Array.isArray(pages) || !pages.length || pages.length > 30) throw bad('BAD_REQUEST', 'pages');
    const out = pages.map((p) => ({ id: id(p.id, 'page.id'), title: str(p.title ?? p.id, 'page.title', 120), ...cleanPage({ html: String(p.html ?? ''), css: String(p.css ?? '') }) })); uniq(out, 'pages'); return { pages: out };
  }
  if (kind === 'video') {
    const fps = num(d.fps ?? 30, 'fps', 1, 60); const w = num(d.w ?? 640, 'w', 16, 3840); const h = num(d.h ?? 360, 'h', 16, 2160); const tracks = d.tracks ?? []; if (!Array.isArray(tracks) || tracks.length > 12) throw bad('BAD_REQUEST', 'tracks');
    const out = tracks.map((t) => { const cl = (t.clips ?? []).map((c) => ({ id: id(c.id, 'clip.id'), kind: ['color', 'tone', 'caption', 'silence'].includes(c.kind) ? c.kind : (() => { throw bad('BAD_REQUEST', 'clip.kind'); })(), start: num(c.start, 'clip.start', 0, 3600), dur: num(c.dur, 'clip.dur', 0.04, 3600), ...(c.color ? { color: color(c.color, 'clip.color') } : {}), ...(c.freq ? { freq: num(c.freq, 'clip.freq', 20, 20000) } : {}), ...(c.text != null ? { text: str(c.text, 'clip.text', 300) } : {}), ...(c.transition ? { transition: ['cut', 'fade'].includes(c.transition) ? c.transition : (() => { throw bad('BAD_REQUEST', 'clip.transition'); })() } : {}) })); uniq(cl, 'clips');
      const sorted = [...cl].sort((a, b) => a.start - b.start); for (let i = 1; i < sorted.length; i++) if (sorted[i].start < sorted[i - 1].start + sorted[i - 1].dur - 1e-9) throw bad('BAD_REQUEST', `clips sobrepostos na faixa ${t.id}`);
      return { id: id(t.id, 'track.id'), type: ['video', 'audio', 'caption'].includes(t.type) ? t.type : (() => { throw bad('BAD_REQUEST', 'track.type'); })(), clips: cl }; }); uniq(out, 'tracks'); return { fps, w, h, tracks: out };
  }
  if (kind === 'motion') {
    const dur = num(d.duration ?? 2, 'duration', 0.1, 60); const fps = num(d.fps ?? 24, 'fps', 1, 60); const layers = d.layers ?? []; if (!Array.isArray(layers) || layers.length > 100) throw bad('BAD_REQUEST', 'layers');
    const out = layers.map((l) => { const base = validateItem({ ...l.shape, id: l.id }, 'layer'); if (!['rect', 'ellipse', 'text'].includes(base.type)) throw bad('BAD_REQUEST', 'layer.shape'); const kf = {};
      for (const [prop, arr] of Object.entries(l.keyframes ?? {})) { if (!['x', 'y', 'opacity', 'rotation', 'w', 'h'].includes(prop)) throw bad('BAD_REQUEST', `keyframe ${prop}`); if (!Array.isArray(arr) || arr.length > 50) throw bad('BAD_REQUEST', 'keyframes'); kf[prop] = arr.map((k) => ({ t: num(k.t, 'kf.t', 0, dur), v: num(k.v, 'kf.v'), ease: ['linear', 'in', 'out', 'inout'].includes(k.ease ?? 'linear') ? (k.ease ?? 'linear') : (() => { throw bad('BAD_REQUEST', 'kf.ease'); })() })).sort((a, b) => a.t - b.t); }
      return { id: base.id, shape: base, keyframes: kf }; }); uniq(out, 'layers');
    return { canvas: canvasOf(d.canvas ?? { w: 640, h: 360 }), duration: dur, fps, loop: Boolean(d.loop), layers: out };
  }
  if (kind === 'scene3d') {
    const objs = d.objects ?? []; if (!Array.isArray(objs) || objs.length > 200) throw bad('BAD_REQUEST', 'objects'); const vec = (v, f, def) => { const a = v ?? def; if (!Array.isArray(a) || a.length !== 3) throw bad('BAD_REQUEST', f); return a.map((n) => num(n, f, -10000, 10000)); };
    const out = objs.map((o) => { if (!['box', 'plane', 'sphere'].includes(o.type)) throw bad('BAD_REQUEST', 'object.type'); return { id: id(o.id, 'object.id'), type: o.type, position: vec(o.position, 'position', [0, 0, 0]), rotation: vec(o.rotation, 'rotation', [0, 0, 0]), scale: vec(o.scale, 'scale', [1, 1, 1]), material: { color: color(o.material?.color ?? '#cccccc', 'material.color'), metallic: num(o.material?.metallic ?? 0, 'metallic', 0, 1), roughness: num(o.material?.roughness ?? 0.8, 'roughness', 0, 1) } }; }); uniq(out, 'objects');
    return { objects: out, camera: { position: vec(d.camera?.position, 'camera.position', [0, 1, 5]), fov: num(d.camera?.fov ?? 50, 'fov', 10, 120) }, lights: (d.lights ?? []).slice(0, 8).map((l) => ({ id: id(l.id, 'light.id'), color: color(l.color ?? '#ffffff', 'light.color'), intensity: num(l.intensity ?? 1, 'light.intensity', 0, 100) })) };
  }
  if (kind === 'audio') {
    const tracks = d.tracks ?? []; if (!Array.isArray(tracks) || tracks.length > 16) throw bad('BAD_REQUEST', 'tracks');
    const out = tracks.map((t) => ({ id: id(t.id, 'track.id'), gain: num(t.gain ?? 1, 'gain', 0, 2), mute: Boolean(t.mute), clips: (t.clips ?? []).slice(0, 100).map((c) => ({ id: id(c.id, 'clip.id'), kind: ['tone', 'silence'].includes(c.kind) ? c.kind : (() => { throw bad('BAD_REQUEST', 'clip.kind'); })(), start: num(c.start, 'clip.start', 0, 120), dur: num(c.dur, 'clip.dur', 0.01, 120), freq: num(c.freq ?? 440, 'clip.freq', 20, 12000), gain: num(c.gain ?? 1, 'clip.gain', 0, 2), fadeIn: num(c.fadeIn ?? 0, 'fadeIn', 0, 60), fadeOut: num(c.fadeOut ?? 0, 'fadeOut', 0, 60) })) })); uniq(out, 'tracks'); return { sampleRate: [8000, 22050, 44100].includes(d.sampleRate) ? d.sampleRate : 22050, tracks: out };
  }
  if (kind === 'slides') {
    const slides = d.slides ?? []; if (!Array.isArray(slides) || slides.length > 100) throw bad('BAD_REQUEST', 'slides'); const out = slides.map((s) => ({ id: id(s.id, 'slide.id'), layout: ['title', 'content', 'blank'].includes(s.layout ?? 'content') ? (s.layout ?? 'content') : (() => { throw bad('BAD_REQUEST', 'slide.layout'); })(), items: items2d(s.items ?? []), notes: str(s.notes ?? '', 'notes', 2000) })); uniq(out, 'slides'); return { canvas: { w: 960, h: 540, bg: d.canvas?.bg ? color(d.canvas.bg, 'bg') : '#ffffff' }, slides: out };
  }
  if (kind === 'campaign') {
    const b = d.brief ?? {}; return { brief: { objective: str(b.objective ?? '', 'objective', 500), audience: str(b.audience ?? '', 'audience', 300), message: str(b.message ?? '', 'message', 500) }, pieces: (d.pieces ?? []).slice(0, 50).map((p) => ({ id: id(p.id, 'piece.id'), channel: ['social', 'email', 'site', 'impresso', 'video'].includes(p.channel) ? p.channel : (() => { throw bad('BAD_REQUEST', 'piece.channel'); })(), docId: p.docId == null ? null : id(p.docId, 'piece.docId'), status: ['planejada', 'em_producao', 'em_revisao', 'aprovada'].includes(p.status ?? 'planejada') ? (p.status ?? 'planejada') : (() => { throw bad('BAD_REQUEST', 'piece.status'); })() })) };
  }
  if (kind === 'template') {
    if (ENVS[d.targetEnv]?.kind !== 'scene2d') throw bad('BAD_REQUEST', 'targetEnv (2D)');
    const inner = validateDoc(d.targetEnv, { canvas: d.canvas, items: d.items, format: d.format });
    return { targetEnv: d.targetEnv, rights: { license: str(d.rights?.license ?? '', 'rights.license', 80), owner: str(d.rights?.owner ?? '', 'rights.owner', 80) }, canvas: inner.canvas, items: inner.items };
  }
  if (kind === 'prototype') {
    const screens = d.screens ?? []; if (!Array.isArray(screens) || screens.length > 100) throw bad('BAD_REQUEST', 'screens');
    const out = screens.map((s) => ({ id: id(s.id, 'screen.id'), name: str(s.name ?? s.id, 'screen.name', 80), docId: s.docId == null ? null : id(s.docId, 'screen.docId'), body: str(s.body ?? '', 'screen.body', 600), hotspots: (s.hotspots ?? []).slice(0, 50).map((h) => ({ id: id(h.id, 'hotspot.id'), label: str(h.label ?? '', 'hotspot.label', 80), target: id(h.target, 'hotspot.target') })) })); uniq(out, 'screens');
    for (const s of out) for (const h of s.hotspots) if (!out.some((x) => x.id === h.target)) throw bad('BAD_REQUEST', `link ${h.id} aponta para tela inexistente`);
    const start = d.start ?? out[0]?.id; if (out.length && !out.some((s) => s.id === start)) throw bad('BAD_REQUEST', 'start'); return { screens: out, start: start ?? null, simulation: true };
  }
  throw bad('BAD_REQUEST', 'ambiente');
}

// ---------------- render ----------------
const escX = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function resolveColor(v, tokens, warnings) { if (v == null) return null; if (v.startsWith('$')) { const t = tokens?.colors?.[v.slice(1).replace(/^brand\./, '')]; if (!t) { warnings.push(`TOKEN_MISSING:${v}`); return '#000000'; } return t; } return v; }
export function expandTables(items) {
  return items.flatMap((it) => {
    if (it.type !== 'table') return [it]; const out = []; const cols = it.rows[0].length; const cw = it.colW ?? Array(cols).fill(it.w / cols); let y = it.y;
    it.rows.forEach((row, ri) => { let x0 = it.x; row.forEach((t, ci) => { const hdr = ri === 0 && it.headerFill; out.push({ id: `${it.id}-r${ri}c${ci}`, type: 'rect', x: x0, y, w: cw[ci], h: it.rowH, fill: hdr ? it.headerFill : (it.fill ?? 'none'), stroke: it.stroke ?? '#999999', strokeWidth: 1, opacity: it.opacity, rotation: 0, hidden: it.hidden }); out.push({ id: `${it.id}-t${ri}c${ci}`, type: 'text', x: x0 + 6, y: y + Math.max(0, (it.rowH - it.fontSize) / 2 - 2), text: t, fontSize: it.fontSize, fontFamily: 'sans-serif', fontWeight: ri === 0 ? 700 : 400, align: 'start', fill: hdr ? '#ffffff' : '#000000', opacity: it.opacity, rotation: 0, hidden: it.hidden }); x0 += cw[ci]; }); y += it.rowH; });
    return out;
  });
}
export function renderSvg(canvas, items0, { tokens = {}, assets = {}, brandFonts = [], animations = {} } = {}) {
  const items = expandTables(items0); const warnings = []; const body = []; let cur = null;
  const emit = (s) => { const an = animations[cur]; if (!an) return body.push(s); body.push(s.endsWith('/>') ? `${s.slice(0, -2)}>${an}</${/^<(\w+)/.exec(s)[1]}>` : s.replace(/<\/(\w+)>$/, `${an}</$1>`)); };
  for (const it of items) {
    cur = it.id;
    if (it.hidden) continue; const f = resolveColor(it.fill, tokens, warnings); const s = resolveColor(it.stroke, tokens, warnings);
    const attrs = `${f ? ` fill="${escX(f)}"` : ' fill="none"'}${s ? ` stroke="${escX(s)}" stroke-width="${it.strokeWidth ?? 1}"` : ''}${it.opacity !== 1 ? ` opacity="${it.opacity}"` : ''}`;
    const rot = it.rotation ? ` transform="rotate(${it.rotation} ${it.x + (it.w ?? 0) / 2} ${it.y + (it.h ?? 0) / 2})"` : '';
    const dataId = ` data-id="${escX(it.id)}"`;
    if (it.type === 'rect') emit(`<rect${dataId} x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}"${it.radius ? ` rx="${it.radius}"` : ''}${attrs}${rot}/>`);
    else if (it.type === 'ellipse') emit(`<ellipse${dataId} cx="${it.x + it.w / 2}" cy="${it.y + it.h / 2}" rx="${it.w / 2}" ry="${it.h / 2}"${attrs}${rot}/>`);
    else if (it.type === 'line') emit(`<line${dataId} x1="${it.x}" y1="${it.y}" x2="${it.x2}" y2="${it.y2}" stroke="${escX(s ?? '#000000')}" stroke-width="${it.strokeWidth ?? 1}"${it.opacity !== 1 ? ` opacity="${it.opacity}"` : ''}/>`);
    else if (it.type === 'path') emit(`<path${dataId} d="${escX(it.d)}"${attrs} transform="translate(${it.x} ${it.y})${it.rotation ? ` rotate(${it.rotation})` : ''}"/>`);
    else if (it.type === 'text') {
      const fam = FONTS.includes(it.fontFamily) ? it.fontFamily : (brandFonts.includes(it.fontFamily) ? it.fontFamily : (warnings.push(`FONT_MISSING:${it.fontFamily}`), 'sans-serif'));
      emit(`<text${dataId} x="${it.x}" y="${it.y + it.fontSize}" font-family="${escX(fam)}" font-size="${it.fontSize}" font-weight="${it.fontWeight}" text-anchor="${it.align}"${f ? ` fill="${escX(f)}"` : ''}${it.opacity !== 1 ? ` opacity="${it.opacity}"` : ''}${rot}>${escX(it.text)}</text>`);
    } else if (it.type === 'image') {
      const a = assets[it.assetId]; if (!a) { warnings.push(`ASSET_MISSING:${it.assetId}`); emit(`<rect${dataId} x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" fill="#dddddd" stroke="#999999"/>`); }
      else emit(`<image${dataId} x="${it.x}" y="${it.y}" width="${it.w}" height="${it.h}" href="data:${a.mime};base64,${a.bytes.toString('base64')}"${it.opacity !== 1 ? ` opacity="${it.opacity}"` : ''}/>`);
    }
  }
  const bg = resolveColor(canvas.bg, tokens, warnings);
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.w}" height="${canvas.h}" viewBox="0 0 ${canvas.w} ${canvas.h}"><rect width="100%" height="100%" fill="${escX(bg)}"/>${body.join('')}</svg>`, warnings };
}
const parseHex = (h) => { const m = /^#([0-9a-f]{3}|[0-9a-f]{6})([0-9a-f]{2})?$/i.exec(h ?? ''); if (!m) return [0, 0, 0, 255]; let x = m[1]; if (x.length === 3) x = x.split('').map((c) => c + c).join(''); const n = parseInt(x, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, m[2] ? parseInt(m[2], 16) : 255]; };
// Rasterizador simples: retangulos, elipses (com alfa) e imagens PNG. Itens nao suportados geram aviso (nada e inventado).
export function rasterize(canvas, items0, { tokens = {}, assets = {} } = {}, scale = 1) {
  const items = expandTables(items0); const warnings = []; const W = Math.max(1, Math.round(canvas.w * scale)); const H = Math.max(1, Math.round(canvas.h * scale)); if (W * H > 16_000_000) throw bad('BAD_REQUEST', 'tamanho de export acima do limite');
  const bg = parseHex(resolveColor(canvas.bg, tokens, warnings)); const img = solid(W, H, bg);
  const blend = (i, [r, g, b, a], op) => { const al = (a / 255) * op; for (const [k, v] of [[0, r], [1, g], [2, b]]) img.data[i + k] = Math.round(img.data[i + k] * (1 - al) + v * al); img.data[i + 3] = 255; };
  for (const it of items) {
    if (it.hidden) continue;
    if (it.type === 'rect' || it.type === 'ellipse') {
      if (it.rotation) warnings.push(`ROTATION_IGNORED:${it.id}`); const c = parseHex(resolveColor(it.fill ?? '#000000', tokens, warnings)); const x0 = Math.round(it.x * scale); const y0 = Math.round(it.y * scale); const w = Math.round(it.w * scale); const h = Math.round(it.h * scale);
      for (let y = Math.max(0, y0); y < Math.min(H, y0 + h); y++) for (let x = Math.max(0, x0); x < Math.min(W, x0 + w); x++) { if (it.type === 'ellipse' && ((x - (x0 + w / 2 - 0.5)) / (w / 2)) ** 2 + ((y - (y0 + h / 2 - 0.5)) / (h / 2)) ** 2 > 1) continue; blend((y * W + x) * 4, c, it.opacity); }
    } else if (it.type === 'image') {
      const a = assets[it.assetId]; if (!a || a.mime !== 'image/png') { warnings.push(`IMAGE_NOT_RASTERIZED:${it.id}`); continue; }
      const src = applyRasterOps(decodePng(a.bytes), [{ op: 'resize', w: Math.max(1, Math.round(it.w * scale)), h: Math.max(1, Math.round(it.h * scale)) }]); const x0 = Math.round(it.x * scale); const y0 = Math.round(it.y * scale);
      for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) { const X = x0 + x; const Y = y0 + y; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const p = (y * src.w + x) * 4; blend((Y * W + X) * 4, [src.data[p], src.data[p + 1], src.data[p + 2], src.data[p + 3]], it.opacity); }
    } else warnings.push(`ITEM_NOT_RASTERIZED:${it.type}:${it.id}`);
  }
  return { png: encodePng(img), width: W, height: H, warnings };
}
export function renderImageDoc(doc, assets) {
  let src; if (doc.source.kind === 'synthetic') src = gradient(doc.source.w, doc.source.w === 0 ? 1 : doc.source.h, doc.source.from, doc.source.to);
  else { const a = assets[doc.source.assetId]; if (!a) throw bad('NOT_FOUND', 'asset de origem'); if (a.mime !== 'image/png') throw bad('BAD_REQUEST', 'origem precisa ser PNG (JPEG/WebP ainda nao decodificados)'); src = decodePng(a.bytes); }
  const out = applyRasterOps(src, doc.ops); return { before: { w: src.w, h: src.h }, after: { w: out.w, h: out.h }, png: encodePng(out), beforePng: encodePng(src) };
}

// ---------------- movimento: avaliacao de keyframes e SVG animado ----------------
const EASE = { linear: (t) => t, in: (t) => t * t, out: (t) => 1 - (1 - t) ** 2, inout: (t) => (t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2) };
export function valueAt(kfs, t, fallback) { if (!kfs?.length) return fallback; if (t <= kfs[0].t) return kfs[0].v; const last = kfs.at(-1); if (t >= last.t) return last.v; for (let i = 1; i < kfs.length; i++) if (t <= kfs[i].t) { const a = kfs[i - 1]; const b = kfs[i]; const u = b.t === a.t ? 1 : (t - a.t) / (b.t - a.t); return a.v + (b.v - a.v) * EASE[b.ease](u); } return last.v; }
export function motionFrame(doc, t) { return doc.layers.map((l) => ({ ...l.shape, ...Object.fromEntries(['x', 'y', 'opacity', 'rotation', 'w', 'h'].map((p) => [p, valueAt(l.keyframes[p], t, l.shape[p] ?? (p === 'opacity' ? 1 : 0))])) })); }
export function motionSvg(doc, ctx) {
  const animations = {};
  for (const l of doc.layers) { const parts = []; for (const [p, kfs] of Object.entries(l.keyframes)) { if (kfs.length < 2 || !['x', 'y', 'opacity'].includes(p)) continue; const ell = l.shape.type === 'ellipse'; const attr = p === 'opacity' ? 'opacity' : (ell ? (p === 'x' ? 'cx' : 'cy') : p); const off = ell && p !== 'opacity' ? (p === 'x' ? (l.shape.w ?? 0) / 2 : (l.shape.h ?? 0) / 2) : 0; parts.push(`<animate attributeName="${attr}" values="${kfs.map((k) => k.v + off).join(';')}" keyTimes="${kfs.map((k) => (k.t / doc.duration).toFixed(4)).join(';')}" dur="${doc.duration}s" repeatCount="${doc.loop ? 'indefinite' : '1'}" fill="freeze"/>`); } if (parts.length) animations[l.id] = parts.join(''); }
  return renderSvg(doc.canvas, motionFrame(doc, 0), { ...ctx, animations });
}

// ---------------- exportadores por ambiente ----------------
export function contrastRatio(a, b) { const lum = ([r, g, b2]) => { const f = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b2); }; const L1 = lum(parseHex(a)); const L2 = lum(parseHex(b)); return Math.round(((Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05)) * 100) / 100; }
export function tokensCss(tokens) { const l = [':root {']; for (const [k, v] of Object.entries(tokens?.colors ?? {})) l.push(`  --color-${k}: ${v};`); for (const [k, v] of Object.entries(tokens?.spacing ?? {})) l.push(`  --space-${k}: ${v}px;`); l.push('}'); return l.join('\n'); }
export function uiHandoff(doc, tokens) {
  const warnings = []; const artboards = doc.artboards.map((a) => ({ ...a, items: doc.items.filter((i) => i.artboard === a.id).map((i) => ({ id: i.id, type: i.type, x: i.x, y: i.y, w: i.w, h: i.h, fill: resolveColor(i.fill, tokens, warnings), text: i.text, component: i.component ?? null })) }));
  const contrast = []; for (const a of doc.artboards) for (const i of doc.items.filter((x) => x.artboard === a.id && x.type === 'text')) { const ratio = contrastRatio(resolveColor(i.fill ?? '#000000', tokens, warnings), resolveColor(a.bg, tokens, warnings)); contrast.push({ item: i.id, artboard: a.id, ratio, passesAA: ratio >= (i.fontSize >= 24 ? 3 : 4.5) }); }
  return { artboards, components: doc.components, tokens: tokens ?? {}, contrast, warnings };
}
export function socialVariants(doc) { // reaplica a peca mestre nos demais formatos (escala proporcional pelo menor fator) e verifica area segura
  const out = {}; for (const [name, f] of Object.entries(SOCIAL_FORMATS)) { const s = Math.min(f.w / doc.canvas.w, f.h / doc.canvas.h); const ox = (f.w - doc.canvas.w * s) / 2; const oy = (f.h - doc.canvas.h * s) / 2; const items = doc.items.map((i) => ({ ...i, x: i.x * s + ox, y: i.y * s + oy, w: i.w != null ? i.w * s : i.w, h: i.h != null ? i.h * s : i.h, fontSize: i.fontSize != null ? i.fontSize * s : i.fontSize }));
    const unsafe = items.filter((i) => i.type !== 'text' ? false : i.x < f.safe || i.y < f.safe || i.y + (i.fontSize ?? 0) > f.h - f.safe).map((i) => i.id); out[name] = { canvas: { ...doc.canvas, w: f.w, h: f.h }, items, safeAreaViolations: unsafe }; } return out; }
export function slidesHtml(doc, ctx) {
  const parts = doc.slides.map((s, i) => { const r = renderSvg({ w: doc.canvas.w, h: doc.canvas.h, bg: doc.canvas.bg }, s.items, ctx); return `<section id="s${i + 1}" aria-label="Slide ${i + 1}">${r.svg}<aside>${escX(s.notes)}</aside></section>`; });
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Apresentacao</title><style>body{margin:0;background:#222;font-family:sans-serif}section{margin:16px auto;max-width:960px;background:#fff}section svg{width:100%;height:auto;display:block}aside{display:none}@media print{section{page-break-after:always}}</style></head><body>${parts.join('')}</body></html>`;
}
export function slidesPdf(doc, title) { return writePdf(doc.slides.map((s) => ({ w: doc.canvas.w, h: doc.canvas.h, items: [{ type: 'rect', x: 0, y: 0, w: doc.canvas.w, h: doc.canvas.h, fill: doc.canvas.bg }, ...expandTables(s.items).filter((i) => ['rect', 'text', 'line'].includes(i.type)).map((i) => ({ ...i, fill: i.fill?.startsWith('$') ? '#000000' : i.fill, stroke: i.stroke?.startsWith('$') ? '#000000' : i.stroke }))] })), { title }); }
export function prototypeHtml(doc) { // navegavel com CSS :target (sem JavaScript); rotulado como simulacao
  const screens = doc.screens.map((s) => `<section id="${escX(s.id)}" class="screen"><h1>${escX(s.name)}</h1><p>${escX(s.body)}</p><nav>${s.hotspots.map((h) => `<a href="#${escX(h.target)}">${escX(h.label || h.target)}</a>`).join(' ')}</nav></section>`);
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Prototipo (simulacao)</title><style>.screen{display:none;padding:24px;font-family:sans-serif}.screen:target{display:block}.banner{background:#fde68a;padding:6px 12px;font:14px sans-serif}nav a{margin-right:12px}${doc.start ? `.screen#${escX(doc.start)}{display:block}body:has(.screen:target) .screen#${escX(doc.start)}:not(:target){display:none}` : ''}</style></head><body><div class="banner">Simulacao de prototipo - nao e um produto real</div>${screens.join('')}</body></html>`;
}
export function prototypeReport(doc) { const reach = new Set(doc.start ? [doc.start] : []); const q = [...reach]; while (q.length) { const cur = q.pop(); const s = doc.screens.find((x) => x.id === cur); for (const h of s?.hotspots ?? []) if (!reach.has(h.target)) { reach.add(h.target); q.push(h.target); } } return { reachable: [...reach], unreachable: doc.screens.filter((s) => !reach.has(s.id)).map((s) => s.id), deadEnds: doc.screens.filter((s) => !s.hotspots.length).map((s) => s.id), simulation: true }; }
export function videoCues(doc) { return doc.tracks.filter((t) => t.type === 'caption').flatMap((t) => t.clips.filter((c) => c.kind === 'caption' && c.text)).sort((a, b) => a.start - b.start); }
export const videoEdl = (doc) => ({ fps: doc.fps, size: [doc.w, doc.h], duration: Math.max(0, ...doc.tracks.flatMap((t) => t.clips.map((c) => c.start + c.dur))), tracks: doc.tracks });
export { mixWav, toSrt, toVtt, writePdf, buildGltf, checkGltf, encodePng, decodePng, toGlb };

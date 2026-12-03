// Studios de construcao (TDC-CAP-09-01 Site Studio / 09-02 Commerce Studio como CONSTRUTOR de lojas).
// Guarda paginas montadas no editor visual (GrapesJS) como versoes imutaveis, higienizadas no servidor (allowlist),
// com ativacao protegida por MFA e rollback. Nao publica em dominio publico: "ativa" a versao dentro do ambiente de teste do TDC.
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { requireCap } from './entitlements.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
export const BUILD_KINDS = Object.freeze(['site', 'store']);
export const PLATFORMS = Object.freeze(['tdc', 'nuvemshop', 'loja-integrada', 'tray', 'shopify', 'woocommerce', 'vtex']);
const MAX_HTML = 300_000; const MAX_CSS = 150_000;

// ---------- higienizacao (allowlist) ----------
const TAGS = new Set('div section header footer main nav article aside h1 h2 h3 h4 h5 h6 p span a img ul ol li button strong em b i u small br hr blockquote figure figcaption picture source table thead tbody tfoot tr td th label span address time details summary'.split(' '));
const VOID = new Set(['img', 'br', 'hr', 'source']);
const ATTRS = new Set(['class', 'id', 'style', 'href', 'src', 'srcset', 'alt', 'title', 'width', 'height', 'target', 'rel', 'role', 'lang', 'colspan', 'rowspan', 'type', 'loading']);
const attrOk = (n) => ATTRS.has(n) || /^aria-[a-z-]{1,30}$/.test(n) || /^data-[a-z0-9-]{1,40}$/.test(n);
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
export function safeUrl(u, { image = false } = {}) {
  const v = unesc(String(u)).replace(/[\u0000- ]+/g, '').toLowerCase();
  if (/^(https?:|\/(?!\/)|#|mailto:|tel:)/.test(v) || /^[a-z0-9._~-][^:]*$/.test(v)) return true;
  return image && /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/.test(v);
}
export function sanitizeCss(css) {
  let out = String(css).replace(/\/\*[\s\S]*?\*\//g, '').replace(/[<>]/g, '');
  out = out.replace(/@import[^;]*;?/gi, '').replace(/@charset[^;]*;?/gi, '').replace(/expression\s*\([^)]*\)/gi, '').replace(/behavior\s*:[^;}]*/gi, '').replace(/-moz-binding\s*:[^;}]*/gi, '').replace(/javascript\s*:/gi, '');
  out = out.replace(/url\(\s*(['"]?)([^)'"]*)\1\s*\)/gi, (m, _q, u) => (safeUrl(u, { image: true }) && !/^(\/\/)/.test(u.trim()) ? `url("${u.trim().replace(/"/g, '')}")` : 'none'));
  return out.slice(0, MAX_CSS);
}
export function sanitizeHtml(html) {
  const src = String(html); const out = []; const stack = [];
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[^\s"'<>\/=]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>|[^<]+|</g;
  let m;
  while ((m = re.exec(src))) {
    const tok = m[0];
    if (tok.startsWith('<!--')) continue;
    if (!m[1]) { out.push(tok === '<' ? '&lt;' : tok.replace(/>/g, '&gt;')); continue; }
    const name = m[1].toLowerCase(); const closing = tok.startsWith('</');
    if (!TAGS.has(name)) continue; // tag fora da allowlist some (script, style, iframe, svg, form...); o texto interno de script/style tambem e descartado abaixo
    if (closing) { const i = stack.lastIndexOf(name); if (i >= 0) { while (stack.length > i) out.push(`</${stack.pop()}>`); } continue; }
    const attrs = []; const ar = /([^\s"'<>\/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g; let a; let rel = false; let blank = false;
    while ((a = ar.exec(m[2] ?? ''))) {
      const n = a[1].toLowerCase(); const raw = a[2] ?? a[3] ?? a[4] ?? ''; if (!attrOk(n) || n.startsWith('on')) continue;
      if (n === 'href' || n === 'src') { if (!safeUrl(raw, { image: n === 'src' })) continue; }
      if (n === 'srcset') { if (raw.split(',').some((p) => !safeUrl(p.trim().split(/\s+/)[0], { image: true }))) continue; }
      if (n === 'style') { attrs.push(`style="${esc(sanitizeCss(`x{${unesc(raw)}}`).replace(/^x\{/, '').replace(/\}$/, ''))}"`); continue; }
      if (n === 'target') { if (raw === '_blank') blank = true; continue; }
      if (n === 'rel') { rel = true; continue; }
      attrs.push(`${n}="${esc(unesc(raw))}"`);
    }
    if (name === 'a' && blank) attrs.push('target="_blank"');
    if (name === 'a' && (blank || rel)) attrs.push('rel="noopener noreferrer"');
    out.push(`<${name}${attrs.length ? ' ' + attrs.join(' ') : ''}>`);
    if (!VOID.has(name)) stack.push(name);
  }
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join('');
}
// remove conteudo de script/style/etc. antes de tokenizar (senao o texto do script viraria texto visivel)
const stripDangerous = (h) => String(h).replace(/<(script|style|iframe|object|embed|svg|math|template|noscript|textarea|title|form)\b[\s\S]*?(<\/\1\s*>|$)/gi, '');
export const cleanPage = ({ html, css }) => ({ html: sanitizeHtml(stripDangerous(html)).slice(0, MAX_HTML), css: sanitizeCss(css ?? '') });

// ---------- SEO (verificacao deterministica; nao e IA) ----------
export function seoReport({ html, seo }) {
  const issues = []; const title = (seo?.title ?? '').trim(); const desc = (seo?.description ?? '').trim();
  if (!title) issues.push({ id: 'title-missing', level: 'erro', msg: 'Defina o titulo da pagina.' });
  else if (title.length > 60) issues.push({ id: 'title-long', level: 'aviso', msg: `Titulo com ${title.length} caracteres (ideal ate 60).` });
  if (!desc) issues.push({ id: 'desc-missing', level: 'erro', msg: 'Defina a meta descricao.' });
  else if (desc.length > 160) issues.push({ id: 'desc-long', level: 'aviso', msg: `Descricao com ${desc.length} caracteres (ideal ate 160).` });
  const h1 = (html.match(/<h1[\s>]/g) ?? []).length;
  if (h1 === 0) issues.push({ id: 'h1-missing', level: 'erro', msg: 'A pagina precisa de um titulo principal (h1).' });
  if (h1 > 1) issues.push({ id: 'h1-many', level: 'aviso', msg: 'Use apenas um h1 por pagina.' });
  const imgs = html.match(/<img\b[^>]*>/g) ?? []; const noAlt = imgs.filter((t) => !/\balt="[^"]+"/.test(t)).length;
  if (noAlt) issues.push({ id: 'img-alt', level: 'aviso', msg: `${noAlt} imagem(ns) sem texto alternativo.` });
  return { ok: !issues.some((i) => i.level === 'erro'), issues };
}

// ---------- persistencia ----------
const build = (engine, principal, id, action) => {
  const b = engine.db.prepare('SELECT * FROM builds WHERE id=?').get(id);
  if (!b || b.org_id !== principal.orgId) throw bad('NOT_FOUND');
  engine._assert(principal, action, { orgId: b.org_id });
  return b;
};
const shape = (b) => ({ id: b.id, kind: b.kind, name: b.name, platform: b.platform, storeId: b.store_id, createdAt: b.created_at });
export function createBuild(engine, principal, { kind, name, platform = 'tdc', storeId = null }) {
  engine._assert(principal, 'build.write', { orgId: principal.orgId });
  if (!BUILD_KINDS.includes(kind)) throw bad('BAD_REQUEST', 'kind');
  if (!PLATFORMS.includes(platform)) throw bad('BAD_REQUEST', 'platform');
  if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('BAD_REQUEST', 'name');
  if (storeId != null) { const s = engine.db.prepare('SELECT org_id FROM stores WHERE id=?').get(storeId); if (!s || s.org_id !== principal.orgId) throw bad('NOT_FOUND', 'loja'); }
  const id = newId('bld');
  engine.db.prepare('INSERT INTO builds(id,org_id,kind,name,platform,store_id,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, principal.orgId, kind, name.trim(), platform, storeId, principal.id, nowIso());
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'build.create', resource: id, decision: 'allow', now: engine.now() });
  return shape(engine.db.prepare('SELECT * FROM builds WHERE id=?').get(id));
}
export function listBuilds(engine, principal, kind) {
  engine._assert(principal, 'build.read', { orgId: principal.orgId });
  const rows = engine.db.prepare('SELECT b.*, a.version active FROM builds b LEFT JOIN build_active a ON a.build_id=b.id WHERE b.org_id=? ORDER BY b.created_at DESC, b.id').all(principal.orgId);
  return rows.filter((r) => !kind || r.kind === kind).map((r) => ({ ...shape(r), active: r.active ?? null, versions: engine.db.prepare('SELECT COUNT(*) c FROM build_versions WHERE build_id=?').get(r.id).c }));
}
const signature = (html) => (String(html).match(/<\/?[a-z][a-z0-9-]*/gi) ?? []).join('').toLowerCase();
export function saveVersion(engine, principal, id, { name, html, css = '', seo = {}, mode = 'visual' }) {
  const b = build(engine, principal, id, 'build.write');
  if (!['visual', 'css', 'code'].includes(mode)) throw bad('BAD_REQUEST', 'mode');
  if (b.store_id) { // projeto ligado a uma loja: o plano da loja decide o que pode ser feito (no servidor, Q27 cumulativo)
    const st = engine.db.prepare('SELECT * FROM stores WHERE id=?').get(b.store_id);
    requireCap(engine, principal, st, mode === 'code' ? 'code.html' : mode === 'css' ? 'code.css' : 'visual.basic');
    const prev = engine.db.prepare('SELECT data FROM build_versions WHERE build_id=? ORDER BY version DESC LIMIT 1').get(b.id);
    if (prev && typeof html === 'string') {
      const before = JSON.parse(prev.data); const sameStructure = signature(cleanPage({ html, css: '' }).html) === signature(before.html);
      if (mode === 'css' && cleanPage({ html, css: '' }).html !== before.html) requireCap(engine, principal, st, 'code.html'); // modo CSS nao muda HTML: mudou => exige o nivel acima
      if (mode === 'visual' && !sameStructure) requireCap(engine, principal, st, 'visual.full'); // visual basico: textos/atributos, sem mudar a estrutura
    }
  }
  if (typeof html !== 'string' || html.length > MAX_HTML * 2 || typeof css !== 'string' || css.length > MAX_CSS * 2) throw bad('BAD_REQUEST', 'conteudo');
  if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('BAD_REQUEST', 'name');
  const s = { title: String(seo.title ?? '').slice(0, 120), description: String(seo.description ?? '').slice(0, 320) };
  const page = cleanPage({ html, css }); const data = JSON.stringify({ ...page, seo: s });
  const v = (engine.db.prepare('SELECT MAX(version) v FROM build_versions WHERE build_id=?').get(b.id).v ?? 0) + 1;
  engine.db.prepare('INSERT INTO build_versions(build_id,version,name,data,created_by,created_at) VALUES (?,?,?,?,?,?)').run(b.id, v, name.trim(), data, principal.id, nowIso());
  audit(engine.db, { actor: principal.id, orgId: b.org_id, action: 'build.save', resource: `${b.id}@v${v}`, decision: 'allow', now: engine.now() });
  return { version: v, name: name.trim(), seo: seoReport({ html: page.html, seo: s }), sanitized: page.html !== html || page.css !== css };
}
export function buildState(engine, principal, id) {
  const b = build(engine, principal, id, 'build.read'); const a = engine.db.prepare('SELECT * FROM build_active WHERE build_id=?').get(b.id);
  return { ...shape(b), active: a?.version ?? null, previous: a?.previous ?? null, versions: engine.db.prepare('SELECT version,name,created_by createdBy,created_at createdAt FROM build_versions WHERE build_id=? ORDER BY version DESC').all(b.id) };
}
export function getVersion(engine, principal, id, version) {
  const b = build(engine, principal, id, 'build.read'); const r = engine.db.prepare('SELECT * FROM build_versions WHERE build_id=? AND version=?').get(b.id, Number(version)); if (!r) throw bad('NOT_FOUND');
  const d = JSON.parse(r.data); return { version: r.version, name: r.name, ...d, seo: { ...d.seo, report: seoReport({ html: d.html, seo: d.seo }) } };
}
export function activateVersion(engine, principal, id, version) {
  const b = build(engine, principal, id, 'build.read'); engine._assert(principal, 'build.publish', { orgId: b.org_id, critical: true });
  const v = Number(version); if (!engine.db.prepare('SELECT 1 FROM build_versions WHERE build_id=? AND version=?').get(b.id, v)) throw bad('NOT_FOUND', 'versao');
  const a = engine.db.prepare('SELECT * FROM build_active WHERE build_id=?').get(b.id); if (a?.version === v) return { ...buildState(engine, principal, id), replayed: true };
  engine.db.prepare('INSERT INTO build_active(build_id,version,previous,changed_at) VALUES (?,?,?,?) ON CONFLICT(build_id) DO UPDATE SET version=excluded.version, previous=excluded.previous, changed_at=excluded.changed_at').run(b.id, v, a?.version ?? null, nowIso());
  audit(engine.db, { actor: principal.id, orgId: b.org_id, action: 'build.activate', resource: `${b.id}@v${v}`, decision: 'allow', now: engine.now() });
  return { ...buildState(engine, principal, id), replayed: false };
}
export function rollbackBuild(engine, principal, id) {
  const b = build(engine, principal, id, 'build.read'); engine._assert(principal, 'build.publish', { orgId: b.org_id, critical: true });
  const a = engine.db.prepare('SELECT * FROM build_active WHERE build_id=?').get(b.id); if (!a?.previous) throw bad('NOTHING_TO_ROLLBACK', 'nao ha versao anterior');
  engine.db.prepare('UPDATE build_active SET version=?, previous=NULL, changed_at=? WHERE build_id=?').run(a.previous, nowIso(), b.id);
  audit(engine.db, { actor: principal.id, orgId: b.org_id, action: 'build.rollback', resource: `${b.id}@v${a.version}->v${a.previous}`, decision: 'allow', now: engine.now() });
  return { ...buildState(engine, principal, id), rolledBackFrom: a.version };
}

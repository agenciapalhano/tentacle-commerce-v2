// Editor de codigo do tema (R01 secao 10 / Q27). Arquivos versionados por loja, com permissao por plano NO BACKEND:
// Plus: CSS | Business: Liquid, HTML, CSS, JavaScript | Corporate: componentes personalizados | Enterprise: APIs/desenvolvimento completo | Master: tudo (politicas mantidas).
// Nada e executado: JavaScript e apenas compilado para checar sintaxe (vm.Script, sem rodar) e armazenado; a previa isolada nao executa JS.
// Monaco Editor NAO esta vendorizado (peso/CSP); a UI usa editor proprio com numeros de linha e diagnosticos.
import { loadStore } from './tenancy.js';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { nowIso } from './db.js';
import { audit } from './audit.js';
import { requireCap, entitled } from './entitlements.js';
import { assertStorageRoom } from './storage-core.js';
import { cleanPage, sanitizeCss } from './builder.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const PATH = /^(assets|templates|sections|snippets|layout|components|api|settings)\/[a-z0-9][a-z0-9._-]{0,59}\.(css|html|js|liquid|twig|json)$/;
export const MAX_FILE = 200_000; export const MAX_FILES = 100;
export function capFor(path) {
  const ext = path.split('.').pop(); const dir = path.split('/')[0];
  if (dir === 'api') return 'dev.full'; if (dir === 'components') return 'components.custom'; if (dir === 'settings') return 'visual.full';
  return ext === 'css' ? 'code.css' : 'code.html'; // html, js, liquid, twig (Business)
}
const store = (engine, principal, id, action) => loadStore(engine, principal, id, action, 'themes');
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');

// ---------- validadores ----------
const diag = (severity, code, message, line = null) => ({ severity, code, message, line });
const lineOf = (src, idx) => src.slice(0, idx).split('\n').length;
export function validateCode(path, src) {
  const ext = path.split('.').pop(); const d = [];
  if (typeof src !== 'string') throw bad('BAD_REQUEST', 'content'); if (src.length > MAX_FILE) { d.push(diag('error', 'TOO_LARGE', `arquivo acima de ${MAX_FILE} caracteres`)); return d; }
  if (/\0/.test(src)) d.push(diag('error', 'NUL_BYTE', 'byte nulo no arquivo'));
  if (ext === 'css') {
    let depth = 0; for (let i = 0; i < src.length; i++) { if (src[i] === '{') depth++; if (src[i] === '}') { depth--; if (depth < 0) { d.push(diag('error', 'CSS_UNBALANCED', 'chave } sem abertura', lineOf(src, i))); depth = 0; } } }
    if (depth > 0) d.push(diag('error', 'CSS_UNBALANCED', `${depth} chave(s) { sem fechamento`));
    for (const [re, code, msg] of [[/@import/gi, 'CSS_IMPORT', '@import e removido pelo higienizador'], [/expression\s*\(/gi, 'CSS_EXPRESSION', 'expression() e proibido'], [/behavior\s*:/gi, 'CSS_BEHAVIOR', 'behavior e proibido'], [/javascript\s*:/gi, 'CSS_JS_URL', 'javascript: e proibido'], [/url\(\s*['"]?\s*(https?:)?\/\//gi, 'CSS_EXTERNAL_URL', 'URL externa em url() e descartada (CSP)']]) for (const m of src.matchAll(re)) d.push(diag(code === 'CSS_EXTERNAL_URL' || code === 'CSS_IMPORT' ? 'warning' : 'error', code, msg, lineOf(src, m.index)));
    if (!d.some((x) => x.severity === 'error') && sanitizeCss(src).replace(/\s/g, '') !== src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s/g, '').replace(/[<>]/g, '')) d.push(diag('warning', 'CSS_SANITIZED', 'o higienizador altera este CSS na publicacao'));
  } else if (ext === 'html') {
    for (const [re, code] of [[/<\s*(script|iframe|object|embed|form|input|base|meta|link|style)\b/gi, 'HTML_FORBIDDEN_TAG'], [/\son[a-z]+\s*=/gi, 'HTML_EVENT_HANDLER'], [/(href|src)\s*=\s*["']?\s*javascript:/gi, 'HTML_JS_URL']]) for (const m of src.matchAll(re)) d.push(diag('error', code, `construcao proibida: ${m[0].trim().slice(0, 30)}`, lineOf(src, m.index)));
    const stack = []; for (const m of src.matchAll(/<(\/?)([a-z][a-z0-9]*)\b[^>]*?(\/?)>/gi)) { const t = m[2].toLowerCase(); if (['br', 'hr', 'img', 'source', 'wbr'].includes(t) || m[3]) continue; if (m[1]) { if (stack.at(-1) === t) stack.pop(); else d.push(diag('warning', 'HTML_MISMATCH', `</${t}> sem abertura correspondente`, lineOf(src, m.index))); } else stack.push(t); }
    if (stack.length) d.push(diag('warning', 'HTML_UNCLOSED', `tag(s) sem fechamento: ${[...new Set(stack)].join(', ')}`));
    for (const m of src.matchAll(/<img\b(?![^>]*\balt=)[^>]*>/gi)) d.push(diag('warning', 'A11Y_IMG_ALT', 'imagem sem alt', lineOf(src, m.index)));
  } else if (ext === 'js') {
    try { new vm.Script(src, { filename: path }); } catch (e) { const ln = /:(\d+)/.exec(e.stack ?? '')?.[1]; d.push(diag('error', 'JS_SYNTAX', String(e.message).slice(0, 160), ln ? Number(ln) : null)); }
    for (const [re, code, sev, msg] of [[/\beval\s*\(/g, 'JS_EVAL', 'error', 'eval e proibido'], [/\bnew\s+Function\b|\bFunction\s*\(/g, 'JS_FUNCTION_CTOR', 'error', 'construtor Function e proibido'], [/document\s*\.\s*cookie/g, 'JS_COOKIE', 'error', 'acesso a cookies e proibido'], [/\bimport\s*\(/g, 'JS_DYNAMIC_IMPORT', 'error', 'import() dinamico e proibido'], [/\b(localStorage|sessionStorage)\b/g, 'JS_STORAGE', 'warning', 'armazenamento local: nunca guarde credenciais'], [/\b(fetch|XMLHttpRequest)\b[^;]*https?:\/\//g, 'JS_EXTERNAL_REQUEST', 'error', 'requisicao a host externo e bloqueada pela CSP'], [/\.innerHTML\s*=/g, 'JS_INNERHTML', 'warning', 'innerHTML: risco de XSS']]) for (const m of src.matchAll(re)) d.push(diag(sev, code, msg, lineOf(src, m.index)));
  } else if (ext === 'liquid' || ext === 'twig') {
    const blocks = ['if', 'for', 'unless', 'case', 'capture', 'form', 'comment', 'schema', 'raw', 'block', 'macro', 'set', 'embed']; const stack = []; const open = ext === 'liquid' ? ['if', 'for', 'unless', 'case', 'capture', 'form', 'comment', 'schema', 'raw'] : ['if', 'for', 'block', 'macro', 'embed'];
    for (const m of src.matchAll(/\{%-?\s*(end)?(\w+)/g)) { const t = m[2]; if (m[1]) { if (stack.at(-1)?.t === t) stack.pop(); else d.push(diag('error', 'TPL_UNBALANCED', `end${t} sem {% ${t} %} correspondente`, lineOf(src, m.index))); } else if (open.includes(t) && !(ext === 'twig' && t === 'set')) stack.push({ t, at: m.index }); }
    for (const s of stack) d.push(diag('error', 'TPL_UNCLOSED', `{% ${s.t} %} sem end${s.t}`, lineOf(src, s.at)));
    const o = (src.match(/\{\{/g) ?? []).length; const c = (src.match(/\}\}/g) ?? []).length; if (o !== c) d.push(diag('error', 'TPL_OUTPUT_UNBALANCED', `{{ (${o}) e }} (${c}) desbalanceados`));
    if (ext === 'liquid') for (const m of src.matchAll(/\{%-?\s*include\b/g)) d.push(diag('warning', 'LIQUID_INCLUDE_DEPRECATED', 'include esta obsoleto; use render', lineOf(src, m.index)));
    if (/<script\b/i.test(src)) d.push(diag('error', 'TPL_SCRIPT_TAG', 'tag <script> no template e proibida; use arquivos .js revisados'));
    for (const m of src.matchAll(/\{\{-?\s*['"]?[^}]*\|\s*(?:raw|safe)\b/g)) d.push(diag('warning', 'TPL_UNESCAPED', 'saida sem escape (raw/safe): risco de XSS', lineOf(src, m.index)));
  } else if (ext === 'json') {
    try { const o = JSON.parse(src); const scan = (x, depth = 0) => { if (depth > 20) throw new Error('profundidade'); if (x && typeof x === 'object') for (const [k, v] of Object.entries(x)) { if (['__proto__', 'constructor', 'prototype'].includes(k)) d.push(diag('error', 'JSON_FORBIDDEN_KEY', `chave proibida: ${k}`)); scan(v, depth + 1); } }; scan(o); } catch (e) { d.push(diag('error', 'JSON_SYNTAX', String(e.message).slice(0, 160))); }
  }
  return d;
}
export function lineDiff(a, b) {
  const A = a.split('\n'); const B = b.split('\n'); const n = A.length; const m = B.length; if (n * m > 4_000_000) throw bad('BAD_REQUEST', 'arquivos grandes demais para comparar');
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1)); for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = []; let i = 0; let j = 0; while (i < n && j < m) { if (A[i] === B[j]) { out.push({ t: '=', text: A[i] }); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) out.push({ t: '-', text: A[i++] }); else out.push({ t: '+', text: B[j++] }); }
  while (i < n) out.push({ t: '-', text: A[i++] }); while (j < m) out.push({ t: '+', text: B[j++] }); return { added: out.filter((x) => x.t === '+').length, removed: out.filter((x) => x.t === '-').length, lines: out };
}

// ---------- operacoes ----------
const pathOk = (path) => { if (typeof path !== 'string' || !PATH.test(path)) throw bad('BAD_REQUEST', 'path'); return path; };
export function codeCapabilities(engine, principal, storeId) { const s = store(engine, principal, storeId, 'commerce.read'); const caps = ['visual.basic', 'visual.full', 'code.css', 'code.html', 'components.custom', 'dev.full']; return { plan: s.master ? 'master' : s.plan, capabilities: Object.fromEntries(caps.map((c) => [c, entitled(s, c).allowed])), editor: { engine: 'textarea-com-diagnosticos', monaco: 'nao vendorizado', languages: ['html', 'css', 'js', 'liquid', 'twig', 'json'] } }; }
export function listFiles(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read'); const db = engine.db;
  return db.prepare('SELECT f.path, MAX(f.version) latest, a.version active, a.previous FROM code_files f LEFT JOIN code_active a ON a.store_id=f.store_id AND a.path=f.path WHERE f.store_id=? GROUP BY f.path ORDER BY f.path').all(s.id).map((r) => ({ ...r, editable: entitled(s, capFor(r.path)).allowed, requires: capFor(r.path) }));
}
export function getFile(engine, principal, storeId, path, version = null) {
  const s = store(engine, principal, storeId, 'commerce.read'); pathOk(path); const r = version ? engine.db.prepare('SELECT * FROM code_files WHERE store_id=? AND path=? AND version=?').get(s.id, path, Number(version)) : engine.db.prepare('SELECT * FROM code_files WHERE store_id=? AND path=? ORDER BY version DESC LIMIT 1').get(s.id, path);
  if (!r) throw bad('NOT_FOUND'); return { path, version: r.version, hash: r.hash, content: r.content, diagnostics: JSON.parse(r.diagnostics), versions: engine.db.prepare('SELECT version, hash, created_by createdBy, created_at createdAt FROM code_files WHERE store_id=? AND path=? ORDER BY version DESC').all(s.id, path) };
}
export function validateFile(engine, principal, storeId, { path, content }) { const s = store(engine, principal, storeId, 'commerce.read'); pathOk(path); requireCap(engine, principal, s, capFor(path)); return { path, diagnostics: validateCode(path, content) }; }
export function saveFile(engine, principal, storeId, { path, content }) {
  const s = store(engine, principal, storeId, 'commerce.write'); pathOk(path); requireCap(engine, principal, s, capFor(path)); const db = engine.db; const diagnostics = validateCode(path, content);
  if (diagnostics.some((x) => x.severity === 'error')) throw Object.assign(bad('BAD_REQUEST', 'VALIDATION_FAILED'), { detail: { diagnostics } });
  if (!db.prepare('SELECT 1 FROM code_files WHERE store_id=? AND path=?').get(s.id, path) && db.prepare('SELECT COUNT(DISTINCT path) c FROM code_files WHERE store_id=?').get(s.id).c >= MAX_FILES) throw bad('LIMIT_EXCEEDED', 'MAX_FILES');
  const last = db.prepare('SELECT hash, version FROM code_files WHERE store_id=? AND path=? ORDER BY version DESC LIMIT 1').get(s.id, path); const h = sha(content); if (last?.hash === h) return { path, version: last.version, hash: h, unchanged: true, diagnostics };
  assertStorageRoom(engine, principal, s, Buffer.byteLength(content));
  const v = (last?.version ?? 0) + 1; db.prepare('INSERT INTO code_files(store_id,path,version,content,hash,diagnostics,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(s.id, path, v, content, h, JSON.stringify(diagnostics), principal.id, nowIso());
  audit(db, { actor: principal.id, orgId: s.org_id, action: 'code.save', resource: `${s.id}/${path}@v${v}`, decision: 'allow', now: engine.now() }); return { path, version: v, hash: h, unchanged: false, diagnostics };
}
export function publishFile(engine, principal, storeId, { path, version }) {
  const s = store(engine, principal, storeId, 'commerce.write'); pathOk(path); requireCap(engine, principal, s, capFor(path)); engine._assert(principal, 'build.publish', { orgId: s.org_id, critical: true });
  const db = engine.db; const f = db.prepare('SELECT 1 FROM code_files WHERE store_id=? AND path=? AND version=?').get(s.id, path, version); if (!f) throw bad('NOT_FOUND', 'versao'); const a = db.prepare('SELECT * FROM code_active WHERE store_id=? AND path=?').get(s.id, path);
  db.prepare('INSERT INTO code_active(store_id,path,version,previous) VALUES (?,?,?,?) ON CONFLICT(store_id,path) DO UPDATE SET version=excluded.version, previous=excluded.previous').run(s.id, path, version, a?.version ?? null);
  audit(db, { actor: principal.id, orgId: s.org_id, action: 'code.publish', resource: `${s.id}/${path}@v${version}`, decision: 'allow', now: engine.now() }); return { path, active: version, previous: a?.version ?? null };
}
export function rollbackFile(engine, principal, storeId, { path }) {
  const s = store(engine, principal, storeId, 'commerce.write'); pathOk(path); requireCap(engine, principal, s, capFor(path)); engine._assert(principal, 'build.publish', { orgId: s.org_id, critical: true });
  const a = engine.db.prepare('SELECT * FROM code_active WHERE store_id=? AND path=?').get(s.id, path); if (!a?.previous) throw bad('CONFLICT', 'NOTHING_TO_ROLL_BACK');
  engine.db.prepare('UPDATE code_active SET version=?, previous=NULL WHERE store_id=? AND path=?').run(a.previous, s.id, path); audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'code.rollback', resource: `${s.id}/${path}`, decision: 'allow', now: engine.now() }); return { path, active: a.previous };
}
export function diffFile(engine, principal, storeId, { path, from, to }) { const a = getFile(engine, principal, storeId, path, from); const b = getFile(engine, principal, storeId, path, to); return { path, from: a.version, to: b.version, ...lineDiff(a.content, b.content) }; }
// Previa isolada: CSS+HTML ativos (ou ultimos) pelo mesmo higienizador do tema; JS nunca executa na previa.
export function previewCode(engine, principal, storeId, { html, css, js } = {}) {
  const s = store(engine, principal, storeId, 'commerce.read'); const act = (p) => { const a = engine.db.prepare('SELECT version FROM code_active WHERE store_id=? AND path=?').get(s.id, p); return a ? engine.db.prepare('SELECT content FROM code_files WHERE store_id=? AND path=? AND version=?').get(s.id, p, a.version)?.content : null; };
  const h = html ?? act('snippets/preview.html') ?? ''; const c = css ?? act('assets/theme.css') ?? ''; const page = cleanPage({ html: h, css: c });
  return { html: page.html, css: page.css, isolated: true, jsExecuted: false, jsNote: js || act('assets/theme.js') ? 'JavaScript armazenado e validado, mas nao executado na previa (CSP estrita).' : null, csp: "default-src 'none'; style-src 'self'; img-src data: 'self'" };
}

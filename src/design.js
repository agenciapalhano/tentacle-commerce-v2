// Design Studio (R01 secao 8, DS-01..DS-15): nucleo compartilhado de documentos versionados (comandos, undo/redo, restauracao), ativos com
// licenca e hash, kit de marca (tokens), comentarios, revisao/aprovacao, render com checkpoint e exportadores reais. Nenhuma IA e usada:
// o copiloto de IA depende do AI Orchestrator/OpenRouter (sem chave: AI_UNAVAILABLE) e a edicao manual nunca depende dele.
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { buildPptx } from './design/pptx.js';
import { ENVS, LIMITS, bad, validateDoc, resolveColor, renderSvg, rasterize, renderImageDoc, motionSvg, motionFrame, tokensCss, uiHandoff, socialVariants, slidesHtml, slidesPdf, toGlb, prototypeHtml, prototypeReport, videoCues, videoEdl, mixWav, toSrt, toVtt, writePdf, buildGltf, checkGltf } from './design/scene.js';
import { magicKind, waveformPeaks } from './design/media.js';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const MAX_ASSET = 2_000_000; const LICENSES = ['owned', 'licensed', 'cc0', 'cc-by', 'unknown'];
const LIST_KEYS = { scene2d: 'items', image: 'ops', web: 'pages', video: 'tracks', motion: 'layers', scene3d: 'objects', audio: 'tracks', slides: 'slides', campaign: 'pieces', template: 'items', prototype: 'screens' };
const SET_KEYS = { scene2d: ['canvas', 'brand', 'manual', 'artboards', 'components', 'format'], image: ['source', 'rights'], web: [], video: ['fps', 'w', 'h'], motion: ['canvas', 'duration', 'fps', 'loop'], scene3d: ['camera', 'lights'], audio: ['sampleRate'], slides: ['canvas'], campaign: ['brief'], template: ['rights', 'canvas'], prototype: ['start'] };

const org = (engine, principal, action) => { engine._assert(principal, action, { orgId: principal.orgId }); };
const row = (engine, principal, id, action = 'design.read') => { const d = engine.db.prepare('SELECT * FROM design_docs WHERE id=?').get(id); if (!d || d.org_id !== principal.orgId) throw bad('NOT_FOUND'); engine._assert(principal, action, { orgId: d.org_id }); return d; };
const version = (engine, docId, v) => { const r = engine.db.prepare('SELECT * FROM design_versions WHERE doc_id=? AND version=?').get(docId, v); if (!r) throw bad('NOT_FOUND', 'versao'); return { ...r, data: JSON.parse(r.data) }; };

export function catalog() { return Object.entries(ENVS).map(([id, e]) => ({ id, name: e.name, kind: e.kind, listKey: LIST_KEYS[e.kind], limits: LIMITS[id] })).concat([{ id: 'DS-01', name: 'Design & Creative Factory', kind: 'factory', listKey: null, limits: ['briefing, roteamento, revisao e entrega sao reais; profissionais sao funcoes (papeis), nao agentes em execucao'] }]).sort((a, b) => a.id.localeCompare(b.id)); }

// ---------------- marca ----------------
const HEX = /^#[0-9a-fA-F]{6}$/;
function normTokens(t) {
  const out = { colors: {}, spacing: {}, fonts: [] };
  for (const [k, v] of Object.entries(t?.colors ?? {})) { if (!/^[a-z][\w-]{0,30}$/.test(k) || !HEX.test(v)) throw bad('BAD_REQUEST', `token cor ${k}`); out.colors[k] = v; }
  for (const [k, v] of Object.entries(t?.spacing ?? {})) { if (!/^[a-z][\w-]{0,30}$/.test(k) || !Number.isInteger(v) || v < 0 || v > 1000) throw bad('BAD_REQUEST', `token espaco ${k}`); out.spacing[k] = v; }
  for (const f of t?.fonts ?? []) { if (typeof f?.family !== 'string' || !/^[\w .-]{1,60}$/.test(f.family) || !LICENSES.includes(f.license) || f.license === 'unknown') throw bad('BAD_REQUEST', `fonte ${f?.family} exige licenca declarada`); out.fonts.push({ family: f.family, license: f.license }); }
  if (Object.keys(out.colors).length > 40 || out.fonts.length > 10) throw bad('BAD_REQUEST', 'tokens demais');
  return out;
}
export function createBrand(engine, principal, { name, tokens }) {
  org(engine, principal, 'design.write'); if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('BAD_REQUEST', 'name');
  const id = newId('brd'); const t = normTokens(tokens); const at = nowIso();
  try { engine.db.prepare('INSERT INTO brand_kits(id,org_id,name,version,tokens,created_by,created_at) VALUES (?,?,?,1,?,?,?)').run(id, principal.orgId, name.trim(), JSON.stringify(t), principal.id, at); } catch (e) { if (String(e.message).includes('UNIQUE')) throw bad('CONFLICT', 'marca ja existe'); throw e; }
  engine.db.prepare('INSERT INTO brand_versions(brand_id,version,tokens,created_by,created_at) VALUES (?,1,?,?,?)').run(id, JSON.stringify(t), principal.id, at);
  return brandShape(engine.db.prepare('SELECT * FROM brand_kits WHERE id=?').get(id));
}
const brandShape = (b) => ({ id: b.id, name: b.name, version: b.version, tokens: JSON.parse(b.tokens) });
const brandOf = (engine, principal, id) => { const b = engine.db.prepare('SELECT * FROM brand_kits WHERE id=?').get(id); if (!b || b.org_id !== principal.orgId) throw bad('NOT_FOUND', 'marca'); return b; };
export function listBrands(engine, principal) { org(engine, principal, 'design.read'); return engine.db.prepare('SELECT * FROM brand_kits WHERE org_id=? ORDER BY name').all(principal.orgId).map(brandShape); }
export function updateBrand(engine, principal, id, { tokens }) {
  org(engine, principal, 'design.write'); const b = brandOf(engine, principal, id); const t = normTokens(tokens); const v = b.version + 1;
  engine.db.prepare('UPDATE brand_kits SET version=?, tokens=? WHERE id=?').run(v, JSON.stringify(t), b.id); engine.db.prepare('INSERT INTO brand_versions(brand_id,version,tokens,created_by,created_at) VALUES (?,?,?,?,?)').run(b.id, v, JSON.stringify(t), principal.id, nowIso());
  return brandShape(engine.db.prepare('SELECT * FROM brand_kits WHERE id=?').get(b.id));
}
export function restoreBrand(engine, principal, id, ver) {
  org(engine, principal, 'design.write'); const b = brandOf(engine, principal, id); const old = engine.db.prepare('SELECT tokens FROM brand_versions WHERE brand_id=? AND version=?').get(b.id, Number(ver)); if (!old) throw bad('NOT_FOUND', 'versao');
  return updateBrand(engine, principal, id, { tokens: JSON.parse(old.tokens) });
}
export function brandKit(engine, principal, id) { org(engine, principal, 'design.read'); const b = brandShape(brandOf(engine, principal, id)); return { kit: { schema: 'tentacle-brand-kit/1', name: b.name, version: b.version, tokens: b.tokens }, css: tokensCss(b.tokens) }; }

// ---------------- ativos (magic bytes, limite, hash, licenca) ----------------
export function uploadAsset(engine, principal, { name, dataBase64, license, owner = '', ref = '' }) {
  org(engine, principal, 'design.write'); if (typeof name !== 'string' || !/^[\w .-]{1,80}$/.test(name)) throw bad('BAD_REQUEST', 'name');
  if (!LICENSES.includes(license)) throw bad('BAD_REQUEST', 'license'); if (typeof dataBase64 !== 'string' || dataBase64.length > MAX_ASSET * 1.4) throw bad('BAD_REQUEST', 'arquivo grande demais');
  const bytes = Buffer.from(dataBase64, 'base64'); if (!bytes.length || bytes.length > MAX_ASSET) throw bad('BAD_REQUEST', 'tamanho');
  const kind = magicKind(bytes); if (!kind) throw bad('BAD_REQUEST', 'ASSET_TYPE_REJECTED'); // so PNG/JPEG/WebP/GIF por assinatura; extensao e MIME declarados nao contam
  const hash = sha(bytes); const have = engine.db.prepare('SELECT id FROM design_assets WHERE org_id=? AND hash=?').get(principal.orgId, hash); if (have) return { ...assetShape(engine.db.prepare('SELECT * FROM design_assets WHERE id=?').get(have.id)), duplicate: true };
  const id = newId('ast'); engine.db.prepare('INSERT INTO design_assets(id,org_id,name,mime,hash,size,license,owner,ref,bytes,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, name, `image/${kind}`, hash, bytes.length, license, String(owner).slice(0, 80), String(ref).slice(0, 200), bytes, principal.id, nowIso());
  return { ...assetShape(engine.db.prepare('SELECT * FROM design_assets WHERE id=?').get(id)), duplicate: false };
}
const assetShape = (a) => ({ id: a.id, name: a.name, mime: a.mime, hash: a.hash, size: a.size, license: a.license, rightsStatus: a.license === 'unknown' ? 'unverified' : 'declared', owner: a.owner });
export function listAssets(engine, principal) { org(engine, principal, 'design.read'); return engine.db.prepare('SELECT * FROM design_assets WHERE org_id=? ORDER BY created_at DESC').all(principal.orgId).map(assetShape); }
export function setAssetLicense(engine, principal, id, { license, owner = '', ref = '' }) {
  org(engine, principal, 'design.write'); const a = engine.db.prepare('SELECT * FROM design_assets WHERE id=?').get(id); if (!a || a.org_id !== principal.orgId) throw bad('NOT_FOUND'); if (!LICENSES.includes(license)) throw bad('BAD_REQUEST', 'license');
  engine.db.prepare('UPDATE design_assets SET license=?, owner=?, ref=? WHERE id=?').run(license, String(owner).slice(0, 80), String(ref).slice(0, 200), id); return assetShape(engine.db.prepare('SELECT * FROM design_assets WHERE id=?').get(id));
}
const assetsFor = (engine, orgId, ids) => { const m = {}; for (const id of ids) { const a = engine.db.prepare('SELECT * FROM design_assets WHERE id=? AND org_id=?').get(id, orgId); if (a) m[id] = { mime: a.mime, bytes: Buffer.from(a.bytes), license: a.license, hash: a.hash }; } return m; };
const usedAssets = (data) => { const s = new Set(); const walk = (o) => { if (Array.isArray(o)) o.forEach(walk); else if (o && typeof o === 'object') { if (typeof o.assetId === 'string') s.add(o.assetId); Object.values(o).forEach(walk); } }; walk(data); return [...s]; };

// ---------------- documentos ----------------
function checkRefs(engine, principal, env, data) {
  for (const a of usedAssets(data)) if (!engine.db.prepare('SELECT 1 FROM design_assets WHERE id=? AND org_id=?').get(a, principal.orgId)) throw bad('NOT_FOUND', `asset ${a}`);
}
export function createDoc(engine, principal, { env, title, data = {}, brandId = null, briefId = null, sourceDocId = null }) {
  org(engine, principal, 'design.write'); if (!ENVS[env]) throw bad('BAD_REQUEST', 'ambiente'); if (typeof title !== 'string' || !title.trim() || title.length > 120) throw bad('BAD_REQUEST', 'title');
  if (brandId) brandOf(engine, principal, brandId); if (briefId && !engine.db.prepare('SELECT 1 FROM design_briefs WHERE id=? AND org_id=?').get(briefId, principal.orgId)) throw bad('NOT_FOUND', 'briefing');
  const clean = validateDoc(env, data); checkRefs(engine, principal, env, clean); const id = newId('dsd'); const at = nowIso();
  engine.db.exec('BEGIN IMMEDIATE'); try {
    engine.db.prepare("INSERT INTO design_docs(id,org_id,env,title,status,head,cursor,redo,approved_version,brand_id,brief_id,source_doc_id,created_by,created_at,updated_at) VALUES (?,?,?,?, 'draft',1,1,'[]',NULL,?,?,?,?,?,?)").run(id, principal.orgId, env, title.trim(), brandId, briefId, sourceDocId, principal.id, at, at);
    engine.db.prepare("INSERT INTO design_versions(doc_id,version,parent,data,hash,note,created_by,created_at) VALUES (?,1,NULL,?,?,'criacao',?,?)").run(id, JSON.stringify(clean), sha(JSON.stringify(clean)), principal.id, at); engine.db.exec('COMMIT');
  } catch (e) { engine.db.exec('ROLLBACK'); throw e; }
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'design.doc.create', resource: id, decision: 'allow', reason: env, now: engine.now() });
  return getDoc(engine, principal, id);
}
export function listDocs(engine, principal, { env } = {}) {
  org(engine, principal, 'design.read');
  return engine.db.prepare('SELECT * FROM design_docs WHERE org_id=? AND (? IS NULL OR env=?) ORDER BY updated_at DESC, rowid DESC LIMIT 200').all(principal.orgId, env ?? null, env ?? null).map((d) => ({ id: d.id, env: d.env, envName: ENVS[d.env].name, title: d.title, status: d.status, version: d.cursor, brandId: d.brand_id, updatedAt: d.updated_at }));
}
export function getDoc(engine, principal, id, ver = null) {
  const d = row(engine, principal, id); const v = version(engine, d.id, ver ?? d.cursor);
  return { id: d.id, env: d.env, envName: ENVS[d.env].name, title: d.title, status: d.status, version: v.version, cursor: d.cursor, headVersion: d.head, approvedVersion: d.approved_version, brandId: d.brand_id, briefId: d.brief_id, sourceDocId: d.source_doc_id, canUndo: v.parent != null && !ver, canRedo: JSON.parse(d.redo).length > 0 && !ver, data: v.data, limits: LIMITS[d.env], updatedAt: d.updated_at };
}
const findIdx = (list, c) => { const i = c.id != null ? list.findIndex((x) => x.id === c.id) : c.index; if (!Number.isInteger(i) || i < 0 || i >= list.length) throw bad('NOT_FOUND', 'item'); return i; };
export function applyCommands(engine, principal, id, { baseVersion, commands, note = 'edicao' }) {
  const d = row(engine, principal, id, 'design.write'); if (baseVersion !== d.cursor) throw bad('REVISION_CONFLICT', 'a versao base nao e a atual');
  if (!Array.isArray(commands) || !commands.length || commands.length > 200) throw bad('BAD_REQUEST', 'commands');
  const kind = ENVS[d.env].kind; const key = LIST_KEYS[kind]; const cur = version(engine, d.id, d.cursor).data; const data = structuredClone(cur);
  for (const c of commands) {
    if (c.op === 'replace') { if (!c.value || typeof c.value !== 'object' || Array.isArray(c.value)) throw bad('BAD_REQUEST', 'value'); for (const k of Object.keys(data)) delete data[k]; Object.assign(data, c.value); continue; } // substituicao integral do documento (editor estruturado); revalidado abaixo
    if (c.op === 'set') { if (!SET_KEYS[kind].includes(c.key)) throw bad('BAD_REQUEST', `campo ${c.key} nao editavel`); data[c.key] = c.value; continue; }
    const list = c.list ?? key; if (list !== key && !(kind === 'scene2d' && ['artboards', 'components'].includes(list))) throw bad('BAD_REQUEST', `lista ${list}`); data[list] ??= [];
    if (c.op === 'add') { if (!c.value || typeof c.value !== 'object') throw bad('BAD_REQUEST', 'value'); const at = Number.isInteger(c.index) ? Math.min(Math.max(c.index, 0), data[list].length) : data[list].length; data[list].splice(at, 0, c.value); }
    else if (c.op === 'update') { const i = findIdx(data[list], c); const it = data[list][i]; if (it.locked === true && c.props?.locked !== false) throw bad('ITEM_LOCKED', 'item bloqueado'); data[list][i] = { ...it, ...c.props, ...(it.id != null ? { id: it.id } : {}) }; }
    else if (c.op === 'remove') { const i = findIdx(data[list], c); if (data[list][i].locked === true) throw bad('ITEM_LOCKED', 'item bloqueado'); data[list].splice(i, 1); }
    else if (c.op === 'move') { const i = findIdx(data[list], c); if (!Number.isInteger(c.to) || c.to < 0 || c.to >= data[list].length) throw bad('BAD_REQUEST', 'to'); const [it] = data[list].splice(i, 1); data[list].splice(c.to, 0, it); }
    else throw bad('BAD_REQUEST', `op ${c.op}`);
  }
  const clean = validateDoc(d.env, data); checkRefs(engine, principal, d.env, clean); const next = d.head + 1; const at = nowIso();
  engine.db.exec('BEGIN IMMEDIATE'); try {
    engine.db.prepare('INSERT INTO design_versions(doc_id,version,parent,data,hash,note,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(d.id, next, d.cursor, JSON.stringify(clean), sha(JSON.stringify(clean)), String(note).slice(0, 80), principal.id, at);
    engine.db.prepare("UPDATE design_docs SET head=?, cursor=?, redo='[]', status=CASE WHEN status IN ('approved','in_review') THEN 'draft' ELSE status END, updated_at=? WHERE id=?").run(next, next, at, d.id); engine.db.exec('COMMIT');
  } catch (e) { engine.db.exec('ROLLBACK'); throw e; }
  return getDoc(engine, principal, id);
}
export function undo(engine, principal, id) {
  const d = row(engine, principal, id, 'design.write'); const v = version(engine, d.id, d.cursor); if (v.parent == null) throw bad('NOTHING_TO_UNDO', 'nada a desfazer');
  const redo = JSON.parse(d.redo); redo.push(d.cursor); engine.db.prepare("UPDATE design_docs SET cursor=?, redo=?, status=CASE WHEN status IN ('approved','in_review') THEN 'draft' ELSE status END, updated_at=? WHERE id=?").run(v.parent, JSON.stringify(redo), nowIso(), d.id); return getDoc(engine, principal, id);
}
export function redo(engine, principal, id) {
  const d = row(engine, principal, id, 'design.write'); const stack = JSON.parse(d.redo); if (!stack.length) throw bad('NOTHING_TO_UNDO', 'nada a refazer');
  const to = stack.pop(); engine.db.prepare("UPDATE design_docs SET cursor=?, redo=?, updated_at=? WHERE id=?").run(to, JSON.stringify(stack), nowIso(), d.id); return getDoc(engine, principal, id);
}
export function listVersions(engine, principal, id) { const d = row(engine, principal, id); return { cursor: d.cursor, items: engine.db.prepare('SELECT version, parent, hash, note, created_by createdBy, created_at createdAt FROM design_versions WHERE doc_id=? ORDER BY version DESC').all(d.id) }; }
export function restoreVersion(engine, principal, id, ver) {
  const d = row(engine, principal, id, 'design.write'); const v = version(engine, d.id, Number(ver)); const next = d.head + 1; const at = nowIso();
  engine.db.prepare('INSERT INTO design_versions(doc_id,version,parent,data,hash,note,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(d.id, next, d.cursor, JSON.stringify(v.data), v.hash, `restaurada da v${v.version}`, principal.id, at);
  engine.db.prepare("UPDATE design_docs SET head=?, cursor=?, redo='[]', status='draft', updated_at=? WHERE id=?").run(next, next, at, d.id); return getDoc(engine, principal, id);
}
export function renameDoc(engine, principal, id, { title, brandId }) { const d = row(engine, principal, id, 'design.write'); if (brandId) brandOf(engine, principal, brandId); engine.db.prepare('UPDATE design_docs SET title=?, brand_id=?, updated_at=? WHERE id=?').run(title ? String(title).slice(0, 120) : d.title, brandId === undefined ? d.brand_id : brandId, nowIso(), d.id); return getDoc(engine, principal, id); }

// ---------------- comentarios e aprovacao ----------------
export function addComment(engine, principal, id, { body, objectId = null }) {
  const d = row(engine, principal, id, 'design.read'); if (typeof body !== 'string' || !body.trim() || body.length > 1000 || /[<>]/.test(body)) throw bad('BAD_REQUEST', 'body');
  const cid = newId('cmt'); engine.db.prepare("INSERT INTO design_comments(id,doc_id,version,object_id,body,status,author,at) VALUES (?,?,?,?,?,'open',?,?)").run(cid, d.id, d.cursor, objectId ? String(objectId).slice(0, 40) : null, body.trim(), principal.id, nowIso()); return { id: cid, version: d.cursor, status: 'open' };
}
export function resolveComment(engine, principal, id, cid) { const d = row(engine, principal, id, 'design.write'); const r = engine.db.prepare('UPDATE design_comments SET status=? WHERE id=? AND doc_id=?').run('resolved', cid, d.id); if (!r.changes) throw bad('NOT_FOUND'); return { id: cid, status: 'resolved' }; }
export function listComments(engine, principal, id) { const d = row(engine, principal, id); return engine.db.prepare('SELECT id, version, object_id objectId, body, status, author, at FROM design_comments WHERE doc_id=? ORDER BY at, rowid').all(d.id); }
export function submitReview(engine, principal, id) { const d = row(engine, principal, id, 'design.write'); if (d.status === 'in_review') return getDoc(engine, principal, id); engine.db.prepare("UPDATE design_docs SET status='in_review', updated_at=? WHERE id=?").run(nowIso(), d.id); return getDoc(engine, principal, id); }
export function decide(engine, principal, id, { decision, note = '' }) {
  const d = row(engine, principal, id, 'design.approve'); if (!['approved', 'rejected'].includes(decision)) throw bad('BAD_REQUEST', 'decision'); if (d.status !== 'in_review') throw bad('CONFLICT', 'documento nao esta em revisao');
  if (decision === 'approved') engine._assert(principal, 'design.approve', { orgId: d.org_id, critical: true }); // aprovacao visual = acao critica (MFA)
  if (decision === 'approved' && engine.db.prepare("SELECT 1 FROM design_comments WHERE doc_id=? AND status='open'").get(d.id)) throw bad('CONFLICT', 'ha comentarios abertos');
  engine.db.prepare('UPDATE design_docs SET status=?, approved_version=CASE WHEN ?=\'approved\' THEN cursor ELSE approved_version END, updated_at=? WHERE id=?').run(decision, decision, nowIso(), d.id);
  engine.db.prepare('INSERT INTO design_reviews(doc_id,version,decision,note,reviewer,at) VALUES (?,?,?,?,?,?)').run(d.id, d.cursor, decision, String(note).slice(0, 500), principal.id, nowIso());
  audit(engine.db, { actor: principal.id, orgId: d.org_id, action: 'design.review', resource: d.id, decision: 'allow', reason: decision, now: engine.now() }); return getDoc(engine, principal, id);
}

// ---------------- exportadores ----------------
const ctxFor = (engine, d, data) => { const tokens = d.brand_id ? JSON.parse(engine.db.prepare('SELECT tokens FROM brand_kits WHERE id=?').get(d.brand_id)?.tokens ?? '{}') : {}; return { tokens, assets: assetsFor(engine, d.org_id, usedAssets(data)), brandFonts: (tokens.fonts ?? []).map((f) => f.family) }; };
const out = (filename, contentType, buf, warnings = [], extra = {}) => { const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf, 'utf8'); return { filename, contentType, sha256: sha(b), size: b.length, dataBase64: b.toString('base64'), warnings, ...extra }; };
export const EXPORTS = { scene2d: ['svg', 'png', 'pdf', 'json'], image: ['png', 'before-png', 'json'], web: ['html', 'json'], video: ['srt', 'vtt', 'edl', 'json'], motion: ['svg', 'frame-png', 'json'], scene3d: ['gltf', 'glb', 'json'], audio: ['wav', 'json'], slides: ['html', 'pdf', 'pptx', 'json'], campaign: ['json', 'html'], template: ['json'], prototype: ['html', 'json'] };
export function exportDoc(engine, principal, id, { format, version: ver = null, scale = 1, variant = null, time = 0 }) {
  const d = row(engine, principal, id); const kind = ENVS[d.env].kind; const v = version(engine, d.id, ver ?? d.cursor); const data = v.data; const base = `${d.title.replace(/[^\w-]+/g, '_').slice(0, 40)}-v${v.version}`;
  const formats = [...EXPORTS[kind], ...(d.env === 'DS-02' ? ['tokens-json', 'tokens-css', 'manual-pdf'] : []), ...(d.env === 'DS-04' ? ['handoff-json'] : []), ...(d.env === 'DS-11' ? ['variants-json'] : [])];
  if (!formats.includes(format)) throw bad('BAD_REQUEST', `formato ${format} nao suportado em ${d.env}`);
  const ctx = ctxFor(engine, d, data);
  for (const aid of usedAssets(data)) { const a = ctx.assets[aid]; if (a && a.license === 'unknown') throw bad('RIGHTS_UNVERIFIED', `asset ${aid} sem direitos declarados`); } // exportar com direito nao verificado e recusado
  if (format === 'json') return out(`${base}.json`, 'application/json', JSON.stringify({ schema: 'tentacle-design-doc/1', env: d.env, version: v.version, data }, null, 2));
  if (kind === 'scene2d') {
    let canvas = data.canvas; let items = data.items;
    if (variant) { if (d.env !== 'DS-11') throw bad('BAD_REQUEST', 'variant so em DS-11'); const vs = socialVariants(data)[variant]; if (!vs) throw bad('BAD_REQUEST', 'variant'); canvas = vs.canvas; items = vs.items; }
    if (format === 'svg') { const r = renderSvg(canvas, items, ctx); return out(`${base}.svg`, 'image/svg+xml', r.svg, r.warnings); }
    if (format === 'png') { const r = rasterize(canvas, items, ctx, Math.min(4, Math.max(0.1, Number(scale) || 1))); return out(`${base}.png`, 'image/png', r.png, r.warnings, { width: r.width, height: r.height }); }
    if (format === 'pdf' || format === 'manual-pdf') {
      const pages = format === 'pdf' ? [{ w: canvas.w, h: canvas.h, items: [{ type: 'rect', x: 0, y: 0, w: canvas.w, h: canvas.h, fill: canvas.bg }, ...items.filter((i) => ['rect', 'text', 'line'].includes(i.type)).map((i) => ({ ...i, fill: i.fill?.startsWith('$') ? (ctx.tokens.colors?.[i.fill.slice(1).replace(/^brand\./, '')] ?? '#000000') : i.fill, stroke: i.stroke?.startsWith('$') ? '#000000' : i.stroke }))] }]
        : (data.manual?.sections?.length ? data.manual.sections : [{ title: data.brand?.name ?? 'Marca', body: '' }]).map((s) => ({ w: 595, h: 842, items: [{ type: 'text', x: 48, y: 64, text: s.title, fontSize: 24 }, ...s.body.match(/.{1,70}(\s|$)/g)?.slice(0, 40).map((ln, i) => ({ type: 'text', x: 48, y: 120 + i * 18, text: ln.trim(), fontSize: 12 })) ?? []] }));
      return out(`${base}.pdf`, 'application/pdf', writePdf(pages, { title: d.title }), items.some((i) => !['rect', 'text', 'line'].includes(i.type)) && format === 'pdf' ? ['PDF_ITEMS_OMITTED:curvas e imagens nao entram no PDF'] : []);
    }
    if (format === 'tokens-json') return out(`${base}-tokens.json`, 'application/json', JSON.stringify(ctx.tokens, null, 2));
    if (format === 'tokens-css') return out(`${base}-tokens.css`, 'text/css', tokensCss(ctx.tokens));
    if (format === 'handoff-json') { const h = uiHandoff(data, ctx.tokens); return out(`${base}-handoff.json`, 'application/json', JSON.stringify(h, null, 2), h.warnings); }
    if (format === 'variants-json') { const vs = socialVariants(data); return out(`${base}-variants.json`, 'application/json', JSON.stringify(Object.fromEntries(Object.entries(vs).map(([k, x]) => [k, { width: x.canvas.w, height: x.canvas.h, safeAreaViolations: x.safeAreaViolations, svg: renderSvg(x.canvas, x.items, ctx).svg }])), null, 2)); }
  }
  if (kind === 'image') { const r = renderImageDoc(data, ctx.assets); return out(`${base}.png`, 'image/png', format === 'png' ? r.png : r.beforePng, [], { before: r.before, after: r.after }); }
  if (kind === 'web') { const p = data.pages[0]; return out(`${base}.html`, 'text/html', `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${p.title.replace(/[<>&]/g, '')}</title><style>${p.css}</style></head><body>${p.html}</body></html>`); }
  if (kind === 'video') { const cues = videoCues(data); if (format === 'srt') return out(`${base}.srt`, 'application/x-subrip', toSrt(cues)); if (format === 'vtt') return out(`${base}.vtt`, 'text/vtt', toVtt(cues)); return out(`${base}-edl.json`, 'application/json', JSON.stringify(videoEdl(data), null, 2)); }
  if (kind === 'motion') { if (format === 'svg') { const r = motionSvg(data, ctx); return out(`${base}.svg`, 'image/svg+xml', r.svg, r.warnings); } const r = rasterize(data.canvas, motionFrame(data, Math.min(Math.max(Number(time) || 0, 0), data.duration)), ctx); return out(`${base}-frame.png`, 'image/png', r.png, r.warnings); }
  if (kind === 'scene3d') { const g = buildGltf(data); const errs = checkGltf(g); if (errs.length) throw bad('BAD_REQUEST', `glTF invalido: ${errs.join(',')}`); if (format === 'glb') return out(`${base}.glb`, 'model/gltf-binary', toGlb(g)); return out(`${base}.gltf`, 'model/gltf+json', JSON.stringify(g)); }
  if (kind === 'audio') { const r = mixWav(data); return out(`${base}.wav`, 'audio/wav', r.wav, r.clipped ? ['CLIPPING'] : [], { durationSec: r.durationSec, peaks: waveformPeaks(r.wav, 32) }); }
  if (kind === 'slides') { if (format === 'pptx') { const w = []; const r = buildPptx(data, { resolve: (c) => (c == null ? null : resolveColor(c, ctx.tokens, w)), assets: ctx.assets, title: d.title }); return out(`${base}.pptx`, 'application/vnd.openxmlformats-officedocument.presentationml.presentation', r.buffer, [...w, ...r.warnings]); } if (format === 'html') return out(`${base}.html`, 'text/html', slidesHtml(data, ctx)); return out(`${base}.pdf`, 'application/pdf', slidesPdf(data, d.title)); }
  if (kind === 'campaign') return out(`${base}.html`, 'text/html', `<!doctype html><meta charset="utf-8"><title>Campanha</title><h1>${data.brief.objective.replace(/[<>&]/g, '')}</h1><p>${data.brief.message.replace(/[<>&]/g, '')}</p><ul>${data.pieces.map((p) => `<li>${p.channel}: ${p.status}</li>`).join('')}</ul>`);
  if (kind === 'prototype') return out(`${base}.html`, 'text/html', prototypeHtml(data), [], { simulation: true, report: prototypeReport(data) });
  throw bad('BAD_REQUEST', 'formato');
}
export function prototypeCheck(engine, principal, id) { const d = row(engine, principal, id); if (d.env !== 'DS-15') throw bad('BAD_REQUEST', 'so DS-15'); return prototypeReport(version(engine, d.id, d.cursor).data); }
export function uiContrast(engine, principal, id) { const d = row(engine, principal, id); if (d.env !== 'DS-04') throw bad('BAD_REQUEST', 'so DS-04'); const data = version(engine, d.id, d.cursor).data; return uiHandoff(data, ctxFor(engine, d, data).tokens).contrast; }

// ---------------- templates (DS-14) ----------------
export function instantiateTemplate(engine, principal, id, { title, values = {}, brandId = null }) {
  const d = row(engine, principal, id, 'design.write'); if (d.env !== 'DS-14') throw bad('BAD_REQUEST', 'so DS-14'); const t = version(engine, d.id, d.cursor).data; const slots = t.items.filter((i) => i.slot);
  for (const k of Object.keys(values)) if (!slots.some((s) => s.slot.name === k)) throw bad('BAD_REQUEST', `slot ${k} inexistente`);
  const items = structuredClone(t.items).map((i) => { if (!i.slot) return i; const val = values[i.slot.name]; if (val === undefined) return i; if (i.slot.kind === 'text') i.text = val; else if (i.slot.kind === 'color') i.fill = val; else i.assetId = val; return i; }).map((i) => { const { slot, ...rest } = i; return rest; });
  return createDoc(engine, principal, { env: t.targetEnv, title: title ?? `${d.title} (instancia)`, data: { canvas: t.canvas, items }, brandId: brandId ?? d.brand_id, sourceDocId: d.id });
}

// ---------------- Factory (DS-01): briefing, roteamento, encaminhamento e entrega ----------------
export const ROLES = ['Diretor de Arte', 'Designer Grafico', 'Brand Designer', 'UI/UX', 'Designer Web', 'Ilustrador', 'Retocador de Imagem', 'Editor de Video', 'Motion Designer', '3D Artist', 'Sound Designer', 'Social Designer', 'Presentation Designer', 'Copywriter', 'Revisor de Acessibilidade', 'Especialista em Impressao e Direitos'];
export function createBrief(engine, principal, { title, env, brandId = null, requirements = '' }) {
  org(engine, principal, 'design.write'); if (typeof title !== 'string' || !title.trim() || title.length > 120) throw bad('BAD_REQUEST', 'title'); if (!ENVS[env]) throw bad('BAD_REQUEST', 'env'); if (brandId) brandOf(engine, principal, brandId);
  if (typeof requirements !== 'string' || requirements.length > 3000 || /[<>]/.test(requirements)) throw bad('BAD_REQUEST', 'requirements'); const id = newId('brf');
  engine.db.prepare("INSERT INTO design_briefs(id,org_id,title,env,brand_id,requirements,status,created_by,created_at) VALUES (?,?,?,?,?,?, 'aberto',?,?)").run(id, principal.orgId, title.trim(), env, brandId, requirements, principal.id, nowIso()); return briefState(engine, principal, id);
}
export function briefState(engine, principal, id) {
  org(engine, principal, 'design.read'); const b = engine.db.prepare('SELECT * FROM design_briefs WHERE id=? AND org_id=?').get(id, principal.orgId); if (!b) throw bad('NOT_FOUND');
  const docs = engine.db.prepare('SELECT id, env, title, status, approved_version approvedVersion FROM design_docs WHERE brief_id=? ORDER BY created_at').all(b.id); return { id: b.id, title: b.title, env: b.env, brandId: b.brand_id, requirements: b.requirements, status: b.status, docs, deliveredAt: b.delivered_at };
}
export function listBriefs(engine, principal) { org(engine, principal, 'design.read'); return engine.db.prepare('SELECT id FROM design_briefs WHERE org_id=? ORDER BY created_at DESC').all(principal.orgId).map((r) => briefState(engine, principal, r.id)); }
export function routeBrief(engine, principal, id, { env = null } = {}) {
  org(engine, principal, 'design.write'); const b = briefState(engine, principal, id); const target = env ?? b.env; const doc = createDoc(engine, principal, { env: target, title: b.title, brandId: b.brandId, briefId: b.id, data: defaultData(target) });
  engine.db.prepare("UPDATE design_briefs SET status='em_andamento' WHERE id=?").run(b.id); return { brief: briefState(engine, principal, id), doc: { id: doc.id, env: doc.env } };
}
export function defaultData(env) {
  const k = ENVS[env].kind; if (k === 'scene2d') return env === 'DS-11' ? { format: 'post-quadrado', items: [] } : { canvas: { w: 1080, h: 1080 }, items: [] };
  if (k === 'web') return { pages: [{ id: 'home', title: 'Pagina inicial', html: '<main><h1>Titulo</h1></main>', css: '' }] }; if (k === 'prototype') return { screens: [{ id: 'inicio', name: 'Inicio', body: '', hotspots: [] }] }; if (k === 'slides') return { slides: [{ id: 's1', layout: 'title', items: [], notes: '' }] };
  if (k === 'template') return { targetEnv: 'DS-11', canvas: { w: 1080, h: 1080 }, items: [] }; return {};
}
export function forwardDoc(engine, principal, id, { toEnv }) {
  const d = row(engine, principal, id, 'design.write'); if (d.status !== 'approved') throw bad('CONFLICT', 'so pecas aprovadas podem ser encaminhadas'); const src = version(engine, d.id, d.approved_version).data; const from = ENVS[d.env].kind; const to = ENVS[toEnv]?.kind; if (!to) throw bad('BAD_REQUEST', 'toEnv');
  let data; if (from === 'scene2d' && to === 'scene2d') data = { ...src, ...(toEnv === 'DS-11' ? { format: 'post-quadrado' } : {}) }; else if (from === 'scene2d' && to === 'slides') data = { slides: [{ id: 's1', layout: 'blank', items: src.items, notes: '' }] }; else if (from === 'scene2d' && to === 'campaign') data = { brief: {}, pieces: [{ id: 'p1', channel: 'social', docId: d.id, status: 'em_revisao' }] }; else if (to === 'prototype') data = { screens: [{ id: 'tela1', name: d.title, docId: d.id, body: '', hotspots: [] }] }; else throw bad('BAD_REQUEST', `encaminhamento ${d.env} -> ${toEnv} nao suportado`);
  return createDoc(engine, principal, { env: toEnv, title: `${d.title} -> ${ENVS[toEnv].name}`, data, brandId: d.brand_id, briefId: d.brief_id, sourceDocId: d.id }); // mesmo cliente/projeto (marca e briefing), sem duplicar cadastro
}
export function deliverBrief(engine, principal, id) {
  org(engine, principal, 'design.approve'); const b = briefState(engine, principal, id); if (!b.docs.length) throw bad('CONFLICT', 'briefing sem pecas'); if (b.docs.some((x) => x.status !== 'approved')) throw bad('CONFLICT', 'todas as pecas precisam estar aprovadas');
  engine.db.prepare("UPDATE design_briefs SET status='entregue', delivered_at=? WHERE id=?").run(nowIso(), b.id); return { ...briefState(engine, principal, id), manifest: b.docs.map((x) => ({ docId: x.id, env: x.env, approvedVersion: x.approvedVersion })) };
}
export function campaignDispatch() { throw bad('NO_DISPATCH', 'nenhum disparo ou publicacao e permitido'); }
export function aiAssist() { throw bad('AI_UNAVAILABLE', 'sem chave OpenRouter no cofre; a edicao manual segue disponivel'); }

// ---------------- render com checkpoint (cancelavel e retomavel) ----------------
const ffmpegOk = (() => { let r; return () => (r ??= (() => { try { const x = spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8', timeout: 5000 }); return x.status === 0 ? (/libx264/.test(x.stdout) ? 'libx264' : /\bmpeg4\b/.test(x.stdout) ? 'mpeg4' : null) : null; } catch { return null; } })()); })();
export function createRender(engine, principal, id, { kind }) {
  const d = row(engine, principal, id, 'design.write'); const k = ENVS[d.env].kind; if (!((kind === 'motion-frames' && k === 'motion') || (kind === 'video-mp4' && k === 'video'))) throw bad('BAD_REQUEST', 'render nao se aplica a este ambiente');
  const data = version(engine, d.id, d.cursor).data; const total = kind === 'motion-frames' ? Math.ceil(data.duration * data.fps) + 1 : 1; const rid = newId('rnd');
  let status = 'queued'; let error = null; if (kind === 'video-mp4' && (engine.disableFfmpeg || !ffmpegOk())) { status = 'blocked'; error = 'FFMPEG_UNAVAILABLE'; }
  engine.db.prepare('INSERT INTO design_renders(id,doc_id,org_id,version,kind,status,progress,total,error,created_by,created_at) VALUES (?,?,?,?,?,?,0,?,?,?,?)').run(rid, d.id, d.org_id, d.cursor, kind, status, total, error, principal.id, nowIso()); return renderShape(engine.db.prepare('SELECT * FROM design_renders WHERE id=?').get(rid));
}
const renderShape = (r) => ({ id: r.id, docId: r.doc_id, version: r.version, kind: r.kind, status: r.status, progress: r.progress, total: r.total, error: r.error, resultHash: r.result_hash });
const renderOf = (engine, principal, rid) => { const r = engine.db.prepare('SELECT * FROM design_renders WHERE id=?').get(rid); if (!r || r.org_id !== principal.orgId) throw bad('NOT_FOUND'); engine._assert(principal, 'design.write', { orgId: r.org_id }); return r; };
export const getRender = (engine, principal, rid) => renderShape(renderOf(engine, principal, rid));
export function cancelRender(engine, principal, rid) { const r = renderOf(engine, principal, rid); if (!['queued', 'running'].includes(r.status)) throw bad('CONFLICT', `render ${r.status}`); engine.db.prepare("UPDATE design_renders SET status='canceled' WHERE id=?").run(r.id); return renderShape(engine.db.prepare('SELECT * FROM design_renders WHERE id=?').get(r.id)); }
export function resumeRender(engine, principal, rid) { const r = renderOf(engine, principal, rid); if (!['canceled', 'failed'].includes(r.status)) throw bad('CONFLICT', `render ${r.status}`); engine.db.prepare("UPDATE design_renders SET status='queued', error=NULL WHERE id=?").run(r.id); return renderShape(engine.db.prepare('SELECT * FROM design_renders WHERE id=?').get(r.id)); }
export async function stepRender(engine, principal, rid, n = 10) {
  const r = renderOf(engine, principal, rid); if (r.status === 'blocked') throw bad('RENDER_BLOCKED', r.error); if (!['queued', 'running'].includes(r.status)) throw bad('CONFLICT', `render ${r.status}`);
  const d = engine.db.prepare('SELECT * FROM design_docs WHERE id=?').get(r.doc_id); const data = version(engine, d.id, r.version).data; const ctx = ctxFor(engine, d, data); engine.db.prepare("UPDATE design_renders SET status='running' WHERE id=?").run(r.id);
  try {
    if (r.kind === 'motion-frames') {
      let p = r.progress; const end = Math.min(r.total, p + Math.max(1, Math.min(50, n)));
      for (; p < end; p++) { const cur = engine.db.prepare('SELECT status FROM design_renders WHERE id=?').get(r.id).status; if (cur === 'canceled') break; const t = Math.min(data.duration, p / data.fps); const png = rasterize(data.canvas, motionFrame(data, t), ctx).png; engine.db.prepare('INSERT OR REPLACE INTO design_render_frames(render_id,n,png) VALUES (?,?,?)').run(r.id, p, png); engine.db.prepare('UPDATE design_renders SET progress=? WHERE id=?').run(p + 1, r.id); }
      const fin = engine.db.prepare('SELECT * FROM design_renders WHERE id=?').get(r.id); if (fin.status !== 'canceled' && fin.progress >= fin.total) { const h = sha(Buffer.concat(engine.db.prepare('SELECT png FROM design_render_frames WHERE render_id=? ORDER BY n').all(r.id).map((x) => Buffer.from(x.png)))); engine.db.prepare("UPDATE design_renders SET status='succeeded', result_hash=? WHERE id=?").run(h, r.id); } else if (fin.status !== 'canceled') engine.db.prepare("UPDATE design_renders SET status='queued' WHERE id=?").run(r.id);
    } else { const buf = await renderVideo(data, ctx); engine.db.prepare("UPDATE design_renders SET status='succeeded', progress=1, result_hash=?, result=? WHERE id=?").run(sha(buf), buf, r.id); }
  } catch (e) { engine.db.prepare("UPDATE design_renders SET status='failed', error=? WHERE id=?").run(String(e.message).slice(0, 300), r.id); }
  return renderShape(engine.db.prepare('SELECT * FROM design_renders WHERE id=?').get(r.id));
}
export function renderFrame(engine, principal, rid, n) { const r = renderOf(engine, principal, rid); const f = engine.db.prepare('SELECT png FROM design_render_frames WHERE render_id=? AND n=?').get(r.id, Number(n)); if (!f) throw bad('NOT_FOUND', 'quadro'); return out(`frame-${n}.png`, 'image/png', Buffer.from(f.png)); }
export function renderResult(engine, principal, rid) { const r = renderOf(engine, principal, rid); if (r.status !== 'succeeded' || !r.result) throw bad('NOT_FOUND', 'sem resultado'); return out(`render-${r.id}.mp4`, 'video/mp4', Buffer.from(r.result)); }
async function renderVideo(data, ctx) {
  const enc = ffmpegOk(); if (!enc) throw bad('RENDER_BLOCKED', 'FFMPEG_UNAVAILABLE');
  const total = Math.max(0.1, ...data.tracks.flatMap((t) => t.clips.map((c) => c.start + c.dur))); const vt = data.tracks.find((t) => t.type === 'video'); const segs = []; let at = 0;
  for (const c of [...(vt?.clips ?? [])].sort((a, b) => a.start - b.start)) { if (c.start > at + 1e-6) segs.push({ color: '#000000', dur: c.start - at }); if (c.kind === 'color') segs.push({ color: (c.color ?? '#000000').startsWith('$') ? '#000000' : (c.color ?? '#000000'), dur: c.dur }); at = c.start + c.dur; }
  if (at < total - 1e-6) segs.push({ color: '#000000', dur: total - at }); if (!segs.length) segs.push({ color: '#000000', dur: total });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-render-')); const outFile = path.join(dir, 'out.mp4'); const wavFile = path.join(dir, 'a.wav');
  try {
    const tones = data.tracks.filter((t) => t.type === 'audio').map((t) => ({ gain: 1, mute: false, ...t, clips: t.clips.filter((c) => c.kind === 'tone').map((c) => ({ ...c, gain: 1 })) })); const hasAudio = tones.some((t) => t.clips.length);
    if (hasAudio) fs.writeFileSync(wavFile, mixWav({ sampleRate: 22050, tracks: tones }).wav);
    const args = ['-y', '-hide_banner', '-loglevel', 'error']; segs.forEach((s) => args.push('-f', 'lavfi', '-i', `color=c=0x${s.color.slice(1, 7)}:s=${data.w}x${data.h}:d=${s.dur.toFixed(3)}:r=${data.fps}`));
    if (hasAudio) args.push('-i', wavFile);
    args.push('-filter_complex', `${segs.map((_, i) => `[${i}:v]`).join('')}concat=n=${segs.length}:v=1:a=0[v]`, '-map', '[v]'); if (hasAudio) args.push('-map', `${segs.length}:a`, '-shortest'); args.push('-c:v', enc, '-pix_fmt', 'yuv420p', ...(hasAudio ? ['-c:a', 'aac'] : []), outFile);
    await new Promise((resolve, reject) => { const p = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] }); let err = ''; p.stderr.on('data', (c) => { err += c; }); const t = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('ffmpeg: tempo esgotado')); }, 120_000); p.on('close', (code) => { clearTimeout(t); code === 0 ? resolve() : reject(new Error(`ffmpeg falhou: ${err.slice(0, 200)}`)); }); });
    return fs.readFileSync(outFile);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

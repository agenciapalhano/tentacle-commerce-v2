// Studios de desenvolvimento (TDC-CAP-02-07 Module Studio, 02-10 API Studio, 02-06 Panel Studio, 08-04 UI/UX Studio).
// Artefatos REAIS: cada documento e um arquivo do workspace do projeto (src/workspace.js) e portanto versionado, comparavel e restauravel
// pelo Version Center. Os estudios VALIDAM (nao salvam documento invalido), cruzam referencias entre si (modulo -> API -> painel),
// geram saidas (casos de teste de contrato, resposta de exemplo, HTML de previa de painel, CSS de tokens) e comparam versoes (mudancas incompativeis).
// Nada aqui executa codigo do projeto nem chama IA.
import { listFiles, readFile, commitChanges } from './workspace.js';

const bad = (code, m, detail) => Object.assign(new Error(m ?? code), { code, detail: detail ?? { reason: m ?? code } });
export const KINDS = Object.freeze({
  module: { dir: 'studio/modules', ext: '.module.json', title: 'Module Studio' },
  api: { dir: 'studio/api', ext: '.openapi.json', title: 'API Studio' },
  panel: { dir: 'studio/panels', ext: '.panel.json', title: 'Panel Studio' },
  ux: { dir: 'studio/ux', ext: '.ux.json', title: 'UI/UX Studio' },
});
const ID = /^[a-z][a-z0-9-]{1,39}$/; const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/; const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const F = (level, path, msg) => ({ level, path, message: msg });
const METHODS = ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'];

// ---------- Module Studio ----------
function validateModule(d, ctx) {
  const f = [];
  if (!isObj(d)) return [F('error', '', 'documento deve ser um objeto')];
  if (!ID.test(d.id ?? '')) f.push(F('error', 'id', 'id: minúsculas, números e hífen (2–40), começando por letra'));
  if (typeof d.name !== 'string' || !d.name.trim()) f.push(F('error', 'name', 'nome obrigatório'));
  if (!SEMVER.test(d.version ?? '')) f.push(F('error', 'version', 'versão semântica (ex.: 1.0.0)'));
  const list = (k) => (Array.isArray(d[k]) ? d[k] : d[k] === undefined ? [] : (f.push(F('error', k, 'deve ser lista')), []));
  const perms = list('permissions'); if (new Set(perms).size !== perms.length) f.push(F('error', 'permissions', 'permissões duplicadas'));
  for (const p of perms) if (!/^[a-z][a-z0-9_.-]{1,40}$/.test(p)) f.push(F('error', 'permissions', `permissão inválida: ${String(p).slice(0, 30)}`));
  const seen = new Set();
  list('routes').forEach((r, i) => {
    if (!isObj(r) || typeof r.path !== 'string' || !r.path.startsWith('/')) return f.push(F('error', `routes[${i}]`, 'rota precisa de path iniciado por /'));
    const k = `${(r.method ?? 'GET').toUpperCase()} ${r.path}`; if (seen.has(k)) f.push(F('error', `routes[${i}]`, `rota duplicada: ${k}`)); seen.add(k);
    if (r.permission && !perms.includes(r.permission)) f.push(F('error', `routes[${i}].permission`, `permissão ${r.permission} não declarada no módulo`));
    if (r.operationId && ctx?.ops && !ctx.ops.has(r.operationId)) f.push(F('error', `routes[${i}].operationId`, `operação ${r.operationId} não existe em nenhuma API do projeto`));
  });
  for (const k of ['dependsOn', 'apis', 'panels']) for (const x of list(k)) {
    if (!ID.test(x)) f.push(F('error', k, `referência inválida: ${String(x).slice(0, 30)}`));
    else if (ctx && k === 'dependsOn' && !ctx.modules.has(x)) f.push(F('error', k, `módulo ${x} não existe no projeto`));
    else if (ctx && k === 'apis' && !ctx.apis.has(x)) f.push(F('error', k, `API ${x} não existe no projeto`));
    else if (ctx && k === 'panels' && !ctx.panels.has(x)) f.push(F('warn', k, `painel ${x} ainda não existe no projeto`));
  }
  if (list('dependsOn').includes(d.id)) f.push(F('error', 'dependsOn', 'módulo não pode depender de si mesmo'));
  return f;
}
export function moduleGraph(modules) { // modules: {id: doc}; devolve ordem topologica e ciclos
  const ids = Object.keys(modules); const state = {}; const order = []; const cycles = [];
  const visit = (id, stack) => {
    if (state[id] === 2) return; if (state[id] === 1) { cycles.push([...stack.slice(stack.indexOf(id)), id]); return; }
    state[id] = 1; for (const d of modules[id]?.dependsOn ?? []) if (modules[d]) visit(d, [...stack, id]); state[id] = 2; order.push(id);
  };
  for (const id of ids.sort()) visit(id, []);
  return { order, cycles, edges: ids.flatMap((id) => (modules[id].dependsOn ?? []).filter((d) => modules[d]).map((d) => ({ from: id, to: d }))) };
}

// ---------- API Studio (OpenAPI 3.x) ----------
const resolveRef = (doc, ref) => { if (typeof ref !== 'string' || !ref.startsWith('#/')) return undefined; return ref.slice(2).split('/').reduce((o, k) => (o ? o[k.replaceAll('~1', '/').replaceAll('~0', '~')] : undefined), doc); };
export function listOperations(doc) {
  const out = [];
  for (const [p, item] of Object.entries(doc?.paths ?? {})) for (const m of METHODS) if (isObj(item?.[m])) out.push({ method: m.toUpperCase(), path: p, operationId: item[m].operationId, summary: item[m].summary, op: item[m], item });
  return out;
}
function validateApi(d) {
  const f = [];
  if (!isObj(d)) return [F('error', '', 'documento deve ser um objeto')];
  if (typeof d.openapi !== 'string' || !/^3\.[01]\.\d+$/.test(d.openapi)) f.push(F('error', 'openapi', 'versão OpenAPI 3.0.x ou 3.1.x'));
  if (!isObj(d.info) || typeof d.info.title !== 'string' || !SEMVER.test(d.info.version ?? '')) f.push(F('error', 'info', 'info.title e info.version (semver) obrigatórios'));
  if (!isObj(d.paths) || !Object.keys(d.paths).length) f.push(F('error', 'paths', 'ao menos um caminho'));
  const ids = new Set(); const schemes = new Set(Object.keys(d.components?.securitySchemes ?? {}));
  const checkRefs = (node, at) => { if (Array.isArray(node)) node.forEach((x, i) => checkRefs(x, `${at}[${i}]`)); else if (isObj(node)) { if (typeof node.$ref === 'string' && resolveRef(d, node.$ref) === undefined) f.push(F('error', at, `$ref sem destino: ${node.$ref.slice(0, 80)}`)); for (const [k, v] of Object.entries(node)) checkRefs(v, `${at}.${k}`); } };
  checkRefs(d.paths, 'paths'); checkRefs(d.components, 'components');
  for (const [p, item] of Object.entries(d.paths ?? {})) {
    if (!p.startsWith('/')) f.push(F('error', `paths.${p}`, 'caminho deve iniciar por /'));
    const tmpl = [...p.matchAll(/\{(\w+)\}/g)].map((x) => x[1]);
    for (const m of METHODS) {
      const op = item?.[m]; if (!op) continue; const at = `paths.${p}.${m}`;
      if (!isObj(op)) { f.push(F('error', at, 'operação inválida')); continue; }
      if (!op.operationId) f.push(F('error', at, 'operationId obrigatório')); else if (ids.has(op.operationId)) f.push(F('error', at, `operationId duplicado: ${op.operationId}`)); else ids.add(op.operationId);
      if (!isObj(op.responses) || !Object.keys(op.responses).length) f.push(F('error', `${at}.responses`, 'ao menos uma resposta'));
      else if (!Object.keys(op.responses).some((c) => /^(2\d\d|default)$/.test(c))) f.push(F('warn', `${at}.responses`, 'nenhuma resposta de sucesso (2xx) declarada'));
      const params = [...(item.parameters ?? []), ...(op.parameters ?? [])].map((x) => (x?.$ref ? resolveRef(d, x.$ref) : x)).filter(Boolean);
      const pathParams = params.filter((x) => x.in === 'path');
      for (const t of tmpl) if (!pathParams.some((x) => x.name === t)) f.push(F('error', at, `parâmetro de caminho {${t}} não declarado`));
      for (const x of pathParams) { if (!tmpl.includes(x.name)) f.push(F('error', at, `parâmetro ${x.name} não existe no caminho`)); if (x.required !== true) f.push(F('error', at, `parâmetro de caminho ${x.name} deve ser required: true`)); }
      for (const s of op.security ?? d.security ?? []) for (const k of Object.keys(s)) if (!schemes.has(k)) f.push(F('error', `${at}.security`, `esquema de segurança ${k} não declarado em components.securitySchemes`));
      if (['get', 'head'].includes(m) && op.requestBody) f.push(F('warn', at, `${m.toUpperCase()} com requestBody`));
      if (!op.security && !d.security && !['get'].includes(m)) f.push(F('warn', at, 'operação de escrita sem segurança declarada'));
    }
  }
  return f;
}
export function exampleOf(doc, schema, depth = 0) {
  if (!schema || depth > 6) return null; if (schema.$ref) return exampleOf(doc, resolveRef(doc, schema.$ref), depth + 1);
  if (schema.example !== undefined) return schema.example; if (schema.enum?.length) return schema.enum[0]; if (schema.default !== undefined) return schema.default;
  if (schema.allOf) return Object.assign({}, ...schema.allOf.map((s) => exampleOf(doc, s, depth + 1)));
  const t = Array.isArray(schema.type) ? schema.type.find((x) => x !== 'null') : schema.type;
  if (t === 'object' || schema.properties) return Object.fromEntries(Object.entries(schema.properties ?? {}).map(([k, v]) => [k, exampleOf(doc, v, depth + 1)]));
  if (t === 'array') return [exampleOf(doc, schema.items, depth + 1)];
  if (t === 'integer' || t === 'number') return schema.minimum ?? 0; if (t === 'boolean') return false;
  if (schema.format === 'date-time') return '2026-01-01T00:00:00Z'; if (schema.format === 'uuid') return '00000000-0000-4000-8000-000000000000';
  return t === 'string' ? (schema.format === 'email' ? 'usuario@example.com' : 'texto') : null;
}
export function mockResponse(doc, operationId) {
  const o = listOperations(doc).find((x) => x.operationId === operationId); if (!o) throw bad('NOT_FOUND', 'operationId');
  const code = Object.keys(o.op.responses).find((c) => /^2\d\d$/.test(c)) ?? Object.keys(o.op.responses)[0];
  const r = o.op.responses[code]?.$ref ? resolveRef(doc, o.op.responses[code].$ref) : o.op.responses[code];
  const media = r?.content?.['application/json']; return { status: Number(code) || 200, body: media ? (media.example ?? exampleOf(doc, media.schema)) : null };
}
export function contractCases(doc) { // casos de teste de contrato gerados do documento (executaveis por um cliente HTTP)
  return listOperations(doc).map((o) => {
    const params = [...(o.item.parameters ?? []), ...(o.op.parameters ?? [])].map((x) => (x?.$ref ? resolveRef(doc, x.$ref) : x)).filter(Boolean);
    const path = o.path.replace(/\{(\w+)\}/g, (_, n) => encodeURIComponent(String(exampleOf(doc, params.find((x) => x.name === n)?.schema) ?? 'x')));
    const body = o.op.requestBody?.content?.['application/json']; const secured = (o.op.security ?? doc.security ?? []).length > 0;
    return { operationId: o.operationId, method: o.method, path, query: Object.fromEntries(params.filter((x) => x.in === 'query' && x.required).map((x) => [x.name, exampleOf(doc, x.schema)])), body: body ? exampleOf(doc, body.schema) : undefined,
      expectStatus: Object.keys(o.op.responses).filter((c) => /^\d{3}$/.test(c)).map(Number), requiresAuth: secured, negative: secured ? [{ name: 'sem credencial', expectStatus: [401, 403] }] : [] };
  });
}
export function diffApi(a, b) { // mudancas incompativeis (breaking) e compativeis entre duas versoes do documento
  const A = Object.fromEntries(listOperations(a).map((o) => [`${o.method} ${o.path}`, o])); const B = Object.fromEntries(listOperations(b).map((o) => [`${o.method} ${o.path}`, o]));
  const breaking = []; const compatible = [];
  for (const k of Object.keys(A)) {
    if (!B[k]) { breaking.push({ op: k, change: 'operação removida' }); continue; }
    for (const c of Object.keys(A[k].op.responses ?? {})) if (!B[k].op.responses?.[c]) breaking.push({ op: k, change: `resposta ${c} removida` });
    const req = (o, doc) => new Set([...(o.item.parameters ?? []), ...(o.op.parameters ?? [])].map((x) => (x?.$ref ? resolveRef(doc, x.$ref) : x)).filter((x) => x?.required).map((x) => `${x.in}:${x.name}`));
    const ra = req(A[k], a); for (const r of req(B[k], b)) if (!ra.has(r)) breaking.push({ op: k, change: `novo parâmetro obrigatório ${r}` });
    const props = (o, doc) => { const code = Object.keys(o.op.responses ?? {}).find((c) => /^2/.test(c)); const s = o.op.responses?.[code]?.content?.['application/json']?.schema; const r = s?.$ref ? resolveRef(doc, s.$ref) : s; return r?.properties ?? {}; };
    const pa = props(A[k], a); const pb = props(B[k], b);
    for (const n of Object.keys(pa)) { if (!(n in pb)) breaking.push({ op: k, change: `campo de resposta removido: ${n}` }); else if (pa[n]?.type && pb[n]?.type && pa[n].type !== pb[n].type) breaking.push({ op: k, change: `tipo de ${n} mudou: ${pa[n].type} → ${pb[n].type}` }); }
    if (JSON.stringify(A[k].op.security ?? null) !== JSON.stringify(B[k].op.security ?? null)) compatible.push({ op: k, change: 'segurança alterada (revisar)' });
  }
  for (const k of Object.keys(B)) if (!A[k]) compatible.push({ op: k, change: 'operação adicionada' });
  return { breaking, compatible, safe: breaking.length === 0 };
}

// ---------- Panel Studio ----------
const WIDGETS = { stat: 'GET', table: 'GET', list: 'GET', chart: 'GET', text: null, form: 'POST' };
function validatePanel(d, ctx) {
  const f = [];
  if (!isObj(d)) return [F('error', '', 'documento deve ser um objeto')];
  if (!ID.test(d.id ?? '')) f.push(F('error', 'id', 'id inválido')); if (typeof d.title !== 'string' || !d.title.trim()) f.push(F('error', 'title', 'título obrigatório'));
  const cols = d.layout?.columns; if (!Number.isInteger(cols) || cols < 1 || cols > 12) f.push(F('error', 'layout.columns', 'colunas: inteiro de 1 a 12'));
  if (!Array.isArray(d.widgets) || !d.widgets.length) { f.push(F('error', 'widgets', 'ao menos um widget')); return f; }
  const ids = new Set();
  d.widgets.forEach((w, i) => {
    const at = `widgets[${i}]`;
    if (!isObj(w) || !ID.test(w.id ?? '')) return f.push(F('error', at, 'id do widget inválido')); if (ids.has(w.id)) f.push(F('error', at, `widget duplicado: ${w.id}`)); ids.add(w.id);
    if (!(w.type in WIDGETS)) return f.push(F('error', `${at}.type`, `tipo deve ser ${Object.keys(WIDGETS).join(', ')}`));
    if (!Number.isInteger(w.span) || w.span < 1 || (Number.isInteger(cols) && w.span > cols)) f.push(F('error', `${at}.span`, 'span entre 1 e o número de colunas'));
    const need = WIDGETS[w.type];
    if (need) {
      if (!isObj(w.source) || !w.source.api || !w.source.operationId) return f.push(F('error', `${at}.source`, `widget ${w.type} precisa de source { api, operationId }`));
      if (ctx) { const api = ctx.apiDocs[w.source.api]; if (!api) return f.push(F('error', `${at}.source.api`, `API ${w.source.api} não existe no projeto`));
        const o = listOperations(api).find((x) => x.operationId === w.source.operationId); if (!o) return f.push(F('error', `${at}.source.operationId`, `operação ${w.source.operationId} não existe em ${w.source.api}`));
        if (o.method !== need) f.push(F('error', `${at}.source`, `widget ${w.type} exige ${need}; a operação é ${o.method}`)); }
    }
  });
  return f;
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export function renderPanel(panel, apiDocs = {}) { // HTML estatico, escapado, com dados de EXEMPLO do contrato (nao ha dado real aqui)
  const cell = (w) => {
    let body = ''; const doc = apiDocs[w.source?.api]; let data = null; if (doc && w.source?.operationId) { try { data = mockResponse(doc, w.source.operationId).body; } catch { data = null; } }
    if (w.type === 'text') body = `<p>${esc(w.text)}</p>`;
    else if (w.type === 'stat') body = `<p class="v">${esc(typeof data === 'object' && data ? Object.values(data).find((x) => typeof x === 'number') ?? '—' : data ?? '—')}</p>`;
    else if (w.type === 'form') body = `<p class="m">Formulário → ${esc(w.source?.operationId)}</p>`;
    else { const rows = Array.isArray(data) ? data : data && typeof data === 'object' ? Object.values(data).find(Array.isArray) ?? [data] : []; const cols = [...new Set(rows.flatMap((r) => (isObj(r) ? Object.keys(r) : [])))].slice(0, 6);
      body = `<table><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows.slice(0, 5).map((r) => `<tr>${cols.map((c) => `<td>${esc(r?.[c])}</td>`).join('')}</tr>`).join('')}</tbody></table>`; }
    return `<section style="grid-column:span ${Number(w.span) || 1}"><h3>${esc(w.title ?? w.id)}</h3>${body}<small>${esc(w.type)}${w.source ? ` · ${esc(w.source.api)}.${esc(w.source.operationId)}` : ''}</small></section>`;
  };
  return `<!doctype html><meta charset="utf-8"><style>body{font:14px system-ui;margin:12px}main{display:grid;grid-template-columns:repeat(${Number(panel.layout?.columns) || 1},1fr);gap:10px}section{border:1px solid #8884;border-radius:8px;padding:10px}h3{margin:0 0 6px;font-size:14px}.v{font-size:28px;margin:0}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #8883;padding:3px 6px;text-align:left;font-size:12px}small{opacity:.6}</style><h2>${esc(panel.title)}</h2><main>${panel.widgets.map(cell).join('')}</main>`;
}

// ---------- UI/UX Studio ----------
const lum = (hex) => { let h = hex.slice(1); if (h.length === 3) h = [...h].map((c) => c + c).join(''); const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return Math.round(((x + 0.05) / (y + 0.05)) * 100) / 100; };
const MIN = { text: 4.5, large: 3, ui: 3 }; const STATES = ['default', 'loading', 'empty', 'error'];
function validateUx(d) {
  const f = [];
  if (!isObj(d)) return [F('error', '', 'documento deve ser um objeto')];
  if (!ID.test(d.id ?? '')) f.push(F('error', 'id', 'id inválido'));
  const colors = d.tokens?.color ?? {}; if (!isObj(colors) || !Object.keys(colors).length) f.push(F('error', 'tokens.color', 'defina ao menos uma cor'));
  for (const [k, v] of Object.entries(colors)) if (typeof v !== 'string' || !HEX.test(v)) f.push(F('error', `tokens.color.${k}`, `cor inválida (use #rgb ou #rrggbb): ${String(v).slice(0, 20)}`));
  for (const [i, p] of (d.pairs ?? []).entries()) {
    const fg = colors[p.fg]; const bg = colors[p.bg]; if (!fg || !bg || !HEX.test(fg) || !HEX.test(bg)) { f.push(F('error', `pairs[${i}]`, 'par referencia cor inexistente ou inválida')); continue; }
    const min = MIN[p.usage ?? 'text']; if (!min) { f.push(F('error', `pairs[${i}].usage`, 'usage: text, large ou ui')); continue; }
    const c = contrast(fg, bg); if (c < min) f.push(F('error', `pairs[${i}]`, `contraste ${c}:1 abaixo de ${min}:1 (WCAG AA) entre ${p.fg} e ${p.bg}`));
  }
  for (const [i, s] of (d.screens ?? []).entries()) {
    if (!isObj(s) || !ID.test(s.id ?? '')) { f.push(F('error', `screens[${i}]`, 'tela precisa de id válido')); continue; }
    const miss = STATES.filter((x) => !(s.states ?? []).includes(x)); if (miss.length) f.push(F('warn', `screens[${i}]`, `tela ${s.id}: estados ausentes: ${miss.join(', ')}`));
    if (!s.a11y?.title) f.push(F('warn', `screens[${i}]`, `tela ${s.id}: sem a11y.title (rótulo/landmark principal)`));
  }
  return f;
}
export function tokensToCss(d) {
  const line = (pre, o) => Object.entries(o ?? {}).filter(([k, v]) => /^[\w-]+$/.test(k) && /^[\w#.%\s,()/-]+$/.test(String(v))).map(([k, v]) => `  --${pre}-${k}: ${v};`);
  return `:root {\n${[...line('color', d.tokens?.color), ...line('space', d.tokens?.space), ...line('radius', d.tokens?.radius), ...line('font', d.tokens?.font)].join('\n')}\n}\n`;
}

// ---------- persistencia + validacao cruzada ----------
const VALID = { module: validateModule, api: validateApi, panel: validatePanel, ux: validateUx };
function snapshotDocs(engine, principal, projectId, { branch = 'main', commit } = {}) {
  const snap = listFiles(engine, principal, projectId, { branch, commit }); const out = { module: {}, api: {}, panel: {}, ux: {}, commit: snap.commit };
  for (const [kind, k] of Object.entries(KINDS)) for (const f of snap.files) if (f.path.startsWith(`${k.dir}/`) && f.path.endsWith(k.ext)) {
    const id = f.path.slice(k.dir.length + 1, -k.ext.length); try { out[kind][id] = JSON.parse(readFile(engine, principal, projectId, f.path, { commit: snap.commit }).content); } catch { out[kind][id] = { __invalid: true }; }
  }
  return out;
}
const ctxOf = (docs, selfKind, selfId) => ({ modules: new Set(Object.keys(docs.module).concat(selfKind === 'module' ? [selfId] : [])), apis: new Set(Object.keys(docs.api)), panels: new Set(Object.keys(docs.panel)), apiDocs: docs.api, ops: new Set(Object.values(docs.api).flatMap((a) => listOperations(a).map((o) => o.operationId))) });
const pathOf = (kind, id) => { if (!KINDS[kind]) throw bad('BAD_REQUEST', 'tipo de artefato'); if (!ID.test(id ?? '')) throw bad('BAD_REQUEST', 'id do artefato inválido'); return `${KINDS[kind].dir}/${id}${KINDS[kind].ext}`; };

export function listArtifacts(engine, principal, projectId, kind, opts) {
  if (!KINDS[kind]) throw bad('BAD_REQUEST', 'tipo'); const docs = snapshotDocs(engine, principal, projectId, opts);
  return { kind, title: KINDS[kind].title, commit: docs.commit, items: Object.entries(docs[kind]).map(([id, d]) => { const findings = d.__invalid ? [F('error', '', 'JSON inválido')] : VALID[kind](d, ctxOf(docs, kind, id)); return { id, title: d.name ?? d.title ?? d.info?.title ?? id, version: d.version ?? d.info?.version ?? null, errors: findings.filter((x) => x.level === 'error').length, warnings: findings.filter((x) => x.level === 'warn').length }; }) };
}
export function getArtifact(engine, principal, projectId, kind, id, opts) {
  const p = pathOf(kind, id); const r = readFile(engine, principal, projectId, p, opts); const doc = JSON.parse(r.content); const docs = snapshotDocs(engine, principal, projectId, { commit: r.commit });
  return { kind, id, path: p, commit: r.commit, doc, findings: VALID[kind](doc, ctxOf(docs, kind, id)) };
}
export function validateArtifact(engine, principal, projectId, kind, doc, { id } = {}) {
  if (!KINDS[kind]) throw bad('BAD_REQUEST', 'tipo'); const docs = snapshotDocs(engine, principal, projectId); const findings = VALID[kind](doc, ctxOf(docs, kind, id ?? doc?.id));
  const extra = {}; if (kind === 'api' && !findings.some((x) => x.level === 'error')) { extra.operations = listOperations(doc).map(({ method, path, operationId, summary }) => ({ method, path, operationId, summary })); }
  return { ok: !findings.some((x) => x.level === 'error'), findings, ...extra };
}
export function saveArtifact(engine, principal, projectId, kind, id, doc, { branch = 'main', message, expectedHead } = {}) {
  const p = pathOf(kind, id); if (isObj(doc) && doc.id !== undefined && kind !== 'api' && doc.id !== id) throw bad('BAD_REQUEST', 'o id do documento deve ser igual ao id do arquivo');
  const v = validateArtifact(engine, principal, projectId, kind, doc, { id }); if (!v.ok) throw bad('VALIDATION_FAILED', 'documento inválido', { reason: 'documento inválido', findings: v.findings.filter((x) => x.level === 'error').slice(0, 20) });
  const out = commitChanges(engine, principal, projectId, { branch, message: message || `${KINDS[kind].title}: ${id}`, changes: [{ op: 'write', path: p, content: `${JSON.stringify(doc, null, 2)}\n` }], expectedHead });
  return { kind, id, path: p, commit: out.id, findings: v.findings };
}
export function deleteArtifact(engine, principal, projectId, kind, id, { branch = 'main', expectedHead } = {}) {
  const p = pathOf(kind, id); const docs = snapshotDocs(engine, principal, projectId, { branch });
  if (kind === 'api') { const users = Object.entries(docs.panel).filter(([, d]) => (d.widgets ?? []).some((w) => w.source?.api === id)).map(([k]) => `painel ${k}`).concat(Object.entries(docs.module).filter(([, d]) => (d.apis ?? []).includes(id)).map(([k]) => `módulo ${k}`)); if (users.length) throw bad('CONFLICT', `API em uso por: ${users.join(', ')}`); }
  if (kind === 'module') { const users = Object.entries(docs.module).filter(([k, d]) => k !== id && (d.dependsOn ?? []).includes(id)).map(([k]) => k); if (users.length) throw bad('CONFLICT', `módulo é dependência de: ${users.join(', ')}`); }
  return { deleted: p, commit: commitChanges(engine, principal, projectId, { branch, message: `${KINDS[kind].title}: remove ${id}`, changes: [{ op: 'delete', path: p }], expectedHead }) };
}
export function projectCheck(engine, principal, projectId, opts) { // validacao cruzada do projeto inteiro + grafo
  const docs = snapshotDocs(engine, principal, projectId, opts); const report = []; let errors = 0; let warnings = 0;
  for (const kind of Object.keys(KINDS)) for (const [id, d] of Object.entries(docs[kind])) { const fs_ = d.__invalid ? [F('error', '', 'JSON inválido')] : VALID[kind](d, ctxOf(docs, kind, id)); for (const x of fs_) { report.push({ kind, id, ...x }); if (x.level === 'error') errors++; else warnings++; } }
  const graph = moduleGraph(docs.module); for (const c of graph.cycles) { report.push({ kind: 'module', id: c[0], level: 'error', path: 'dependsOn', message: `ciclo de dependência: ${c.join(' → ')}` }); errors++; }
  const orphanApis = Object.keys(docs.api).filter((a) => !Object.values(docs.module).some((m) => (m.apis ?? []).includes(a)) && !Object.values(docs.panel).some((pn) => (pn.widgets ?? []).some((w) => w.source?.api === a)));
  return { commit: docs.commit, counts: Object.fromEntries(Object.keys(KINDS).map((k) => [k, Object.keys(docs[k]).length])), errors, warnings, report, graph, unusedApis: orphanApis };
}
export function compareApi(engine, principal, projectId, id, { from, to }) {
  const read = (c) => JSON.parse(readFile(engine, principal, projectId, pathOf('api', id), { commit: c }).content); return diffApi(read(from), read(to));
}
export function apiTools(engine, principal, projectId, id, { operationId, commit } = {}) {
  const r = getArtifact(engine, principal, projectId, 'api', id, { commit }); if (r.findings.some((x) => x.level === 'error')) throw bad('VALIDATION_FAILED', 'API com erros: corrija antes de gerar');
  return operationId ? { mock: mockResponse(r.doc, operationId) } : { cases: contractCases(r.doc), operations: listOperations(r.doc).length };
}
export function panelPreview(engine, principal, projectId, id, opts) { const docs = snapshotDocs(engine, principal, projectId, opts); const d = docs.panel[id]; if (!d || d.__invalid) throw bad('NOT_FOUND', 'painel'); const f = validatePanel(d, ctxOf(docs, 'panel', id)); if (f.some((x) => x.level === 'error')) throw bad('VALIDATION_FAILED', 'painel com erros'); return { html: renderPanel(d, docs.api), note: 'Prévia estática com dados de EXEMPLO do contrato da API; nenhum dado real é lido.' }; }
export function uxExport(engine, principal, projectId, id, opts) { const r = getArtifact(engine, principal, projectId, 'ux', id, opts); if (r.findings.some((x) => x.level === 'error')) throw bad('VALIDATION_FAILED', 'tokens com erros'); return { css: tokensToCss(r.doc), pairs: (r.doc.pairs ?? []).map((p) => ({ ...p, ratio: contrast(r.doc.tokens.color[p.fg], r.doc.tokens.color[p.bg]) })) }; }

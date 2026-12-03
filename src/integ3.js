// Integration Center, parte 2 (04-02..04-09): Connector Builder, API Center + Gateway (chaves com escopo, limite, revogacao, uso real),
// MCP Gateway (ferramentas com esquema, concessoes e auditoria), Technology Center, Biblioteca universal e Marketplace privado.
// Limites honestos: conectores sao validados contra fixtures (sem egress externo nesta versao), o modo live exige credencial e permissao e fica
// NOT_ACTIVE; o gateway protege apenas handlers internos allowlisted; marketplace e privado por organizacao (sem catalogo publico).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { newId, nowIso } from './db.js';
import { bad, aud, need, str, num, oneOf, uniq, safe, recGet, recMust, recList, recPut, recHistory, KEY } from './kit.js';
import { assertUrl } from './integ2.js';
import { overview as archOverview } from './arch.js';
import { overview as mktOverview } from './marketing.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (e, p, a, crit = false) => e._assert(p, a, { orgId: p.orgId, critical: crit });
const strip = (r) => { if (!r) return r; const { id, kind, createdBy, createdAt, updatedBy, ...rest } = r; void [id, kind, createdBy, createdAt, updatedBy]; return rest; };
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

// ---------- validador de esquema (subconjunto de JSON Schema, sem dependencia externa) ----------
export function validate(schema, v, at = '$') {
  const errs = []; const t = schema?.type; const kind = Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
  if (!schema || typeof schema !== 'object') return errs;
  if (schema.enum && !schema.enum.includes(v)) errs.push(`${at}: valor fora de ${JSON.stringify(schema.enum)}`);
  if (t === 'integer') { if (!Number.isInteger(v)) errs.push(`${at}: esperado inteiro`); } else if (t && t !== kind) { errs.push(`${at}: esperado ${t}, recebido ${kind}`); return errs; }
  if (t === 'string') { if (schema.minLength != null && v.length < schema.minLength) errs.push(`${at}: curto demais`); if (schema.maxLength != null && v.length > schema.maxLength) errs.push(`${at}: longo demais`); if (schema.pattern && !new RegExp(schema.pattern).test(v)) errs.push(`${at}: formato inválido`); }
  if ((t === 'number' || t === 'integer') && typeof v === 'number') { if (schema.minimum != null && v < schema.minimum) errs.push(`${at}: abaixo do mínimo`); if (schema.maximum != null && v > schema.maximum) errs.push(`${at}: acima do máximo`); }
  if (t === 'array' && schema.items) v.forEach((x, i) => errs.push(...validate(schema.items, x, `${at}[${i}]`)));
  if (t === 'object') {
    for (const k of schema.required ?? []) if (!(k in v)) errs.push(`${at}.${k}: obrigatório`);
    const props = schema.properties ?? {}; for (const [k, s] of Object.entries(props)) if (k in v) errs.push(...validate(s, v[k], `${at}.${k}`));
    if (schema.additionalProperties === false || (schema.additionalProperties === undefined && schema.strict)) for (const k of Object.keys(v)) if (!(k in props)) errs.push(`${at}.${k}: propriedade não declarada`);
  }
  return errs;
}
const okSchema = (s, name) => { need(s && typeof s === 'object' && !Array.isArray(s) && JSON.stringify(s).length <= 8000, 'BAD_REQUEST', `${name} inválido`); return s; };

// ---------- handlers internos permitidos (somente leitura, sempre com principal de servico de papel minimo) ----------
const svc = (orgId, id) => ({ id, orgId, roles: ['viewer'], kind: 'service', projects: '*', synthetic: true });
export const HANDLERS = {
  'tdc.ping': () => ({ pong: true }),
  'tdc.echo': (e, p, a) => ({ echo: a ?? null }),
  'arch.overview': (e, p) => archOverview(e, p),
  'marketing.overview': (e, p) => mktOverview(e, p),
};

// ================= 04-03 API Center + 04-04 Gateway =================
const API_STATUS = ['rascunho', 'ativa', 'suspensa', 'descontinuada'];
export function putApi(e, p, key, d) {
  R(e, p, 'int.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida');
  const routes = (d.routes ?? []).map((r) => ({ method: oneOf(String(r.method ?? '').toUpperCase(), ['GET', 'POST'], 'método'), path: str(r.path, 'caminho', { max: 120 }), scope: str(r.scope, 'escopo', { max: 60 }), handler: oneOf(r.handler, Object.keys(HANDLERS), 'handler'), rateLimit: r.rateLimit == null ? 60 : num(r.rateLimit, 'limite', { min: 1, max: 6000, int: true }), summary: String(r.summary ?? '').slice(0, 200), inputSchema: r.inputSchema ? okSchema(r.inputSchema, 'esquema') : null }));
  need(routes.length > 0 && routes.length <= 40, 'BAD_REQUEST', 'declare de 1 a 40 rotas'); need(routes.every((r) => r.path.startsWith('/')), 'BAD_REQUEST', 'caminho deve começar com /');
  need(uniq(routes.map((r) => `${r.method} ${r.path}`)).length === routes.length, 'CONFLICT', 'rota duplicada');
  const cur = recGet(e, p, 'iapi', key); need(!cur || cur.status !== 'descontinuada', 'CONFLICT', 'API descontinuada não é editável');
  return recPut(e, p, 'iapi', key, { name: str(d.name, 'nome', { max: 120 }), version: str(d.version ?? '1.0.0', 'versão', { max: 20 }), description: String(d.description ?? '').slice(0, 500), routes, envs: (d.envs ?? ['teste']).map((x) => oneOf(x, ['teste', 'producao'], 'ambiente')) }, { status: cur?.status ?? 'rascunho', auditAction: 'int.api' });
}
export function setApiStatus(e, p, key, to) {
  R(e, p, 'int.admin'); oneOf(to, API_STATUS, 'estado'); const a = recMust(e, p, 'iapi', key);
  if (to === 'ativa') need(a.routes.length > 0, 'CONFLICT', 'sem rotas'); const { status, ver, key: k, createdBy, createdAt, updatedBy, updatedAt, id, kind, ...rest } = a; void [status, ver, k, createdBy, createdAt, updatedBy, updatedAt, id, kind];
  const r = recPut(e, p, 'iapi', key, rest, { status: to, auditAction: 'int.api.status' }); if (to !== 'ativa') e.db.prepare('UPDATE gw_keys SET revoked_at=COALESCE(revoked_at,?) WHERE org_id=? AND api_id=? AND ?=\'descontinuada\'').run(nowIso(), p.orgId, key, to); return r;
}
export const apis = (e, p) => { R(e, p, 'int.read'); return recList(e, p, 'iapi'); };
export function openapi(e, p, key) {
  R(e, p, 'int.read'); const a = recMust(e, p, 'iapi', key); const paths = {};
  for (const r of a.routes) { (paths[`/gw/${key}${r.path}`] ??= {})[r.method.toLowerCase()] = { summary: r.summary || r.handler, security: [{ gatewayKey: [r.scope] }], ...(r.method === 'POST' && r.inputSchema ? { requestBody: { required: true, content: { 'application/json': { schema: r.inputSchema } } } } : {}), responses: { 200: { description: 'ok' }, 401: { description: 'chave inválida, revogada ou expirada' }, 403: { description: 'escopo negado' }, 429: { description: 'limite excedido' } }, 'x-rate-limit-per-minute': r.rateLimit } }
  return { openapi: '3.0.3', info: { title: a.name, version: a.version, description: a.description }, paths, components: { securitySchemes: { gatewayKey: { type: 'http', scheme: 'bearer' } } }, 'x-generated-from': 'registro da API no TDC (rotas reais do gateway)' };
}
export function issueKey(e, p, apiKey, { consumer, env = 'teste', scopes, ttlDays = 90 }) {
  R(e, p, 'int.key', true); const a = recMust(e, p, 'iapi', apiKey); need(a.status === 'ativa', 'NOT_ACTIVE', 'a API não está ativa'); need(a.envs.includes(env), 'BAD_REQUEST', 'ambiente não habilitado nesta API');
  const declared = new Set(a.routes.map((r) => r.scope)); need(Array.isArray(scopes) && scopes.length > 0 && scopes.every((s) => declared.has(s)), 'BAD_REQUEST', `escopos devem estar entre: ${[...declared].join(', ')}`);
  const secret = `tdcgw_${crypto.randomBytes(24).toString('base64url')}`; const id = newId('gk'); const exp = new Date(e.now() + num(ttlDays, 'validade', { min: 1, max: 365, int: true }) * 86400000).toISOString();
  e.db.prepare('INSERT INTO gw_keys(id,org_id,api_id,consumer,env,scopes,key_hash,prefix,created_by,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, p.orgId, apiKey, str(consumer, 'consumidor', { max: 80 }), env, JSON.stringify([...new Set(scopes)]), sha(secret), secret.slice(0, 10), p.id, nowIso(), exp);
  aud(e, p, 'int.key.issue', `${apiKey}/${id}`); return { id, secret, prefix: secret.slice(0, 10), expiresAt: exp, notice: 'Guarde agora: o segredo não é exibido de novo e só o hash fica armazenado.' };
}
export function listKeys(e, p, apiKey) {
  R(e, p, 'int.read'); return e.db.prepare('SELECT id,api_id,consumer,env,scopes,prefix,created_by,created_at,expires_at,revoked_at,last_used_at,uses FROM gw_keys WHERE org_id=? AND (? IS NULL OR api_id=?) ORDER BY created_at DESC').all(p.orgId, apiKey ?? null, apiKey ?? null).map((k) => ({ ...k, scopes: JSON.parse(k.scopes), state: k.revoked_at ? 'revogada' : Date.parse(k.expires_at) < e.now() ? 'expirada' : 'ativa' }));
}
export function revokeKey(e, p, id) {
  R(e, p, 'int.key', true); const r = e.db.prepare('UPDATE gw_keys SET revoked_at=? WHERE id=? AND org_id=? AND revoked_at IS NULL').run(nowIso(), id, p.orgId); need(r.changes === 1, 'NOT_FOUND', 'chave não encontrada ou já revogada'); aud(e, p, 'int.key.revoke', id); return { id, revoked: true };
}
export function rotateKey(e, p, id) {
  R(e, p, 'int.key', true); const k = e.db.prepare('SELECT * FROM gw_keys WHERE id=? AND org_id=? AND revoked_at IS NULL').get(id, p.orgId); need(k, 'NOT_FOUND', 'chave não encontrada ou revogada');
  const n = issueKey(e, p, k.api_id, { consumer: k.consumer, env: k.env, scopes: JSON.parse(k.scopes) }); e.db.prepare('UPDATE gw_keys SET revoked_at=? WHERE id=?').run(nowIso(), id); aud(e, p, 'int.key.rotate', `${id}->${n.id}`); return { ...n, replaced: id };
}
const rec = (e, orgId, apiId, keyId, route, status, reason, ms) => { const at = e.now(); e.db.prepare('INSERT INTO gw_calls(id,org_id,api_id,key_id,route,status,reason,ms,at,at_ms) VALUES (?,?,?,?,?,?,?,?,?,?)').run(newId('gc'), orgId, apiId, keyId, route.slice(0, 160), status, reason, ms, new Date(at).toISOString(), at); e.db.prepare('INSERT INTO metrics(org_id,name,value,labels,at_ms) VALUES (?,?,?,?,?)').run(orgId, 'gateway.call', ms, JSON.stringify({ api: apiId, status }), at); };
// Chamada ao gateway: autentica pelo segredo, valida API ativa, rota, escopo, limite e entrada; so entao executa o handler interno.
export function gatewayCall(e, { apiKey, secret, method, path: rp, body, env = 'teste' }) {
  const t0 = Date.now(); const k = secret ? e.db.prepare('SELECT * FROM gw_keys WHERE key_hash=?').get(sha(secret)) : null;
  if (!k || k.api_id !== apiKey) { throw bad('KEY_INVALID', 'chave inválida'); }
  const fail = (status, code, reason) => { rec(e, k.org_id, k.api_id, k.id, `${method} ${rp}`, status, reason, Date.now() - t0); throw bad(code, reason, { reason }); };
  if (k.revoked_at) fail(401, 'KEY_INVALID', 'chave revogada'); if (Date.parse(k.expires_at) < e.now()) fail(401, 'KEY_INVALID', 'chave expirada');
  const p = svc(k.org_id, `gw:${k.id}`); const a = recGet(e, p, 'iapi', apiKey); if (!a || a.status !== 'ativa') fail(409, 'NOT_ACTIVE', 'a API não está ativa'); if (k.env !== env && !a.envs.includes(k.env)) fail(403, 'SCOPE_DENIED', 'ambiente não permitido');
  const route = a.routes.find((r) => r.method === String(method).toUpperCase() && r.path === rp); if (!route) fail(404, 'NOT_FOUND', 'rota inexistente');
  if (!JSON.parse(k.scopes).includes(route.scope)) fail(403, 'SCOPE_DENIED', `escopo ${route.scope} não concedido a esta chave`);
  const used = e.db.prepare('SELECT COUNT(*) n FROM gw_calls WHERE key_id=? AND route=? AND at_ms>? AND status<400').get(k.id, `${method} ${rp}`.slice(0, 160), e.now() - 60000).n; if (used >= route.rateLimit) fail(429, 'RATE_LIMITED', `limite de ${route.rateLimit} chamadas por minuto`);
  if (route.inputSchema) { const errs = validate({ ...route.inputSchema, strict: true }, body ?? {}); if (errs.length) fail(400, 'BAD_REQUEST', errs.slice(0, 3).join('; ')); }
  const data = HANDLERS[route.handler](e, p, body); e.db.prepare('UPDATE gw_keys SET last_used_at=?, uses=uses+1 WHERE id=?').run(nowIso(), k.id); rec(e, k.org_id, k.api_id, k.id, `${method} ${rp}`, 200, 'ok', Date.now() - t0); return { data, meta: { api: apiKey, route: `${route.method} ${route.path}`, consumer: k.consumer } };
}
export function usage(e, p, apiKey) {
  R(e, p, 'int.read'); const rows = e.db.prepare('SELECT status, COUNT(*) n, AVG(ms) ms FROM gw_calls WHERE org_id=? AND api_id=? GROUP BY status').all(p.orgId, apiKey); const total = rows.reduce((s, r) => s + r.n, 0);
  const recent = e.db.prepare('SELECT at, key_id, route, status, reason, ms FROM gw_calls WHERE org_id=? AND api_id=? ORDER BY at_ms DESC LIMIT 50').all(p.orgId, apiKey);
  return { total, byStatus: Object.fromEntries(rows.map((r) => [r.status, r.n])), avgMs: total ? rows.reduce((s, r) => s + r.ms * r.n, 0) / total : null, denied: rows.filter((r) => r.status >= 400).reduce((s, r) => s + r.n, 0), recent, note: total ? undefined : 'Sem chamadas registradas: indisponível, não zero.' };
}

// ================= 04-02 Connector Builder =================
const CONN_FLOW = { rascunho: ['testado'], testado: ['aprovado', 'rascunho'], aprovado: ['rascunho'] };
const PH = (n) => `‹credencial:${n}›`;
export function putConnector(e, p, key, d) {
  R(e, p, 'int.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const u = assertUrl(e, str(d.baseUrl, 'URL base', { max: 300 })); void u;
  const auth = d.auth ?? { type: 'none' }; oneOf(auth.type, ['none', 'bearer', 'header', 'basic'], 'autenticação'); if (auth.type !== 'none') need(typeof auth.credential === 'string' && KEY.test(auth.credential.toLowerCase().replace(/[_.]/g, '-')), 'BAD_REQUEST', 'informe o NOME da credencial do cofre, nunca o valor');
  need(!('value' in auth) && !('token' in auth) && !('password' in auth), 'BAD_REQUEST', 'segredo não é aceito aqui: use o cofre (Credential Engine)');
  const eps = (d.endpoints ?? []).map((x) => ({ id: str(x.id, 'id do endpoint', { max: 40 }), method: oneOf(String(x.method ?? '').toUpperCase(), ['GET', 'POST', 'PUT', 'DELETE'], 'método'), path: str(x.path, 'caminho', { max: 200 }), params: x.params ?? {}, response: x.response ? okSchema(x.response, 'esquema de resposta') : null, fixture: x.fixture ?? null }));
  need(eps.length > 0 && eps.length <= 40 && uniq(eps.map((x) => x.id)).length === eps.length, 'BAD_REQUEST', 'endpoints: de 1 a 40, ids únicos'); for (const x of eps) { need(x.path.startsWith('/'), 'BAD_REQUEST', 'caminho começa com /'); for (const [n, s] of Object.entries(x.params)) need(['query', 'path', 'body'].includes(s.in) && ['string', 'number', 'integer', 'boolean'].includes(s.type ?? 'string'), 'BAD_REQUEST', `parâmetro ${n} inválido`); }
  const cur = recGet(e, p, 'iconn', key); if (cur?.status === 'aprovado') throw bad('CONFLICT', 'conector aprovado é imutável: volte a rascunho para editar');
  return recPut(e, p, 'iconn', key, { name: str(d.name, 'nome', { max: 120 }), baseUrl: String(d.baseUrl), auth: { type: auth.type, credential: auth.credential ?? null, header: auth.header ?? null }, endpoints: eps, tests: {} }, { status: 'rascunho', auditAction: 'int.connector' });
}
export function buildRequest(conn, endpointId, args = {}) {
  const ep = conn.endpoints.find((x) => x.id === endpointId); need(ep, 'NOT_FOUND', 'endpoint inexistente'); let pth = ep.path; const q = new URLSearchParams(); const body = {};
  for (const [n, s] of Object.entries(ep.params)) { const v = args[n]; if (v === undefined) { need(!s.required, 'BAD_REQUEST', `parâmetro obrigatório: ${n}`); continue; } need(typeof v === (s.type === 'integer' ? 'number' : s.type ?? 'string') && (s.type !== 'integer' || Number.isInteger(v)), 'BAD_REQUEST', `parâmetro ${n}: tipo inválido`); if (s.in === 'path') pth = pth.replace(`{${n}}`, encodeURIComponent(String(v))); else if (s.in === 'query') q.set(n, String(v)); else body[n] = v; }
  need(!/\{[^}]+\}/.test(pth), 'BAD_REQUEST', 'parâmetro de caminho não preenchido'); for (const n of Object.keys(args)) need(n in ep.params, 'BAD_REQUEST', `parâmetro não declarado: ${n}`);
  const url = `${conn.baseUrl.replace(/\/$/, '')}${pth}${q.size ? `?${q}` : ''}`; assertUrl({ allowLoopbackIntegrations: false }, url);
  const headers = { accept: 'application/json' }; if (conn.auth.type === 'bearer') headers.authorization = `Bearer ${PH(conn.auth.credential)}`; else if (conn.auth.type === 'header') headers[conn.auth.header ?? 'x-api-key'] = PH(conn.auth.credential); else if (conn.auth.type === 'basic') headers.authorization = `Basic ${PH(conn.auth.credential)}`;
  return { method: ep.method, url, headers, body: Object.keys(body).length ? body : null };
}
export function testConnector(e, p, key, { endpoint, args = {}, mode = 'fixture' }) {
  R(e, p, 'int.write'); const c = recMust(e, p, 'iconn', key); const ep = c.endpoints.find((x) => x.id === endpoint); need(ep, 'NOT_FOUND', 'endpoint inexistente'); const request = buildRequest(c, endpoint, args);
  if (mode === 'live') throw bad('NOT_ACTIVE', 'modo live desativado', { reason: 'sem egress externo e sem credencial homologada neste ambiente; use fixture' });
  need(ep.fixture, 'CONFLICT', 'endpoint sem fixture de resposta: declare uma para testar'); const resp = ep.fixture; const errs = ep.response ? validate(ep.response, resp.body) : []; const ok = resp.status < 400 && errs.length === 0;
  const tests = { ...c.tests, [endpoint]: { ok, at: nowIso(), by: p.id, schemaErrors: errs.slice(0, 5), mode } }; const { id, kind, key: k, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = c; void [id, kind, k, status, ver, createdBy, createdAt, updatedBy, updatedAt];
  const all = c.endpoints.every((x) => tests[x.id]?.ok); recPut(e, p, 'iconn', key, { ...rest, tests }, { status: all ? 'testado' : c.status === 'testado' ? 'rascunho' : c.status, auditAction: 'int.connector.test' });
  return { request: safe(request), response: { status: resp.status, body: resp.body }, schemaOk: errs.length === 0, schemaErrors: errs, ok, connectorStatus: all ? 'testado' : 'rascunho', mode, note: 'Teste contra fixture declarada: não prova a API real do parceiro.' };
}
export function advanceConnector(e, p, key, to) {
  const c = recMust(e, p, 'iconn', key); need((CONN_FLOW[c.status] ?? []).includes(to), 'CONFLICT', `transição inválida: ${c.status} → ${to}`);
  if (to === 'aprovado') { R(e, p, 'int.admin'); need(c.createdBy !== p.id && c.updatedBy !== p.id, 'SEPARATION_OF_DUTIES', 'quem editou o conector não o aprova', { reason: 'separação de funções' }); } else R(e, p, 'int.write');
  const { id, kind, key: k, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = c; void [id, kind, k, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return recPut(e, p, 'iconn', key, rest, { status: to, auditAction: `int.connector.${to}` });
}
export const connectors = (e, p) => { R(e, p, 'int.read'); return recList(e, p, 'iconn').map(({ tests, ...c }) => ({ ...c, tested: Object.values(tests ?? {}).filter((t) => t.ok).length })); };
export const connector = (e, p, key) => { R(e, p, 'int.read'); return recMust(e, p, 'iconn', key); };

// ================= 04-06 MCP Gateway =================
export function putTool(e, p, key, d) {
  R(e, p, 'int.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const h = String(d.handler ?? ''); const [type, ref] = h.split(':');
  if (type === 'internal') need(ref in HANDLERS, 'BAD_REQUEST', `handler interno desconhecido (${Object.keys(HANDLERS).join(', ')})`); else if (type === 'connector') { const [ck, ep] = String(ref ?? '').split('.'); const c = recGet(e, p, 'iconn', ck); need(c && c.status === 'aprovado' && c.endpoints.some((x) => x.id === ep), 'CONFLICT', 'conector precisa estar aprovado e ter o endpoint'); } else throw bad('BAD_REQUEST', 'handler deve ser internal:<nome> ou connector:<chave>.<endpoint>');
  return recPut(e, p, 'mcptool', key, { description: str(d.description, 'descrição', { max: 300 }), inputSchema: okSchema(d.inputSchema ?? { type: 'object', properties: {} }, 'esquema de entrada'), handler: h, risk: oneOf(d.risk ?? 'leitura', ['leitura', 'escrita'], 'risco') }, { auditAction: 'mcp.tool' });
}
export function grantTool(e, p, toolKey, { principalId, until }) {
  R(e, p, 'int.key', true); const t = recMust(e, p, 'mcptool', toolKey); need(t.risk === 'leitura', 'CONFLICT', 'ferramenta de escrita não pode ser concedida nesta versão'); const who = str(principalId, 'principal', { max: 80 });
  const exp = until ? new Date(until).toISOString() : new Date(e.now() + 30 * 86400000).toISOString(); return recPut(e, p, 'mcpgrant', `${toolKey}.${who}`.slice(0, 120).replace(/[^a-z0-9.-]/gi, '-').toLowerCase(), { tool: toolKey, principal: who, until: exp }, { status: 'active', auditAction: 'mcp.grant' });
}
export function revokeGrant(e, p, grantKey) { R(e, p, 'int.key', true); const g = recMust(e, p, 'mcpgrant', grantKey); const { id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = g; void [id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return recPut(e, p, 'mcpgrant', grantKey, rest, { status: 'revoked', auditAction: 'mcp.grant.revoke' }); }
const granted = (e, p, toolKey) => recList(e, p, 'mcpgrant', { status: 'active' }).some((g) => g.tool === toolKey && g.principal === p.id && Date.parse(g.until) > e.now());
export function listTools(e, p) { R(e, p, 'mcp.call'); return recList(e, p, 'mcptool').filter((t) => granted(e, p, t.key)).map((t) => ({ name: t.key, description: t.description, inputSchema: t.inputSchema })); }
export const allTools = (e, p) => { R(e, p, 'int.read'); return { tools: recList(e, p, 'mcptool'), grants: recList(e, p, 'mcpgrant') }; };
export function callTool(e, p, toolKey, args = {}) {
  R(e, p, 'mcp.call'); const t = recGet(e, p, 'mcptool', toolKey); const log = (decision, reason) => { aud(e, p, 'mcp.call', toolKey, decision, reason); e.db.prepare('INSERT INTO metrics(org_id,name,value,labels,at_ms) VALUES (?,?,?,?,?)').run(p.orgId, 'mcp.call', 1, JSON.stringify({ tool: toolKey, decision }), e.now()); };
  if (!t || !granted(e, p, toolKey)) { log('deny', 'sem concessão'); throw bad('SCOPE_DENIED', 'ferramenta não concedida a este principal', { reason: 'sem concessão ativa' }); }
  const errs = validate({ ...t.inputSchema, strict: true }, args ?? {}); if (errs.length) { log('deny', 'entrada inválida'); throw bad('BAD_REQUEST', errs.slice(0, 3).join('; ')); }
  const [type, ref] = t.handler.split(':'); let out;
  if (type === 'internal') out = HANDLERS[ref](e, { ...p, roles: ['viewer'] }, args); else { const [ck, ep] = ref.split('.'); const c = recMust(e, p, 'iconn', ck); const rq = buildRequest(c, ep, args); const fx = c.endpoints.find((x) => x.id === ep).fixture; out = { request: safe(rq), response: fx?.body ?? null, source: 'fixture (sem egress externo)' }; }
  log('allow', null); return { content: [{ type: 'json', json: out }], isError: false };
}
export function mcpRpc(e, p, msg) {
  const id = msg?.id ?? null; const ok = (result) => ({ jsonrpc: '2.0', id, result }); const er = (code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
  try {
    if (msg?.jsonrpc !== '2.0' || typeof msg.method !== 'string') return er(-32600, 'requisição inválida');
    if (msg.method === 'initialize') return ok({ protocolVersion: '2024-11-05', serverInfo: { name: 'tdc-mcp-gateway', version: '1.0.0' }, capabilities: { tools: {} } });
    if (msg.method === 'tools/list') return ok({ tools: listTools(e, p) });
    if (msg.method === 'tools/call') return ok(callTool(e, p, String(msg.params?.name ?? ''), msg.params?.arguments ?? {}));
    return er(-32601, 'método não suportado');
  } catch (x) { return er(x.code === 'SCOPE_DENIED' ? -32001 : x.code === 'BAD_REQUEST' ? -32602 : -32000, x.message); }
}

// ================= 04-07 Technology Center =================
const TECH_STATUS = ['adotada', 'em-avaliacao', 'descontinuada', 'proibida'];
export function putTech(e, p, key, d) {
  R(e, p, 'int.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida');
  return recPut(e, p, 'itech', key, { name: str(d.name, 'nome', { max: 80 }), category: oneOf(d.category, ['runtime', 'biblioteca', 'banco', 'servico', 'ferramenta', 'protocolo'], 'categoria'), version: str(d.version ?? 'desconhecida', 'versão', { max: 30 }), license: str(d.license ?? 'desconhecida', 'licença', { max: 40 }), techStatus: oneOf(d.status ?? 'em-avaliacao', TECH_STATUS, 'estado'), compatibleWith: (d.compatibleWith ?? []).map((x) => str(x, 'compatível com', { max: 60 })).slice(0, 20), rationale: String(d.rationale ?? '').slice(0, 600), source: String(d.source ?? 'cadastro manual').slice(0, 200) }, { auditAction: 'int.tech' });
}
export function techDiscover(e, p) {
  R(e, p, 'int.write'); let pkg; try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); } catch { throw bad('NOT_FOUND', 'package.json indisponível'); }
  const found = [{ key: 'nodejs', name: 'Node.js', category: 'runtime', version: process.versions.node, source: 'process.versions' }, { key: 'sqlite', name: 'SQLite (node:sqlite)', category: 'banco', version: process.versions.sqlite ?? 'embutido', source: 'process.versions' }, ...Object.entries({ ...pkg.dependencies, ...pkg.devDependencies }).map(([n, v]) => ({ key: n.replace(/^@/, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 47), name: n, category: 'biblioteca', version: String(v), source: 'package.json' }))];
  let added = 0; for (const t of found) if (KEY.test(t.key) && !recGet(e, p, 'itech', t.key)) { putTech(e, p, t.key, { ...t, status: 'em-avaliacao', license: 'desconhecida', rationale: 'descoberta automática: licença e decisão ainda não revisadas' }); added += 1; }
  return { discovered: found.length, added, note: 'Licença fica “desconhecida” até revisão humana: o TDC não adivinha licenças.' };
}
export function techReport(e, p) {
  R(e, p, 'int.read'); const all = recList(e, p, 'itech'); const by = (s) => all.filter((t) => t.techStatus === s);
  return { total: all.length, byStatus: Object.fromEntries(TECH_STATUS.map((s) => [s, by(s).length])), unknownLicense: all.filter((t) => t.license === 'desconhecida').map((t) => t.key), violations: by('proibida').map((t) => ({ key: t.key, reason: 'tecnologia proibida cadastrada como em uso' })), deprecated: by('descontinuada').map((t) => t.key), items: all };
}

// ================= 04-08 Biblioteca universal =================
const LIB_KINDS = ['componente', 'prompt', 'esquema', 'trecho', 'documento'];
export function putLib(e, p, key, d) {
  R(e, p, 'int.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const content = str(d.content, 'conteúdo', { max: 20000 });
  return recPut(e, p, 'ilib', key, { title: str(d.title, 'título', { max: 120 }), libKind: oneOf(d.kind, LIB_KINDS, 'tipo'), tags: (d.tags ?? []).map((x) => str(x, 'tag', { max: 30 })).slice(0, 12), content, uses: recGet(e, p, 'ilib', key)?.uses ?? 0 }, { auditAction: 'int.lib' });
}
export function searchLib(e, p, { q = '', kind } = {}) { R(e, p, 'int.read'); const s = String(q).toLowerCase().trim(); return recList(e, p, 'ilib').filter((x) => (!kind || x.libKind === kind) && (!s || `${x.title} ${x.tags.join(' ')} ${x.content}`.toLowerCase().includes(s))).map(({ content, ...x }) => ({ ...x, preview: content.slice(0, 160) })); }
export function useLib(e, p, key) { R(e, p, 'int.write'); const x = recMust(e, p, 'ilib', key); const { id, kind, key: k, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = x; void [id, kind, k, status, ver, createdBy, createdAt, updatedBy, updatedAt]; recPut(e, p, 'ilib', key, { ...rest, uses: (x.uses ?? 0) + 1 }, { auditAction: 'int.lib.use' }); return { key, content: x.content, version: x.ver }; }
export const libHistory = (e, p, key) => { R(e, p, 'int.read'); return recHistory(e, p, 'ilib', key); };

// ================= 04-09 Marketplace privado =================
const MKT_PERMS = ['ler-dados', 'chamar-gateway', 'usar-credencial', 'ferramenta-mcp', 'escrever-dados'];
export function publishListing(e, p, key, d) {
  R(e, p, 'int.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const kindRef = oneOf(d.kind, ['conector', 'ferramenta', 'biblioteca', 'modelo'], 'tipo'); const ref = str(d.ref, 'referência', { max: 80 });
  const perms = (d.permissions ?? []).map((x) => oneOf(x, MKT_PERMS, 'permissão')); const target = { conector: 'iconn', ferramenta: 'mcptool', biblioteca: 'ilib' }[kindRef]; if (target) need(recGet(e, p, target, ref), 'NOT_FOUND', `${kindRef} “${ref}” não existe nesta organização`);
  if (kindRef === 'conector') need(recGet(e, p, 'iconn', ref).status === 'aprovado', 'CONFLICT', 'conector precisa estar aprovado');
  return recPut(e, p, 'mlisting', key, { title: str(d.title, 'título', { max: 120 }), listingKind: kindRef, ref, permissions: [...new Set(perms)], description: String(d.description ?? '').slice(0, 600), price: 0, visibility: 'privado (esta organização)' }, { status: 'pendente', auditAction: 'int.listing' });
}
export function decideListing(e, p, key, approve) {
  R(e, p, 'int.admin'); const l = recMust(e, p, 'mlisting', key); need(l.status === 'pendente', 'CONFLICT', 'já decidido'); need(l.createdBy !== p.id && l.updatedBy !== p.id, 'SEPARATION_OF_DUTIES', 'quem publicou não aprova o próprio item', { reason: 'separação de funções' });
  const { id, kind, key: k, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = l; void [id, kind, k, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return recPut(e, p, 'mlisting', key, rest, { status: approve ? 'aprovado' : 'recusado', auditAction: 'int.listing.decide' });
}
export function installListing(e, p, key, { acceptPermissions = [] } = {}) {
  R(e, p, 'int.admin'); const l = recMust(e, p, 'mlisting', key); need(l.status === 'aprovado', 'CONFLICT', 'só itens aprovados podem ser instalados');
  const a = [...new Set(acceptPermissions)].sort().join(','); const b = [...l.permissions].sort().join(','); need(a === b, 'CONFLICT', 'revise e aceite exatamente as permissões declaradas', { reason: `permissões do item: ${b || 'nenhuma'}` });
  const cur = recGet(e, p, 'minstall', key); need(!cur || cur.status !== 'instalado', 'CONFLICT', 'já instalado'); return recPut(e, p, 'minstall', key, { listing: key, ref: l.ref, listingKind: l.listingKind, permissions: l.permissions, listingVer: l.ver }, { status: 'instalado', auditAction: 'int.install' });
}
export function uninstallListing(e, p, key) { R(e, p, 'int.admin'); const i = recMust(e, p, 'minstall', key); const { id, kind, key: k, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = i; void [id, kind, k, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return recPut(e, p, 'minstall', key, rest, { status: 'removido', auditAction: 'int.uninstall' }); }
export const listings = (e, p) => { R(e, p, 'int.read'); return { listings: recList(e, p, 'mlisting'), installs: recList(e, p, 'minstall') }; };

// ================= visao geral =================
export function overview(e, p) {
  R(e, p, 'int.read'); const c = (k, st) => recList(e, p, k, st ? { status: st } : {}).length; const keys = e.db.prepare('SELECT COUNT(*) n FROM gw_keys WHERE org_id=? AND revoked_at IS NULL').get(p.orgId).n; const calls = e.db.prepare('SELECT COUNT(*) n FROM gw_calls WHERE org_id=?').get(p.orgId).n;
  return { connectors: c('iconn'), connectorsApproved: c('iconn', 'aprovado'), apis: c('iapi'), apisActive: c('iapi', 'ativa'), activeKeys: keys, gatewayCalls: calls, mcpTools: c('mcptool'), activeGrants: c('mcpgrant', 'active'), technologies: c('itech'), library: c('ilib'), listings: c('mlisting'), installed: c('minstall', 'instalado'), note: 'Contagens do cadastro real. Nenhuma conexão externa é feita pelo TDC nesta versão (fixtures).' };
}
void MKT_PERMS; void svc;

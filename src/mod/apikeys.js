// Chaves de API por loja (Q29, NUV-023, ERP/API) + contrato OpenAPI gerado das rotas registradas.
// Chave: "tck_..." exibida UMA vez, so o hash e guardado; presa a uma loja, com escopos explicitos (permissoes de loja), expiravel e revogavel.
// Chave nunca satisfaz MFA/aprovacao critica (ex.: reembolso) e nao acessa rotas fora da propria loja. Criacao/revogacao: titular com MFA.
import crypto from 'node:crypto';
import { register, listRoutes } from './router.js';
import { S, rec, bad, txt, int, newId, nowIso, json } from './kit.js';
import { PERMS, requireStorePerm } from '../tenancy.js';
import { EVENTS } from './payconfig.js';

const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
export function authenticateApiKey(db, token, now = Date.now()) {
  if (typeof token !== 'string' || !/^tck_[A-Za-z0-9_-]{40,64}$/.test(token)) return null;
  const k = db.prepare('SELECT * FROM api_keys WHERE key_hash=?').get(sha(token)); if (!k || k.revoked || (k.expires_ms && now >= k.expires_ms)) return null;
  const org = db.prepare('SELECT status FROM org_profile WHERE org_id=?').get(k.org_id); if (org?.status === 'suspended') return null;
  db.prepare('UPDATE api_keys SET last_used_ms=? WHERE id=?').run(now, k.id);
  return { id: `key:${k.id}`, kind: 'service', orgId: k.org_id, roles: ['member'], projects: [], sessionId: null, mfaAt: null, apiKey: { id: k.id, storeId: k.store_id, scopes: json(k.scopes, []) } };
}
const adminStore = (c) => { if (c.principal.apiKey) throw bad('FORBIDDEN'); return requireStorePerm(c.engine, c.principal, c.params.sid, 'staff.manage'); };
const kview = (k) => ({ id: k.id, name: k.name, prefix: k.prefix, scopes: json(k.scopes, []), expiresAt: k.expires_ms ? new Date(k.expires_ms).toISOString() : null, revoked: Boolean(k.revoked), lastUsedAt: k.last_used_ms ? new Date(k.last_used_ms).toISOString() : null });

export function buildOpenApi(version = '0.1.0') {
  const paths = {}; const ids = new Set();
  for (const r of listRoutes()) { const [method, pat] = r.split(' '); const path = pat.replace(/:(\w+)/g, '{$1}'); const params = [...pat.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } }));
    let opId = `${method.toLowerCase()}_${path.replace(/^\/api\//, '').replace(/[{}]/g, '').replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')}`; while (ids.has(opId)) opId += '_'; ids.add(opId);
    const tag = (path.match(/^\/api\/(?:stores\/\{sid\}\/|public\/shop\/\{slug\}\/?)?([a-z-]+)/) ?? [])[1] ?? 'api';
    (paths[path] ??= {})[method.toLowerCase()] = { operationId: opId, tags: [tag], parameters: params, security: path.startsWith('/api/public/') ? [] : [{ bearerSession: [] }, { apiKey: [] }], requestBody: ['post', 'put'].includes(method.toLowerCase()) ? { content: { 'application/json': { schema: { type: 'object' } } } } : undefined, responses: { 200: { description: 'ok' }, 400: { $ref: '#/components/responses/Error' }, 401: { $ref: '#/components/responses/Error' }, 403: { $ref: '#/components/responses/Error' }, 404: { $ref: '#/components/responses/Error' } } }; }
  return { openapi: '3.1.0', info: { title: 'Tentacle Commerce — API da loja (modulos comerciais)', version, description: 'Gerado das rotas registradas. Rotas legadas anteriores a R01 ainda nao estao neste contrato (lacuna documentada). Nada aqui implica integracao externa ativa.' },
    servers: [{ url: 'http://127.0.0.1:8787', description: 'servidor local privado' }], paths,
    webhooks: Object.fromEntries(EVENTS.map((e) => [e, { post: { summary: `Evento ${e} (entrega SIMULADA; assinatura HMAC-SHA256)`, requestBody: { content: { 'application/json': { schema: { type: 'object', properties: { event: { type: 'string' }, at: { type: 'string' }, data: { type: 'object' } } } } } }, responses: { 200: { description: 'ok' } } } }])),
    components: { securitySchemes: { bearerSession: { type: 'http', scheme: 'bearer' }, apiKey: { type: 'http', scheme: 'bearer', bearerFormat: 'tck_*', description: `Chave de loja com escopos: ${PERMS.join(', ')}` } }, responses: { Error: { description: 'erro padronizado', content: { 'application/json': { schema: { type: 'object', properties: { error: { type: 'object', properties: { code: { type: 'string' }, message: { type: 'string' }, correlation_id: { type: 'string' } } } } } } } } } } };
}
register([
  ['POST', '/api/stores/:sid/api-keys', (c) => { const s = adminStore(c); const b = c.body; const scopes = [...new Set((Array.isArray(b.scopes) ? b.scopes : []).map((x) => { if (!PERMS.includes(x)) throw bad('BAD_REQUEST', `escopo invalido: ${x}`); return x; }))];
    if (!scopes.length) throw bad('BAD_REQUEST', 'scopes'); if (scopes.some((x) => ['staff.manage', 'finance.read', 'store.configure', 'customers.write'].includes(x))) throw bad('BAD_REQUEST', 'escopo administrativo nao permitido em chave de API');
    const token = `tck_${crypto.randomBytes(32).toString('base64url')}`; const id = newId('key'); const days = b.expiresInDays == null ? null : int(b.expiresInDays, 'expiresInDays', { min: 1, max: 365 });
    c.engine.db.prepare('INSERT INTO api_keys(id,org_id,store_id,name,key_hash,prefix,scopes,expires_ms,revoked,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,0,?,?)').run(id, s.org_id, s.id, txt(b.name, 60, 'name'), sha(token), token.slice(0, 10), JSON.stringify(scopes), days ? c.engine.now() + days * 86_400_000 : null, c.principal.id, nowIso()); rec(c, s, 'apikey.create', id, { scopes }); return { id, key: token, shownOnce: true, scopes }; }],
  ['GET', '/api/stores/:sid/api-keys', (c) => { const s = adminStore(c); return c.engine.db.prepare('SELECT * FROM api_keys WHERE store_id=? ORDER BY created_at DESC').all(s.id).map(kview); }],
  ['POST', '/api/stores/:sid/api-keys/:id/revoke', (c) => { const s = adminStore(c); const k = c.engine.db.prepare('SELECT * FROM api_keys WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!k) throw bad('NOT_FOUND'); c.engine.db.prepare('UPDATE api_keys SET revoked=1 WHERE id=?').run(k.id); rec(c, s, 'apikey.revoke', k.id); return { id: k.id, revoked: true }; }],
  ['GET', '/api/openapi.json', () => buildOpenApi()],
]);

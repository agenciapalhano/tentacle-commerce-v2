// Integration Center — ficha, configuracao, autenticacao, teste de conexao, vinculacao, monitoramento, logs e revogacao (R02 Bloco D / AD09).
// Reusa o cofre (vault.js) e a tabela integrations; NAO cria outro gerenciador de credenciais nem gateway concorrente.
// HONESTIDADE: o adaptador e um CONTRATO GENERICO HTTP (auth bearer/api_key/basic/oauth2-PKCE, teste de conexao, circuit breaker). Nenhum conector especifico de provedor
// foi homologado: sem conta autorizada o estado maximo alcancavel aqui e "testado (fixture)". "conectado/operacional" exigem teste real contra o provedor + vinculo + ativacao.
// Os caminhos de teste e as URLs dos provedores abaixo vem de conhecimento geral e DEVEM ser confrontados com a documentacao oficial na homologacao.
import crypto from 'node:crypto';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { putCredential, useCredential, revokeCredential } from './vault.js';
import { integrationsCatalog, registerProvider, getIntegration, setIntegrationStatus } from './center.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const b64u = (b) => b.toString('base64url');

// ---------- contratos ----------
const OAUTH = new Set(['shopify', 'nuvemshop', 'bigcommerce', 'mercado-livre', 'amazon-sp-api', 'shopee', 'magalu', 'bling', 'conta-azul', 'google-analytics-4', 'google-search-console', 'google-merchant-center', 'google-drive', 'tiktok', 'pinterest', 'hubspot', 'rd-station', 'google-oauth-oidc', 'github']);
const BASIC = new Set(['woocommerce', 'e-mail-smtp', 'nodemailer-smtp', 'matomo']);
const NOCRED = new Set(['tentacle-commerce', 'tentacle-pay', 'tentacle-envios', 'tentacle-cloud', 'tentacle-pages', 'viacep', 'google-fonts-fontes-locais', 'sharp', 'mjml', 'ai-orchestrator', 'agent-factory', 'identidade-existente', 'postgresql-full-text', 'backup', 'ollama-modelo-local', 'uppy', 'caddy-nginx', 'storage-s3-compat-vel', 'cdn', 'dns', 'tls-acme-let-s-encrypt']);
const HINTS = {
  'openrouter-modelos-gratuitos': { baseUrl: 'https://openrouter.ai/api/v1', test: { method: 'GET', path: '/auth/key' }, header: null, note: 'IA somente pelo backend, modelos gratuitos; sem fallback pago.' },
  stripe: { baseUrl: 'https://api.stripe.com', test: { method: 'GET', path: '/v1/balance' } }, 'mercado-pago': { baseUrl: 'https://api.mercadopago.com', test: { method: 'GET', path: '/users/me' } },
  asaas: { baseUrl: 'https://api.asaas.com', test: { method: 'GET', path: '/v3/myAccount' }, header: 'access_token' }, 'pagar-me': { baseUrl: 'https://api.pagar.me', test: { method: 'GET', path: '/core/v5/orders?size=1' } },
  viacep: { baseUrl: 'https://viacep.com.br', test: { method: 'GET', path: '/ws/01001000/json/' } }, shopify: { params: [{ key: 'shopDomain', type: 'string', required: true, pattern: '^[a-z0-9-]+\\.myshopify\\.com$' }], test: { method: 'GET', path: '/admin/api/2024-10/shop.json' }, header: 'X-Shopify-Access-Token' },
  nuvemshop: { baseUrl: 'https://api.nuvemshop.com.br', params: [{ key: 'storeId', type: 'string', required: true, pattern: '^\\d{1,12}$' }], test: { method: 'GET', path: '/v1/{storeId}/store' } }, bigcommerce: { params: [{ key: 'storeHash', type: 'string', required: true, pattern: '^[a-z0-9]{3,20}$' }], test: { method: 'GET', path: '/stores/{storeHash}/v2/store' }, header: 'X-Auth-Token' },
  woocommerce: { test: { method: 'GET', path: '/wp-json/wc/v3/system_status' } }, 'melhor-envio': { baseUrl: 'https://melhorenvio.com.br', test: { method: 'GET', path: '/api/v2/me' } }, github: { baseUrl: 'https://api.github.com', test: { method: 'GET', path: '/user' } }, cloudflare: { baseUrl: 'https://api.cloudflare.com', test: { method: 'GET', path: '/client/v4/user/tokens/verify' } },
};
export function contractOf(p) {
  const h = HINTS[p.id] ?? {}; const none = NOCRED.has(p.id); const auth = none ? { type: 'none' } : OAUTH.has(p.id) ? { type: 'oauth2_pkce', header: h.header ?? null, fields: ['authorizeUrl', 'tokenUrl', 'clientId'] } : BASIC.has(p.id) ? { type: 'basic', credentialFormat: 'usuario:senha' } : { type: h.header ? 'api_key' : 'bearer', header: h.header ?? (h.header === null ? null : 'X-Api-Key') };
  const params = [{ key: 'baseUrl', type: 'url', required: !none, default: h.baseUrl ?? null }, ...(h.params ?? [])];
  return { providerId: p.id, version: '1.0.0', auth, scopes: { free: true, note: 'escopos informados pelo administrador; minimo necessario' }, params, test: h.test ?? { method: 'GET', path: '/' }, local: none, note: h.note ?? null,
    implementation: none ? 'interno/local: sem chamada a terceiros' : 'contrato generico HTTP; conector especifico do provedor NAO homologado', source: 'conhecimento geral — confrontar com a documentacao oficial na homologacao', docs: 'link oficial a vincular (nao consultado nesta etapa)', logo: p.logo };
}
const providerOf = (engine, principal, id) => { const p = integrationsCatalog(engine, principal).items.find((x) => x.id === id); if (!p) throw bad('NOT_FOUND', 'provedor'); return p; };

// ---------- guarda de URL (SSRF) ----------
const LOOP = /^(localhost|::1|\[::1\]|127\.\d+\.\d+\.\d+)$/i; const PRIV = /^(0\.0\.0\.0|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[?f[cd][0-9a-f]{2}:|\[?fe80:)/i;
export function assertUrl(engine, u) {
  let x; try { x = new URL(u); } catch { throw bad('BAD_REQUEST', 'url'); } if (x.username || x.password) throw bad('BAD_REQUEST', 'url sem credenciais embutidas');
  if (PRIV.test(x.hostname)) throw bad('BAD_REQUEST', 'HOST_PRIVADO_BLOQUEADO'); const loop = LOOP.test(x.hostname); if (loop) { if (!engine.allowLoopbackIntegrations || !['http:', 'https:'].includes(x.protocol)) throw bad('BAD_REQUEST', 'HOST_PRIVADO_BLOQUEADO'); return { url: x, fixture: true }; }
  if (x.protocol !== 'https:') throw bad('BAD_REQUEST', 'HTTPS_OBRIGATORIO'); return { url: x, fixture: false };
}
const redact = (s) => String(s ?? '').replace(/(bearer|token|key|secret|authorization|password)["'\s:=]+[\w.~+/=-]{6,}/gi, '$1=[REDIGIDO]').slice(0, 300);
const log = (engine, iid, event, outcome, detail = '') => engine.db.prepare('INSERT INTO integration_logs(id,integration_id,at,event,outcome,detail) VALUES (?,?,?,?,?,?)').run(newId('ilg'), iid, nowIso(), event, outcome, redact(detail));
const stateRow = (db, iid) => db.prepare('SELECT * FROM integration_state WHERE integration_id=?').get(iid);
const own = (engine, principal, pid, write = false) => { const i = engine.db.prepare('SELECT * FROM integrations WHERE org_id=? AND name=?').get(principal.orgId, pid); if (!i) throw bad('NOT_FOUND', 'integracao nao configurada'); engine._assert(principal, write ? 'integration.manage' : 'integration.read', { orgId: i.org_id }); return i; };

// ---------- ficha / configurar ----------
export function sheet(engine, principal, pid) {
  const p = providerOf(engine, principal, pid); const c = contractOf(p); const i = engine.db.prepare('SELECT * FROM integrations WHERE org_id=? AND name=?').get(principal.orgId, pid);
  return { provider: { id: p.id, name: p.name, category: p.category, categoryName: p.categoryName, cost: p.cost, note: p.note, logo: { status: 'pendente', reason: 'direitos de uso da marca nao confirmados; nenhuma logomarca exibida ou copiada' } }, contract: c, status: i ? status(engine, principal, pid) : { state: 'catalogado', reasons: ['nao configurado'] } };
}
export function configure(engine, principal, pid, { params = {}, scopes = [], credentialName = null }) {
  const p = providerOf(engine, principal, pid); const c = contractOf(p); engine._assert(principal, 'integration.manage', { orgId: principal.orgId });
  const clean = {}; for (const d of c.params) { const v = params[d.key] ?? d.default; if (v == null || v === '') { if (d.required) throw bad('BAD_REQUEST', `param ${d.key}`); continue; } if (typeof v !== 'string' || v.length > 300) throw bad('BAD_REQUEST', `param ${d.key}`); if (d.type === 'url') assertUrl(engine, v); if (d.pattern && !new RegExp(d.pattern).test(v)) throw bad('BAD_REQUEST', `param ${d.key}`); clean[d.key] = v; }
  for (const k of Object.keys(params)) if (!c.params.some((d) => d.key === k) && !(c.auth.type === 'oauth2_pkce' && ['authorizeUrl', 'tokenUrl', 'clientId'].includes(k))) throw bad('BAD_REQUEST', `param desconhecido ${k}`);
  if (c.auth.type === 'oauth2_pkce') for (const k of ['authorizeUrl', 'tokenUrl']) { if (!params[k]) throw bad('BAD_REQUEST', `oauth ${k}`); assertUrl(engine, params[k]); clean[k] = params[k]; if (params.clientId) clean.clientId = String(params.clientId).slice(0, 200); }
  if (!Array.isArray(scopes) || scopes.length > 20 || scopes.some((s) => typeof s !== 'string' || !/^[a-z][a-z0-9_.:-]{1,59}$/i.test(s))) throw bad('BAD_REQUEST', 'scopes');
  const cred = c.auth.type === 'none' ? null : (credentialName ?? `${pid}.key`); if (cred != null && !/^[a-z][a-z0-9_.-]{1,59}$/.test(cred)) throw bad('BAD_REQUEST', 'credentialName');
  let i = engine.db.prepare('SELECT * FROM integrations WHERE org_id=? AND name=?').get(principal.orgId, pid); if (!i) registerProvider(engine, principal, pid, cred); i = engine.db.prepare('SELECT * FROM integrations WHERE org_id=? AND name=?').get(principal.orgId, pid);
  engine.db.prepare('UPDATE integrations SET scopes=?, credential_name=?, changed_at=? WHERE id=?').run(JSON.stringify([...new Set(scopes)].sort()), cred, nowIso(), i.id);
  engine.db.prepare('INSERT INTO integration_state(integration_id,params,contract_version,failures,revoked_at) VALUES (?,?,?,0,NULL) ON CONFLICT(integration_id) DO UPDATE SET params=excluded.params, contract_version=excluded.contract_version, last_test=NULL, last_mode=NULL, last_ok=NULL, revoked_at=NULL').run(i.id, JSON.stringify(clean), c.version);
  log(engine, i.id, 'configure', 'ok', `params: ${Object.keys(clean).join(',')}`); audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'integration.configure', resource: i.id, decision: 'allow', now: engine.now() });
  return status(engine, principal, pid);
}

// ---------- OAuth2 com PKCE ----------
export function oauthStart(engine, principal, pid) {
  const i = own(engine, principal, pid, true); const st = stateRow(engine.db, i.id); if (!st) throw bad('CONFLICT', 'configure antes'); const p = JSON.parse(st.params); if (!p.authorizeUrl || !p.clientId) throw bad('CONFLICT', 'OAUTH_NOT_CONFIGURED');
  const state = b64u(crypto.randomBytes(24)); const verifier = b64u(crypto.randomBytes(48)); const challenge = b64u(crypto.createHash('sha256').update(verifier).digest()); const redirect = `${engine.publicBaseUrl ?? 'http://127.0.0.1'}/oauth/callback`;
  engine.db.prepare('INSERT INTO integration_oauth(state_hash,integration_id,org_id,verifier,expires_ms,used) VALUES (?,?,?,?,?,0)').run(sha(state), i.id, i.org_id, verifier, engine.now() + 600_000);
  const u = new URL(p.authorizeUrl); u.search = new URLSearchParams({ response_type: 'code', client_id: p.clientId, redirect_uri: redirect, scope: JSON.parse(i.scopes).join(' '), state, code_challenge: challenge, code_challenge_method: 'S256' }).toString();
  log(engine, i.id, 'oauth.start', 'ok'); return { authorizationUrl: u.toString(), state, redirectUri: redirect, expiresInSec: 600, pkce: 'S256' };
}
export async function oauthCallback(engine, principal, { state, code }) {
  if (typeof state !== 'string' || typeof code !== 'string' || code.length > 2000) throw bad('BAD_REQUEST', 'oauth');
  const r = engine.db.prepare('SELECT * FROM integration_oauth WHERE state_hash=?').get(sha(state)); if (!r || r.org_id !== principal.orgId || r.used || r.expires_ms < engine.now()) throw bad('BAD_REQUEST', 'STATE_INVALIDO_OU_EXPIRADO');
  engine.db.prepare('UPDATE integration_oauth SET used=1 WHERE state_hash=?').run(sha(state)); const i = engine.db.prepare('SELECT * FROM integrations WHERE id=?').get(r.integration_id); engine._assert(principal, 'integration.manage', { orgId: i.org_id }); const p = JSON.parse(stateRow(engine.db, i.id).params); const { url } = assertUrl(engine, p.tokenUrl);
  const body = new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: `${engine.publicBaseUrl ?? 'http://127.0.0.1'}/oauth/callback`, client_id: p.clientId, code_verifier: r.verifier });
  let tok; try { const resp = await (engine.fetchImpl ?? fetch)(url.toString(), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body, signal: AbortSignal.timeout(8000) }); if (!resp.ok) { log(engine, i.id, 'oauth.token', 'fail', `status ${resp.status}`); throw bad('PROVIDER_AUTH', 'troca de codigo recusada'); } tok = await resp.json(); } catch (e) { if (e.code) throw e; log(engine, i.id, 'oauth.token', 'fail', e.message); throw bad('PROVIDER_UNAVAILABLE', 'falha na troca de codigo'); }
  if (typeof tok?.access_token !== 'string') throw bad('PROVIDER_AUTH', 'resposta sem access_token');
  putCredential(engine, principal, { name: i.credential_name ?? `${i.name}.oauth`, value: JSON.stringify({ access_token: tok.access_token, refresh_token: tok.refresh_token ?? null, expires_at: tok.expires_in ? engine.now() + Number(tok.expires_in) * 1000 : null, token_type: tok.token_type ?? 'Bearer' }) });
  log(engine, i.id, 'oauth.token', 'ok'); return { stored: true, credential: i.credential_name, expiresIn: tok.expires_in ?? null };
}

// ---------- teste de conexao + circuit breaker ----------
const BREAKER_AFTER = 3; const COOLDOWN_MS = 300_000;
export async function testConnection(engine, principal, pid) {
  const i = own(engine, principal, pid, true); const st = stateRow(engine.db, i.id); if (!st) throw bad('CONFLICT', 'configure antes'); const p = providerOf(engine, principal, pid); const c = contractOf(p); const params = JSON.parse(st.params);
  if (st.revoked_at) throw bad('CONFLICT', 'REVOGADA'); if (st.breaker_until && st.breaker_until > engine.now()) throw bad('CONFLICT', 'CIRCUIT_BREAKER_ABERTO');
  if (c.local) { engine.db.prepare("UPDATE integration_state SET last_test=?, last_mode='local', last_ok=1, failures=0 WHERE integration_id=?").run(nowIso(), i.id); log(engine, i.id, 'test', 'ok', 'componente interno: sem chamada externa'); return { ok: true, mode: 'local', note: 'recurso interno do TDC; nenhuma chamada a terceiros' }; }
  const { url, fixture } = assertUrl(engine, params.baseUrl); let value; try { value = useCredential(engine, i.org_id, i.credential_name, 'integration.test'); } catch { throw bad('CREDENTIAL_MISSING', 'cadastre a credencial no cofre'); }
  const headers = { accept: 'application/json', 'user-agent': 'TentacleDevelopmentCenter/1' }; let secret = value;
  if (c.auth.type === 'oauth2_pkce') { let t; try { t = JSON.parse(value); } catch { throw bad('CREDENTIAL_UNREADABLE'); } if (t.expires_at && t.expires_at < engine.now()) { log(engine, i.id, 'test', 'expired'); throw bad('CONFLICT', 'TOKEN_EXPIRADO'); } secret = t.access_token; headers[c.auth.header ?? 'authorization'] = c.auth.header ? secret : `Bearer ${secret}`; }
  else if (c.auth.type === 'basic') headers.authorization = `Basic ${Buffer.from(value).toString('base64')}`; else if (c.auth.type === 'api_key' && c.auth.header) headers[c.auth.header] = value; else headers.authorization = `Bearer ${value}`;
  const path = c.test.path.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(params[k] ?? '')); const target = new URL(path, url.toString().replace(/\/?$/, '/')); if (target.host !== url.host) throw bad('BAD_REQUEST', 'caminho fora do host'); target.pathname = (url.pathname.replace(/\/$/, '') + '/' + path.split('?')[0].replace(/^\//, '')).replace(/\/+/g, '/');
  let outcome; let detail; let ok = false; const t0 = Date.now();
  try { const resp = await (engine.fetchImpl ?? fetch)(target.toString(), { method: c.test.method, headers, signal: AbortSignal.timeout(8000), redirect: 'error' }); const status = resp.status; ok = status >= 200 && status < 300; outcome = ok ? 'ok' : status === 401 || status === 403 ? 'auth_failed' : status === 429 ? 'rate_limited' : status >= 500 ? 'provider_error' : 'rejected'; detail = `HTTP ${status} em ${Date.now() - t0}ms`; }
  catch (e) { outcome = 'unreachable'; detail = String(e.name === 'TimeoutError' ? 'timeout' : e.message).slice(0, 100); }
  const transient = ['unreachable', 'provider_error', 'rate_limited'].includes(outcome); const failures = ok ? 0 : st.failures + 1; const open = failures >= BREAKER_AFTER && transient;
  engine.db.prepare('UPDATE integration_state SET last_test=?, last_mode=?, last_ok=?, failures=?, breaker_until=? WHERE integration_id=?').run(nowIso(), fixture ? 'fixture' : 'real', ok ? 1 : 0, failures, open ? engine.now() + COOLDOWN_MS : null, i.id);
  log(engine, i.id, 'test', outcome, `${fixture ? 'fixture' : 'real'} ${detail}`); audit(engine.db, { actor: principal.id, orgId: i.org_id, action: 'integration.test', resource: i.id, decision: ok ? 'allow' : 'deny', reason: outcome, now: engine.now() });
  return { ok, outcome, mode: fixture ? 'fixture' : 'real', detail, failures, breakerOpen: open, note: fixture ? 'Destino local/fixture: prova o contrato, NAO prova conexao com o provedor real.' : 'Teste real contra o provedor.' };
}
export function resetBreaker(engine, principal, pid) { const i = own(engine, principal, pid, true); engine.db.prepare('UPDATE integration_state SET failures=0, breaker_until=NULL WHERE integration_id=?').run(i.id); log(engine, i.id, 'breaker.reset', 'ok'); return status(engine, principal, pid); }

// ---------- vinculo, ativacao, revogacao, monitoramento ----------
export function bind(engine, principal, pid, { scopeType, scopeId, enabled = true }) {
  const i = own(engine, principal, pid, true); if (!['store', 'project'].includes(scopeType) || typeof scopeId !== 'string') throw bad('BAD_REQUEST', 'scope');
  const ok = scopeType === 'store' ? engine.db.prepare('SELECT 1 FROM stores WHERE id=? AND org_id=?').get(scopeId, i.org_id) : engine.db.prepare('SELECT 1 FROM projects WHERE id=? AND org_id=?').get(scopeId, i.org_id); if (!ok) throw bad('NOT_FOUND', scopeType);
  engine.db.prepare('INSERT INTO integration_bindings(integration_id,scope_type,scope_id,enabled) VALUES (?,?,?,?) ON CONFLICT(integration_id,scope_type,scope_id) DO UPDATE SET enabled=excluded.enabled').run(i.id, scopeType, scopeId, enabled ? 1 : 0);
  log(engine, i.id, 'bind', enabled ? 'enabled' : 'disabled', `${scopeType}:${scopeId}`); return status(engine, principal, pid);
}
export function activate(engine, principal, pid, on = true) { const i = own(engine, principal, pid, true); const st = stateRow(engine.db, i.id); if (on && (st?.revoked_at)) throw bad('CONFLICT', 'REVOGADA'); if (on && st?.breaker_until > engine.now()) throw bad('CONFLICT', 'CIRCUIT_BREAKER_ABERTO'); const r = setIntegrationStatus(engine, principal, i.id, on ? 'active' : 'disabled'); log(engine, i.id, on ? 'activate' : 'disable', 'ok'); return { ...r, derived: status(engine, principal, pid) }; }
export function revoke(engine, principal, pid) {
  const i = own(engine, principal, pid, true); engine._assert(principal, 'credential.write', { orgId: i.org_id, critical: true }); if (i.credential_name) revokeCredential(engine, principal, i.credential_name);
  engine.db.prepare("UPDATE integration_state SET revoked_at=?, last_ok=0 WHERE integration_id=?").run(nowIso(), i.id); engine.db.prepare("UPDATE integrations SET status='disabled', changed_at=? WHERE id=?").run(nowIso(), i.id); log(engine, i.id, 'revoke', 'ok'); audit(engine.db, { actor: principal.id, orgId: i.org_id, action: 'integration.revoke', resource: i.id, decision: 'allow', now: engine.now() });
  return status(engine, principal, pid);
}
export function status(engine, principal, pid) {
  const i = own(engine, principal, pid); const st = stateRow(engine.db, i.id); const p = providerOf(engine, principal, pid); const c = contractOf(p); const reasons = []; let state = 'catalogado';
  const credReady = c.auth.type === 'none' || Boolean(engine.db.prepare('SELECT 1 FROM credentials WHERE org_id=? AND name=? AND revoked_at IS NULL').get(i.org_id, i.credential_name)); const bindings = engine.db.prepare('SELECT scope_type scopeType, scope_id scopeId, enabled FROM integration_bindings WHERE integration_id=?').all(i.id).map((b) => ({ ...b, enabled: Boolean(b.enabled) }));
  if (st?.revoked_at) { state = 'revogado'; reasons.push('credencial revogada'); }
  else if (st?.breaker_until > engine.now()) { state = 'bloqueado'; reasons.push('circuit breaker aberto apos falhas consecutivas'); }
  else if (!st) reasons.push('nao configurado'); else if (!credReady) { state = 'configurado'; reasons.push('credencial ausente no cofre'); }
  else { state = 'configurado'; if (st.last_ok && st.last_mode === 'local') state = 'operacional_local'; else if (st.last_ok && st.last_mode === 'fixture') { state = 'testado'; reasons.push('testado contra fixture local; nao prova conexao real'); } else if (st.last_ok && st.last_mode === 'real') { state = 'conectado'; if (i.status === 'active' && bindings.some((b) => b.enabled)) state = 'operacional'; else reasons.push('falta ativar e vincular'); } else if (st.last_test) reasons.push('ultimo teste falhou'); else reasons.push('sem teste de conexao'); }
  const logs = engine.db.prepare('SELECT at, event, outcome, detail FROM integration_logs WHERE integration_id=? ORDER BY at DESC, rowid DESC LIMIT 20').all(i.id); const tests = engine.db.prepare("SELECT outcome FROM integration_logs WHERE integration_id=? AND event='test' ORDER BY rowid DESC LIMIT 20").all(i.id);
  return { id: i.id, provider: pid, state, reasons, enabled: i.status === 'active', credential: { name: i.credential_name, ready: credReady }, scopes: JSON.parse(i.scopes), params: st ? JSON.parse(st.params) : {}, bindings, health: { lastTest: st?.last_test ?? null, lastMode: st?.last_mode ?? null, consecutiveFailures: st?.failures ?? 0, breakerOpen: Boolean(st?.breaker_until > engine.now()), successRate: tests.length ? Math.round((tests.filter((t) => t.outcome === 'ok').length / tests.length) * 100) : null }, recentLogs: logs };
}
export const logsOf = (engine, principal, pid, limit = 100) => { const i = own(engine, principal, pid); return engine.db.prepare('SELECT at, event, outcome, detail FROM integration_logs WHERE integration_id=? ORDER BY at DESC, rowid DESC LIMIT ?').all(i.id, Math.min(500, Number(limit) || 100)); };
export const monitor = (engine, principal) => { engine._assert(principal, 'integration.read', { orgId: principal.orgId }); return engine.db.prepare('SELECT name FROM integrations WHERE org_id=? ORDER BY name').all(principal.orgId).map((r) => { const s = status(engine, principal, r.name); return { provider: r.name, state: s.state, enabled: s.enabled, health: s.health }; }); };
export function summary(engine, principal) { const items = integrationsCatalog(engine, principal).items; const mon = monitor(engine, principal); const count = (s) => mon.filter((m) => m.state === s).length; return { providers: items.length, withContract: items.length, configured: mon.length, byState: Object.fromEntries(['configurado', 'testado', 'conectado', 'operacional', 'operacional_local', 'bloqueado', 'revogado', 'expirado'].map((s) => [s, count(s)])), notice: 'Catalogar nao e integrar: os provedores usam contrato generico; nenhum conector especifico foi homologado com conta real.' }; }

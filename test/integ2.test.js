import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { bootApi } from './api-helper.js';
import { useCredential } from '../src/vault.js';
import { assertUrl } from '../src/integ2.js';

const J = (r) => r.json;
const KEY = crypto.randomBytes(32).toString('base64');
const TOK = ['TOKEN', 'SINTETICO', 'INTEG', '9981'].join('-');
const mock = { mode: 'ok', hits: [], codes: new Map() };
const srv = http.createServer((req, res) => {
  let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
    mock.hits.push({ url: req.url, auth: req.headers.authorization ?? req.headers['x-api-key'] ?? req.headers['x-shopify-access-token'] ?? null });
    const send = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.url === '/token') { const p = new URLSearchParams(body); const e = mock.codes.get(p.get('code')); if (!e) return send(400, { error: 'invalid_grant' }); const ok = crypto.createHash('sha256').update(p.get('code_verifier')).digest('base64url') === e.challenge; if (!ok) return send(400, { error: 'pkce_mismatch' }); mock.codes.delete(p.get('code')); return send(200, { access_token: 'AT-OAUTH-SINTETICO-1', refresh_token: 'RT-SINTETICO-1', expires_in: 3600, token_type: 'Bearer' }); }
    if (mock.mode === 'down') return send(503, { error: 'x' });
    const a = req.headers.authorization ?? req.headers['x-api-key'] ?? req.headers['x-shopify-access-token']; if (a !== `Bearer ${TOK}` && a !== TOK && a !== 'Bearer AT-OAUTH-SINTETICO-1' && a !== 'AT-OAUTH-SINTETICO-1') return send(401, { error: 'unauthorized' });
    send(200, { ok: true });
  });
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const BASE = `http://127.0.0.1:${srv.address().port}`; test.after(() => srv.close());

async function setup() {
  const a = await bootApi(); a.engine.vaultKey = KEY; a.engine.allowLoopbackIntegrations = true; mock.mode = 'ok'; mock.hits = [];
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') }; await a.mfa(T.owner, 'owner-a'); await a.mfa(T.other, 'owner-b');
  const P = (m, pid, act, body, t = T.owner) => a.call(m, `/api/integrations/providers/${pid}${act ? `/${act}` : ''}`, { token: t, body });
  return { a, T, P };
}

test('[INT-01] ficha do fornecedor: contrato, autenticacao, parametros, logo pendente por direitos, limites honestos; desconhecido = 404', async () => {
  const { a, P } = await setup();
  try {
    const st = J(await P('GET', 'stripe')); assert.equal(st.contract.auth.type, 'bearer'); assert.ok(st.contract.params.some((p) => p.key === 'baseUrl')); assert.match(st.contract.implementation, /NAO homologado/); assert.equal(st.provider.logo.status, 'pendente'); assert.match(st.contract.docs, /a vincular/); assert.equal(st.status.state, 'catalogado');
    assert.equal(J(await P('GET', 'shopify')).contract.auth.type, 'oauth2_pkce'); assert.equal(J(await P('GET', 'woocommerce')).contract.auth.type, 'basic'); assert.equal(J(await P('GET', 'tentacle-pay')).contract.auth.type, 'none'); assert.equal(J(await P('GET', 'tentacle-pay')).contract.local, true);
    assert.equal((await P('GET', 'nao-existe')).status, 404); assert.match(J(await a.call('GET', '/api/integrations/summary', { token: await a.login('owner-a') })).notice, /nenhum conector especifico/i);
  } finally { await a.close(); }
});
test('[INT-02] configurar: RBAC, validacao de parametros, HTTPS obrigatorio, hosts privados bloqueados (SSRF), parametros desconhecidos rejeitados', async () => {
  const { a, T, P } = await setup();
  try {
    assert.equal((await P('POST', 'stripe', 'configure', { params: { baseUrl: BASE } }, T.member)).status, 403); assert.equal((await P('POST', 'stripe', 'configure', { params: { baseUrl: BASE } }, T.viewer)).status, 403);
    for (const bad of ['http://api.exemplo.com', 'ftp://x.com', 'https://user:pw@api.exemplo.com', 'https://10.0.0.5', 'http://169.254.169.254/latest', 'nao-e-url']) assert.equal((await P('POST', 'stripe', 'configure', { params: { baseUrl: bad } })).status, 400, bad);
    assert.equal((await P('POST', 'stripe', 'configure', { params: { baseUrl: BASE, extra: 'x' } })).status, 400); assert.equal((await P('POST', 'shopify', 'configure', { params: { shopDomain: 'evil.com' } })).status, 400);
    a.engine.allowLoopbackIntegrations = false; assert.throws(() => assertUrl(a.engine, BASE), /HOST_PRIVADO_BLOQUEADO/); a.engine.allowLoopbackIntegrations = true;
    assert.equal(assertUrl(a.engine, 'https://api.stripe.com').fixture, false);
    const ok = await P('POST', 'stripe', 'configure', { params: { baseUrl: BASE }, scopes: ['read'] }); assert.equal(ok.status, 200, JSON.stringify(ok.json)); assert.equal(J(ok).state, 'configurado'); assert.deepEqual(J(ok).reasons, ['credencial ausente no cofre']);
    assert.equal((await P('GET', 'stripe', 'status', null, T.other)).status, 404);
  } finally { await a.close(); }
});
test('[INT-03] teste de conexao: usa o cofre, nunca vaza segredo, fixture => "testado" (nao conectado), falha de auth, logs redigidos', async () => {
  const { a, T, P } = await setup();
  try {
    await P('POST', 'stripe', 'configure', { params: { baseUrl: BASE } }); assert.equal((await P('POST', 'stripe', 'test')).status, 409, 'sem credencial');
    await a.call('PUT', '/api/credentials', { token: T.owner, body: { name: 'stripe.key', value: 'chave-errada-sintetica' } });
    const bad = J(await P('POST', 'stripe', 'test')); assert.equal(bad.ok, false); assert.equal(bad.outcome, 'auth_failed'); assert.equal(bad.breakerOpen, false);
    await a.call('PUT', '/api/credentials', { token: T.owner, body: { name: 'stripe.key', value: TOK } });
    const ok = J(await P('POST', 'stripe', 'test')); assert.equal(ok.ok, true); assert.equal(ok.mode, 'fixture'); assert.match(ok.note, /NAO prova conexao com o provedor real/);
    assert.equal(mock.hits.at(-1).auth, `Bearer ${TOK}`); assert.equal(mock.hits.at(-1).url, '/v1/balance');
    const st = J(await P('GET', 'stripe', 'status')); assert.equal(st.state, 'testado'); assert.equal(st.health.successRate, 50); assert.equal(st.health.consecutiveFailures, 0);
    const all = JSON.stringify([ok, st, J(await P('GET', 'stripe', 'logs')), a.db.prepare('SELECT * FROM integration_logs').all(), a.db.prepare('SELECT * FROM audit_events').all()]); assert.ok(!all.includes(TOK) && !all.includes('chave-errada-sintetica'), 'segredo nunca em resposta, log ou auditoria');
    assert.equal((await P('POST', 'tentacle-pay', 'configure', {})).status, 200); const lp = J(await P('POST', 'tentacle-pay', 'test')); assert.equal(lp.mode, 'local'); assert.equal(J(await P('GET', 'tentacle-pay', 'status')).state, 'operacional_local');
    const sm = J(await a.call('GET', '/api/integrations/summary', { token: T.owner })); assert.equal(sm.byState.conectado, 0); assert.equal(sm.byState.operacional, 0); assert.equal(sm.byState.testado, 1);
  } finally { await a.close(); }
});
test('[INT-04] falhas: circuit breaker abre apos 3 falhas transitorias, bloqueia chamadas, reset manual restaura; ativar e bloqueado enquanto aberto', async () => {
  const { a, T, P } = await setup();
  try {
    await P('POST', 'stripe', 'configure', { params: { baseUrl: BASE } }); await a.call('PUT', '/api/credentials', { token: T.owner, body: { name: 'stripe.key', value: TOK } }); mock.mode = 'down';
    for (let i = 0; i < 3; i++) { const r = J(await P('POST', 'stripe', 'test')); assert.equal(r.outcome, 'provider_error'); assert.equal(r.breakerOpen, i === 2); }
    const n = mock.hits.length; assert.equal((await P('POST', 'stripe', 'test')).status, 409); assert.equal(mock.hits.length, n, 'breaker aberto nao chama o provedor'); assert.equal(J(await P('GET', 'stripe', 'status')).state, 'bloqueado'); assert.equal((await P('POST', 'stripe', 'activate')).status, 409);
    mock.mode = 'ok'; assert.equal(J(await P('POST', 'stripe', 'reset-breaker')).health.breakerOpen, false); assert.equal(J(await P('POST', 'stripe', 'test')).ok, true);
    a.clock.t += 400_000; // cooldown tambem expira sozinho
  } finally { await a.close(); }
});
test('[INT-05] OAuth2 com PKCE: URL com S256+state, troca de codigo verificada pelo servidor, state de uso unico/expira, token vai ao cofre, nunca a resposta', async () => {
  const { a, T, P } = await setup();
  try {
    const cfg = await P('POST', 'shopify', 'configure', { params: { shopDomain: 'loja-teste.myshopify.com', baseUrl: BASE, authorizeUrl: `${BASE}/authorize`, tokenUrl: `${BASE}/token`, clientId: 'cid-sintetico' }, scopes: ['read_products'] }); assert.equal(cfg.status, 200, JSON.stringify(cfg.json));
    const s1 = J(await P('POST', 'shopify', 'oauth-start')); const u = new URL(s1.authorizationUrl); assert.equal(u.searchParams.get('code_challenge_method'), 'S256'); assert.equal(u.searchParams.get('client_id'), 'cid-sintetico'); assert.equal(u.searchParams.get('scope'), 'read_products'); assert.ok(u.searchParams.get('state').length >= 30);
    mock.codes.set('CODE-1', { challenge: u.searchParams.get('code_challenge') });
    assert.equal((await a.call('POST', '/api/integrations/oauth/callback', { token: T.owner, body: { state: 'invalido', code: 'CODE-1' } })).status, 400); assert.equal((await a.call('POST', '/api/integrations/oauth/callback', { token: T.other, body: { state: s1.state, code: 'CODE-1' } })).status, 400, 'outra organizacao nao usa o state');
    const cb = await a.call('POST', '/api/integrations/oauth/callback', { token: T.owner, body: { state: s1.state, code: 'CODE-1' } }); assert.equal(cb.status, 200, JSON.stringify(cb.json)); assert.equal(J(cb).stored, true); assert.ok(!JSON.stringify(cb.json).includes('AT-OAUTH'), 'token nao volta na resposta');
    assert.equal(JSON.parse(useCredential(a.engine, 'org-a', 'shopify.key', 'teste')).access_token, 'AT-OAUTH-SINTETICO-1');
    assert.equal((await a.call('POST', '/api/integrations/oauth/callback', { token: T.owner, body: { state: s1.state, code: 'CODE-1' } })).status, 400, 'state de uso unico');
    const s2 = J(await P('POST', 'shopify', 'oauth-start')); mock.codes.set('CODE-2', { challenge: 'outro-challenge' }); assert.equal((await a.call('POST', '/api/integrations/oauth/callback', { token: T.owner, body: { state: s2.state, code: 'CODE-2' } })).status, 502, 'PKCE incompativel recusado pelo provedor');
    const s3 = J(await P('POST', 'shopify', 'oauth-start')); a.clock.t += 601_000; await a.mfa(T.owner, 'owner-a'); await a.login('owner-a'); assert.equal((await a.call('POST', '/api/integrations/oauth/callback', { token: T.owner, body: { state: s3.state, code: 'X' } })).status, 400, 'state expirado');
    const t = J(await P('POST', 'shopify', 'test')); assert.equal(t.ok, true, JSON.stringify(t)); assert.equal(mock.hits.at(-1).auth, 'AT-OAUTH-SINTETICO-1'); assert.equal(mock.hits.at(-1).url, '/admin/api/2024-10/shop.json');
  } finally { await a.close(); }
});
test('[INT-06] vinculo por loja/projeto, ativacao com MFA, desativacao independente, revogacao (credencial apagada, estado revogado, teste bloqueado) e monitoramento', async () => {
  const { a, T, P } = await setup();
  try {
    const sid = J(await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Loja integ', environment: 'sandbox' } })).id; const other = J(await a.call('POST', '/api/stores', { token: T.other, body: { name: 'Loja alheia', environment: 'sandbox' } })).id;
    await P('POST', 'stripe', 'configure', { params: { baseUrl: BASE } }); await a.call('PUT', '/api/credentials', { token: T.owner, body: { name: 'stripe.key', value: TOK } }); await P('POST', 'stripe', 'test');
    assert.equal((await P('POST', 'stripe', 'bind', { scopeType: 'store', scopeId: other })).status, 404, 'loja de outra organizacao'); assert.equal((await P('POST', 'stripe', 'bind', { scopeType: 'x', scopeId: sid })).status, 400);
    assert.equal(J(await P('POST', 'stripe', 'bind', { scopeType: 'store', scopeId: sid })).bindings.length, 1);
    assert.equal((await P('POST', 'stripe', 'activate', null, T.member)).status, 403); assert.equal(J(await P('POST', 'stripe', 'activate')).derived.enabled, true);
    assert.equal(J(await P('GET', 'stripe', 'status')).state, 'testado', 'fixture nunca vira operacional');
    assert.equal(J(await P('POST', 'stripe', 'disable')).derived.enabled, false); assert.equal(J(await P('GET', 'stripe', 'status')).bindings.length, 1);
    assert.equal(J(await a.call('GET', '/api/integrations/monitor', { token: T.member })).items[0].provider, 'stripe');
    const rv = await P('POST', 'stripe', 'revoke', null, T.member); assert.equal(rv.status, 403); const rev = await P('POST', 'stripe', 'revoke'); assert.equal(rev.status, 200, JSON.stringify(rev.json)); assert.equal(J(rev).state, 'revogado');
    assert.throws(() => useCredential(a.engine, 'org-a', 'stripe.key', 't'), /ausente ou revogada/); assert.equal((await P('POST', 'stripe', 'test')).status, 409); assert.equal((await P('POST', 'stripe', 'activate')).status, 409);
    assert.ok(J(await P('GET', 'stripe', 'logs')).items.some((l) => l.event === 'revoke'));
  } finally { await a.close(); }
});

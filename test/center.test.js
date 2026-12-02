import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { bootApi } from './api-helper.js';
import { useCredential, parseVaultKey } from '../src/vault.js';
import { registerOrg } from '../src/center.js';

const J = (r) => r.json;
const KEY = crypto.randomBytes(32).toString('base64');
const SECRET = ['SEGREDO', 'SINTETICO', 'DE', 'TESTE', '0001'].join('-');
async function setup({ vault = true } = {}) {
  const a = await bootApi();
  if (vault) a.engine.vaultKey = KEY;
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') };
  await a.mfa(T.owner, 'owner-a'); await a.mfa(T.other, 'owner-b');
  return { a, T };
}
const put = (a, t, name = 'openrouter.key', value = SECRET) => a.call('PUT', '/api/credentials', { token: t, body: { name, value } });

test('[CEN-01] cofre: valor so cifrado, nunca devolvido, rotacao revoga a anterior, MFA e papel exigidos, auditado sem o valor', async () => {
  const { a, T } = await setup();
  try {
    assert.equal((await put(a, T.member)).status, 403, 'membro nao grava segredo');
    const noMfa = await a.login('owner-a'); assert.equal((await put(a, noMfa)).status, 403); assert.equal((await put(a, noMfa)).json.error.code, 'MFA_REQUIRED');
    const r1 = await put(a, T.owner); assert.equal(r1.status, 201); assert.equal(r1.json.version, 1);
    assert.ok(!JSON.stringify(r1.json).includes(SECRET));
    const row = a.db.prepare('SELECT * FROM credentials').get();
    assert.ok(!JSON.stringify(row).includes(SECRET), 'em repouso so cifrado');
    const dump = JSON.stringify(a.db.prepare('SELECT * FROM audit_events').all()) + JSON.stringify(a.db.prepare('SELECT * FROM ops_log').all());
    assert.ok(!dump.includes(SECRET), 'auditoria e logs nunca contem o valor');
    for (const url of ['/api/credentials', '/api/org', '/api/integrations']) assert.ok(!JSON.stringify((await a.call('GET', url, { token: T.owner })).json).includes(SECRET));
    assert.equal((await a.call('GET', '/api/credentials', { token: T.viewer })).status, 403, 'viewer nao ve nem metadados');
    assert.equal(useCredential(a.engine, 'org-a', 'openrouter.key', 'teste'), SECRET, 'uso interno decifra');
    assert.throws(() => useCredential(a.engine, 'org-b', 'openrouter.key', 'x'), /ausente|revogada/, 'outra organizacao nao enxerga');
    const r2 = await put(a, T.owner, 'openrouter.key', SECRET + '-2'); assert.equal(r2.json.version, 2); assert.equal(r2.json.rotated, true);
    assert.equal(useCredential(a.engine, 'org-a', 'openrouter.key', 'teste'), SECRET + '-2');
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM credentials WHERE revoked_at IS NULL').get().c, 1, 'so a versao nova vale');
    // adulteracao detectada (GCM + AAD)
    a.db.prepare('UPDATE credentials SET ct=? WHERE version=2').run(Buffer.from('adulterado-adulterado').toString('base64'));
    assert.throws(() => useCredential(a.engine, 'org-a', 'openrouter.key', 'teste'), /integridade/);
    assert.equal((await a.call('DELETE', '/api/credentials/openrouter.key', { token: T.owner })).status, 200);
    assert.throws(() => useCredential(a.engine, 'org-a', 'openrouter.key', 'teste'), /ausente|revogada/);
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='credential.use'").get());
    assert.throws(() => parseVaultKey('curta'), /32 bytes/);
  } finally { await a.close(); }
});

test('[CEN-02] sem chave-mestra o cofre recusa gravar (nada em claro, nada de chave improvisada)', async () => {
  const { a, T } = await setup({ vault: false });
  try {
    const r = await put(a, T.owner); assert.equal(r.status, 503); assert.equal(r.json.error.code, 'VAULT_NOT_CONFIGURED');
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM credentials').get().c, 0);
    assert.equal((await a.call('GET', '/api/credentials', { token: T.owner })).json.vaultConfigured, false);
  } finally { await a.close(); }
});

test('[CEN-03] repositorios: so privados, so hospedeiros permitidos, sem credenciais na URL, isolados por organizacao', async () => {
  const { a, T } = await setup();
  try {
    const reg = (u, v = 'private', t = T.member, extra = {}) => a.call('POST', '/api/repositories', { token: t, body: { url: u, visibility: v, ...extra } });
    const ok = await reg('https://github.com/agenciapalhano/tentacle-digital.git'); assert.equal(ok.status, 201); assert.equal(ok.json.url, 'https://github.com/agenciapalhano/tentacle-digital');
    assert.equal((await reg('https://github.com/agenciapalhano/tentacle-digital')).status, 409, 'duplicado');
    assert.equal((await reg('https://github.com/x/publico', 'public')).status, 422); assert.equal((await reg('https://github.com/x/publico', 'public')).json.error.code, 'PRIVATE_REQUIRED');
    for (const u of ['http://github.com/x/y', 'https://evil.example/x/y', 'https://user:tok@github.com/x/y', 'https://github.com/x/y?token=1', 'https://github.com/x', 'git@github.com:x/y.git', 'javascript:alert(1)']) assert.equal((await reg(u)).status, 400, u);
    assert.equal((await reg('https://github.com/x/y', 'private', T.viewer)).status, 403);
    assert.equal((await reg('https://github.com/x/z', 'private', T.member, { projectId: 'prj_inexistente' })).status, 404);
    assert.equal(J(await a.call('GET', '/api/repositories', { token: T.viewer })).length, 1);
    assert.deepEqual(J(await a.call('GET', '/api/repositories', { token: T.other })), [], 'outra organizacao nao ve');
  } finally { await a.close(); }
});

test('[CEN-04] integracoes: ativar e decisao critica (MFA), exige credencial pronta, idempotente, isolada; nao ha chamada externa', async () => {
  const { a, T } = await setup();
  try {
    const mk = (body, t = T.owner) => a.call('POST', '/api/integrations', { token: t, body });
    assert.equal((await mk({ name: 'x', kind: 'ai_provider' }, T.member)).status, 403);
    assert.equal((await mk({ name: 'openrouter', kind: 'inexistente' })).status, 400);
    assert.equal((await mk({ name: 'openrouter', kind: 'ai_provider', scopes: ['Bad Scope'] })).status, 400);
    const c = await mk({ name: 'openrouter', kind: 'ai_provider', scopes: ['chat', 'models:read', 'chat'], credential: 'openrouter.key' });
    assert.equal(c.status, 201); assert.equal(c.json.status, 'pending'); assert.deepEqual(c.json.scopes, ['chat', 'models:read']); assert.equal(c.json.credentialReady, false);
    assert.equal((await mk({ name: 'openrouter', kind: 'ai_provider' })).status, 409);
    const id = c.json.id;
    const act = (t = T.owner) => a.call('POST', `/api/integrations/${id}/activate`, { token: t });
    const noCred = await act(); assert.equal(noCred.status, 409); assert.equal(noCred.json.error.code, 'CREDENTIAL_MISSING');
    assert.equal(J(await a.call('GET', `/api/integrations/${id}`, { token: T.viewer })).status, 'pending');
    await put(a, T.owner);
    assert.equal(J(await a.call('GET', `/api/integrations/${id}`, { token: T.viewer })).credentialReady, true);
    const fresh = await a.login('owner-a'); const nm = await act(fresh); assert.equal(nm.status, 403); assert.equal(nm.json.error.code, 'MFA_REQUIRED');
    const ok = await act(); assert.equal(ok.status, 200); assert.equal(ok.json.status, 'active'); assert.equal(ok.json.replayed, false);
    assert.equal((await act()).json.replayed, true, 'idempotente');
    assert.equal((await a.call('POST', `/api/integrations/${id}/disable`, { token: T.owner })).json.status, 'disabled');
    assert.equal((await a.call('GET', `/api/integrations/${id}`, { token: T.other })).status, 404);
    assert.deepEqual(J(await a.call('GET', '/api/integrations', { token: T.other })).items, []);
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='integration.activate' AND decision='deny' AND reason='CREDENTIAL_MISSING'").get());
  } finally { await a.close(); }
});

test('[CEN-05] organizacao: cada uma ve so a propria; renomear exige proprietario com MFA; criar so por operador', async () => {
  const { a, T } = await setup();
  try {
    const o = J(await a.call('GET', '/api/org', { token: T.viewer })); assert.equal(o.id, 'org-a'); assert.equal(o.registered, false); assert.ok(o.counts.users >= 3);
    assert.equal((await a.call('PATCH', '/api/org', { token: T.member, body: { name: 'X' } })).status, 403);
    assert.equal((await a.call('PATCH', '/api/org', { token: T.owner, body: { name: 'Agência Palhano' } })).json.name, 'Agência Palhano');
    assert.equal(J(await a.call('GET', '/api/org', { token: T.other })).id, 'org-b'); assert.notEqual(J(await a.call('GET', '/api/org', { token: T.other })).name, 'Agência Palhano');
    assert.equal((await a.call('POST', '/api/org', { token: T.owner, body: { id: 'org-c', name: 'C' } })).status, 404, 'nao ha rota publica de criacao');
    registerOrg(a.db, { id: 'org-c', name: 'Org C' }); assert.throws(() => registerOrg(a.db, { id: 'org-c', name: 'Org C' }), /ja registrada/);
  } finally { await a.close(); }
});

test('[CEN-06] OpenRouter resolve a chave do cofre da organizacao da tarefa; sem cofre cai no ambiente; nunca vaza', async () => {
  const { OpenRouterProvider } = await import('../src/providers/openrouter.js');
  const { a, T } = await setup();
  try {
    await put(a, T.owner);
    const seen = [];
    const fetchImpl = async (url, init) => { seen.push({ url, auth: init.headers.Authorization }); return { ok: true, status: 200, json: async () => ({ data: [{ id: 'm/free:free', pricing: { prompt: '0', completion: '0' }, supported_parameters: [] }], choices: [{ message: { content: '{}' } }], usage: { prompt_tokens: 1, completion_tokens: 1 } }), text: async () => '{}' }; };
    const p = new OpenRouterProvider({ defaultModel: 'm/free:free', apiKey: 'chave-de-ambiente', fetchImpl, keyResolver: (rq) => { try { return useCredential(a.engine, rq.meta.orgId, 'openrouter.key', 'teste'); } catch { return undefined; } } });
    await p.complete({ role: 'x', system: 's', user: 'u', meta: { orgId: 'org-a' } }).catch(() => {});
    await p.complete({ role: 'x', system: 's', user: 'u', meta: { orgId: 'org-b' } }).catch(() => {});
    const chat = seen.filter((x) => x.url.endsWith('/chat/completions'));
    assert.equal(chat[0].auth, `Bearer ${SECRET}`, 'org-a usa o cofre');
    assert.equal(chat[1].auth, 'Bearer chave-de-ambiente', 'org-b (sem cofre) cai no ambiente');
    assert.ok(!JSON.stringify(p).includes(SECRET) && !JSON.stringify(p).includes('chave-de-ambiente'), 'provedor nao serializa chaves');
  } finally { await a.close(); }
});

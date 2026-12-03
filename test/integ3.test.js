import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { createUser } from './identity-shim.js';

async function setup() {
  const a = await bootApi();
  for (const [id, org] of [['approver-a', 'org-a']]) a.users[id] = { ...createUser(a.engine.db, { id, orgId: org, kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: org };
  const t = {}; for (const u of ['owner-a', 'member-a', 'viewer-a', 'owner-b', 'approver-a']) t[u] = await a.login(u);
  const call = (m, u, p, body) => a.call(m, p, { token: t[u], body });
  return { a, t, get: (u, p) => call('GET', u, p), post: (u, p, body = {}) => call('POST', u, p, body) };
}
const I = '/api/integration';
const gw = (a, key, path, secret, { method = 'GET', body } = {}) => a.call(method, `/gw/${key}${path}`, { headers: secret ? { authorization: `Bearer ${secret}` } : {}, body, token: null });

test('[INT-01] API Center + Gateway: chave com escopo, segredo só aparece uma vez, limite, revogação e uso real', async () => {
  const { a, t, get, post } = await setup();
  try {
    const routes = [{ method: 'GET', path: '/ping', scope: 'ping:read', handler: 'tdc.ping', rateLimit: 3 }, { method: 'POST', path: '/echo', scope: 'echo:write', handler: 'tdc.echo', inputSchema: { type: 'object', required: ['msg'], properties: { msg: { type: 'string', maxLength: 10 } } } }, { method: 'GET', path: '/arch', scope: 'arch:read', handler: 'arch.overview' }];
    assert.equal((await post('viewer-a', `${I}/apis/api-um`, { name: 'x', routes })).status, 403);
    assert.equal((await post('member-a', `${I}/apis/api-um`, { name: 'x', routes: [{ ...routes[0], handler: 'child_process.exec' }] })).status, 400, 'handler fora da allowlist');
    assert.equal((await post('member-a', `${I}/apis/api-um`, { name: 'API um', routes })).json.status, 'rascunho');
    assert.equal((await post('member-a', `${I}/apis/api-um/keys`, { consumer: 'c', scopes: ['ping:read'] })).status, 403);
    assert.equal((await post('owner-a', `${I}/apis/api-um/keys`, { consumer: 'c', scopes: ['ping:read'] })).status, 403, 'MFA recente');
    await a.mfa(t['owner-a'], 'owner-a');
    assert.equal((await post('owner-a', `${I}/apis/api-um/keys`, { consumer: 'c', scopes: ['ping:read'] })).status, 409, 'API rascunho não emite chave');
    await a.mfa(t['owner-a'], 'owner-a'); assert.equal((await post('owner-a', `${I}/apis/api-um/status`, { to: 'ativa' })).json.status, 'ativa');
    await a.mfa(t['owner-a'], 'owner-a'); assert.equal((await post('owner-a', `${I}/apis/api-um/keys`, { consumer: 'c', scopes: ['inexistente'] })).status, 400);
    await a.mfa(t['owner-a'], 'owner-a'); const k = (await post('owner-a', `${I}/apis/api-um/keys`, { consumer: 'app-1', scopes: ['ping:read', 'echo:write'] })).json; assert.match(k.secret, /^tdcgw_/);
    const list = (await get('viewer-a', `${I}/keys`)).json; assert.ok(!JSON.stringify(list).includes(k.secret), 'segredo não é listado'); assert.ok(!JSON.stringify(list).includes('key_hash'));
    assert.equal((await gw(a, 'api-um', '/ping', null)).status, 401, 'sem chave'); assert.equal((await gw(a, 'api-um', '/ping', 'tdcgw_' + 'x'.repeat(30))).status, 401, 'chave errada');
    const ok = await gw(a, 'api-um', '/ping', k.secret); assert.equal(ok.status, 200); assert.deepEqual(ok.json.data, { pong: true });
    assert.equal((await gw(a, 'api-um', '/arch', k.secret)).status, 403, 'escopo não concedido'); assert.equal((await gw(a, 'api-um', '/nada', k.secret)).status, 404);
    assert.equal((await gw(a, 'api-um', '/echo', k.secret, { method: 'POST', body: { msg: 'oi' } })).json.data.echo.msg, 'oi'); assert.equal((await gw(a, 'api-um', '/echo', k.secret, { method: 'POST', body: { msg: 'x'.repeat(50) } })).status, 400, 'esquema'); assert.equal((await gw(a, 'api-um', '/echo', k.secret, { method: 'POST', body: { msg: 'a', extra: 1 } })).status, 400, 'propriedade não declarada');
    assert.equal((await gw(a, 'api-um', '/ping', k.secret)).status, 200); assert.equal((await gw(a, 'api-um', '/ping', k.secret)).status, 200); assert.equal((await gw(a, 'api-um', '/ping', k.secret)).status, 429, 'limite por minuto');
    const u = (await get('viewer-a', `${I}/apis/api-um/usage`)).json; assert.ok(u.byStatus[200] >= 3 && u.byStatus[429] === 1 && u.byStatus[403] === 1); assert.ok(u.denied >= 3);
    const oa = (await get('viewer-a', `${I}/apis/api-um/openapi`)).json; assert.equal(oa.openapi, '3.0.3'); assert.ok(oa.paths['/gw/api-um/ping'].get); assert.equal(oa.paths['/gw/api-um/echo'].post.requestBody.required, true);
    // rotação e revogação
    await a.mfa(t['owner-a'], 'owner-a'); const r = (await post('owner-a', `${I}/keys/${k.id}/rotate`)).json; assert.notEqual(r.secret, k.secret); assert.equal((await gw(a, 'api-um', '/echo', k.secret, { method: 'POST', body: { msg: 'a' } })).status, 401, 'antiga deixa de valer'); assert.equal((await gw(a, 'api-um', '/arch', r.secret)).status, 403);
    await a.mfa(t['owner-a'], 'owner-a'); assert.equal((await post('owner-a', `${I}/keys/${r.id}/revoke`)).json.revoked, true); assert.equal((await gw(a, 'api-um', '/ping', r.secret)).status, 401);
    // chave de outra API/org não vale; suspensão bloqueia
    await a.mfa(t['owner-a'], 'owner-a'); const k2 = (await post('owner-a', `${I}/apis/api-um/keys`, { consumer: 'app-2', scopes: ['arch:read'] })).json; const ar = (await gw(a, 'api-um', '/arch', k2.secret)); assert.equal(ar.status, 200); assert.equal(ar.json.data.empty, true, 'dados da própria org (sem discovery ainda)');
    await a.mfa(t['owner-a'], 'owner-a'); await post('owner-a', `${I}/apis/api-um/status`, { to: 'suspensa' }); assert.equal((await gw(a, 'api-um', '/arch', k2.secret)).status, 409);
    assert.equal((await get('owner-b', `${I}/keys`)).json.length, 0); assert.equal((await get('owner-b', `${I}/apis`)).json.length, 0);
  } finally { await a.close(); }
});

test('[INT-02] Connector Builder: segredo nunca entra, SSRF bloqueado, teste contra fixture, aprovação separada', async () => {
  const { a, t, get, post } = await setup();
  try {
    const conn = (over = {}) => ({ name: 'CEP', baseUrl: 'https://api.exemplo.com/v1', auth: { type: 'bearer', credential: 'cep-token' }, endpoints: [{ id: 'busca', method: 'GET', path: '/cep/{cep}', params: { cep: { in: 'path', type: 'string', required: true }, fmt: { in: 'query', type: 'string' } }, response: { type: 'object', required: ['logradouro'], properties: { logradouro: { type: 'string' } } }, fixture: { status: 200, body: { logradouro: 'Rua A' } } }], ...over });
    assert.equal((await post('member-a', `${I}/connectors/cep`, conn({ auth: { type: 'bearer', credential: 'cep-token', token: 'sk-segredo-123456' } }))).status, 400, 'valor de segredo recusado');
    assert.equal((await post('member-a', `${I}/connectors/cep`, conn({ baseUrl: 'http://api.exemplo.com' }))).status, 400, 'https obrigatório');
    assert.equal((await post('member-a', `${I}/connectors/cep`, conn({ baseUrl: 'https://169.254.169.254/latest' }))).status, 400, 'SSRF: host privado');
    assert.equal((await post('member-a', `${I}/connectors/cep`, conn({ baseUrl: 'https://localhost/x' }))).status, 400);
    assert.equal((await post('member-a', `${I}/connectors/cep`, conn())).json.status, 'rascunho');
    assert.equal((await post('member-a', `${I}/connectors/cep/test`, { endpoint: 'busca', args: {} })).status, 400, 'parâmetro obrigatório');
    assert.equal((await post('member-a', `${I}/connectors/cep/test`, { endpoint: 'busca', args: { cep: '01001', zzz: 1 } })).status, 400, 'parâmetro não declarado');
    const live = await post('member-a', `${I}/connectors/cep/test`, { endpoint: 'busca', args: { cep: '01001' }, mode: 'live' }); assert.equal(live.status, 409); assert.match(live.json.error.detail.reason, /sem egress/);
    const tr = (await post('member-a', `${I}/connectors/cep/test`, { endpoint: 'busca', args: { cep: '01 001/../x', fmt: 'json' } })).json; assert.equal(tr.ok, true); assert.equal(tr.request.url, 'https://api.exemplo.com/v1/cep/01%20001%2F..%2Fx?fmt=json', 'path escapado'); assert.match(tr.request.headers.authorization, /‹credencial:cep-token›/); assert.ok(!/sk-/.test(JSON.stringify(tr)));
    assert.equal(tr.connectorStatus, 'testado'); assert.match(tr.note, /não prova a API real/);
    // contrato violado
    await post('member-a', `${I}/connectors/ruim`, conn({ name: 'Ruim', endpoints: [{ ...conn().endpoints[0], fixture: { status: 200, body: { x: 1 } } }] })); const bad = (await post('member-a', `${I}/connectors/ruim/test`, { endpoint: 'busca', args: { cep: '1' } })).json; assert.equal(bad.ok, false); assert.equal(bad.connectorStatus, 'rascunho'); assert.ok(bad.schemaErrors[0].includes('logradouro'));
    // aprovação: separação de funções
    assert.equal((await post('member-a', `${I}/connectors/cep/advance`, { to: 'aprovado' })).status, 403); await a.mfa(t['owner-a'], 'owner-a'); assert.equal((await post('owner-a', `${I}/connectors/cep/advance`, { to: 'aprovado' })).json.status, 'aprovado'); assert.equal((await post('member-a', `${I}/connectors/cep`, conn())).status, 409, 'aprovado é imutável');
    assert.equal((await get('owner-b', `${I}/connectors`)).json.length, 0);
  } finally { await a.close(); }
});

test('[INT-03] MCP Gateway: tools/list só mostra o concedido, tools/call valida esquema e audita, negação sem concessão', async () => {
  const { a, t, get, post } = await setup();
  try {
    const rpc = (u, method, params, id = 1) => post(u, '/api/mcp', { jsonrpc: '2.0', id, method, params });
    assert.equal((await post('member-a', `${I}/mcp/tools/ping`, { description: 'ping', handler: 'internal:nope' })).status, 400); assert.equal((await post('member-a', `${I}/mcp/tools/ping`, { description: 'ping', handler: 'internal:tdc.echo', inputSchema: { type: 'object', required: ['t'], properties: { t: { type: 'string', maxLength: 5 } } } })).status, 201);
    assert.equal((await rpc('member-a', 'initialize')).json.result.serverInfo.name, 'tdc-mcp-gateway'); assert.deepEqual((await rpc('member-a', 'tools/list')).json.result.tools, [], 'nada concedido ainda');
    const denied = await rpc('member-a', 'tools/call', { name: 'ping', arguments: { t: 'a' } }); assert.equal(denied.json.error.code, -32001);
    await a.mfa(t['owner-a'], 'owner-a'); assert.equal((await post('owner-a', `${I}/mcp/tools/ping/grant`, { principalId: 'member-a' })).status, 201);
    assert.equal((await rpc('member-a', 'tools/list')).json.result.tools[0].name, 'ping'); assert.ok((await rpc('approver-a', 'tools/list')).json.error, 'papel sem mcp.call');
    const okc = await rpc('member-a', 'tools/call', { name: 'ping', arguments: { t: 'oi' } }); assert.equal(okc.json.result.content[0].json.echo.t, 'oi');
    assert.equal((await rpc('member-a', 'tools/call', { name: 'ping', arguments: { t: 'toolong-value' } })).json.error.code, -32602); assert.equal((await rpc('member-a', 'tools/call', { name: 'ping', arguments: { t: 'a', x: 1 } })).json.error.code, -32602);
    assert.equal((await rpc('member-a', 'metodo/x')).json.error.code, -32601); assert.equal((await post('member-a', '/api/mcp', { method: 'tools/list' })).json.error.code, -32600);
    // escrita não concedível; revogar fecha
    await post('member-a', `${I}/mcp/tools/gravar`, { description: 'g', handler: 'internal:tdc.echo', risk: 'escrita' }); await a.mfa(t['owner-a'], 'owner-a'); assert.equal((await post('owner-a', `${I}/mcp/tools/gravar/grant`, { principalId: 'member-a' })).status, 409);
    const gk = (await get('owner-b', `${I}/mcp/tools`)).json; assert.equal(gk.tools.length, 0, 'isolamento');
    await a.mfa(t['owner-a'], 'owner-a'); assert.equal((await post('owner-a', `${I}/mcp/grants/ping.member-a/revoke`)).status, 201); assert.equal((await rpc('member-a', 'tools/call', { name: 'ping', arguments: { t: 'a' } })).json.error.code, -32001);
    const au = a.engine.db.prepare("SELECT decision FROM audit_events WHERE action='mcp.call' AND org_id='org-a'").all().map((r) => r.decision); assert.ok(au.includes('allow') && au.includes('deny'), 'auditado');
    // conector aprovado vira ferramenta
    const conn = { name: 'C', baseUrl: 'https://api.exemplo.com', auth: { type: 'none' }, endpoints: [{ id: 'g', method: 'GET', path: '/x', params: {}, fixture: { status: 200, body: { v: 1 } } }] }; await post('member-a', `${I}/connectors/cx`, conn);
    assert.equal((await post('member-a', `${I}/mcp/tools/via-conn`, { description: 'd', handler: 'connector:cx.g' })).status, 409, 'conector precisa estar aprovado');
  } finally { await a.close(); }
});

test('[INT-04] Technology Center, Biblioteca e Marketplace privado: descoberta real, licença desconhecida, versões, permissões aceitas e separação', async () => {
  const { a, t, get, post } = await setup();
  try {
    const d = (await post('member-a', `${I}/tech/discover`)).json; assert.ok(d.added >= 2); const rp = (await get('viewer-a', `${I}/tech`)).json; assert.ok(rp.items.some((x) => x.key === 'nodejs' && x.version === process.versions.node)); assert.ok(rp.unknownLicense.includes('nodejs'), 'licença não é inventada');
    await post('member-a', `${I}/tech/lib-x`, { name: 'Lib X', category: 'biblioteca', status: 'proibida', license: 'GPL-3.0' }); assert.equal((await get('viewer-a', `${I}/tech`)).json.violations[0].key, 'lib-x'); assert.equal((await post('member-a', `${I}/tech/lib-y`, { name: 'x', category: 'planeta' })).status, 400);
    assert.equal((await post('member-a', `${I}/library/prompt-1`, { title: 'Prompt de revisão', kind: 'prompt', tags: ['revisao'], content: 'Revise o texto abaixo' })).json.ver, 1); assert.equal((await post('member-a', `${I}/library/prompt-1`, { title: 'Prompt de revisão', kind: 'prompt', tags: ['revisao'], content: 'Revise e resuma' })).json.ver, 2);
    assert.equal((await get('viewer-a', `${I}/library?q=resuma`)).json.length, 1); assert.equal((await get('viewer-a', `${I}/library?q=resuma&kind=componente`)).json.length, 0); assert.equal((await post('member-a', `${I}/library/prompt-1/use`)).json.content, 'Revise e resuma'); assert.equal((await get('viewer-a', `${I}/library/prompt-1/history`)).json.length, 3);
    assert.equal((await get('owner-b', `${I}/library`)).json.length, 0);
    // marketplace
    assert.equal((await post('member-a', `${I}/marketplace/item-1`, { title: 'Biblioteca', kind: 'biblioteca', ref: 'nao-existe', permissions: [] })).status, 404);
    await post('member-a', `${I}/marketplace/item-1`, { title: 'Prompt de revisão', kind: 'biblioteca', ref: 'prompt-1', permissions: ['ler-dados'] }); assert.equal((await post('member-a', `${I}/marketplace/item-1/install`, { acceptPermissions: ['ler-dados'] })).status, 403);
    await a.mfa(t['owner-a'], 'owner-a'); assert.equal((await post('owner-a', `${I}/marketplace/item-1/install`, { acceptPermissions: ['ler-dados'] })).status, 409, 'pendente não instala');
    assert.equal((await post('approver-a', `${I}/marketplace/item-1/decide`, { approve: true })).status, 403, 'approver não é int.admin'); assert.equal((await post('owner-a', `${I}/marketplace/item-1/decide`, { approve: true })).json.status, 'aprovado');
    assert.equal((await post('owner-a', `${I}/marketplace/item-1/install`, { acceptPermissions: [] })).status, 409, 'permissões precisam ser aceitas'); assert.equal((await post('owner-a', `${I}/marketplace/item-1/install`, { acceptPermissions: ['ler-dados'] })).json.status, 'instalado'); assert.equal((await post('owner-a', `${I}/marketplace/item-1/install`, { acceptPermissions: ['ler-dados'] })).status, 409);
    assert.equal((await post('owner-a', `${I}/marketplace/item-1/uninstall`)).json.status, 'removido'); assert.equal((await get('owner-b', `${I}/marketplace`)).json.listings.length, 0, 'catálogo privado');
    assert.equal((await get('viewer-a', `${I}/overview`)).json.library, 1);
  } finally { await a.close(); }
});

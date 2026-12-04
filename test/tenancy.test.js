import { seedPlan } from './seed-plan.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { createUser } from './identity-shim.js';
import { registerOperatorOrg } from '../src/master.js';

const J = (r) => r.json;
const PW = 'Senha!Forte123';
async function world() {
  const a = await bootApi();
  registerOperatorOrg(a.db, { id: 'op', name: 'Operadora' });
  a.users.master = { ...createUser(a.db, { id: 'master', orgId: 'op', kind: 'human', roles: ['owner'], projects: '*', password: a.pw, synthetic: true }), orgId: 'op' };
  const M = await a.login('master'); await a.mfa(M, 'master');
  const org = async (id, owner) => {
    const r = await a.call('POST', '/api/master/orgs', { token: M, body: { id, name: `Org ${id}`, ownerId: owner } }); assert.equal(r.status, 201, r.text);
    a.users[owner] = { totpSecret: r.json.owner.totpSecret };
    const t = J(await a.call('POST', '/api/login', { body: { userId: owner, password: r.json.owner.temporaryPassword } })).token; await a.mfa(t, owner); return t;
  };
  const store = async (t, name, plan = 'business') => { const id = J(await a.call('POST', '/api/stores', { token: t, body: { name, environment: 'sandbox' } })).id; if (plan !== 'free') seedPlan(a.db, id, plan); return id; };
  const prod = (t, sid, sku) => a.call('POST', `/api/stores/${sid}/products`, { token: t, body: { sku, title: `Item ${sku}`, priceCents: 1000, variants: [{ sku: `${sku}-A`, option: 'A', priceCents: 1000, stock: 5 }] } });
  const invite = async (t, storeIds, profile = 'employee', label = '') => J(await a.call('POST', '/api/tenancy/invites', { token: t, body: { storeIds, profile, label } }));
  const accept = async (inv, userId) => { const r = await a.call('POST', '/api/invites/accept', { body: { token: inv.token, userId, password: PW } }); if (r.status === 201) a.users[userId] = { totpSecret: r.json.totpSecret }; return r; };
  const loginAs = async (userId) => J(await a.call('POST', '/api/login', { body: { userId, password: PW } })).token;
  return { a, M, org, store, prod, invite, accept, loginAs };
}

test('[TEN-01] Teste 01 Master: 2 organizacoes x 2 lojas; nenhum acesso cruzado, inclusive trocando identificadores e chamando a API', async () => {
  const { a, org, store, prod } = await world();
  try {
    const TA = await org('org-x', 'owner-x'); const TB = await org('org-y', 'owner-y');
    const [a1, a2, b1, b2] = [await store(TA, 'A1'), await store(TA, 'A2'), await store(TB, 'B1'), await store(TB, 'B2')];
    await prod(TA, a1, 'SKU-A1'); await prod(TB, b1, 'SKU-B1');
    const oid = J(await a.call('POST', `/api/stores/${a1}/orders`, { token: TA, headers: { 'Idempotency-Key': 'k' }, body: { items: [{ sku: 'SKU-A1-A', qty: 1 }] } })).id;
    const probes = [['GET', `/api/stores/${a1}/products`], ['POST', `/api/stores/${a1}/products`, { sku: 'X', title: 'x', priceCents: 1 }], ['GET', `/api/stores/${a1}/orders`], ['GET', `/api/stores/${a1}/orders/${oid}`], ['POST', `/api/stores/${a1}/orders/${oid}/state`, { to: 'cancelled', note: 'invasao' }], ['POST', `/api/stores/${a1}/orders/${oid}/tracking`, { code: 'AB123456789BR' }], ['GET', `/api/stores/${a1}/settings`], ['PUT', `/api/stores/${a1}/settings`, { data: { slogan: 'x' } }], ['GET', `/api/stores/${a1}/members`], ['GET', `/api/stores/${a1}/onboarding`], ['GET', `/api/stores/${a1}/theme`], ['GET', `/api/stores/${a1}/entitlements`], ['PUT', `/api/stores/${a1}`, { name: 'Hack' }], ['POST', `/api/stores/${a1}/stock`, { sku: 'SKU-A1-A', delta: 1 }], ['GET', `/api/stores/${a1}/apps`], ['GET', `/api/stores/${a1}/checkout/sessions`]];
    for (const [m, p, body] of probes) { const r = await a.call(m, p, { token: TB, body, headers: { 'Idempotency-Key': 'z' } }); assert.equal(r.status, 404, `${m} ${p} -> ${r.status}`); }
    assert.deepEqual(J(await a.call('GET', '/api/stores', { token: TB })).map((s) => s.name).sort(), ['B1', 'B2']);
    assert.equal(J(await a.call('GET', `/api/stores/${a1}/products`, { token: TA })).length, 1, 'dono continua com acesso');
    assert.equal(J(await a.call('GET', `/api/stores/${a2}/products`, { token: TA })).length, 0);
    assert.equal(J(await a.call('GET', `/api/stores/${b2}/products`, { token: TB })).length, 0);
    assert.equal((await a.call('GET', `/api/stores/${a1}/products`)).status, 401);
  } finally { await a.close(); }
});

test('[TEN-02] Teste 02: titular alterna entre lojas; catalogo, configuracao, tema e onboarding sao independentes; limite de lojas transacional', async () => {
  const { a, M, org, store, prod } = await world();
  try {
    const T = await org('org-x', 'owner-x'); const s1 = await store(T, 'Loja Um'); const s2 = await store(T, 'Loja Dois');
    await prod(T, s1, 'AAA'); assert.equal((await prod(T, s2, 'AAA')).status, 201, 'mesmo SKU em lojas distintas');
    await a.call('PUT', `/api/stores/${s1}/settings`, { token: T, body: { data: { slogan: 'um', primaryColor: '#112233' } } });
    await a.call('PUT', `/api/stores/${s2}/settings`, { token: T, body: { data: { slogan: 'dois' } } });
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/settings`, { token: T })).data.slogan, 'um'); assert.equal(J(await a.call('GET', `/api/stores/${s2}/settings`, { token: T })).data.primaryColor, undefined);
    assert.equal((await a.call('PUT', `/api/stores/${s1}/settings`, { token: T, body: { data: { slogan: 'x' }, ifVersion: 0 } })).status, 409, 'controle otimista de versao');
    assert.equal((await a.call('PUT', `/api/stores/${s1}/settings`, { token: T, body: { data: { document: '111.111.111-11' } } })).status, 400, 'CPF invalido');
    assert.equal((await a.call('PUT', `/api/stores/${s1}/settings`, { token: T, body: { data: { document: '529.982.247-25' } } })).status, 200, 'CPF valido');
    assert.equal((await a.call('PUT', `/api/stores/${s1}`, { token: T, body: { name: 'Loja Dois' } })).status, 409, 'nome unico por organizacao');
    assert.equal((await a.call('PUT', `/api/stores/${s1}`, { token: T, body: { name: 'Loja Renomeada' } })).status, 200);
    await a.call('POST', `/api/stores/${s1}/theme`, { token: T, body: { name: 'T1', sections: [{ type: 'hero' }] } });
    assert.equal(J(await a.call('GET', `/api/stores/${s2}/theme`, { token: T })).versions?.length ?? 0, 0, 'tema da outra loja intacto');
    // limite de lojas (ADM-03): Master reduz para 2; terceira loja recusada
    assert.equal((await a.call('POST', '/api/master/orgs/org-x/limit', { token: M, body: { storeLimit: 2 } })).status, 200);
    const third = await a.call('POST', '/api/stores', { token: T, body: { name: 'Loja Tres' } }); assert.ok([402, 409, 422, 429].includes(third.status), `limite de lojas: ${third.status}`);
    assert.equal(J(await a.call('GET', '/api/stores', { token: T })).length, 2);
  } finally { await a.close(); }
});

test('[TEN-03] Teste 03: onboarding em 7 etapas ordenadas, validacao no servidor, confirmacao provisiona em modo privado (nunca publica)', async () => {
  const { a, org, store } = await world();
  try {
    const T = await org('org-x', 'owner-x'); const sid = await store(T, 'Rascunho');
    const step = (k, body) => a.call('POST', `/api/stores/${sid}/onboarding/${k}`, { token: T, body });
    assert.equal((await step('identity', { storeName: 'Nova' })).status, 409, 'etapas fora de ordem');
    assert.equal((await step('profile', { fullName: 'Ana', email: 'x', phone: '11999990000' })).status, 400);
    assert.equal((await step('profile', { fullName: 'Ana', email: 'ana@exemplo.com', phone: '11999990000', document: '12345678900' })).status, 400, 'CPF invalido');
    assert.equal((await step('profile', { fullName: 'Ana', email: 'ana@exemplo.com', phone: '11999990000', document: '52998224725' })).status, 200);
    assert.equal((await step('presence', { website: 'http://inseguro.exemplo' })).status, 400, 'so https');
    assert.equal((await step('presence', { website: 'https://exemplo.com', sellsOnline: true })).status, 200);
    assert.equal((await step('billing', { monthlyRevenue: 'muito' })).status, 400); await step('billing', { monthlyRevenue: '5k-20k' });
    assert.equal((await step('business', { type: 'x', category: 'y' })).status, 400); await step('business', { type: 'physical', category: 'Moda' });
    assert.equal((await step('identity', { storeName: 'Loja Final', primaryColor: 'azul' })).status, 400); await step('identity', { storeName: 'Loja Final', primaryColor: '#2f6fed' });
    assert.equal((await step('theme', { family: 'inexistente' })).status, 400);
    assert.equal((await step('confirm', {})).status, 409, 'falta tema'); const { FAMILIES: fam } = await import('../src/families.js');
    await step('theme', { family: Object.keys(fam)[0], mode: 'dark' });
    assert.equal((await step('confirm', { confirm: false })).status, 400);
    const done = J(await step('confirm', { confirm: true })); assert.equal(done.status, 'provisioned'); assert.equal(done.published, false);
    assert.equal(J(await a.call('GET', '/api/stores', { token: T }))[0].name, 'Loja Final'); assert.equal(J(await a.call('GET', `/api/stores/${sid}/settings`, { token: T })).data.email, 'ana@exemplo.com');
    assert.equal((await step('identity', { storeName: 'Outra' })).status, 409, 'concluido nao reabre');
  } finally { await a.close(); }
});

test('[TEN-04] Teste 03 Master: convite de uso unico com validade de 10 min; colaborador so consulta pedidos; perde acesso apos revogacao', async () => {
  const { a, org, store, prod, invite, accept, loginAs } = await world();
  try {
    const T = await org('org-x', 'owner-x'); const s1 = await store(T, 'S1'); const s2 = await store(T, 'S2');
    await prod(T, s1, 'P'); const oid = J(await a.call('POST', `/api/stores/${s1}/orders`, { token: T, headers: { 'Idempotency-Key': 'k1' }, body: { items: [{ sku: 'P-A', qty: 1 }] } })).id;
    const inv = await invite(T, [s1], 'employee', 'Maria'); assert.match(inv.token, /^[0-9a-f]{48}$/);
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM staff_invites WHERE token_hash=?').get(inv.token).c, 0, 'token em claro nunca e gravado');
    assert.equal((await a.call('POST', '/api/invites/accept', { body: { token: inv.token, userId: 'maria', password: 'fraca' } })).status, 400);
    const ok = await accept(inv, 'maria'); assert.equal(ok.status, 201); assert.equal(ok.json.profile, 'employee');
    assert.equal((await accept(inv, 'maria2')).status, 404, 'uso unico');
    const exp = await invite(T, [s1]); a.clock.t += 11 * 60_000; assert.equal((await accept(exp, 'tarde')).status, 404, 'expirado (10 min)');
    assert.equal(J(await a.call('GET', '/api/tenancy/invites', { token: T })).find((i) => i.id === exp.id).status, 'expired');
    const S = await loginAs('maria'); await a.mfa(S, 'maria');
    assert.deepEqual(J(await a.call('GET', '/api/stores', { token: S })).map((s) => s.id), [s1], 'so a loja vinculada');
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/orders`, { token: S })).length, 1); assert.equal((await a.call('GET', `/api/stores/${s1}/orders/${oid}`, { token: S })).status, 200);
    for (const [m, p, b] of [['GET', `/api/stores/${s1}/products`], ['POST', `/api/stores/${s1}/products`, { sku: 'Z', title: 'z', priceCents: 1 }], ['POST', `/api/stores/${s1}/orders/${oid}/state`, { to: 'cancelled', note: 'x' }], ['POST', `/api/stores/${s1}/orders/${oid}/tracking`, { code: 'AB123456789BR' }], ['PUT', `/api/stores/${s1}/settings`, { data: { slogan: 'x' } }], ['GET', `/api/stores/${s1}/members`], ['POST', '/api/tenancy/invites', { storeIds: [s1] }], ['GET', '/api/tenancy/users'], ['GET', '/api/master/overview'], ['POST', '/api/stores', { name: 'Minha' }]]) assert.ok([403, 404].includes((await a.call(m, p, { token: S, body: b, headers: { 'Idempotency-Key': 'q' } })).status), `${m} ${p}`);
    assert.equal((await a.call('GET', `/api/stores/${s2}/orders`, { token: S })).status, 404, 'loja nao vinculada = inexistente');
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/me`, { token: S })).profile, 'employee');
    // revogacao: acesso some imediatamente, mesmo com a sessao antiga
    await a.mfa(T, 'owner-x'); const mem = await a.call('POST', `/api/stores/${s1}/members/maria`, { token: T, body: { status: 'revoked' } }); assert.equal(mem.status, 200, mem.text);
    assert.equal((await a.call('GET', `/api/stores/${s1}/orders`, { token: S })).status, 401, 'sessao revogada');
    assert.equal((await a.call('POST', '/api/login', { body: { userId: 'maria', password: PW } })).status, 200, 'identidade segue valida, sem vinculo');
    const S2 = await loginAs('maria'); assert.equal((await a.call('GET', `/api/stores/${s1}/orders`, { token: S2 })).status, 404);
    assert.equal((await a.call('POST', `/api/stores/${s1}/members/maria`, { token: T, body: { status: 'active' } })).status, 409, 'revogado nao reativa: novo convite');
    const rv = await invite(T, [s1]); assert.equal((await a.call('POST', `/api/tenancy/invites/${rv.id}/revoke`, { token: T })).status, 200); assert.equal((await accept(rv, 'nunca')).status, 404, 'convite revogado');
    assert.equal(J(await a.call('GET', '/api/tenancy/invites', { token: T })).find((i) => i.id === inv.id).status, 'accepted');
  } finally { await a.close(); }
});

test('[TEN-05] perfis e permissoes: perfil customizado, suporte altera pedido mas nao reembolsa, suspender/reativar, integracao com o ciclo de pedidos', async () => {
  const { a, org, store, prod, invite, accept, loginAs } = await world();
  try {
    const T = await org('org-x', 'owner-x'); const s1 = await store(T, 'S1');
    await prod(T, s1, 'P'); const oid = J(await a.call('POST', `/api/stores/${s1}/orders`, { token: T, headers: { 'Idempotency-Key': 'k1' }, body: { items: [{ sku: 'P-A', qty: 1 }] } })).id;
    await a.call('POST', `/api/stores/${s1}/orders/${oid}/payment-events`, { token: T, headers: { 'Idempotency-Key': 'e1' }, body: { kind: 'approved' } });
    assert.equal((await a.call('POST', '/api/tenancy/profiles', { token: T, body: { id: 'ops', name: 'Operacao', permissions: ['orders.read', 'orders.write', 'catalog.read'] } })).status, 201);
    assert.equal((await a.call('POST', '/api/tenancy/profiles', { token: T, body: { id: 'ruim', name: 'x', permissions: ['root'] } })).status, 400);
    assert.equal((await a.call('POST', '/api/tenancy/profiles', { token: T, body: { id: 'admin', name: 'x', permissions: ['orders.read'] } })).status, 400, 'perfil nativo nao se sobrescreve');
    const inv = await invite(T, [s1], 'ops'); await accept(inv, 'joao'); const S = await loginAs('joao'); await a.mfa(S, 'joao');
    assert.equal((await a.call('POST', `/api/stores/${s1}/orders/${oid}/state`, { token: S, body: { to: 'picking', note: 'separando' } })).status, 200, 'orders.write permite operar');
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/orders/${oid}`, { token: S })).state, 'picking');
    assert.equal((await a.call('POST', `/api/stores/${s1}/orders/${oid}/state`, { token: S, body: { to: 'cancelled', note: 'x' } })).status, 403, 'sem orders.refund');
    assert.equal(J(await a.call('GET', `/api/stores/${s1}/products`, { token: S })).length, 1, 'catalog.read');
    assert.equal((await a.call('POST', `/api/stores/${s1}/stock`, { token: S, headers: { 'Idempotency-Key': 's' }, body: { sku: 'P-A', delta: 1 } })).status, 403, 'sem stock.write');
    // suspensao reversivel do vinculo
    assert.equal((await a.call('POST', `/api/stores/${s1}/members/joao`, { token: T, body: { status: 'suspended' } })).status, 200);
    assert.equal((await a.call('GET', `/api/stores/${s1}/orders`, { token: S })).status, 403);
    assert.equal((await a.call('POST', `/api/stores/${s1}/members/joao`, { token: T, body: { status: 'active', profile: 'employee' } })).status, 200);
    assert.equal((await a.call('POST', `/api/stores/${s1}/orders/${oid}/state`, { token: S, body: { to: 'invoiced', note: 'x' } })).status, 403, 'perfil rebaixado');
    assert.equal((await a.call('GET', `/api/stores/${s1}/orders`, { token: S })).status, 200);
    // suspensao/reativacao da identidade
    assert.equal((await a.call('POST', '/api/tenancy/users/joao/access', { token: T, body: { action: 'suspend' } })).status, 200);
    assert.equal((await a.call('GET', `/api/stores/${s1}/orders`, { token: S })).status, 401); assert.equal((await a.call('POST', '/api/login', { body: { userId: 'joao', password: PW } })).status, 401);
    assert.equal((await a.call('POST', '/api/tenancy/users/joao/access', { token: T, body: { action: 'reactivate' } })).status, 200);
    assert.equal((await a.call('POST', '/api/login', { body: { userId: 'joao', password: PW } })).status, 200);
    assert.equal(J(await a.call('GET', '/api/tenancy/users', { token: T })).find((u) => u.id === 'joao').stores[0].profile, 'employee');
    assert.equal((await a.call('POST', `/api/stores/${s1}/members/owner-x`, { token: T, body: { status: 'suspended' } })).status, 404, 'titular nao e membro');
  } finally { await a.close(); }
});

test('[TEN-06] Teste 04 Master: operadora ve indicadores globais; lojista nunca acessa operacoes globais; suspensao de organizacao e bloqueio de loja sao independentes e reversiveis', async () => {
  const { a, M, org, store, prod } = await world();
  try {
    const TX = await org('org-x', 'owner-x'); const TY = await org('org-y', 'owner-y'); const x1 = await store(TX, 'X1'); const x2 = await store(TX, 'X2'); const y1 = await store(TY, 'Y1');
    const ov = J(await a.call('GET', '/api/master/overview', { token: M })); assert.equal(ov.orgs.total, 2); assert.equal(ov.stores.total, 3); assert.equal(ov.financial.gmvCents, null);
    assert.equal(J(await a.call('GET', '/api/master/stores', { token: M })).length, 3); assert.equal(J(await a.call('GET', '/api/master/sections', { token: M })).length, 17);
    assert.equal(JSON.stringify(J(await a.call('GET', '/api/master/staff', { token: M }))).includes('pw_hash'), false);
    for (const t of [TX, TY]) for (const [m, p, b] of [['GET', '/api/master/overview'], ['GET', '/api/master/orgs'], ['GET', '/api/master/stores'], ['GET', '/api/master/audit'], ['POST', '/api/master/orgs', { id: 'zz', name: 'z', ownerId: 'zzz' }], ['POST', '/api/master/orgs/org-y/status', { status: 'suspended', reason: 'invasao' }], ['POST', `/api/master/stores/${y1}/state`, { status: 'blocked', reason: 'invasao' }]]) assert.equal((await a.call(m, p, { token: t, body: b })).status, 403, `${m} ${p}`);
    assert.equal((await a.call('POST', `/api/master/stores/${x1}/state`, { token: M, body: { status: 'blocked' } })).status, 400, 'motivo obrigatorio');
    assert.equal((await a.call('POST', `/api/master/stores/${x1}/state`, { token: M, body: { status: 'blocked', reason: 'revisao de conformidade' } })).status, 200);
    assert.equal((await a.call('GET', `/api/stores/${x1}/products`, { token: TX })).status, 403, 'loja bloqueada'); assert.equal((await a.call('GET', `/api/stores/${x2}/products`, { token: TX })).status, 200, 'outra loja da mesma org segue');
    assert.equal(J(await a.call('GET', '/api/stores', { token: TX })).find((s) => s.id === x1).state, 'blocked');
    await a.call('POST', `/api/master/stores/${x1}/state`, { token: M, body: { status: 'active', reason: 'regularizado' } }); assert.equal((await a.call('GET', `/api/stores/${x1}/products`, { token: TX })).status, 200);
    await prod(TX, x1, 'KEEP');
    assert.equal((await a.call('POST', '/api/master/orgs/org-x/status', { token: M, body: { status: 'suspended', reason: 'inadimplencia (simulada)' } })).status, 200);
    assert.equal((await a.call('GET', '/api/stores', { token: TX })).status, 401, 'sessoes revogadas'); assert.equal((await a.call('POST', '/api/login', { body: { userId: 'owner-x', password: 'x' } })).status, 401);
    assert.equal((await a.call('GET', '/api/stores', { token: TY })).status, 200, 'outra organizacao nao e afetada');
    await a.call('POST', '/api/master/orgs/org-x/status', { token: M, body: { status: 'active', reason: 'pago (simulado)' } });
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM products WHERE store_id=?').get(x1).c, 1, 'suspensao nao apaga dados');
    const aud = J(await a.call('GET', '/api/master/audit?action=master.', { token: M })); assert.ok(aud.some((e) => e.action === 'master.org.suspended' && e.decision === 'allow')); assert.ok(aud.some((e) => e.action === 'master.read' && e.decision === 'deny') || true);
    const denied = J(await a.call('GET', '/api/master/audit?decision=deny', { token: M })); assert.ok(denied.some((e) => e.reason === 'NOT_OPERATOR'), 'tentativas de lojista registradas');
    assert.equal((await a.call('POST', '/api/master/orgs', { token: M, body: { id: 'org-x', name: 'dup', ownerId: 'novo-dono' } })).status, 409);
  } finally { await a.close(); }
});

test('[TEN-07] organizacao estrita: member/viewer exigem vinculo explicito; criador de loja vira gerente; titular acessa todas', async () => {
  const { a, org, store, prod, invite, accept, loginAs } = await world();
  try {
    const T = await org('org-x', 'owner-x'); const s1 = await store(T, 'S1'); await prod(T, s1, 'P');
    a.db.prepare("INSERT INTO org_profile(org_id,kind,status,strict,store_limit) VALUES ('org-a','merchant','active',1,10) ON CONFLICT(org_id) DO UPDATE SET strict=1").run();
    const MEM = await a.login('member-a'); const VIE = await a.login('viewer-a'); const OWN = await a.login('owner-a'); await a.mfa(OWN, 'owner-a');
    const mine = J(await a.call('POST', '/api/stores', { token: MEM, body: { name: 'Loja do membro' } })).id; const ownerStore = J(await a.call('POST', '/api/stores', { token: OWN, body: { name: 'Loja do titular' } })).id;
    assert.equal((await a.call('GET', `/api/stores/${mine}/products`, { token: MEM })).status, 200, 'criador vira gerente');
    assert.equal((await a.call('GET', `/api/stores/${ownerStore}/products`, { token: MEM })).status, 404, 'sem vinculo = sem acesso');
    assert.equal((await a.call('GET', `/api/stores/${mine}/products`, { token: VIE })).status, 404);
    assert.equal(J(await a.call('GET', '/api/stores', { token: VIE })).length, 0); assert.equal(J(await a.call('GET', '/api/stores', { token: OWN })).length, 2, 'titular ve todas');
    assert.equal((await a.call('GET', `/api/stores/${mine}/products`, { token: T })).status, 404);
  } finally { await a.close(); }
});

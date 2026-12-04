import test from 'node:test';
import assert from 'node:assert/strict';
import { J } from './world.js';
import { seed } from './pend-helper.js';
import { LIMITS, PLANS } from '../src/entitlements.js';
import { MODALITIES } from '../src/mod/modalities.js';

const accept = async (a, T, sid, userId) => { const inv = J(await a.call('POST', '/api/tenancy/invites', { token: T, body: { storeIds: [sid], profile: 'employee', label: userId } })); return a.call('POST', '/api/invites/accept', { body: { token: inv.token, userId, password: 'Senha!Forte123' } }); };

test('[LIM-31] limite de usuarios incluindo o dono (1/3/5/15/30/ilimitado), reativacao tambem conta, assento adicional so pela operadora com motivo, auditoria', async () => {
  assert.deepEqual(PLANS.map((p) => LIMITS.users[p]), [1, 3, 5, 15, 30, Infinity]);
  const { a, T, sid, call } = await seed('essential'); // limite 3 = dono + 2
  try {
    assert.equal((await accept(a, T, sid, 'func-um')).status, 201); assert.equal((await accept(a, T, sid, 'func-dois')).status, 201);
    const blocked = await accept(a, T, sid, 'func-tres'); assert.equal(blocked.status, 422, blocked.text); const info = J(await call('GET', 'seats')); assert.equal(info.used, 3); assert.equal(info.limit, 3); assert.equal(info.includesOwner, true);
    assert.equal(a.db.prepare("SELECT COUNT(*) n FROM users WHERE id='func-tres'").get().n, 0, 'usuario nao e criado acima do limite');
    // suspender libera assento; reativar acima do limite e bloqueado
    assert.equal((await call('POST', 'members/func-um', { status: 'suspended' })).status < 300, true); assert.equal((await accept(a, T, sid, 'func-tres')).status, 201);
    assert.equal((await call('POST', 'members/func-um', { status: 'active' })).status, 422, 'reativar excede o limite');
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='quota.users' AND decision='deny'").get(), 'recusa auditada');
    // lojista nao concede assentos
    assert.equal((await a.call('POST', `/api/master/stores/${sid}/seats`, { token: T, body: { extra: 2, note: 'pedido do lojista' } })).status, 403);
  } finally { await a.close(); }
});

test('[LIM-31] assento adicional concedido pela operadora aumenta o limite (sem preco)', async () => {
  const { a, M, T, sid, call } = await seed('essential');
  try {
    assert.equal((await accept(a, T, sid, 'usr1')).status, 201); assert.equal((await accept(a, T, sid, 'usr2')).status, 201); assert.equal((await accept(a, T, sid, 'usr3')).status, 422);
    await a.mfa(M, 'master'); assert.equal((await a.call('POST', `/api/master/stores/${sid}/seats`, { token: M, body: { extra: 1, note: 'x' } })).status, 400, 'motivo curto recusado');
    const g = await a.call('POST', `/api/master/stores/${sid}/seats`, { token: M, body: { extra: 1, note: 'acordo comercial aprovado pelo proprietario' } }); assert.equal(g.status, 200, g.text); assert.equal(g.json.limit, 4);
    assert.equal((await accept(a, T, sid, 'usr3')).status, 201); assert.equal(J(await call('GET', 'seats')).limit, 4);
    assert.equal((await a.call('POST', `/api/master/stores/${sid}/seats`, { token: M, body: { extra: 0, note: 'reduzir abaixo do uso atual' } })).status, 409, 'nao reduz abaixo do uso');
  } finally { await a.close(); }
});

test('[LIM-32] limite de produtos por plano; variantes e midia nao contam como produtos; excedente recusado e auditado', async () => {
  assert.deepEqual(PLANS.map((p) => LIMITS.products[p]), [100, 500, 2000, 10000, 50000, Infinity]);
  const { a, call, P, sid } = await seed('free');
  try {
    const ins = a.db.prepare("INSERT INTO products(id,store_id,sku,title,description,seo_title,category,price_cents,status,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)");
    for (let i = 0; i < 99; i += 1) ins.run(`prd_x${i}`, sid, `X${i}`, `T${i}`, '', '', '', 100, 'draft', new Date().toISOString());
    assert.equal((await P('NOVE99')).status, 201); // 100o produto: ainda dentro
    const over = await P('CEM101'); assert.equal(over.status, 422, over.text); assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='quota.products' AND decision='deny'").get());
    // variantes e midia nao consomem a cota de produtos
    const vs = await call('POST', 'products/' + J(await call('GET', 'products')).find((p) => p.sku === 'NOVE99').id + '/media', { url: 'https://x.io/a.png', alt: 'a' }); assert.ok(vs.status < 500);
    assert.equal(a.db.prepare('SELECT COUNT(*) n FROM products').get().n, 100);
    const upd = await call('PUT', 'products/' + J(await call('GET', 'products')).find((p) => p.sku === 'NOVE99').id, { sku: 'NOVE99', title: 'Editado', priceCents: 6000, status: 'active', variants: [{ sku: 'NOVE99-A', option: 'A', priceCents: 6000, stock: 1 }, { sku: 'NOVE99-B', option: 'B', priceCents: 6000, stock: 1 }, { sku: 'NOVE99-C', option: 'C', priceCents: 6000, stock: 1 }] }); assert.ok(upd.status < 300, upd.text);
    assert.equal(J(await call('GET', 'usage')).items.find((x) => x.resource === 'products').percent, 100);
  } finally { await a.close(); }
});

test('[LIM-10] cadastro gratuito: loja nasce no plano Free e em sandbox; plano superior so por operadora; sem trial pago; reativacao preserva dados', async () => {
  const { a, M, T, sid, call, P, buy } = await seed('free');
  try {
    const st = J(await a.call('POST', '/api/stores', { token: T, body: { name: 'Nova Loja Gratis' } })); assert.equal(st.plan, 'free'); assert.equal(st.environment, 'sandbox');
    await P('G1'); assert.equal((await buy([{ sku: 'G1-A', qty: 1 }])).cf.status < 300, true);
    // todo ambiente e de teste (sandbox/testing/staging): nao ha producao nem cobranca; a troca de plano do titular e simulacao de direitos, auditada, e exige MFA
    assert.equal((await a.call('POST', '/api/stores', { token: T, body: { name: 'x', environment: 'producao' } })).status, 400, 'sem ambiente de producao');
    assert.equal((await a.call('POST', `/api/stores/${sid}/plan`, { token: undefined, body: { plan: 'business' } })).status, 401);
    const sim = await a.call('POST', `/api/stores/${sid}/plan`, { token: T, body: { plan: 'essential' } }); assert.equal(sim.status, 403); assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='commerce.plan.set' AND decision='deny'").get(), 'tentativa auditada'); assert.equal(a.db.prepare('SELECT plan FROM stores WHERE id=?').get(sid).plan, 'free');
    assert.equal(a.db.prepare("SELECT COUNT(*) n FROM payment_attempts WHERE method='plan'").get().n, 0, 'nenhuma cobranca de plano existe');
    assert.equal((await a.call('POST', `/api/master/stores/${sid}/plan`, { token: T, body: { plan: 'business', reason: 'x' } })).status, 403, 'rota da operadora e negada ao lojista');
    // nao existe rota publica de demo sem cadastro
    for (const path of ['/api/demo', '/api/public/demo', '/api/public/trial']) assert.ok([401, 404].includes((await a.call('GET', path)).status), path);
    // suspensao e reativacao preservam os dados da loja
    const before = a.db.prepare('SELECT COUNT(*) n FROM products WHERE store_id=?').get(sid).n; const ord = a.db.prepare('SELECT COUNT(*) n FROM orders WHERE store_id=?').get(sid).n;
    const sus = await a.call('POST', `/api/master/stores/${sid}/state`, { token: M, body: { status: 'blocked', reason: 'teste de suspensao' } }); const rea = await a.call('POST', `/api/master/stores/${sid}/state`, { token: M, body: { status: 'active', reason: 'reativacao de teste' } });
    assert.ok(sus.status < 300 && rea.status < 300, `${sus.text} ${rea.text}`); assert.equal(a.db.prepare('SELECT COUNT(*) n FROM products WHERE store_id=?').get(sid).n, before); assert.equal(a.db.prepare('SELECT COUNT(*) n FROM orders WHERE store_id=?').get(sid).n, ord);
  } finally { await a.close(); }
});

test('[LIM-04] modalidades configuraveis conferidas contra Q05: todas listadas, estado real, so declaravel o implementado/parcial', async () => {
  const { a, call } = await seed('free');
  try {
    const need = ['b2c', 'd2c', 'b2b', 'marketplace_proprio', 'dropshipping_nacional', 'dropshipping_internacional', 'fisicos', 'digitais', 'servicos', 'assinaturas', 'pdv', 'omnichannel', 'internacional', 'encomendas', 'orcamentos'];
    assert.deepEqual(MODALITIES.map((m) => m.id).sort(), [...need].sort(), 'sem omissoes contra Q05'); for (const m of MODALITIES) { assert.ok(['implemented', 'partial', 'decision', 'blocked', 'out'].includes(m.state)); assert.ok(m.evidence.length > 15); }
    const v = J(await call('GET', 'modalities')); assert.equal(v.source, 'Q05'); assert.equal(v.modalities.find((m) => m.id === 'servicos').declarable, false);
    const ok = await call('PUT', 'modalities', { declared: ['b2c', 'fisicos', 'b2b'] }); assert.equal(ok.status, 200, ok.text); assert.deepEqual(ok.json.modalities.filter((m) => m.declared).map((m) => m.id).sort(), ['b2b', 'b2c', 'fisicos']);
    for (const id of ['marketplace_proprio', 'assinaturas', 'internacional', 'pdv', 'servicos']) assert.equal((await call('PUT', 'modalities', { declared: [id] })).status, 409, id); assert.equal((await call('PUT', 'modalities', { declared: ['inventada'] })).status, 400);
    assert.deepEqual(J(await call('GET', 'modalities')).modalities.filter((m) => m.declared).map((m) => m.id).sort(), ['b2b', 'b2c', 'fisicos'], 'declaracao invalida nao altera o estado');
  } finally { await a.close(); }
});

test('[LIM-22] gateways e transportadoras externos: limite 0/0/5/10/20/30 e 0/0/5/10/20/ilimitado; Pay/fixture/manual fora da contagem; excedente negado e auditado', async () => {
  assert.deepEqual(PLANS.map((p) => LIMITS.externalGateways[p]), [0, 0, 5, 10, 20, 30]); assert.deepEqual(PLANS.map((p) => LIMITS.externalCarriers[p]), [0, 0, 5, 10, 20, Infinity]);
  const { a, call } = await seed('free');
  try {
    assert.equal((await call('POST', 'payments/providers', { name: 'Fixture A', kind: 'fixture' })).status, 201, 'fixture/Tentacle Pay fora da contagem'); assert.equal((await call('POST', 'payments/providers', { name: 'PSP Externo', kind: 'external' })).status, 422, 'Free: 0 externos');
    assert.equal((await call('POST', 'shipping/carriers', { name: 'Manual', kind: 'manual' })).status, 201); assert.equal((await call('POST', 'shipping/carriers', { name: 'Transp Externa', kind: 'external' })).status, 422);
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='quota.externalGateways' AND decision='deny'").get()); assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='quota.externalCarriers' AND decision='deny'").get());
  } finally { await a.close(); }
  const p = await seed('plus'); // limite 5
  try {
    for (let i = 0; i < 5; i += 1) assert.equal((await p.call('POST', 'payments/providers', { name: `PSP ${i}`, kind: 'external' })).status, 201, `externo ${i}`);
    assert.equal((await p.call('POST', 'payments/providers', { name: 'PSP 6', kind: 'external' })).status, 422, 'sexto excede'); assert.equal((await p.call('POST', 'payments/providers', { name: 'Fixture B', kind: 'fixture' })).status, 201, 'fixture continua livre');
    const ext = J(await p.call('GET', 'payments/providers')); assert.ok((ext.items ?? ext).filter((x) => x.kind === 'external').every((x) => /blocked/.test(x.status)), 'conector nao homologado fica bloqueado (sem credenciais)');
  } finally { await p.a.close(); }
});

test('[LIM-33] pedidos por mes por plano: excedente negado, replay idempotente nao consome duas vezes', async () => {
  assert.deepEqual(PLANS.map((p) => LIMITS.ordersPerMonth[p]), [100, 500, 2000, 10000, 50000, Infinity]);
  const { a, call, P, buy, sid } = await seed('free');
  try {
    await P('O1'); const ins = a.db.prepare("INSERT INTO orders(id,store_id,idem_key,status,total_cents,items,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)"); const now = new Date().toISOString();
    for (let i = 0; i < 98; i += 1) ins.run(`ord_x${i}`, sid, `k${i}`, 'paid', 100, '[]', 'x', now, now);
    const key = 'idem-fixa-1'; const first = await buy([{ sku: 'O1-A', qty: 1 }], { key }); assert.equal(first.cf.status < 300, true, first.cf.text); // 99o pedido
    const replay = await buy([{ sku: 'O1-A', qty: 1 }], { key }); void replay; const count = a.db.prepare('SELECT COUNT(*) n FROM orders WHERE store_id=?').get(sid).n; assert.equal(count, 99, 'replay nao cria outro pedido');
    assert.equal((await buy([{ sku: 'O1-A', qty: 1 }])).cf.status < 300, true); // 100o
    const over = await buy([{ sku: 'O1-A', qty: 1 }]); assert.equal(over.cf.status, 422, over.cf.text); assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='quota.ordersPerMonth' AND decision='deny'").get());
  } finally { await a.close(); }
});

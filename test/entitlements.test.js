import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { PLANS, LIMITS, CAPS } from '../src/entitlements.js';

const J = (r) => r.json;
async function setup() {
  const a = await bootApi();
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), other: await a.login('owner-b') };
  await a.mfa(T.owner, 'owner-a');
  return { a, T };
}

test('[ENT-01] exatamente seis planos e limites literais da R02 (Q31-Q34, Q22/23)', () => {
  assert.deepEqual(PLANS, ['free', 'essential', 'plus', 'business', 'corporate', 'enterprise']);
  assert.deepEqual(Object.values(LIMITS.products), [100, 500, 2000, 10000, 50000, Infinity]);
  assert.deepEqual(Object.values(LIMITS.users), [1, 3, 5, 15, 30, Infinity]);
  assert.deepEqual(Object.values(LIMITS.externalGateways), [0, 0, 5, 10, 20, 30]);
  assert.deepEqual(Object.values(LIMITS.aiCredits), [50, 200, 500, 1500, 5000, 15000]);
  for (const c of ['visual.full', 'code.css', 'code.html', 'components.custom']) assert.ok(Object.values(CAPS[c]).every((v) => v === false), `${c} segue negado ate decisao do proprietario`);
});

test('[ENT-02] plano aplicado no backend: cota de produtos, plano muda so com MFA do dono, Master sem limite comercial', async () => {
  const { a, T } = await setup();
  try {
    const sid = J(await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Loja Free', plan: 'free' } })).id;
    const mk = (i) => a.call('POST', `/api/stores/${sid}/products`, { token: T.member, body: { sku: `P${i}`, title: `Produto ${i}`, priceCents: 100 } });
    const rows = Array.from({ length: 100 }, (_, i) => ({ sku: `P${i}`, title: `Produto ${i}`, priceCents: 100 }));
    const imp = J(await a.call('POST', `/api/stores/${sid}/products/import`, { token: T.member, body: { rows } }));
    assert.equal(imp.tally?.created ?? imp.created, 100);
    const over = await mk(101); assert.equal(over.status, 422); assert.equal(over.json.error.code, 'QUOTA_EXCEEDED');
    // membro nao muda plano; dono com MFA muda
    assert.equal((await a.call('POST', `/api/stores/${sid}/plan`, { token: T.member, body: { plan: 'essential' } })).status, 403);
    assert.equal((await a.call('POST', `/api/stores/${sid}/plan`, { token: T.owner, body: { plan: 'setimo' } })).status, 400);
    assert.equal((await a.call('POST', `/api/stores/${sid}/plan`, { token: T.owner, body: { plan: 'essential' } })).status, 200);
    assert.equal((await mk(101)).status, 201, 'Essential comporta 500 produtos');
    const ent = J(await a.call('GET', `/api/stores/${sid}/entitlements`, { token: T.member }));
    assert.equal(ent.plan, 'essential'); assert.equal(ent.capabilities['api.products'].allowed, true); assert.equal(ent.capabilities['code.html'].allowed, false); assert.equal(ent.limits.products, 500);
    // Master: sem plano, sem limite comercial, e nao e um setimo plano
    const m = await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Projeto Master', master: true } });
    assert.equal(m.status, 201); assert.equal(m.json.plan, null); assert.equal(m.json.master, true);
    const me = J(await a.call('GET', `/api/stores/${m.json.id}/entitlements`, { token: T.member })); assert.equal(me.limits.products, 'ilimitado'); assert.equal(me.capabilities['code.html'].allowed, true);
    assert.equal((await a.call('POST', `/api/stores/${m.json.id}/plan`, { token: T.owner, body: { plan: 'free' } })).status, 400, 'Master nao recebe plano');
    assert.equal((await a.call('GET', `/api/stores/${sid}/entitlements`, { token: T.other })).status, 404);
  } finally { await a.close(); }
});

test('[ENT-03] edicao de codigo no construtor depende do plano da loja e e barrada no servidor; Master pode', async () => {
  const { a, T } = await setup();
  try {
    const sid = J(await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Loja Plus', plan: 'plus' } })).id;
    const mid = J(await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Master X', master: true } })).id;
    const b1 = J(await a.call('POST', '/api/builds', { token: T.member, body: { kind: 'store', name: 'Tema da Plus', storeId: sid } })).id;
    const b2 = J(await a.call('POST', '/api/builds', { token: T.member, body: { kind: 'store', name: 'Tema Master', storeId: mid } })).id;
    const body = (mode) => ({ name: 'v', html: '<h1>x</h1>', css: '', mode, seo: { title: 't', description: 'd' } });
    assert.equal((await a.call('POST', `/api/builds/${b1}/versions`, { token: T.member, body: body('visual') })).status, 201);
    const denied = await a.call('POST', `/api/builds/${b1}/versions`, { token: T.member, body: body('code') });
    assert.equal(denied.status, 403); assert.equal(denied.json.error.code, 'PLAN_LIMIT');
    assert.equal((await a.call('POST', `/api/builds/${b2}/versions`, { token: T.member, body: body('code') })).status, 201);
  } finally { await a.close(); }
});

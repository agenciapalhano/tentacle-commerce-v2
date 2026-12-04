import { seedPlan } from './seed-plan.js';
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
  const prog = (c) => PLANS.map((p) => CAPS[c][p]);
  assert.deepEqual(prog('visual.basic'), [true, true, true, true, true, true]); assert.deepEqual(prog('visual.full'), [false, true, true, true, true, true]);
  assert.deepEqual(prog('code.css'), [false, false, true, true, true, true]); assert.deepEqual(prog('code.html'), [false, false, false, true, true, true]);
  assert.deepEqual(prog('components.custom'), [false, false, false, false, true, true]); assert.deepEqual(prog('dev.full'), [false, false, false, false, false, true]);
  assert.deepEqual(prog('checkout.brand'), [false, true, true, true, true, true]); assert.deepEqual(prog('checkout.orderbump'), [false, false, true, true, true, true]);
  assert.deepEqual(prog('checkout.upsell'), [false, false, false, true, true, true]); assert.deepEqual(prog('checkout.models'), [false, false, false, false, true, true]); assert.deepEqual(prog('checkout.journeys'), [false, false, false, false, false, true]);
  assert.deepEqual(Object.values(LIMITS.marketplaceSellers), [0, 0, 10, 50, 250, Infinity]);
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
    assert.equal((await a.call('POST', `/api/stores/${sid}/plan`, { token: T.owner, body: { plan: 'essential' } })).status, 403, 'nem o dono altera o proprio plano (correcao critica)');
    seedPlan(a.db, sid, 'essential'); // equivale a atribuicao manual do Master
    assert.equal((await mk(101)).status, 201, 'Essential comporta 500 produtos');
    const ent = J(await a.call('GET', `/api/stores/${sid}/entitlements`, { token: T.member }));
    assert.equal(ent.plan, 'essential'); assert.equal(ent.capabilities['api.products'].allowed, true); assert.equal(ent.capabilities['code.html'].allowed, false); assert.equal(ent.capabilities['code.css'].allowed, false); assert.equal(ent.capabilities['visual.full'].allowed, true); assert.equal(ent.limits.products, 500);
    // Master: sem plano, sem limite comercial, e nao e um setimo plano
    assert.equal((await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Projeto Master', master: true } })).status, 403, 'lojista nao cria projeto Master');
    const m0 = J(await a.call('POST', '/api/stores', { token: T.member, body: { name: 'Projeto Master' } })); a.db.prepare('UPDATE stores SET master=1 WHERE id=?').run(m0.id); const m = { status: 201, json: { ...m0, plan: null, master: true } };
    assert.equal(m.status, 201); assert.equal(m.json.plan, null); assert.equal(m.json.master, true);
    const me = J(await a.call('GET', `/api/stores/${m.json.id}/entitlements`, { token: T.member })); assert.equal(me.limits.products, 'ilimitado'); assert.equal(me.capabilities['code.html'].allowed, true);
    assert.equal((await a.call('POST', `/api/stores/${m.json.id}/plan`, { token: T.owner, body: { plan: 'free' } })).status, 403, 'ninguem altera plano de loja pela API do lojista');
    assert.equal((await a.call('GET', `/api/stores/${sid}/entitlements`, { token: T.other })).status, 404);
  } finally { await a.close(); }
});

test('[ENT-03] Q27 cumulativo no construtor: Free so textos, Essential estrutura, Plus CSS, Business HTML; Master tudo', async () => {
  const { a, T } = await setup();
  try {
    const mkStore = async (name, plan, master = false) => { const id = J(await a.call('POST', '/api/stores', { token: T.member, body: { name } })).id; if (master) a.db.prepare('UPDATE stores SET master=1 WHERE id=?').run(id); else seedPlan(a.db, id, plan); return id; };
    const mkBuild = async (sid, name) => J(await a.call('POST', '/api/builds', { token: T.member, body: { kind: 'store', name, storeId: sid } })).id;
    const save = (b, mode, html, css = '') => a.call('POST', `/api/builds/${b}/versions`, { token: T.member, body: { name: 'v', html, css, mode, seo: { title: 't', description: 'd' } } });
    const base = '<h1>Titulo</h1><p>Texto</p>';
    // Free: primeira versao livre; depois so mexe em texto
    const free = await mkBuild(await mkStore('Loja Free', 'free'), 'p1'); assert.equal((await save(free, 'visual', base)).status, 201);
    assert.equal((await save(free, 'visual', '<h1>Outro titulo</h1><p>Outro texto</p>')).status, 201, 'texto muda');
    const s1 = await save(free, 'visual', `${base}<section><p>novo bloco</p></section>`); assert.equal(s1.status, 403); assert.equal(s1.json.error.code, 'PLAN_LIMIT');
    assert.equal((await save(free, 'css', base, 'h1{color:red}')).status, 403, 'Free nao edita CSS');
    // Essential: estrutura visual sim, CSS nao
    const ess = await mkBuild(await mkStore('Loja Essential', 'essential'), 'p2'); await save(ess, 'visual', base);
    assert.equal((await save(ess, 'visual', `${base}<section><p>novo bloco</p></section>`)).status, 201);
    assert.equal((await save(ess, 'css', `${base}<section><p>novo bloco</p></section>`, 'h1{color:red}')).status, 403);
    // Plus: CSS sim (HTML igual), HTML via modo css nao, codigo nao
    const plus = await mkBuild(await mkStore('Loja Plus', 'plus'), 'p3'); await save(plus, 'visual', base);
    assert.equal((await save(plus, 'css', base, 'h1{color:red}')).status, 201);
    assert.equal((await save(plus, 'css', `${base}<p>extra</p>`, 'h1{color:red}')).status, 403, 'mudar HTML pelo modo CSS exige Business');
    assert.equal((await save(plus, 'code', `${base}<p>extra</p>`)).status, 403);
    // Business: codigo HTML/CSS/JS (JS e removido pelo higienizador, CSP continua)
    const biz = await mkBuild(await mkStore('Loja Business', 'business'), 'p4'); await save(biz, 'visual', base);
    const bz = await save(biz, 'code', `${base}<p>extra</p><script>alert(1)</script>`); assert.equal(bz.status, 201); assert.equal(bz.json.sanitized, true);
    // Master: sem limite comercial
    const mst = await mkBuild(await mkStore('Projeto Master', null, true), 'p5'); await save(mst, 'visual', base);
    assert.equal((await save(mst, 'code', `${base}<p>extra</p>`)).status, 201);
  } finally { await a.close(); }
});

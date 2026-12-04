import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { createUser } from './identity-shim.js';
import { registerOperatorOrg } from '../src/master.js';
import { seedPlan } from './seed-plan.js';

export const J = (r) => r.json;
export const PW = 'Senha!Forte123';
export async function world() {
  const a = await bootApi();
  registerOperatorOrg(a.db, { id: 'op', name: 'Operadora' });
  a.users.master = { ...createUser(a.db, { id: 'master', orgId: 'op', kind: 'human', roles: ['owner'], projects: '*', password: a.pw, synthetic: true }), orgId: 'op' };
  const M = await a.login('master'); await a.mfa(M, 'master');
  const org = async (id, owner) => {
    const r = await a.call('POST', '/api/master/orgs', { token: M, body: { id, name: `Org ${id}`, ownerId: owner } }); assert.equal(r.status, 201, r.text);
    a.users[owner] = { totpSecret: r.json.owner.totpSecret };
    const t = J(await a.call('POST', '/api/login', { body: { userId: owner, password: r.json.owner.temporaryPassword } })).token; await a.mfa(t, owner); return t;
  };
  const store = async (t, name, plan = 'free') => { const id = J(await a.call('POST', '/api/stores', { token: t, body: { name, environment: 'sandbox' } })).id; if (plan !== 'free') seedPlan(a.db, id, plan); return id; };
  const prod = (t, sid, sku) => a.call('POST', `/api/stores/${sid}/products`, { token: t, body: { sku, title: `Item ${sku}`, priceCents: 1000, variants: [{ sku: `${sku}-A`, option: 'A', priceCents: 1000, stock: 5 }] } });
  const invite = async (t, storeIds, profile = 'employee', label = '') => J(await a.call('POST', '/api/tenancy/invites', { token: t, body: { storeIds, profile, label } }));
  const accept = async (inv, userId) => { const r = await a.call('POST', '/api/invites/accept', { body: { token: inv.token, userId, password: PW } }); if (r.status === 201) a.users[userId] = { totpSecret: r.json.totpSecret }; return r; };
  const loginAs = async (userId) => J(await a.call('POST', '/api/login', { body: { userId, password: PW } })).token;
  return { a, M, org, store, prod, invite, accept, loginAs };
}


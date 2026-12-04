import crypto from 'node:crypto';
import { world, J } from './world.js';
import { seedPlan } from './seed-plan.js';

export const HASH = 'a'.repeat(64);
export async function seed(plan = 'business') {
  const w = await world(); const { a, org } = w; const T = await org('org-p', 'owner-p');
  const sid = J(await a.call('POST', '/api/stores', { token: T, body: { name: 'Loja P', environment: 'sandbox' } })).id; if (plan !== 'free') seedPlan(a.db, sid, plan);
  const P = (sku, extra = {}) => a.call('POST', `/api/stores/${sid}/products`, { token: T, body: { sku, title: `Item ${sku}`, priceCents: 5000, status: 'active', variants: [{ sku: `${sku}-A`, option: 'A', priceCents: 5000, stock: 20 }], ...extra } });
  const call = (m, path, body, headers) => a.call(m, `/api/stores/${sid}/${path}`, { token: T, body, headers });
  await call('PUT', 'site', { slug: 'loja-p', title: 'Loja P', previewEnabled: true });
  const buy = async (items, { method = 'card', quoteBody = {}, customer = { email: 'cli@x.com', name: 'Cli' }, key = crypto.randomUUID(), confirmBody = {} } = {}) => {
    const s = J(await call('POST', 'checkout/sessions', { items, customer })); const q = J(await call('POST', `checkout/sessions/${s.id}/quote`, { cep: '01310100', shippingId: 'pac-fixture', method: method === 'pix' ? 'pix' : null, ...quoteBody }));
    const cf = await call('POST', `checkout/sessions/${s.id}/confirm`, { quoteId: q.quoteId, method, ...(method === 'card' ? { token: 'tok_ok' } : {}), ...confirmBody }, { 'Idempotency-Key': key }); return { s, q, cf, at: cf.json };
  };
  const sess = async (id) => J(await call('GET', `checkout/sessions/${id}`));
  return { ...w, T, sid, P, call, buy, sess };
}


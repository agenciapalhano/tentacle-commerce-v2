import test from 'node:test';
import assert from 'node:assert/strict';
import { J } from './world.js';
import { seed } from './pend-helper.js';
import { windowOf } from '../src/mod/dashboard.js';

test('[NAV-01] dashboard por periodo (Brasilia): janelas, vendas, ticket, conversao, aprovacao por metodo, receita por hora, atalhos, guia dispensavel; sem dados inventados', async () => {
  const { a, call, P, buy } = await seed();
  try {
    // janelas deterministicas: 2026-12-04T15:00Z = 12:00 em Brasilia
    const now = Date.parse('2026-12-04T15:00:00Z'); const t = windowOf('today', now); assert.equal(new Date(t.from).toISOString(), '2026-12-04T03:00:00.000Z'); const y = windowOf('yesterday', now); assert.equal(y.to, t.from); assert.equal(windowOf('week', now).from, t.from - 6 * 86_400_000); assert.equal(new Date(windowOf('month', now).from).toISOString(), '2026-12-01T03:00:00.000Z'); assert.equal(new Date(windowOf('year', now).from).toISOString(), '2026-01-01T03:00:00.000Z'); assert.equal(windowOf('all', now).from, 0);
    const empty = J(await call('GET', 'dashboard?period=today')); assert.equal(empty.totals.salesCents, 0); assert.equal(empty.summary.conversion, null, 'sem sessoes nao ha conversao'); assert.equal(empty.approval.pix.rate, null); assert.equal(empty.hourly.points.length, 24);
    await P('D1'); await buy([{ sku: 'D1-A', qty: 2 }]); await buy([{ sku: 'D1-A', qty: 1 }]);
    await a.call('POST', '/api/public/shop/loja-p/events', { body: { type: 'page_view', sessionId: 's1' } }); await a.call('POST', '/api/public/shop/loja-p/events', { body: { type: 'page_view', sessionId: 's2' } });
    const d = J(await call('GET', 'dashboard?period=all')); assert.equal(d.summary.approved, 2); assert.ok(d.totals.salesCents > 0); assert.equal(d.summary.ticketCents, Math.round(d.totals.salesCents / 2)); assert.equal(d.summary.sessions, 2); assert.equal(d.summary.conversion, 100); assert.equal(d.activeSessions, 2); assert.equal(d.approval.card.rate, 100); assert.equal(d.recent.length, 2);
    assert.equal(d.hourly.points.reduce((x, p) => x + p.revenueCents, 0), d.totals.salesCents); assert.equal(d.quick.toShip.count, 2); assert.equal(d.totals.reportLink, '/loja/mkt-Relatórios'); assert.ok(d.news.length >= 3);
    assert.equal(J(await call('GET', 'dashboard?period=yesterday')).totals.salesCents, 0, 'ontem nao inclui hoje'); assert.equal((await call('GET', 'dashboard?period=decada')).status, 400);
    // recusa reduz taxa de aprovacao do cartao
    const s = J(await call('POST', 'checkout/sessions', { items: [{ sku: 'D1-A', qty: 1 }], customer: { email: 'z@x.com', name: 'Z' } })); const q = J(await call('POST', `checkout/sessions/${s.id}/quote`, { cep: '01310100', shippingId: 'pac-fixture' })); await call('POST', `checkout/sessions/${s.id}/confirm`, { quoteId: q.quoteId, method: 'card', token: 'tok_decline' }, { 'Idempotency-Key': 'dash-1' });
    assert.equal(J(await call('GET', 'dashboard?period=all')).approval.card.rate, 66.7); assert.equal(J(await call('GET', 'dashboard?period=all')).quick.abandoned.count, 0, 'sessao recente nao e abandonada');
    // guia inicial dispensavel por usuario
    assert.equal(d.guide.show, true); assert.equal((await call('POST', 'dashboard/guide/dismiss', {})).status < 300, true); assert.equal(J(await call('GET', 'dashboard')).guide.show, false); await call('POST', 'dashboard/guide/restore', {}); assert.equal(J(await call('GET', 'dashboard')).guide.show, true);
  } finally { await a.close(); }
});

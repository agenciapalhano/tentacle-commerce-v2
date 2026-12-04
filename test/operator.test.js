import test from 'node:test';
import assert from 'node:assert/strict';
import { world, J } from './world.js';

async function seed() {
  const w = await world(); const { a, org, store, prod } = w; const TA = await org('org-o', 'owner-o'); const s1 = await store(TA, 'Loja O1'); await prod(TA, s1, 'O1'); await a.mfa(TA, 'owner-o');
  const M = (m, p, body) => a.call(m, `/api/master/${p}`, { token: w.M, body }); const O = (m, p, body, T = TA) => a.call(m, `/api/stores/${s1}/${p}`, { token: T, body });
  return { ...w, TA, s1, M, O };
}

test('[ADM-05] planos, precos so apos decisao do proprietario, faturamento simulado, inadimplencia, suspensao e reativacao sem apagar dados', async () => {
  const { a, TA, s1, M, O } = await seed();
  try {
    const pl = J(await M('GET', 'plans')); assert.equal(pl.plans.length, 6); assert.match(JSON.stringify(pl.plans[0].price), /pendente/);
    assert.equal((await a.call('GET', '/api/master/plans', { token: TA })).status, 403, 'lojista nao ve o Master');
    // sem preco aprovado nao fatura
    let run = J(await M('POST', 'billing/run', { period: '2026-01' })); assert.equal(run.created, 0); assert.ok(run.skippedNoPrice.includes(s1)); assert.equal(run.realCharge, false);
    const d = J(await M('POST', 'plans/free/prices', { monthlyCents: 4900 })); assert.equal((await M('POST', `plans/prices/${d.id}/approve`, { ownerDecisionRef: 'x' })).status, 400); assert.equal((await M('POST', `plans/prices/${d.id}/approve`, { ownerDecisionRef: 'decisao-proprietario-Q12' })).status, 201);
    run = J(await M('POST', 'billing/run', { period: '2026-01' })); assert.equal(run.created, 1); assert.equal(J(await M('POST', 'billing/run', { period: '2026-01' })).existing, 1, 'idempotente por periodo');
    const inv = J(await M('GET', 'invoices'))[0]; assert.equal(inv.amountCents, 4900); assert.equal(inv.status, 'open');
    // mudanca de plano com simulacao (uso x limite)
    const sim = J(await M('POST', `stores/${s1}/plan/simulate`, { plan: 'free' })); assert.equal(sim.allowed, true);
    assert.equal((await M('POST', `stores/${s1}/plan`, { plan: 'essential', reason: 'abc' })).status, 400); assert.equal((await M('POST', `stores/${s1}/plan`, { plan: 'essential', reason: 'upgrade solicitado pelo lojista' })).status, 201);
    await M('POST', `stores/${s1}/plan`, { plan: 'free', reason: 'voltando para free (teste)' });
    // inadimplencia: vencimento 2026-01-11; relogio do motor
    const age = (days) => a.db.prepare("UPDATE billing_invoices SET due_ms=? WHERE id=?").run(Date.now() - days * 86_400_000, inv.id);
    age(3); let dn = J(await M('POST', 'dunning/run', {})); assert.equal(dn.moved[0].to, 'past_due');
    age(8); dn = J(await M('POST', 'dunning/run', {})); assert.equal(dn.moved[0].to, 'grace'); assert.equal(J(await M('POST', 'dunning/run', {})).moved.length, 0, 'idempotente');
    age(15); dn = J(await M('POST', 'dunning/run', {})); assert.equal(dn.moved[0].to, 'suspended'); assert.equal(dn.dataPreserved, true);
    assert.equal((await O('GET', 'products')).status, 403, 'loja suspensa bloqueada');
    assert.equal((await M('POST', `invoices/${inv.id}/mark-paid`, { reference: 'PIX-123 manual' })).status, 201); assert.equal(J(await M('POST', `invoices/${inv.id}/mark-paid`, { reference: 'PIX-123 manual' })).replayed, true);
    assert.equal(J(await M('GET', 'lifecycle')).find((x) => x.storeId === s1).state, 'active'); assert.equal((await O('GET', 'products')).status, 200, 'reativada com dados preservados');
    assert.equal((await M('POST', `stores/${s1}/lifecycle`, { to: 'trial', reason: 'transicao invalida' })).status, 409);
    const fnc = J(await M('GET', 'finance')); assert.equal(fnc.mrrCents, 4900); assert.match(fnc.note, /nenhuma cobranca real/);
  } finally { await a.close(); }
});

test('[ADM-12] suporte, comunicacao simulada, governanca de IA, biblioteca de checkout, dominios simulados e privacidade (isolados por loja)', async () => {
  const { a, TA, s1, M, O, org, store } = await seed();
  try {
    const TB = await org('org-p', 'owner-p'); const b1 = await store(TB, 'Loja P'); await a.mfa(TB, 'owner-p');
    // suporte: lojista ve so seus chamados e nenhuma nota interna
    const t = J(await O('POST', 'support/tickets', { subject: 'Ajuda', body: 'preciso de ajuda' })); await M('POST', `support/tickets/${t.id}/reply`, { body: 'nota interna', internal: true }); await M('POST', `support/tickets/${t.id}/reply`, { body: 'resposta ao lojista' });
    const det = J(await O('GET', `support/tickets/${t.id}`)); assert.deepEqual(det.notes.map((n) => n.body), ['resposta ao lojista']); assert.equal((await a.call('GET', `/api/stores/${b1}/support/tickets/${t.id}`, { token: TB })).status, 404); assert.equal(J(await M('GET', 'support/tickets')).length, 1);
    // comunicacao: apenas registro simulado
    const an = J(await M('POST', 'comms/announcements', { title: 'Manutencao', body: 'x' })); assert.equal(an.realDelivery, false); assert.equal(J(await O('GET', 'announcements')).length, 1);
    // governanca de IA: chave geral, ferramenta desligada e teto
    assert.equal(J(await O('POST', 'kraken/call', { tool: 'store.readiness', input: {} })).status, 'ok');
    await M('PUT', 'ai/governance', { disabledTools: ['store.readiness'] }); assert.equal(J(await O('POST', 'kraken/call', { tool: 'store.readiness', input: {} })).status, 'refused');
    await M('PUT', 'ai/governance', { disabledTools: [], enabled: false }); assert.match(J(await O('POST', 'kraken/call', { tool: 'help.docs', input: { topic: 'frete' } })).reason, /governanca/);
    await M('PUT', 'ai/governance', { enabled: true, creditCapRatio: 0 }); assert.match(J(await O('POST', 'kraken/call', { tool: 'help.docs', input: { topic: 'frete' } })).reason, /esgotados/);
    await M('PUT', 'ai/governance', { creditCapRatio: 1 }); assert.equal((await a.call('PUT', '/api/master/ai/governance', { token: TA, body: { enabled: false } })).status, 403);
    // biblioteca de checkout: free nao tem 'checkout.models'
    const lib = J(await M('POST', 'checkout-library', { id: 'modelo-um', name: 'Modelo 1', config: { steps: 1 } })); await M('POST', `checkout-library/${lib.id}/${lib.version}/publish`, {}); const lv = J(await O('GET', 'checkout/library')); assert.equal(lv.entitled, false); assert.equal((await O('POST', 'checkout/library/modelo-um/apply', {})).status, 403);
    await M('POST', `stores/${s1}/plan`, { plan: 'corporate', reason: 'teste de biblioteca de checkout' }); assert.equal(J(await O('GET', 'checkout/library')).templates.length, 1); assert.equal(J(await O('POST', 'checkout/library/modelo-um/apply', {})).status, 'draft');
    // dominios: simulados, sem DNS real
    assert.equal((await O('POST', 'domains', { hostname: 'x.tentacle.digital' })).status, 400); const dm = J(await O('POST', 'domains', { hostname: 'loja-o.com.br' })); assert.equal(dm.status, 'pending_dns'); assert.match(dm.dns.note, /nada foi publicado/);
    assert.equal((await O('POST', 'domains', { hostname: 'loja-o.com.br' }, TB)).status, 404); assert.equal((await a.call('POST', `/api/stores/${b1}/domains`, { token: TB, body: { hostname: 'loja-o.com.br' } })).status, 409, 'hostname unico global');
    assert.equal(J(await O('POST', `domains/${dm.id}/verify`, {})).verified, false); assert.equal((await O('POST', `domains/${dm.id}/ssl`, {})).status, 409);
    a.engine.dnsResolver = async () => ({ cname: `${s1}.preview.tentacle.invalid`, txt: [dm.dns.records[1].value] }); assert.equal(J(await O('POST', `domains/${dm.id}/verify`, {})).verified, true); assert.equal(J(await O('POST', `domains/${dm.id}/ssl`, {})).ssl, 'issued_simulated'); delete a.engine.dnsResolver;
    assert.equal(J(await M('GET', 'infra')).mode, 'simulado');
    // privacidade: exportacao e apagamento por titular
    const ses = J(await O('POST', 'checkout/sessions', { body: undefined, items: [{ sku: 'O1-A', qty: 1 }], customer: { email: 'titular@x.com', name: 'Titular' } })); void ses;
    await O('POST', 'customers', { email: 'titular@x.com', name: 'Titular' });
    const rq = J(await O('POST', 'privacy/requests', { email: 'titular@x.com', kind: 'export' })); const ex = J(await O('POST', `privacy/requests/${rq.id}/fulfill`, {})); assert.equal(ex.found, true); assert.equal(ex.data.email, 'titular@x.com');
    const rq2 = J(await O('POST', 'privacy/requests', { email: 'titular@x.com', kind: 'erase' })); assert.equal(J(await O('POST', `privacy/requests/${rq2.id}/fulfill`, {})).erased, true); assert.equal((await O('POST', `privacy/requests/${rq2.id}/fulfill`, {})).status, 409);
    assert.equal(J(await O('GET', 'customers?q=titular')).items?.length ?? J(await O('GET', 'customers?q=titular')).length ?? 0, 0);
    assert.equal((await a.call('GET', `/api/stores/${s1}/privacy/requests`, { token: TB })).status, 404);
  } finally { await a.close(); }
});

test('[INT-02] conectores ERP/apps: reais bloqueados, fixture valida contrato sem rede, segredo recusado, escopos, idempotencia e isolamento', async () => {
  const { a, TA, s1, M, O, org, store } = await seed();
  try {
    const TB = await org('org-r', 'owner-r'); const b1 = await store(TB, 'Loja R'); await a.mfa(TB, 'owner-r');
    assert.equal((await O('POST', 'connectors', { connector: 'erp_fixture', scopes: ['orders.export'] })).status, 403, 'plano free sem API propria');
    await M('POST', `stores/${s1}/plan`, { plan: 'plus', reason: 'teste de conectores' });
    assert.equal((await O('POST', 'connectors', { connector: 'erp_fixture', scopes: ['orders.export'], apiKey: 'sk-123' })).status, 400, 'segredo nao aceito');
    assert.equal((await O('POST', 'connectors', { connector: 'erp_fixture', scopes: ['invoice.issue'] })).status, 400);
    const live = J(await O('POST', 'connectors', { connector: 'erp_bling', scopes: ['orders.export'], secretRef: 'vault:bling' })); assert.equal(live.status, 'blocked_no_credentials'); assert.equal((await O('POST', `connectors/${live.id}/test`, {})).status, 409); assert.equal((await O('POST', `connectors/${live.id}/export-orders`, { eventId: 'e1' })).status, 409);
    const fx = J(await O('POST', 'connectors', { connector: 'erp_fixture', scopes: ['orders.export'] })); assert.equal(J(await O('POST', `connectors/${fx.id}/test`, {})).passed, true);
    const e1 = J(await O('POST', `connectors/${fx.id}/export-orders`, { eventId: 'ev-1' })); assert.equal(e1.status, 'simulated'); assert.match(e1.report.transport, /nada foi enviado/); assert.equal(J(await O('POST', `connectors/${fx.id}/export-orders`, { eventId: 'ev-1' })).replayed, true); assert.equal(J(await O('GET', `connectors/${fx.id}/runs`)).length, 1);
    assert.equal((await a.call('GET', `/api/stores/${s1}/connectors`, { token: TB })).status, 404); assert.equal(J(await a.call('GET', `/api/stores/${b1}/connectors`, { token: TB })).length, 0);
  } finally { await a.close(); }
});

test('[ACC-05] Convide e ganhe: sem regra nao ha bonus; antifraude; qualificacao so na 1a fatura paga; carencia; pagamento manual simulado; isolamento', async () => {
  const { a, TA, s1, M, O, org, store } = await seed();
  try {
    const TB = await org('org-ref2', 'owner-ref2'); const b1 = await store(TB, 'Loja Indicada'); await a.mfa(TB, 'owner-ref2'); const B = (m, p, body) => a.call(m, `/api/stores/${b1}/${p}`, { token: TB, body });
    const me = J(await O('GET', 'referrals')); assert.match(me.code, /^[A-Z0-9]{8}$/); assert.match(JSON.stringify(me.rule), /pendente/); assert.equal(me.metrics.paidCents, 0);
    assert.equal((await M('POST', 'referrals/attribute', { code: me.code, orgId: 'org-o' })).status, 400, 'auto-indicacao'); assert.equal((await M('POST', 'referrals/attribute', { code: 'ZZZZZZZZ', orgId: 'org-ref2' })).status, 404);
    const at = J(await M('POST', 'referrals/attribute', { code: me.code, orgId: 'org-ref2' })); assert.equal(at.status, 'registered'); assert.equal((await M('POST', 'referrals/attribute', { code: me.code, orgId: 'org-ref2' })).status, 409);
    assert.equal((await M('PUT', 'referrals/rule', { active: true, bonusCents: 5000, holdDays: 7, ownerDecisionRef: 'x' })).status, 400);
    // fatura da indicada paga ANTES da regra: nao qualifica
    const pr = J(await M('POST', 'plans/free/prices', { monthlyCents: 1000 })); await M('POST', `plans/prices/${pr.id}/approve`, { ownerDecisionRef: 'decisao-proprietario-Q12' }); await M('POST', 'billing/run', { period: '2026-02' }); const invs = J(await M('GET', 'invoices'));
    await M('PUT', 'referrals/rule', { active: true, bonusCents: 5000, holdDays: 7, ownerDecisionRef: 'decisao-proprietario-convide' });
    const invB = invs.find((i) => i.storeId === b1); await M('POST', `invoices/${invB.id}/mark-paid`, { reference: 'PIX manual' }); const list = J(await M('GET', 'referrals')); const rid = list.referrals[0].id; assert.equal(list.referrals[0].status, 'qualified'); assert.equal(list.referrals[0].bonusCents, 5000);
    assert.equal((await M('POST', `referrals/${rid}/mark-paid`, { reference: 'pix-1' })).status, 409, 'carencia');
    assert.equal(J(await O('GET', 'referrals')).metrics.pendingCents, 5000); assert.equal((await B('GET', 'referrals')).json.metrics.pendingCents, 0, 'indicada nao ve bonus do indicador');
    a.db.prepare('UPDATE referrals SET release_ms=1 WHERE id=?').run(rid); assert.equal(J(await O('GET', 'referrals')).metrics.releasedCents, 5000);
    assert.equal(J(await M('POST', `referrals/${rid}/mark-paid`, { reference: 'pix-1' })).realPayment, false); assert.equal(J(await M('POST', `referrals/${rid}/mark-paid`, { reference: 'pix-1' })).replayed, true);
    assert.equal((await O('PUT', 'referrals/payout-key', { pixKey: 'invalida!!' }, TA)).status, 400); assert.match(J(await O('PUT', 'referrals/payout-key', { pixKey: 'dono@exemplo.com' })).payoutKey, /^do\*\*\*com$/);
    assert.equal((await a.call('GET', '/api/master/referrals', { token: TA })).status, 403);
  } finally { await a.close(); }
});

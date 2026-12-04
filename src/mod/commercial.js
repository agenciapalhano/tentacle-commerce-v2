// Motor de receitas (Q07/Q08/Q11/Q12/Q18): catalogo das fontes de receita (R03), parametros comerciais CONFIGURAVEIS e SEGREGADOS por fonte, simulacao e conciliacao.
// REGRA CENTRAL: nenhum valor existe por padrao. Preco, comissao, taxa e desconto so passam a valer quando um parametro e APROVADO por Master (MFA recente) com referencia da decisao
// do proprietario. Sem parametro aprovado: simulacao e conciliacao retornam "inativo" (nunca uma tarifa implicita). Lancamentos sao SIMULADOS: nenhuma cobranca real ocorre.
import { register } from './router.js';
import { S, rec, bad, txt, int, oneOf, newId, nowIso, json, tx } from './kit.js';
import { PLANS } from '../entitlements.js';
import { OP, A, merchantStore } from './opkit.js';
import { FEATURES, featureState } from '../featuregate.js';
const FEATURES_SRC = { id: 'features', title: 'Recursos por plano (parametro de liberacao)', kinds: ['feature_min_plan'], variants: Object.keys(FEATURES), meta: true };

export const PERIODS = Object.freeze({ monthly: 1, quarterly: 3, semiannual: 6, annual: 12 });
// kind -> unidade: cents (valor fixo em centavos), bps (pontos-base de 0 a 10000)
export const KINDS = Object.freeze({ price_monthly: 'cents', commission: 'bps', fee_percent: 'bps', fee_fixed: 'cents', discount_period: 'bps', unit_price: 'cents', feature_min_plan: 'index' });
export const SOURCES = Object.freeze([
  { id: 'subscription', title: 'Assinatura dos planos', kinds: ['price_monthly', 'discount_period'], measure: 'store_subscriptions', implemented: true },
  { id: 'commission', title: 'Comissão sobre vendas', kinds: ['commission'], measure: 'orders.paid', implemented: true },
  { id: 'themes', title: 'Temas (venda avulsa e premium)', kinds: ['unit_price', 'commission'], measure: 'theme_licenses', implemented: true },
  { id: 'templates', title: 'Templates', kinds: ['unit_price'], measure: 'theme_licenses', implemented: true },
  { id: 'apps_own', title: 'Aplicativos próprios', kinds: ['price_monthly', 'unit_price'], measure: 'app_installs', implemented: true },
  { id: 'apps_third_party', title: 'Comissão de aplicativos de terceiros', kinds: ['commission'], measure: 'app_installs', implemented: true },
  { id: 'ai', title: 'Inteligência artificial (créditos)', kinds: ['unit_price'], measure: 'kraken.credits', implemented: false },
  { id: 'addons', title: 'Adicionais (assentos, cotas, extras)', kinds: ['unit_price', 'price_monthly'], measure: 'store_seat_grants', implemented: true },
  { id: 'pay', title: 'Tentacle Pay (taxas)', kinds: ['fee_percent', 'fee_fixed'], measure: 'payments', implemented: false },
  { id: 'shipping', title: 'Tentacle Envios (taxas)', kinds: ['fee_percent', 'fee_fixed'], measure: 'fulfillments', implemented: false },
  { id: 'cloud', title: 'Tentacle Cloud (hospedagem)', kinds: ['price_monthly'], measure: 'hosting', implemented: false },
  { id: 'hub', title: 'Tentacle Hub', kinds: ['price_monthly', 'commission'], measure: 'hub', implemented: false },
  { id: 'enterprise', title: 'Enterprise (contratos)', kinds: ['price_monthly', 'unit_price'], measure: 'contracts', implemented: false },
  { id: 'domains', title: 'Domínios (Cloud ou externo)', kinds: ['unit_price', 'price_monthly'], measure: 'domains', implemented: true, variants: ['cloud', 'external'] },
  { id: 'emails', title: 'E-mails', kinds: ['unit_price', 'price_monthly'], measure: 'mailboxes', implemented: false },
  { id: 'advertising', title: 'Publicidade e mídia', kinds: ['unit_price', 'commission'], measure: 'ads', implemented: false },
  { id: 'source_17', title: '17ª fonte R03 (a identificar pelo proprietário)', kinds: [], measure: null, implemented: false, ownerToDefine: 'o critério Q08 lista 16 nomes; a 17ª fonte não consta no texto do requisito e não é inventada' },
]);
const src = (id) => { const x = SOURCES.find((s) => s.id === id); if (!x) throw bad('BAD_REQUEST', `fonte desconhecida: ${id}`); return x; };
const keyOf = (p) => [p.source, p.kind, p.plan ?? '', p.period ?? '', p.variant ?? ''].join('|');
const view = (p) => ({ id: p.id, source: p.source, kind: p.kind, unit: KINDS[p.kind], plan: p.plan, period: p.period, variant: p.variant, value: p.value, version: p.version, status: p.status, note: p.note, ownerRef: p.owner_ref, createdBy: p.created_by, createdAt: p.created_at, decidedBy: p.decided_by, decidedAt: p.decided_at });
export const approved = (db, source, kind, { plan = null, period = null, variant = '' } = {}) => db.prepare("SELECT * FROM commercial_params WHERE status='approved' AND source=? AND kind=? AND COALESCE(plan,'')=? AND COALESCE(period,'')=? AND variant=?").get(source, kind, plan ?? '', period ?? '', variant);

// Simulacao de cobranca de assinatura (Q18): preco mensal aprovado x meses x (1 - desconto aprovado do periodo). Free nunca gera fatura.
export function quoteSubscription(db, plan, period) {
  if (!PLANS.includes(plan)) throw bad('BAD_REQUEST', 'plano'); if (!(period in PERIODS)) throw bad('BAD_REQUEST', 'periodo');
  if (plan === 'free') return { active: false, reason: 'FREE_NO_INVOICE', note: 'o plano Gratuito nao gera fatura de assinatura (Q12/Q18)' };
  const price = approved(db, 'subscription', 'price_monthly', { plan }); if (!price) return { active: false, reason: 'PARAM_NOT_APPROVED', missing: [{ source: 'subscription', kind: 'price_monthly', plan }], note: 'preco pendente de aprovacao do proprietario (Q12/Q28)' };
  const disc = period === 'monthly' ? null : approved(db, 'subscription', 'discount_period', { plan, period }); const months = PERIODS[period]; const gross = price.value * months; const bps = disc?.value ?? 0; const net = Math.round(gross * (10000 - bps) / 10000);
  return { active: true, plan, period, months, grossCents: gross, discountBps: bps, discountParam: disc?.id ?? null, totalCents: net, priceParam: price.id, simulated: true, note: 'simulacao: nenhuma cobranca real (Q50 NO-GO)' };
}
export function quoteCommission(db, source, amountCents, { plan = null } = {}) {
  if (plan === 'free') return { active: false, reason: 'FREE_NO_COMMISSION', note: 'a regra historica de comissao Free nao e aplicada; Q12 prevalece (Q11)' };
  const p = approved(db, source, 'commission', { plan }) ?? approved(db, source, 'commission', {}); if (!p) return { active: false, reason: 'PARAM_NOT_APPROVED', missing: [{ source, kind: 'commission', plan }] };
  return { active: true, source, basisCents: amountCents, bps: p.value, amountCents: Math.round(amountCents * p.value / 10000), param: p.id, simulated: true };
}

register([
  ['GET', '/api/master/commercial/catalog', (c) => { OP(c); const db = c.engine.db; return { sources: SOURCES.map((s) => ({ ...s, params: db.prepare("SELECT status, COUNT(*) n FROM commercial_params WHERE source=? GROUP BY status").all(s.id), activeParams: db.prepare("SELECT COUNT(*) n FROM commercial_params WHERE source=? AND status='approved'").get(s.id).n })), periods: PERIODS, kinds: KINDS, features: Object.entries(FEATURES).map(([id, title]) => ({ id, title, minPlan: featureState(db, { master: 0, plan: 'free' }, id).minPlan })), rule: 'nenhum valor existe por padrao; so parametros aprovados com referencia do proprietario valem' }; }],
  ['POST', '/api/master/commercial/params', (c) => { OP(c, true); const db = c.engine.db; const b = c.body ?? {}; const sc = b.source === 'features' ? FEATURES_SRC : src(b.source); const kind = oneOf(b.kind, Object.keys(KINDS), 'kind'); if (!sc.kinds.includes(kind)) throw bad('BAD_REQUEST', `tipo ${kind} nao se aplica a fonte ${sc.id}`);
    const plan = b.plan == null ? null : oneOf(b.plan, PLANS, 'plan'); const period = b.period == null ? null : oneOf(b.period, Object.keys(PERIODS), 'period'); const variant = b.variant == null ? '' : txt(b.variant, 24, 'variant'); if (variant && !(sc.variants ?? []).includes(variant)) throw bad('BAD_REQUEST', 'variante invalida para a fonte');
    if (plan === 'free' && ['price_monthly', 'commission', 'discount_period'].includes(kind) && ['subscription', 'commission'].includes(sc.id)) throw bad('CONFLICT', 'o plano Gratuito nao tem mensalidade, comissao nem fatura (Q11/Q12)');
    if (kind === 'discount_period' && (!period || period === 'monthly')) throw bad('BAD_REQUEST', 'desconto exige periodo trimestral, semestral ou anual (Q18)'); if (kind === 'price_monthly' && sc.id === 'subscription' && !plan) throw bad('BAD_REQUEST', 'preco de assinatura exige plano');
    const unit = KINDS[kind]; if (kind === 'feature_min_plan' && !variant) throw bad('BAD_REQUEST', 'variant = identificador do recurso'); const value = int(b.value, 'value', { max: unit === 'bps' ? 10000 : (unit === 'index' ? PLANS.length - 1 : 100_000_00) }); const id = newId('cpm'); const v = (db.prepare('SELECT MAX(version) v FROM commercial_params WHERE source=? AND kind=? AND COALESCE(plan,\'\')=? AND COALESCE(period,\'\')=? AND variant=?').get(sc.id, kind, plan ?? '', period ?? '', variant).v ?? 0) + 1;
    db.prepare("INSERT INTO commercial_params(id,source,kind,plan,period,variant,value,version,status,note,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,'draft',?,?,?)").run(id, sc.id, kind, plan, period, variant, value, v, String(b.note ?? '').slice(0, 300), c.principal.id, nowIso()); A(c, 'master.commercial.param.draft', id); return view(db.prepare('SELECT * FROM commercial_params WHERE id=?').get(id)); }],
  ['GET', '/api/master/commercial/params', (c) => { OP(c); const db = c.engine.db; const st = c.q.status ? String(c.q.status) : null; return { items: db.prepare(`SELECT * FROM commercial_params ${st ? 'WHERE status=?' : ''} ORDER BY source, kind, version DESC LIMIT 500`).all(...(st ? [st] : [])).map(view) }; }],
  ['POST', '/api/master/commercial/params/:id/approve', (c) => { OP(c, true); const db = c.engine.db; const p = db.prepare('SELECT * FROM commercial_params WHERE id=?').get(String(c.params.id)); if (!p) throw bad('NOT_FOUND'); if (p.status !== 'draft') throw bad('CONFLICT', 'ja decidido'); const ref = txt(c.body.ownerDecisionRef, 200, 'ownerDecisionRef'); if (ref.length < 8) throw bad('BAD_REQUEST', 'referencia da decisao do proprietario (minimo 8 caracteres)');
    tx(db, () => { db.prepare("UPDATE commercial_params SET status='superseded' WHERE status='approved' AND source=? AND kind=? AND COALESCE(plan,'')=? AND COALESCE(period,'')=? AND variant=?").run(p.source, p.kind, p.plan ?? '', p.period ?? '', p.variant); db.prepare("UPDATE commercial_params SET status='approved', owner_ref=?, decided_by=?, decided_at=? WHERE id=?").run(ref, c.principal.id, nowIso(), p.id); }); A(c, 'master.commercial.param.approve', p.id, ref); return { __status: 200, body: view(db.prepare('SELECT * FROM commercial_params WHERE id=?').get(p.id)) }; }],
  ['POST', '/api/master/commercial/params/:id/reject', (c) => { OP(c, true); const db = c.engine.db; const p = db.prepare('SELECT * FROM commercial_params WHERE id=?').get(String(c.params.id)); if (!p) throw bad('NOT_FOUND'); if (p.status !== 'draft') throw bad('CONFLICT', 'ja decidido'); const why = txt(c.body.reason, 300, 'reason');
    db.prepare("UPDATE commercial_params SET status='rejected', note=?, decided_by=?, decided_at=? WHERE id=?").run(why, c.principal.id, nowIso(), p.id); A(c, 'master.commercial.param.reject', p.id, why); return { __status: 200, body: { id: p.id, status: 'rejected' } }; }],
  ['POST', '/api/master/commercial/simulate', (c) => { OP(c); const db = c.engine.db; const b = c.body ?? {}; if (b.kind === 'commission') return { __status: 200, body: quoteCommission(db, oneOf(b.source ?? 'commission', ['commission', 'themes', 'apps_third_party', 'hub', 'advertising'], 'source'), int(b.amountCents, 'amountCents', { max: 100_000_000_00 }), { plan: b.plan ?? null }) };
    return { __status: 200, body: quoteSubscription(db, b.plan, b.period ?? 'monthly') }; }],
  // Conciliacao por fonte (Q08): calcula lancamentos SIMULADOS idempotentes a partir de dados reais ja medidos; fontes sem medicao ou sem parametro ficam inativas.
  ['POST', '/api/master/commercial/reconcile', (c) => { OP(c, true); const db = c.engine.db; const out = []; const created = { commission: 0, subscription: 0 };
    tx(db, () => {
      for (const o of db.prepare("SELECT o.id, o.store_id, o.total_cents, s.plan FROM orders o JOIN stores s ON s.id=o.store_id WHERE o.status='paid' AND s.master=0").all()) { const q = quoteCommission(db, 'commission', o.total_cents, { plan: o.plan }); if (!q.active) continue; const r = db.prepare('INSERT OR IGNORE INTO revenue_entries(id,store_id,source,ref,basis_cents,amount_cents,param_id,state,detail,at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(newId('rev'), o.store_id, 'commission', o.id, o.total_cents, q.amountCents, q.param, 'simulated', JSON.stringify({ bps: q.bps }), nowIso()); created.commission += r.changes; }
      for (const sb of db.prepare("SELECT ss.store_id, ss.plan, ss.updated_at FROM store_subscriptions ss JOIN stores s ON s.id=ss.store_id WHERE ss.state='active' AND ss.plan<>'free' AND s.master=0").all()) { const q = quoteSubscription(db, sb.plan, 'monthly'); if (!q.active) continue; const ref = `${sb.plan}:${nowIso().slice(0, 7)}`; const r = db.prepare('INSERT OR IGNORE INTO revenue_entries(id,store_id,source,ref,basis_cents,amount_cents,param_id,state,detail,at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(newId('rev'), sb.store_id, 'subscription', ref, q.grossCents, q.totalCents, q.priceParam, 'simulated', JSON.stringify({ period: 'monthly' }), nowIso()); created.subscription += r.changes; } });
    for (const s of SOURCES) { const sum = db.prepare("SELECT COUNT(*) n, COALESCE(SUM(amount_cents),0) t FROM revenue_entries WHERE source=?").get(s.id); const params = db.prepare("SELECT COUNT(*) n FROM commercial_params WHERE source=? AND status='approved'").get(s.id).n;
      out.push({ source: s.id, title: s.title, state: s.ownerToDefine ? 'owner_to_define' : (!params ? 'inactive_no_approved_param' : (!s.implemented ? 'param_ready_no_measurement' : 'active')), entries: sum.n, totalCents: sum.t, measurement: s.measure, simulated: true }); }
    A(c, 'master.commercial.reconcile', 'all', JSON.stringify(created)); return { __status: 200, body: { created, sources: out, note: 'lancamentos simulados; nenhuma cobranca real' } }; }],
  ['GET', '/api/master/commercial/ledger', (c) => { OP(c); const db = c.engine.db; const so = c.q.source ? String(c.q.source) : null; return { items: db.prepare(`SELECT store_id storeId, source, ref, basis_cents basisCents, amount_cents amountCents, param_id paramId, state, at FROM revenue_entries ${so ? 'WHERE source=?' : ''} ORDER BY at DESC LIMIT 500`).all(...(so ? [so] : [])) }; }],
  // Lojista: ve somente os proprios lancamentos simulados e se ha parametros ativos (sem expor valores de outras lojas).
  ['GET', '/api/stores/:sid/commercial/statement', (c) => { const s = S(c, 'commerce.read', 'settings'); const db = c.engine.db; return { entries: db.prepare('SELECT source, ref, basis_cents basisCents, amount_cents amountCents, state, at FROM revenue_entries WHERE store_id=? ORDER BY at DESC LIMIT 200').all(s.id), subscriptionQuote: quoteSubscription(db, s.plan, 'monthly'), note: 'valores simulados; nenhuma cobranca real; parametros dependem de aprovacao do proprietario' }; }],
]);
void json; void merchantStore; void rec;

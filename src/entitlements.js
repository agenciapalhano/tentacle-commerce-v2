// Planos do lojista (R02 PLAN-01..04, Q16-Q39) aplicados NO BACKEND. Seis planos exatos; o Master NAO e um plano.
// Regra: negar o que nao tem fonte aprovada (default deny). Os limites numericos abaixo vem literalmente da R02 PLAN-02/03.
// Pendente de decisao do proprietario (Q27: mapa de edicao visual completa/CSS/HTML/JS/componentes/API por plano): fica NEGADO ao lojista.
import { audit } from './audit.js';

export const PLANS = Object.freeze(['free', 'essential', 'plus', 'business', 'corporate', 'enterprise']);
const INF = Infinity;
// ordem: free, essential, plus, business, corporate, enterprise
const row = (...v) => Object.freeze(Object.fromEntries(PLANS.map((p, i) => [p, v[i]])));
export const LIMITS = Object.freeze({
  users: row(1, 3, 5, 15, 30, INF),                              // Q31 (inclui o dono)
  products: row(100, 500, 2000, 10000, 50000, INF),               // Q32
  ordersPerMonth: row(100, 500, 2000, 10000, 50000, INF),         // Q33
  storageMb: row(500, 3072, 10240, 25600, 51200, 102400),         // Q34 (500MB, 3/10/25/50/100GB)
  aiCredits: row(50, 200, 500, 1500, 5000, 15000),                // Q36 (custos e validade pendentes)
  externalGateways: row(0, 0, 5, 10, 20, 30),                     // Q22 (Tentacle Pay fora da contagem)
  externalCarriers: row(0, 0, 5, 10, 20, INF),                    // Q23 (Tentacle Envios fora da contagem)
  stockLocations: row(1, 1, 3, 10, 30, INF),                      // Q44 (Free/Essential nao fixado: minimo operacional 1)
  pdvs: row(1, 1, 3, 10, 30, INF),                                // Q47 (mesma progressao)
  marketplaceSellers: row(0, 0, 10, 50, 250, INF),                // Q48 (Free/Essential: modulo nao incluso; contratacao separada = excecao do Master em limit_overrides)
  languages: row(1, 1, 3, 10, 10, INF),                           // Q46 (Corporate: caderno nao fixa numero; mantem 10 ate decisao)
  currencies: row(1, 1, 3, 10, 10, INF),                          // Q46 idem
});
// Capacidades por plano, CUMULATIVAS (R01 secao 3 / CHECK-10): Q27 codigo do tema, Q29 APIs comerciais e Q38 checkout sao politicas distintas.
// idx do plano minimo: free0 essential1 plus2 business3 corporate4 enterprise5. Tudo que nao esta mapeado fica NEGADO (default deny).
const from = (min) => row(...PLANS.map((_, i) => i >= min));
export const CAPS = Object.freeze({
  // Q27 - edicao do tema
  'visual.basic': from(0), 'visual.full': from(1), 'code.css': from(2), 'code.html': from(3), 'components.custom': from(4), 'dev.full': from(5),
  // Q29 - APIs comerciais (a UI usa APIs internas sem depender disto)
  'api.own': from(1), 'api.products': from(1), 'api.webhooks': from(2), 'api.advanced': from(3), 'api.batch': from(4), 'api.custom_limits': from(5),
  // Q38 - checkout
  'checkout.onestep': from(0), 'checkout.brand': from(1),
  'checkout.fields': from(2), 'checkout.orderbump': from(2), 'checkout.trust': from(2), 'checkout.external_homologated': from(2),
  'checkout.upsell': from(3), 'checkout.downsell': from(3), 'checkout.ab': from(3), 'checkout.postpurchase': from(3),
  'checkout.models': from(4), 'checkout.rules': from(4), 'checkout.segmentation': from(4), 'checkout.optimize': from(4),
  'checkout.api': from(5), 'checkout.components': from(5), 'checkout.journeys': from(5),
  // Q44 (estoque progressivo): fornecedores, locais, transferencias/lotes, reposicao/CD, WMS
  'stock.suppliers': from(2), 'stock.locations': from(2), 'stock.transfers': from(3), 'stock.lots': from(3), 'stock.replenish': from(4), 'stock.dc': from(4), 'stock.wms': from(5),
  // Q37 (marketing progressivo) usado onde um app o mapeia
  'apps.unmapped': from(99), // apps sem fonte aprovada em Q37: negado ao lojista (somente projeto Master) ate decisao do proprietario
  // Q40 fiscal (Free cadastro/NCM; Essential NF-e+XML/DANFE; Plus automatica/NFC-e/cancelamento/CC-e; Business tributacao/devolucoes/contabilidade/lote; Corporate multiestabelecimento; Enterprise APIs/ERP)
  'fiscal.registry': from(0), 'fiscal.nfe': from(1), 'fiscal.auto': from(2), 'fiscal.advanced': from(3), 'fiscal.multi': from(4), 'fiscal.api': from(5),
  // Q45 B2B (Free CPF/CNPJ; Essential atacado e minimo; Plus tabelas/grupos/orcamento; Business catalogos exclusivos/representantes/negociacao/aprovacao; Corporate portal/hierarquia/credito/contratos; Enterprise ERP/APIs)
  'b2b.doc': from(0), 'b2b.wholesale': from(1), 'b2b.tables': from(2), 'b2b.exclusive': from(3), 'b2b.portal': from(4), 'b2b.api': from(5),
  // Q46 internacionalizacao (Free pt/BRL; Essential destinos/envios; Plus 3/3; Business 10/10 + precos regionais + traducao IA; Corporate mercados/dominios/tributos/localizacao; Enterprise global)
  'intl.base': from(0), 'intl.dest': from(1), 'intl.multi': from(2), 'intl.regional_prices': from(3), 'intl.ai_translation': from(3), 'intl.markets': from(4), 'intl.global': from(5),
  // Q47 PDV/omnichannel (Free vendas manuais; Essential PDV e caixa; Plus vendedores/leitores; Business comissoes/trocas/retirada; Corporate filiais/omnichannel; Enterprise ERP/APIs)
  'pos.manual': from(0), 'pos.register': from(1), 'pos.sellers': from(2), 'pos.advanced': from(3), 'pos.branches': from(4), 'pos.api': from(5),
  // Q48 marketplace proprio (modulo a partir do Plus; Business painel/comissoes; Corporate regras/financas; Enterprise APIs/automacoes)
  'mkp.module': from(2), 'mkp.commissions': from(3), 'mkp.finance': from(4), 'mkp.api': from(5),
  'marketing.cart_recovery': from(1), 'marketing.reviews': from(2), 'marketing.loyalty_cashback': from(3),
});
// Sem fonte aprovada: nenhum recurso de lojista fica "pendente" por Q27 agora; pendencias restantes sao quantitativas/tarifarias.
export const PENDING_CAPS = Object.freeze(['apps.unmapped']);
export const PENDING_NOTES = Object.freeze(['locais de estoque e PDVs dos planos Free/Essential: "nao fixado" no caderno (minimo operacional 1)', 'valores/comissoes/tarifas (Q12, Q28) e custo/validade de creditos de IA (Q36)', 'plano minimo dos apps sem mapeamento em Q37/Q38: so Master ate decisao do proprietario']);

export const planOf = (store) => (PLANS.includes(store.plan) ? store.plan : 'free');
const ovCache = new Map();
const overrideOf = (store, key) => { const raw = store.limit_overrides; if (!raw || raw === '{}') return undefined; let o = ovCache.get(raw); if (!o) { try { o = JSON.parse(raw); } catch { o = {}; } if (ovCache.size > 500) ovCache.clear(); ovCache.set(raw, o); } return Object.hasOwn(o, key) ? o[key] : undefined; };
// Limite de plano; excecoes comerciais vigentes (Master, com justificativa e validade) vem materializadas em store.limit_overrides (null = ilimitado).
export const limitOf = (store, key) => { if (store.master) return INF; const ov = overrideOf(store, key); if (ov !== undefined) return ov === null ? INF : ov; return LIMITS[key][planOf(store)]; };

export function entitled(store, cap) {
  if (store.master) return { allowed: true, reason: 'master' }; // Master: sem limite comercial; seguranca e permissoes corporativas continuam valendo
  const row_ = CAPS[cap];
  if (!row_) return { allowed: false, reason: 'CAPABILITY_UNKNOWN' };
  const ok = row_[planOf(store)] === true;
  return { allowed: ok, reason: ok ? 'plan' : (PENDING_CAPS.includes(cap) ? 'PENDING_OWNER_DECISION' : 'PLAN_LIMIT') };
}
export function requireCap(engine, principal, store, cap) {
  const e = entitled(store, cap);
  if (!e.allowed) {
    audit(engine.db, { actor: principal.id, orgId: store.org_id, action: `entitlement.${cap}`, resource: store.id, decision: 'deny', reason: e.reason, now: engine.now() });
    throw Object.assign(new Error(e.reason), { code: 'PLAN_LIMIT', detail: { capability: cap, plan: planOf(store), reason: e.reason } });
  }
}
export function requireQuota(engine, principal, store, key, used, adding = 1) {
  const lim = limitOf(store, key);
  if (used + adding > lim) {
    audit(engine.db, { actor: principal.id, orgId: store.org_id, action: `quota.${key}`, resource: store.id, decision: 'deny', reason: `limite ${lim}`, now: engine.now() });
    throw Object.assign(new Error('QUOTA_EXCEEDED'), { code: 'QUOTA_EXCEEDED', detail: { quota: key, limit: lim, used, plan: planOf(store) } });
  }
}
export function entitlementsOf(store) {
  const caps = Object.fromEntries(Object.keys(CAPS).map((c) => [c, entitled(store, c)]));
  const limits = Object.fromEntries(Object.keys(LIMITS).map((k) => [k, limitOf(store, k) === INF ? 'ilimitado' : limitOf(store, k)]));
  return { plan: store.master ? null : planOf(store), master: Boolean(store.master), capabilities: caps, limits, pendingDecision: PENDING_NOTES };
}

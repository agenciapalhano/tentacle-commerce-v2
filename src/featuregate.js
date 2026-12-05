// Portao de recursos CONFIGURAVEL (plano minimo definido por parametro comercial aprovado pelo proprietario). Recursos cuja progressao por plano ainda nao foi decidida
// (ex.: Q49 "progressivas", sem tabela oficial) ficam NEGADOS ao lojista ate haver parametro `features/feature_min_plan` aprovado (default deny; nada e inventado). Master e irrestrito.
import { audit } from './audit.js';
import { PLANS, planOf } from './entitlements.js';
export const FEATURES = Object.freeze({
  'q49.digital': 'Entrega digital avançada: revogação, validade, ativações e registro de acessos',
  'q49.services': 'Serviços e agendamentos',
  'q49.recurring': 'Assinaturas e recorrência do lojista (ciclos, renovação, inadimplência)',
  'q49.members': 'Cursos e área de membros',
  'q26.theme_store': 'Venda avulsa de temas',
  'q49.protection': 'Licenciamento e proteção: revogação e registro de acessos (Q49, Corporate)',
  'q26.standalone_sale': 'Venda avulsa de temas por terceiros (Q26: não confirmada após a decisão de temas inclusos)',
  'q28.app_publish': 'Publicação de aplicativos próprios e de terceiros na App Store',
  'loj.showcases': 'Vídeos, stories e vitrines interativas (LOJ-10)',
  'loj.widgets': 'Biblioteca de widgets personalizáveis (LOJ-11)',
  'nuv.import_ext': 'Importação autorizada por extensão própria (NUV-003)',
});
// Distribuicao por plano APROVADA no Caderno Mestre R03 (indice em PLANS; null = sem decisao documentada => negado ate o proprietario aprovar parametro).
// Q49: Free digitais/servicos basicos; Essential entrega e agendamento; Plus recorrencia, licencas e downloads; Business membros e cursos; Corporate licenciamento e protecao.
// Q26: temas inclusos progressivos/comunitarios/premium proprios em todos os planos; venda avulsa NAO confirmada. Q28: apps proprios e de terceiros, gratuitos/premium, sem restricao de plano para publicar/instalar.
// Decisao do proprietario (04/12/2026): venda avulsa de temas autorizada; LOJ-10 (videos/stories) e LOJ-11 (widgets) a partir do Plus.
// Q25: importacao basica de produtos desde o Free (extensao de importacao autorizada). LOJ-10/LOJ-11 nao constam na matriz R03 => decisao pendente.
export const R03_DEFAULTS = Object.freeze({ 'q49.digital': 2, 'q49.protection': 4, 'q49.services': 1, 'q49.recurring': 2, 'q49.members': 3, 'q26.theme_store': 0, 'q28.app_publish': 0, 'nuv.import_ext': 0, 'q26.standalone_sale': 0, 'loj.showcases': 2, 'loj.widgets': 2 });
export function featureMinPlan(db, id) { const o = ownerMinPlan(db, id); return o ?? (id in R03_DEFAULTS ? PLANS[R03_DEFAULTS[id]] : null); }
function ownerMinPlan(db, id) { const p = db.prepare("SELECT value FROM commercial_params WHERE status='approved' AND source='features' AND kind='feature_min_plan' AND variant=?").get(id); return p ? PLANS[p.value] : null; }
export function featureState(db, store, id) {
  if (!FEATURES[id]) return { allowed: false, reason: 'FEATURE_UNKNOWN' }; if (store.master) return { allowed: true, reason: 'master' };
  const min = featureMinPlan(db, id); if (!min) return { allowed: false, reason: 'PENDING_OWNER_DECISION', minPlan: null };
  const ok = PLANS.indexOf(planOf(store)) >= PLANS.indexOf(min); return { allowed: ok, reason: ok ? 'plan' : 'PLAN_LIMIT', minPlan: min };
}
export function requireFeature(engine, principal, store, id) {
  const st = featureState(engine.db, store, id);
  if (!st.allowed) { audit(engine.db, { actor: principal.id, orgId: store.org_id, action: `feature.${id}`, resource: store.id, decision: 'deny', reason: st.reason, now: engine.now() }); throw Object.assign(new Error(st.reason), { code: 'PLAN_LIMIT', detail: { feature: id, plan: planOf(store), reason: st.reason, minPlan: st.minPlan } }); }
}

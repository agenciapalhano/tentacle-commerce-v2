// Extensao 4 do painel (correcao critica de seguranca comercial): "Plano e assinatura" do lojista e "Assinaturas e excecoes" do Master.
// O lojista so CONSULTA e SOLICITA; quem ativa e o Master (MFA) ou o pagamento autenticado. Sem innerHTML; autorizacao real no servidor.
export function installExt4({ S, h, api, act, VIEWS, MENU, MASTER, table, money, go, flash }) {
  const badge = (t, cls = '') => h('span', { class: `badge ${cls}` }, t);
  const PLANS = ['free', 'essential', 'plus', 'business', 'corporate', 'enterprise'];
  const PN = { free: 'Gratuito', essential: 'Essential', plus: 'Plus', business: 'Business', corporate: 'Corporate', enterprise: 'Enterprise' };
  const SN = { free: 'Gratuito', awaiting_payment: 'Aguardando pagamento', active: 'Ativo', trial: 'Período de demonstração', payment_pending: 'Pagamento pendente', suspended: 'Suspenso', cancelled: 'Cancelado', expired: 'Expirado' };
  const RN = { requested: 'Solicitado', awaiting_payment: 'Aguardando pagamento', applied: 'Aplicado', rejected: 'Recusado', cancelled: 'Cancelado' };
  const LN = { users: 'Usuários (inclui o titular)', products: 'Produtos', ordersPerMonth: 'Pedidos por mês', storageMb: 'Armazenamento (MB)', aiCredits: 'Créditos de IA', externalGateways: 'Gateways externos', externalCarriers: 'Transportadoras externas', stockLocations: 'Locais de estoque', pdvs: 'PDVs', marketplaceSellers: 'Vendedores de marketplace' };
  const lim = (v) => (v === null || v === 'ilimitado' ? 'ilimitado' : String(v));
  const tone = (st) => (['active'].includes(st) ? 'ok' : ['suspended', 'cancelled', 'expired'].includes(st) ? 'bad' : 'warn');
  const when = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '—');
  for (const g of MENU) for (const i of g.items ?? [g]) if (i.k === 'plans') i.st = 'ok';
  MASTER.push({ k: 'm-subs', t: 'Assinaturas e exceções', st: 'ok', ids: ['ADM-05', 'ADM-07'] });

  // ---------------------------------------------------------------- lojista
  VIEWS.plans = async function plans(v) {
    const base = `/api/stores/${S.storeId}`; const reload = () => go('plans', true);
    const [sub, cmp] = await Promise.all([api('GET', `${base}/subscription`), api('GET', `${base}/plans/compare`)]);
    v.append(h('h1', {}, 'Plano e assinatura'), h('p', { class: 'lead' }, 'Consulte seu plano, compare os seis planos e solicite upgrade ou downgrade. Solicitar um plano não o ativa: a ativação depende do Master ou de pagamento autenticado.'));
    v.append(h('div', { class: 'card', id: 'pl-current' }, h('div', { class: 'row' }, h('b', {}, `Plano atual: ${PN[sub.effectivePlan] ?? sub.effectivePlan ?? 'Master'}`), badge(SN[sub.state] ?? sub.state, tone(sub.state)), badge(sub.commercial ? 'produção comercial' : `ambiente: ${sub.environment}`)),
      sub.demo ? h('p', {}, `Demonstração (${PN[sub.demo.plan]}) válida até ${when(sub.demo.until)}. Não vale na operação comercial.`) : null, sub.validUntil ? h('p', {}, `Válido até ${when(sub.validUntil)}.`) : null,
      h('div', { class: 'callout', id: 'pl-billing' }, 'Cobrança real bloqueada: nenhum gateway de cobrança está configurado e nenhum pagamento é simulado como real.')));
    v.append(h('h2', {}, 'Limites e consumo'), table(['Recurso', 'Usado', 'Limite', '%'], sub.usage.map((u) => ({ cells: [LN[u.resource] ?? u.resource, String(u.used), lim(u.limit), `${u.percent}%`] }))));
    v.append(h('h2', {}, 'Comparativo dos seis planos'), table(['Recurso', ...cmp.plans.map((p) => (p.current ? `${PN[p.plan]} (atual)` : PN[p.plan]))],
      [...Object.keys(LN).map((k) => ({ cells: [LN[k], ...cmp.plans.map((p) => lim(p.limits[k]))] })), { cells: ['Valor mensal', ...cmp.plans.map((p) => (p.price.monthlyCents != null ? money(p.price.monthlyCents) : 'a definir'))] }]));
    v.append(h('p', { class: 'muted' }, 'Valores a definir pelo proprietário. Os limites seguem a tabela oficial e são aplicados no servidor.'));
    const to = h('select', { id: 'pl-to', 'aria-label': 'Plano desejado' }, PLANS.filter((p) => p !== sub.effectivePlan).map((p) => h('option', { value: p }, PN[p])));
    const ck = h('input', { id: 'pl-consent', type: 'checkbox', 'aria-label': 'Consentimento de contratação paga' });
    const why = h('input', { id: 'pl-why', placeholder: 'Motivo da solicitação (opcional)', maxlength: '300' });
    v.append(h('h2', {}, 'Solicitar upgrade ou downgrade'), h('div', { class: 'row' }, h('label', {}, 'Plano', to), h('div', { class: 'fill' }, why), h('label', {}, ck, ' Entendo que o plano é pago'), h('button', { class: 'btn primary', id: 'pl-request', onclick: async () => {
      if (await act(() => api('POST', `${base}/subscription/requests`, { toPlan: to.value, reason: why.value, consentPaidContract: ck.checked }), 'Solicitação registrada. O plano só muda após a decisão do Master.')) reload(); } }, 'Solicitar')));
    v.append(h('h2', {}, 'Minhas solicitações'), sub.requests.length ? table(['Quando', 'De', 'Para', 'Situação', ''], sub.requests.map((r) => ({ cells: [when(r.createdAt), PN[r.fromPlan], PN[r.toPlan], badge(RN[r.status] ?? r.status, r.status === 'applied' ? 'ok' : r.status === 'rejected' ? 'bad' : 'warn'),
      ['requested', 'awaiting_payment'].includes(r.status) ? h('button', { class: 'btn', 'data-cancel': r.id, onclick: async () => { if (await act(() => api('POST', `${base}/subscription/requests/${r.id}/cancel`, {}), 'Solicitação cancelada.')) reload(); } }, 'Cancelar') : ''] }))) : h('p', { class: 'muted' }, 'Nenhuma solicitação.'));
  };

  // ---------------------------------------------------------------- Master
  VIEWS['m-subs'] = async function mSubs(v) {
    const reload = () => go('m-subs', true); const list = await api('GET', '/api/master/subscriptions'); const reqs = await api('GET', '/api/master/subscription/requests?status=requested');
    v.append(h('h1', {}, 'Assinaturas e exceções comerciais'), h('p', { class: 'lead' }, 'Atribuição manual, demonstração, promoção e exceções com justificativa e validade; suspensão e reativação. Alterações críticas exigem MFA recente e ficam na trilha de auditoria.'));
    v.append(h('h2', {}, 'Solicitações aguardando decisão'), reqs.length ? table(['Loja', 'De', 'Para', 'Motivo', ''], reqs.map((r) => {
      const why = h('input', { 'aria-label': 'Justificativa da decisão', placeholder: 'Justificativa (mín. 5 caracteres)', 'data-why': r.id });
      const call = (path, body, ok) => async () => { if (await act(() => api('POST', `/api/master/subscription/requests/${r.id}/${path}`, { reason: why.value, ...body }), ok)) reload(); };
      return { cells: [r.storeId, PN[r.fromPlan], PN[r.toPlan], r.reason || '—', h('span', { class: 'row' }, why, h('button', { class: 'btn', 'data-approve': r.id, onclick: call('decide', { decision: 'approve' }, 'Solicitação aprovada.') }, 'Aprovar'), h('button', { class: 'btn', onclick: call('decide', { decision: 'reject' }, 'Solicitação recusada.') }, 'Recusar'), h('button', { class: 'btn primary', 'data-authorize': r.id, onclick: call('authorize', {}, 'Plano autorizado administrativamente.') }, 'Autorizar sem pagamento'))] };
    })) : h('p', { class: 'muted' }, 'Nenhuma solicitação pendente.'));
    v.append(h('h2', {}, 'Assinaturas das lojas'), table(['Loja', 'Ambiente', 'Estado', 'Plano efetivo', 'Pedidos em aberto', ''], list.map((s) => ({ cells: [s.name, s.environment, badge(SN[s.state] ?? s.state, tone(s.state)), PN[s.effectivePlan] ?? '—', String(s.openRequests), h('button', { class: 'btn', 'data-store': s.storeId, onclick: () => { S.subStore = s.storeId; reload(); } }, 'Gerenciar')] }))));
    if (!S.subStore) return;
    const d = await api('GET', `/api/master/stores/${S.subStore}/subscription`); const sid = d.storeId; const M = (p, b, ok) => async () => { if (await act(() => api('POST', `/api/master/stores/${sid}/subscription/${p}`, b()), ok)) reload(); };
    const why = h('input', { id: 'ms-why', placeholder: 'Justificativa (obrigatória)', maxlength: '300' }); const plan = h('select', { id: 'ms-plan', 'aria-label': 'Plano' }, PLANS.map((p) => h('option', { value: p }, PN[p])));
    const days = h('input', { id: 'ms-days', type: 'number', min: '1', max: '365', value: '30', 'aria-label': 'Validade em dias' }); const kind = h('select', { id: 'ms-kind', 'aria-label': 'Tipo de concessão' }, ['promo', 'limit', 'exception'].map((k) => h('option', { value: k }, { promo: 'Promoção (plano)', limit: 'Limite excepcional', exception: 'Exceção' }[k])));
    const limKey = h('select', { id: 'ms-limkey', 'aria-label': 'Limite' }, Object.keys(LN).map((k) => h('option', { value: k }, LN[k]))); const limVal = h('input', { id: 'ms-limval', type: 'number', min: '0', placeholder: 'novo limite', 'aria-label': 'Novo limite' });
    const until = () => Date.now() + Number(days.value || 0) * 86_400_000;
    v.append(h('div', { class: 'card', id: 'ms-detail' }, h('div', { class: 'row' }, h('b', {}, `${sid}`), badge(SN[d.state] ?? d.state, tone(d.state)), badge(`efetivo: ${PN[d.effectivePlan] ?? '—'}`), badge(d.commercial ? 'produção comercial' : d.environment)),
      h('div', { class: 'row' }, h('div', { class: 'fill' }, why), h('label', {}, 'Plano', plan), h('label', {}, 'Dias', days)),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', id: 'ms-assign', onclick: M('assign', () => ({ plan: plan.value, reason: why.value, validUntil: d.commercial ? undefined : undefined }), 'Plano atribuído.') }, 'Atribuir plano (manual)'),
        h('button', { class: 'btn', id: 'ms-demo', onclick: M('demo', () => ({ plan: plan.value, reason: why.value, validUntil: until() }), 'Demonstração concedida.') }, 'Conceder demonstração'),
        h('button', { class: 'btn', id: 'ms-suspend', onclick: M('suspend', () => ({ reason: why.value }), 'Assinatura suspensa.') }, 'Suspender'), h('button', { class: 'btn', id: 'ms-reactivate', onclick: M('reactivate', () => ({ reason: why.value }), 'Assinatura reativada.') }, 'Reativar')),
      h('div', { class: 'row' }, h('label', {}, 'Concessão', kind), h('label', {}, 'Limite', limKey), limVal, h('button', { class: 'btn', id: 'ms-grant', onclick: M('grants', () => ({ kind: kind.value, reason: why.value, validUntil: until(), ...(kind.value === 'limit' ? { limits: { [limKey.value]: Number(limVal.value) } } : { plan: plan.value }) }), 'Concessão registrada.') }, 'Conceder (promoção/limite/exceção)'))));
    v.append(h('h3', {}, 'Concessões'), d.grants.length ? table(['Tipo', 'Plano/limites', 'Validade', 'Situação', 'Motivo', ''], d.grants.map((g) => ({ cells: [g.kind, g.plan ? PN[g.plan] : JSON.stringify(g.limits), when(g.validUntil), badge(g.status, g.status === 'active' ? 'ok' : ''), g.reason,
      g.status === 'active' ? h('button', { class: 'btn', 'data-revoke': g.id, onclick: async () => { if (await act(() => api('POST', `/api/master/subscription/grants/${g.id}/revoke`, { reason: why.value }), 'Concessão revogada.')) reload(); } }, 'Revogar') : ''] }))) : h('p', { class: 'muted' }, 'Nenhuma concessão.'));
    v.append(h('h3', {}, 'Histórico de alterações de plano'), table(['Quando', 'Responsável', 'Organização', 'De', 'Para', 'Origem', 'Justificativa'], d.changes.map((c) => ({ cells: [when(c.at), c.actor, c.orgId, PN[c.fromPlan] ?? '—', PN[c.toPlan] ?? '—', c.origin, c.reason || '—'] }))));
  };
}

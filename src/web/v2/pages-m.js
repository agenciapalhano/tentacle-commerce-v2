// Administracao Master (ADM-01..17): somente operadora. Dominios financeiros separados (operacao do lojista x receita da operadora).
import { h, api, kv, toast, act, normalize, kpis, formModal, dataTable, modal, empty } from './ui.js';
import { L, F, C } from './kit.js';
const st = (...v) => v.map((x) => [x, x]);
const M = (p) => `/api/master${p}`;
export const MASTER = [
  { g: 'Administração Master', items: [
    { k: 'm-visao', t: 'Visão geral', i: '🧭', d: 'Indicadores da operadora (GMV do lojista ≠ receita da operadora).', tabs: [L('Visão geral', M('/overview'), { id: 'v', stats: true }), L('Seções', M('/sections'), { id: 's' })] },
    { k: 'm-orgs', t: 'Organizações e lojas', i: '🏬', d: 'Organizações, multiloja, estados e ciclo de vida.', tabs: [
      L('Organizações', M('/orgs'), { id: 'orgs', create: C('Nova organização', 'Nova organização', M('/orgs'), [F('name', 'Nome', { req: true }), F('ownerEmail', 'E-mail do proprietário')]) }), L('Lojas', M('/stores'), { id: 'lojas' }), L('Ciclo de vida', M('/lifecycle'), { id: 'ciclo' }), L('Demos', M('/demos'), { id: 'demos' }),
    ] },
    { k: 'm-usuarios', t: 'Usuários e permissões', i: '🔐', d: 'Equipe da operadora e convites.', tabs: [L('Equipe Master', M('/staff'), { id: 'staff' }), L('Convites', '/api/tenancy/invites', { id: 'convites' }), L('Perfis', '/api/tenancy/profiles', { id: 'perfis' })] },
    { k: 'm-planos', t: 'Planos e limites', i: '📐', d: 'Catálogo de planos, parâmetros comerciais e assinaturas. Nenhum preço é definido por padrão.', tabs: [L('Planos', M('/plans'), { id: 'planos' }), L('Parâmetros comerciais', M('/commercial/params'), { id: 'params' }), L('Catálogo comercial', M('/commercial/catalog'), { id: 'cat' }), L('Assinaturas', M('/subscriptions'), { id: 'subs' }), L('Mudanças de plano', M('/plan-changes'), { id: 'mud' }), L('Solicitações', M('/subscription/requests'), { id: 'sol' })] },
    { k: 'm-financeiro', t: 'Financeiro da operadora', i: '💼', d: 'Receita da operadora, faturas e livro-razão comercial.', tabs: [L('Resumo', M('/finance'), { id: 'fin' }), L('Faturas', M('/invoices'), { id: 'fat' }), L('Livro-razão', M('/commercial/ledger'), { id: 'ledger' }), L('Indicações', M('/referrals'), { id: 'ind' })] },
    { k: 'm-biblioteca', t: 'Temas e checkout', i: '🎨', d: 'Biblioteca de temas e de checkout da operadora.', tabs: [L('Temas', M('/theme-library'), { id: 'temas' }), L('Checkouts', M('/checkout-library'), { id: 'chk' })] },
    { k: 'm-integracoes', t: 'Integrações e apps', i: '🔗', d: 'Gateways, integrações e aplicativos.', tabs: [L('Integrações', M('/integrations'), { id: 'integ' }), L('Prontidão', M('/integrations/readiness'), { id: 'pront' }), L('Aplicativos', M('/apps'), { id: 'apps' }), L('Anúncios de mercado', M('/market/listings'), { id: 'mkt' }), L('Publicidade interna', M('/ads/campaigns'), { id: 'ads' })] },
    { k: 'm-paises', t: 'Países autorizados', i: '🌐', d: 'Países habilitados para venda internacional.', tabs: [L('Países', M('/intl/countries'), { id: 'paises' })] },
    { k: 'm-suporte', t: 'Suporte e comunicação', i: '🎧', d: 'Chamados e comunicados.', tabs: [L('Chamados', M('/support/tickets'), { id: 'tkt' }), L('Comunicados', M('/comms/announcements'), { id: 'com' })] },
    { k: 'm-ia', t: 'IA e infraestrutura', i: '🧠', d: 'Governança de IA (modelo gratuito, sem gasto) e infraestrutura.', tabs: [L('Governança de IA', M('/ai/governance'), { id: 'ia' }), L('Infraestrutura', M('/infra'), { id: 'infra' })] },
    { k: 'm-seguranca', t: 'Segurança, auditoria e privacidade', i: '🛡️', d: 'Trilha de auditoria e privacidade.', tabs: [L('Auditoria', M('/audit?limit=100'), { id: 'audit' }), L('Privacidade', M('/privacy'), { id: 'priv' })] },
  ] },
];

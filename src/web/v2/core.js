// Tentacle Full Commerce — Painel V02: shell, login/MFA, roteamento por hash, menu recolhivel, tema claro/escuro.
import { S, h, api, sp, act, toast, hooks, pageHeader, errorState, loading, empty, formModal, badge, modal } from './ui.js';
import { renderTab } from './kit.js';
import { STORE } from './pages-a.js';
import { STORE_B } from './pages-b.js';
import { MASTER } from './pages-m.js';
import { krakenOpen, krakenSync } from './kraken.js';
const root = document.getElementById('root');
const ALL = () => (S.me?.operator ? MASTER : [...STORE, ...STORE_B]);
const pages = () => ALL().flatMap((g) => g.items);
let collapsed = false; let navOpen = false; let dark = false; const openGroups = new Set();
const main = () => document.getElementById('main');
const loginView = () => {
  const u = h('input', { id: 'u', autocomplete: 'username', 'aria-label': 'Usuário' }); const p = h('input', { id: 'p', type: 'password', autocomplete: 'current-password', 'aria-label': 'Senha' });
  const go = async () => { try { const r = await api('POST', '/api/login', { userId: u.value, password: p.value }); S.token = r.token; await start(); } catch (e) { toast(e.status === 401 ? 'Usuário ou senha inválidos.' : e.message, true); } };
  p.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  root.replaceChildren(h('div', { class: 'card login' }, h('img', { src: '/v2/logo.png', alt: 'Tentacle' }), h('h1', {}, 'Entrar'), h('p', { class: 'mu' }, 'Acesso privado de teste. Use o usuário criado pela operadora ou pelo seu convite.'), h('div', { class: 'fld' }, h('label', { for: 'u' }, 'Usuário'), u), h('div', { class: 'fld' }, h('label', { for: 'p' }, 'Senha'), p), h('button', { class: 'btn pri', id: 'login-btn', onclick: go }, 'Entrar')), h('div', { id: 'kw' }));
};
hooks.logout = () => { S.token = null; S.me = null; S.stores = []; S.storeId = null; loginView(); };
hooks.mfa = () => { const c = h('input', { id: 'mfa-code', inputmode: 'numeric', maxlength: '6', autocomplete: 'one-time-code', 'aria-label': 'Código' });
  modal('Confirme sua identidade', h('div', {}, h('p', {}, 'Digite o código de 6 dígitos do autenticador para continuar.'), c), { actions: [{ label: 'Cancelar', on: (x) => { S.retry = null; x(); } }, { label: 'Confirmar', cls: 'pri', on: async (x) => { try { await api('POST', '/api/mfa', { code: c.value }); x(); const f = S.retry; S.retry = null; if (f) await act(f, 'Ação concluída.'); route(); } catch (e) { toast(e.message, true); } } }] }); };
async function loadPerms() { S.perm = new Set(); S.profile = ''; if (!S.storeId) return; try { const m = await api('GET', sp('/me')); S.perm = new Set(m.permissions); S.profile = m.profile; } catch (e) { toast(e.message, true); } }
async function loadStores() { S.stores = S.me.operator ? [] : await api('GET', '/api/stores'); if (!S.stores.some((s) => s.id === S.storeId)) S.storeId = S.stores[0]?.id ?? null; await loadPerms(); }
async function start() { S.me = await api('GET', '/api/me'); await loadStores(); shell(); if (!location.hash || location.hash === '#') location.hash = S.me.operator ? '#/m-visao' : '#/dashboard'; route(); krakenSync(); }
const can = (perm) => !perm || S.me?.operator || S.perm.has(perm);
const hashOf = (pg, tab) => `#/${pg.k}${tab ? `/${tab}` : ''}`;
function menu() {
  const side = h('nav', { class: 'side', 'aria-label': 'Menu principal' }); const cur = (location.hash.slice(2) || '').split('/')[0];
  for (const g of ALL()) { side.append(h('div', { class: 'grp' }, g.g)); for (const pg of g.items) {
    if (!can(pg.perm)) continue; const on = cur === pg.k;
    side.append(h('a', { href: hashOf(pg), class: on ? 'on' : '', 'aria-current': on ? 'page' : null, title: pg.t, onclick: () => { navOpen = false; } }, h('span', { class: 'ico', 'aria-hidden': 'true' }, pg.i), h('span', { class: 'lb' }, pg.t)));
    if (on && pg.tabs.length > 1 && !collapsed) side.append(h('div', { class: 'sub' }, pg.tabs.slice(0, 20).map((t) => h('a', { href: hashOf(pg, t.id), class: (location.hash.split('/')[2] ?? pg.tabs[0].id) === t.id ? 'on' : '' }, t.label)))); } }
  side.append(h('div', { class: 'foot' }, S.me?.operator ? null : h('a', { href: '#/onboarding', title: 'Configuração inicial' }, h('span', { class: 'ico' }, '🚀'), h('span', { class: 'lb' }, 'Configuração inicial')), S.me?.operator ? null : h('a', { href: '#/convite', title: 'Convide e ganhe' }, h('span', { class: 'ico' }, '🎁'), h('span', { class: 'lb' }, 'Convide e ganhe')), h('button', { class: 'nv', onclick: () => { collapsed = !collapsed; shell(); route(); } }, h('span', { class: 'ico' }, collapsed ? '»' : '«'), h('span', { class: 'lb' }, 'Recolher menu'))));
  return side;
}
function shell() {
  document.body.classList.toggle('dark', dark); const s = S.stores.find((x) => x.id === S.storeId);
  const sel = h('select', { class: 'store-sel', 'aria-label': 'Loja ativa', onchange: async () => { S.storeId = sel.value; await loadPerms(); shell(); route(); krakenSync(); } }, S.stores.map((x) => h('option', { value: x.id }, `${x.name}${x.state === 'blocked' ? ' (bloqueada)' : ''}`))); sel.value = S.storeId ?? '';
  const prog = s?.onboarding === 'provisioned' ? 100 : 40;
  const app = h('div', { class: `app${collapsed ? ' collapsed' : ''}${navOpen ? ' open' : ''}`, id: 'app' },
    h('header', { class: 'top' }, h('button', { class: 'ib menu-btn', 'aria-label': 'Abrir ou fechar o menu', onclick: () => { navOpen = !navOpen; shell(); route(); } }, '☰'), h('img', { class: 'logo', src: '/v2/logo.png', alt: 'Tentacle Commerce' }),
      S.me.operator ? h('span', { class: 'bd in' }, 'Master') : (S.stores.length ? sel : null), h('span', { class: 'grow' }),
      S.me.operator ? null : h('div', { class: 'goal', title: 'Progresso da configuração inicial' }, 'Meta', h('div', { class: 'bar' }, h('i', { style: null })), `${prog}%`),
      S.me.operator ? null : h('button', { class: 'ib', id: 'kw-help', title: 'Ajuda (Kraken)', 'aria-label': 'Abrir ajuda do Kraken', onclick: krakenOpen }, '?'),
      S.me.operator ? null : h('a', { href: s ? `/api/public/shop/${s.slug ?? ''}` : '#', title: 'Pré-visualizar loja', 'aria-label': 'Pré-visualizar loja', class: 'ib eye', target: '_blank', rel: 'noopener' }, '👁'),
      h('button', { class: 'ib', id: 'theme-btn', title: 'Tema claro/escuro', 'aria-label': 'Alternar tema claro e escuro', onclick: () => { dark = !dark; document.body.classList.toggle('dark', dark); } }, '🌓'),
      h('button', { class: 'ib', title: 'Notificações', 'aria-label': 'Notificações', onclick: notifications }, '🔔'),
      h('button', { class: 'ib', 'aria-label': 'Perfil', title: S.me.id, onclick: () => modal('Perfil', h('div', {}, h('p', {}, `Usuário: ${S.me.id}`), h('p', {}, `Perfil na loja: ${S.profile || (S.me.operator ? 'operadora' : '—')}`)), { actions: [{ label: 'Sair', cls: 'dng', on: async (c) => { c(); await api('POST', '/api/logout').catch(() => {}); hooks.logout(); } }, { label: 'Fechar', on: (c) => c() }] }) }, '👤')),
    menu(), h('main', { class: 'main', id: 'main', tabindex: '-1' }), );
  const bi = app.querySelector('.bar i'); if (bi) bi.style.width = `${prog}%`;
  root.replaceChildren(app, h('div', { id: 'kw', class: 'help' })); krakenSync();
}
async function notifications() { const c = h('div', {}, loading()); modal('Notificações', c); try { const a = await api('GET', sp('/alerts')); const rows = Array.isArray(a) ? a : Object.values(a).find(Array.isArray) ?? []; c.replaceChildren(rows.length ? h('ul', {}, rows.slice(0, 20).map((x) => h('li', {}, x.message ?? x.title ?? JSON.stringify(x).slice(0, 120)))) : h('p', { class: 'mu' }, 'Nenhuma notificação.')); } catch (e) { c.replaceChildren(errorState(e)); } }
async function onboarding(m) {
  const o = await api('GET', sp('/onboarding')); m.append(pageHeader('Configuração inicial da loja', 'Checklist de abertura: perfil, presença, negócio, identidade, tema e confirmação. Concluir NÃO publica a loja.'));
  m.append(h('div', { class: 'row' }, o.steps.map((s) => h('span', { class: `bd ${o.done.includes(s) ? 'ok' : o.next === s ? 'in' : ''}` }, s))));
  if (o.status === 'provisioned') return m.append(h('div', { class: 'alert in', style: null }, 'Configuração concluída (privada, não publicada).'));
  const FF = { profile: [['fullName', 'Nome completo'], ['email', 'E-mail'], ['phone', 'Telefone'], ['document', 'CPF/CNPJ (opcional)']], presence: [['website', 'Site (https, opcional)'], ['instagram', 'Instagram (https, opcional)']], billing: [['monthlyRevenue', 'Faturamento mensal (0-5k, 5k-20k, 20k-100k, 100k-500k, 500k+)']], business: [['type', 'Modalidade (physical, digital, dropshipping, services, mixed)'], ['category', 'Segmento']], identity: [['storeName', 'Nome da loja'], ['primaryColor', 'Cor principal (#rrggbb)'], ['slogan', 'Slogan']], theme: [['family', 'Tema'], ['mode', 'Modo (light, dark, auto)']], confirm: [] };
  const step = o.next; if (!step) return; const D = o.data ?? {};
  const fields = FF[step].map(([n, label]) => ({ n, label, def: D[step]?.[n] }));
  m.append(h('div', { class: 'card pad', style: null }, h('h3', {}, `Etapa: ${step}`), step === 'confirm' ? h('p', {}, 'Ao confirmar, a loja é provisionada em modo privado. Nada é publicado, cobrado ou conectado.') : null, h('button', { class: 'btn pri', id: 'onb-go', onclick: () => step === 'confirm' ? act(() => api('POST', sp('/onboarding/confirm'), { confirm: true }), 'Loja provisionada (privada).').then(async (r) => { if (r) { await loadStores(); shell(); route(); } }) : formModal({ title: `Etapa: ${step}`, fields, submit: async (b) => { if (step === 'presence') b.sellsOnline = true; await api('POST', sp(`/onboarding/${step}`), b); await loadStores(); shell(); route(); } }) }, step === 'confirm' ? 'Confirmar e provisionar (privado)' : 'Preencher etapa')));
}
async function referral(m) { m.append(pageHeader('Convide e ganhe', 'Programa de indicação da loja.')); const box = h('div', {}); m.append(box); const { renderTab: rt } = await import('./kit.js'); await rt(box, { path: '/referrals' }, {}); }
async function route() {
  const m = main(); if (!m) return; const [, k, tid] = location.hash.match(/^#\/([^/]+)\/?([^/]*)/) ?? []; const wrap = h('div', { class: 'wrap' }); m.replaceChildren(wrap); document.getElementById('app')?.querySelector('.side')?.replaceWith(menu());
  if (k === 'onboarding' && !S.me.operator) { try { await onboarding(wrap); } catch (e) { wrap.append(errorState(e)); } return; }
  if (k === 'convite' && !S.me.operator) return referral(wrap);
  const pg = pages().find((p) => p.k === k); if (!pg) return wrap.append(h('h1', {}, 'Página não encontrada'));
  if (!can(pg.perm)) return wrap.append(pageHeader(pg.t), h('div', { class: 'alert' }, 'Seu perfil nesta loja não tem permissão para esta área. O servidor também bloqueia o acesso direto.'));
  if (!S.me.operator && !S.storeId) return wrap.append(pageHeader(pg.t), empty({ icon: '🏬', title: 'Nenhuma loja disponível', text: 'Este usuário não tem loja ativa.' }));
  const tab = pg.tabs.find((t) => t.id === tid) ?? pg.tabs[0]; wrap.append(pageHeader(pg.t, pg.d));
  if (pg.tabs.length > 1) wrap.append(h('nav', { class: 'tabs', 'aria-label': 'Seções' }, pg.tabs.map((t) => h('a', { href: hashOf(pg, t.id), class: t.id === tab.id ? 'on' : '', 'aria-current': t.id === tab.id ? 'page' : null }, t.label))));
  const box = h('div', { id: 'tab-box' }); wrap.append(box); await renderTab(box, tab, { page: pg });
}
window.addEventListener('hashchange', () => { if (S.token) { route(); } });
loginView();

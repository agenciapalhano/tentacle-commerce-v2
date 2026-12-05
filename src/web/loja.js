// Tentacle Commerce — painel da loja (lojista / funcionario) e Master. A autorizacao REAL esta no servidor;
// aqui a interface apenas esconde o que o servidor negaria (perfil da loja ativa em /api/stores/:id/me). Sessao so em memoria.
import { installExt } from '/loja-ext.js';
import { installExt2 } from '/loja-ext2.js';
import { installExt3 } from '/loja-ext3.js';
import { installExt4 } from '/loja-ext4.js';
import { installExt5 } from '/loja-ext5.js';
import { installExt6 } from '/loja-ext6.js';
const S = { token: null, me: null, stores: [], storeId: null, perm: new Set(), profile: '', path: '/loja', orderQ: {}, retry: null };
const $ = (id) => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'value') el.value = v; else el.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c))); return el; };
const money = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const when = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '—');
const flash = (m, err = false) => { const f = $('flash'); f.textContent = m ?? ''; f.className = err ? 'flash err' : 'flash'; };
const MSG = { FORBIDDEN: 'Sem permissão para esta ação.', NOT_FOUND: 'Não encontrado.', CONFLICT: 'Conflito: o estado atual não permite esta ação.', BAD_REQUEST: 'Dados inválidos.', UNAUTHENTICATED: 'Sessão inválida ou expirada.', QUOTA_EXCEEDED: 'Limite atingido.', RATE_LIMITED: 'Muitas tentativas. Aguarde.' };

async function api(method, path, body, headers = {}) {
  const r = await fetch(path, { method, headers: { ...(S.token ? { Authorization: `Bearer ${S.token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* corpo nao JSON */ }
  if (!r.ok) { const e = new Error(j?.error?.message ?? MSG[j?.error?.code] ?? `erro ${r.status}`); e.status = r.status; e.code = j?.error?.code; throw e; }
  return j;
}
// Executa uma acao; se o servidor pedir MFA, mostra o formulario e repete UMA vez.
async function act(fn, okMsg) {
  try { const r = await fn(); if (okMsg) { flash(okMsg); S.keep = true; } return r; } catch (e) {
    if (e.code === 'MFA_REQUIRED') { S.retry = fn; $('mfa').hidden = false; $('view').hidden = true; $('mfa-code').focus(); flash('Confirme o código do autenticador para continuar.', true); return undefined; }
    if (e.status === 401 && S.token) { logout(); flash('Sessão encerrada. Entre novamente.', true); return undefined; }
    flash(e.message, true); return undefined;
  }
}

// ------------------------------------------------------------------ menu (hierarquia de referencia, itens proprios)
// status: 'ok' implementado nesta versao; 'plan' planejado (nao simula dados). ids = requisitos da matriz de rastreabilidade.
const MENU = [
  { k: 'dashboard', t: 'Dashboard', st: 'ok' },
  { k: 'products', t: 'Produtos', perm: 'catalog.read', st: 'ok', ids: ['Q-CAT', 'PRO-01..07'] },
  { g: 'Vendas', items: [
    { k: 'orders', t: 'Pedidos', perm: 'orders.read', st: 'ok', ids: ['PED-03', 'PED-02'] },
    { k: 'abandoned', t: 'Abandonados', perm: 'abandoned.read', st: 'plan', ids: ['COM-02'] },
    { k: 'customers', t: 'Clientes', perm: 'customers.read', st: 'plan', ids: ['PED-05', 'PED-10'] }] },
  { g: 'Loja virtual', items: [
    { k: 'themes', t: 'Temas', perm: 'themes.read', st: 'plan', ids: ['LOJ-*', 'R07 Theme Studio'] }, { k: 'collections', t: 'Coleções', perm: 'catalog.read', st: 'plan', ids: ['PRO-*'] },
    { k: 'pages', t: 'Páginas', perm: 'themes.read', st: 'plan', ids: ['LOJ-*'] }, { k: 'menus', t: 'Menus', perm: 'themes.read', st: 'plan', ids: ['LOJ-*'] },
    { k: 'settings', t: 'Preferências', perm: 'store.read', st: 'ok', ids: ['LOJ-*', 'ACC-*'] }, { k: 'reviews', t: 'Avaliações', perm: 'catalog.read', st: 'plan', ids: ['LOJ-*'] },
    { k: 'live', t: 'Live View', perm: 'orders.read', st: 'plan', ids: ['LOJ-*'] }] },
  { k: 'checkouts', t: 'Checkouts', perm: 'checkout.read', st: 'plan', ids: ['CHK-01..12'] },
  { k: 'shipping', t: 'Fretes', perm: 'shipping.read', st: 'plan', ids: ['PED-01', 'PED-06'] },
  { k: 'domains', t: 'Domínios', perm: 'store.configure', st: 'plan', ids: ['ADM-15', 'DNS'] },
  { g: 'Marketing', items: ['Cupons', 'Order Bumps', 'Upsell', 'Brindes', 'Relatórios', 'Pixels'].map((t) => ({ k: `mkt-${t}`, t, perm: 'marketing.write', st: 'plan', ids: ['MA-*', 'PED-04'] })) },
  { g: 'Sistema', items: [
    { k: 'payments', t: 'Pagamentos', perm: 'payments.read', st: 'plan', ids: ['PG-*'] }, { k: 'staff', t: 'Funcionários', perm: 'staff.manage', st: 'ok', ids: ['ACC-*', 'ADM-04'] },
    { k: 'plans', t: 'Planos e Taxas', perm: 'finance.read', st: 'plan', ids: ['ACC-*', 'ADM-05'] }, { k: 'webhooks', t: 'Webhooks', perm: 'store.configure', st: 'plan', ids: ['PED-09'] },
    { k: 'emails', t: 'E-mails', perm: 'store.configure', st: 'plan', ids: ['COM-*'] }] },
  { k: 'apps', t: 'Apps', perm: 'apps.manage', st: 'plan', ids: ['APP-01..05'] },
  { k: 'invite', t: 'Convide e Ganhe', perm: 'store.read', st: 'plan', ids: ['Indicação'] },
  { k: 'onboarding', t: 'Configuração inicial', perm: 'store.configure', st: 'ok', ids: ['Onboarding'] },
  { k: 'kraken', t: 'Kraken', perm: 'store.read', st: 'plan', ids: ['IA'] },
];
const MASTER = [
  { k: 'm-overview', t: 'Visão geral', st: 'ok', ids: ['ADM-01'] }, { k: 'm-orgs', t: 'Lojistas', st: 'ok', ids: ['ADM-02'] }, { k: 'm-stores', t: 'Multiloja', st: 'ok', ids: ['ADM-03'] },
  { k: 'm-staff', t: 'Usuários e permissões', st: 'ok', ids: ['ADM-04'] }, { k: 'm-audit', t: 'Segurança e auditoria', st: 'ok', ids: ['ADM-16'] }, { k: 'm-sections', t: 'Centrais ADM-01 a 17', st: 'ok', ids: ['ADM-*'] },
];
const can = (p) => !p || S.me?.operator || S.perm.has(p);
const flat = (m) => m.flatMap((x) => (x.items ? x.items : [x]));
const findItem = (k) => flat([...MENU, ...MASTER]).find((i) => i.k === k);

function renderMenu() {
  const side = $('side'); side.replaceChildren(); const cur = S.path.replace(/^\/loja\/?/, '') || 'dashboard';
  const item = (i, sub) => h('button', { class: `mi${sub ? ' sub' : ''}${cur === i.k ? ' on' : ''}`, 'aria-current': cur === i.k ? 'page' : null, onclick: () => go(i.k) }, h('span', { class: `dot ${i.st === 'ok' ? 'ok' : ''}`, 'aria-hidden': 'true' }), i.t, i.st === 'plan' ? h('span', { class: 'tag' }, 'planejado') : null);
  const build = (menu) => { for (const x of menu) { if (x.items) { const its = x.items.filter((i) => can(i.perm)); if (its.length) { side.append(h('div', { class: 'grp' }, x.g)); its.forEach((i) => side.append(item(i, true))); } } else if (can(x.perm)) side.append(item(x, false)); } };
  if (S.me?.operator) { side.append(h('div', { class: 'grp' }, 'Master da operadora')); build(MASTER); } else build(MENU);
  side.hidden = false; $('menu-btn').hidden = false; if (!S.menuInit) { S.menuInit = true; const small = matchMedia('(max-width: 860px)').matches; side.classList.toggle('closed', small); $('menu-btn').setAttribute('aria-expanded', String(!small)); }
}
function go(k, replace = false) { const p = `/loja/${k}`; if (replace) history.replaceState({}, '', p); else if (location.pathname !== p) history.pushState({}, '', p); S.path = p; route(); $('main').focus(); $('side').classList.add('closed'); $('menu-btn').setAttribute('aria-expanded', 'false'); }

// ------------------------------------------------------------------ sessao e loja ativa
async function loadMe() { S.me = await api('GET', '/api/me'); $('who').textContent = S.me.id; $('logout-btn').hidden = false; }
async function loadStores() {
  S.stores = S.me.operator ? [] : await api('GET', '/api/stores');
  const sel = $('store-select'); sel.replaceChildren(...S.stores.map((s) => h('option', { value: s.id, selected: s.id === S.storeId }, `${s.name}${s.state === 'blocked' ? ' (bloqueada)' : ''}`)));
  $('store-pick-wrap').hidden = S.me.operator || !S.stores.length;
  if (!S.stores.some((s) => s.id === S.storeId)) S.storeId = S.stores[0]?.id ?? null; sel.value = S.storeId ?? '';
  await loadPerms();
}
async function loadPerms() { S.perm = new Set(); S.profile = ''; if (!S.storeId) return; try { const m = await api('GET', `/api/stores/${S.storeId}/me`); S.perm = new Set(m.permissions); S.profile = m.profile; } catch (e) { flash(e.message, true); } }
async function start() {
  await loadMe(); await loadStores(); $('gate').hidden = true; $('view').hidden = false; $('mfa').hidden = true;
  const k = location.pathname.replace(/^\/loja\/?/, ''); S.path = S.me.operator ? (k.startsWith('m-') ? `/loja/${k}` : '/loja/m-overview') : (k && !k.startsWith('m-') ? `/loja/${k}` : '/loja/dashboard'); history.replaceState({}, '', S.path); route();
}
function logout() { api('POST', '/api/logout').catch(() => {}); S.token = null; S.menuInit = false; S.me = null; S.stores = []; S.storeId = null; S.perm = new Set(); $('side').hidden = true; $('view').hidden = true; $('view').replaceChildren(); $('gate').hidden = false; $('mfa').hidden = true; $('logout-btn').hidden = true; $('who').textContent = ''; $('store-pick-wrap').hidden = true; $('p').value = ''; history.replaceState({}, '', '/loja'); }

// ------------------------------------------------------------------ roteamento
async function route() {
  renderMenu(); if (S.keep) S.keep = false; else flash(''); const k = S.path.replace(/^\/loja\/?/, '') || 'dashboard'; const item = findItem(k); const v = $('view'); v.replaceChildren(); v.hidden = false;
  if (!item) return v.append(h('h1', {}, 'Página não encontrada'));
  if (!can(item.perm)) return v.append(h('h1', {}, item.t), h('div', { class: 'callout' }, 'Seu perfil nesta loja não tem permissão para esta área. O servidor também bloqueia o acesso direto.'));
  if (!S.me.operator && !S.storeId && k !== 'dashboard') return v.append(h('h1', {}, item.t), h('p', { class: 'muted' }, 'Nenhuma loja disponível para este usuário.'));
  const fn = VIEWS[k]; if (fn) { try { await fn(v, item); } catch (e) { if (e.code === 'MFA_REQUIRED') { await act(async () => { throw e; }); } else if (e.status === 401 && S.token) { logout(); flash('Sessão encerrada ou acesso revogado. Entre novamente.', true); } else flash(e.message, true); } } else planned(v, item);
}
function planned(v, item) { v.append(h('h1', {}, item.t), h('p', { class: 'lead' }, 'Módulo ainda não implementado nesta versão.'), h('div', { class: 'callout' }, `Estado: PLANEJADO. Rastreável aos requisitos: ${item.ids?.join(', ') ?? '—'}. Nenhum dado de demonstração é exibido para não simular funcionalidade (ver matriz de rastreabilidade).`)); }
const table = (cols, rows, onRow) => h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, rows.map((r) => h('tr', { class: onRow ? 'click' : null, tabindex: onRow ? '0' : null, onclick: onRow ? () => onRow(r) : null, onkeydown: onRow ? (e) => { if (e.key === 'Enter') onRow(r); } : null }, r.cells.map((c) => h('td', {}, c)))))));
const field = (id, label, val = '', attrs = {}) => h('div', { class: 'fill' }, h('label', { for: id }, label), h('input', { id, value: val, ...attrs }));
const stateBadge = (st, label) => h('span', { class: `badge ${['approved', 'delivered', 'shipped'].includes(st) ? 'ok' : ['declined', 'cancelled', 'refunded'].includes(st) ? 'bad' : 'warn'}` }, label);

// ------------------------------------------------------------------ views do lojista
const VIEWS = {
  async dashboard(v) {
    v.append(h('h1', {}, 'Dashboard'), h('p', { class: 'lead' }, S.me.operator ? '' : `Loja ativa: ${S.stores.find((s) => s.id === S.storeId)?.name ?? '—'}`));
    if (!S.storeId) return v.append(h('div', { class: 'callout' }, 'Você ainda não tem lojas. Peça acesso ao titular ou crie a primeira loja.'));
    if (!S.perm.has('orders.read') && !S.perm.has('store.read')) return v.append(h('div', { class: 'callout' }, 'Seu perfil não inclui indicadores. Use o menu para as áreas liberadas.'));
    if (S.perm.has('orders.read')) { const r = await api('GET', `/api/stores/${S.storeId}/orders?limit=1`); v.append(h('div', { class: 'grid' }, Object.entries(r.counts).map(([k, n]) => h('div', { class: 'card kpi' }, h('b', {}, n), h('span', {}, k))), h('div', { class: 'card kpi' }, h('b', {}, r.total), h('span', {}, 'pedidos no total')))); }
    const s = S.stores.find((x) => x.id === S.storeId); if (s && S.perm.has('catalog.read')) v.append(h('div', { class: 'grid' }, [['Produtos', s.products], ['Estoque baixo', s.lowStock], ['Receita paga (teste)', money(s.paidCents)]].map(([l, n]) => h('div', { class: 'card kpi' }, h('b', {}, n), h('span', {}, l)))));
    if (s?.onboarding !== 'provisioned' && S.perm.has('store.configure')) v.append(h('div', { class: 'callout' }, 'A configuração inicial desta loja não foi concluída. ', h('button', { class: 'btn', onclick: () => go('onboarding') }, 'Continuar configuração')));
  },
  async products(v) {
    v.append(h('h1', {}, 'Produtos')); const ps = await api('GET', `/api/stores/${S.storeId}/products`);
    v.append(ps.length ? table(['SKU', 'Título', 'Preço', 'Estoque', 'Status'], ps.map((p) => ({ cells: [p.sku, p.title, money(p.priceCents), p.variants.reduce((a, x) => a + x.stock, 0), p.status] }))) : h('p', { class: 'muted' }, 'Nenhum produto.'));
    v.append(h('p', { class: 'muted' }, 'Cadastro completo (variantes, mídia, SEO, importação) é o módulo do próximo bloco; esta lista é somente leitura.'));
  },
  async orders(v) {
    v.append(h('h1', {}, 'Pedidos'), h('p', { class: 'lead' }, 'Ciclo de vida de 10 estados. Cada mudança manual exige observação e fica na linha do tempo.'));
    const q = S.orderQ; const states = await api('GET', `/api/stores/${S.storeId}/orders/states`);
    const qs = new URLSearchParams(Object.entries(q).filter(([, x]) => x)).toString(); const r = await api('GET', `/api/stores/${S.storeId}/orders?${qs || 'limit=50'}`);
    const sel = h('select', { id: 'f-state', 'aria-label': 'Estado' }, h('option', { value: '' }, 'Todos os estados'), states.map((s) => h('option', { value: s, selected: q.state === s }, `${s} (${r.counts[s] ?? 0})`)));
    const txt = h('input', { id: 'f-q', value: q.q ?? '', placeholder: 'ID, SKU ou cliente', 'aria-label': 'Buscar' });
    v.append(h('div', { class: 'row' }, h('div', {}, h('label', { for: 'f-state' }, 'Estado'), sel), h('div', { class: 'fill' }, h('label', { for: 'f-q' }, 'Busca'), txt), h('button', { class: 'btn primary', onclick: () => { S.orderQ = { state: sel.value, q: txt.value }; route(); } }, 'Filtrar')));
    v.append(r.items.length ? table(['Pedido', 'Estado', 'Total', 'Criado em'], r.items.map((o) => ({ id: o.id, cells: [h('span', { class: 'mono' }, o.id), stateBadge(o.state, o.label), money(o.totalCents), when(o.createdAt)] })), (row) => orderDetail(row.id)) : h('p', { class: 'muted' }, 'Nenhum pedido encontrado.'));
    v.append(h('div', { id: 'order-detail' })); if (S.openOrder) await orderDetail(S.openOrder);
  },
  async settings(v) {
    v.append(h('h1', {}, 'Preferências da loja')); const st = await api('GET', `/api/stores/${S.storeId}/settings`); const d = st.data; const w = S.perm.has('store.configure') || S.profile === 'owner' || S.profile === 'org-role';
    const f = (id, l, val, a) => field(id, l, val ?? '', { ...(w ? {} : { disabled: true }), ...a });
    v.append(h('div', { class: 'card' }, h('div', { class: 'row' }, f('s-name', 'Nome da loja', S.stores.find((s) => s.id === S.storeId)?.name), f('s-legal', 'Razão social', d.legalName), f('s-doc', 'CPF/CNPJ', d.document)),
      h('div', { class: 'row' }, f('s-email', 'E-mail', d.email), f('s-phone', 'Telefone', d.phone), f('s-color', 'Cor principal', d.primaryColor ?? '#2f6fed', { maxlength: 7 })),
      h('div', { class: 'row' }, f('s-slogan', 'Slogan', d.slogan), f('s-site', 'Site (https)', d.website), f('s-insta', 'Instagram (https)', d.instagram)),
      h('div', { class: 'row' }, f('s-tz', 'Fuso horário', d.timezone ?? 'America/Sao_Paulo'), f('s-loc', 'Idioma', d.locale ?? 'pt-BR')),
      w ? h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: saveSettings(st.version) }, 'Salvar preferências')) : h('p', { class: 'muted' }, 'Somente leitura para o seu perfil.'), h('p', { class: 'muted' }, `Versão ${st.version} · atualizado em ${when(st.updatedAt)}`)));
  },
  async onboarding(v) {
    const o = await api('GET', `/api/stores/${S.storeId}/onboarding`); v.append(h('h1', {}, 'Configuração inicial da loja'), h('p', { class: 'lead' }, 'Etapas 1–5 seguem o fluxo documentado; 6 (tema) e 7 (confirmação) são proposta própria. Concluir NÃO publica a loja: provisiona o ambiente privado.'));
    v.append(h('div', { class: 'steps' }, o.steps.map((s) => h('span', { class: `badge${o.next === s ? ' on' : o.done.includes(s) ? ' ok' : ''}` }, s))));
    if (o.status === 'provisioned') return v.append(h('div', { class: 'callout' }, 'Configuração concluída (privada, não publicada).'));
    const D = o.data; const F = {
      profile: [['fullName', 'Nome completo'], ['email', 'E-mail'], ['phone', 'Telefone'], ['document', 'CPF/CNPJ (opcional)']], presence: [['website', 'Site (https, opcional)'], ['instagram', 'Instagram (https, opcional)']],
      billing: [['monthlyRevenue', 'Faturamento mensal (0-5k, 5k-20k, 20k-100k, 100k-500k, 500k+)']], business: [['type', 'Tipo (physical, digital, dropshipping, services, mixed)'], ['category', 'Categoria']],
      identity: [['storeName', 'Nome da loja'], ['primaryColor', 'Cor principal (#rrggbb)'], ['slogan', 'Slogan (opcional)']], theme: [['family', 'Família de tema'], ['mode', 'Modo (light, dark, auto)']], confirm: [],
    };
    const step = o.next; if (!step) return; const box = h('div', { class: 'card' }, h('h2', {}, `Etapa: ${step}`)); const inputs = {};
    for (const [k, l] of F[step]) { inputs[k] = h('input', { id: `o-${k}`, value: D[step]?.[k] ?? '' }); box.append(h('label', { for: `o-${k}` }, l), inputs[k]); }
    if (step === 'confirm') box.append(h('p', {}, 'Ao confirmar, a loja é provisionada em modo privado. Nada é publicado, cobrado ou conectado.'));
    box.append(h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: async () => { const body = Object.fromEntries(Object.entries(inputs).map(([k, el]) => [k, el.value])); if (step === 'presence') body.sellsOnline = true; if (step === 'confirm') body.confirm = true; const r = await act(() => api('POST', `/api/stores/${S.storeId}/onboarding/${step}`, body), 'Etapa salva.'); if (r) { await loadStores(); route(); } } }, step === 'confirm' ? 'Confirmar e provisionar (privado)' : 'Salvar e continuar'))); v.append(box);
  },
  async staff(v) {
    v.append(h('h1', {}, 'Funcionários'), h('p', { class: 'lead' }, 'Convites de uso único (10 minutos) e acesso restrito por loja e perfil. O servidor decide cada acesso.'));
    const profiles = await api('GET', '/api/tenancy/profiles').catch(() => []); const isOwner = S.me.roles.includes('owner');
    const pf = h('select', { id: 'i-profile', 'aria-label': 'Perfil' }, profiles.filter((p) => p.id !== 'admin' || isOwner).map((p) => h('option', { value: p.id, selected: p.id === 'employee' }, `${p.name} (${p.id})`)));
    const lab = h('input', { id: 'i-label', placeholder: 'Rótulo opcional', 'aria-label': 'Rótulo' }); const out = h('div', { id: 'invite-out' });
    v.append(h('div', { class: 'card' }, h('h2', {}, 'Novo convite'), h('div', { class: 'row' }, h('div', {}, h('label', { for: 'i-profile' }, 'Perfil'), pf), h('div', { class: 'fill' }, h('label', { for: 'i-label' }, 'Rótulo'), lab), h('button', { class: 'btn primary', onclick: async () => { const r = await act(() => api('POST', '/api/tenancy/invites', { storeIds: [S.storeId], profile: pf.value, label: lab.value }), 'Convite criado.'); if (r) { out.replaceChildren(h('div', { class: 'once' }, h('b', {}, 'Copie agora: o token não será exibido novamente. '), h('div', { class: 'mono', id: 'invite-token' }, r.token), h('div', { class: 'muted' }, `Link: ${location.origin}/loja/convite?token=${r.token} · expira em ${when(r.expiresAt)}`))); } } }, 'Gerar convite')), out));
    const members = await api('GET', `/api/stores/${S.storeId}/members`);
    v.append(h('h2', {}, 'Equipe desta loja'), members.length ? table(['Usuário', 'Perfil', 'Situação', 'Ações'], members.map((m) => ({ cells: [m.userId, m.profile, m.status + (m.userDisabled ? ' (identidade suspensa)' : ''), h('span', { class: 'row' }, m.status === 'active' ? h('button', { class: 'btn', onclick: () => member(m.userId, { status: 'suspended' }) }, 'Suspender') : null, m.status === 'suspended' ? h('button', { class: 'btn', onclick: () => member(m.userId, { status: 'active' }) }, 'Reativar') : null, m.status !== 'revoked' ? h('button', { class: 'btn danger', onclick: () => member(m.userId, { status: 'revoked' }) }, 'Revogar') : null)] }))) : h('p', { class: 'muted' }, 'Nenhum funcionário vinculado.'));
    if (isOwner) { const inv = await api('GET', '/api/tenancy/invites'); v.append(h('h2', {}, 'Convites'), inv.length ? table(['Rótulo', 'Perfil', 'Estado', 'Expira', ''], inv.map((i) => ({ cells: [i.label || '—', i.profile, i.status, when(i.expiresAt), i.status === 'pending' ? h('button', { class: 'btn danger', onclick: async () => { await act(() => api('POST', `/api/tenancy/invites/${i.id}/revoke`), 'Convite revogado.'); route(); } }, 'Revogar') : null] }))) : h('p', { class: 'muted' }, 'Nenhum convite.')); }
  },
  convite(v) { // publico
    const tok = new URLSearchParams(location.search).get('token') ?? ''; v.append(h('h1', {}, 'Aceitar convite'), h('div', { class: 'card narrow' }, field('a-user', 'Escolha seu usuário', ''), h('label', { for: 'a-pw' }, 'Senha (mín. 10, com maiúscula, minúscula, número e símbolo)'), h('input', { id: 'a-pw', type: 'password', autocomplete: 'new-password' }), h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: async () => { const r = await act(() => api('POST', '/api/invites/accept', { token: tok, userId: $('a-user').value, password: $('a-pw').value })); if (r) { v.replaceChildren(h('h1', {}, 'Convite aceito'), h('div', { class: 'once' }, h('b', {}, 'Guarde o segredo do autenticador (exibido uma vez): '), h('div', { class: 'mono', id: 'totp' }, r.totpSecret)), h('p', {}, 'Agora entre com seu usuário e senha.')); } } }, 'Criar acesso'))));
  },
};
const member = async (uid, body) => { await act(() => api('POST', `/api/stores/${S.storeId}/members/${uid}`, body), 'Acesso atualizado.'); route(); };
const saveSettings = (ver) => async () => {
  const g = (i) => $(i).value; const data = { legalName: g('s-legal'), email: g('s-email'), phone: g('s-phone'), primaryColor: g('s-color'), slogan: g('s-slogan'), website: g('s-site'), instagram: g('s-insta'), timezone: g('s-tz'), locale: g('s-loc'), document: g('s-doc') };
  for (const k of Object.keys(data)) if (data[k] === '' && !['legalName', 'slogan', 'website', 'instagram', 'document', 'email', 'phone'].includes(k)) delete data[k];
  const nm = g('s-name'); const cur = S.stores.find((s) => s.id === S.storeId)?.name;
  if (nm && nm !== cur) { const r = await act(() => api('PUT', `/api/stores/${S.storeId}`, { name: nm })); if (!r) return; }
  const r = await act(() => api('PUT', `/api/stores/${S.storeId}/settings`, { data, ifVersion: ver }), 'Preferências salvas.'); if (r) { await loadStores(); await route(); }
};
async function orderDetail(id) {
  S.openOrder = id;
  const box = $('order-detail'); box.replaceChildren(); const o = await api('GET', `/api/stores/${S.storeId}/orders/${id}`).catch((e) => { flash(e.message, true); return null; }); if (!o) return;
  const w = S.perm.has('orders.write'); const rf = S.perm.has('orders.refund');
  box.append(h('div', { class: 'card', id: 'od' }, h('h2', {}, `Pedido ${o.id}`), h('p', {}, stateBadge(o.state, o.label), ` · ${money(o.totalCents)} · pagamento: ${o.paymentStatus}`),
    table(['SKU', 'Qtd', 'Unitário'], o.items.map((l) => ({ cells: [l.sku, l.qty, money(l.unitCents)] }))),
    h('h2', {}, 'Linha do tempo'), h('ul', { class: 'timeline' }, o.timeline.length ? o.timeline.map((t) => h('li', {}, `${when(t.at)} · ${t.actor} · ${t.source}: ${t.from}→${t.to}${t.note ? ` — ${t.note}` : ''}`)) : h('li', { class: 'muted' }, 'Sem eventos.')),
    o.tracking.length ? h('p', {}, `Rastreio: ${o.tracking.map((t) => t.code).join(' ← ')}`) : null,
    w ? h('div', {}, h('h2', {}, 'Atualizar'), h('div', { class: 'row' }, h('div', {}, h('label', { for: 'od-to' }, 'Novo estado'), h('select', { id: 'od-to' }, ['picking', 'invoiced', 'delivered', ...(rf ? ['cancelled', 'refunded'] : [])].map((s) => h('option', { value: s }, s)))), field('od-note', 'Observação (obrigatória)', ''), h('button', { class: 'btn primary', onclick: async () => { const r = await act(() => api('POST', `/api/stores/${S.storeId}/orders/${id}/state`, { to: $('od-to').value, note: $('od-note').value }), 'Estado atualizado.'); if (r) await route(); } }, 'Aplicar')),
      h('div', { class: 'row' }, field('od-code', 'Código de rastreio', '', { maxlength: 40 }), h('button', { class: 'btn', onclick: async () => { const r = await act(() => api('POST', `/api/stores/${S.storeId}/orders/${id}/tracking`, { code: $('od-code').value }), 'Rastreio registrado.'); if (r) await route(); } }, 'Informar rastreio')),
      h('div', { class: 'row' }, field('od-nota', 'Nota interna', ''), h('button', { class: 'btn', onclick: async () => { const r = await act(() => api('POST', `/api/stores/${S.storeId}/orders/${id}/notes`, { note: $('od-nota').value }), 'Nota adicionada.'); if (r) await route(); } }, 'Adicionar nota'))) : h('p', { class: 'muted' }, 'Perfil de consulta: sem ações de edição.')));
}

// ------------------------------------------------------------------ views do Master
const reasonPrompt = (label) => { const r = window.prompt(label); return r && r.trim().length >= 5 ? r.trim() : null; };
Object.assign(VIEWS, {
  async 'm-overview'(v) { const o = await api('GET', '/api/master/overview'); v.append(h('h1', {}, 'Visão geral da operadora'), h('p', { class: 'lead' }, 'ADM-01 (parcial). GMV e receita da operadora são domínios separados e ainda não calculados.'), h('div', { class: 'grid' }, [['Lojistas', o.orgs.total], ['Lojistas suspensos', o.orgs.suspended], ['Lojas', o.stores.total], ['Lojas bloqueadas', o.stores.blocked], ['Lojas provisionadas', o.stores.provisioned], ['Funcionários', o.staff.total], ['Convites pendentes', o.staff.pendingInvites]].map(([l, n]) => h('div', { class: 'card kpi' }, h('b', {}, n), h('span', {}, l)))), h('div', { class: 'callout' }, o.financial.note)); },
  async 'm-orgs'(v) {
    v.append(h('h1', {}, 'Lojistas'), h('p', { class: 'lead' }, 'ADM-02. Bloqueio e reativação exigem motivo e MFA; nunca exibe senhas ou chaves.')); const rows = await api('GET', '/api/master/orgs');
    const idf = h('input', { id: 'n-id', placeholder: 'id-da-organizacao', 'aria-label': 'Id' }); const nm = h('input', { id: 'n-name', placeholder: 'Nome', 'aria-label': 'Nome' }); const ow = h('input', { id: 'n-owner', placeholder: 'usuario-titular', 'aria-label': 'Titular' }); const out = h('div', { id: 'org-out' });
    v.append(h('div', { class: 'card' }, h('h2', {}, 'Nova organização'), h('div', { class: 'row' }, h('div', { class: 'fill' }, idf), h('div', { class: 'fill' }, nm), h('div', { class: 'fill' }, ow), h('button', { class: 'btn primary', onclick: async () => { const r = await act(() => api('POST', '/api/master/orgs', { id: idf.value, name: nm.value, ownerId: ow.value }), 'Organização criada.'); if (r) out.replaceChildren(h('div', { class: 'once' }, h('b', {}, 'Entregue ao titular por canal seguro (exibido uma vez): '), h('div', { class: 'mono', id: 'org-pass' }, `usuário ${r.owner.id} · senha provisória ${r.owner.temporaryPassword} · TOTP ${r.owner.totpSecret}`))); } }, 'Criar')), out));
    v.append(table(['Id', 'Nome', 'Situação', 'Lojas / limite', 'Usuários', 'Ações'], rows.map((o) => ({ cells: [o.id, o.name, h('span', { class: `badge ${o.status === 'active' ? 'ok' : 'bad'}` }, o.status), `${o.stores} / ${o.storeLimit}`, o.users, h('button', { class: `btn${o.status === 'active' ? ' danger' : ''}`, onclick: async () => { const reason = reasonPrompt(`Motivo (mín. 5 caracteres) para ${o.status === 'active' ? 'suspender' : 'reativar'} ${o.id}:`); if (!reason) return; await act(() => api('POST', `/api/master/orgs/${o.id}/status`, { status: o.status === 'active' ? 'suspended' : 'active', reason }), 'Situação atualizada.'); route(); } }, o.status === 'active' ? 'Suspender' : 'Reativar')] }))));
  },
  async 'm-stores'(v) { v.append(h('h1', {}, 'Multiloja'), h('p', { class: 'lead' }, 'ADM-03. Bloquear uma loja não afeta as demais nem apaga dados.')); const rows = await api('GET', '/api/master/stores'); v.append(table(['Loja', 'Organização', 'Ambiente', 'Plano', 'Onboarding', 'Situação', ''], rows.map((s) => ({ cells: [s.name, s.orgId, s.environment, s.plan, s.onboarding, h('span', { class: `badge ${s.state === 'active' ? 'ok' : 'bad'}` }, s.state), h('button', { class: 'btn', onclick: async () => { const reason = reasonPrompt(`Motivo (mín. 5 caracteres) para ${s.state === 'active' ? 'bloquear' : 'desbloquear'} ${s.name}:`); if (!reason) return; await act(() => api('POST', `/api/master/stores/${s.id}/state`, { status: s.state === 'active' ? 'blocked' : 'active', reason }), 'Loja atualizada.'); route(); } }, s.state === 'active' ? 'Bloquear' : 'Desbloquear')] })))); },
  async 'm-staff'(v) { v.append(h('h1', {}, 'Usuários e permissões'), h('p', { class: 'lead' }, 'ADM-04 (parcial): equipe dos lojistas. Equipe interna da operadora usa os papéis owner/member/viewer.')); const rows = await api('GET', '/api/master/staff'); v.append(rows.length ? table(['Usuário', 'Organização', 'Situação', 'Vínculos'], rows.map((u) => ({ cells: [u.id, u.orgId, u.disabled ? 'suspenso' : 'ativo', u.memberships.map((m) => `${m.storeId}:${m.profile}:${m.status}`).join(', ') || '—'] }))) : h('p', { class: 'muted' }, 'Nenhum funcionário.')); },
  async 'm-audit'(v) { v.append(h('h1', {}, 'Segurança e auditoria'), h('p', { class: 'lead' }, 'ADM-16 (parcial): busca por ação e resultado. Registros nunca contêm segredos.')); const act_ = h('input', { id: 'a-act', placeholder: 'prefixo da ação, ex.: master.', 'aria-label': 'Ação' }); const dec = h('select', { id: 'a-dec', 'aria-label': 'Resultado' }, ['', 'allow', 'deny'].map((x) => h('option', { value: x }, x || 'qualquer resultado'))); const box = h('div', { id: 'audit-rows' });
    const load = async () => { const rows = await api('GET', `/api/master/audit?${new URLSearchParams({ action: act_.value, decision: dec.value, limit: 100 })}`); box.replaceChildren(table(['Quando', 'Ator', 'Organização', 'Ação', 'Alvo', 'Resultado', 'Motivo'], rows.map((e) => ({ cells: [when(e.at), e.actor, e.org_id ?? '—', e.action, e.resource ?? '—', e.decision, e.reason ?? '—'] })))); };
    v.append(h('div', { class: 'row' }, h('div', { class: 'fill' }, act_), h('div', {}, dec), h('button', { class: 'btn primary', onclick: load }, 'Buscar')), box); await load(); },
  async 'm-sections'(v) { v.append(h('h1', {}, 'Centrais do Master (ADM-01 a ADM-17)'), h('p', { class: 'lead' }, 'Estado real de cada central. Nenhuma é apresentada como pronta sem implementação.')); const rows = await api('GET', '/api/master/sections'); v.append(table(['Id', 'Central', 'Estado', 'Observação'], rows.map((s) => ({ cells: [s.id, s.name, h('span', { class: `badge ${s.status === 'PARCIAL' ? 'warn' : 'bad'}` }, s.status), s.note] })))); },
});

// ------------------------------------------------------------------ eventos
$('login-btn').addEventListener('click', async () => {
  try { const r = await api('POST', '/api/login', { userId: $('u').value, password: $('p').value }); S.token = r.token; await start(); } catch (e) { flash(e.status === 401 ? 'Usuário ou senha inválidos.' : e.message, true); }
});
$('p').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('login-btn').click(); });
$('mfa-ok').addEventListener('click', async () => { try { await api('POST', '/api/mfa', { code: $('mfa-code').value }); $('mfa-code').value = ''; $('mfa').hidden = true; $('view').hidden = false; flash('Identidade confirmada.'); const f = S.retry; S.retry = null; if (f) await act(f, 'Ação concluída.'); route(); } catch (e) { flash(e.message, true); } });
$('mfa-cancel').addEventListener('click', () => { S.retry = null; $('mfa').hidden = true; $('view').hidden = false; flash(''); });
$('logout-btn').addEventListener('click', logout);
$('store-select').addEventListener('change', async (e) => { S.storeId = e.target.value; S.orderQ = {}; S.openOrder = null; await loadPerms(); await route(); });
$('theme-btn').addEventListener('click', () => { const r = document.documentElement; r.dataset.theme = r.dataset.theme === 'dark' ? 'light' : 'dark'; });
$('menu-btn').addEventListener('click', () => { const c = $('side').classList.toggle('closed'); $('menu-btn').setAttribute('aria-expanded', String(!c)); });
addEventListener('popstate', () => { if (S.token) { S.path = location.pathname; route(); } });
// convite publico (sem sessao): /loja/convite?token=...
if (/^\/loja\/convite\/?$/.test(location.pathname)) { $('gate').hidden = true; $('view').hidden = false; VIEWS.convite($('view')); }
installExt({ S, h, api, act, VIEWS, MENU, table, field, money, go, flash });
installExt2({ S, h, api, act, VIEWS, MENU, MASTER, table, field, money, go, flash });
installExt3({ S, h, api, act, VIEWS, MENU, table, field, money, go, flash });
installExt4({ S, h, api, act, VIEWS, MENU, MASTER, table, money, go, flash });
installExt5({ S, h, api, act, VIEWS, MENU, MASTER, table, money, go });
installExt6({ S, h, api, act, VIEWS, MENU, MASTER, table, money, go });

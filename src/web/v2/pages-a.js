// Paginas do lojista — Principal, Vendas, Loja virtual, Checkouts, Marketing. Contratos = rotas existentes ate 141ea4f.
import { S, h, api, sp, act, toast, money, when, badge, kpis, empty, errorState, loading, formModal, detailModal, modal, kv, barChart, pageHeader, normalize, dataTable } from './ui.js';
import { L, F, C, renderTab, openCreate, actPost, P, probe } from './kit.js';
const st = (...v) => v.map((x) => [x, x]);
const cents = (n, label, x = {}) => F(n, label, { cents: true, ...x });
const go = (hash) => { location.hash = hash; };
const stock = (p) => (p.variants ?? []).reduce((a, v) => a + (v.stock ?? 0), 0);
const prodFields = [F('sku', 'SKU', { req: true }), F('title', 'Título', { req: true }), cents('priceCents', 'Preço (R$)', { req: true }), F('stock', 'Estoque inicial', { type: 'number', def: 0 }), F('category', 'Categoria'), F('status', 'Status', { type: 'select', opts: st('active', 'draft', 'archived'), def: 'draft' }), F('seoTitle', 'Título SEO (até 70)'), F('description', 'Descrição', { type: 'textarea' })];
const prodCols = [['SKU', (p) => p.sku], ['Produto', (p) => p.title], ['Categoria', (p) => p.category || '—'], ['Preço', (p) => money(p.priceCents)], ['Estoque', (p) => String(stock(p))], ['Status', (p) => badge(p.status)]];

async function productEdit(p, reload) {
  const full = await api('GET', sp(`/products/${p.id}`));
  formModal({ title: `Editar ${full.title}`, fields: prodFields.filter((f) => f.n !== 'sku' && f.n !== 'stock'), init: full, submit: async (o) => { await api('PUT', sp(`/products/${p.id}`), { ...o, variants: full.variants }); await reload(); } });
}
function seoTab(p) { return formModal({ title: `SEO — ${p.title}`, fields: [F('title', 'Título SEO'), F('description', 'Meta descrição', { type: 'textarea' }), F('slug', 'Slug')], submit: (o) => api('PUT', sp(`/products/${p.id}/seo`), o) }); }
async function mediaModal(p) { const r = await api('GET', sp(`/products/${p.id}/media`)); const rows = normalize(r).rows; modal(`Mídia — ${p.title}`, rows.length ? dataTable({ rows, search: false }) : empty({ icon: '🖼️', title: 'Sem mídia', text: 'Adicione imagens do produto.' }), { actions: [{ label: 'Fechar', on: (c) => c() }, { label: 'Adicionar imagem', cls: 'pri', on: (c) => { c(); formModal({ title: 'Adicionar imagem', fields: [F('url', 'URL https da imagem', { req: true }), F('alt', 'Texto alternativo')], submit: (o) => api('POST', sp(`/products/${p.id}/media`), o) }); } }] }); }

async function orderDetail(r, reload) {
  const o = await api('GET', sp(`/orders/${r.id}`)); const body = h('div', {}, kv(Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v !== 'object' || v === null))));
  for (const k of Object.keys(o)) if (o[k] && typeof o[k] === 'object') body.append(h('h3', {}, k), Array.isArray(o[k]) && o[k].length && typeof o[k][0] === 'object' ? dataTable({ rows: o[k], search: false, pageSize: 8 }) : h('pre', { class: 'js mono' }, JSON.stringify(o[k], null, 1).slice(0, 2000)));
  modal(`Pedido ${o.number ?? o.id}`, body, { wide: true, actions: [
    { label: 'Atualizar estado', on: () => formModal({ title: 'Atualizar estado', fields: [F('to', 'Novo estado', { type: 'select', opts: st('picking', 'invoiced', 'delivered', 'cancelled', 'refunded') }), F('note', 'Observação (obrigatória)', { req: true })], submit: async (x) => { await api('POST', sp(`/orders/${r.id}/state`), x); await reload(); } }) },
    { label: 'Rastreio', on: () => formModal({ title: 'Informar rastreio', fields: [F('code', 'Código de rastreio', { req: true })], submit: async (x) => { await api('POST', sp(`/orders/${r.id}/tracking`), x); await reload(); } }) },
    { label: 'Nota interna', on: () => formModal({ title: 'Nota interna', fields: [F('note', 'Nota', { req: true, type: 'textarea' })], submit: (x) => api('POST', sp(`/orders/${r.id}/notes`), x) }) },
    { label: 'Fechar', on: (c) => c() }] });
}
async function customerDetail(r, reload) {
  const c = await api('GET', sp(`/customers/${r.id}`)); const body = h('div', {}, kv(Object.fromEntries(Object.entries(c).filter(([, v]) => typeof v !== 'object' || v === null))));
  for (const k of Object.keys(c)) if (Array.isArray(c[k]) && c[k].length && typeof c[k][0] === 'object') body.append(h('h3', {}, k === 'orders' ? 'Histórico de pedidos' : k), dataTable({ rows: c[k], search: false, pageSize: 6 }));
  modal(c.name ?? c.email ?? 'Cliente', body, { wide: true, actions: [{ label: 'Enviar mensagem', on: () => formModal({ title: 'Mensagem ao cliente (registrada, não enviada)', fields: [F('channel', 'Canal', { type: 'select', opts: st('internal', 'email', 'whatsapp', 'sms') }), F('purpose', 'Finalidade', { type: 'select', opts: st('service', 'marketing') }), F('body', 'Mensagem', { type: 'textarea', req: true })], submit: (x) => api('POST', sp(`/customers/${r.id}/messages`), x) }) },
    { label: 'Editar', on: () => formModal({ title: 'Editar cliente', fields: [F('name', 'Nome'), F('phone', 'Telefone'), F('email', 'E-mail')], init: c, submit: async (x) => { await api('PUT', sp(`/customers/${r.id}`), x); await reload(); } }) }, { label: 'Fechar', on: (x) => x() }] });
}
// Dashboard
async function dashboard(box) {
  const s = S.stores.find((x) => x.id === S.storeId);
  const [ord, live, fun, ann] = await Promise.all([S.perm.has('orders.read') ? api('GET', sp('/orders?limit=1')).catch(() => null) : null, api('GET', sp('/analytics/live')).catch(() => null), api('GET', sp('/analytics/funnel')).catch(() => null), api('GET', sp('/announcements')).catch(() => null)]);
  const counts = ord?.counts ?? {}; const paid = s?.paidCents ?? 0; const nOrders = ord?.total ?? 0;
  box.append(kpis({ vendasPagasCents: paid, pedidosTotal: nOrders, ...Object.fromEntries(Object.entries(counts).slice(0, 3)), produtos: s?.products ?? 0, estoqueBaixo: s?.lowStock ?? 0 }));
  const split = h('div', { class: 'split' });
  split.append(h('div', { class: 'card pad' }, h('h3', {}, 'Pedidos por estado'), Object.keys(counts).length ? barChart(Object.values(counts), Object.keys(counts)) : empty({ icon: '🧾', title: 'Sem pedidos ainda', text: 'Os pedidos de teste aparecem aqui.' }), h('div', { class: 'row mu' }, Object.entries(counts).map(([k, v]) => `${k}: ${v}`).join(' · '))));
  const fr = fun ? normalize(fun).rows : []; const stats = fun ? normalize(fun).stats : {};
  split.append(h('div', { class: 'card pad' }, h('h3', {}, 'Funil, conversão e abandono'), Object.keys(stats).length ? kpis(stats) : fr.length ? dataTable({ rows: fr, search: false, pageSize: 6 }) : h('p', { class: 'mu' }, 'Sem eventos de funil no período (visitantes e conversão dependem de tráfego real).'), h('p', { class: 'mu' }, 'Dados do ambiente de teste; nada é publicado.')));
  box.append(split);
  box.append(h('div', { class: 'card pad', style: null }, h('h3', {}, 'Ações rápidas'), h('div', { class: 'row' }, [['Novo produto', '#/produtos/todos'], ['Ver pedidos', '#/vendas/pedidos'], ['Criar cupom', '#/marketing/cupons'], ['Editar tema', '#/loja/temas'], ['Configurar pagamentos', '#/sistema/pagamentos'], ['Rastreio em massa', '#/vendas/pedidos']].map(([l, hs]) => h('a', { class: 'btn', href: hs }, l)))));
  box.lastChild.style.margin = '14px 0';
  const news = ann ? normalize(ann).rows : []; box.append(h('div', { class: 'card pad' }, h('h3', {}, 'Novidades e avisos'), news.length ? h('ul', {}, news.slice(0, 5).map((n) => h('li', {}, h('b', {}, n.title ?? n.subject ?? 'Aviso'), ' — ', n.body ?? n.text ?? ''))) : h('p', { class: 'mu' }, 'Nenhum aviso da operadora.')));
  if (live) { const ls = normalize(live).stats; if (Object.keys(ls).length) box.append(h('div', { class: 'card pad', style: null }, h('h3', {}, 'Ao vivo'), kpis(ls))); }
}
const MARKT = (title, text, steps, label, fields, path, extra = {}) => ({ empty: { icon: extra.icon ?? '🎯', title, text, steps }, create: C(label, label, path, fields) });
export const STORE = [
  { g: 'Principal', items: [
    { k: 'dashboard', t: 'Dashboard', i: '🏠', d: 'Resumo da operação da loja.', tabs: [{ id: 'resumo', label: 'Resumo', view: dashboard }] },
    { k: 'produtos', t: 'Produtos', i: '📦', d: 'Catálogo completo: produtos, categorias, coleções, estoque, fornecedores e importação.', perm: 'catalog.read', tabs: [
      L('Todos', '/products', { id: 'todos', cols: prodCols, filterKey: 'category', create: C('Novo produto', 'Novo produto', '/products', prodFields, { map: (o) => ({ ...o, stock: o.stock ?? 0 }) }), detailPath: (p) => `/products/${p.id}`, rowActions: [{ label: 'Editar', on: productEdit }, { label: 'SEO', on: seoTab }, { label: 'Mídia', on: mediaModal }], empty: { icon: '📦', title: 'Cadastre seu primeiro produto', text: 'Comece pelo básico: nome, preço e estoque.', steps: ['Nome e preço', 'Estoque e variantes', 'Ativar na vitrine'] } }),
      L('Ativos', '/products', { id: 'ativos', cols: prodCols, filter: (p) => p.status === 'active', rowActions: [{ label: 'Editar', on: productEdit }] }), L('Rascunho', '/products', { id: 'rascunho', cols: prodCols, filter: (p) => p.status === 'draft', rowActions: [{ label: 'Editar', on: productEdit }] }), L('Arquivados', '/products', { id: 'arquivados', cols: prodCols, filter: (p) => p.status === 'archived', rowActions: [{ label: 'Editar', on: productEdit }] }),
      L('Categorias', '/categories', { id: 'categorias', create: C('Nova categoria', 'Nova categoria', '/categories', [F('name', 'Nome', { req: true }), F('description', 'Descrição')]) }),
      L('Coleções', '/collections', { id: 'colecoes', create: C('Nova coleção', 'Nova coleção', '/collections', [F('name', 'Nome', { req: true }), F('kind', 'Tipo', { type: 'select', opts: st('manual', 'rule') }), F('rule', 'Regra (JSON, só para tipo rule)', { json: true, placeholder: '{"category":"Camisetas"}' })]) }),
      L('Estoque', '/stock/overview', { id: 'estoque' }), L('Fornecedores', '/stock/suppliers', { id: 'fornecedores', create: C('Novo fornecedor', 'Novo fornecedor', '/stock/suppliers', [F('name', 'Nome', { req: true }), F('doc', 'CPF/CNPJ'), F('email', 'E-mail')]) }),
      L('Migração de loja', '/migration/manifest', { id: 'migracao' }), L('Importar / exportar', '/catalog/export.json', { id: 'importar', stats: false, detail: false, view: async (box, { reload }) => { box.append(h('div', { class: 'split' },
        h('div', { class: 'card pad' }, h('h3', {}, 'Importar CSV'), h('p', { class: 'mu' }, 'Colunas: sku,title,description,seoTitle,category,priceCents,status,variants (sku:opção:preço:estoque|…). Até 500 linhas.'), h('button', { class: 'btn pri', onclick: () => formModal({ title: 'Importar CSV', fields: [F('csv', 'Conteúdo CSV', { type: 'textarea', req: true })], submit: async (o) => { const r = await api('POST', sp('/catalog/import-csv'), o); toast(`Importação: ${JSON.stringify(r).slice(0, 120)}`); } }) }, 'Colar CSV')),
        h('div', { class: 'card pad' }, h('h3', {}, 'Edição em massa'), h('p', { class: 'mu' }, 'Aplique uma operação a produtos por filtro (categoria/status).'), h('button', { class: 'btn pri', onclick: () => formModal({ title: 'Edição em massa', fields: [F('filter', 'Filtro (JSON)', { json: true, def: { status: 'draft' } }), F('op', 'Operação (JSON)', { json: true, def: { type: 'set_status', value: 'active' } })], submit: (o) => api('POST', sp('/catalog/bulk-edit'), o) }) }, 'Configurar operação')),
        h('div', { class: 'card pad' }, h('h3', {}, 'Exportar'), h('p', { class: 'mu' }, 'Exporta o catálogo atual.'), h('button', { class: 'btn', onclick: async () => { const r = await act(() => api('GET', sp('/catalog/export.json'))); if (r) { const a = h('a', { href: URL.createObjectURL(new Blob([JSON.stringify(r, null, 1)], { type: 'application/json' })), download: 'catalogo.json' }); document.body.append(a); a.click(); a.remove(); } } }, 'Baixar JSON')))); } }),
    ] },
  ] },
  { g: 'Vendas', items: [
    { k: 'vendas', t: 'Vendas e clientes', i: '🛒', d: 'Pedidos, envios, abandonos e relacionamento com clientes.', tabs: [
      L('Pedidos', '/orders?limit=100', { id: 'pedidos', filterKey: 'state', detail: false, perm: 'orders.read', cols: null, detailFn: null, rowOpen: orderDetail, empty: { icon: '🧾', title: 'Nenhum pedido ainda', text: 'Quando um cliente comprar, o pedido aparece aqui com linha do tempo.', steps: ['Cliente compra', 'Pagamento confirma', 'Você envia e informa o rastreio'] } }),
      L('Abandonados', '/comms/outbox', { id: 'abandonados', perm:'abandoned.read', note: 'Carrinhos abandonados geram mensagens registradas na fila (sem envio real nesta etapa).', actions: [{ label: 'Varrer carrinhos abandonados', on: actPost('/comms/scan-abandoned', {}, 'Varredura concluída.') }] }),
      L('Rastreio em massa', '/fulfillments', { id: 'rastreio', actions: [{ label: 'Editar rastreio em massa', on: (reload) => formModal({ title: 'Rastreio em massa', fields: [F('items', 'Itens (JSON: [{"orderId":"…","code":"…"}])', { json: true, req: true })], submit: async (o) => { await api('POST', sp('/shipping/tracking/bulk'), o); await reload(); } }) }] }),
      L('Trocas e devoluções', '/orders/states', { id: 'trocas', stats: false, detail: false, view: async (box) => { const s = await api('GET', sp('/orders/states')); box.append(h('div', { class: 'alert in' }, 'Cancelamentos e reembolsos são feitos pelo estado do pedido (cancelled / refunded), exigem permissão e observação, e ficam na linha do tempo. Devoluções de PDV e Marketplace têm fluxo próprio nas centrais.'), h('div', { class: 'card pad' }, h('h3', {}, 'Estados do pedido'), h('pre', { class: 'js mono' }, JSON.stringify(s, null, 1)))); } }),
      L('Clientes', '/customers', { id: 'clientes', perm: 'customers.read', rowOpen: customerDetail, create: C('Novo cliente', 'Novo cliente', '/customers', [F('name', 'Nome', { req: true }), F('email', 'E-mail', { req: true, type: 'email' }), F('phone', 'Telefone'), F('consentMarketing', 'Consentimento de marketing', { type: 'checkbox' })]) }),
      L('Mensagens', '/site/contact-messages', { id:'mensagens', perm:'customers.read' }), L('Segmentos e duplicados', '/customers/duplicates', { id: 'segmentos' }),
    ] },
  ] },
  { g: 'Loja', items: [
    { k: 'loja', t: 'Loja virtual', i: '🎨', d: 'Temas, páginas, menus, preferências, avaliações e conteúdo da vitrine.', tabs: [
      L('Temas', '/theme-engine/themes', { id: 'temas', note: 'Tema atual e instalados. Biblioteca e pré-visualizações desktop/mobile ficam nesta central; a edição por seções usa o motor existente.', create: C('Instalar da biblioteca', 'Instalar tema da biblioteca', '/theme-engine/themes', [F('family', 'Família', { req: true }), F('preset', 'Variação', { req: true })]) }),
      L('Biblioteca', '/theme-engine/library', { id: 'biblioteca', cards: (t) => h('div', { class: 'card cc' }, h('h4', {}, t.name ?? t.family ?? t.id), h('p', {}, t.description ?? (t.presets ? `${t.presets.length} variações` : 'Tema da biblioteca')), h('div', { class: 'row' }, badge(t.family ?? 'tema'))) }),
      L('Coleções', '/collections', { id: 'colecoes' }), L('Páginas', '/site/pages', { id: 'paginas', create: C('Nova página', 'Nova página', '/site/pages', [F('title', 'Título', { req: true }), F('slug', 'Slug'), F('body', 'Conteúdo', { type: 'textarea' })]) }),
      L('Menus', '/site', { id: 'menus', stats: false }), L('Preferências', '/site', { id: 'preferencias', stats: false, view: async (box) => { const d = await api('GET', sp('/site')); box.append(h('div', { class: 'card pad' }, kv(Object.fromEntries(Object.entries(d).filter(([, v]) => typeof v !== 'object' || v === null))), h('div', { class: 'row' }, h('a', { class: 'btn', href: '/loja/settings' }, 'Editar preferências da loja')))); } }),
      L('Avaliações', '/review-summary', { id: 'avaliacoes', actions: [] }), L('Live View', '/analytics/live', { id: 'liveview' }),
      L('Vídeos e stories', '/showcases', { id: 'vitrines', create: C('Nova vitrine', 'Nova vitrine', '/showcases', [F('kind', 'Tipo', { type: 'select', opts: st('video', 'story', 'shoppable') }), F('title', 'Título', { req: true }), F('url', 'URL https')]) }),
      L('Widgets', '/widgets', { id: 'widgets', create: C('Novo widget', 'Novo widget', '/widgets', [F('type', 'Tipo', { req: true }), F('title', 'Título')]) }),
      L('Domínios', '/domains', { id: 'dominios', create: C('Adicionar domínio', 'Adicionar domínio', '/domains', [F('kind', 'Tipo', { type: 'select', opts: st('subdomain', 'custom') }), F('host', 'Domínio', { req: true })]) }),
    ] },
    { k: 'checkouts', t: 'Checkouts', i: '💳', d: 'Checkout, order bump, upsell, downsell, pós-compra e links de carrinho.', tabs: [
      L('Checkouts', '/checkout/layouts', { id: 'lista' }),
      L('Biblioteca de modelos', '/checkout/library', { id: 'biblioteca', cards: (c) => h('div', { class: 'card cc' }, h('h4', {}, c.name ?? c.title ?? c.id), h('p', {}, c.description ?? c.kind ?? ''), h('div', { class: 'row' }, badge(c.kind ?? 'checkout'))) }),
      L('Opções de pagamento', '/checkout/pay-options', { id: 'pagamento' }), L('Parcelamento', '/checkout/installments', { id: 'parcelas', view: probe('Simulador de parcelamento', 'Informe o valor em centavos para ver as parcelas configuradas.', [['amountCents', 'Valor em centavos', '10000']], '/checkout/installments') }),
      L('Order Bump / Upsell', '/offers', { id: 'ofertas', empty: { icon: '➕', title: 'Aumente o ticket médio', text: 'Ofereça produtos complementares no checkout.', steps: ['Escolha o SKU da oferta', 'Defina desconto', 'Ative'] }, create: C('Nova oferta', 'Nova oferta', '/offers', [F('offerSku', 'SKU da oferta', { req: true }), F('kind', 'Tipo', { type: 'select', opts: st('order_bump', 'upsell', 'downsell') }), F('title', 'Título'), F('discountBps', 'Desconto (bps)', { type: 'number' })]) }),
      L('Links de carrinho', '/checkout/cart-links', { id: 'links', create: C('Novo link', 'Novo link de carrinho', '/checkout/cart-links', [F('items', 'Itens (JSON: [{"sku":"X","qty":1}])', { json: true, req: true })]) }),
    ] },
  ] },
  { g: 'Marketing', items: [
    { k: 'marketing', t: 'Marketing', i: '📣', d: 'Cupons, descontos, brindes, jornadas, fidelidade, pixels e relatórios.', tabs: [
      L('Cupons', '/promotions', { id: 'cupons', ...MARKT('Crie seu primeiro cupom', 'Cupons incentivam a primeira compra e recuperam carrinhos.', ['Defina código e valor', 'Escolha condições', 'Ative'], 'Novo cupom', [F('name', 'Nome', { req: true }), F('code', 'Código'), F('kind', 'Tipo', { type: 'select', opts: ['percent', 'fixed', 'free_shipping', 'payment_discount', 'buy_x_get_y', 'gift'] }), F('value', 'Valor (percent: pontos-base ×100; fixed: centavos)', { type: 'number' }), F('conditions', 'Condições (JSON)', { json: true, def: {} })], '/promotions', { icon: '🏷️' }) }),
      L('Order Bumps', '/offers', { id:'order-bumps' }), L('Upsell', '/offers', { id:'upsell' }), L('Downsell', '/offers', { id:'downsell' }), L('Descontos e promoções', '/promotions', { id: 'promocoes' }), L('Brindes', '/promotions', { id: 'brindes', filter: (p) => p.kind === 'gift', empty: { icon: '🎁', title: 'Nenhum brinde', text: 'Crie uma promoção do tipo gift em Cupons.', steps: ['Escolha o SKU do brinde', 'Defina condições', 'Ative'] } }),
      L('Jornadas', '/comms/journeys', { id: 'jornadas' }), L('Modelos de mensagem', '/comms/templates', { id: 'modelos' }), L('Fila de mensagens', '/comms/outbox', { id: 'fila', note: 'Mensagens são registradas; nenhum envio real ocorre nesta etapa.' }),
      L('Indique e ganhe', '/referrals', { id: 'indicacoes' }), L('Push', '/push/campaigns', { id: 'push', create: C('Nova campanha', 'Nova campanha push', '/push/campaigns', [F('title', 'Título', { req: true }), F('body', 'Mensagem', { req: true }), F('url', 'URL https')]), note: 'Campanhas ficam registradas; o disparo real depende de provedor externo (bloqueado).' }),
      L('Pixels', '/marketing/pixels/manifest', { id: 'pixels', create: C('Adicionar pixel', 'Adicionar pixel', '/marketing/pixels', [F('kind', 'Plataforma', { type: 'select', opts: ['meta', 'ga4', 'google_ads', 'tiktok'] }), F('pixelId', 'ID do pixel', { req: true })]) }),
      L('Publicidade interna', '/ads/campaigns', { id: 'ads' }), L('Relatórios', '/reports/sales', { id: 'relatorios' }), L('Atribuição', '/analytics/attribution', { id: 'atribuicao' }),
    ] },
  ] },
];

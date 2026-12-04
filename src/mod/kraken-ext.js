// Kraken (KRA-01/02/03/04): widget funcional (abas Inicio/Mensagens/Noticias/Ajuda), configuracao guiada, ferramentas de promocao e rascunho por texto.
// Nada aqui e IA: sugestoes e roteamento sao deterministicos e rotulados; sem modelo autorizado nenhuma resposta e inventada. Escrita = proposta com previa.
import { bad, newId, nowIso, json } from './kit.js';

export const ROUTE = { orders: '/loja/orders', products: '/loja/products', themes: '/loja/themes', checkouts: '/loja/checkouts', payments: '/loja/payments', shipping: '/loja/shipping', domains: '/loja/domains', settings: '/loja/settings', pixels: '/loja/mkt-Pixels', onboarding: '/loja/onboarding', coupons: '/loja/mkt-Cupons', reports: '/loja/mkt-Relatórios', live: '/loja/live', kraken: '/loja/kraken' };
const n = (db, q, ...a) => db.prepare(q).get(...a).n;

// KRA-02: checklist de prontidao com o caminho exato de cada tela (somente leitura; nao conecta, publica nem cobra)
export function guidedSetup(db, s) {
  const ob = db.prepare('SELECT status FROM store_onboarding WHERE store_id=?').get(s.id)?.status; const site = db.prepare('SELECT title, description FROM store_site WHERE store_id=?').get(s.id);
  const items = [
    { key: 'onboarding', title: 'Configuração inicial', ok: ob === 'provisioned', route: ROUTE.onboarding, perm: 'store.configure', how: 'Conclua as etapas do assistente de criação da loja.' },
    { key: 'identidade', title: 'Identidade da loja (título e descrição)', ok: Boolean(site?.title && site?.description), route: ROUTE.settings, perm: 'store.configure', how: 'Preencha título e descrição em Preferências.', prepare: 'site.update_basics' },
    { key: 'catalogo', title: 'Catálogo com ao menos um produto ativo', ok: n(db, "SELECT COUNT(*) n FROM products WHERE store_id=? AND status='active'", s.id) > 0, route: ROUTE.products, perm: 'catalog.write', how: 'Cadastre um produto e ative-o.', prepare: 'catalog.create_product' },
    { key: 'tema', title: 'Tema publicado', ok: n(db, 'SELECT COUNT(*) n FROM theme_active2 WHERE store_id=?', s.id) > 0, route: ROUTE.themes, perm: 'themes.write', how: 'Instale um tema, aprove e publique (fluxo humano; o Kraken não publica).' },
    { key: 'checkout', title: 'Checkout configurado', ok: n(db, 'SELECT COUNT(*) n FROM checkout_layout_active WHERE store_id=?', s.id) > 0, route: ROUTE.checkouts, perm: 'checkout.write', how: 'Salve e ative um layout de checkout.' },
    { key: 'pagamento', title: 'Provedor de pagamento (fixture/sandbox)', ok: n(db, "SELECT COUNT(*) n FROM pay_providers WHERE store_id=? AND active=1", s.id) > 0, route: ROUTE.payments, perm: 'payments.write', how: 'Ative um provedor. Conexão com PSP real exige credenciais e contrato (bloqueado).' },
    { key: 'frete', title: 'Opção de frete ativa', ok: n(db, 'SELECT COUNT(*) n FROM ship_rates WHERE store_id=? AND active=1', s.id) > 0, route: ROUTE.shipping, perm: 'shipping.write', how: 'Cadastre zona e tarifa.' },
    { key: 'dominio', title: 'Domínio (simulado)', ok: n(db, "SELECT COUNT(*) n FROM store_domains WHERE store_id=? AND status='verified'", s.id) > 0, route: ROUTE.domains, perm: 'store.configure', how: 'DNS real está bloqueado; o contrato simulado pode ser configurado.', blocked: true },
    { key: 'seo', title: 'SEO básico (descrição da loja e título de produto)', ok: Boolean(site?.description) && n(db, "SELECT COUNT(*) n FROM products WHERE store_id=? AND seo_title<>''", s.id) > 0, route: ROUTE.settings, perm: 'catalog.write', how: 'Informe descrição da loja e título SEO nos produtos.' },
    { key: 'pixels', title: 'Pixels (opcional)', ok: n(db, 'SELECT COUNT(*) n FROM store_pixels WHERE store_id=?', s.id) > 0, route: ROUTE.pixels, perm: 'marketing.write', how: 'Opcional; nenhum pixel real é ativado nesta versão.', optional: true },
  ];
  const req = items.filter((i) => !i.optional && !i.blocked); const done = req.filter((i) => i.ok).length;
  items.push({ key: 'revisao', title: 'Revisão final de prontidão', ok: done === req.length, route: ROUTE.kraken, perm: 'store.read', how: 'Concluída quando todos os itens obrigatórios estiverem prontos.' });
  return { items, progress: { done, total: req.length }, next: items.find((i) => !i.ok && !i.optional && !i.blocked) ?? null, note: 'O Kraken indica o caminho e prepara alterações como proposta; não conecta serviços, não publica e não cobra.' };
}

// KRA-01: noticias versionadas (fatos desta propria versao; nada externo)
export const NEWS = [
  { id: 'n-2026-12-04-a', at: '2026-12-04', title: 'Live View com geografia e modo TV', route: ROUTE.live },
  { id: 'n-2026-12-04-b', at: '2026-12-04', title: 'Parcelamento e desconto Pix no checkout', route: ROUTE.payments },
  { id: 'n-2026-12-04-c', at: '2026-12-04', title: 'Relatórios com filtros, colunas e exportação', route: ROUTE.reports },
  { id: 'n-2026-12-04-d', at: '2026-12-04', title: 'Editor de checkout com modelos físicos e digital', route: ROUTE.checkouts },
];

export function widgetBundle(c, s, docs) {
  const db = c.engine.db; const model = typeof c.engine.krakenModel === 'function';
  const failed = db.prepare("SELECT id FROM orders WHERE store_id=? AND status IN ('payment_failed','pending') ORDER BY created_at DESC LIMIT 1").get(s.id)?.id;
  const guide = guidedSetup(db, s);
  const suggestions = [
    { label: 'Vendas da semana', tool: 'metrics.sales', input: {}, link: ROUTE.reports },
    ...(failed ? [{ label: 'Por que o pedido mais recente não foi aprovado?', tool: 'orders.explain_status', input: { orderId: failed }, link: ROUTE.orders }] : []),
    { label: 'Como está meu frete?', tool: 'shipping.list_rates', input: {}, link: ROUTE.shipping }, { label: 'Como estão meus meios de pagamento?', tool: 'payments.list_methods', input: {}, link: ROUTE.payments },
    { label: `Prontidão da loja (${guide.progress.done}/${guide.progress.total})`, tool: 'setup.guide', input: {}, link: guide.next?.route ?? ROUTE.kraken }, { label: 'Como cadastrar um produto?', tool: 'help.docs', input: { topic: 'produto' }, link: ROUTE.products },
  ];
  const convs = db.prepare('SELECT id,title,created_at createdAt FROM kraken_conversations WHERE store_id=? AND user_id=? ORDER BY updated_ms DESC LIMIT 10').all(s.id, c.principal.id);
  return {
    identity: { name: 'Kraken', scope: 'assistente do lojista (não é atendimento ao comprador)' },
    model: { available: model, note: model ? 'adaptador de modelo configurado' : 'Sem modelo de IA autorizado: nenhuma resposta é gerada. Os atalhos abaixo executam ferramentas reais, sem IA.' },
    tabs: { home: { suggestions, deterministic: true }, messages: { conversations: convs }, news: NEWS, help: { docs: docs.map(({ title, route, perm, status }) => ({ title, route, requiredPermission: perm, status })), humanSupport: 'abra um chamado em Suporte; atendimento humano não é simulado' } },
    services: [{ name: 'Kraken (ferramentas)', status: 'operacional' }, { name: 'Modelo de IA', status: model ? 'configurado' : 'indisponível (não autorizado)' }, { name: 'Pagamentos reais', status: 'bloqueado (sem credenciais)' }, { name: 'Mensagens reais', status: 'bloqueado (simuladas)' }],
    attachments: { supported: false, reason: 'anexos exigem modelo autorizado (extração de dados de imagem/arquivo); não há processamento simulado' },
  };
}

// rascunho por texto: EXTRACAO POR REGRAS do que o texto afirma; o restante vira campo desconhecido (nunca inventado)
export function draftFromText(text) {
  const t = String(text); const lines = t.split(/\r?\n/).map((l) => l.trim()).filter(Boolean); const pick = (re) => re.exec(t)?.[1]?.trim();
  const priceRaw = pick(/(?:R\$|pre[cç]o\s*[:=]?)\s*(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)/i); let priceCents;
  if (priceRaw) { const norm = priceRaw.includes(',') ? priceRaw.replace(/\./g, '').replace(',', '.') : priceRaw; const v = Number(norm); if (Number.isFinite(v) && v >= 0 && v < 1e6) priceCents = Math.round(v * 100); }
  const stockRaw = pick(/estoque\D{0,6}(\d{1,7})/i); const sku = pick(/\bsku\s*[:=]?\s*([A-Za-z0-9_-]{2,40})/i); const category = pick(/categoria\s*[:=]?\s*([^\n,.;]{2,60})/i);
  const title = lines[0]?.replace(/^(produto|t[ií]tulo)\s*[:=]\s*/i, '').slice(0, 160);
  const description = lines.slice(1).filter((l) => !/^(sku|pre[cç]o|estoque|categoria)\b/i.test(l)).join('\n').slice(0, 4000);
  const draft = { ...(sku && { sku }), ...(title && { title }), ...(description && { description }), ...(priceCents != null && { priceCents }), ...(stockRaw && { stock: Number(stockRaw) }), ...(category && { category }) };
  const unknown = ['sku', 'title', 'priceCents', 'description', 'stock', 'category', 'peso', 'dimensoes', 'seoTitle'].filter((f) => draft[f] === undefined);
  return { draft, unknownFields: unknown, requiredMissing: ['sku', 'title', 'priceCents'].filter((f) => draft[f] === undefined), method: 'extracao por regras (nao IA)', next: 'revise e use catalog.create_product (gera PROPOSTA com previa; nada e gravado sem confirmacao)' };
}

const STATUS = ['active', 'paused'];
const getPromo = (db, s, id) => { const p = db.prepare('SELECT * FROM store_promos WHERE store_id=? AND id=?').get(s.id, String(id)); if (!p) throw bad('NOT_FOUND', 'promocao'); return p; };
const iso = { type: 'string', maxLength: 40 };
export const EXTRA_TOOLS = {
  'setup.guide': { kind: 'read', area: 'settings', action: 'commerce.read', title: 'Configuracao guiada (checklist com o caminho de cada tela)', schema: { type: 'object', properties: {}, additionalProperties: false }, run: (c, s) => guidedSetup(c.engine.db, s) },
  'site.update_basics': { kind: 'write', area: 'settings', action: 'commerce.write', title: 'Ajustar titulo e descricao da loja (proposta)', schema: { type: 'object', properties: { title: { type: 'string', maxLength: 80 }, description: { type: 'string', maxLength: 300 } }, additionalProperties: false },
    preview: (c, s, i) => { const cur = c.engine.db.prepare('SELECT title, description FROM store_site WHERE store_id=?').get(s.id); if (!cur) throw bad('CONFLICT', 'defina o endereco da vitrine antes'); const diff = {}; for (const k of ['title', 'description']) if (i[k] !== undefined && i[k] !== cur[k]) diff[k] = { before: cur[k], after: i[k] }; if (!Object.keys(diff).length) throw bad('CONFLICT', 'nenhuma alteracao'); return { action: 'ajustar identidade da loja', diff }; },
    exec: (c, s, i) => { const cur = c.engine.db.prepare('SELECT title, description FROM store_site WHERE store_id=?').get(s.id); c.engine.db.prepare('UPDATE store_site SET title=?, description=?, updated_at=? WHERE store_id=?').run(i.title ?? cur.title, i.description ?? cur.description, nowIso(), s.id); return { updated: Object.keys(i) }; } },
  'catalog.draft_from_text': { kind: 'read', area: 'catalog', action: 'commerce.read', title: 'Rascunho de produto a partir de texto (extracao por regras, campos incertos sinalizados)', schema: { type: 'object', required: ['text'], properties: { text: { type: 'string', maxLength: 2000 } }, additionalProperties: false }, run: (c, s, i) => draftFromText(i.text) },
  'catalog.draft_from_photo': { kind: 'blocked', title: 'Rascunho de produto a partir de foto', reason: 'exige modelo de visao autorizado (bloqueio externo); nenhuma extracao simulada' },
  'promotions.update': { kind: 'write', area: 'marketing', action: 'commerce.write', title: 'Editar promocao em rascunho/pausada (proposta com diff)', schema: { type: 'object', required: ['id'], properties: { id: { type: 'string', maxLength: 60 }, name: { type: 'string', maxLength: 80 }, value: { type: 'integer', minimum: 0, maximum: 100000000 }, startsAt: iso, endsAt: iso, maxUses: { type: 'integer', minimum: 1, maximum: 1000000 } }, additionalProperties: false },
    preview: (c, s, i) => { const p = getPromo(c.engine.db, s, i.id); if (p.status === 'active') throw bad('CONFLICT', 'pause a promocao antes de editar'); const cols = { name: 'name', value: 'value', startsAt: 'starts_at', endsAt: 'ends_at', maxUses: 'max_uses' }; const diff = {};
      for (const [k, col] of Object.entries(cols)) if (i[k] !== undefined && i[k] !== p[col]) diff[k] = { before: p[col], after: i[k] }; if (!Object.keys(diff).length) throw bad('CONFLICT', 'nenhuma alteracao'); if (diff.value && p.kind === 'percent' && i.value > 10000) throw bad('BAD_REQUEST', 'percentual em bps: maximo 10000'); for (const k of ['startsAt', 'endsAt']) if (i[k] && Number.isNaN(Date.parse(i[k]))) throw bad('BAD_REQUEST', k);
      return { action: 'editar promocao (continua inativa ate a ativacao com previa)', diff }; },
    exec: (c, s, i) => { const p = getPromo(c.engine.db, s, i.id); c.engine.db.prepare('UPDATE store_promos SET name=?, value=?, starts_at=?, ends_at=?, max_uses=?, updated_at=? WHERE id=?').run(i.name ?? p.name, i.value ?? p.value, i.startsAt ?? p.starts_at, i.endsAt ?? p.ends_at, i.maxUses ?? p.max_uses, nowIso(), p.id); return { id: p.id, status: p.status }; } },
  'promotions.set_active': { kind: 'write', area: 'marketing', action: 'commerce.write', title: 'Ativar/pausar promocao (proposta com validacao de regras e impacto)', schema: { type: 'object', required: ['id', 'to'], properties: { id: { type: 'string', maxLength: 60 }, to: { type: 'string', enum: STATUS } }, additionalProperties: false },
    preview: (c, s, i) => { const db = c.engine.db; const p = getPromo(db, s, i.id); if (p.status === i.to) throw bad('CONFLICT', `ja esta ${p.status}`); const cond = json(p.conditions, {}); const now = c.engine.now(); const issues = [];
      if (i.to === 'active') { if (p.ends_at && Date.parse(p.ends_at) <= now) issues.push('periodo de vigencia ja terminou'); if (p.kind === 'percent' && p.value > 10000) issues.push('percentual invalido'); if (p.kind !== 'free_shipping' && p.kind !== 'gift' && !(p.value > 0) && p.kind !== 'buy_x_get_y') issues.push('valor do desconto zerado'); if (issues.length) throw bad('CONFLICT', `nao pode ativar: ${issues.join('; ')}`); }
      const uses = db.prepare('SELECT COUNT(*) n FROM promo_uses WHERE promo_id=?').get(p.id).n;
      return { action: `${i.to === 'active' ? 'ATIVAR' : 'pausar'} promocao`, promotion: { name: p.name, kind: p.kind, value: p.value, code: p.code, conditions: cond, startsAt: p.starts_at, endsAt: p.ends_at, maxUses: p.max_uses, stackable: Boolean(p.stackable) }, usesSoFar: uses, impact: i.to === 'active' ? 'passa a valer imediatamente nas cotacoes de checkout que atendam as condicoes' : 'deixa de valer imediatamente; pedidos ja feitos nao mudam' }; },
    exec: (c, s, i) => { const p = getPromo(c.engine.db, s, i.id); c.engine.db.prepare('UPDATE store_promos SET status=?, updated_at=? WHERE id=?').run(i.to, nowIso(), p.id); return { id: p.id, status: i.to }; } },
  'promotions.performance': { kind: 'read', area: 'marketing', action: 'commerce.read', title: 'Desempenho das promocoes (usos, desconto concedido, clientes)', schema: { type: 'object', properties: { id: { type: 'string', maxLength: 60 } }, additionalProperties: false }, run: (c, s, i) => {
    const db = c.engine.db; const ps = i.id ? [getPromo(db, s, i.id)] : db.prepare('SELECT * FROM store_promos WHERE store_id=? ORDER BY created_at DESC LIMIT 50').all(s.id);
    return ps.map((p) => { const r = db.prepare('SELECT COUNT(*) uses, COALESCE(SUM(cents),0) discount, COUNT(DISTINCT customer) customers FROM promo_uses WHERE promo_id=?').get(p.id); return { id: p.id, name: p.name, status: p.status, uses: r.uses, discountCents: r.discount, customers: r.customers, remaining: p.max_uses == null ? null : Math.max(0, p.max_uses - r.uses) }; }); } },
};
void newId;

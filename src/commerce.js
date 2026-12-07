// Commerce Studio (TDC-CAP-09-02, Doc 17 secao 4): lojas, catalogo com variantes, estoque, importacao com resultado por linha,
// pedidos, eventos de pagamento IDEMPOTENTES e tema versionado com rollback.
// HONESTIDADE: o pagamento aqui e o "sandbox-simulado" interno. NAO ha cobranca real nem chamada a Mercado Pago/Stripe/Nuvemshop/Shopify:
// esses conectores dependem de conta de teste do proprietario e ficam como candidatos no Integration Center.
import { newId, nowIso, tx } from './db.js';
import { readProductEditor, writeProductEditor, variantCommerce, isPurchasable } from './product-editor-details.js';
import { ENVIRONMENTS } from './config.js';
import {assertFixtureAllowed} from './release-contract.js';
import { audit } from './audit.js';
import { onRestock } from './apps.js';
import { loadStore, myStoreIds, orgProfile, needsMembership, isOperator } from './tenancy.js';
import { PLANS, planOf, requireQuota, entitlementsOf } from './entitlements.js';
import {defaultLocation,qtyAt,config as stockConfig} from './stock-core.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const SKU = /^[A-Za-z0-9][A-Za-z0-9._\-]{0,39}$/;
const txt = (v, max, f, { empty = false } = {}) => { if (typeof v !== 'string' || (!empty && !v.trim()) || v.length > max) throw bad('BAD_REQUEST', f); return v.trim(); };
const cents = (v, f) => { if (!Number.isInteger(v) || v < 0 || v > 100_000_000) throw bad('BAD_REQUEST', f); return v; };

const STORE_ENVS = Object.freeze([...ENVIRONMENTS, 'demo', 'production']); // demonstracao e producao comercial sao ambientes distintos de sandbox/testing/staging
const store = (engine, principal, id, action, area = 'catalog') => loadStore(engine, principal, id, action, area);

export function createStore(engine, principal, { name, environment = 'sandbox', currency = 'BRL', plan = 'free', master = false }) {
  engine._assert(principal, 'commerce.write', { orgId: principal.orgId });
  if (master) { // projeto Master (sem limites comerciais) so existe na organizacao operadora; lojista nao cria nem se autodeclara Master
    if (!isOperator(engine.db, principal.orgId)) { audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'commerce.store.create', decision: 'deny', reason: 'MASTER_STORE_OPERATOR_ONLY', now: engine.now() }); throw Object.assign(new Error('forbidden:MASTER_STORE_OPERATOR_ONLY'), { code: 'FORBIDDEN' }); }
    engine._assert(principal, 'studio.master', { orgId: principal.orgId });
  }
  if (!PLANS.includes(plan)) throw bad('BAD_REQUEST', 'plano');
  if (plan !== 'free' && !master) { // plano nunca e escolhido na criacao: nasce Gratuito; elevacao so por pagamento autenticado ou autorizacao do Master
    audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'commerce.store.create', decision: 'deny', reason: 'PLAN_NOT_SELF_ASSIGNABLE', now: engine.now() });
    throw Object.assign(new Error('forbidden:PLAN_NOT_SELF_ASSIGNABLE'), { code: 'FORBIDDEN', detail: { hint: 'solicite o plano em /api/stores/:sid/subscription/requests' } });
  }
  if (!STORE_ENVS.includes(environment)) throw bad('BAD_REQUEST', 'ambiente');
  const realm = environment === 'demo' || environment === 'production' ? environment : 'test'; if (realm !== 'test') environment = 'sandbox'; // execucao tecnica segue sandbox (Q50 NO-GO)
  if (!/^[A-Z]{3}$/.test(currency)) throw bad('BAD_REQUEST', 'currency');
  const id = newId('sto'); const db0 = engine.db; const lim = orgProfile(db0, principal.orgId).store_limit;
  db0.exec('BEGIN IMMEDIATE'); // limite de lojas aplicado de forma transacional (concorrencia)
  try {
    if (db0.prepare('SELECT COUNT(*) c FROM stores WHERE org_id=?').get(principal.orgId).c >= lim) throw Object.assign(new Error('QUOTA_EXCEEDED'), { code: 'QUOTA_EXCEEDED', detail: { quota: 'stores', limit: lim } });
    db0.prepare('INSERT INTO stores(id,org_id,name,environment,currency,plan,master,realm,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, txt(name, 80, 'name'), environment, currency, plan, master ? 1 : 0, realm, principal.id, nowIso());
    if (!principal.roles.includes('owner')) db0.prepare("INSERT OR IGNORE INTO store_members(store_id,user_id,profile,status,added_by,at) VALUES (?,?,'manager','active',?,?)").run(id, principal.id, principal.id, nowIso());
    db0.exec('COMMIT');
  } catch (e) { try { db0.exec('ROLLBACK'); } catch { /* ja encerrada */ } if (/UNIQUE/.test(String(e.message))) throw bad('CONFLICT', 'nome ja usado na organizacao'); throw e; }
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'commerce.store.create', resource: id, decision: 'allow', now: engine.now() });
  return { id, name: name.trim(), environment: realm === 'test' ? environment : realm, currency, plan: master ? null : plan, master: Boolean(master) };
}
export function listStores(engine, principal) {
  if (needsMembership(engine.db, principal)) engine._assert({ ...principal, roles: ['viewer'] }, 'commerce.read', { orgId: principal.orgId }); else engine._assert(principal, 'commerce.read', { orgId: principal.orgId });
  const db = engine.db; const mine = new Set(myStoreIds(db, principal));
  return db.prepare('SELECT * FROM stores WHERE org_id=? ORDER BY created_at DESC, id').all(principal.orgId).filter((s) => mine.has(s.id)).map((s) => ({
    id: s.id, name: s.name, environment: s.realm && s.realm !== 'test' ? s.realm : s.environment, currency: s.currency, plan: s.master ? null : planOf(s), master: Boolean(s.master),
    state: db.prepare('SELECT status FROM store_state WHERE store_id=?').get(s.id)?.status ?? 'active', onboarding: db.prepare('SELECT status FROM store_onboarding WHERE store_id=?').get(s.id)?.status ?? 'in_progress',
    products: db.prepare('SELECT COUNT(*) c FROM products WHERE store_id=?').get(s.id).c, orders: db.prepare('SELECT COUNT(*) c FROM orders WHERE store_id=?').get(s.id).c,
    paidCents: db.prepare("SELECT COALESCE(SUM(total_cents),0) c FROM orders WHERE store_id=? AND status='paid'").get(s.id).c,
    lowStock: db.prepare('SELECT COUNT(*) c FROM variants WHERE store_id=? AND stock<=2').get(s.id).c,
  }));
}

// ---------------- catalogo ----------------
function normProduct(b) {
  const variants = Array.isArray(b.variants) && b.variants.length ? b.variants : [{ sku: b.sku, option: '', priceCents: b.priceCents, stock: b.stock ?? 0 }];
  if (variants.length > 100) throw bad('BAD_REQUEST', 'variants');
  const seen = new Set();
  const vs = variants.map((v) => { if (typeof v.sku !== 'string' || !SKU.test(v.sku) || seen.has(v.sku)) throw bad('BAD_REQUEST', 'variant sku'); seen.add(v.sku); const stock = v.stock ?? 0; if (!Number.isInteger(stock) || stock < 0 || stock > 1_000_000) throw bad('BAD_REQUEST', 'stock'); return { sku: v.sku, option: txt(v.option ?? '', 60, 'option', { empty: true }), priceCents: cents(v.priceCents ?? b.priceCents, 'priceCents'), stock }; });
  if (typeof b.sku !== 'string' || !SKU.test(b.sku)) throw bad('BAD_REQUEST', 'sku');
  return { sku: b.sku, title: txt(b.title, 160, 'title'), description: txt(b.description ?? '', 4000, 'description', { empty: true }), seoTitle: txt(b.seoTitle ?? '', 70, 'seoTitle', { empty: true }), category: txt(b.category ?? '', 60, 'category', { empty: true }), priceCents: cents(b.priceCents, 'priceCents'), status: b.status === 'active' ? 'active' : 'draft', variants: vs };
}
const shapeP = (db, p) => ({ id: p.id, sku: p.sku, title: p.title, description: p.description, seoTitle: p.seo_title, category: p.category, priceCents: p.price_cents, status: p.status, aiDraft: p.ai_draft ? JSON.parse(p.ai_draft) : null,
  variants: db.prepare('SELECT sku, option, price_cents priceCents, stock FROM variants WHERE product_id=? ORDER BY id').all(p.id), editor: readProductEditor(db,p.store_id,p.id) });

function writeProduct(db, s, n, { allowUpdate, engine, principal }) {
  const cur = db.prepare('SELECT * FROM products WHERE store_id=? AND sku=?').get(s.id, n.sku);
  if (cur && !allowUpdate) throw bad('CONFLICT', 'SKU ja existe nesta loja');
  for (const v of n.variants) { const o = db.prepare('SELECT product_id FROM variants WHERE store_id=? AND sku=?').get(s.id, v.sku); if (o && (!cur || o.product_id !== cur.id)) throw bad('CONFLICT', `SKU de variante ${v.sku} ja existe`); }
  const at = nowIso();
  if (!cur) {
    requireQuota(engine, principal, s, 'products', db.prepare('SELECT COUNT(*) c FROM products WHERE store_id=?').get(s.id).c);
    const id = newId('prd');
    db.prepare('INSERT INTO products(id,store_id,sku,title,description,seo_title,category,price_cents,status,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, s.id, n.sku, n.title, n.description, n.seoTitle, n.category, n.priceCents, n.status, at);
    for (const v of n.variants) db.prepare('INSERT INTO variants(product_id,store_id,sku,option,price_cents,stock) VALUES (?,?,?,?,?,?)').run(id, s.id, v.sku, v.option, v.priceCents, v.stock);
    return { id, result: 'created' };
  }
  const same = cur.title === n.title && cur.description === n.description && cur.seo_title === n.seoTitle && cur.category === n.category && cur.price_cents === n.priceCents && cur.status === n.status
    && JSON.stringify(db.prepare('SELECT sku, option, price_cents priceCents FROM variants WHERE product_id=? ORDER BY id').all(cur.id)) === JSON.stringify(n.variants.map((v) => ({ sku: v.sku, option: v.option, priceCents: v.priceCents })));
  if (same) return { id: cur.id, result: 'unchanged' };
  db.prepare('UPDATE products SET title=?,description=?,seo_title=?,category=?,price_cents=?,status=?,updated_at=? WHERE id=?').run(n.title, n.description, n.seoTitle, n.category, n.priceCents, n.status, at, cur.id);
  for (const v of n.variants) { // estoque existente NAO e sobrescrito por reedicao/importacao: so por movimento de estoque
    if (db.prepare('SELECT 1 FROM variants WHERE store_id=? AND sku=?').get(s.id, v.sku)) db.prepare('UPDATE variants SET option=?, price_cents=? WHERE store_id=? AND sku=?').run(v.option, v.priceCents, s.id, v.sku);
    else db.prepare('INSERT INTO variants(product_id,store_id,sku,option,price_cents,stock) VALUES (?,?,?,?,?,?)').run(cur.id, s.id, v.sku, v.option, v.priceCents, v.stock);
  }
  return { id: cur.id, result: 'updated' };
}

export function createProduct(engine, principal, storeId, body) {
  const s = store(engine, principal, storeId, 'commerce.write'); const n = normProduct(body ?? {});
  let r; try { r = tx(engine.db,()=>{const result=writeProduct(engine.db, s, n, { allowUpdate: false, engine, principal });if(body?.editor!==undefined)writeProductEditor(engine.db,s.id,result.id,body.editor);return result;}); } catch (e) { if(e.code==='QUOTA_EXCEEDED' && e.detail?.quota==='products') audit(engine.db,{actor:principal.id,orgId:s.org_id,action:'quota.products',resource:s.id,decision:'deny',reason:`limite ${e.detail.limit}`,now:engine.now()}); throw e; }
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'commerce.product.create', resource: `${s.id}/${n.sku}`, decision: 'allow', now: engine.now() });
  return getProduct(engine, principal, storeId, r.id);
}
export function updateProduct(engine, principal, storeId, productId, body) {
  const s = store(engine, principal, storeId, 'commerce.write'); const cur = engine.db.prepare('SELECT sku,status FROM products WHERE id=? AND store_id=?').get(productId, s.id); if (!cur) throw bad('NOT_FOUND');
  const n = normProduct({ ...body, sku: cur.sku }); tx(engine.db,()=>{writeProduct(engine.db, s, n, { allowUpdate: true, engine, principal });if(body?.editor!==undefined)writeProductEditor(engine.db,s.id,productId,body.editor);if(n.status!==cur.status&&body?.editor?.visibility===undefined)engine.db.prepare('UPDATE product_editor_details SET visibility=? WHERE store_id=? AND product_id=?').run(n.status==='active'?'visible':'hidden',s.id,productId);});
  audit(engine.db,{actor:principal.id,orgId:s.org_id,action:'commerce.product.update',resource:productId,decision:'allow',now:engine.now()});
  return getProduct(engine, principal, storeId, productId);
}
export function getProduct(engine, principal, storeId, productId) {
  const s = store(engine, principal, storeId, 'commerce.read'); const p = engine.db.prepare('SELECT * FROM products WHERE id=? AND store_id=?').get(productId, s.id); if (!p) throw bad('NOT_FOUND'); return shapeP(engine.db, p);
}
export function listProducts(engine, principal, storeId, { q = '', category = '' } = {}) {
  const s = store(engine, principal, storeId, 'commerce.read');
  const tagsByProduct = new Map();
  for (const t of engine.db.prepare('SELECT product_id,tag FROM product_tags WHERE store_id=? ORDER BY tag').all(s.id)) {
    if (!tagsByProduct.has(t.product_id)) tagsByProduct.set(t.product_id, []);
    tagsByProduct.get(t.product_id).push(t.tag);
  }
  const rows = engine.db.prepare('SELECT * FROM products WHERE store_id=? ORDER BY title').all(s.id).map((p) => ({ ...shapeP(engine.db, p), tags: tagsByProduct.get(p.id) ?? [] }));
  const needle = String(q).toLowerCase();
  return rows.filter((p) => (!needle || p.title.toLowerCase().includes(needle) || p.sku.toLowerCase().includes(needle)) && (!category || p.category === category));
}

// Importacao com conferencia: resultado por linha; SKU repetido nao duplica; uma linha ruim nao derruba as demais.
export function importProducts(engine, principal, storeId, rows) {
  const s = store(engine, principal, storeId, 'commerce.write');
  if (!Array.isArray(rows) || !rows.length || rows.length > 500) throw bad('BAD_REQUEST', 'rows');
  const out = []; const tally = { created: 0, updated: 0, unchanged: 0, error: 0 };
  rows.forEach((row, i) => {
    try { const r = writeProduct(engine.db, s, normProduct(row ?? {}), { allowUpdate: true, engine, principal }); out.push({ line: i + 1, sku: row.sku, result: r.result }); tally[r.result] += 1; }
    catch (e) { out.push({ line: i + 1, sku: typeof row?.sku === 'string' ? row.sku : null, result: 'error', error: e.code === 'BAD_REQUEST' ? `campo invalido: ${e.message}` : (e.code === 'QUOTA_EXCEEDED' ? 'limite do plano atingido' : e.message) }); tally.error += 1; }
  });
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'commerce.import', resource: s.id, decision: 'allow', reason: JSON.stringify(tally), now: engine.now() });
  return { tally, rows: out };
}

// Sugestao de IA entra como RASCUNHO para revisao; nunca altera o produto sozinha.
export function proposeAiDraft(engine, principal, storeId, productId, draft) {
  const s = store(engine, principal, storeId, 'commerce.write'); if (!engine.db.prepare('SELECT 1 FROM products WHERE id=? AND store_id=?').get(productId, s.id)) throw bad('NOT_FOUND');
  const d = { title: txt(draft?.title ?? '', 160, 'title'), description: txt(draft?.description ?? '', 4000, 'description', { empty: true }), seoTitle: txt(draft?.seoTitle ?? '', 70, 'seoTitle', { empty: true }), source: 'ia', proposedBy: principal.id, review: 'pendente' };
  engine.db.prepare('UPDATE products SET ai_draft=? WHERE id=?').run(JSON.stringify(d), productId); return getProduct(engine, principal, storeId, productId);
}
export function reviewAiDraft(engine, principal, storeId, productId, decision) {
  const s = store(engine, principal, storeId, 'commerce.write'); const p = engine.db.prepare('SELECT * FROM products WHERE id=? AND store_id=?').get(productId, s.id); if (!p?.ai_draft) throw bad('NOT_FOUND', 'sem rascunho');
  const d = JSON.parse(p.ai_draft);
  if (decision === 'approve') engine.db.prepare('UPDATE products SET title=?, description=?, seo_title=?, ai_draft=NULL, updated_at=? WHERE id=?').run(d.title, d.description, d.seoTitle, nowIso(), p.id);
  else if (decision === 'reject') engine.db.prepare('UPDATE products SET ai_draft=NULL WHERE id=?').run(p.id); else throw bad('BAD_REQUEST', 'decision');
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: `commerce.ai_draft.${decision}`, resource: `${s.id}/${p.sku}`, decision: 'allow', now: engine.now() });
  return getProduct(engine, principal, storeId, productId);
}

// ---------------- estoque (movimento idempotente por event_id) ----------------
export function adjustStock(engine, principal, storeId, { sku, delta, eventId, reason = 'ajuste manual' }) {
  const s = store(engine, principal, storeId, 'commerce.write', 'stock');
  if (typeof eventId !== 'string' || !eventId || eventId.length > 120) throw bad('BAD_REQUEST', 'eventId');
  if (!Number.isInteger(delta) || delta === 0 || Math.abs(delta) > 1_000_000) throw bad('BAD_REQUEST', 'delta');
  const db = engine.db; if (db.prepare('SELECT 1 FROM stock_events WHERE store_id=? AND event_id=? AND sku=?').get(s.id, eventId, sku)) return { replayed: true, ...stockOf(db, s.id, sku) };
  const v = db.prepare('SELECT stock FROM variants WHERE store_id=? AND sku=?').get(s.id, sku); if (!v) throw bad('NOT_FOUND', 'sku');
  if (v.stock + delta < 0) throw bad('CONFLICT', 'estoque insuficiente');
  db.exec('BEGIN IMMEDIATE'); try {
    if(stockConfig(db,s.id,sku).track_lots)throw bad('CONFLICT','Use a central de estoque com identificação de lote.');
    const current=db.prepare('SELECT stock FROM variants WHERE store_id=? AND sku=?').get(s.id,sku).stock;
    const reserved=db.prepare("SELECT COALESCE(SUM(qty),0) q FROM inventory_reservations WHERE store_id=? AND sku=? AND status='active' AND expires_at>?").get(s.id,sku,engine.now()).q;
    if(delta<0&&(current+delta<reserved||qtyAt(db,s.id,defaultLocation(db,s.id),sku)+delta<0))throw bad('CONFLICT','Estoque comprometido por reservas ou outros locais.');
    db.prepare('UPDATE variants SET stock=stock+? WHERE store_id=? AND sku=?').run(delta, s.id, sku);
    db.prepare('INSERT INTO stock_events(store_id,event_id,sku,delta,reason,at) VALUES (?,?,?,?,?,?)').run(s.id, eventId, sku, delta, String(reason).slice(0, 80), nowIso()); db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  if (v.stock === 0 && delta > 0) onRestock(engine, s, sku); // avise-me: enfileira (nao envia)
  return { replayed: false, ...stockOf(db, s.id, sku) };
}
const stockOf = (db, storeId, sku) => ({ sku, stock: db.prepare('SELECT stock FROM variants WHERE store_id=? AND sku=?').get(storeId, sku)?.stock ?? null });

// ---------------- pedidos e pagamento (sandbox simulado) ----------------
const shapeO = (o) => ({ id: o.id, status: o.status, totalCents: o.total_cents, items: JSON.parse(o.items), provider: o.provider, createdAt: o.created_at, updatedAt: o.updated_at });
export function createOrder(engine, principal, storeId, { items }, idemKey) {
  const s = store(engine, principal, storeId, 'commerce.write', 'orders'); if (s.realm === 'demo') throw bad('CONFLICT', 'loja de demonstracao nao aceita pedidos');
  if (typeof idemKey !== 'string' || !idemKey || idemKey.length > 120) throw bad('BAD_REQUEST', 'Idempotency-Key');
  const prior = engine.db.prepare('SELECT * FROM orders WHERE store_id=? AND idem_key=?').get(s.id, idemKey); if (prior) return { ...shapeO(prior), replayed: true };
  if (!Array.isArray(items) || !items.length || items.length > 50) throw bad('BAD_REQUEST', 'items');
  let total = 0; const lines = items.map((it) => {
    const qty = it?.qty; if (!Number.isInteger(qty) || qty < 1 || qty > 1000) throw bad('BAD_REQUEST', 'qty');
    const v = variantCommerce(engine.db,s.id,it.sku); if (!v) throw bad('NOT_FOUND', `sku ${it.sku}`); if(!isPurchasable(v))throw bad('CONFLICT','PRODUCT_NOT_FOR_SALE');
    total += v.price_cents * qty; return { sku: v.sku, qty, unitCents: v.price_cents, ...(v.stockUnlimited?{stockUnlimited:true}:{}) }; // preco e política de estoque congelados no pedido
  });
  requireQuota(engine, principal, s, 'ordersPerMonth', engine.db.prepare("SELECT COUNT(*) c FROM orders WHERE store_id=? AND substr(created_at,1,7)=substr(?,1,7)").get(s.id, nowIso()).c);
  const id = newId('ord'); const at = nowIso();
  engine.db.prepare("INSERT INTO orders(id,store_id,idem_key,status,total_cents,items,created_by,created_at,updated_at) VALUES (?,?,?, 'pending',?,?,?,?,?)").run(id, s.id, idemKey, total, JSON.stringify(lines), principal.id, at, at);
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'commerce.order.create', resource: id, decision: 'allow', now: engine.now() });
  return { ...shapeO(engine.db.prepare('SELECT * FROM orders WHERE id=?').get(id)), replayed: false };
}
export function listOrders(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read', 'orders');
  return engine.db.prepare('SELECT * FROM orders WHERE store_id=? ORDER BY created_at DESC, rowid DESC LIMIT 200').all(s.id).map(shapeO);
}
// Evento de pagamento: approved | failed | refunded. O mesmo event_id nunca altera estado nem estoque duas vezes.
export function paymentEvent(engine, principal, storeId, orderId, { eventId, kind }) {
  const s = store(engine, principal, storeId, kind === 'refunded' ? 'commerce.refund' : 'commerce.write', 'orders');assertFixtureAllowed(s);
  if (kind === 'refunded') engine._assert(principal, 'commerce.refund', { orgId: s.org_id, critical: true }); // reembolso = acao critica (MFA)
  if (typeof eventId !== 'string' || !eventId || eventId.length > 120) throw bad('BAD_REQUEST', 'eventId');
  if (!['approved', 'failed', 'refunded'].includes(kind)) throw bad('BAD_REQUEST', 'kind');
  const db = engine.db; const o = db.prepare('SELECT * FROM orders WHERE id=? AND store_id=?').get(orderId, s.id); if (!o) throw bad('NOT_FOUND');
  const seen = db.prepare('SELECT * FROM payment_events WHERE store_id=? AND event_id=?').get(s.id, eventId);
  if (seen) { if (seen.order_id !== orderId || seen.kind !== kind) throw bad('CONFLICT', 'eventId reutilizado com outros dados'); return { ...shapeO(o), replayed: true }; }
  const items = JSON.parse(o.items); const at = nowIso(); let next = o.status; let note = '';
  db.exec('BEGIN IMMEDIATE');
  try {
    if (kind === 'failed') { next = o.status === 'pending' ? 'payment_failed' : o.status; note = 'pagamento recusado: pedido NAO confirmado'; }
    else if (kind === 'approved') {
      if (o.status !== 'pending' && o.status !== 'payment_failed') { note = `ignorado: pedido ja esta ${o.status}`; }
      else if (items.some((l) => !l.stockUnlimited && (db.prepare('SELECT stock FROM variants WHERE store_id=? AND sku=?').get(s.id, l.sku)?.stock ?? 0) < l.qty)) { next = 'blocked_stock'; note = 'estoque insuficiente: pedido NAO confirmado'; }
      else { for (const l of items) { if(l.stockUnlimited)continue; db.prepare('UPDATE variants SET stock=stock-? WHERE store_id=? AND sku=?').run(l.qty, s.id, l.sku); db.prepare('INSERT INTO stock_events(store_id,event_id,sku,delta,reason,at) VALUES (?,?,?,?,?,?)').run(s.id, `pay:${eventId}`, l.sku, -l.qty, `pedido ${o.id}`, at); } next = 'paid'; }
    } else if (kind === 'refunded') {
      if (o.status !== 'paid') note = `ignorado: so pedido pago pode ser reembolsado (atual: ${o.status})`;
      else { for (const l of items) { if(l.stockUnlimited)continue; db.prepare('UPDATE variants SET stock=stock+? WHERE store_id=? AND sku=?').run(l.qty, s.id, l.sku); db.prepare('INSERT INTO stock_events(store_id,event_id,sku,delta,reason,at) VALUES (?,?,?,?,?,?)').run(s.id, `pay:${eventId}`, l.sku, l.qty, `reembolso ${o.id}`, at); } next = 'refunded'; }
    }
    if (next !== o.status) db.prepare('UPDATE orders SET status=?, updated_at=? WHERE id=?').run(next, at, o.id);
    db.prepare('INSERT INTO payment_events(store_id,event_id,order_id,kind,applied,note,at) VALUES (?,?,?,?,?,?,?)').run(s.id, eventId, o.id, kind, next !== o.status ? 1 : 0, note, at);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  audit(db, { actor: principal.id, orgId: s.org_id, action: `commerce.payment.${kind}`, resource: o.id, decision: 'allow', reason: next, now: engine.now() });
  return { ...shapeO(db.prepare('SELECT * FROM orders WHERE id=?').get(o.id)), replayed: false, note };
}

// ---------------- tema versionado com rollback ----------------
export function saveTheme(engine, principal, storeId, { name, sections }) {
  const s = store(engine, principal, storeId, 'commerce.write', 'themes');
  if (!Array.isArray(sections) || !sections.length || sections.length > 40 || sections.some((x) => typeof x?.type !== 'string' || !/^[a-z][a-z0-9_-]{1,30}$/.test(x.type))) throw bad('BAD_REQUEST', 'sections');
  const data = JSON.stringify(sections); if (data.length > 200_000) throw bad('BAD_REQUEST', 'tema grande demais');
  const v = (engine.db.prepare('SELECT MAX(version) v FROM theme_versions WHERE store_id=?').get(s.id).v ?? 0) + 1;
  engine.db.prepare('INSERT INTO theme_versions(store_id,version,name,data,created_by,created_at) VALUES (?,?,?,?,?,?)').run(s.id, v, txt(name, 80, 'name'), data, principal.id, nowIso());
  return { version: v, name: name.trim(), sections: sections.length };
}
export function themeState(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read', 'themes'); const a = engine.db.prepare('SELECT * FROM theme_active WHERE store_id=?').get(s.id);
  return { active: a?.version ?? null, previous: a?.previous ?? null, versions: engine.db.prepare('SELECT version,name,created_by createdBy,created_at createdAt FROM theme_versions WHERE store_id=? ORDER BY version DESC').all(s.id) };
}
export function themePreview(engine, principal, storeId, version) {
  const s = store(engine, principal, storeId, 'commerce.read', 'themes'); const t = engine.db.prepare('SELECT * FROM theme_versions WHERE store_id=? AND version=?').get(s.id, version); if (!t) throw bad('NOT_FOUND');
  return { version: t.version, name: t.name, sections: JSON.parse(t.data) };
}
export function activateTheme(engine, principal, storeId, version) {
  const s = store(engine, principal, storeId, 'commerce.read', 'themes'); engine._assert(principal, 'commerce.publish', { orgId: s.org_id, critical: true }); // publicar tema = MFA
  const v = Number(version); if (!engine.db.prepare('SELECT 1 FROM theme_versions WHERE store_id=? AND version=?').get(s.id, v)) throw bad('NOT_FOUND', 'versao');
  const a = engine.db.prepare('SELECT * FROM theme_active WHERE store_id=?').get(s.id); if (a?.version === v) return { ...themeState(engine, principal, storeId), replayed: true };
  engine.db.prepare('INSERT INTO theme_active(store_id,version,previous,changed_at) VALUES (?,?,?,?) ON CONFLICT(store_id) DO UPDATE SET version=excluded.version, previous=excluded.previous, changed_at=excluded.changed_at').run(s.id, v, a?.version ?? null, nowIso());
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'commerce.theme.activate', resource: `${s.id}@v${v}`, decision: 'allow', now: engine.now() });
  return { ...themeState(engine, principal, storeId), replayed: false };
}
export function rollbackTheme(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read', 'themes'); engine._assert(principal, 'commerce.publish', { orgId: s.org_id, critical: true });
  const a = engine.db.prepare('SELECT * FROM theme_active WHERE store_id=?').get(s.id); if (!a?.previous) throw bad('NOTHING_TO_ROLLBACK', 'nao ha versao anterior');
  engine.db.prepare('UPDATE theme_active SET version=?, previous=NULL, changed_at=? WHERE store_id=?').run(a.previous, nowIso(), s.id);
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'commerce.theme.rollback', resource: `${s.id}@v${a.version}->v${a.previous}`, decision: 'allow', now: engine.now() });
  return { ...themeState(engine, principal, storeId), rolledBackFrom: a.version };
}

// O lojista NAO altera o proprio plano (correcao critica). A rota existe apenas para recusar e auditar a tentativa; pedidos de upgrade/downgrade
// vao para /api/stores/:sid/subscription/requests e so o Master (ou evento de pagamento autenticado) ativa um plano.
export function setStorePlan(engine, principal, storeId, plan) {
  const s = store(engine, principal, storeId, 'commerce.read', 'settings');
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'commerce.plan.set', resource: s.id, decision: 'deny', reason: `PLAN_CHANGE_REQUIRES_MASTER:${String(plan).slice(0, 20)}`, now: engine.now() });
  throw Object.assign(new Error('forbidden:PLAN_CHANGE_REQUIRES_MASTER'), { code: 'FORBIDDEN', detail: { hint: 'use POST /api/stores/:sid/subscription/requests; a ativacao e do Master ou de pagamento autenticado' } });
}
export function storeEntitlements(engine, principal, storeId) { return entitlementsOf(store(engine, principal, storeId, 'commerce.read', 'settings')); }

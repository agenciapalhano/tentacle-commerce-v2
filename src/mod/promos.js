// Promocoes e ofertas (CHK-03, CHK-04, CHK-01, PED-04): motor deterministico de regras (percentual, fixo, frete gratis, compre X leve Y, brinde,
// desconto por pagamento = EXTENSAO PROPRIA), condicoes, vigencia, limites, empilhamento controlado, previa antes de ativar e desempenho.
// Order bump / upsell / downsell como ofertas com metricas de exibicao/aceite. Ativar exige confirmacao explicita e fica auditado.
import { register } from './router.js';
import { S, rec, bad, txt, int, oneOf, newId, nowIso, json, norm } from './kit.js';

export const KINDS = ['percent', 'fixed', 'free_shipping', 'buy_x_get_y', 'gift', 'payment_discount'];
const COND_KEYS = ['minCents', 'skus', 'categories', 'firstOrderOnly', 'ufs', 'methods', 'buySku', 'buyQty', 'getSku', 'getQty', 'getPercentBps', 'giftSku', 'method'];
const pct = (v, bps) => Math.floor((v * bps) / 10_000);
function cleanConditions(c = {}) { const o = {}; for (const k of Object.keys(c)) if (!COND_KEYS.includes(k)) throw bad('BAD_REQUEST', `condicao desconhecida: ${k}`); for (const k of ['minCents', 'buyQty', 'getQty', 'getPercentBps']) if (c[k] != null) o[k] = int(c[k], k, { max: 100_000_000 });
  for (const k of ['skus', 'categories', 'ufs', 'methods']) if (c[k] != null) { if (!Array.isArray(c[k]) || c[k].length > 100) throw bad('BAD_REQUEST', k); o[k] = c[k].map(String); } for (const k of ['buySku', 'getSku', 'giftSku', 'method']) if (c[k] != null) o[k] = txt(c[k], 60, k);
  if (c.firstOrderOnly != null) o.firstOrderOnly = Boolean(c.firstOrderOnly); return o; }
function validate(b) {
  const kind = oneOf(b.kind, KINDS, 'kind'); const cond = cleanConditions(b.conditions); let value = b.value ?? 0;
  if (kind === 'percent') value = int(value, 'value', { min: 1, max: 10_000 }); if (kind === 'fixed' || kind === 'payment_discount') value = kind === 'payment_discount' ? int(value, 'value', { min: 1, max: 10_000 }) : int(value, 'value', { min: 1 });
  if (kind === 'buy_x_get_y' && !(cond.buySku && cond.buyQty && cond.getSku && cond.getQty)) throw bad('BAD_REQUEST', 'buy_x_get_y exige buySku, buyQty, getSku, getQty');
  if (kind === 'gift' && !cond.giftSku) throw bad('BAD_REQUEST', 'gift exige giftSku'); if (kind === 'payment_discount' && !cond.method) throw bad('BAD_REQUEST', 'payment_discount exige method');
  for (const k of ['startsAt', 'endsAt']) if (b[k] != null && Number.isNaN(Date.parse(b[k]))) throw bad('BAD_REQUEST', k); if (b.startsAt && b.endsAt && Date.parse(b.endsAt) <= Date.parse(b.startsAt)) throw bad('BAD_REQUEST', 'vigencia invalida');
  return { kind, value, cond };
}
export function evaluatePromotions(db, s, { lines = [], subtotal = 0, coupon = null, method = null, uf = null, customerEmail = '', nowMs = Date.now() }) {
  const promos = db.prepare("SELECT * FROM store_promos WHERE store_id=? AND status='active' ORDER BY priority, created_at").all(s.id); const applied = []; const rejected = []; const gifts = []; let freeShipping = false;
  const code = coupon ? String(coupon).toUpperCase() : null; const cat = (sku) => db.prepare('SELECT p.category c FROM variants v JOIN products p ON p.id=v.product_id WHERE v.store_id=? AND v.sku=?').get(s.id, sku)?.c;
  const first = !customerEmail || !db.prepare("SELECT 1 FROM customers c JOIN customer_orders co ON co.customer_id=c.id WHERE c.store_id=? AND c.email_norm=?").get(s.id, norm(customerEmail));
  for (const p of promos) {
    const c = json(p.conditions, {}); const rej = (reason) => rejected.push({ id: p.id, name: p.name, reason });
    if (p.starts_at && Date.parse(p.starts_at) > nowMs) { rej('ainda nao vigente'); continue; } if (p.ends_at && Date.parse(p.ends_at) <= nowMs) { rej('expirada'); continue; }
    if (p.code && p.code !== code) { rej('codigo nao informado'); continue; }
    if (p.max_uses != null && db.prepare('SELECT COUNT(*) n FROM promo_uses WHERE promo_id=?').get(p.id).n >= p.max_uses) { rej('limite de usos'); continue; }
    if (p.per_customer_max != null && customerEmail && db.prepare('SELECT COUNT(*) n FROM promo_uses WHERE promo_id=? AND customer=?').get(p.id, norm(customerEmail)).n >= p.per_customer_max) { rej('limite por cliente'); continue; }
    if (c.minCents != null && subtotal < c.minCents) { rej('minimo nao atingido'); continue; } if (c.firstOrderOnly && !first) { rej('so primeira compra'); continue; }
    if (c.ufs && !c.ufs.includes(uf)) { rej('regiao'); continue; } if (c.methods && !c.methods.includes(method)) { rej('meio de pagamento'); continue; }
    const el = lines.filter((l) => (!c.skus || c.skus.includes(l.sku)) && (!c.categories || c.categories.includes(cat(l.sku)))); const base = el.reduce((a, l) => a + l.unitCents * l.qty, 0);
    if ((c.skus || c.categories) && !el.length) { rej('nenhum item elegivel'); continue; }
    let cents = 0;
    if (p.kind === 'percent') cents = pct(base, p.value); else if (p.kind === 'fixed') cents = Math.min(p.value, base);
    else if (p.kind === 'free_shipping') { freeShipping = true; applied.push({ id: p.id, name: p.name, kind: p.kind, cents: 0, stackable: true }); continue; }
    else if (p.kind === 'payment_discount') { if (method !== c.method) { rej('meio de pagamento'); continue; } cents = pct(subtotal, p.value); }
    else if (p.kind === 'buy_x_get_y') { const buy = lines.filter((l) => l.sku === c.buySku).reduce((a, l) => a + l.qty, 0); const sets = Math.floor(buy / c.buyQty); const gets = Math.min(sets * c.getQty, lines.filter((l) => l.sku === c.getSku).reduce((a, l) => a + l.qty, 0)); const unit = lines.find((l) => l.sku === c.getSku)?.unitCents ?? 0; if (!gets) { rej('condicao nao atendida'); continue; } cents = pct(unit * gets, c.getPercentBps ?? 10_000); }
    else if (p.kind === 'gift') { gifts.push({ sku: c.giftSku, qty: 1, promoId: p.id }); applied.push({ id: p.id, name: p.name, kind: p.kind, cents: 0, stackable: true }); continue; }
    if (cents > 0) applied.push({ id: p.id, name: p.name, kind: p.kind, cents, stackable: Boolean(p.stackable) });
  }
  const stack = applied.filter((a) => a.stackable); const solo = applied.filter((a) => !a.stackable && a.cents > 0).sort((a, b) => b.cents - a.cents)[0];
  const used = [...stack, ...(solo ? [solo] : [])]; const dropped = applied.filter((a) => !used.includes(a) && a.cents > 0).map((a) => ({ id: a.id, name: a.name, reason: 'nao empilhavel: maior desconto prevaleceu' }));
  return { discountCents: Math.min(subtotal, used.reduce((a, x) => a + x.cents, 0)), freeShipping, gifts, applied: used.map(({ id, name, kind, cents }) => ({ id, name, kind, cents })), rejected: [...rejected, ...dropped] };
}
export function recordPromoUses(db, storeId, ref, applied, customerEmail, at = nowIso()) { for (const a of applied ?? []) db.prepare('INSERT OR IGNORE INTO promo_uses(store_id,promo_id,ref,customer,cents,at) VALUES (?,?,?,?,?,?)').run(storeId, a.id, ref, norm(customerEmail), a.cents ?? 0, at); }
const view = (p) => ({ id: p.id, name: p.name, code: p.code, kind: p.kind, value: p.value, conditions: json(p.conditions, {}), startsAt: p.starts_at, endsAt: p.ends_at, priority: p.priority, stackable: Boolean(p.stackable), maxUses: p.max_uses, perCustomerMax: p.per_customer_max, status: p.status });
const getP = (db, s, id) => { const p = db.prepare('SELECT * FROM store_promos WHERE store_id=? AND id=?').get(s.id, String(id)); if (!p) throw bad('NOT_FOUND'); return p; };
const catSkus = (db, s, skus) => skus.map((k) => { const v = db.prepare('SELECT price_cents p FROM variants WHERE store_id=? AND sku=?').get(s.id, k.sku); if (!v) throw bad('NOT_FOUND', `sku ${k.sku}`); return { sku: k.sku, qty: int(k.qty, 'qty', { min: 1, max: 1000 }), unitCents: v.p }; });

register([
  ['POST', '/api/stores/:sid/promotions', (c) => { const s = S(c, 'commerce.write', 'marketing'); const b = c.body; const v = validate(b); const id = newId('pro'); const code = b.code ? txt(b.code, 30, 'code').toUpperCase() : null; if (code && !/^[A-Z0-9_-]{3,30}$/.test(code)) throw bad('BAD_REQUEST', 'code');
    try { c.engine.db.prepare("INSERT INTO store_promos(id,store_id,name,code,kind,value,conditions,starts_at,ends_at,priority,stackable,max_uses,per_customer_max,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,'draft',?,?,?)").run(id, s.id, txt(b.name, 80, 'name'), code, v.kind, v.value, JSON.stringify(v.cond), b.startsAt ?? null, b.endsAt ?? null, int(b.priority ?? 100, 'priority', { max: 10000 }), b.stackable ? 1 : 0, b.maxUses == null ? null : int(b.maxUses, 'maxUses', { min: 1 }), b.perCustomerMax == null ? null : int(b.perCustomerMax, 'perCustomerMax', { min: 1 }), c.principal.id, nowIso(), nowIso()); } catch (e) { if (/UNIQUE/.test(e.message)) throw bad('CONFLICT', 'codigo ja existe'); throw e; }
    rec(c, s, 'promotion.create', id); return view(getP(c.engine.db, s, id)); }],
  ['GET', '/api/stores/:sid/promotions', (c) => { const s = S(c, 'commerce.read', 'marketing'); return c.engine.db.prepare('SELECT * FROM store_promos WHERE store_id=? ORDER BY created_at DESC').all(s.id).map(view); }],
  ['PUT', '/api/stores/:sid/promotions/:id', (c) => { const s = S(c, 'commerce.write', 'marketing'); const p = getP(c.engine.db, s, c.params.id); if (p.status === 'active') throw bad('CONFLICT', 'pause antes de editar uma promocao ativa'); const b = { ...view(p), ...c.body, startsAt: c.body.startsAt ?? p.starts_at, endsAt: c.body.endsAt ?? p.ends_at }; const v = validate(b);
    c.engine.db.prepare('UPDATE store_promos SET name=?, kind=?, value=?, conditions=?, starts_at=?, ends_at=?, priority=?, stackable=?, max_uses=?, per_customer_max=?, updated_at=? WHERE id=?').run(txt(b.name, 80, 'name'), v.kind, v.value, JSON.stringify(v.cond), b.startsAt ?? null, b.endsAt ?? null, b.priority ?? 100, b.stackable ? 1 : 0, b.maxUses ?? null, b.perCustomerMax ?? null, nowIso(), p.id); rec(c, s, 'promotion.update', p.id); return view(getP(c.engine.db, s, p.id)); }],
  ['POST', '/api/stores/:sid/promotions/preview', (c) => { const s = S(c, 'commerce.read', 'marketing'); const lines = catSkus(c.engine.db, s, c.body.items ?? []); const sub = lines.reduce((a, l) => a + l.unitCents * l.qty, 0); return { subtotalCents: sub, ...evaluatePromotions(c.engine.db, s, { lines, subtotal: sub, coupon: c.body.coupon, method: c.body.method, uf: c.body.uf, customerEmail: c.body.email, nowMs: c.engine.now() }) }; }],
  ['POST', '/api/stores/:sid/promotions/:id/status', (c) => { const s = S(c, 'commerce.write', 'marketing'); const p = getP(c.engine.db, s, c.params.id); const to = oneOf(c.body.to, ['active', 'paused'], 'to');
    if (to === 'active' && c.body.confirm !== true) throw bad('BAD_REQUEST', 'ativar exige confirm:true apos a previa'); if (p.status === to) return view(p);
    c.engine.db.prepare('UPDATE store_promos SET status=?, updated_at=? WHERE id=?').run(to, nowIso(), p.id); rec(c, s, `promotion.${to}`, p.id); return view(getP(c.engine.db, s, p.id)); }],
  ['GET', '/api/stores/:sid/promotions/:id/performance', (c) => { const s = S(c, 'commerce.read', 'marketing'); const p = getP(c.engine.db, s, c.params.id); const r = c.engine.db.prepare('SELECT COUNT(*) uses, COALESCE(SUM(cents),0) discount, COUNT(DISTINCT customer) customers FROM promo_uses WHERE promo_id=?').get(p.id); return { id: p.id, uses: r.uses, discountCents: r.discount, customers: r.customers, remaining: p.max_uses == null ? null : Math.max(0, p.max_uses - r.uses) }; }],
  // ofertas (order bump / upsell / downsell)
  ['POST', '/api/stores/:sid/offers', (c) => { const s = S(c, 'commerce.write', 'marketing'); const b = c.body; const db = c.engine.db; if (!db.prepare('SELECT 1 FROM variants WHERE store_id=? AND sku=?').get(s.id, String(b.offerSku))) throw bad('NOT_FOUND', 'sku da oferta');
    if (b.triggerSku && !db.prepare('SELECT 1 FROM variants WHERE store_id=? AND sku=?').get(s.id, String(b.triggerSku))) throw bad('NOT_FOUND', 'sku gatilho'); const id = newId('off');
    db.prepare("INSERT INTO offers(id,store_id,kind,trigger_sku,offer_sku,discount_bps,headline,status,created_at) VALUES (?,?,?,?,?,?,?,'draft',?)").run(id, s.id, oneOf(b.kind, ['order_bump', 'upsell', 'downsell'], 'kind'), b.triggerSku ?? null, b.offerSku, int(b.discountBps ?? 0, 'discountBps', { max: 9000 }), txt(b.headline ?? '', 120, 'headline', { empty: true }), nowIso()); rec(c, s, 'offer.create', id); return { id }; }],
  ['POST', '/api/stores/:sid/offers/:id/status', (c) => { const s = S(c, 'commerce.write', 'marketing'); const o = c.engine.db.prepare('SELECT * FROM offers WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!o) throw bad('NOT_FOUND'); const to = oneOf(c.body.to, ['active', 'paused'], 'to'); c.engine.db.prepare('UPDATE offers SET status=? WHERE id=?').run(to, o.id); rec(c, s, `offer.${to}`, o.id); return { id: o.id, status: to }; }],
  ['GET', '/api/stores/:sid/offers', (c) => { const s = S(c, 'commerce.read', 'marketing'); return c.engine.db.prepare('SELECT id,kind,trigger_sku triggerSku,offer_sku offerSku,discount_bps discountBps,headline,status,shown,accepted FROM offers WHERE store_id=? ORDER BY created_at').all(s.id).map((o) => ({ ...o, conversion: o.shown ? Math.round((o.accepted / o.shown) * 10000) / 100 : null })); }],
  ['POST', '/api/stores/:sid/offers/applicable', (c) => { const s = S(c, 'commerce.read', 'marketing'); const skus = Array.isArray(c.body.skus) ? c.body.skus.map(String) : []; const rows = c.engine.db.prepare("SELECT * FROM offers WHERE store_id=? AND status='active' AND (trigger_sku IS NULL OR trigger_sku IN (" + (skus.map(() => '?').join(',') || "''") + '))').all(s.id, ...skus).filter((o) => !skus.includes(o.offer_sku));
    for (const o of rows) c.engine.db.prepare('UPDATE offers SET shown=shown+1 WHERE id=?').run(o.id); return rows.map((o) => ({ id: o.id, kind: o.kind, offerSku: o.offer_sku, discountBps: o.discount_bps, headline: o.headline })); }],
  ['POST', '/api/stores/:sid/offers/:id/accept', (c) => { const s = S(c, 'commerce.write', 'marketing'); const o = c.engine.db.prepare('SELECT * FROM offers WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!o) throw bad('NOT_FOUND'); c.engine.db.prepare('UPDATE offers SET accepted=accepted+1 WHERE id=? AND accepted<shown').run(o.id); return { id: o.id }; }],
]);

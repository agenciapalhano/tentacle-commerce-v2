// Links de carrinho (NUV-004/NUV-005) e correcao de e-mail do pedido (PED-10). Local, sem envio real; correcao auditada e restrita.
import { register, registerPublic } from './router.js';
import { S, rec, bad, newId, nowIso, json, norm } from './kit.js';
import { upsertCustomer, syncCustomers } from './customers.js';

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const items = (db, sid, raw) => {
  if (!Array.isArray(raw) || !raw.length || raw.length > 20) throw bad('BAD_REQUEST', 'items: de 1 a 20 itens');
  const seen = new Set();
  return raw.map((l) => {
    const sku = String(l?.sku ?? ''), qty = l?.qty; if (!Number.isInteger(qty) || qty < 1 || qty > 999) throw bad('BAD_REQUEST', `quantidade invalida: ${sku}`);
    if (seen.has(sku)) throw bad('BAD_REQUEST', `sku repetido: ${sku}`); seen.add(sku);
    const v = db.prepare("SELECT v.sku FROM variants v JOIN products p ON p.id=v.product_id WHERE p.store_id=? AND v.sku=? AND p.status='active'").get(sid, sku); if (!v) throw bad('BAD_REQUEST', `sku inexistente ou inativo: ${sku}`);
    return { sku, qty };
  });
};

register([
  ['POST', '/api/stores/:sid/checkout/cart-links', (c) => { const s = S(c, 'commerce.write', 'payments'); const db = c.engine.db; const it = items(db, s.id, c.body.items); const slug = db.prepare('SELECT slug FROM store_site WHERE store_id=?').get(s.id)?.slug;
    if (!slug) throw bad('CONFLICT', 'defina o endereco da vitrine antes de criar links');
    const coupon = c.body.coupon == null ? null : String(c.body.coupon).slice(0, 40); const id = newId('lnk'); const code = id.slice(-10);
    db.prepare('INSERT INTO cart_links(id,store_id,code,items,coupon,hits,created_by,created_at) VALUES (?,?,?,?,?,0,?,?)').run(id, s.id, code, JSON.stringify(it), coupon, c.principal.id, nowIso());
    rec(c, s, 'checkout.cart_link.create', id, { items: it.length }); return { id, code, url: `/api/public/shop/${slug}/cart/${code}`, items: it, coupon }; }],
  ['GET', '/api/stores/:sid/checkout/cart-links', (c) => { const s = S(c, 'commerce.read', 'payments'); return c.engine.db.prepare('SELECT id,code,items,coupon,hits,created_at createdAt FROM cart_links WHERE store_id=? AND revoked=0 ORDER BY created_at DESC').all(s.id).map((r) => ({ ...r, items: json(r.items, []) })); }],
  ['POST', '/api/stores/:sid/checkout/cart-links/:id/revoke', (c) => { const s = S(c, 'commerce.write', 'payments'); const r = c.engine.db.prepare('UPDATE cart_links SET revoked=1 WHERE id=? AND store_id=? AND revoked=0').run(c.params.id, s.id); if (!r.changes) throw bad('NOT_FOUND'); rec(c, s, 'checkout.cart_link.revoke', c.params.id); return { id: c.params.id, revoked: true }; }],
  // PED-10: corrige o e-mail da compra. Exige motivo; recusa se o novo e-mail pertence a outro cliente (use a mesclagem); mantem o historico.
  ['POST', '/api/stores/:sid/order-email-corrections', (c) => { const s = S(c, 'commerce.write', 'orders'); const db = c.engine.db; const b = c.body;
    if (typeof b.email !== 'string' || !EMAIL.test(b.email)) throw bad('BAD_REQUEST', 'email invalido'); if (typeof b.reason !== 'string' || b.reason.trim().length < 5 || b.reason.length > 300) throw bad('BAD_REQUEST', 'motivo (5 a 300 caracteres)');
    const o = db.prepare('SELECT id,status FROM orders WHERE id=? AND store_id=?').get(String(b.orderId ?? ''), s.id); if (!o) throw bad('NOT_FOUND'); syncCustomers(db, s);
    const link = db.prepare('SELECT customer_id FROM customer_orders WHERE store_id=? AND order_id=?').get(s.id, o.id); const sess = db.prepare('SELECT id, customer FROM checkout_sessions WHERE store_id=? AND order_id=?').get(s.id, o.id);
    if (!link && !sess) throw bad('CONFLICT', 'pedido sem cliente associado');
    const old = sess ? json(sess.customer, {}).email : db.prepare('SELECT email FROM customers WHERE id=?').get(link.customer_id)?.email;
    if (norm(old) === norm(b.email)) throw bad('CONFLICT', 'o e-mail informado ja e o atual');
    const other = db.prepare('SELECT id FROM customers WHERE store_id=? AND email_norm=? AND merged_into IS NULL').get(s.id, norm(b.email)); const cur = link ? db.prepare('SELECT * FROM customers WHERE id=?').get(link.customer_id) : null;
    if (other && other.id !== cur?.id) throw bad('CONFLICT', 'o novo e-mail ja pertence a outro cliente; mescle os cadastros');
    db.exec('BEGIN'); try {
      if (sess) { const cu = json(sess.customer, {}); cu.email = b.email; db.prepare('UPDATE checkout_sessions SET customer=? WHERE id=?').run(JSON.stringify(cu), sess.id); }
      if (cur) { const other2 = db.prepare('SELECT COUNT(*) n FROM customer_orders WHERE store_id=? AND customer_id=?').get(s.id, cur.id).n;
        if (other2 === 1) db.prepare('UPDATE customers SET email=?, email_norm=? WHERE id=?').run(b.email, norm(b.email), cur.id);
        else { const { id } = upsertCustomer(db, s, { email: b.email, name: cur.name, source: 'correction' }); db.prepare('UPDATE customer_orders SET customer_id=? WHERE store_id=? AND order_id=?').run(id, s.id, o.id); } }
      db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    rec(c, s, 'order.email_correction', o.id, { reason: b.reason.trim() }); return { orderId: o.id, corrected: true, note: 'o e-mail anterior nao e exibido; o historico registra apenas a correcao e o motivo' }; }],
]);

registerPublic([
  ['GET', '/api/public/shop/:slug/cart/:code', (c) => { const st = c.db.prepare('SELECT * FROM store_site WHERE slug=? AND preview_enabled=1').get(c.params.slug); if (!st) return { __notFound: true };
    const l = c.db.prepare('SELECT * FROM cart_links WHERE store_id=? AND code=? AND revoked=0').get(st.store_id, c.params.code); if (!l) return { __notFound: true }; c.db.prepare('UPDATE cart_links SET hits=hits+1 WHERE id=?').run(l.id);
    const lines = json(l.items, []).map((it) => { const v = c.db.prepare("SELECT v.sku, v.option, v.price_cents, v.stock, p.title FROM variants v JOIN products p ON p.id=v.product_id WHERE p.store_id=? AND v.sku=? AND p.status='active'").get(st.store_id, it.sku); return v ? { sku: v.sku, title: v.title, option: v.option, qty: it.qty, unitCents: v.price_cents, available: v.stock >= it.qty } : { sku: it.sku, qty: it.qty, available: false, unavailable: true }; });
    return { items: lines, subtotalCents: lines.reduce((a, x) => a + (x.unitCents ?? 0) * x.qty, 0), coupon: l.coupon, allAvailable: lines.every((x) => x.available), next: 'inicie uma sessao de checkout com estes itens (API de checkout autenticada da loja)' }; }],
]);

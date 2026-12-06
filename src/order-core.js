import { variantCommerce } from './product-editor-details.js';
// Insercao de pedido com precos CONGELADOS por canal (B2B, PDV, marketplace), reutilizando a tabela `orders` (mesmo formato de itens) e a franquia mensal.
import { newId, nowIso } from './db.js';
import { requireQuota } from './entitlements.js';
export function monthOrders(db, storeId) { return db.prepare('SELECT COUNT(*) c FROM orders WHERE store_id=? AND substr(created_at,1,7)=substr(?,1,7)').get(storeId, nowIso()).c; }
export function insertOrder(engine, principal, s, { lines, idemKey, status = 'pending', channel, meta = {} }) {
  const db = engine.db; const prior = db.prepare('SELECT * FROM orders WHERE store_id=? AND idem_key=?').get(s.id, idemKey); if (prior) return { order: prior, replayed: true };
  requireQuota(engine, principal, s, 'ordersPerMonth', monthOrders(db, s.id));
  lines=lines.map(l=>{const v=variantCommerce(db,s.id,l.sku);return {...l,...(v?.stockUnlimited?{stockUnlimited:true}:{})};});
  const total = lines.reduce((a, l) => a + l.unitCents * l.qty, 0) + (meta.shippingCents ?? 0); const id = newId('ord'); const at = nowIso();
  db.prepare('INSERT INTO orders(id,store_id,idem_key,status,total_cents,items,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, s.id, idemKey, status, total, JSON.stringify(lines), principal.id, at, at);
  db.prepare('INSERT INTO order_meta(order_id,store_id,channel,customer_id,branch_id,seller_id,location_id,market_id,currency,detail) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, s.id, channel, meta.customerId ?? null, meta.branchId ?? null, meta.sellerId ?? null, meta.locationId ?? null, meta.marketId ?? null, meta.currency ?? 'BRL', JSON.stringify(meta.detail ?? {}));
  if (meta.customerId) db.prepare('INSERT OR IGNORE INTO customer_orders(store_id,order_id,customer_id) VALUES (?,?,?)').run(s.id, id, meta.customerId);
  return { order: db.prepare('SELECT * FROM orders WHERE id=?').get(id), replayed: false };
}
export const orderView = (o) => ({ id: o.id, status: o.status, totalCents: o.total_cents, items: JSON.parse(o.items), createdAt: o.created_at });

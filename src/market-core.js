import { nowIso } from './db.js';
const json = (v, d = null) => { try { return v == null ? d : JSON.parse(v); } catch { return d; } };
const EVENTS = { 'events.order_paid': 'order.paid', 'events.order_refunded': 'order.refunded' };
// Enfileira (nunca envia) eventos de pedido para apps de terceiros instalados, respeitando o escopo consentido; payload minimo, sem dados pessoais.
export function enqueueMarketEvent(engine, s, event, data) {
  const db = engine.db; const out = [];
  for (const r of db.prepare("SELECT i.listing_id, l.manifest, m.scopes FROM market_app_installs i JOIN market_listings l ON l.id=i.listing_id AND l.status='approved' JOIN market_licenses m ON m.listing_id=i.listing_id AND m.store_id=i.store_id AND m.state='granted' WHERE i.store_id=? AND i.enabled=1").all(s.id)) {
    const sc = json(r.scopes, []); if (!sc.some((x) => EVENTS[x] === event)) continue;
    db.prepare("INSERT INTO market_app_outbox(store_id,listing_id,event,payload,at) VALUES (?,?,?,?,?)").run(s.id, r.listing_id, event, JSON.stringify({ orderId: data.orderId, totalCents: data.totalCents ?? null }), nowIso()); out.push(r.listing_id);
  }
  return out;
}

// Nucleo do estoque avancado (Q44). Invariante: `variants.stock` e o TOTAL vendavel da loja (legado preservado: checkout, pedidos e ajustes continuam valendo).
// A quantidade do local PADRAO e derivada: total - soma dos demais locais. Assim, vendas/ajustes legados debitam o local padrao sem dessincronizar nada.
// Lotes (opcionais por SKU) sao alocacao FEFO do estoque; `syncLots` reconcilia lotes com baixas legadas (venda) de forma deterministica.
import { newId, nowIso } from './db.js';
export const bad = (code, m, detail) => Object.assign(new Error(m ?? code), { code, ...(detail ? { detail } : {}) });
const tx = (db, fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* encerrada */ } throw e; } };
export { tx };

export function defaultLocation(db, storeId) {
  let l = db.prepare('SELECT * FROM stock_locations WHERE store_id=? AND is_default=1').get(storeId);
  if (!l) { const id = newId('loc'); db.prepare("INSERT OR IGNORE INTO stock_locations(id,store_id,code,name,kind,is_default,active,created_at) VALUES (?,?,?,?,?,1,1,?)").run(id, storeId, 'principal', 'Estoque principal', 'main', nowIso()); l = db.prepare('SELECT * FROM stock_locations WHERE store_id=? AND is_default=1').get(storeId); }
  return l;
}
export const getLocation = (db, storeId, id) => { const l = db.prepare('SELECT * FROM stock_locations WHERE store_id=? AND id=?').get(storeId, String(id)); if (!l) throw bad('NOT_FOUND', 'local de estoque'); return l; };
export const totalOf = (db, storeId, sku) => { const v = db.prepare('SELECT stock FROM variants WHERE store_id=? AND sku=?').get(storeId, sku); if (!v) throw bad('NOT_FOUND', `sku ${sku}`); return v.stock; };
const otherSum = (db, storeId, sku, defId) => db.prepare('SELECT COALESCE(SUM(qty),0) n FROM location_stock WHERE store_id=? AND sku=? AND location_id<>?').get(storeId, sku, defId).n;
export function qtyAt(db, storeId, loc, sku) {
  const d = defaultLocation(db, storeId);
  if (loc.id === d.id) return totalOf(db, storeId, sku) - otherSum(db, storeId, sku, d.id);
  return db.prepare('SELECT qty FROM location_stock WHERE store_id=? AND location_id=? AND sku=?').get(storeId, loc.id, sku)?.qty ?? 0;
}
const setAt = (db, storeId, loc, sku, qty) => db.prepare('INSERT INTO location_stock(store_id,location_id,sku,qty) VALUES (?,?,?,?) ON CONFLICT(store_id,location_id,sku) DO UPDATE SET qty=excluded.qty').run(storeId, loc.id, sku, qty);
const log = (db, m) => db.prepare('INSERT INTO stock_movements(store_id,event_id,sku,location_id,delta,kind,ref,lot_id,actor,note,at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(m.storeId, m.eventId, m.sku, m.locationId, m.delta, m.kind, m.ref ?? null, m.lotId ?? null, m.actor, String(m.note ?? '').slice(0, 200), nowIso());
export const seen = (db, storeId, eventId, sku, locId) => !!db.prepare('SELECT 1 FROM stock_movements WHERE store_id=? AND event_id=? AND sku=? AND location_id=?').get(storeId, eventId, sku, locId);
export const config = (db, storeId, sku) => db.prepare('SELECT * FROM stock_sku_config WHERE store_id=? AND sku=?').get(storeId, sku) ?? { track_lots: 0, track_expiry: 0, reorder_point: 0, reorder_qty: 0, preferred_supplier: null };

// Movimento unitario em um local (entrada/saida/ajuste). Idempotente por (event_id, sku, local). Nunca deixa saldo negativo.
export function move(db, { storeId, eventId, sku, loc, delta, kind, ref, lotId, actor, note }) {
  if (seen(db, storeId, eventId, sku, loc.id)) return { replayed: true };
  const d = defaultLocation(db, storeId); const cur = qtyAt(db, storeId, loc, sku);
  if (cur + delta < 0) throw bad('CONFLICT', 'estoque insuficiente no local', { sku, location: loc.code, available: cur, requested: -delta });
  const total = totalOf(db, storeId, sku);
  if (loc.id === d.id) db.prepare('UPDATE variants SET stock=stock+? WHERE store_id=? AND sku=?').run(delta, storeId, sku);
  else { db.prepare('UPDATE variants SET stock=stock+? WHERE store_id=? AND sku=?').run(delta, storeId, sku); setAt(db, storeId, loc, sku, cur + delta); }
  void total; log(db, { storeId, eventId, sku, locationId: loc.id, delta, kind, ref, lotId, actor, note });
  return { replayed: false };
}
// Transferencia interna entre locais: o total nao muda; so a distribuicao.
export function shift(db, { storeId, eventId, sku, from, to, qty, ref, actor, lotId }) {
  if (seen(db, storeId, eventId, sku, from.id)) return { replayed: true };
  const d = defaultLocation(db, storeId); const cur = qtyAt(db, storeId, from, sku);
  if (qty <= 0 || cur < qty) throw bad('CONFLICT', 'estoque insuficiente no local de origem', { sku, location: from.code, available: cur, requested: qty });
  if (from.id !== d.id) setAt(db, storeId, from, sku, cur - qty);
  if (to.id !== d.id) setAt(db, storeId, to, sku, qtyAt(db, storeId, to, sku) + qty);
  log(db, { storeId, eventId, sku, locationId: from.id, delta: -qty, kind: 'transfer_out', ref, lotId, actor });
  log(db, { storeId, eventId, sku, locationId: to.id, delta: qty, kind: 'transfer_in', ref, lotId, actor });
  return { replayed: false };
}

// ---- Lotes (FEFO) ----
const lotsOf = (db, storeId, sku, locId = null) => db.prepare(`SELECT * FROM stock_lots WHERE store_id=? AND sku=? AND qty>0 ${locId ? 'AND location_id=?' : ''} ORDER BY (expires_on IS NULL), expires_on, received_at, id`).all(...(locId ? [storeId, sku, locId] : [storeId, sku]));
export const lotSum = (db, storeId, sku, locId = null) => lotsOf(db, storeId, sku, locId).reduce((a, l) => a + l.qty, 0);
export const today = (now) => new Date(now).toISOString().slice(0, 10);
// Sai quantidade dos lotes em ordem FEFO (somente lotes ativos e nao vencidos, salvo `any`). Retorna a alocacao.
export function consumeLots(db, storeId, sku, locId, qty, { now, any = false } = {}) {
  let need = qty; const out = []; const t = today(now);
  for (const l of lotsOf(db, storeId, sku, locId)) {
    if (need <= 0) break;
    if (!any && (l.status !== 'active' || (l.expires_on && l.expires_on < t))) continue;
    const take = Math.min(l.qty, need); db.prepare('UPDATE stock_lots SET qty=qty-? WHERE id=?').run(take, l.id); out.push({ lotId: l.id, lotCode: l.lot_code, qty: take, expiresOn: l.expires_on }); need -= take;
  }
  if (need > 0) throw bad('CONFLICT', 'lotes insuficientes (ou vencidos/bloqueados)', { sku, missing: need });
  return out;
}
// Reconcilia lotes com baixas legadas: se a soma dos lotes excede o total do SKU (venda debitou variants.stock), consome FEFO a diferenca.
export function syncLots(db, storeId, sku, now, actor = 'system:lots') {
  const cfg = config(db, storeId, sku); if (!cfg.track_lots) return 0;
  const excess = lotSum(db, storeId, sku) - totalOf(db, storeId, sku); if (excess <= 0) return 0;
  let need = excess; const t = nowIso();
  for (const l of lotsOf(db, storeId, sku)) { if (need <= 0) break; const take = Math.min(l.qty, need); db.prepare('UPDATE stock_lots SET qty=qty-? WHERE id=?').run(take, l.id); db.prepare('INSERT INTO stock_movements(store_id,event_id,sku,location_id,delta,kind,ref,lot_id,actor,note,at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(storeId, `sync:${l.id}:${l.qty}`, sku, l.location_id, -take, 'sale_fefo', null, l.id, actor, 'baixa FEFO reconciliada com venda', t); need -= take; }
  return excess;
}
export function addLot(db, { storeId, sku, locId, lotCode, expiresOn, qty, supplierId, status = 'active' }) {
  const ex = db.prepare('SELECT * FROM stock_lots WHERE store_id=? AND sku=? AND location_id=? AND lot_code=?').get(storeId, sku, locId, lotCode);
  if (ex) { if ((ex.expires_on ?? null) !== (expiresOn ?? null)) throw bad('CONFLICT', 'lote existente com validade diferente'); db.prepare('UPDATE stock_lots SET qty=qty+? WHERE id=?').run(qty, ex.id); return ex.id; }
  const id = newId('lot'); db.prepare('INSERT INTO stock_lots(id,store_id,sku,location_id,lot_code,expires_on,qty,status,supplier_id,received_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, storeId, sku, locId, lotCode, expiresOn ?? null, qty, status, supplierId ?? null, nowIso()); return id;
}

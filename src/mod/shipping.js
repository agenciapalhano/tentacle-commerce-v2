// Frete e logistica (PED-01, PED-02, PED-04, PED-06, NUV-021): transportadoras (manual/fixture/externa BLOQUEADA), regioes por UF/faixa de CEP,
// tarifas (base + peso + item, frete gratis, minimo), cotacao deterministica, fulfillment com rastreio individual e em massa.
// HONESTIDADE: nenhuma transportadora real e chamada; "external" fica sem cotacao e sem homologacao (sem credencial/contrato).
import { requireQuota } from '../entitlements.js';
import {assertRange} from '../release-contract.js';
import { register } from './router.js';
import { S, rec, bad, txt, int, newId, nowIso, json, tx, parseCsv, oneOf } from './kit.js';
import { setTracking } from '../orderflow.js';

const UF_RANGES = [['SP', 1000, 19999], ['RJ', 20000, 28999], ['ES', 29000, 29999], ['MG', 30000, 39999], ['BA', 40000, 48999], ['SE', 49000, 49999], ['PE', 50000, 56999], ['AL', 57000, 57999], ['PB', 58000, 58999], ['RN', 59000, 59999], ['CE', 60000, 63999], ['PI', 64000, 64999], ['MA', 65000, 65999], ['PA', 66000, 68899], ['AP', 68900, 68999], ['AM', 69000, 69299], ['RR', 69300, 69399], ['AM', 69400, 69899], ['AC', 69900, 69999], ['DF', 70000, 72799], ['GO', 72800, 72999], ['DF', 73000, 73699], ['GO', 73700, 76799], ['RO', 76800, 76999], ['TO', 77000, 77995], ['MT', 78000, 78899], ['RO', 78900, 78999], ['MS', 79000, 79999], ['PR', 80000, 87999], ['SC', 88000, 89999], ['RS', 90000, 99999]];
export const ufOfCep = (cep) => { const n = Math.floor(Number(cep) / 1000); return UF_RANGES.find(([, a, b]) => n >= a && n <= b)?.[0] ?? null; }; // tabela local aproximada (documentada)
export const FULFILLMENT_STATES = ['pending', 'picking', 'packed', 'shipped', 'in_transit', 'delivered', 'returned', 'cancelled'];
const NEXT = { pending: ['picking', 'cancelled'], picking: ['packed', 'cancelled'], packed: ['shipped', 'cancelled'], shipped: ['in_transit', 'delivered', 'returned'], in_transit: ['delivered', 'returned'], delivered: ['returned'], returned: [], cancelled: [] };

function quote(db, s, { cep, items = [], subtotalCents = 0 }) {
  if (!/^\d{8}$/.test(String(cep))) throw bad('BAD_REQUEST', 'cep');if(!Array.isArray(items)||items.length>200||items.some(x=>!x||typeof x!=='object'))throw bad('BAD_REQUEST','items');
  const uf = ufOfCep(cep); let qty = 0; let grams = 0;
  for (const it of items) { int(it.qty, 'qty', { min: 1, max: 1000 }); qty += it.qty; const a = db.prepare('SELECT weight_g FROM variant_attrs WHERE store_id=? AND sku=?').get(s.id, String(it.sku)); grams += (a?.weight_g ?? 300) * it.qty; }
  const zones = db.prepare('SELECT * FROM ship_zones WHERE store_id=? AND active=1').all(s.id).filter((z) => json(z.ufs, []).includes(uf) || (z.cep_from && z.cep_to && cep >= z.cep_from && cep <= z.cep_to));
  const out = [];
  for (const z of zones) for (const r of db.prepare('SELECT r.*, c.kind, c.name cname, c.status cstatus FROM ship_rates r JOIN carriers c ON c.id=r.carrier_id WHERE r.store_id=? AND r.zone_id=? AND r.active=1 AND c.active=1').all(s.id, z.id)) {
    if (r.kind === 'external'||(s.realm==='production'&&r.kind==='fixture')) continue; // sem credencial/contrato: nao cota
    if (subtotalCents < r.min_order_cents) continue;
    const free = r.free_over_cents != null && subtotalCents >= r.free_over_cents;
    const cents = free ? 0 : r.base_cents + Math.ceil(grams / 1000) * r.per_kg_cents + Math.max(0, qty - 1) * r.per_item_cents;
    out.push({ rateId: r.id, zone: z.name, carrier: r.cname, name: r.name, cents, free, daysMin: r.days_min, daysMax: r.days_max, source: r.kind });
  }
  return { cep, uf, weightGrams: grams, options: out.sort((a, b) => a.cents - b.cents || a.daysMax - b.daysMax) };
}
const fview = (r) => ({ id: r.id, orderId: r.order_id, status: r.status, carrierId: r.carrier_id, trackingCode: r.tracking_code, items: json(r.items, []), location: r.location, createdAt: r.created_at, updatedAt: r.updated_at });
const getF = (db, s, id) => { const r = db.prepare('SELECT * FROM fulfillments WHERE store_id=? AND id=?').get(s.id, String(id)); if (!r) throw bad('NOT_FOUND'); return r; };
const ev = (db, s, fid, status, note, source) => db.prepare('INSERT INTO tracking_events(id,store_id,fulfillment_id,status,note,source,at) VALUES (?,?,?,?,?,?,?)').run(newId('trk'), s.id, fid, status, note, source, nowIso());

function ship(c, s, f, { code, carrierName = '', url = '' }) {
  const db = c.engine.db;
  const r = setTracking(c.engine, c.principal, s.id, f.order_id, { code, url, carrier: carrierName }); // integra com o ciclo de vida do pedido
  tx(db, () => { db.prepare("UPDATE fulfillments SET status='shipped', tracking_code=?, updated_at=? WHERE id=? AND status IN ('packed','picking','pending','shipped')").run(code, nowIso(), f.id); ev(db, s, f.id, 'shipped', `codigo ${code}`, 'manual'); });
  return r;
}

register([
  ['POST', '/api/stores/:sid/shipping/carriers', (c) => { const s = S(c, 'commerce.write', 'shipping'); const b = c.body; const kind = oneOf(b.kind, ['manual', 'fixture', 'external'], 'kind'); const id = newId('car');
    if (kind === 'external') requireQuota(c.engine, c.principal, s, 'externalCarriers', c.engine.db.prepare("SELECT COUNT(*) n FROM carriers WHERE store_id=? AND kind='external'").get(s.id).n); // Q23: Envios/manual/fixture fora da contagem
    try { c.engine.db.prepare('INSERT INTO carriers(id,store_id,name,kind,status,homologated,config,active,created_at) VALUES (?,?,?,?,?,0,?,1,?)').run(id, s.id, txt(b.name, 60, 'name'), kind, kind === 'external' ? 'blocked_no_credentials' : 'sandbox', JSON.stringify({}), nowIso()); } catch (e) { if (/UNIQUE/.test(e.message)) throw bad('CONFLICT', 'transportadora ja existe'); throw e; }
    rec(c, s, 'shipping.carrier.create', id); return { id, kind, status: kind === 'external' ? 'blocked_no_credentials' : 'sandbox', homologated: false }; }],
  ['GET', '/api/stores/:sid/shipping/carriers', (c) => { const s = S(c, 'commerce.read', 'shipping'); return c.engine.db.prepare('SELECT id,name,kind,status,homologated,active FROM carriers WHERE store_id=? ORDER BY name').all(s.id).map((r) => ({ ...r, homologated: Boolean(r.homologated), active: Boolean(r.active) })); }],
  ['POST', '/api/stores/:sid/shipping/zones', (c) => { const s = S(c, 'commerce.write', 'shipping'); const b = c.body; const ufs = Array.isArray(b.ufs) ? b.ufs.map((u) => String(u).toUpperCase()) : []; if (ufs.some((u) => !/^[A-Z]{2}$/.test(u))) throw bad('BAD_REQUEST', 'ufs');
    if (!ufs.length && !(b.cepFrom && b.cepTo)) throw bad('BAD_REQUEST', 'informe ufs ou faixa de cep'); for (const k of ['cepFrom', 'cepTo']) if (b[k] && !/^\d{8}$/.test(b[k])) throw bad('BAD_REQUEST', k);if(Boolean(b.cepFrom)!==Boolean(b.cepTo))throw bad('BAD_REQUEST','faixa CEP incompleta');assertRange(b.cepFrom,b.cepTo,'faixa CEP invertida');
    const id = newId('zon'); try { c.engine.db.prepare('INSERT INTO ship_zones(id,store_id,name,ufs,cep_from,cep_to,active) VALUES (?,?,?,?,?,?,1)').run(id, s.id, txt(b.name, 60, 'name'), JSON.stringify(ufs), b.cepFrom ?? null, b.cepTo ?? null); } catch (e) { if (/UNIQUE/.test(e.message)) throw bad('CONFLICT', 'regiao ja existe'); throw e; } rec(c, s, 'shipping.zone.create', id); return { id, ufs }; }],
  ['GET', '/api/stores/:sid/shipping/zones', (c) => { const s = S(c, 'commerce.read', 'shipping'); return c.engine.db.prepare('SELECT * FROM ship_zones WHERE store_id=? ORDER BY name').all(s.id).map((z) => ({ id: z.id, name: z.name, ufs: json(z.ufs, []), cepFrom: z.cep_from, cepTo: z.cep_to, active: Boolean(z.active) })); }],
  ['POST', '/api/stores/:sid/shipping/rates', (c) => { const s = S(c, 'commerce.write', 'shipping'); const b = c.body; const db = c.engine.db;
    if (!db.prepare('SELECT 1 FROM ship_zones WHERE store_id=? AND id=?').get(s.id, String(b.zoneId)) || !db.prepare('SELECT 1 FROM carriers WHERE store_id=? AND id=?').get(s.id, String(b.carrierId))) throw bad('NOT_FOUND', 'regiao ou transportadora');
    assertRange(b.daysMin??1,b.daysMax??7,'prazo de entrega invertido');const id = newId('rat'); db.prepare('INSERT INTO ship_rates(id,store_id,zone_id,carrier_id,name,base_cents,per_kg_cents,per_item_cents,free_over_cents,min_order_cents,days_min,days_max,active) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1)').run(id, s.id, b.zoneId, b.carrierId, txt(b.name, 60, 'name'), int(b.baseCents, 'baseCents'), int(b.perKgCents ?? 0, 'perKgCents'), int(b.perItemCents ?? 0, 'perItemCents'), b.freeOverCents == null ? null : int(b.freeOverCents, 'freeOverCents'), int(b.minOrderCents ?? 0, 'minOrderCents'), int(b.daysMin ?? 1, 'daysMin', { max: 90 }), int(b.daysMax ?? 7, 'daysMax', { max: 90 }));
    rec(c, s, 'shipping.rate.create', id); return { id }; }],
  ['GET', '/api/stores/:sid/shipping/rates', (c) => { const s = S(c, 'commerce.read', 'shipping'); return c.engine.db.prepare('SELECT * FROM ship_rates WHERE store_id=?').all(s.id); }],
  ['POST', '/api/stores/:sid/shipping/quote', (c) => { const s = S(c, 'commerce.read', 'shipping'); return quote(c.engine.db, s, { cep: c.body.cep, items: c.body.items ?? [], subtotalCents: int(c.body.subtotalCents ?? 0, 'subtotalCents') }); }],
  ['PUT', '/api/stores/:sid/shipping/attrs/:sku', (c) => { const s = S(c, 'commerce.write', 'stock'); const b = c.body; if (!c.engine.db.prepare('SELECT 1 FROM variants WHERE store_id=? AND sku=?').get(s.id, c.params.sku)) throw bad('NOT_FOUND', 'sku');
    c.engine.db.prepare('INSERT INTO variant_attrs(store_id,sku,weight_g,height_cm,width_cm,length_cm,estimated) VALUES (?,?,?,?,?,?,?) ON CONFLICT(store_id,sku) DO UPDATE SET weight_g=excluded.weight_g,height_cm=excluded.height_cm,width_cm=excluded.width_cm,length_cm=excluded.length_cm,estimated=excluded.estimated').run(s.id, c.params.sku, int(b.weightG, 'weightG', { max: 100000 }), int(b.heightCm ?? 0, 'heightCm', { max: 300 }), int(b.widthCm ?? 0, 'widthCm', { max: 300 }), int(b.lengthCm ?? 0, 'lengthCm', { max: 300 }), b.estimated ? 1 : 0); return { sku: c.params.sku, estimated: Boolean(b.estimated) }; }],
  ['POST', '/api/stores/:sid/fulfillments', (c) => { const s = S(c, 'commerce.write', 'orders'); const db = c.engine.db; const o = db.prepare('SELECT * FROM orders WHERE store_id=? AND id=?').get(s.id, String(c.body.orderId)); if (!o) throw bad('NOT_FOUND', 'pedido');
    const ordered = json(o.items, []); const items = Array.isArray(c.body.items) && c.body.items.length ? c.body.items : ordered.map((i) => ({ sku: i.sku, qty: i.qty }));
    const already = {}; for (const f of db.prepare("SELECT items FROM fulfillments WHERE store_id=? AND order_id=? AND status<>'cancelled'").all(s.id, o.id)) for (const i of json(f.items, [])) already[i.sku] = (already[i.sku] ?? 0) + i.qty;
    for (const i of items) { const want = ordered.find((x) => x.sku === i.sku); int(i.qty, 'qty', { min: 1 }); if (!want || i.qty + (already[i.sku] ?? 0) > want.qty) throw bad('CONFLICT', `item ${i.sku} excede o pedido`); }
    const id = newId('ful'); const now = nowIso(); const carrierId = c.body.carrierId ? (db.prepare('SELECT id FROM carriers WHERE store_id=? AND id=?').get(s.id, String(c.body.carrierId))?.id ?? (() => { throw bad('NOT_FOUND', 'transportadora'); })()) : null;
    tx(db, () => { db.prepare("INSERT INTO fulfillments(id,store_id,order_id,status,carrier_id,items,location,created_by,created_at,updated_at) VALUES (?,?,?,'pending',?,?,?,?,?,?)").run(id, s.id, o.id, carrierId, JSON.stringify(items), txt(c.body.location ?? 'principal', 40, 'location'), c.principal.id, now, now); ev(db, s, id, 'pending', 'criado', 'manual'); });
    rec(c, s, 'fulfillment.create', id); return fview(getF(db, s, id)); }],
  ['GET', '/api/stores/:sid/fulfillments', (c) => { const s = S(c, 'commerce.read', 'orders'); const rows = c.q.orderId ? c.engine.db.prepare('SELECT * FROM fulfillments WHERE store_id=? AND order_id=? ORDER BY created_at').all(s.id, c.q.orderId) : c.engine.db.prepare('SELECT * FROM fulfillments WHERE store_id=? ORDER BY created_at DESC LIMIT 200').all(s.id); return rows.map(fview); }],
  ['GET', '/api/stores/:sid/fulfillments/:id', (c) => { const s = S(c, 'commerce.read', 'orders'); const f = getF(c.engine.db, s, c.params.id); return { ...fview(f), events: c.engine.db.prepare('SELECT status,note,source,at FROM tracking_events WHERE store_id=? AND fulfillment_id=? ORDER BY at, rowid').all(s.id, f.id) }; }],
  ['POST', '/api/stores/:sid/fulfillments/:id/status', (c) => { const s = S(c, 'commerce.write', 'orders'); const db = c.engine.db; const f = getF(db, s, c.params.id); const to = oneOf(c.body.to, FULFILLMENT_STATES, 'to');
    if (to === 'shipped') throw bad('CONFLICT', 'use /ship com codigo de rastreio'); if (!NEXT[f.status].includes(to)) throw bad('CONFLICT', `transicao ${f.status} -> ${to} invalida`);
    db.prepare('UPDATE fulfillments SET status=?, updated_at=? WHERE id=?').run(to, nowIso(), f.id); ev(db, s, f.id, to, txt(c.body.note ?? '', 200, 'note', { empty: true }), 'manual'); rec(c, s, 'fulfillment.status', f.id, { to }); return fview(getF(db, s, f.id)); }],
  ['POST', '/api/stores/:sid/fulfillments/:id/ship', (c) => { const s = S(c, 'commerce.write', 'orders'); const f = getF(c.engine.db, s, c.params.id); if (!['pending', 'picking', 'packed', 'shipped'].includes(f.status)) throw bad('CONFLICT', `fulfillment ${f.status}`);
    const car = f.carrier_id ? c.engine.db.prepare('SELECT name FROM carriers WHERE id=?').get(f.carrier_id)?.name : ''; const r = ship(c, s, f, { code: c.body.code, carrierName: car ?? '', url: c.body.url ?? '' }); rec(c, s, 'fulfillment.ship', f.id); return { fulfillment: fview(getF(c.engine.db, s, f.id)), orderState: r.state ?? r.effectiveState ?? null }; }],
  ['POST', '/api/stores/:sid/fulfillments/:id/simulate', (c) => { const s = S(c, 'commerce.write', 'orders'); const db = c.engine.db; const f = getF(db, s, c.params.id); const car = f.carrier_id && db.prepare('SELECT kind FROM carriers WHERE id=?').get(f.carrier_id);
    if (!car || car.kind !== 'fixture') throw bad('CONFLICT', 'simulacao so para transportadora fixture'); const to = f.status === 'shipped' ? 'in_transit' : f.status === 'in_transit' ? 'delivered' : null; if (!to) throw bad('CONFLICT', `nada a simular em ${f.status}`);
    db.prepare('UPDATE fulfillments SET status=?, updated_at=? WHERE id=?').run(to, nowIso(), f.id); ev(db, s, f.id, to, 'evento simulado (fixture)', 'fixture'); return fview(getF(db, s, f.id)); }],
  ['POST', '/api/stores/:sid/shipping/tracking/bulk', (c) => { // rastreio em massa (CSV: order_id,tracking_code,carrier): resultado por linha; reaplicar o mesmo codigo e idempotente
    const s = S(c, 'commerce.write', 'orders'); const db = c.engine.db; const rows = parseCsv(c.body.csv ?? '', { max: 1000 }); const report = []; let ok = 0;
    for (const [i, r] of rows.entries()) { try {
      const o = db.prepare('SELECT id FROM orders WHERE store_id=? AND id=?').get(s.id, String(r.order_id ?? '')); if (!o) throw bad('NOT_FOUND', 'pedido');
      const res = setTracking(c.engine, c.principal, s.id, o.id, { code: String(r.tracking_code ?? ''), carrier: String(r.carrier ?? '') });
      let f = db.prepare("SELECT * FROM fulfillments WHERE store_id=? AND order_id=? AND status<>'cancelled' ORDER BY created_at LIMIT 1").get(s.id, o.id);
      if (!f) { const fid = newId('ful'); const now = nowIso(); const items = json(db.prepare('SELECT items FROM orders WHERE id=?').get(o.id).items, []).map((x) => ({ sku: x.sku, qty: x.qty })); db.prepare("INSERT INTO fulfillments(id,store_id,order_id,status,items,created_by,created_at,updated_at) VALUES (?,?,?,'pending',?,?,?,?)").run(fid, s.id, o.id, JSON.stringify(items), c.principal.id, now, now); f = { id: fid }; ev(db, s, fid, 'pending', 'criado em massa', 'bulk'); }
      db.prepare("UPDATE fulfillments SET status='shipped', tracking_code=?, updated_at=? WHERE id=?").run(r.tracking_code, nowIso(), f.id); ev(db, s, f.id, 'shipped', `codigo ${r.tracking_code}`, 'bulk');
      ok++; report.push({ line: i + 2, ok: true, orderId: o.id, replayed: Boolean(res.replayed) });
    } catch (e) { report.push({ line: i + 2, ok: false, error: e.code === 'CONFLICT' ? `estado do pedido: ${e.message}` : e.message }); } }
    const id = newId('job'); db.prepare("INSERT INTO bulk_jobs(id,store_id,kind,status,total,ok,failed,report,created_by,created_at) VALUES (?,?,'tracking','done',?,?,?,?,?,?)").run(id, s.id, rows.length, ok, rows.length - ok, JSON.stringify(report), c.principal.id, nowIso());
    rec(c, s, 'shipping.tracking.bulk', id, { total: rows.length, ok }); return { jobId: id, total: rows.length, ok, failed: rows.length - ok, report }; }, { max: 1_000_000 }],
]);
export { quote as shippingQuoteStore };

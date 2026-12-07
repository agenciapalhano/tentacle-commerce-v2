// Clientes (PED-05, ACC-06): cadastro por loja, historico a partir de pedidos reais, busca, deduplicacao/mesclagem, mensagens
// (REGISTRADAS, nunca enviadas), exportacao/importacao CSV e apagamento (privacidade). Isolamento total por loja.
import { register } from './router.js';
import { S, extra, rec, bad, txt, newId, nowIso, norm, EMAIL, json, tx, toCsv, parseCsv, csvOut, paging, oneOf } from './kit.js';

import {historicalStats} from '../migration-history-r16.js';
const digits = (s) => String(s ?? '').replace(/\D/g, '');
export const CHANNELS = ['email', 'whatsapp', 'sms', 'internal'];
const shape = (r) => r && ({ id: r.id, email: r.erased ? null : r.email, name: r.name, document: r.erased ? '' : r.document, phone: r.erased ? '' : r.phone, tags: json(r.tags, []), consentMarketing: Boolean(r.consent_marketing), source: r.source, mergedInto: r.merged_into, erased: Boolean(r.erased), createdAt: r.created_at });

function upsert(db, s, { email, name = '', document = '', phone = '', consent = false, source = 'manual', tags = [] }) {
  if (typeof email !== 'string' || !EMAIL.test(email.trim())) throw bad('BAD_REQUEST', 'email');
  const en = norm(email); const now = nowIso(); const cur = db.prepare('SELECT * FROM customers WHERE store_id=? AND email_norm=?').get(s.id, en);
  if (cur) {
    db.prepare('UPDATE customers SET name=CASE WHEN ?<>\'\' THEN ? ELSE name END, document=CASE WHEN ?<>\'\' THEN ? ELSE document END, phone=CASE WHEN ?<>\'\' THEN ? ELSE phone END, consent_marketing=MAX(consent_marketing,?), updated_at=? WHERE id=?').run(name, name, digits(document), digits(document), digits(phone), digits(phone), consent ? 1 : 0, now, cur.id);
    return { id: cur.id, created: false };
  }
  const id = newId('cus');
  db.prepare('INSERT INTO customers(id,store_id,email,email_norm,name,document,phone,tags,consent_marketing,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(id, s.id, email.trim(), en, String(name).slice(0, 120), digits(document).slice(0, 14), digits(phone).slice(0, 15), JSON.stringify(tags), consent ? 1 : 0, source, now, now);
  return { id, created: true };
}
// Traz para a base de clientes quem ja comprou (sessoes de checkout concluidas) e vincula os pedidos. Idempotente.
function sync(db, s) {
  for (const k of db.prepare("SELECT customer, order_id FROM checkout_sessions WHERE store_id=? AND (order_id IS NOT NULL OR state IN ('payment_pending','completed'))").all(s.id)) {
    const c = json(k.customer, {}); if (!c.email || !EMAIL.test(c.email)) continue;
    const { id } = upsert(db, s, { email: c.email, name: c.name, document: c.document, phone: c.phone, consent: c.consent === true, source: 'checkout' });
    const target = db.prepare('SELECT COALESCE(merged_into,id) id FROM customers WHERE id=?').get(id).id;
    if (k.order_id) db.prepare('INSERT OR IGNORE INTO customer_orders(store_id,order_id,customer_id) VALUES (?,?,?)').run(s.id, k.order_id, target);
  }
}
function stats(db, s, id) {
  const o = db.prepare("SELECT o.id, o.status, o.total_cents, o.created_at FROM customer_orders co JOIN orders o ON o.id=co.order_id WHERE co.store_id=? AND co.customer_id=? ORDER BY o.created_at DESC").all(s.id, id);
  const paid = o.filter((x) => x.status === 'paid'); return { orders: o.length, paidOrders: paid.length, lifetimeCents: paid.reduce((a, x) => a + x.total_cents, 0), lastOrderAt: o[0]?.created_at ?? null, history: o.slice(0, 50).map((x) => ({ id: x.id, status: x.status, totalCents: x.total_cents, at: x.created_at })) };
}
const get = (db, s, id) => { const r = db.prepare('SELECT * FROM customers WHERE store_id=? AND id=?').get(s.id, String(id)); if (!r) throw bad('NOT_FOUND'); return r; };

register([
  ['POST', '/api/stores/:sid/customers', (c) => { const s = S(c, 'commerce.write', 'customers'); const b = c.body; const r = c.engine.db.prepare('SELECT 1 FROM customers WHERE store_id=? AND email_norm=?').get(s.id, norm(b.email)); if (r) throw bad('CONFLICT', 'cliente ja existe'); const o = upsert(c.engine.db, s, { ...b, consent: b.consentMarketing === true }); if (Array.isArray(b.tags)) c.engine.db.prepare('UPDATE customers SET tags=? WHERE id=?').run(JSON.stringify(b.tags.slice(0, 20).map((t) => txt(t, 30, 'tag'))), o.id); rec(c, s, 'customer.create', o.id); return shape(get(c.engine.db, s, o.id)); }],
  ['GET', '/api/stores/:sid/customers', (c) => {
    const s = S(c, 'commerce.read', 'customers'); sync(c.engine.db, s); const { limit, offset } = paging(c.q); const q = `%${String(c.q.q ?? '').toLowerCase()}%`; const numeric = /^[\d\s().+-]{3,}$/.test(String(c.q.q ?? '')); const dq = numeric ? `%${digits(c.q.q)}%` : '%%';
    const where = "store_id=? AND merged_into IS NULL AND erased=0 AND (lower(email) LIKE ? OR lower(name) LIKE ? OR (?<>'%%' AND (document LIKE ? OR phone LIKE ?)))" + (c.q.tag ? ' AND tags LIKE ?' : '');
    const args = [s.id, q, q, dq, dq, dq, ...(c.q.tag ? [`%"${String(c.q.tag).replace(/["%_]/g, '')}"%`] : [])];
    const total = c.engine.db.prepare(`SELECT COUNT(*) n FROM customers WHERE ${where}`).get(...args).n;
    return { total, items: c.engine.db.prepare(`SELECT * FROM customers WHERE ${where} ORDER BY created_at DESC, id LIMIT ? OFFSET ?`).all(...args, limit, offset).map(shape) };
  }],
  ['GET', '/api/stores/:sid/customers/duplicates', (c) => {
    const s = S(c, 'commerce.read', 'customers'); sync(c.engine.db, s); const rows = c.engine.db.prepare("SELECT id,email,name,document,phone FROM customers WHERE store_id=? AND merged_into IS NULL AND erased=0").all(s.id); const groups = [];
    for (const key of ['document', 'phone']) { const m = new Map(); for (const r of rows) if (r[key]) m.set(r[key], [...(m.get(r[key]) ?? []), r]); for (const [v, g] of m) if (g.length > 1) groups.push({ reason: key, value: v, customers: g.map((x) => ({ id: x.id, email: x.email, name: x.name })) }); }
    return groups;
  }],
  ['GET', '/api/stores/:sid/customers/export.csv', (c) => {
    const s = S(c, 'commerce.read', 'customers'); extra(c, s, 'customers.export'); sync(c.engine.db, s);
    const rows = c.engine.db.prepare("SELECT * FROM customers WHERE store_id=? AND merged_into IS NULL AND erased=0 ORDER BY created_at, id").all(s.id).map((r) => ({ id: r.id, email: r.email, name: r.name, document: r.document, phone: r.phone, tags: json(r.tags, []).join('|'), consent_marketing: r.consent_marketing ? 'sim' : 'nao', created_at: r.created_at }));
    rec(c, s, 'customer.export', s.id, { rows: rows.length }); return csvOut(`clientes-${s.id}.csv`, toCsv(rows, ['id', 'email', 'name', 'document', 'phone', 'tags', 'consent_marketing', 'created_at']));
  }],
  ['POST', '/api/stores/:sid/customers/import', (c) => {
    const s = S(c, 'commerce.write', 'customers'); const rows = parseCsv(c.body.csv ?? '', { max: 2000 }); const report = []; let ok = 0;
    rows.forEach((r, i) => { try { const o = upsert(c.engine.db, s, { email: r.email, name: r.name, document: r.document, phone: r.phone, consent: /^(sim|1|true)$/i.test(r.consent_marketing ?? ''), source: 'csv' }); ok++; report.push({ line: i + 2, ok: true, id: o.id, created: o.created }); } catch (e) { report.push({ line: i + 2, ok: false, error: e.message }); } });
    rec(c, s, 'customer.import', s.id, { total: rows.length, ok }); return { total: rows.length, ok, failed: rows.length - ok, report };
  }, { max: 2_000_000 }],
  ['GET', '/api/stores/:sid/customers/:id', (c) => { const s = S(c, 'commerce.read', 'customers'); sync(c.engine.db, s); const r = get(c.engine.db, s, c.params.id); return { ...shape(r), ...stats(c.engine.db, s, r.id), ...historicalStats(c.engine.db,s.id,r.email_norm), messages: c.engine.db.prepare('SELECT id,channel,direction,subject,body,status,author,at FROM customer_messages WHERE store_id=? AND customer_id=? ORDER BY at DESC LIMIT 50').all(s.id, r.id), addresses: c.engine.db.prepare('SELECT id,label,cep,street,number,city,uf,complement,neighborhood,country FROM customer_addresses WHERE store_id=? AND customer_id=?').all(s.id, r.id) }; }],
  ['PUT', '/api/stores/:sid/customers/:id', (c) => { const s = S(c, 'commerce.write', 'customers'); const r = get(c.engine.db, s, c.params.id); if (r.erased) throw bad('CONFLICT', 'cliente apagado'); const b = c.body; c.engine.db.prepare('UPDATE customers SET name=?, document=?, phone=?, tags=?, consent_marketing=?, updated_at=? WHERE id=?').run(b.name != null ? txt(b.name, 120, 'name', { empty: true }) : r.name, b.document != null ? digits(b.document).slice(0, 14) : r.document, b.phone != null ? digits(b.phone).slice(0, 15) : r.phone, JSON.stringify(Array.isArray(b.tags) ? b.tags.slice(0, 20).map((t) => txt(t, 30, 'tag')) : json(r.tags, [])), b.consentMarketing != null ? (b.consentMarketing ? 1 : 0) : r.consent_marketing, nowIso(), r.id); rec(c, s, 'customer.update', r.id); return shape(get(c.engine.db, s, r.id)); }],
  ['POST', '/api/stores/:sid/customers/:id/merge', (c) => {
    const s = S(c, 'commerce.write', 'customers'); const db = c.engine.db; const src = get(db, s, c.params.id); const dst = get(db, s, c.body.into);
    if (src.id === dst.id || src.merged_into || dst.merged_into || src.erased || dst.erased) throw bad('CONFLICT', 'mesclagem invalida');
    tx(db, () => { db.prepare('UPDATE customer_orders SET customer_id=? WHERE store_id=? AND customer_id=?').run(dst.id, s.id, src.id); db.prepare('UPDATE customer_messages SET customer_id=? WHERE store_id=? AND customer_id=?').run(dst.id, s.id, src.id); db.prepare('UPDATE customer_addresses SET customer_id=? WHERE store_id=? AND customer_id=?').run(dst.id, s.id, src.id);
      const tags = [...new Set([...json(dst.tags, []), ...json(src.tags, [])])].slice(0, 20); db.prepare('UPDATE customers SET tags=?, consent_marketing=MAX(consent_marketing,?), name=CASE WHEN name=\'\' THEN ? ELSE name END, updated_at=? WHERE id=?').run(JSON.stringify(tags), src.consent_marketing, src.name, nowIso(), dst.id); db.prepare('UPDATE customers SET merged_into=?, updated_at=? WHERE id=?').run(dst.id, nowIso(), src.id); });
    rec(c, s, 'customer.merge', src.id, { into: dst.id }); return { merged: src.id, into: dst.id };
  }],
  ['POST', '/api/stores/:sid/customers/:id/messages', (c) => {
    const s = S(c, 'commerce.write', 'customers'); const r = get(c.engine.db, s, c.params.id); if (r.erased) throw bad('CONFLICT', 'cliente apagado'); const ch = oneOf(c.body.channel, CHANNELS, 'channel'); const marketing = c.body.purpose === 'marketing';
    const status = ch === 'internal' ? 'note' : marketing && !r.consent_marketing ? 'blocked_no_consent' : 'queued_simulated'; // NUNCA envia: so registra
    const id = newId('msg'); c.engine.db.prepare('INSERT INTO customer_messages(id,store_id,customer_id,channel,direction,subject,body,status,author,at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, s.id, r.id, ch, 'out', txt(c.body.subject ?? '', 150, 'subject', { empty: true }), txt(c.body.body, 4000, 'body'), status, c.principal.id, nowIso());
    rec(c, s, 'customer.message', id, { channel: ch, status }); return { id, status, realDelivery: false };
  }],
  ['POST', '/api/stores/:sid/customers/:id/addresses', (c) => { const s = S(c, 'commerce.write', 'customers'); const r = get(c.engine.db, s, c.params.id); const b = c.body; if (!/^\d{8}$/.test(String(b.cep))) throw bad('BAD_REQUEST', 'cep'); const id = newId('adr'); c.engine.db.prepare('INSERT INTO customer_addresses(id,store_id,customer_id,label,cep,street,number,city,uf,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, s.id, r.id, txt(b.label ?? '', 40, 'label', { empty: true }), b.cep, txt(b.street, 120, 'street'), txt(b.number ?? '', 12, 'number', { empty: true }), txt(b.city, 80, 'city'), txt(b.uf, 2, 'uf').toUpperCase(), nowIso()); return { id }; }],
  ['DELETE', '/api/stores/:sid/customers/:id', (c) => { // apagamento: anonimiza dados pessoais, preserva pedidos (obrigacao fiscal) e historico agregado
    const s = S(c, 'commerce.write', 'customers'); extra(c, s, 'customers.export'); const db = c.engine.db; const r = get(db, s, c.params.id);
    tx(db, () => { db.prepare("UPDATE customers SET email=?, email_norm=?, name='', document='', phone='', tags='[]', consent_marketing=0, erased=1, updated_at=? WHERE id=?").run(`apagado-${r.id}@invalid`, `apagado-${r.id}@invalid`, nowIso(), r.id); db.prepare("UPDATE customer_messages SET body='[apagado]', subject='' WHERE store_id=? AND customer_id=?").run(s.id, r.id); db.prepare('DELETE FROM customer_addresses WHERE store_id=? AND customer_id=?').run(s.id, r.id);db.prepare('DELETE FROM migration_customer_source WHERE store_id=? AND customer_id=?').run(s.id,r.id);db.prepare("UPDATE migration_order_source SET source_json=json_set(source_json,'$.deliveryAddress',NULL) WHERE store_id=? AND order_id IN (SELECT id FROM migrated_orders WHERE store_id=? AND email=?)").run(s.id,s.id,r.email_norm);db.prepare('UPDATE migrated_orders SET email=? WHERE store_id=? AND email=?').run('apagado-'+r.id+'@invalid',s.id,r.email_norm); });
    rec(c, s, 'customer.erase', r.id); return { erased: r.id };
  }],
]);
export { sync as syncCustomers, upsert as upsertCustomer };

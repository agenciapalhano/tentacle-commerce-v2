// Relatorios com filtros, colunas personalizaveis, relatorios salvos e exportacao CSV/JSON (Q39, PRO-02, NUV-012). Dados so da loja autorizada; colunas com dado
// pessoal exigem a permissao extra customers.export. CSV neutraliza formulas. Nenhum dado externo (sem GA4/BI).
import { register } from './router.js';
import { S, extra, rec, bad, txt, oneOf, newId, nowIso, json, toCsv, csvOut } from './kit.js';
import { geoOf } from './analytics.js';

const TYPES = {
  orders: { cols: ['id', 'createdAt', 'status', 'state', 'totalCents', 'units', 'paymentMethod', 'customerEmail'], pii: ['customerEmail'], filters: ['from', 'to', 'status', 'sku', 'minCents', 'maxCents', 'method'] },
  products: { cols: ['sku', 'title', 'status', 'priceCents', 'stock', 'unitsSold', 'revenueCents', 'category'], pii: [], filters: ['status', 'q', 'lowStock'] },
  payments: { cols: ['id', 'createdAt', 'method', 'status', 'amountCents', 'installments', 'interestCents'], pii: [], filters: ['from', 'to', 'method', 'status'] },
  geography: { cols: ['uf', 'events'], pii: [], filters: ['from', 'to'] },
  reviews: { cols: ['sku', 'rating', 'status', 'origin', 'verified', 'author', 'at'], pii: [], filters: ['sku', 'status', 'from', 'to'] },
};
const period = (q, now) => { const to = q.to ? Date.parse(q.to) : now; const from = q.from ? Date.parse(q.from) : to - 30 * 86_400_000; if (Number.isNaN(from) || Number.isNaN(to) || from > to) throw bad('BAD_REQUEST', 'periodo'); return { from, to }; };
const intq = (v, f) => { if (v == null || v === '') return null; const n = Number(v); if (!Number.isInteger(n) || n < 0) throw bad('BAD_REQUEST', f); return n; };

export function runReport(c, s, type, f, columns) {
  const def = TYPES[type]; if (!def) throw bad('BAD_REQUEST', 'type'); const db = c.engine.db; const now = c.engine.now();
  const cols = (columns?.length ? columns : def.cols.filter((k) => !def.pii.includes(k))); for (const k of cols) if (!def.cols.includes(k)) throw bad('BAD_REQUEST', `coluna desconhecida: ${k}`);
  if (cols.some((k) => def.pii.includes(k))) extra(c, s, 'customers.export');
  const { from, to } = period(f, now); let rows = [];
  if (type === 'orders') {
    const min = intq(f.minCents, 'minCents'); const max = intq(f.maxCents, 'maxCents'); const sku = f.sku ? String(f.sku) : null;
    rows = db.prepare('SELECT * FROM orders WHERE store_id=? AND created_at BETWEEN ? AND ? ORDER BY created_at').all(s.id, new Date(from).toISOString(), new Date(to).toISOString())
      .filter((o) => (!f.status || o.status === f.status) && (min == null || o.total_cents >= min) && (max == null || o.total_cents <= max) && (!sku || json(o.items, []).some((i) => i.sku === sku)))
      .map((o) => { const sess = db.prepare('SELECT id, customer FROM checkout_sessions WHERE store_id=? AND order_id=?').get(s.id, o.id); const att = sess ? db.prepare("SELECT method FROM payment_attempts WHERE session_id=? AND status IN ('captured','late_captured') ORDER BY created_at DESC LIMIT 1").get(sess.id) : null; const lc = db.prepare('SELECT state FROM order_lifecycle WHERE order_id=?').get(o.id);
        return { id: o.id, createdAt: o.created_at, status: o.status, state: lc?.state ?? o.status, totalCents: o.total_cents, units: json(o.items, []).reduce((a, i) => a + i.qty, 0), paymentMethod: att?.method ?? '', customerEmail: json(sess?.customer, {}).email ?? '' }; })
      .filter((r) => !f.method || r.paymentMethod === f.method);
  } else if (type === 'products') {
    const sold = new Map(); for (const o of db.prepare("SELECT items FROM orders WHERE store_id=? AND status IN ('paid','refunded')").all(s.id)) for (const i of json(o.items, [])) { const e = sold.get(i.sku) ?? { u: 0, r: 0 }; e.u += i.qty; e.r += i.qty * (i.unitCents ?? 0); sold.set(i.sku, e); }
    const q = f.q ? `%${String(f.q).toLowerCase()}%` : '%'; const vmap = new Map(db.prepare('SELECT v.sku vsku, p.sku psku FROM variants v JOIN products p ON p.id=v.product_id WHERE v.store_id=?').all(s.id).map((r) => [r.vsku, r.psku])); const soldP = new Map(); for (const [vs, e] of sold) { const k = vmap.get(vs) ?? vs; const x = soldP.get(k) ?? { u: 0, r: 0 }; x.u += e.u; x.r += e.r; soldP.set(k, x); } rows = db.prepare('SELECT p.*, (SELECT COALESCE(SUM(stock),0) FROM variants v WHERE v.product_id=p.id) stock FROM products p WHERE p.store_id=? AND lower(p.title||p.sku) LIKE ? ORDER BY p.sku').all(s.id, q)
      .filter((p) => (!f.status || p.status === f.status) && (f.lowStock !== 'true' || p.stock <= 5)).map((p) => ({ sku: p.sku, title: p.title, status: p.status, priceCents: p.price_cents, stock: p.stock, unitsSold: soldP.get(p.sku)?.u ?? 0, revenueCents: soldP.get(p.sku)?.r ?? 0, category: p.category ?? '' }));
  } else if (type === 'payments') {
    rows = db.prepare('SELECT a.*, m.installments, m.interest_cents FROM payment_attempts a LEFT JOIN attempt_meta m ON m.attempt_id=a.id WHERE a.store_id=? AND a.created_at BETWEEN ? AND ? ORDER BY a.created_at').all(s.id, from, to)
      .filter((a) => (!f.method || a.method === f.method) && (!f.status || a.status === f.status)).map((a) => ({ id: a.id, createdAt: new Date(a.created_at).toISOString(), method: a.method, status: a.status, amountCents: a.amount_cents, installments: a.installments ?? 1, interestCents: a.interest_cents ?? 0 }));
  } else if (type === 'geography') rows = geoOf(db, s.id, from).byUf.map((r) => ({ uf: r.uf, events: r.events }));
  else rows = db.prepare("SELECT r.sku, r.rating, r.status, r.author, r.at, CASE WHEN r.order_id LIKE 'import:%' THEN 'importada' ELSE 'compra' END origin, CASE WHEN r.order_id LIKE 'import:%' THEN COALESCE(m.verified,0) ELSE 1 END verified FROM reviews r LEFT JOIN review_meta m ON m.review_id=r.id WHERE r.store_id=? ORDER BY r.at").all(s.id).filter((r) => (!f.sku || r.sku === f.sku) && (!f.status || r.status === f.status));
  return { type, columns: cols, rows: rows.map((r) => Object.fromEntries(cols.map((k) => [k, r[k]]))), count: rows.length, period: { from: new Date(from).toISOString(), to: new Date(to).toISOString() } };
}
const colsOf = (v) => (v ? String(v).split(',').map((x) => x.trim()).filter(Boolean) : null);
const out = (rep, fmt, name) => (fmt === 'csv' ? csvOut(`${name}.csv`, toCsv(rep.rows, rep.columns)) : rep);
register([
  ['GET', '/api/stores/:sid/report-builder/catalog', (c) => { S(c, 'commerce.read', 'orders'); return { types: Object.entries(TYPES).map(([id, d]) => ({ id, columns: d.cols, personalData: d.pii, filters: d.filters })), formats: ['json', 'csv'] }; }],
  ['GET', '/api/stores/:sid/report-builder/run', (c) => { const s = S(c, 'commerce.read', 'orders'); const type = oneOf(c.q.type, Object.keys(TYPES), 'type'); const fmt = oneOf(c.q.format ?? 'json', ['json', 'csv'], 'format'); const rep = runReport(c, s, type, c.q, colsOf(c.q.columns)); rec(c, s, 'report.run', type, { n: rep.count, fmt }); return out(rep, fmt, `relatorio-${type}`); }],
  ['POST', '/api/stores/:sid/report-builder/saved', (c) => { const s = S(c, 'commerce.write', 'orders'); const b = c.body; const type = oneOf(b.type, Object.keys(TYPES), 'type'); runReport(c, s, type, b.filters ?? {}, b.columns); // valida filtros/colunas/permissao agora
    const id = newId('rpt'); c.engine.db.prepare('INSERT INTO saved_reports(id,store_id,name,type,config,created_by,created_at) VALUES (?,?,?,?,?,?,?)').run(id, s.id, txt(b.name, 80, 'name'), type, JSON.stringify({ filters: b.filters ?? {}, columns: b.columns ?? null, hiddenBlocks: Array.isArray(b.hiddenBlocks) ? b.hiddenBlocks.slice(0, 20).map(String) : [] }), c.principal.id, nowIso()); rec(c, s, 'report.save', id); return { id }; }],
  ['GET', '/api/stores/:sid/report-builder/saved', (c) => { const s = S(c, 'commerce.read', 'orders'); return c.engine.db.prepare('SELECT id,name,type,config,created_at createdAt FROM saved_reports WHERE store_id=? ORDER BY created_at DESC').all(s.id).map((r) => ({ ...r, config: json(r.config, {}) })); }],
  ['GET', '/api/stores/:sid/report-builder/saved/:id/run', (c) => { const s = S(c, 'commerce.read', 'orders'); const r = c.engine.db.prepare('SELECT * FROM saved_reports WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!r) throw bad('NOT_FOUND'); const cfg = json(r.config, {}); const fmt = oneOf(c.q.format ?? 'json', ['json', 'csv'], 'format'); return out(runReport(c, s, r.type, { ...cfg.filters, ...(c.q.from ? { from: c.q.from } : {}), ...(c.q.to ? { to: c.q.to } : {}) }, cfg.columns), fmt, `relatorio-${r.name}`); }],
  ['DELETE', '/api/stores/:sid/report-builder/saved/:id', (c) => { const s = S(c, 'commerce.write', 'orders'); const r = c.engine.db.prepare('DELETE FROM saved_reports WHERE store_id=? AND id=?').run(s.id, c.params.id); if (!r.changes) throw bad('NOT_FOUND'); return { deleted: true }; }],
]);

// Ciclo de vida do pedido (R01 PED-03): 10 estados, maquina de estados no servidor, linha do tempo, notas, rastreio,
// busca/filtros e efeitos idempotentes (reposicao de estoque, notificacao enfileirada - NUNCA enviada aqui).
// O status legado de `orders` (6 valores) continua sendo a fonte do pagamento; a tabela order_lifecycle so guarda os
// estados de operacao (analise, separacao, faturado, transporte, entregue). O estado efetivo e derivado e nunca fica obsoleto.
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
export const STATES = ['awaiting_payment', 'payment_review', 'approved', 'picking', 'invoiced', 'shipped', 'delivered', 'cancelled', 'refunded', 'declined'];
export const LABELS = { awaiting_payment: 'Aguardando pagamento', payment_review: 'Pagamento em analise', approved: 'Aprovado', picking: 'Separacao', invoiced: 'Faturado', shipped: 'Em transporte', delivered: 'Entregue', cancelled: 'Cancelado', refunded: 'Reembolsado', declined: 'Recusado' };
const LEGACY = { pending: 'awaiting_payment', paid: 'approved', payment_failed: 'declined', blocked_stock: 'payment_review', refunded: 'refunded', cancelled: 'cancelled' };
const OVERLAY_OK = { payment_review: ['pending'], picking: ['paid'], invoiced: ['paid'], shipped: ['paid'], delivered: ['paid'] };
// Transicoes MANUAIS permitidas (observacao obrigatoria). Analise e decisao do gateway: nao selecionaveis; transporte so por rastreio.
const MANUAL = { approved: ['picking', 'cancelled', 'refunded'], picking: ['invoiced', 'cancelled', 'refunded'], invoiced: ['delivered', 'cancelled', 'refunded'], shipped: ['delivered', 'refunded'], delivered: ['refunded'], awaiting_payment: ['cancelled'], payment_review: [] };
const DEDUCTED = new Set(['approved', 'picking', 'invoiced', 'shipped', 'delivered']); // estoque ja baixado
const NOTIFY = { approved: 'order_approved', shipped: 'order_shipped', cancelled: 'order_cancelled', refunded: 'order_refunded', declined: 'order_declined', awaiting_payment: 'order_created' };

const store = (engine, principal, id, action) => {
  const s = engine.db.prepare('SELECT * FROM stores WHERE id=?').get(id);
  if (!s || s.org_id !== principal.orgId) throw bad('NOT_FOUND');
  engine._assert(principal, action, { orgId: s.org_id });
  return s;
};
const getOrder = (db, s, id) => { const o = db.prepare('SELECT * FROM orders WHERE id=? AND store_id=?').get(id, s.id); if (!o) throw bad('NOT_FOUND'); return o; };

export function effectiveState(db, o) {
  const base = LEGACY[o.status] ?? 'awaiting_payment';
  const row = db.prepare('SELECT state FROM order_lifecycle WHERE order_id=?').get(o.id);
  return row && OVERLAY_OK[row.state]?.includes(o.status) ? row.state : base;
}
const setOverlay = (db, s, o, state, at) => db.prepare('INSERT INTO order_lifecycle(order_id,store_id,state,updated_at) VALUES (?,?,?,?) ON CONFLICT(order_id) DO UPDATE SET state=excluded.state, updated_at=excluded.updated_at').run(o.id, s.id, state, at);
const timeline = (db, s, o, from, to, source, actor, note, at) => db.prepare('INSERT INTO order_timeline(id,store_id,order_id,at,actor,source,from_state,to_state,note) VALUES (?,?,?,?,?,?,?,?,?)').run(newId('tl'), s.id, o.id, at, actor, source, from, to, String(note ?? '').slice(0, 500));
const enqueue = (db, s, o, to, at) => { const kind = NOTIFY[to]; if (kind) db.prepare('INSERT OR IGNORE INTO notify_outbox(id,store_id,kind,target,payload,status,at) VALUES (?,?,?,?,?,?,?)').run(`ord:${o.id}:${to}`, s.id, kind, 'customer', JSON.stringify({ orderId: o.id }), 'queued', at); };
const restock = (db, s, o, at) => { for (const l of JSON.parse(o.items)) { const r = db.prepare('INSERT OR IGNORE INTO stock_events(store_id,event_id,sku,delta,reason,at) VALUES (?,?,?,?,?,?)').run(s.id, `life:${o.id}:restock`, l.sku, l.qty, `retorno ${o.id}`, at); if (r.changes) db.prepare('UPDATE variants SET stock=stock+? WHERE store_id=? AND sku=?').run(l.qty, s.id, l.sku); } };

// Atualizacao manual: so transicoes da tabela MANUAL, com observacao. "Reembolsado" aqui NAO estorna dinheiro (flag explicita).
export function changeState(engine, principal, storeId, orderId, { to, note }) {
  const refund = to === 'refunded';
  const s = store(engine, principal, storeId, refund ? 'commerce.refund' : 'commerce.write');
  if (refund || to === 'cancelled') engine._assert(principal, 'commerce.refund', { orgId: s.org_id, critical: true });
  if (!STATES.includes(to)) throw bad('BAD_REQUEST', 'to');
  if (typeof note !== 'string' || !note.trim() || note.length > 500) throw bad('BAD_REQUEST', 'observacao obrigatoria (ate 500)');
  const db = engine.db; const o = getOrder(db, s, orderId); const from = effectiveState(db, o);
  if (from === to) return { ...view(db, o), replayed: true };
  if (!(MANUAL[from] ?? []).includes(to)) throw bad('CONFLICT', `transicao ${from} -> ${to} nao permitida manualmente`);
  const at = nowIso(); db.exec('BEGIN IMMEDIATE');
  try {
    if (to === 'cancelled' || to === 'refunded') { if (DEDUCTED.has(from)) restock(db, s, o, at); db.prepare('UPDATE orders SET status=?, updated_at=? WHERE id=?').run(to, at, o.id); db.prepare('DELETE FROM order_lifecycle WHERE order_id=?').run(o.id); }
    else setOverlay(db, s, o, to, at);
    timeline(db, s, o, from, to, 'manual', principal.id, note + (refund ? ' [marcacao: nenhum estorno financeiro executado]' : ''), at); enqueue(db, s, o, to, at); db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  audit(db, { actor: principal.id, orgId: s.org_id, action: `commerce.order.state.${to}`, resource: o.id, decision: 'allow', now: engine.now() });
  return { ...view(db, db.prepare('SELECT * FROM orders WHERE id=?').get(o.id)), replayed: false };
}

// Gateway/sistema: registra o evento na linha do tempo e a analise de pagamento (unico caminho para payment_review).
export function markPaymentReview(engine, principal, storeId, orderId, { reason }) {
  const s = store(engine, principal, storeId, 'commerce.write'); const db = engine.db; const o = getOrder(db, s, orderId);
  if (effectiveState(db, o) !== 'awaiting_payment') throw bad('CONFLICT', 'so pedido aguardando pagamento entra em analise');
  const at = nowIso(); db.exec('BEGIN IMMEDIATE'); try { setOverlay(db, s, o, 'payment_review', at); timeline(db, s, o, 'awaiting_payment', 'payment_review', 'gateway', principal.id, reason ?? 'analise do PSP', at); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  return view(db, o);
}

// Rastreio individual: promove a "em transporte" por padrao no primeiro codigo; troca de codigo preserva historico e notifica 1x por codigo.
export function setTracking(engine, principal, storeId, orderId, { code, url = '', carrier = '', promote = true }) {
  const s = store(engine, principal, storeId, 'commerce.write');
  if (typeof code !== 'string' || !/^[A-Za-z0-9._-]{4,40}$/.test(code)) throw bad('BAD_REQUEST', 'codigo de rastreio');
  if (url && !/^https:\/\/[^\s]{1,300}$/.test(url)) throw bad('BAD_REQUEST', 'url https');
  const db = engine.db; const o = getOrder(db, s, orderId); const from = effectiveState(db, o);
  if (!['approved', 'picking', 'invoiced', 'shipped'].includes(from)) throw bad('CONFLICT', `rastreio nao se aplica ao estado ${from}`);
  const prev = db.prepare('SELECT code FROM order_tracking WHERE order_id=? ORDER BY id DESC LIMIT 1').get(o.id);
  if (prev?.code === code) return { ...view(db, o), replayed: true };
  const at = nowIso(); db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('INSERT INTO order_tracking(order_id,store_id,code,url,carrier,at,actor) VALUES (?,?,?,?,?,?,?)').run(o.id, s.id, code, url, String(carrier).slice(0, 40), at, principal.id);
    db.prepare('INSERT OR IGNORE INTO notify_outbox(id,store_id,kind,target,payload,status,at) VALUES (?,?,?,?,?,?,?)').run(`ord:${o.id}:track:${code}`, s.id, 'order_tracking', 'customer', JSON.stringify({ orderId: o.id, code }), 'queued', at);
    if (from !== 'shipped' && promote !== false && !prev) { setOverlay(db, s, o, 'shipped', at); timeline(db, s, o, from, 'shipped', 'tracking', principal.id, `codigo ${code}`, at); }
    else timeline(db, s, o, from, from, 'tracking', principal.id, prev ? `codigo trocado ${prev.code} -> ${code}` : `codigo ${code}`, at);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { ...view(db, o), replayed: false };
}

export function addNote(engine, principal, storeId, orderId, { note }) {
  const s = store(engine, principal, storeId, 'commerce.write'); const db = engine.db; const o = getOrder(db, s, orderId);
  if (typeof note !== 'string' || !note.trim() || note.length > 500) throw bad('BAD_REQUEST', 'nota');
  const st = effectiveState(db, o); timeline(db, s, o, st, st, 'note', principal.id, note.trim(), nowIso()); return view(db, o);
}

const view = (db, o) => ({
  id: o.id, state: effectiveState(db, o), label: LABELS[effectiveState(db, o)], paymentStatus: o.status, totalCents: o.total_cents, items: JSON.parse(o.items), createdAt: o.created_at, updatedAt: o.updated_at,
  tracking: db.prepare('SELECT code,url,carrier,at FROM order_tracking WHERE order_id=? ORDER BY id DESC').all(o.id),
  timeline: db.prepare('SELECT at,actor,source,from_state AS "from",to_state AS "to",note FROM order_timeline WHERE order_id=? ORDER BY rowid').all(o.id),
});
export function getOrderDetail(engine, principal, storeId, orderId) { const s = store(engine, principal, storeId, 'commerce.read'); return view(engine.db, getOrder(engine.db, s, orderId)); }

// Busca/filtros no servidor: estado, texto (id, SKU, e-mail/nome do cliente do checkout), periodo, paginacao.
export function searchOrders(engine, principal, storeId, { state = '', q = '', from = '', to = '', limit = 50, offset = 0 } = {}) {
  const s = store(engine, principal, storeId, 'commerce.read'); const db = engine.db;
  if (state && !STATES.includes(state)) throw bad('BAD_REQUEST', 'state');
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200); const off = Math.max(parseInt(offset, 10) || 0, 0);
  const needle = String(q).trim().toLowerCase().slice(0, 80);
  const rows = db.prepare("SELECT * FROM orders WHERE store_id=?1 AND (?2 = '' OR created_at >= ?2) AND (?3 = '' OR created_at <= ?3) ORDER BY created_at DESC, rowid DESC").all(s.id, String(from), String(to));
  const cust = new Map(db.prepare('SELECT order_id, customer FROM checkout_sessions WHERE store_id=? AND order_id IS NOT NULL').all(s.id).map((r) => [r.order_id, String(r.customer).toLowerCase()]));
  const out = rows.filter((o) => (!state || effectiveState(db, o) === state) && (!needle || o.id.toLowerCase().includes(needle) || o.items.toLowerCase().includes(needle) || (cust.get(o.id) ?? '').includes(needle)));
  const counts = {}; for (const o of rows) { const e = effectiveState(db, o); counts[e] = (counts[e] ?? 0) + 1; }
  return { total: out.length, counts, items: out.slice(off, off + lim).map((o) => ({ id: o.id, state: effectiveState(db, o), label: LABELS[effectiveState(db, o)], totalCents: o.total_cents, createdAt: o.created_at })) };
}

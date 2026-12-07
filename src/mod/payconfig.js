// Pagamentos por loja (PG-01..08, NUV-007/008/009): provedores (fixture local / externo BLOQUEADO), regras de roteamento por valor e modalidade,
// contingencia entre provedores (saude), politica de retentativa e high-ticket, conciliacao (pedidos x livro-razao x tentativas) e webhooks de saida
// com selecao granular de campos. HONESTIDADE: nada e enviado a rede; entregas de webhook ficam "queued_simulated" assinadas (HMAC).
import crypto from 'node:crypto';
import {assertFixtureAllowed} from '../release-contract.js';
import { requireQuota } from '../entitlements.js';
import { register } from './router.js';
import { S, rec, bad, txt, int, oneOf, newId, nowIso, json } from './kit.js';

export const METHODS = ['card', 'pix', 'boleto'];
export const EVENTS = ['order.created', 'order.paid', 'order.refunded', 'order.shipped', 'payment.failed'];
export const FIELD_CATALOG = ['orderId', 'status', 'totalCents', 'currency', 'items', 'customerEmail', 'trackingCode', 'at']; // PII (customerEmail) so se escolhido
const pv = (r) => ({ id: r.id, name: r.name, kind: r.kind, status: r.status, methods: json(r.methods, []), priority: r.priority, health: r.health, active: Boolean(r.active) });

export function routePayment(db, s, { ref, amountCents, method }) {
  assertFixtureAllowed(s);
  const prior = db.prepare('SELECT * FROM pay_routes WHERE store_id=? AND ref=?').get(s.id, ref); if (prior) {if(prior.amount_cents!==amountCents||prior.method!==method)throw bad('CONFLICT','referencia reutilizada com outro valor ou modalidade');return { providerId: prior.provider_id, reason: prior.reason, replayed: true };}
  const pol = db.prepare('SELECT * FROM pay_policy WHERE store_id=?').get(s.id);
  const usable = db.prepare("SELECT * FROM pay_providers WHERE store_id=? AND active=1 AND kind='fixture' ORDER BY priority, created_at").all(s.id).filter((p) => json(p.methods, []).includes(method));
  const rule = db.prepare('SELECT * FROM pay_rules WHERE store_id=? ORDER BY created_at').all(s.id).find((r) => (!r.method || r.method === method) && amountCents >= r.min_cents && (r.max_cents == null || amountCents <= r.max_cents));
  let chosen = rule ? usable.find((p) => p.id === rule.provider_id) : null; let reason = chosen ? `regra:${rule.name}` : null;
  if (chosen && chosen.health !== 'up') { reason = `contingencia: ${chosen.name} fora do ar`; chosen = null; }
  if (!chosen) { chosen = usable.find((p) => p.health === 'up') ?? null; if (chosen && !reason) reason = 'prioridade'; else if (chosen) reason += ` -> ${chosen.name}`; }
  if (!chosen) reason = 'nenhum provedor disponivel para a modalidade';
  const highTicket = pol?.high_ticket_cents != null && amountCents >= pol.high_ticket_cents ? { action: pol.high_ticket_action } : null;
  db.prepare('INSERT INTO pay_routes(id,store_id,ref,provider_id,reason,amount_cents,method,at) VALUES (?,?,?,?,?,?,?,?)').run(newId('rte'), s.id, ref, chosen?.id ?? null, reason, amountCents, method, nowIso());
  return { providerId: chosen?.id ?? null, providerName: chosen?.name ?? null, reason, highTicket, retry: pol ? { maxRetries: pol.max_retries, delayMin: pol.retry_delay_min } : { maxRetries: 2, delayMin: 30 }, replayed: false };
}
export function emitWebhook(db, s, event, data, now = nowIso()) { // enfileira (simulado) para cada endpoint inscrito, filtrando campos
  const out = [];
  for (const e of db.prepare('SELECT * FROM webhook_endpoints WHERE store_id=? AND active=1').all(s.id)) { if (!json(e.events, []).includes(event)) continue;
    const fields = json(e.fields, []); const payload = Object.fromEntries(Object.entries(data).filter(([k]) => fields.includes(k))); const body = JSON.stringify({ event, at: now, data: payload });
    const sig = crypto.createHmac('sha256', e.secret_hash).update(body).digest('hex'); const id = newId('whd'); db.prepare("INSERT INTO webhook_deliveries(id,store_id,endpoint_id,event,payload,signature,status,at) VALUES (?,?,?,?,?,?,'queued_simulated',?)").run(id, s.id, e.id, event, body, sig, now); out.push(id); }
  return out;
}

register([
  ['POST', '/api/stores/:sid/payments/providers', (c) => { const s = S(c, 'commerce.write', 'payments'); const b = c.body; const kind = oneOf(b.kind, ['fixture', 'external'], 'kind'); const methods = (Array.isArray(b.methods) ? b.methods : METHODS).map((m) => oneOf(m, METHODS, 'method')); const id = newId('pvd');
    if (kind === 'external') requireQuota(c.engine, c.principal, s, 'externalGateways', c.engine.db.prepare("SELECT COUNT(*) n FROM pay_providers WHERE store_id=? AND kind='external'").get(s.id).n); // Q22: Tentacle Pay/fixture fora da contagem
    try { c.engine.db.prepare('INSERT INTO pay_providers(id,store_id,name,kind,status,methods,priority,health,active,created_at) VALUES (?,?,?,?,?,?,?,?,1,?)').run(id, s.id, txt(b.name, 60, 'name'), kind, kind === 'external' ? 'blocked_no_credentials' : 'sandbox', JSON.stringify(methods), int(b.priority ?? 100, 'priority', { max: 10000 }), 'up', nowIso()); } catch (e) { if (/UNIQUE/.test(e.message)) throw bad('CONFLICT', 'provedor ja existe'); throw e; }
    rec(c, s, 'payments.provider.create', id); return pv(c.engine.db.prepare('SELECT * FROM pay_providers WHERE id=?').get(id)); }],
  ['GET', '/api/stores/:sid/payments/providers', (c) => { const s = S(c, 'commerce.read', 'payments'); return c.engine.db.prepare('SELECT * FROM pay_providers WHERE store_id=? ORDER BY priority, name').all(s.id).map(pv); }],
  ['POST', '/api/stores/:sid/payments/providers/:id/health', (c) => { const s = S(c, 'commerce.write', 'payments'); const p = c.engine.db.prepare('SELECT * FROM pay_providers WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!p) throw bad('NOT_FOUND'); if (p.kind !== 'fixture') throw bad('CONFLICT', 'saude so simulavel em provedor fixture');
    c.engine.db.prepare('UPDATE pay_providers SET health=? WHERE id=?').run(oneOf(c.body.state, ['up', 'down'], 'state'), p.id); rec(c, s, 'payments.provider.health', p.id, { state: c.body.state }); return { id: p.id, health: c.body.state }; }],
  ['PUT', '/api/stores/:sid/payments/policy', (c) => { const s = S(c, 'commerce.write', 'payments'); const b = c.body; c.engine.db.prepare('INSERT INTO pay_policy(store_id,max_retries,retry_delay_min,high_ticket_cents,high_ticket_action,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(store_id) DO UPDATE SET max_retries=excluded.max_retries,retry_delay_min=excluded.retry_delay_min,high_ticket_cents=excluded.high_ticket_cents,high_ticket_action=excluded.high_ticket_action,updated_at=excluded.updated_at').run(s.id, int(b.maxRetries ?? 2, 'maxRetries', { max: 5 }), int(b.retryDelayMin ?? 30, 'retryDelayMin', { min: 1, max: 1440 }), b.highTicketCents == null ? null : int(b.highTicketCents, 'highTicketCents', { min: 1 }), oneOf(b.highTicketAction ?? 'review', ['review', 'block', 'require_3ds'], 'highTicketAction'), nowIso());
    rec(c, s, 'payments.policy.update', s.id); return { ok: true }; }],
  ['GET', '/api/stores/:sid/payments/policy', (c) => { const s = S(c, 'commerce.read', 'payments'); const p = c.engine.db.prepare('SELECT * FROM pay_policy WHERE store_id=?').get(s.id); return p ? { maxRetries: p.max_retries, retryDelayMin: p.retry_delay_min, highTicketCents: p.high_ticket_cents, highTicketAction: p.high_ticket_action } : { maxRetries: 2, retryDelayMin: 30, highTicketCents: null, highTicketAction: 'review', default: true }; }],
  ['POST', '/api/stores/:sid/payments/rules', (c) => { const s = S(c, 'commerce.write', 'payments'); const b = c.body; if (!c.engine.db.prepare('SELECT 1 FROM pay_providers WHERE store_id=? AND id=?').get(s.id, String(b.providerId))) throw bad('NOT_FOUND', 'provedor'); const id = newId('prl');
    c.engine.db.prepare('INSERT INTO pay_rules(id,store_id,name,method,min_cents,max_cents,provider_id,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, s.id, txt(b.name, 60, 'name'), b.method ? oneOf(b.method, METHODS, 'method') : null, int(b.minCents ?? 0, 'minCents'), b.maxCents == null ? null : int(b.maxCents, 'maxCents'), b.providerId, nowIso()); rec(c, s, 'payments.rule.create', id); return { id }; }],
  ['POST', '/api/stores/:sid/payments/route', (c) => { const s = S(c, 'commerce.write', 'payments'); return routePayment(c.engine.db, s, { ref: txt(c.body.ref, 80, 'ref'), amountCents: int(c.body.amountCents, 'amountCents', { min: 1 }), method: oneOf(c.body.method, METHODS, 'method') }); }],
  ['GET', '/api/stores/:sid/payments/reconciliation', (c) => { // pedidos pagos x capturas no livro-razao x tentativas: toda divergencia e listada (nunca corrigida em silencio)
    const s = S(c, 'commerce.read', 'payments'); const db = c.engine.db; const mismatches = [];
    for (const o of db.prepare("SELECT id,status,total_cents,provider FROM orders WHERE store_id=?").all(s.id)) { const cap = db.prepare("SELECT COALESCE(SUM(amount_cents),0) n FROM ledger WHERE store_id=? AND order_id=? AND kind='capture'").get(s.id, o.id).n; const ref = db.prepare("SELECT COALESCE(SUM(amount_cents),0) n FROM ledger WHERE store_id=? AND order_id=? AND kind='refund'").get(s.id, o.id).n;
      if (o.provider === 'psp-fixture') { if (o.status === 'paid' && cap !== o.total_cents) mismatches.push({ orderId: o.id, kind: 'captura_diverge', expected: o.total_cents, ledger: cap }); if (ref > cap) mismatches.push({ orderId: o.id, kind: 'estorno_maior_que_captura', ledger: cap, refunded: ref }); } }
    for (const a of db.prepare("SELECT id,session_id,status FROM payment_attempts WHERE store_id=? AND status IN ('unknown','pending')").all(s.id)) mismatches.push({ attemptId: a.id, kind: `tentativa_${a.status}`, sessionId: a.session_id });
    return { orders: db.prepare('SELECT COUNT(*) n FROM orders WHERE store_id=?').get(s.id).n, capturedCents: db.prepare("SELECT COALESCE(SUM(amount_cents),0) n FROM ledger WHERE store_id=? AND kind='capture'").get(s.id).n, refundedCents: db.prepare("SELECT COALESCE(SUM(amount_cents),0) n FROM ledger WHERE store_id=? AND kind='refund'").get(s.id).n, mismatches, consistent: !mismatches.length }; }],
  // webhooks de saida
  ['POST', '/api/stores/:sid/webhooks/endpoints', (c) => { const s = S(c, 'commerce.write', 'payments'); const b = c.body; if (typeof b.url !== 'string' || !/^https:\/\/[^\s/]+\.[^\s/]+(\/[^\s]*)?$/.test(b.url) || /^https:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(b.url)) throw bad('BAD_REQUEST', 'url https publica'); // anti-SSRF
    const events = (Array.isArray(b.events) ? b.events : []).map((e) => oneOf(e, EVENTS, 'event')); if (!events.length) throw bad('BAD_REQUEST', 'events'); const fields = (Array.isArray(b.fields) ? b.fields : ['orderId', 'status']).map((f) => oneOf(f, FIELD_CATALOG, 'field'));
    const secret = crypto.randomBytes(24).toString('base64url'); const id = newId('whe'); c.engine.db.prepare('INSERT INTO webhook_endpoints(id,store_id,url,events,fields,secret_hash,active,created_at) VALUES (?,?,?,?,?,?,1,?)').run(id, s.id, b.url, JSON.stringify(events), JSON.stringify(fields), secret, nowIso());
    rec(c, s, 'webhook.endpoint.create', id); return { id, url: b.url, events, fields, secret, secretShownOnce: true, delivery: 'simulada (nenhuma chamada de rede e feita)' }; }],
  ['GET', '/api/stores/:sid/webhooks/endpoints', (c) => { const s = S(c, 'commerce.read', 'payments'); return c.engine.db.prepare('SELECT id,url,events,fields,active FROM webhook_endpoints WHERE store_id=?').all(s.id).map((e) => ({ id: e.id, url: e.url, events: json(e.events, []), fields: json(e.fields, []), active: Boolean(e.active) })); }],
  ['POST', '/api/stores/:sid/webhooks/test', (c) => { const s = S(c, 'commerce.write', 'payments'); const ev = oneOf(c.body.event, EVENTS, 'event'); const ids = emitWebhook(c.engine.db, s, ev, { orderId: 'ord_teste', status: 'paid', totalCents: 1000, currency: 'BRL', customerEmail: 'teste@exemplo.com', at: nowIso() }); return { queued: ids.length, ids }; }],
  ['GET', '/api/stores/:sid/webhooks/deliveries', (c) => { const s = S(c, 'commerce.read', 'payments'); return c.engine.db.prepare('SELECT id,endpoint_id endpointId,event,payload,signature,status,at FROM webhook_deliveries WHERE store_id=? ORDER BY at DESC, rowid DESC LIMIT 100').all(s.id).map((d) => ({ ...d, payload: json(d.payload, {}) })); }],
]);

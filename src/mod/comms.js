// Comunicacao (COM-01..03, NUV-010, PED-10): modelos (e-mail/push/WhatsApp) com variaveis permitidas, jornadas com atraso, recuperacao de carrinho
// com consentimento, opt-out, deduplicacao e historico. HONESTIDADE: NENHUMA mensagem e enviada; o "envio" grava na caixa de saida como
// `sent_simulated` ou bloqueado (sem consentimento/opt-out/modelo nao aprovado). Provedores reais (e-mail/WhatsApp/push) estao BLOQUEADOS (sem contrato).
import { register } from './router.js';
import { S, rec, bad, txt, int, oneOf, newId, nowIso, json, norm, EMAIL, tx } from './kit.js';
import { upsertCustomer } from './customers.js';

export const EVENTS = ['order.created', 'order.paid', 'order.shipped', 'cart.abandoned', 'customer.created'];
export const VARS = ['customer.name', 'order.id', 'order.total', 'store.name', 'tracking.code', 'recovery.link'];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
function checkVars(text) { for (const m of String(text).matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)) if (!VARS.includes(m[1])) throw bad('BAD_REQUEST', `variavel nao permitida: ${m[1]}`); }
export const render = (tpl, ctx, html) => String(tpl).replace(/\{\{\s*([^}]*?)\s*\}\}/g, (_, k) => { const v = ctx[k] ?? ''; return html ? esc(v) : String(v); });
const tview = (t) => ({ id: t.id, name: t.name, channel: t.channel, subject: t.subject, body: t.body, status: t.status, version: t.version });
const jview = (j) => ({ id: j.id, name: j.name, trigger: j.trigger_event, steps: json(j.steps, []), purpose: j.purpose, status: j.status });

function enqueue(db, s, j, { email, subjectKey, ctx, now }) {
  const steps = json(j.steps, []); let n = 0;
  steps.forEach((st, i) => { n += db.prepare("INSERT OR IGNORE INTO comm_runs(id,store_id,journey_id,subject_key,email,ctx,step_idx,due_ms,status) VALUES (?,?,?,?,?,?,?,?,'pending')").run(newId('run'), s.id, j.id, subjectKey, norm(email), JSON.stringify(ctx), i, now + st.delayMin * 60_000).changes; });
  return n;
}
export function triggerEvent(db, s, event, { email, subjectKey, ctx = {}, now = Date.now() }) {
  let created = 0; const j = db.prepare("SELECT * FROM comm_journeys WHERE store_id=? AND status='active' AND trigger_event=?").all(s.id, event);
  for (const jr of j) created += enqueue(db, s, jr, { email, subjectKey, ctx, now }); return { journeys: j.length, runs: created };
}
function deliver(db, s, run, now) {
  const j = db.prepare('SELECT * FROM comm_journeys WHERE id=?').get(run.journey_id); const st = json(j.steps, [])[run.step_idx]; const t = db.prepare('SELECT * FROM comm_templates WHERE store_id=? AND id=?').get(s.id, st.template);
  const email = run.email; const mk = (status, reason, subject = '', body = '') => { db.prepare('INSERT INTO comm_outbox(id,store_id,run_id,email,channel,template_id,subject,body,status,reason,at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(newId('out'), s.id, run.id, email, st.channel, t?.id ?? null, subject, body, status, reason, new Date(now).toISOString()); db.prepare('UPDATE comm_runs SET status=? WHERE id=?').run(status === 'sent_simulated' ? 'sent_sim' : 'blocked', run.id); return status; };
  if (!t || t.status !== 'approved') return mk('blocked', 'modelo nao aprovado');
  if (db.prepare('SELECT 1 FROM comm_optouts WHERE store_id=? AND email_norm=? AND channel IN (?,?)').get(s.id, email, st.channel, 'all')) return mk('blocked', 'opt-out');
  const cust = db.prepare('SELECT consent_marketing FROM customers WHERE store_id=? AND email_norm=? AND erased=0').get(s.id, email);
  if (j.purpose === 'marketing' && !cust?.consent_marketing) return mk('blocked', 'sem consentimento de marketing');
  if (st.channel === 'push' && !db.prepare('SELECT 1 FROM push_subscriptions WHERE store_id=? AND email_norm=?').get(s.id, email)) return mk('blocked', 'sem assinatura push');
  const ctx = { ...json(run.ctx, {}), 'store.name': s.name }; const html = t.channel === 'email';
  return mk('sent_simulated', 'simulado: nenhum envio real', render(t.subject, ctx, html), render(t.body, ctx, html));
}

register([
  ['POST', '/api/stores/:sid/comms/templates', (c) => { const s = S(c, 'commerce.write', 'marketing'); const b = c.body; checkVars(b.body); checkVars(b.subject ?? ''); const id = newId('tpl');
    try { c.engine.db.prepare('INSERT INTO comm_templates(id,store_id,name,channel,subject,body,status,version,updated_at) VALUES (?,?,?,?,?,?,?,1,?)').run(id, s.id, txt(b.name, 60, 'name'), oneOf(b.channel, ['email', 'push', 'whatsapp'], 'channel'), txt(b.subject ?? '', 150, 'subject', { empty: true }), txt(b.body, 5000, 'body'), 'draft', nowIso()); } catch (e) { if (/UNIQUE/.test(e.message)) throw bad('CONFLICT', 'nome ja usado'); throw e; } return tview(c.engine.db.prepare('SELECT * FROM comm_templates WHERE id=?').get(id)); }],
  ['PUT', '/api/stores/:sid/comms/templates/:id', (c) => { const s = S(c, 'commerce.write', 'marketing'); const t = c.engine.db.prepare('SELECT * FROM comm_templates WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!t) throw bad('NOT_FOUND'); checkVars(c.body.body ?? t.body); checkVars(c.body.subject ?? t.subject);
    c.engine.db.prepare("UPDATE comm_templates SET subject=?, body=?, status='draft', version=version+1, updated_at=? WHERE id=?").run(c.body.subject ?? t.subject, txt(c.body.body ?? t.body, 5000, 'body'), nowIso(), t.id); return tview(c.engine.db.prepare('SELECT * FROM comm_templates WHERE id=?').get(t.id)); }], // editar volta a rascunho
  ['POST', '/api/stores/:sid/comms/templates/:id/approve', (c) => { const s = S(c, 'commerce.write', 'marketing'); const t = c.engine.db.prepare('SELECT * FROM comm_templates WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!t) throw bad('NOT_FOUND'); c.engine.db.prepare("UPDATE comm_templates SET status='approved' WHERE id=?").run(t.id); rec(c, s, 'comms.template.approve', t.id); return { id: t.id, status: 'approved' }; }],
  ['GET', '/api/stores/:sid/comms/templates', (c) => { const s = S(c, 'commerce.read', 'marketing'); return c.engine.db.prepare('SELECT * FROM comm_templates WHERE store_id=? ORDER BY name').all(s.id).map(tview); }],
  ['POST', '/api/stores/:sid/comms/templates/:id/preview', (c) => { const s = S(c, 'commerce.read', 'marketing'); const t = c.engine.db.prepare('SELECT * FROM comm_templates WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!t) throw bad('NOT_FOUND'); const ctx = { 'customer.name': 'Cliente Exemplo', 'order.id': 'ord_exemplo', 'order.total': 'R$ 100,00', 'store.name': s.name, 'tracking.code': 'BR000000000', 'recovery.link': 'https://exemplo.invalid/recuperar', ...(c.body.ctx ?? {}) };
    return { subject: render(t.subject, ctx, t.channel === 'email'), body: render(t.body, ctx, t.channel === 'email'), note: 'previa com dados de exemplo; nada enviado' }; }],
  ['POST', '/api/stores/:sid/comms/journeys', (c) => { const s = S(c, 'commerce.write', 'marketing'); const b = c.body; const db = c.engine.db; const steps = (Array.isArray(b.steps) ? b.steps : []).slice(0, 10).map((st) => { if (!db.prepare('SELECT 1 FROM comm_templates WHERE store_id=? AND id=?').get(s.id, String(st.template))) throw bad('NOT_FOUND', 'modelo'); return { delayMin: int(st.delayMin ?? 0, 'delayMin', { max: 43200 }), channel: oneOf(st.channel, ['email', 'push', 'whatsapp'], 'channel'), template: st.template }; });
    if (!steps.length) throw bad('BAD_REQUEST', 'steps'); const id = newId('jrn'); try { db.prepare("INSERT INTO comm_journeys(id,store_id,name,trigger_event,steps,purpose,status,created_at) VALUES (?,?,?,?,?,?,'draft',?)").run(id, s.id, txt(b.name, 80, 'name'), oneOf(b.trigger, EVENTS, 'trigger'), JSON.stringify(steps), oneOf(b.purpose ?? 'transactional', ['transactional', 'marketing'], 'purpose'), nowIso()); } catch (e) { if (/UNIQUE/.test(e.message)) throw bad('CONFLICT', 'nome ja usado'); throw e; } return jview(db.prepare('SELECT * FROM comm_journeys WHERE id=?').get(id)); }],
  ['GET', '/api/stores/:sid/comms/journeys', (c) => { const s = S(c, 'commerce.read', 'marketing'); return c.engine.db.prepare('SELECT * FROM comm_journeys WHERE store_id=? ORDER BY name').all(s.id).map(jview); }],
  ['POST', '/api/stores/:sid/comms/journeys/:id/status', (c) => { const s = S(c, 'commerce.write', 'marketing'); const db = c.engine.db; const j = db.prepare('SELECT * FROM comm_journeys WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!j) throw bad('NOT_FOUND'); const to = oneOf(c.body.to, ['active', 'paused'], 'to');
    if (to === 'active') for (const st of json(j.steps, [])) if (db.prepare("SELECT status FROM comm_templates WHERE id=?").get(st.template)?.status !== 'approved') throw bad('CONFLICT', 'todos os modelos precisam estar aprovados'); db.prepare('UPDATE comm_journeys SET status=? WHERE id=?').run(to, j.id); rec(c, s, `comms.journey.${to}`, j.id); return { id: j.id, status: to }; }],
  ['POST', '/api/stores/:sid/comms/trigger', (c) => { const s = S(c, 'commerce.write', 'marketing'); const b = c.body; if (typeof b.email !== 'string' || !EMAIL.test(b.email)) throw bad('BAD_REQUEST', 'email'); return triggerEvent(c.engine.db, s, oneOf(b.event, EVENTS, 'event'), { email: b.email, subjectKey: txt(b.subjectKey, 80, 'subjectKey'), ctx: b.ctx ?? {}, now: c.engine.now() }); }],
  ['POST', '/api/stores/:sid/comms/scan-abandoned', (c) => { // recuperacao de carrinho: sessoes paradas ha mais de `afterMin` com e-mail; so e-mails com consentimento explicito no checkout
    const s = S(c, 'commerce.write', 'marketing'); const db = c.engine.db; const afterMin = int(c.body.afterMin ?? 60, 'afterMin', { min: 1, max: 10080 }); const now = c.engine.now(); let found = 0; let skipped = 0; let created = 0;
    for (const k of db.prepare("SELECT * FROM checkout_sessions WHERE store_id=? AND order_id IS NULL AND state IN ('draft','quoted','confirmation_required','payment_pending','expired')").all(s.id)) { if (now - k.created_at < afterMin * 60_000) continue; const cu = json(k.customer, {}); if (!cu.email || !EMAIL.test(cu.email)) { skipped++; continue; } found++;
      if (cu.consent !== true) { skipped++; continue; } upsertCustomer(db, s, { email: cu.email, name: cu.name, consent: true, source: 'checkout' }); const r = triggerEvent(db, s, 'cart.abandoned', { email: cu.email, subjectKey: k.id, ctx: { 'customer.name': cu.name ?? '', 'recovery.link': `https://exemplo.invalid/recuperar/${k.id}` }, now }); created += r.runs; }
    return { found, skippedNoConsentOrEmail: skipped, runsCreated: created }; }],
  ['POST', '/api/stores/:sid/comms/tick', (c) => { const s = S(c, 'commerce.write', 'marketing'); const db = c.engine.db; const now = c.engine.now(); const out = { sent_simulated: 0, blocked: 0 };
    for (const r of db.prepare("SELECT * FROM comm_runs WHERE store_id=? AND status='pending' AND due_ms<=? ORDER BY due_ms, step_idx LIMIT 200").all(s.id, now)) { const st = tx(db, () => deliver(db, s, r, now)); out[st === 'sent_simulated' ? 'sent_simulated' : 'blocked']++; } return out; }],
  ['GET', '/api/stores/:sid/comms/outbox', (c) => { const s = S(c, 'commerce.read', 'marketing'); const e = c.q.email ? norm(c.q.email) : null; return c.engine.db.prepare(`SELECT id,email,channel,subject,body,status,reason,at FROM comm_outbox WHERE store_id=? ${e ? 'AND email=?' : ''} ORDER BY at DESC, rowid DESC LIMIT 200`).all(...[s.id, ...(e ? [e] : [])]); }],
  ['POST', '/api/stores/:sid/comms/optout', (c) => { const s = S(c, 'commerce.write', 'marketing'); const e = norm(c.body.email); if (!EMAIL.test(e)) throw bad('BAD_REQUEST', 'email'); const ch = oneOf(c.body.channel ?? 'all', ['email', 'push', 'whatsapp', 'all'], 'channel'); const db = c.engine.db;
    tx(db, () => { db.prepare('INSERT OR IGNORE INTO comm_optouts(store_id,email_norm,channel,at) VALUES (?,?,?,?)').run(s.id, e, ch, nowIso()); db.prepare("UPDATE comm_runs SET status='cancelled' WHERE store_id=? AND email=? AND status='pending'").run(s.id, e); db.prepare("UPDATE customers SET consent_marketing=0 WHERE store_id=? AND email_norm=?").run(s.id, e); }); rec(c, s, 'comms.optout', e); return { email: e, channel: ch, pendingCancelled: true }; }],
  ['POST', '/api/stores/:sid/comms/push-subscriptions', (c) => { const s = S(c, 'commerce.write', 'marketing'); if (!/^https:\/\/[^\s]{8,400}$/.test(String(c.body.endpoint))) throw bad('BAD_REQUEST', 'endpoint https'); c.engine.db.prepare('INSERT OR IGNORE INTO push_subscriptions(id,store_id,email_norm,endpoint,created_at) VALUES (?,?,?,?,?)').run(newId('psh'), s.id, norm(c.body.email), c.body.endpoint, nowIso()); return { ok: true }; }],
]);

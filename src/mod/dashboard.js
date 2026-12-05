// NAV-01: indicadores do Dashboard por periodo (Hoje/Ontem/Semana/Mes/Ano/Tudo) em horario de Brasilia (UTC-3, sem horario de verao). Somente leitura de dados reais da loja;
// nada e estimado. Conversao = pedidos pagos / sessoes de vitrine distintas no periodo (nula sem sessoes). O guia inicial pode ser dispensado por usuario.
import { register } from './router.js';
import { S, bad, json, extra } from './kit.js';
import { guidedSetup, NEWS } from './kraken-ext.js';

const TZ = -3 * 3_600_000; const DAY = 86_400_000; export const PERIODS = ['today', 'yesterday', 'week', 'month', 'year', 'all'];
export function windowOf(period, now) {
  const local = now + TZ; const dayStart = Math.floor(local / DAY) * DAY - TZ; const d = new Date(local);
  if (period === 'today') return { from: dayStart, to: now + 1 };
  if (period === 'yesterday') return { from: dayStart - DAY, to: dayStart };
  if (period === 'week') return { from: dayStart - 6 * DAY, to: now + 1 };
  if (period === 'month') return { from: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - TZ, to: now + 1 };
  if (period === 'year') return { from: Date.UTC(d.getUTCFullYear(), 0, 1) - TZ, to: now + 1 };
  return { from: 0, to: now + 1 };
}
const iso = (ms) => new Date(ms).toISOString();
register([
  ['GET', '/api/stores/:sid/dashboard', (c) => {
    const s = S(c, 'commerce.read', 'orders'); const db = c.engine.db; const period = c.q.period ?? 'today'; if (!PERIODS.includes(period)) throw bad('BAD_REQUEST', 'period'); const now = c.engine.now(); const w = windowOf(period, now);
    const paid = db.prepare("SELECT id, total_cents t, created_at at FROM orders WHERE store_id=? AND status='paid' AND created_at>=? AND created_at<?").all(s.id, iso(w.from), iso(w.to));
    const sales = paid.reduce((a, o) => a + o.t, 0); const pending = db.prepare("SELECT COUNT(*) n FROM orders WHERE store_id=? AND status='pending' AND created_at>=? AND created_at<?").get(s.id, iso(w.from), iso(w.to)).n;
    const sessions = db.prepare('SELECT COUNT(DISTINCT sid) n FROM store_events WHERE store_id=? AND at_ms>=? AND at_ms<?').get(s.id, w.from, w.to).n;
    const live = db.prepare('SELECT COUNT(DISTINCT sid) n FROM store_events WHERE store_id=? AND at_ms>=?').get(s.id, now - 5 * 60_000).n;
    const approval = {}; for (const m of ['pix', 'card', 'boleto']) { const r = db.prepare("SELECT SUM(status IN ('captured','created','authorized')) ok, SUM(status IN ('captured','created','authorized','failed','expired','canceled')) done FROM payment_attempts WHERE store_id=? AND method=? AND created_at>=? AND created_at<?").get(s.id, m, w.from, w.to); approval[m] = { approved: r.ok ?? 0, finished: r.done ?? 0, rate: r.done ? Math.round(((r.ok ?? 0) / r.done) * 1000) / 10 : null }; }
    const hours = Array.from({ length: 24 }, (_, h) => ({ hour: h, revenueCents: 0, orders: 0 })); for (const o of paid) { const h = new Date(Date.parse(o.at) + TZ).getUTCHours(); hours[h].revenueCents += o.t; hours[h].orders += 1; }
    const toShip = db.prepare("SELECT COUNT(*) n FROM orders o WHERE o.store_id=? AND o.status='paid' AND NOT EXISTS (SELECT 1 FROM fulfillments f WHERE f.store_id=o.store_id AND f.order_id=o.id AND f.status IN ('shipped','delivered'))").get(s.id).n;
    const pix = db.prepare("SELECT COUNT(*) n FROM payment_attempts WHERE store_id=? AND method='pix' AND status='pending' AND (expires_at IS NULL OR expires_at>?)").get(s.id, now).n;
    const abandoned = db.prepare("SELECT COUNT(*) n FROM checkout_sessions WHERE store_id=? AND order_id IS NULL AND state IN ('draft','quoted','confirmation_required','payment_pending','expired') AND created_at<?").get(s.id, now - 60 * 60_000).n;
    const recent = db.prepare('SELECT id, status, total_cents totalCents, created_at createdAt FROM orders WHERE store_id=? ORDER BY created_at DESC LIMIT 5').all(s.id);
    const dismissed = Boolean(db.prepare('SELECT guide_dismissed g FROM dashboard_prefs WHERE store_id=? AND user_id=?').get(s.id, c.principal.id)?.g);
    return { period, periods: PERIODS, window: { from: iso(w.from), to: iso(Math.min(w.to, now)) }, timezone: 'America/Sao_Paulo (UTC-3)',
      totals: { salesCents: sales, reportLink: '/loja/mkt-Relatórios' }, activeSessions: live,
      quick: { toShip: { count: toShip, link: '/loja/orders' }, pixAwaiting: { count: pix, link: '/loja/support' }, abandoned: { count: abandoned, link: '/loja/abandoned' } },
      approval, recent, hourly: { points: hours, note: period === 'today' || period === 'yesterday' ? 'receita por hora do dia' : 'receita por hora do dia somada no período' },
      summary: { approved: paid.length, pending, ticketCents: paid.length ? Math.round(sales / paid.length) : 0, conversion: sessions ? Math.round((paid.length / sessions) * 1000) / 10 : null, sessions },
      news: NEWS, guide: { show: !dismissed, ...(() => { const g = guidedSetup(db, s); return { progress: g.progress, next: g.next }; })() } };
  }],
  // V13: lista real de checkouts abandonados, sem usar fila de comunicação como fonte.
  ['GET', '/api/stores/:sid/checkout/abandoned', (c) => {
    const s=S(c,'commerce.read','orders');extra(c,s,'abandoned.read');const db=c.engine.db,now=c.engine.now(),period=c.q.period??'all';
    if(!PERIODS.includes(period))throw bad('BAD_REQUEST','period');
    const limit=Number(c.q.limit??25),offset=Number(c.q.offset??0),q=String(c.q.q??'').trim().toLowerCase();
    if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(offset)||offset<0||q.length>160)throw bad('BAD_REQUEST','filtros');
    const w=windowOf(period,now),cut=now-3600000;
    const rows=db.prepare("SELECT cs.id,cs.state,cs.customer,cs.lines,cs.created_at,qq.body quote FROM checkout_sessions cs LEFT JOIN checkout_quotes qq ON qq.id=cs.quote_id AND qq.session_id=cs.id WHERE cs.store_id=? AND cs.order_id IS NULL AND cs.state IN ('draft','quoted','confirmation_required','payment_pending','expired') AND cs.created_at<? AND cs.created_at>=? AND cs.created_at<? ORDER BY cs.created_at DESC").all(s.id,cut,w.from-3600000,w.to-3600000);
    const items=rows.map(r=>{const customer=json(r.customer,{})??{},lines=json(r.lines,[])??[],quote=json(r.quote,{})??{};return {id:r.id,state:r.state,customer:String(customer.name??'').slice(0,120),createdAt:iso(r.created_at),abandonedAt:iso(r.created_at+3600000),valueCents:Number.isSafeInteger(quote.totalCents)?quote.totalCents:lines.reduce((a,l)=>a+(Number.isSafeInteger(l.unitCents)&&Number.isSafeInteger(l.qty)?l.unitCents*l.qty:0),0)};}).filter(r=>!q||(r.id+' '+r.customer).toLowerCase().includes(q));
    return {items:items.slice(offset,offset+limit),total:items.length,potentialCents:items.reduce((a,r)=>a+r.valueCents,0),paymentPending:items.filter(r=>r.state==='payment_pending').length,policy:'60min desde a criação, sem pedido; valor da última cotação ou subtotal registrado'};
  }],
  ['POST', '/api/stores/:sid/dashboard/guide/dismiss', (c) => { const s = S(c, 'commerce.read', 'orders'); c.engine.db.prepare('INSERT INTO dashboard_prefs(store_id,user_id,guide_dismissed) VALUES (?,?,1) ON CONFLICT(store_id,user_id) DO UPDATE SET guide_dismissed=1').run(s.id, c.principal.id); return { __status: 200, body: { dismissed: true } }; }],
  ['POST', '/api/stores/:sid/dashboard/guide/restore', (c) => { const s = S(c, 'commerce.read', 'orders'); c.engine.db.prepare('INSERT INTO dashboard_prefs(store_id,user_id,guide_dismissed) VALUES (?,?,0) ON CONFLICT(store_id,user_id) DO UPDATE SET guide_dismissed=0').run(s.id, c.principal.id); return { __status: 200, body: { dismissed: false } }; }],
]);

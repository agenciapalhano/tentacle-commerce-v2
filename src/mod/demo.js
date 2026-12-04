// Q10 - Demonstracoes visuais autenticadas. Loja `realm=demo` na organizacao operadora, catalogo sintetico, acesso por token temporario (somente leitura),
// recursos pagos apenas como visual via estado `trial` (nunca em producao; nunca cobra, nunca libera direito comercial). Sem pedidos/checkout/pagamento.
import crypto from 'node:crypto';
import { register, registerPublic } from './router.js';
import { bad, txt, int, newId, nowIso, paging } from './kit.js';
import { OP, A } from './opkit.js';
import { applyState } from '../subscription-core.js';
import { createProduct } from '../commerce.js';
import { PLANS } from '../entitlements.js';

const DAY = 86_400_000; const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const SEED = [['DEMO-CAM-01', 'Camiseta Demonstracao', 'Roupas', 4990], ['DEMO-TEN-02', 'Tenis Demonstracao', 'Calcados', 29990], ['DEMO-CAN-03', 'Caneca Demonstracao', 'Casa', 3990]];
const demoStore = (db, id) => { const s = db.prepare("SELECT * FROM stores WHERE id=? AND realm='demo'").get(String(id)); if (!s) throw bad('NOT_FOUND'); return s; };
const view = (a, now) => ({ id: a.id, storeId: a.store_id, label: a.label, expiresAt: new Date(a.expires_ms).toISOString(), maxViews: a.max_views, views: a.views, status: a.revoked ? 'revoked' : a.expires_ms <= now ? 'expired' : a.views >= a.max_views ? 'exhausted' : 'active' });
register([
  ['POST', '/api/master/demos', (c) => { OP(c, true); const b = c.body ?? {}; const name = txt(b.name, 80, 'name'); const plan = b.visualPlan == null ? null : String(b.visualPlan); const db = c.engine.db;
    const id = newId('sto'); try { db.prepare("INSERT INTO stores(id,org_id,name,environment,currency,plan,master,realm,created_by,created_at) VALUES (?,?,?,'sandbox','BRL','free',0,'demo',?,?)").run(id, c.principal.orgId, name, c.principal.id, nowIso()); } catch (e) { if (/UNIQUE/.test(String(e.message))) throw bad('CONFLICT', 'nome ja usado'); throw e; }
    const s = db.prepare('SELECT * FROM stores WHERE id=?').get(id); for (const [sku, title, category, priceCents] of SEED) createProduct(c.engine, c.principal, id, { sku, title, category, priceCents, stock: 10, description: 'Item sintetico de demonstracao.' });
    if (plan) { if (!PLANS.slice(1).includes(plan)) throw bad('BAD_REQUEST', 'visualPlan'); applyState(c.engine, s, { state: 'trial', plan: 'free', demoPlan: plan, demoUntilMs: c.engine.now() + 14 * DAY, actor: c.principal.id, origin: 'master-demo', reason: 'demonstracao visual (sem cobranca, sem direito comercial)' }); }
    A(c, 'master.demo.create', id); return { id, name, realm: 'demo', visualPlan: plan, notice: 'DEMONSTRACAO - nao e uma loja comercial' }; }],
  ['POST', '/api/master/demos/:id/access', (c) => { OP(c, true); const s = demoStore(c.engine.db, c.params.id); const b = c.body ?? {}; const days = int(b.ttlDays ?? 7, 'ttlDays', { min: 1, max: 14 }); const max = int(b.maxViews ?? 50, 'maxViews', { min: 1, max: 1000 });
    const token = `dmo_${crypto.randomBytes(24).toString('hex')}`; const id = newId('dma'); const exp = c.engine.now() + days * DAY;
    c.engine.db.prepare('INSERT INTO demo_accesses(id,store_id,label,token_hash,expires_ms,max_views,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, s.id, txt(b.label ?? 'convidado', 80, 'label'), sha(token), exp, max, c.principal.id, nowIso());
    A(c, 'master.demo.access', id); return { id, token, expiresAt: new Date(exp).toISOString(), maxViews: max, notice: 'O token e exibido uma unica vez.' }; }],
  ['GET', '/api/master/demos/:id/access', (c) => { OP(c); const s = demoStore(c.engine.db, c.params.id); const now = c.engine.now(); const { limit, offset } = paging(c.q); return { items: c.engine.db.prepare('SELECT * FROM demo_accesses WHERE store_id=? ORDER BY created_at DESC LIMIT ? OFFSET ?').all(s.id, limit, offset).map((a) => view(a, now)) }; }],
  ['POST', '/api/master/demos/:id/access/:aid/revoke', (c) => { OP(c, true); const s = demoStore(c.engine.db, c.params.id); const r = c.engine.db.prepare('UPDATE demo_accesses SET revoked=1 WHERE id=? AND store_id=?').run(c.params.aid, s.id); if (!r.changes) throw bad('NOT_FOUND'); A(c, 'master.demo.revoke', c.params.aid); return { revoked: true }; }],
  ['GET', '/api/master/demos', (c) => { OP(c); return { items: c.engine.db.prepare("SELECT id,name,created_at FROM stores WHERE realm='demo' AND org_id=? ORDER BY created_at DESC").all(c.principal.orgId) }; }],
]);
registerPublic([
  ['GET', '/api/public/demo/view', (c) => { const h = String(c.headers.authorization ?? ''); const t = /^Bearer (dmo_[0-9a-f]{48})$/.exec(h)?.[1]; const nf = { __notFound: true }; if (!t) return nf; const db = c.db; const now = c.engine.now();
    const a = db.prepare('SELECT * FROM demo_accesses WHERE token_hash=?').get(sha(t)); if (!a) return nf; const st = view(a, now).status;
    if (st !== 'active') { db.prepare('INSERT INTO demo_views(access_id,outcome,at) VALUES (?,?,?)').run(a.id, st, nowIso()); return nf; }
    const s = db.prepare("SELECT * FROM stores WHERE id=? AND realm='demo'").get(a.store_id); if (!s) return nf;
    db.prepare('UPDATE demo_accesses SET views=views+1 WHERE id=?').run(a.id); db.prepare("INSERT INTO demo_views(access_id,outcome,at) VALUES (?,'ok',?)").run(a.id, nowIso());
    const products = db.prepare('SELECT p.title, p.category, v.sku, v.price_cents priceCents FROM products p JOIN variants v ON v.product_id=p.id WHERE p.store_id=? ORDER BY v.sku').all(s.id);
    return { banner: 'DEMONSTRACAO - nao e uma loja comercial. Sem pedidos, sem pagamento, sem direitos comerciais.', store: { name: s.name, currency: s.currency }, products, readOnly: true, expiresAt: new Date(a.expires_ms).toISOString() }; }],
]);

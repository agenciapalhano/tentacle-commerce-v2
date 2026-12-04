// Q34/Q33/Q22: consumo dos limites do plano com niveis de alerta 70/85/95/100 %. GET e somente leitura; POST /usage/check registra alertas
// (idempotentes por recurso+nivel+periodo). Metricas: produtos, pedidos (30 dias), usuarios, creditos de IA (30 dias), gateways externos.
// Armazenamento em MB NAO e medido (a plataforma nao guarda binarios) e e declarado como nao medido.
import { register } from './router.js';
import { S, rec, newId, nowIso } from './kit.js';
import { limitOf } from '../entitlements.js';
import { storageReport } from '../storage-core.js';

const DAY = 86_400_000; const LEVELS = [100, 95, 85, 70];
const measure = (c, s) => { const db = c.engine.db; const since = new Date(c.engine.now() - 30 * DAY); const sinceMs = since.getTime();
  const gw = (() => { try { return db.prepare("SELECT COUNT(*) n FROM payment_connections WHERE store_id=? AND provider NOT LIKE 'tentacle%'").get(s.id).n; } catch { return 0; } })();
  return { products: db.prepare('SELECT COUNT(*) n FROM products WHERE store_id=?').get(s.id).n, ordersPerMonth: db.prepare('SELECT COUNT(*) n FROM orders WHERE store_id=? AND created_at>=?').get(s.id, since.toISOString()).n,
    users: db.prepare("SELECT COUNT(*) n FROM store_members WHERE store_id=? AND status='active'").get(s.id).n + 1, aiCredits: db.prepare('SELECT COALESCE(SUM(credits),0) n FROM ai_usage WHERE store_id=? AND at_ms>=?').get(s.id, sinceMs).n, externalGateways: gw, storageMb: Math.ceil(storageReport(db, s).totalBytes / 1048576) }; };
export const report = (c, s) => { const m = measure(c, s); const items = Object.entries(m).map(([k, used]) => { const lim = limitOf(s, k); const unlimited = lim === Infinity; const pct = unlimited ? 0 : lim === 0 ? (used > 0 ? 100 : 0) : Math.floor((used / lim) * 100);
  return { resource: k, used, limit: unlimited ? 'ilimitado' : lim, percent: pct, level: unlimited ? null : LEVELS.find((l) => pct >= l) ?? null }; });
  return { plan: s.plan, items, notMeasured: [], storage: storageReport(c.engine.db, s), note: 'armazenamento medido em bytes (arquivos enviados, codigo e versoes do tema); backups nao consomem a cota' }; };

register([
  ['GET', '/api/stores/:sid/usage', (c) => report(c, S(c, 'commerce.read', 'orders'))],
  ['POST', '/api/stores/:sid/usage/check', (c) => { const s = S(c, 'commerce.write', 'orders'); const db = c.engine.db; const r = report(c, s); const period = new Date(c.engine.now()).toISOString().slice(0, 7); let created = 0;
    for (const it of r.items) { if (!it.level) continue; created += db.prepare('INSERT OR IGNORE INTO store_alerts(id,store_id,kind,ref,message,at) VALUES (?,?,?,?,?,?)').run(newId('alr'), s.id, `plan.limit.${it.level}`, `${it.resource}:${period}`, `Consumo de ${it.resource}: ${it.used} de ${it.limit} (${it.percent}%)`, nowIso()).changes; }
    rec(c, s, 'usage.check', s.id, { created }); return { created, ...r }; }],
]);

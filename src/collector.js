// Coletor de observabilidade REAL (Bloco 4, item 03): amostragem periodica de processo/banco/disco e de metricas por organizacao
// (tarefas, apps em execucao, comandos de terminal, negativas de autorizacao, fila de eventos), avaliacao automatica dos alertas e
// exposicao em formato Prometheus (autenticada). Reaproveita a tabela metrics e o motor de alertas de infra.js; sem infraestrutura nova.
import * as INF from './infra.js';

const SYS = (orgId, now) => ({ id: 'system', orgId, kind: 'human', roles: ['owner'], projects: '*', mfaAt: now });
const count = (db, sql, ...a) => { try { return db.prepare(sql).get(...a).n; } catch { return null; } };
export function orgMetrics(e, orgId) {
  const db = e.db; const since = new Date(e.now() - 300_000).toISOString();
  return {
    'tasks.running': count(db, "SELECT COUNT(*) n FROM tasks WHERE status='running'"),
    'runtime.apps_running': count(db, "SELECT COUNT(*) n FROM runtimes r JOIN projects p ON p.id=r.project_id WHERE p.org_id=? AND r.status='running'", orgId),
    'terminal.commands_running': count(db, "SELECT COUNT(*) n FROM ct_cmds WHERE org_id=? AND status IN ('queued','running')", orgId),
    'security.denials_5m': count(db, "SELECT COUNT(*) n FROM audit_events WHERE org_id=? AND decision='deny' AND at>=?", orgId, since),
    'events.pending': (count(db, "SELECT COUNT(*) n FROM ev_deliveries WHERE org_id=? AND status IN ('pending','failed')", orgId) ?? 0),
  };
}
export function collect(e) {
  const at = e.now(); const s = INF.snapshot(e); const ins = e.db.prepare('INSERT INTO metrics(org_id,name,value,labels,at_ms) VALUES (?,?,?,?,?)'); let n = 0;
  for (const [k, v] of [['proc.rss_bytes', s.rssBytes], ['proc.heap_bytes', s.heapUsedBytes], ['db.bytes', s.dbBytes], ['sys.load1', s.loadAvg1m], ['disk.free_bytes', s.disk?.freeBytes]]) if (v != null) { ins.run('system', k, v, '{}', at); n += 1; }
  const orgs = e.db.prepare('SELECT DISTINCT org_id id FROM users WHERE disabled=0').all().map((r) => r.id); const fired = [];
  for (const o of orgs) {
    for (const [k, v] of Object.entries(orgMetrics(e, o))) if (v != null) { ins.run(o, k, v, '{}', at); n += 1; }
    try { for (const a of INF.evaluateAlerts(e, SYS(o, at), { record: true })) if (a.state === 'disparado') fired.push({ org: o, alert: a.key, value: a.value }); } catch { /* org sem alertas */ }
  }
  e.db.prepare('DELETE FROM metrics WHERE at_ms < ?').run(at - 7 * 86400000); // retencao de 7 dias
  return { at: new Date(at).toISOString(), samples: n, orgs: orgs.length, fired };
}
export function startCollector(e, { intervalMs = 30_000 } = {}) { collect(e); const t = setInterval(() => { try { collect(e); } catch { /* proxima rodada */ } }, intervalMs); t.unref?.(); return () => clearInterval(t); }
// Exposicao Prometheus: ultima amostra de cada metrica (sistema + da organizacao do chamador). Nunca dados de outras organizacoes.
export function exposition(e, p) {
  e._assert(p, 'infra.read', { orgId: p.orgId });
  const rows = e.db.prepare('SELECT name, value, org_id, MAX(at_ms) at FROM metrics WHERE org_id IN (?, ?) GROUP BY org_id, name ORDER BY name').all('system', p.orgId);
  const lines = []; for (const r of rows) { const m = `tdc_${r.name.replace(/[^a-z0-9]/g, '_')}`; lines.push(`# TYPE ${m} gauge`, `${m}{scope="${r.org_id === 'system' ? 'system' : 'org'}"} ${Number(r.value)} ${r.at}`); }
  lines.push('# TYPE tdc_up gauge', `tdc_up 1 ${e.now()}`);
  return { __raw: { status: 200, headers: { 'Content-Type': 'text/plain; version=0.0.4; charset=utf-8', 'Cache-Control': 'no-store' }, body: Buffer.from(`${lines.join('\n')}\n`) } };
}

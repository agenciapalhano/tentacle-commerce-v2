// Testing Center (TDC-CAP-07-07): matriz tela/acao x ambiente com execucoes REGISTRADAS e historico preservado.
// O painel nao executa codigo: recebe resultados de quem executou (pessoa, ou execucao automatizada pelo operador via CLI tests:run).
// Regras: "pass" exige evidencia; resultado so vale para a VERSAO em que foi obtido (se o ambiente mudou de versao, fica DESATUALIZADO).
import { newId, nowIso } from './db.js';
import { ENVIRONMENTS } from './config.js';
import { audit } from './audit.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const KEY = /^[A-Za-z][\w.\-]{1,39}$/;
const proj = (engine, principal, projectId) => {
  const p = engine.db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  if (!p || p.org_id !== principal.orgId) throw bad('NOT_FOUND');
  return p;
};
const txt = (v, max, field) => { if (typeof v !== 'string' || !v.trim() || v.length > max) throw bad('BAD_REQUEST', field); return v.trim(); };

export function defineCase(engine, principal, projectId, { key, title, area, action }) {
  const p = proj(engine, principal, projectId);
  engine._assert(principal, 'test.define', { orgId: p.org_id });
  if (typeof key !== 'string' || !KEY.test(key)) throw bad('BAD_REQUEST', 'key');
  const id = newId('tcs');
  try { engine.db.prepare('INSERT INTO test_cases(id,org_id,project_id,key,title,area,action,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, p.org_id, p.id, key, txt(title, 160, 'title'), txt(area, 60, 'area'), txt(action, 80, 'action'), principal.id, nowIso()); } catch (e) { if (e.code === 'BAD_REQUEST') throw e; throw bad('CONFLICT', 'caso ja existe'); }
  audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'test.define', resource: `${p.id}/${key}`, decision: 'allow', now: engine.now() });
  return { id, key, title: title.trim(), area: area.trim(), action: action.trim() };
}

export function recordRun(engine, principal, projectId, key, { environment, result, version, evidence = '' }, operationId, { executorKind = 'human' } = {}) {
  const p = proj(engine, principal, projectId);
  engine._assert(principal, 'test.record', { orgId: p.org_id });
  if (!ENVIRONMENTS.includes(environment)) throw bad('BAD_REQUEST', 'ambiente');
  if (!['pass', 'fail', 'blocked'].includes(result)) throw bad('BAD_REQUEST', 'result');
  if (typeof version !== 'string' || !/^[\w.\-]{1,40}$/.test(version)) throw bad('BAD_REQUEST', 'version');
  if (typeof operationId !== 'string' || !operationId || operationId.length > 120) throw bad('BAD_REQUEST', 'operationId');
  if (typeof evidence !== 'string' || evidence.length > 400) throw bad('BAD_REQUEST', 'evidence');
  if (result === 'pass' && !evidence.trim()) throw bad('BAD_REQUEST', 'resultado aprovado exige evidencia');
  const c = engine.db.prepare('SELECT * FROM test_cases WHERE project_id=? AND key=?').get(p.id, key);
  if (!c) throw bad('NOT_FOUND', 'caso');
  const prior = engine.db.prepare('SELECT * FROM test_runs WHERE org_id=? AND operation_id=?').get(p.org_id, operationId);
  if (prior) {
    if (prior.case_id === c.id && prior.environment === environment && prior.version === version && prior.result === result) return { id: prior.id, replayed: true };
    throw bad('CONFLICT', 'operationId reutilizado com outros parametros');
  }
  const r = engine.db.prepare('INSERT INTO test_runs(org_id,case_id,environment,version,result,executor,executor_kind,evidence,operation_id,at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(p.org_id, c.id, environment, version, result, principal.id, executorKind === 'automated' ? 'automated' : 'human', evidence.trim(), operationId, nowIso());
  audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'test.record', resource: `${p.id}/${key}@${environment}`, decision: 'allow', reason: result, now: engine.now() });
  return { id: Number(r.lastInsertRowid), replayed: false };
}

// Matriz: ultimo resultado por (caso, ambiente), comparado com a versao hoje implantada no ambiente.
export function matrix(engine, principal, projectId) {
  const p = proj(engine, principal, projectId);
  engine._assert(principal, 'test.read', { orgId: p.org_id });
  const db = engine.db;
  const placed = Object.fromEntries(db.prepare('SELECT environment, version FROM placements WHERE project_id=?').all(p.id).map((x) => [x.environment, x.version]));
  const cases = db.prepare('SELECT * FROM test_cases WHERE project_id=? ORDER BY area, key').all(p.id);
  const rows = cases.map((c) => ({
    key: c.key, title: c.title, area: c.area, action: c.action,
    cells: Object.fromEntries(ENVIRONMENTS.map((env) => {
      const last = db.prepare('SELECT * FROM test_runs WHERE case_id=? AND environment=? ORDER BY id DESC LIMIT 1').get(c.id, env);
      if (!last) return [env, { state: 'not_run' }];
      const stale = placed[env] != null && last.version !== placed[env];
      return [env, { state: stale ? 'stale' : last.result, result: last.result, version: last.version, at: last.at, executor: last.executor, executorKind: last.executor_kind, evidence: last.evidence }];
    })),
  }));
  const summary = Object.fromEntries(ENVIRONMENTS.map((env) => {
    const s = { pass: 0, fail: 0, blocked: 0, stale: 0, not_run: 0 };
    for (const r of rows) s[r.cells[env].state] += 1;
    return [env, { ...s, deployedVersion: placed[env] ?? null }];
  }));
  return { projectId: p.id, project: p.name, placed, summary, rows };
}

export function history(engine, principal, projectId, key) {
  const p = proj(engine, principal, projectId);
  engine._assert(principal, 'test.read', { orgId: p.org_id });
  const c = engine.db.prepare('SELECT id FROM test_cases WHERE project_id=? AND key=?').get(p.id, key);
  if (!c) throw bad('NOT_FOUND');
  return engine.db.prepare('SELECT id, environment, version, result, executor, executor_kind executorKind, evidence, at FROM test_runs WHERE case_id=? ORDER BY id DESC LIMIT 100').all(c.id);
}

// Importa a saida TAP do node:test. Cada teste com prefixo [XXX-nn] vira caso (criado se faltar) e uma execucao AUTOMATIZADA.
export function ingestTap(engine, principal, { projectId, environment, version, tap, area = 'automatizado', batch }) {
  const out = { recorded: 0, created: 0, replayed: 0, skipped: 0 };
  for (const line of String(tap).split('\n')) {
    const m = /^(not ok|ok) \d+ - (.+?)(?: # (SKIP|TODO).*)?$/.exec(line.trim()); // so linhas de nivel zero (sem recuo)
    if (!m || line.startsWith(' ')) continue;
    const k = /^\[([A-Za-z]+-\d+)\]\s*(.*)$/.exec(m[2]);
    if (!k || m[3]) { out.skipped += 1; continue; }
    if (!engine.db.prepare('SELECT 1 FROM test_cases WHERE project_id=? AND key=?').get(projectId, k[1])) { defineCase(engine, principal, projectId, { key: k[1], title: k[2].slice(0, 160) || k[1], area, action: 'teste automatizado' }); out.created += 1; }
    const r = recordRun(engine, principal, projectId, k[1], { environment, result: m[1] === 'ok' ? 'pass' : 'fail', version, evidence: `node --test, versao ${version}` }, `${batch}:${k[1]}`, { executorKind: 'automated' });
    if (r.replayed) out.replayed += 1; else out.recorded += 1;
  }
  return out;
}

// Project Registry + promocao entre ambientes (TDC-CAP-01-05, 07-05 Sandbox, 07-06 Staging).
// Regras: Sandbox, Testing e Staging sao INDEPENDENTES; promocao e idempotente por operationId e por (projeto, ambiente, versao);
// staging exige MFA recente; DADOS REAIS ficam bloqueados ate a homologacao (isolamento, revogacao, contencao, restauracao).
import { newId, nowIso } from './db.js';
import { windowOpen, stagingWindow } from './envwin.js';
import { ENVIRONMENTS } from './config.js';
import { audit } from './audit.js';

export const KINDS = Object.freeze(['project', 'module', 'tool', 'plugin', 'integration', 'own_technology']);
const bad = (code, m) => Object.assign(new Error(m ?? code), { code });

export function createProject(engine, principal, { name, kind = 'project', origin = 'criado no TDC', synthetic = true }) {
  engine._assert(principal, 'project.create', { orgId: principal.orgId });
  if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('BAD_REQUEST', 'name');
  if (!KINDS.includes(kind)) throw bad('BAD_REQUEST', 'kind');
  const db = engine.db; const id = newId('prj');
  try {
    db.prepare('INSERT INTO projects(id,org_id,name,kind,origin,synthetic,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, principal.orgId, name.trim(), kind, String(origin).slice(0, 120), synthetic === false ? 0 : 1, principal.id, nowIso());
  } catch { throw bad('CONFLICT', 'nome ja existe na organizacao'); }
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'project.create', resource: id, decision: 'allow', now: engine.now() });
  return getProject(engine, principal, id);
}

export function listProjects(engine, principal) {
  engine._assert(principal, 'project.read', { orgId: principal.orgId });
  const rows = engine.db.prepare('SELECT * FROM projects WHERE org_id=? ORDER BY created_at DESC, id').all(principal.orgId);
  return rows.map((r) => shape(engine.db, r));
}

export function getProject(engine, principal, id) {
  const r = engine.db.prepare('SELECT * FROM projects WHERE id=?').get(id);
  if (!r || r.org_id !== principal.orgId) throw bad('NOT_FOUND'); // outra organizacao = inexistente
  engine._assert(principal, 'project.read', { orgId: r.org_id });
  return shape(engine.db, r);
}

const shape = (db, r) => ({
  id: r.id, name: r.name, kind: r.kind, origin: r.origin, synthetic: Boolean(r.synthetic), createdAt: r.created_at,
  placements: Object.fromEntries(db.prepare('SELECT environment,version,promoted_by,promoted_at FROM placements WHERE project_id=?').all(r.id).map((p) => [p.environment, { version: p.version, promotedBy: p.promoted_by, promotedAt: p.promoted_at }])),
});

export function promote(engine, principal, { projectId, environment, version = 'v1', operationId }) {
  const db = engine.db;
  if (!ENVIRONMENTS.includes(environment)) throw bad('BAD_REQUEST', 'ambiente');
  if (typeof operationId !== 'string' || !operationId || operationId.length > 120) throw bad('BAD_REQUEST', 'operationId');
  if (typeof version !== 'string' || !/^[\w.\-]{1,40}$/.test(version)) throw bad('BAD_REQUEST', 'version');
  const proj = db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
  if (!proj || proj.org_id !== principal.orgId) throw bad('NOT_FOUND');
  engine._assert(principal, 'project.promote', { orgId: proj.org_id, critical: environment === 'staging' }); // staging => MFA
  if (!proj.synthetic) { // dados reais so apos homologacao dos controles de isolamento/revogacao/contencao/restauracao
    audit(db, { actor: principal.id, orgId: principal.orgId, action: 'project.promote', resource: projectId, decision: 'deny', reason: 'REAL_DATA_NOT_HOMOLOGATED', now: engine.now() });
    throw bad('REAL_DATA_BLOCKED');
  }
  const prior = db.prepare('SELECT * FROM promotions WHERE org_id=? AND operation_id=?').get(principal.orgId, operationId);
  if (!prior && environment === 'staging' && !windowOpen(stagingWindow(db, principal.orgId), new Date(engine.now?.() ?? Date.now()))) { // janela de promocao do Staging (configuravel e versionada)
    audit(db, { actor: principal.id, orgId: principal.orgId, action: 'project.promote', resource: projectId, decision: 'deny', reason: 'WINDOW_CLOSED', now: engine.now() });
    throw bad('CONFLICT', 'WINDOW_CLOSED: o Staging só recebe promoções dentro da janela configurada (UTC)');
  }
  if (prior) {
    if (prior.project_id === projectId && prior.environment === environment && prior.version === version) return { ...view(db, projectId), replayed: true, reason: 'SAME_OPERATION' };
    throw bad('CONFLICT', 'operationId reutilizado com outros parametros');
  }
  const current = db.prepare('SELECT * FROM placements WHERE project_id=? AND environment=?').get(projectId, environment);
  if (current && current.version === version) return { ...view(db, projectId), replayed: true, reason: 'ALREADY_PLACED' }; // mesma acao: nao duplica nem altera outro ambiente
  const at = nowIso();
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('INSERT INTO placements(project_id,environment,version,promoted_by,promoted_at,operation_id) VALUES (?,?,?,?,?,?) ON CONFLICT(project_id,environment) DO UPDATE SET version=excluded.version, promoted_by=excluded.promoted_by, promoted_at=excluded.promoted_at, operation_id=excluded.operation_id').run(projectId, environment, version, principal.id, at, operationId);
    db.prepare('INSERT INTO promotions(operation_id,org_id,project_id,environment,version,actor,at,result) VALUES (?,?,?,?,?,?,?,?)').run(operationId, principal.orgId, projectId, environment, version, principal.id, at, 'applied');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'project.promote', resource: `${projectId}@${environment}`, decision: 'allow', now: engine.now() });
  return { ...view(db, projectId), replayed: false };
}
const view = (db, id) => shape(db, db.prepare('SELECT * FROM projects WHERE id=?').get(id));

// Ambientes lado a lado (somente do escopo do principal).
export function environments(engine, principal) {
  const projects = listProjects(engine, principal);
  return ENVIRONMENTS.map((env) => ({ environment: env, items: projects.filter((p) => p.placements[env]).map((p) => ({ id: p.id, name: p.name, kind: p.kind, ...p.placements[env] })) }));
}

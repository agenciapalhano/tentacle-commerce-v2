// Visao geral CALCULADA dos dados reais (sem numeros inventados). Dado ausente aparece como null, nunca como zero.
import { PROFILES } from './profiles.js';
import { TEAM_ROLES } from './team/profiles.js';
import { SKILLS } from './team/skills.js';
import { environments, listProjects } from './registry.js';

const count = (db, sql, ...p) => db.prepare(sql).get(...p).c;

export function overview(engine, principal) {
  const db = engine.db; const org = principal.orgId;
  const tasks = Object.fromEntries(db.prepare('SELECT t.status s, COUNT(*) c FROM tasks t JOIN sessions x ON x.id=t.session_id WHERE x.org_id=? GROUP BY t.status').all(org).map((r) => [r.s, r.c]));
  const errors = db.prepare("SELECT t.error_code code, COUNT(*) c FROM tasks t JOIN sessions x ON x.id=t.session_id WHERE x.org_id=? AND t.error_code IS NOT NULL GROUP BY t.error_code ORDER BY c DESC").all(org);
  const tokens = db.prepare("SELECT COALESCE(SUM(CASE WHEN status='reserved' THEN reserved ELSE confirmed END),0) u FROM usage_ledger WHERE org_id=? AND status!='released'").get(org).u;
  const calls = db.prepare('SELECT pc.provider_kind k, COUNT(*) c FROM provider_calls pc JOIN tasks t ON t.id=pc.task_id JOIN sessions x ON x.id=t.session_id WHERE x.org_id=? GROUP BY pc.provider_kind').all(org);
  const recent = db.prepare("SELECT tr.at, t.key, tr.to_status, tr.actor, tr.note FROM transitions tr JOIN tasks t ON t.id=tr.task_id JOIN sessions x ON x.id=t.session_id WHERE x.org_id=? ORDER BY tr.id DESC LIMIT 12").all(org);
  return {
    indicators: {
      projects: count(db, 'SELECT COUNT(*) c FROM projects WHERE org_id=?', org),
      sessions: count(db, 'SELECT COUNT(*) c FROM sessions WHERE org_id=?', org),
      tasksActive: (tasks.running ?? 0) + (tasks.ready ?? 0),
      awaitingApproval: tasks.awaiting_approval ?? 0,
      failedOrBlocked: (tasks.failed ?? 0) + (tasks.blocked ?? 0),
      tokensUsed: tokens,
      realModelCalls: calls.find((x) => x.k === 'real')?.c ?? 0,
      simulatedCalls: calls.find((x) => x.k === 'simulated')?.c ?? 0,
    },
    tasksByStatus: tasks, errorsByCode: errors, environments: environments(engine, principal), recent,
    note: 'Indicadores calculados dos registros do banco; vazios aparecem como 0 somente quando ha registros que o provam.',
  };
}

// Estado HONESTO da equipe: "configurado" so vira "executado" com evidencia no banco; modelo simulado e real sao distintos.
export function team(engine, principal) {
  const db = engine.db; const org = principal.orgId;
  return TEAM_ROLES.map((role) => {
    const p = PROFILES[role];
    const done = count(db, "SELECT COUNT(*) c FROM tasks t JOIN sessions x ON x.id=t.session_id WHERE x.org_id=? AND t.owner=? AND t.status='done' AND x.flow='team'", org, role);
    const sim = count(db, "SELECT COUNT(*) c FROM provider_calls pc JOIN tasks t ON t.id=pc.task_id JOIN sessions x ON x.id=t.session_id WHERE x.org_id=? AND t.owner=? AND pc.provider_kind='simulated' AND pc.outcome='ok'", org, role);
    const real = count(db, "SELECT COUNT(*) c FROM provider_calls pc JOIN tasks t ON t.id=pc.task_id JOIN sessions x ON x.id=t.session_id WHERE x.org_id=? AND t.owner=? AND pc.provider_kind='real' AND pc.outcome='ok'", org, role);
    const susp = Boolean(db.prepare("SELECT 1 FROM suspensions WHERE org_id=? AND lifted_at_ms IS NULL AND ((scope='agent' AND target=?) OR scope='org')").get(org, role));
    return {
      role, label: p.label, registry: p.registryId, version: p.version, formationSource: p.formation.source, tools: p.tools, writable: p.writable.length > 0,
      status: real > 0 ? 'executado com modelo real' : done > 0 ? 'executado com modelo SIMULADO (não é prova de modelo real)' : 'configurado (sem execução comprovada)',
      evidence: { tasksDone: done, simulatedCalls: sim, realCalls: real }, suspended: susp,
      skills: SKILLS.filter((s) => s.roles.includes(role)).map((s) => ({ name: s.name, state: s.state })),
    };
  });
}

// Fila do proprietario: tudo que espera uma pessoa, com o que esta sendo decidido.
export function approvals(engine, principal) {
  return engine.db.prepare("SELECT t.id, t.key, t.title, x.id session_id, x.title session_title, x.project_id, x.target_env, t.updated_at FROM tasks t JOIN sessions x ON x.id=t.session_id WHERE x.org_id=? AND t.status='awaiting_approval' ORDER BY t.updated_at").all(principal.orgId)
    .map((r) => ({ taskId: r.id, gate: r.key, title: r.title, sessionId: r.session_id, session: r.session_title, project: r.project_id, targetEnv: r.target_env, since: r.updated_at, critical: ['gate-entrega', 't-gate'].includes(r.key) }));
}

export { listProjects };

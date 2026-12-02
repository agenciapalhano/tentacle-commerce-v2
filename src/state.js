// Estado estrategico da sessao: UNICA fonte de verdade.
// O quadro (e qualquer outra projecao) e DERIVADO daqui + da tabela de tarefas; nao ha segunda copia.
// O mapa mental nao foi implementado: nao ha componente compativel no escopo deste piloto.
import { newId, nowIso } from './db.js';
import { PROFILES } from './profiles.js';

export function addStateItem(db, { sessionId, kind, text, status, source, ref = null }) {
  const id = newId('st');
  db.prepare('INSERT OR IGNORE INTO state_items(id,session_id,kind,text,status,source,ref,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, sessionId, kind, text, status, source, ref, nowIso());
  return db.prepare('SELECT id FROM state_items WHERE session_id=? AND kind=? AND text=?').get(sessionId, kind, text).id;
}

export function setItemStatus(db, itemId, status, actor) {
  db.prepare('UPDATE state_items SET status=?, decided_by=?, decided_at=? WHERE id=?').run(status, actor, nowIso(), itemId);
}

export function listState(db, sessionId) {
  return db.prepare('SELECT id,kind,text,status,source,ref,decided_by,decided_at FROM state_items WHERE session_id=? ORDER BY rowid').all(sessionId);
}

const COLUMNS = ['pending', 'ready', 'running', 'awaiting_approval', 'done', 'failed', 'blocked', 'cancelled'];

export function boardProjection(db, sessionId) {
  const session = db.prepare('SELECT id,org_id,project_id,title,target_env,provider_name,provider_kind,created_by,created_at FROM sessions WHERE id=?').get(sessionId);
  if (!session) return null;
  const items = listState(db, sessionId);
  const tasks = db.prepare('SELECT * FROM tasks WHERE session_id=? ORDER BY seq').all(sessionId).map((t) => {
    const deps = db.prepare('SELECT d.key FROM task_deps td JOIN tasks d ON d.id=td.dep_id WHERE td.task_id=? ORDER BY d.seq').all(t.id).map((d) => d.key);
    const evidence = db.prepare('SELECT id,kind,name,sha256,created_at FROM artifacts WHERE task_id=? ORDER BY rowid').all(t.id);
    const approvals = db.prepare('SELECT decision,actor,synthetic,at,note FROM approvals WHERE task_id=? ORDER BY id').all(t.id);
    const profile = PROFILES[t.owner];
    return {
      id: t.id, key: t.key, title: t.title, kind: t.kind, status: t.status,
      owner: profile ? profile.label : t.owner, ownerRole: t.owner,
      agent: profile ? { id: profile.agentId, registry: profile.registryId, version: profile.version, status: profile.status } : null,
      attempt: t.attempt, maxAttempts: t.max_attempts, deps,
      error: t.error_code ? { code: t.error_code, message: t.error_public, incidentId: t.incident_id } : null,
      evidence, approvals,
    };
  });
  const columns = Object.fromEntries(COLUMNS.map((c) => [c, tasks.filter((t) => t.status === c).map((t) => t.key)]));
  const byKind = (k) => items.filter((i) => i.kind === k);
  return {
    session,
    state: { facts: byKind('fact'), requirements: byKind('requirement'), constraints: byKind('constraint'), decisions: byKind('decision'), pendencies: byKind('pending'), criteria: byKind('criterion') },
    tasks, columns,
    transitions: db.prepare('SELECT t.key,tr.from_status,tr.to_status,tr.at,tr.actor,tr.attempt,tr.note FROM transitions tr JOIN tasks t ON t.id=tr.task_id WHERE t.session_id=? ORDER BY tr.id DESC LIMIT 60').all(sessionId),
  };
}

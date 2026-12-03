// Terminal Center independente (TDC-CAP-05-05): visao e controle da ORGANIZACAO sobre os terminais dos projetos. Nao executa nada por conta propria:
// a execucao continua em src/terminal.js (lista fechada, sem shell, Node --permission, namespace de rede vazio). Aqui: execucoes de todos os projetos,
// filtros, estatisticas, politica vigente, estado do isolamento e tarefas salvas por projeto.
import { isolationState } from './isolate.js';
import { COMMANDS, TERM_LIMITS } from './terminal.js';

export function policy(engine) { const iso = isolationState(); return { commands: COMMANDS, limits: TERM_LIMITS, isolation: { mode: engine.isolation ?? 'required', ...iso }, guarantees: ['sem shell (pipes, redirecionamento, aspas e substituição são recusados)', 'lista fechada de comandos', 'processo Node com --permission: lê só a pasta efêmera do commit, sem escrita, sem processos filhos', 'ambiente vazio (nenhum segredo herdado)', iso.ok ? 'namespace de rede vazio: sem DNS, sem rota, sem saída' : 'ISOLAMENTO DE REDE INDISPONÍVEL: execuções são recusadas (fail-closed)', 'saída limitada, redigida e registrada', `no máximo ${TERM_LIMITS.concurrent} execuções simultâneas por organização`], limits_note: 'Não é um terminal interativo de shell: isso exigiria um container dedicado por sessão e permanece fora do escopo.' }; }
export function runs(engine, principal, { projectId, status, limit = 50 } = {}) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const lim = Math.min(Math.max(Number(limit) || 50, 1), 200); const w = ['r.org_id=?']; const a = [principal.orgId];
  if (projectId) { w.push('r.project_id=?'); a.push(String(projectId)); } if (status) { w.push('r.status=?'); a.push(String(status)); }
  return engine.db.prepare(`SELECT r.id,r.project_id projectId,p.name projectName,r.command,r.branch,r.commit_id commitId,r.status,r.exit_code exitCode,r.truncated,r.duration_ms durationMs,r.created_by createdBy,r.created_at createdAt FROM ws_runs r LEFT JOIN projects p ON p.id=r.project_id WHERE ${w.join(' AND ')} ORDER BY r.created_at DESC, r.rowid DESC LIMIT ${lim}`).all(...a);
}
export function runDetail(engine, principal, id) { engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const r = engine.db.prepare('SELECT * FROM ws_runs WHERE id=? AND org_id=?').get(id, principal.orgId); if (!r) throw Object.assign(new Error('NOT_FOUND'), { code: 'NOT_FOUND' }); return { id: r.id, projectId: r.project_id, command: r.command, branch: r.branch, commitId: r.commit_id, status: r.status, exitCode: r.exit_code, output: r.output, truncated: Boolean(r.truncated), durationMs: r.duration_ms, createdBy: r.created_by, createdAt: r.created_at }; }
export function stats(engine, principal) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId });
  const by = engine.db.prepare("SELECT status, COUNT(*) n, ROUND(AVG(duration_ms)) avgMs FROM ws_runs WHERE org_id=? GROUP BY status").all(principal.orgId);
  const top = engine.db.prepare("SELECT substr(command,1,instr(command||' ',' ')-1) cmd, COUNT(*) n FROM ws_runs WHERE org_id=? GROUP BY cmd ORDER BY n DESC LIMIT 8").all(principal.orgId);
  const tasks = engine.db.prepare('SELECT t.project_id projectId, p.name projectName, t.name, t.command FROM ws_tasks t LEFT JOIN projects p ON p.id=t.project_id WHERE t.org_id=? ORDER BY p.name, t.name').all(principal.orgId);
  return { total: by.reduce((s, x) => s + x.n, 0), byStatus: by, topCommands: top, tasks };
}

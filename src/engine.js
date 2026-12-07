// Motor de execucao do piloto: tarefas com ID estavel, dependencias, status, historico,
// erro, tentativa, lease, cancelamento, timeout e retry. Tudo persistido em SQLite
// (transicoes permitem reabertura e retomada apos interrupcao).
import fs from 'node:fs';
import path from 'node:path';
import { newId, nowIso, sha256, tx } from './db.js';
import { ENVIRONMENTS, mergeLimits } from './config.js';
import { authorize, authorizeTool, MFA_FRESH_MS } from './authz.js';
import { evaluate as evaluatePolicy } from './policyenf.js';
import { audit } from './audit.js';
import { ledgerAppend, revokeUser as idRevokeUser, revokeSession as idRevokeSession } from './identity.js';
import { PROFILES, buildRequest } from './profiles.js';
import { BudgetGuard, BudgetBlocked, ProviderError, estimateTokens } from './provider.js';
import { SCHEMAS, validate } from './schemas.js';
import { ToolDenied, makeTools } from './tools.js';
import { addStateItem, setItemStatus, listState } from './state.js';

export class TaskError extends Error {
  constructor(code, publicMessage, { retryable = false, detail } = {}) {
    super(publicMessage);
    this.code = code; this.publicMessage = publicMessage; this.retryable = retryable; this.detail = detail;
  }
}
export class Cancelled extends Error { constructor() { super('cancelled'); this.code = 'CANCELLED'; } }
export class Suspended extends Error { constructor() { super('suspended'); this.code = 'SUSPENDED'; } }
// Usada em testes para simular queda do processo (nao e capturada como erro de tarefa).
export class SimulatedCrash extends Error { constructor(point) { super(`simulated_crash:${point}`); this.point = point; } }

export const TASK_TEMPLATE = Object.freeze([
  { key: 'requisitos', title: 'Requisitos e criterios verificaveis', kind: 'agent', owner: 'analista_requisitos', deps: [] },
  { key: 'proposta', title: 'Proposta tecnica', kind: 'agent', owner: 'arquiteto', deps: ['requisitos'] },
  { key: 'gate-proposta', title: 'Aprovacao da proposta tecnica (decisao critica)', kind: 'gate', owner: 'proprietario', deps: ['proposta'] },
  { key: 'implementacao', title: 'Implementacao em checkout isolado', kind: 'agent', owner: 'implementador', deps: ['gate-proposta'] },
  { key: 'revisao', title: 'Revisao independente', kind: 'agent', owner: 'revisor', deps: ['implementacao'] },
  { key: 'gate-entrega', title: 'Aprovacao da entrega (decisao critica)', kind: 'gate', owner: 'proprietario', deps: ['revisao'] },
  { key: 'entrega', title: 'Entrega ao ambiente escolhido', kind: 'system', owner: 'sistema-entrega', deps: ['gate-entrega'] },
]);

// Fluxo da EQUIPE (Documento 19): Proprietario -> Supervisor -> Requisitos -> Arquitetura -> Backend || Frontend
// -> Infra -> Seguranca || QA -> (Correcao) -> Homologacao. Atividades sem dependencia entre si ficam paralelas no grafo.
export const TEAM_TEMPLATE = Object.freeze([
  { key: 't-planejamento', title: 'Supervisor: plano e atribuições', kind: 'agent', owner: 'supervisor', deps: [] },
  { key: 't-requisitos', title: 'Briefing e Requisitos: backlog executável', kind: 'agent', owner: 'briefing_requisitos', deps: ['t-planejamento'] },
  { key: 't-arquitetura', title: 'Arquitetura e Integrações: contratos', kind: 'agent', owner: 'arquitetura', deps: ['t-requisitos'] },
  { key: 't-backend', title: 'Backend e Orquestração', kind: 'agent', owner: 'backend', deps: ['t-arquitetura'] },
  { key: 't-frontend', title: 'Frontend', kind: 'agent', owner: 'frontend', deps: ['t-arquitetura'] },
  { key: 't-infra', title: 'Infraestrutura e DevOps', kind: 'agent', owner: 'infra', deps: ['t-backend', 't-frontend'] },
  { key: 't-seguranca', title: 'Segurança: revisão independente', kind: 'agent', owner: 'seguranca', deps: ['t-infra'] },
  { key: 't-qa', title: 'QA: homologação funcional', kind: 'agent', owner: 'qa', deps: ['t-infra'] },
  { key: 't-homologacao', title: 'Supervisor: decisão de homologação', kind: 'agent', owner: 'supervisor', deps: ['t-seguranca', 't-qa'] },
  { key: 't-gate', title: 'Aprovação do proprietário (promoção ao ambiente)', kind: 'gate', owner: 'proprietario', deps: ['t-homologacao'] },
  { key: 't-entrega', title: 'Entrega ao ambiente escolhido', kind: 'system', owner: 'sistema-entrega', deps: ['t-gate'] },
]);
export const MAX_CORRECTIONS = 2;
const TERMINAL = new Set(['done', 'failed', 'cancelled']);

export class Engine {
  constructor({ db, provider, handlers, workRoot, skeletonDir, harnessPath, limits, hooks = {}, now = Date.now, enforceMfa = true, realProviderAuthorized = false, vaultKey = null, runtimeHome = null, commerceSandboxConnectors = null } = {}) {
    this.db = db;
    // Runtime-only Map keyed by store ID. Configuration is supplied by the operator, never by HTTP request.
    this.commerceSandboxConnectors=commerceSandboxConnectors instanceof Map?commerceSandboxConnectors:new Map();
    this.runtimeHome = runtimeHome; // pasta de releases, dados e logs dos ambientes executaveis
    this.vaultKey = vaultKey; // chave-mestra do cofre (somente memoria; nunca persistida nem registrada)
    this.provider = provider;
    this.handlers = handlers;
    this.workRoot = workRoot;
    this.skeletonDir = skeletonDir;
    this.harnessPath = harnessPath;
    this.limits = mergeLimits(limits);
    this.hooks = hooks;
    this.now = now;
    this.enforceMfa = enforceMfa;
    this.running = new Map(); // taskId -> AbortController (interrupcao imediata de chamadas em andamento)
    this.guard = new BudgetGuard({ realProviderAuthorized, maxTokensPerCall: this.limits.maxTokensPerCall, maxTokensPerSession: this.limits.maxTokensPerSession });
  }

  // ---------- autorizacao + auditoria ----------
  _assert(principal, action, resource) {
    let r = authorize(principal, action, resource, { now: this.now(), enforceMfa: this.enforceMfa });
    if (r.allowed) { const pe = evaluatePolicy(this.db, principal, action, { now: this.now(), mfaFreshMs: MFA_FRESH_MS }); if (pe) r = { allowed: false, reason: `${pe.reason}:${pe.policy}` }; } // politica da organizacao (so restringe)
    const admin = !['session.read', 'artifact.read', 'artifact.link', 'session.create'].includes(action);
    if (!r.allowed || admin) audit(this.db, { actor: principal?.id ?? 'anonimo', orgId: principal?.orgId ?? resource?.orgId, action, resource: resource?.projectId ?? null, decision: r.allowed ? 'allow' : 'deny', reason: r.reason, now: this.now() });
    if (!r.allowed) { const e = new Error(`forbidden:${r.reason}`); e.code = 'FORBIDDEN'; e.reason = r.reason; throw e; }
  }

  // ---------- logging ----------
  _ops(event, { orgId, sessionId, taskId, code, corr } = {}) {
    this.db.prepare('INSERT INTO ops_log(at,correlation_id,event,org_id,session_id,task_id,code) VALUES (?,?,?,?,?,?,?)')
      .run(nowIso(), corr ?? null, event, orgId ?? null, sessionId ?? null, taskId ?? null, code ?? null);
  }
  _restricted(detail) {
    const incidentId = newId('inc');
    this.db.prepare('INSERT INTO restricted_log(incident_id,at,detail) VALUES (?,?,?)').run(incidentId, nowIso(), String(detail).slice(0, 8000));
    return incidentId;
  }
  getDiagnostic(principal, incidentId) {
    this._assert(principal, 'diagnostic.read', { orgId: principal.orgId });
    return this.db.prepare('SELECT incident_id,at,detail FROM restricted_log WHERE incident_id=?').get(incidentId) ?? null;
  }

  // ---------- grants (decisao explicita do proprietario) ----------
  grantPilot(principal, { orgId, projects }) {
    this._assert(principal, 'pilot.grant', { orgId }); // somente owner humano da organizacao
    if (principal.kind !== 'human') { const e = new Error('human_required'); e.code = 'FORBIDDEN'; throw e; }
    this.db.prepare('INSERT OR REPLACE INTO pilot_grants(org_id,projects,granted_by,at) VALUES (?,?,?,?)')
      .run(orgId, JSON.stringify(projects), principal.id, nowIso());
    this._ops('pilot_grant', { orgId });
  }
  _grant(orgId) {
    const r = this.db.prepare('SELECT * FROM pilot_grants WHERE org_id=?').get(orgId);
    return r ? { orgId: r.org_id, projects: JSON.parse(r.projects), grantedBy: r.granted_by, synthetic: true } : null;
  }

  // ---------- sessoes ----------
  createSession({ principal, projectId, title, briefing, targetEnv, idempotencyKey, scenario = {}, attachments = [], flow = 'pilot', backlogItem = {} }) {
    if (!['pilot', 'team'].includes(flow)) throw Object.assign(new Error('flow_invalid'), { code: 'BAD_REQUEST' });
    const template = flow === 'team' ? TEAM_TEMPLATE : TASK_TEMPLATE;
    this._assert(principal, 'session.create', { orgId: principal.orgId, projectId });
    if (typeof idempotencyKey !== 'string' || !idempotencyKey) throw Object.assign(new Error('idempotency_key_required'), { code: 'BAD_REQUEST' });
    if (typeof briefing !== 'string' || !briefing.trim() || briefing.length > this.limits.maxBriefingChars) throw Object.assign(new Error('briefing_invalid'), { code: 'BAD_REQUEST' });
    if (!ENVIRONMENTS.includes(targetEnv)) throw Object.assign(new Error('env_invalid'), { code: 'BAD_REQUEST' });
    if (template.length > this.limits.maxTasksPerSession) throw Object.assign(new Error('too_many_tasks'), { code: 'LIMIT_EXCEEDED' });

    const atts = this._validateAttachments(attachments);
    const existing = this.db.prepare('SELECT id,briefing,target_env FROM sessions WHERE org_id=? AND idem_key=?').get(principal.orgId, idempotencyKey);
    if (existing) {
      if (existing.briefing !== briefing || existing.target_env !== targetEnv) throw Object.assign(new Error('idempotency_conflict'), { code: 'CONFLICT' });
      return { sessionId: existing.id, replayed: true };
    }
    const sessionId = newId('ses');
    tx(this.db, () => {
      this.db.prepare('INSERT INTO sessions(id,org_id,project_id,title,briefing,target_env,scenario,created_by,idem_key,created_at,provider_name,provider_kind,flow,backlog_item) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(sessionId, principal.orgId, projectId, title ?? 'Sessao', briefing, targetEnv, JSON.stringify(scenario), principal.id, idempotencyKey, nowIso(), this.provider.name, this.provider.kind, flow, JSON.stringify(backlogItem));
      for (const a of atts) this.db.prepare('INSERT INTO attachments(id,session_id,name,mime,size,sha256,content,created_at) VALUES (?,?,?,?,?,?,?,?)').run(newId('att'), sessionId, a.name, a.mime, a.size, a.sha, a.text, nowIso());
      template.forEach((t, i) => {
        const id = `${sessionId}:${t.key}`;
        const status = t.deps.length ? 'pending' : 'ready';
        this.db.prepare('INSERT INTO tasks(id,session_id,key,seq,title,kind,owner,status,max_attempts,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
          .run(id, sessionId, t.key, i + 1, t.title, t.kind, t.owner, status, this.limits.maxAttemptsPerTask, nowIso(), nowIso());
        this.db.prepare('INSERT INTO transitions(task_id,from_status,to_status,at,actor,attempt,note) VALUES (?,?,?,?,?,?,?)').run(id, null, status, nowIso(), 'engine', 0, 'criada');
        for (const d of t.deps) this.db.prepare('INSERT INTO task_deps(task_id,dep_id) VALUES (?,?)').run(id, `${sessionId}:${d}`);
      });
    });
    this._ops('session_created', { orgId: principal.orgId, sessionId });
    return { sessionId, replayed: false };
  }

  _validateAttachments(list) {
    const bad = (m) => Object.assign(new Error(m), { code: 'BAD_REQUEST' });
    if (!Array.isArray(list) || list.length > this.limits.maxAttachments) throw bad('attachments_invalid');
    return list.map((a) => {
      const mime = String(a?.mime ?? '');
      if (!['text/plain', 'text/markdown'].includes(mime)) throw bad('attachment_type_not_allowed');
      const text = String(a?.text ?? '');
      const size = Buffer.byteLength(text);
      if (size === 0 || size > this.limits.maxAttachmentBytes || /\u0000/.test(text)) throw bad('attachment_size_or_content_invalid');
      const name = String(a?.name ?? 'anexo').replace(/[^\w.\- ]/g, '_').slice(0, 80) || 'anexo';
      return { name, mime, size, text, sha: sha256(text) };
    });
  }

  getSession(id) { return this.db.prepare('SELECT * FROM sessions WHERE id=?').get(id); }
  getTask(id) { return this.db.prepare('SELECT * FROM tasks WHERE id=?').get(id); }
  workspace(sessionId) {
    const root = path.join(this.workRoot, sessionId);
    return { root, checkout: path.join(root, 'checkout'), destination: path.join(root, 'destination'), tmp: path.join(root, 'tmp'), review: path.join(root, 'review') };
  }

  _setStatus(task, to, actor, note, extra = {}) {
    const cols = { status: to, updated_at: nowIso(), ...extra };
    const sets = Object.keys(cols).map((k) => `${k}=?`).join(',');
    this.db.prepare(`UPDATE tasks SET ${sets} WHERE id=?`).run(...Object.values(cols), task.id);
    this.db.prepare('INSERT INTO transitions(task_id,from_status,to_status,at,actor,attempt,note) VALUES (?,?,?,?,?,?,?)')
      .run(task.id, task.status, to, nowIso(), actor, task.attempt, note ?? null);
  }

  // ---------- acoes humanas ----------
  _gateContext(principal, taskId, action) {
    const task = this.getTask(taskId);
    if (!task) throw Object.assign(new Error('not_found'), { code: 'NOT_FOUND' });
    const session = this.getSession(task.session_id);
    this._assert(principal, action, { orgId: session.org_id, projectId: session.project_id, critical: action === 'task.approve' && ['gate-entrega', 't-gate'].includes(task.key) });
    return { task, session };
  }

  approve(principal, taskId, { note } = {}) {
    const { task, session } = this._gateContext(principal, taskId, 'task.approve');
    if (task.kind !== 'gate' || task.status !== 'awaiting_approval') throw Object.assign(new Error('not_awaiting_approval'), { code: 'CONFLICT' });
    tx(this.db, () => {
      this.db.prepare('INSERT INTO approvals(task_id,decision,actor,synthetic,at,note) VALUES (?,?,?,?,?,?)')
        .run(task.id, 'approve', principal.id, principal.synthetic ? 1 : 0, nowIso(), note ?? null);
      this._setStatus(task, 'done', principal.id, 'aprovado por pessoa');
      if (['gate-proposta', 't-gate'].includes(task.key)) {
        for (const it of listState(this.db, session.id)) if (it.kind === 'decision' && it.status === 'proposed') setItemStatus(this.db, it.id, 'approved', principal.id);
      }
    });
    this._ops('approved', { orgId: session.org_id, sessionId: session.id, taskId });
  }

  reject(principal, taskId, { note } = {}) {
    const { task, session } = this._gateContext(principal, taskId, 'task.reject');
    if (task.kind !== 'gate' || task.status !== 'awaiting_approval') throw Object.assign(new Error('not_awaiting_approval'), { code: 'CONFLICT' });
    tx(this.db, () => {
      this.db.prepare('INSERT INTO approvals(task_id,decision,actor,synthetic,at,note) VALUES (?,?,?,?,?,?)')
        .run(task.id, 'reject', principal.id, principal.synthetic ? 1 : 0, nowIso(), note ?? null);
      this._setStatus(task, 'failed', principal.id, 'rejeitado por pessoa', { error_code: 'APPROVAL_REJECTED', error_public: 'A decisao foi rejeitada por uma pessoa.' });
    });
    this._ops('rejected', { orgId: session.org_id, sessionId: session.id, taskId });
  }

  cancelSession(principal, sessionId) {
    const session = this.getSession(sessionId);
    if (!session) throw Object.assign(new Error('not_found'), { code: 'NOT_FOUND' });
    this._assert(principal, 'task.cancel', { orgId: session.org_id, projectId: session.project_id });
    tx(this.db, () => {
      for (const t of this.db.prepare('SELECT * FROM tasks WHERE session_id=?').all(sessionId)) {
        if (TERMINAL.has(t.status)) continue;
        if (t.status === 'running') { this.db.prepare('UPDATE tasks SET cancel_requested=1 WHERE id=?').run(t.id); this.running.get(t.id)?.abort(); }
        else this._setStatus(t, 'cancelled', principal.id, 'cancelamento aceito', { cancel_requested: 1 });
      }
    });
    this._ops('cancel_requested', { orgId: session.org_id, sessionId });
  }

  // Reabre uma tarefa (ex.: apos revisao pedir alteracoes) e devolve dependentes a "pending".
  reopen(principal, taskId, { note } = {}) {
    const { task, session } = this._gateContext(principal, taskId, 'task.reopen');
    if (this.db.prepare("SELECT 1 FROM tasks WHERE session_id=? AND status='running'").get(session.id)) throw Object.assign(new Error('session_running'), { code: 'CONFLICT' });
    if (!['failed', 'blocked', 'cancelled', 'done'].includes(task.status)) throw Object.assign(new Error('not_reopenable'), { code: 'CONFLICT' });
    tx(this.db, () => this._reopenCascade(task, principal.id, note));
    this._ops('reopened', { orgId: session.org_id, sessionId: session.id, taskId });
  }

  // Reabre a tarefa e devolve os dependentes a "pending" (usado pela pessoa e pelo Supervisor).
  _reopenCascade(task, actor, note) {
    const q = [task.id]; const seen = new Set([task.id]);
    while (q.length) {
      const cur = q.shift();
      for (const d of this.db.prepare('SELECT task_id FROM task_deps WHERE dep_id=?').all(cur)) if (!seen.has(d.task_id)) { seen.add(d.task_id); q.push(d.task_id); }
    }
    for (const id of seen) {
      const t = this.getTask(id);
      if (id === task.id) {
        this._setStatus(t, 'ready', actor, `reopen: ${note ?? ''}`.trim(), { error_code: null, error_public: null, incident_id: null, cancel_requested: 0, max_attempts: t.attempt + this.limits.maxAttemptsPerTask, lease_until: null });
      } else if (t.status !== 'pending') {
        this._setStatus(t, 'pending', actor, 'dependencia reaberta', { error_code: null, error_public: null, incident_id: null, cancel_requested: 0, lease_until: null });
      }
    }
  }

  // LACO DE CORRECAO DO SUPERVISOR: Seguranca/QA reprovam -> o Supervisor devolve ao responsavel (limitado).
  _supervisorCorrect(failedTask, session) {
    const reviews = ['t-seguranca', 't-qa'].map((k) => this.db.prepare("SELECT content FROM artifacts WHERE task_id=? AND kind='review' ORDER BY rowid DESC LIMIT 1").get(`${session.id}:${k}`)).filter(Boolean).map((r) => JSON.parse(r.content));
    const owners = new Set(); const reasons = [];
    for (const r of reviews) for (const f of r.findings ?? []) if (['blocker', 'major'].includes(f.severity)) { owners.add(f.owner_role); reasons.push(`${f.owner_role}: ${f.text}`); }
    const done = this.db.prepare("SELECT COUNT(*) c FROM transitions tr JOIN tasks t ON t.id=tr.task_id WHERE t.session_id=? AND tr.note LIKE '%correcao-supervisor%'").get(session.id).c;
    const actor = PROFILES.supervisor.agentId;
    if (!owners.size || done >= MAX_CORRECTIONS) {
      addStateItem(this.db, { sessionId: session.id, kind: 'pending', text: 'Correcoes automaticas esgotadas: decisao do proprietario necessaria', status: 'open', source: actor });
      audit(this.db, { actor, orgId: session.org_id, action: 'supervisor.escalate', resource: failedTask.id, decision: 'info', reason: 'CORRECTIONS_EXHAUSTED', now: this.now() });
      return false;
    }
    tx(this.db, () => {
      for (const role of owners) {
        const t = this.getTask(`${session.id}:t-${role === 'briefing_requisitos' ? 'requisitos' : role}`);
        if (t) this._reopenCascade(t, actor, `correcao-supervisor: ${reasons.filter((x) => x.startsWith(role)).join(' | ').slice(0, 300)}`);
      }
    });
    audit(this.db, { actor, orgId: session.org_id, action: 'supervisor.correction', resource: failedTask.id, decision: 'allow', reason: [...owners].join(','), now: this.now() });
    return true;
  }

  // ---------- contencao: suspensao por agente, organizacao ou sessao ----------
  _suspended(orgId, role, sessionId) {
    return Boolean(this.db.prepare("SELECT 1 FROM suspensions WHERE org_id=? AND lifted_at_ms IS NULL AND ((scope='org') OR (scope='agent' AND target=?) OR (scope='session' AND target=?))").get(orgId, role ?? '', sessionId ?? ''));
  }
  suspend(principal, { scope, target }) {
    this._assert(principal, scope === 'org' ? 'org.suspend' : 'agent.suspend', { orgId: principal.orgId });
    if (!['agent', 'org', 'session'].includes(scope)) throw Object.assign(new Error('scope'), { code: 'BAD_REQUEST' });
    const at = this.now();
    this.db.prepare('INSERT INTO suspensions(scope,target,org_id,by,at_ms) VALUES (?,?,?,?,?)').run(scope, String(target), principal.orgId, principal.id, at);
    ledgerAppend(this.db, { type: 'suspension', scope, target: String(target), orgId: principal.orgId, by: principal.id });
    // interrompe agora as chamadas em andamento do escopo suspenso
    for (const t of this.db.prepare("SELECT t.id,t.owner,t.session_id,s.org_id FROM tasks t JOIN sessions s ON s.id=t.session_id WHERE t.status='running' AND s.org_id=?").all(principal.orgId)) {
      if (this._suspended(t.org_id, t.owner, t.session_id)) this.running.get(t.id)?.abort();
    }
    return { effectiveAtMs: at };
  }
  resume(principal, { scope, target }) {
    this._assert(principal, scope === 'org' ? 'org.resume' : 'agent.resume', { orgId: principal.orgId });
    const r = this.db.prepare('UPDATE suspensions SET lifted_at_ms=?, lifted_by=? WHERE org_id=? AND scope=? AND target=? AND lifted_at_ms IS NULL').run(this.now(), principal.id, principal.orgId, scope, String(target));
    return r.changes;
  }
  setBudget(principal, { projectId, tokenCeiling }) {
    this._assert(principal, 'budget.set', { orgId: principal.orgId });
    if (!Number.isInteger(tokenCeiling) || tokenCeiling < 0) throw Object.assign(new Error('ceiling'), { code: 'BAD_REQUEST' });
    this.db.prepare('INSERT OR REPLACE INTO budgets(org_id,project_id,token_ceiling) VALUES (?,?,?)').run(principal.orgId, projectId, tokenCeiling);
  }
  // Apos restauracao nada reinicia sozinho: o operador (MFA) reconcilia tarefa a tarefa.
  reconcileRestore(principal, { action }) {
    this._assert(principal, 'restore.reconcile', { orgId: principal.orgId });
    if (!['resume', 'cancel'].includes(action)) throw Object.assign(new Error('action'), { code: 'BAD_REQUEST' });
    let n = 0;
    for (const t of this.db.prepare("SELECT t.* FROM tasks t JOIN sessions s ON s.id=t.session_id WHERE t.error_code='RESTORE_RECONCILIATION_REQUIRED' AND t.status='blocked' AND s.org_id=?").all(principal.orgId)) {
      if (action === 'resume') this._setStatus(t, 'ready', principal.id, 'reconciliado apos restauracao: retomar', { error_code: null, error_public: null, lease_until: null });
      else this._setStatus(t, 'cancelled', principal.id, 'reconciliado apos restauracao: cancelar', { error_code: null, error_public: null });
      n += 1;
    }
    this.db.prepare("INSERT OR REPLACE INTO meta(k,v) VALUES ('restore_pending','0')").run();
    return n;
  }
  _restorePending() { return this.db.prepare("SELECT v FROM meta WHERE k='restore_pending'").get()?.v === '1'; }

  // ---------- revogacao de credenciais (efeito imediato na proxima requisicao) ----------
  revokeUser(principal, userId) {
    this._assert(principal, 'user.revoke', { orgId: principal.orgId });
    const u = this.db.prepare('SELECT org_id FROM users WHERE id=?').get(userId);
    if (!u || u.org_id !== principal.orgId) throw Object.assign(new Error('nf'), { code: 'NOT_FOUND' });
    const at = this.now();
    idRevokeUser(this.db, userId, principal.id, at);
    // Jobs em andamento NAO sao interrompidos pela revogacao do usuario (rodam como agentes sob o grant da
    // organizacao); para interromper use suspensao (agente/org/sessao) ou cancelamento. Janela documentada.
    return { effectiveAtMs: at };
  }
  revokeAuthSession(principal, authSessionId) {
    this._assert(principal, 'session.revoke', { orgId: principal.orgId });
    const row = this.db.prepare('SELECT u.org_id FROM auth_sessions a JOIN users u ON u.id=a.user_id WHERE a.id=?').get(authSessionId);
    if (!row || row.org_id !== principal.orgId) throw Object.assign(new Error('nf'), { code: 'NOT_FOUND' });
    const at = this.now();
    idRevokeSession(this.db, authSessionId, principal.id, at);
    return { effectiveAtMs: at };
  }

  // ---------- recuperacao e agendamento ----------
  recover() {
    const t = this.now();
    for (const row of this.db.prepare("SELECT * FROM tasks WHERE status='running' AND lease_until IS NOT NULL AND lease_until < ?").all(t)) {
      if (row.attempt >= row.max_attempts) {
        this._setStatus(row, 'failed', 'engine', 'lease expirado; tentativas esgotadas', { error_code: 'LEASE_EXPIRED', error_public: 'Execucao interrompida e tentativas esgotadas.', lease_until: null });
      } else {
        this._setStatus(row, 'ready', 'engine', 'lease expirado; retomada apos interrupcao', { lease_until: null });
      }
      // chamada interrompida: consumo desconhecido -> conta o valor reservado (conservador), sem duplicar
      this.db.prepare("UPDATE usage_ledger SET status='estimated', confirmed=reserved WHERE task_id=? AND status='reserved'").run(row.id);
      this._ops('lease_expired', { sessionId: row.session_id, taskId: row.id });
    }
  }

  _promote() {
    const rows = this.db.prepare("SELECT * FROM tasks WHERE status IN ('pending','blocked','ready') ORDER BY session_id, seq").all();
    for (const t of rows) {
      if (t.status === 'blocked' && t.error_code === 'RESTORE_RECONCILIATION_REQUIRED') continue; // so o operador (MFA) decide, tarefa a tarefa
      if (t.cancel_requested && t.status !== 'ready') { this._setStatus(t, 'cancelled', 'engine', 'cancelamento aceito'); continue; }
      if (t.status === 'ready') {
        if (t.kind === 'gate') this._setStatus(t, 'awaiting_approval', 'engine', 'aguardando decisao de uma pessoa');
        continue;
      }
      const deps = this.db.prepare('SELECT d.key,d.status FROM task_deps td JOIN tasks d ON d.id=td.dep_id WHERE td.task_id=?').all(t.id);
      const bad = deps.find((d) => ['failed', 'cancelled', 'blocked'].includes(d.status));
      if (bad) {
        if (t.status !== 'blocked' || t.error_code !== 'DEP_FAILED') this._setStatus(t, 'blocked', 'engine', `dependencia ${bad.key} nao concluida`, { error_code: 'DEP_FAILED', error_public: `Dependencia "${bad.key}" nao foi concluida.` });
      } else if (deps.every((d) => d.status === 'done')) {
        this._setStatus(t, 'ready', 'engine', 'dependencias satisfeitas', { error_code: null, error_public: null });
        if (t.kind === 'gate') this._setStatus({ ...t, status: 'ready' }, 'awaiting_approval', 'engine', 'aguardando decisao de uma pessoa');
      }
    }
  }

  _claim() {
    if (this._restorePending()) return null; // restauracao exige reconciliacao humana antes de qualquer job
    if (this.db.prepare("SELECT COUNT(*) c FROM tasks WHERE status='running'").get().c >= this.limits.maxRunningJobs) return null;
    const nowMs = this.now();
    const candidates = this.db.prepare("SELECT t.*, s.org_id AS org FROM tasks t JOIN sessions s ON s.id=t.session_id WHERE t.status='ready' AND t.kind!='gate' AND t.cancel_requested=0 AND (t.lease_until IS NULL OR t.lease_until<=?) ORDER BY t.created_at, t.seq").all(nowMs);
    const t = candidates.find((c) => !this._suspended(c.org, c.owner, c.session_id)
      && this.db.prepare("SELECT COUNT(*) n FROM tasks x JOIN sessions y ON y.id=x.session_id WHERE x.status='running' AND y.org_id=?").get(c.org).n < this.limits.maxRunningPerOrg);
    if (!t) return null;
    const used = this.db.prepare('SELECT COALESCE(SUM(attempt),0) s FROM tasks WHERE session_id=?').get(t.session_id).s;
    if (used >= this.limits.maxTotalAttemptsPerSession) {
      this._setStatus(t, 'failed', 'engine', 'limite de tentativas da sessao', { error_code: 'LIMIT_EXCEEDED', error_public: 'Limite de tentativas da sessao atingido.' });
      return this._claim();
    }
    const r = this.db.prepare("UPDATE tasks SET status='running', attempt=attempt+1, lease_until=?, updated_at=? WHERE id=? AND status='ready'").run(nowMs + this.limits.leaseMs, nowIso(), t.id);
    if (r.changes !== 1) return null;
    const claimed = this.getTask(t.id);
    this.db.prepare('INSERT INTO transitions(task_id,from_status,to_status,at,actor,attempt,note) VALUES (?,?,?,?,?,?,?)').run(t.id, 'ready', 'running', nowIso(), 'engine', claimed.attempt, `tentativa ${claimed.attempt}`);
    return claimed;
  }

  async step() {
    this.recover();
    this._promote();
    const task = this._claim();
    if (!task) return { ran: false };
    await this._execute(task);
    this._promote();
    return { ran: true, taskId: task.id };
  }

  async runUntilIdle({ maxSteps = 100 } = {}) {
    let n = 0;
    while (n < maxSteps) {
      const r = await this.step();
      if (!r.ran) {
        const wait = this.db.prepare("SELECT MIN(lease_until) m FROM tasks WHERE status='ready' AND lease_until>?").get(this.now()).m;
        if (wait && wait - this.now() <= 5000) { await new Promise((res) => setTimeout(res, wait - this.now() + 5)); continue; }
        break;
      }
      n += 1;
    }
    return n;
  }

  // ---------- execucao de uma tarefa ----------
  _ctx(task, session, ac, corr) {
    const ws = this.workspace(session.id);
    const profile = PROFILES[task.owner] ?? null;
    const taskInfo = { id: task.id, key: task.key, orgId: session.org_id, projectId: session.project_id, attempt: task.attempt };
    const checkCancel = () => { if (this.getTask(task.id).cancel_requested) throw new Cancelled(); if (this._suspended(session.org_id, task.owner, session.id)) throw new Suspended(); };
    let callSeq = 0;
    const putArtifact = (kind, name, content) => {
      const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
      const hash = sha256(text);
      this.db.prepare('INSERT OR IGNORE INTO artifacts(id,task_id,session_id,kind,name,sha256,content,created_at) VALUES (?,?,?,?,?,?,?,?)').run(newId('art'), task.id, session.id, kind, name, hash, text, nowIso());
      return this.db.prepare('SELECT id FROM artifacts WHERE task_id=? AND kind=? AND name=? AND sha256=?').get(task.id, kind, name, hash).id;
    };
    const ctx = {
      task: taskInfo, session, signal: ac.signal, limits: this.limits, ws, profile, db: this.db, engine: this,
      skeletonDir: this.skeletonDir, harnessPath: this.harnessPath, checkCancel, putArtifact,
      hook: async (point) => { await this.hooks.afterSideEffect?.(point, taskInfo); },
      tools: ({ root, tmp } = {}) => makeTools({ profile, grant: this._grant(session.org_id), task: taskInfo, limits: this.limits, checkoutRoot: root ?? ws.checkout, tmpDir: tmp ?? ws.tmp, checkCancel, putArtifact }),
      state: {
        add: (kind, text, status, source, ref) => addStateItem(this.db, { sessionId: session.id, kind, text, status, source, ref }),
        list: () => listState(this.db, session.id),
        setStatus: (id, status, actor) => setItemStatus(this.db, id, status, actor),
      },
      sibling: (key) => this.getTask(`${session.id}:${key}`),
      latestArtifact: (key, kind) => this.db.prepare('SELECT * FROM artifacts WHERE task_id=? AND kind=? ORDER BY rowid DESC LIMIT 1').get(`${session.id}:${key}`, kind) ?? null,
      reopenCount: () => this.db.prepare("SELECT COUNT(*) c FROM transitions WHERE task_id=? AND note LIKE 'reopen%'").get(task.id).c,
      recordDelivery: (key, manifestSha) => this.db.prepare('INSERT OR IGNORE INTO deliveries(delivery_key,session_id,task_id,manifest_sha256,created_at) VALUES (?,?,?,?,?)').run(key, session.id, task.id, manifestSha, nowIso()).changes === 1,
      deliveryExists: (key) => Boolean(this.db.prepare('SELECT 1 FROM deliveries WHERE delivery_key=?').get(key)),
      model: (role, input, opts = {}) => this._model({ role, input, task, taskInfo, session, ac, corr, checkCancel, nextSeq: () => (callSeq += 1), schemaKey: opts.schemaKey }),
    };
    return ctx;
  }

  _reserve(key, session, task, est) {
    tx(this.db, () => {
      if (this.db.prepare('SELECT 1 FROM usage_ledger WHERE key=?').get(key)) return; // mesma chamada: nao reserva/contabiliza de novo
      const ceiling = this.db.prepare('SELECT token_ceiling c FROM budgets WHERE org_id=? AND project_id=?').get(session.org_id, session.project_id)?.c ?? this.limits.orgProjectTokenCeiling;
      const used = this.db.prepare("SELECT COALESCE(SUM(CASE WHEN status='reserved' THEN reserved ELSE confirmed END),0) u FROM usage_ledger WHERE org_id=? AND project_id=? AND status!='released'").get(session.org_id, session.project_id).u;
      if (used + est > ceiling) throw new BudgetBlocked('ORG_PROJECT_CEILING');
      this.db.prepare('INSERT INTO usage_ledger(key,org_id,project_id,session_id,task_id,reserved,status,at_ms) VALUES (?,?,?,?,?,?,?,?)').run(key, session.org_id, session.project_id, session.id, task.id, est, 'reserved', this.now());
    });
  }

  async _model({ role, input, task, taskInfo, session, ac, corr, checkCancel, nextSeq, schemaKey }) {
    checkCancel();
    const profile = PROFILES[role];
    const grant = this._grant(session.org_id);
    const a = authorizeTool(profile, grant, profile.tools[0], taskInfo);
    if (!a.allowed) throw new ToolDenied('agent', a.reason);
    const used = () => this.db.prepare('SELECT COALESCE(SUM(pc.tokens_in+pc.tokens_out),0) s FROM provider_calls pc JOIN tasks t ON t.id=pc.task_id WHERE t.session_id=?').get(session.id).s;
    const record = (outcome, usage, errorCode) => this.db.prepare('INSERT INTO provider_calls(task_id,attempt,provider,provider_kind,model_version,prompt_version,tokens_in,tokens_out,outcome,error_code,at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(task.id, task.attempt, this.provider.name, this.provider.kind, this.provider.modelVersion, profile.promptVersion, usage?.in ?? 0, usage?.out ?? 0, outcome, errorCode ?? null, nowIso());

    const call = async (req) => {
      checkCancel();
      const estIn = estimateTokens(req.system + req.user);
      this.guard.check(this.provider, estIn, used());
      const key = `${task.id}:${task.attempt}:${nextSeq()}`;
      this._reserve(key, session, task, estIn + this.limits.reserveOutputTokens); // teto por organizacao/projeto, idempotente
      try {
        const res = await this.provider.complete(req, { signal: ac.signal });
        await this.hooks.afterSideEffect?.('model:after_call', taskInfo);
        this.db.prepare("UPDATE usage_ledger SET status='confirmed', confirmed=? WHERE key=? AND status='reserved'").run(res.usage.in + res.usage.out, key);
        return res;
      } catch (e) {
        if (!(e instanceof SimulatedCrash)) this.db.prepare("UPDATE usage_ledger SET status='released', confirmed=0 WHERE key=? AND status='reserved'").run(key);
        record('error', null, e.code ?? 'ERR');
        if (e instanceof BudgetBlocked) throw e;
        if (e instanceof ProviderError) throw new TaskError('PROVIDER_ERROR', 'Falha do provedor de IA. Nova tentativa sera feita se houver saldo de tentativas.', { retryable: true, detail: e.message });
        throw e;
      }
    };
    const parse = (text) => {
      let obj;
      try { obj = JSON.parse(text); } catch { return { errors: ['saida nao e JSON valido (sem cercas de codigo)'] }; }
      const errors = validate(SCHEMAS[schemaKey ?? profile.deliverable.schema], obj);
      return errors.length ? { errors } : { value: obj };
    };

    const req = buildRequest(profile, task, input);
    if (schemaKey) req.schemaKey = schemaKey;
    req.meta = { taskId: task.id, agentId: profile.agentId, env: session.target_env, orgId: session.org_id };
    if (this.provider.kind === 'simulated') req.simulationHints = JSON.parse(session.scenario);
    let res = await call(req);
    let p = parse(res.text);
    if (p.errors) {
      record('schema_rejected', res.usage, 'SCHEMA');
      // doc 05: reapresentar os erros estruturados UMA vez
      const repair = { ...req, user: `${req.user}\nErros de validacao da resposta anterior: ${JSON.stringify(p.errors.slice(0, 8))}`, repair: true };
      res = await call(repair);
      p = parse(res.text);
      if (p.errors) {
        record('schema_rejected', res.usage, 'SCHEMA');
        throw new TaskError('SCHEMA_REJECTED', 'A saida do modelo foi rejeitada por nao seguir o schema. Revisao humana necessaria.', { retryable: false, detail: JSON.stringify(p.errors.slice(0, 8)) });
      }
    }
    record('ok', res.usage, null);
    return p.value;
  }

  async _execute(task) {
    const session = this.getSession(task.session_id);
    const corr = newId('corr');
    const ac = new AbortController();
    const ctx = this._ctx(task, session, ac, corr);
    const handler = this.handlers[task.key];
    let timer;
    try {
      if (!handler) throw new TaskError('NO_HANDLER', 'Tarefa sem executor.', { retryable: false });
      fs.mkdirSync(ctx.ws.root, { recursive: true });
      this.running.set(task.id, ac);
      const hp = handler(ctx);
      hp.catch(() => {});
      const result = await Promise.race([
        hp,
        new Promise((_, rej) => { timer = setTimeout(() => { ac.abort(); rej(new TaskError('TIMEOUT', 'Tempo limite da tarefa excedido.', { retryable: true })); }, this.limits.taskTimeoutMs); }),
      ]);
      clearTimeout(timer);
      this.running.delete(task.id);
      const fresh = this.getTask(task.id);
      if (fresh.cancel_requested) {
        this._setStatus(fresh, 'cancelled', 'engine', 'cancelado durante a execucao; resultado descartado', { lease_until: null });
        this._ops('cancelled', { orgId: session.org_id, sessionId: session.id, taskId: task.id, corr });
        return;
      }
      this._setStatus(fresh, 'done', 'engine', 'concluida', { produced_by: result?.producedBy ?? null, error_code: null, error_public: null, incident_id: null, lease_until: null });
      this._ops('task_done', { orgId: session.org_id, sessionId: session.id, taskId: task.id, corr });
    } catch (e) {
      clearTimeout(timer);
      this.running.delete(task.id);
      if (e instanceof SimulatedCrash) throw e;
      this._fail(task, session, e, corr);
    }
  }

  _fail(task, session, e, corr) {
    const fresh = this.getTask(task.id);
    if (e instanceof Cancelled || fresh.cancel_requested) {
      this._setStatus(fresh, 'cancelled', 'engine', 'cancelado durante a execucao', { lease_until: null });
      this._ops('cancelled', { orgId: session.org_id, sessionId: session.id, taskId: task.id, corr });
      return;
    }
    if (e instanceof Suspended || this._suspended(session.org_id, task.owner, session.id)) {
      // suspensao nao consome tentativa; o job volta a "ready" e so e reivindicado apos a retomada
      this._setStatus(fresh, 'ready', 'engine', 'suspenso: aguardando retomada pelo operador', { attempt: Math.max(0, fresh.attempt - 1), lease_until: null });
      audit(this.db, { actor: PROFILES[task.owner]?.agentId ?? 'engine', orgId: session.org_id, action: 'task.run', resource: task.id, decision: 'deny', reason: 'SUSPENDED', corr, now: this.now() });
      this._ops('suspended', { orgId: session.org_id, sessionId: session.id, taskId: task.id, corr });
      return;
    }
    let code; let msg; let retryable = false; let detail = e.stack ?? e.message;
    if (e instanceof TaskError) { code = e.code; msg = e.publicMessage; retryable = e.retryable; detail = `${e.detail ?? ''}\n${e.stack}`; }
    else if (e instanceof ToolDenied) { code = 'PERMISSION_DENIED'; msg = 'Ferramenta ou caminho nao autorizado para este profissional. Nada foi executado.'; detail = `${e.tool}:${e.reason}`; }
    else if (e instanceof BudgetBlocked) { code = 'BUDGET_BLOCKED'; msg = 'Chamada bloqueada: sem orcamento ou autorizacao para este provedor/limite.'; detail = e.reason; }
    else if (e?.code === 'FORBIDDEN') { code = 'FORBIDDEN'; msg = 'Acao nao autorizada.'; }
    else { code = 'INTERNAL'; msg = 'Erro interno. Informe o numero do incidente ao suporte.'; }
    if (['PERMISSION_DENIED', 'BUDGET_BLOCKED', 'FORBIDDEN', 'SECRET_IN_OUTPUT'].includes(code)) audit(this.db, { actor: PROFILES[task.owner]?.agentId ?? 'engine', orgId: session.org_id, action: e instanceof ToolDenied ? `tool.${e.tool}` : 'task.run', resource: task.id, decision: 'deny', reason: e.reason ?? code, corr, now: this.now() });
    const incidentId = this._restricted(`${code} task=${task.id} attempt=${task.attempt} :: ${detail}`);
    const canRetry = retryable && fresh.attempt < fresh.max_attempts;
    const delay = this.limits.retryDelayMs * 2 ** Math.max(0, fresh.attempt - 1);
    if (canRetry) this._setStatus(fresh, 'ready', 'engine', `retry apos ${code}`, { error_code: code, error_public: msg, incident_id: incidentId, lease_until: delay ? this.now() + delay : null });
    else this._setStatus(fresh, 'failed', 'engine', `falha: ${code}`, { error_code: code, error_public: msg, incident_id: incidentId, lease_until: null });
    this._ops('task_error', { orgId: session.org_id, sessionId: session.id, taskId: task.id, code, corr });
    if (session.flow === 'team' && ['t-seguranca', 't-qa'].includes(task.key) && code === 'REVIEW_CHANGES_REQUESTED') this._supervisorCorrect(task, session);
  }
}

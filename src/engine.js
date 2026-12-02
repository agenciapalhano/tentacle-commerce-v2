// Motor de execucao do piloto: tarefas com ID estavel, dependencias, status, historico,
// erro, tentativa, lease, cancelamento, timeout e retry. Tudo persistido em SQLite
// (transicoes permitem reabertura e retomada apos interrupcao).
import fs from 'node:fs';
import path from 'node:path';
import { newId, nowIso, sha256, tx } from './db.js';
import { ENVIRONMENTS, mergeLimits } from './config.js';
import { assertAllowed, authorizeTool } from './authz.js';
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

const TERMINAL = new Set(['done', 'failed', 'cancelled']);

export class Engine {
  constructor({ db, provider, handlers, workRoot, skeletonDir, harnessPath, limits, hooks = {}, now = Date.now } = {}) {
    this.db = db;
    this.provider = provider;
    this.handlers = handlers;
    this.workRoot = workRoot;
    this.skeletonDir = skeletonDir;
    this.harnessPath = harnessPath;
    this.limits = mergeLimits(limits);
    this.hooks = hooks;
    this.now = now;
    this.guard = new BudgetGuard({ maxTokensPerCall: this.limits.maxTokensPerCall, maxTokensPerSession: this.limits.maxTokensPerSession });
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
    assertAllowed(principal, 'diagnostic.read', { orgId: principal.orgId });
    return this.db.prepare('SELECT incident_id,at,detail FROM restricted_log WHERE incident_id=?').get(incidentId) ?? null;
  }

  // ---------- grants (decisao explicita do proprietario) ----------
  grantPilot(principal, { orgId, projects }) {
    assertAllowed(principal, 'pilot.grant', { orgId }); // somente owner humano da organizacao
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
  createSession({ principal, projectId, title, briefing, targetEnv, idempotencyKey, scenario = {} }) {
    assertAllowed(principal, 'session.create', { orgId: principal.orgId, projectId });
    if (typeof idempotencyKey !== 'string' || !idempotencyKey) throw Object.assign(new Error('idempotency_key_required'), { code: 'BAD_REQUEST' });
    if (typeof briefing !== 'string' || !briefing.trim() || briefing.length > this.limits.maxBriefingChars) throw Object.assign(new Error('briefing_invalid'), { code: 'BAD_REQUEST' });
    if (!ENVIRONMENTS.includes(targetEnv)) throw Object.assign(new Error('env_invalid'), { code: 'BAD_REQUEST' });
    if (TASK_TEMPLATE.length > this.limits.maxTasksPerSession) throw Object.assign(new Error('too_many_tasks'), { code: 'LIMIT_EXCEEDED' });

    const existing = this.db.prepare('SELECT id,briefing,target_env FROM sessions WHERE org_id=? AND idem_key=?').get(principal.orgId, idempotencyKey);
    if (existing) {
      if (existing.briefing !== briefing || existing.target_env !== targetEnv) throw Object.assign(new Error('idempotency_conflict'), { code: 'CONFLICT' });
      return { sessionId: existing.id, replayed: true };
    }
    const sessionId = newId('ses');
    tx(this.db, () => {
      this.db.prepare('INSERT INTO sessions(id,org_id,project_id,title,briefing,target_env,scenario,created_by,idem_key,created_at,provider_name,provider_kind) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
        .run(sessionId, principal.orgId, projectId, title ?? 'Sessao', briefing, targetEnv, JSON.stringify(scenario), principal.id, idempotencyKey, nowIso(), this.provider.name, this.provider.kind);
      TASK_TEMPLATE.forEach((t, i) => {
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
    assertAllowed(principal, action, { orgId: session.org_id, projectId: session.project_id });
    return { task, session };
  }

  approve(principal, taskId, { note } = {}) {
    const { task, session } = this._gateContext(principal, taskId, 'task.approve');
    if (task.kind !== 'gate' || task.status !== 'awaiting_approval') throw Object.assign(new Error('not_awaiting_approval'), { code: 'CONFLICT' });
    tx(this.db, () => {
      this.db.prepare('INSERT INTO approvals(task_id,decision,actor,synthetic,at,note) VALUES (?,?,?,?,?,?)')
        .run(task.id, 'approve', principal.id, principal.synthetic ? 1 : 0, nowIso(), note ?? null);
      this._setStatus(task, 'done', principal.id, 'aprovado por pessoa');
      if (task.key === 'gate-proposta') {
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
    assertAllowed(principal, 'task.cancel', { orgId: session.org_id, projectId: session.project_id });
    tx(this.db, () => {
      for (const t of this.db.prepare('SELECT * FROM tasks WHERE session_id=?').all(sessionId)) {
        if (TERMINAL.has(t.status)) continue;
        if (t.status === 'running') this.db.prepare('UPDATE tasks SET cancel_requested=1 WHERE id=?').run(t.id);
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
    tx(this.db, () => {
      const q = [task.id]; const seen = new Set([task.id]);
      while (q.length) {
        const cur = q.shift();
        for (const d of this.db.prepare('SELECT task_id FROM task_deps WHERE dep_id=?').all(cur)) if (!seen.has(d.task_id)) { seen.add(d.task_id); q.push(d.task_id); }
      }
      for (const id of seen) {
        const t = this.getTask(id);
        if (id === task.id) {
          this._setStatus(t, 'ready', principal.id, `reopen: ${note ?? ''}`.trim(), { error_code: null, error_public: null, incident_id: null, cancel_requested: 0, max_attempts: t.attempt + this.limits.maxAttemptsPerTask, lease_until: null });
        } else if (t.status !== 'pending') {
          this._setStatus(t, 'pending', principal.id, 'dependencia reaberta', { error_code: null, error_public: null, incident_id: null, cancel_requested: 0, lease_until: null });
        }
      }
    });
    this._ops('reopened', { orgId: session.org_id, sessionId: session.id, taskId });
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
      this._ops('lease_expired', { sessionId: row.session_id, taskId: row.id });
    }
  }

  _promote() {
    const rows = this.db.prepare("SELECT * FROM tasks WHERE status IN ('pending','blocked','ready') ORDER BY session_id, seq").all();
    for (const t of rows) {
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
    if (this.db.prepare("SELECT COUNT(*) c FROM tasks WHERE status='running'").get().c >= this.limits.maxRunningJobs) return null;
    const nowMs = this.now();
    const t = this.db.prepare("SELECT * FROM tasks WHERE status='ready' AND kind!='gate' AND cancel_requested=0 AND (lease_until IS NULL OR lease_until<=?) ORDER BY created_at, seq LIMIT 1").get(nowMs);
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
    const checkCancel = () => { if (this.getTask(task.id).cancel_requested) throw new Cancelled(); };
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
      model: (role, input) => this._model({ role, input, task, taskInfo, session, ac, corr, checkCancel }),
    };
    return ctx;
  }

  async _model({ role, input, task, taskInfo, session, ac, corr, checkCancel }) {
    checkCancel();
    const profile = PROFILES[role];
    const grant = this._grant(session.org_id);
    const a = authorizeTool(profile, grant, profile.tools[0], taskInfo);
    if (!a.allowed) throw new ToolDenied('agent', a.reason);
    const used = () => this.db.prepare('SELECT COALESCE(SUM(pc.tokens_in+pc.tokens_out),0) s FROM provider_calls pc JOIN tasks t ON t.id=pc.task_id WHERE t.session_id=?').get(session.id).s;
    const record = (outcome, usage, errorCode) => this.db.prepare('INSERT INTO provider_calls(task_id,attempt,provider,provider_kind,model_version,prompt_version,tokens_in,tokens_out,outcome,error_code,at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
      .run(task.id, task.attempt, this.provider.name, this.provider.kind, this.provider.modelVersion, profile.promptVersion, usage?.in ?? 0, usage?.out ?? 0, outcome, errorCode ?? null, nowIso());

    const call = async (req) => {
      this.guard.check(this.provider, estimateTokens(req.system + req.user), used());
      try {
        const res = await this.provider.complete(req, { signal: ac.signal });
        return res;
      } catch (e) {
        record('error', null, e.code ?? 'ERR');
        if (e instanceof BudgetBlocked) throw e;
        if (e instanceof ProviderError) throw new TaskError('PROVIDER_ERROR', 'Falha do provedor de IA. Nova tentativa sera feita se houver saldo de tentativas.', { retryable: true, detail: e.message });
        throw e;
      }
    };
    const parse = (text) => {
      let obj;
      try { obj = JSON.parse(text); } catch { return { errors: ['saida nao e JSON valido (sem cercas de codigo)'] }; }
      const errors = validate(SCHEMAS[profile.deliverable.schema], obj);
      return errors.length ? { errors } : { value: obj };
    };

    const req = buildRequest(profile, task, input);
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
      const hp = handler(ctx);
      hp.catch(() => {});
      const result = await Promise.race([
        hp,
        new Promise((_, rej) => { timer = setTimeout(() => { ac.abort(); rej(new TaskError('TIMEOUT', 'Tempo limite da tarefa excedido.', { retryable: true })); }, this.limits.taskTimeoutMs); }),
      ]);
      clearTimeout(timer);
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
    let code; let msg; let retryable = false; let detail = e.stack ?? e.message;
    if (e instanceof TaskError) { code = e.code; msg = e.publicMessage; retryable = e.retryable; detail = `${e.detail ?? ''}\n${e.stack}`; }
    else if (e instanceof ToolDenied) { code = 'PERMISSION_DENIED'; msg = 'Ferramenta ou caminho nao autorizado para este profissional. Nada foi executado.'; detail = `${e.tool}:${e.reason}`; }
    else if (e instanceof BudgetBlocked) { code = 'BUDGET_BLOCKED'; msg = 'Chamada bloqueada: sem orcamento ou autorizacao para este provedor/limite.'; detail = e.reason; }
    else if (e?.code === 'FORBIDDEN') { code = 'FORBIDDEN'; msg = 'Acao nao autorizada.'; }
    else { code = 'INTERNAL'; msg = 'Erro interno. Informe o numero do incidente ao suporte.'; }
    const incidentId = this._restricted(`${code} task=${task.id} attempt=${task.attempt} :: ${detail}`);
    const canRetry = retryable && fresh.attempt < fresh.max_attempts;
    const delay = this.limits.retryDelayMs * 2 ** Math.max(0, fresh.attempt - 1);
    if (canRetry) this._setStatus(fresh, 'ready', 'engine', `retry apos ${code}`, { error_code: code, error_public: msg, incident_id: incidentId, lease_until: delay ? this.now() + delay : null });
    else this._setStatus(fresh, 'failed', 'engine', `falha: ${code}`, { error_code: code, error_public: msg, incident_id: incidentId, lease_until: null });
    this._ops('task_error', { orgId: session.org_id, sessionId: session.id, taskId: task.id, code, corr });
  }
}

// Event Engine (01-08), Workflow Studio (02-13) e Automation Studio (02-12): barramento de eventos com assinaturas, entrega com tentativas/backoff/dead-letter e
// idempotencia; workflows em DAG validado (acao, condicao, aprovacao humana) com execucao persistida; automacoes ligando gatilho (evento, agenda, manual) a workflow ativo.
// Limites: sem daemon proprio (o despacho e a agenda rodam quando `dispatch`/`tick` sao chamados); acoes de workflow sao so as internas listadas; sem chamada externa.
import { newId, nowIso } from './db.js';
import { emit, withDepth, TOPIC, topicRegex } from './evcore.js';
import { bad, aud, need, str, num, oneOf, uniq, parse, recGet, recMust, recList, recPut, KEY } from './kit.js';

const R = (e, p, a, crit = false) => e._assert(p, a, { orgId: p.orgId, critical: crit });
const strip = (r) => { const { id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = r; void [id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return rest; };
const BACKOFF_MS = [1000, 4000, 16000, 60000]; const MAX_ATTEMPTS = 5;

// ================= Event Engine =================
export function publish(e, p, topic, payload = {}, { idempotencyKey } = {}) {
  R(e, p, 'stu.write'); need(TOPIC.test(topic) && !topic.startsWith('audit.'), 'BAD_REQUEST', 'tópico inválido (minúsculas, pontos; “audit.” é reservado)'); need(JSON.stringify(payload ?? {}).length <= 4000, 'BAD_REQUEST', 'payload acima de 4 KB');
  const r = emit(e.db, p.orgId, topic, payload, { idem: idempotencyKey ? `${p.id}:${String(idempotencyKey).slice(0, 80)}` : null, source: 'api', now: e.now() }); need(r, 'BAD_REQUEST', 'evento não aceito'); aud(e, p, 'events.publish', topic); return r;
}
export function putSub(e, p, key, d) {
  R(e, p, 'stu.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const pattern = str(d.pattern, 'padrão', { max: 80 }); need(/^[a-z0-9._*-]+$/.test(pattern), 'BAD_REQUEST', 'padrão: letras minúsculas, números, ponto e *'); const consumer = String(d.consumer ?? 'log');
  if (consumer !== 'log') { const [t, wf] = consumer.split(':'); need(t === 'workflow' && KEY.test(wf ?? ''), 'BAD_REQUEST', 'consumidor: log ou workflow:<chave>'); const w = recGet(e, p, 'wfdef', wf); need(w && w.status === 'ativo', 'CONFLICT', 'o workflow precisa estar ativo'); }
  return recPut(e, p, 'evsub', key, { pattern, consumer }, { status: d.enabled === false ? 'inactive' : 'active', auditAction: 'events.sub' });
}
export const subs = (e, p) => { R(e, p, 'stu.read'); return recList(e, p, 'evsub'); };
export function recent(e, p, { topic, limit = 50 } = {}) {
  R(e, p, 'stu.read'); const lim = num(Number(limit), 'limite', { min: 1, max: 200, int: true }); const rows = topic ? e.db.prepare('SELECT id,topic,payload,depth,source,at_ms FROM ev_events WHERE org_id=? AND topic LIKE ? ORDER BY at_ms DESC LIMIT ?').all(p.orgId, `${String(topic).replace(/[%_]/g, '')}%`, lim) : e.db.prepare('SELECT id,topic,payload,depth,source,at_ms FROM ev_events WHERE org_id=? ORDER BY at_ms DESC LIMIT ?').all(p.orgId, lim);
  return rows.map((r) => ({ ...r, payload: parse(r.payload, {}), at: new Date(r.at_ms).toISOString() }));
}
export function deliveries(e, p, { status } = {}) {
  R(e, p, 'stu.read'); const rows = status ? e.db.prepare('SELECT * FROM ev_deliveries WHERE org_id=? AND status=? ORDER BY updated_ms DESC LIMIT 100').all(p.orgId, status) : e.db.prepare('SELECT * FROM ev_deliveries WHERE org_id=? ORDER BY updated_ms DESC LIMIT 100').all(p.orgId);
  return rows.map((r) => ({ id: r.id, event: r.event_id, subscription: r.sub_key, status: r.status, attempts: r.attempts, nextAt: new Date(r.next_at_ms).toISOString(), lastError: r.last_error }));
}
export function stats(e, p) {
  R(e, p, 'stu.read'); const by = e.db.prepare('SELECT status, COUNT(*) n FROM ev_deliveries WHERE org_id=? GROUP BY status').all(p.orgId); const ev = e.db.prepare('SELECT COUNT(*) n FROM ev_events WHERE org_id=?').get(p.orgId).n;
  return { events: ev, deliveries: Object.fromEntries(by.map((r) => [r.status, r.n])), note: 'Eventos derivados da auditoria só são gravados quando existe assinatura que os consome.' };
}
const svc = (orgId) => ({ id: 'svc:events', orgId, roles: ['member'], kind: 'service', projects: '*', synthetic: true });
export function dispatch(e, p, { limit = 50 } = {}) {
  R(e, p, 'stu.write'); const now = e.now(); const due = e.db.prepare("SELECT * FROM ev_deliveries WHERE org_id=? AND status IN ('pending','failed') AND next_at_ms<=? ORDER BY next_at_ms LIMIT ?").all(p.orgId, now, num(limit, 'limite', { min: 1, max: 200, int: true })); const out = { delivered: 0, failed: 0, dead: 0 };
  for (const d of due) {
    const ev = e.db.prepare('SELECT * FROM ev_events WHERE id=?').get(d.event_id); const sub = recGet(e, p, 'evsub', d.sub_key); let err = null;
    try {
      if (!sub || sub.status !== 'active') throw bad('NOT_ACTIVE', 'assinatura inativa ou removida');
      if (sub.consumer.startsWith('workflow:')) withDepth(ev.depth + 1, () => startRun(e, svc(p.orgId), sub.consumer.slice(9), { trigger: { topic: ev.topic, payload: parse(ev.payload, {}), event: ev.id } }, { source: 'evento' }));
    } catch (x) { err = x.message ?? String(x); }
    const attempts = d.attempts + 1;
    if (!err) { e.db.prepare("UPDATE ev_deliveries SET status='delivered', attempts=?, last_error=NULL, updated_ms=? WHERE id=?").run(attempts, now, d.id); out.delivered += 1; }
    else if (attempts >= MAX_ATTEMPTS) { e.db.prepare("UPDATE ev_deliveries SET status='dead', attempts=?, last_error=?, updated_ms=? WHERE id=?").run(attempts, err.slice(0, 300), now, d.id); out.dead += 1; }
    else { e.db.prepare("UPDATE ev_deliveries SET status='failed', attempts=?, next_at_ms=?, last_error=?, updated_ms=? WHERE id=?").run(attempts, now + BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)], err.slice(0, 300), now, d.id); out.failed += 1; }
  }
  return { ...out, processed: due.length };
}
export function replay(e, p, id) { R(e, p, 'stu.write'); const r = e.db.prepare("UPDATE ev_deliveries SET status='pending', attempts=0, next_at_ms=?, last_error=NULL, updated_ms=? WHERE id=? AND org_id=? AND status='dead'").run(e.now(), e.now(), id, p.orgId); need(r.changes === 1, 'NOT_FOUND', 'entrega morta não encontrada'); aud(e, p, 'events.replay', id); return { id, replayed: true }; }

// ================= Workflow Studio =================
const ACTIONS = ['set', 'note', 'emit', 'echo']; const OPS = ['==', '!=', '>', '<', 'contains', 'exists'];
const TPL = /\{\{\s*([a-zA-Z0-9_.]{1,60})\s*\}\}/g;
function getPath(ctx, path) { let v = ctx; for (const k of String(path).split('.')) { if (v == null || typeof v !== 'object' || !Object.prototype.hasOwnProperty.call(v, k)) return undefined; v = v[k]; } return v; }
const render = (t, ctx) => (typeof t === 'string' ? t.replace(TPL, (_, k) => { const v = getPath(ctx, k); return v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v).slice(0, 200) : String(v); }) : t);
export function validateWorkflow(def) {
  const errs = []; const steps = def.steps ?? {}; const ids = Object.keys(steps); if (!ids.length || ids.length > 50) errs.push('declare de 1 a 50 passos'); if (!steps[def.start]) errs.push('passo inicial inexistente');
  const nexts = (s) => (s.type === 'condition' ? [s.then, s.else] : s.type === 'end' ? [] : [s.next]);
  for (const [id, s] of Object.entries(steps)) {
    if (!/^[a-z][a-z0-9_-]{0,47}$/.test(id)) errs.push(`id inválido: ${id}`); if (!['action', 'condition', 'approval', 'end'].includes(s.type)) { errs.push(`${id}: tipo inválido`); continue; }
    if (s.type === 'action') { if (!ACTIONS.includes(s.handler)) errs.push(`${id}: ação deve ser ${ACTIONS.join('|')}`); if (s.handler === 'emit' && !/^wf\.[a-z0-9._-]{1,60}$/.test(s.args?.topic ?? '')) errs.push(`${id}: emit só publica tópicos “wf.*”`); if (s.handler === 'set' && !/^[a-z][a-z0-9_]{0,30}$/.test(s.args?.name ?? '')) errs.push(`${id}: set exige nome`); }
    if (s.type === 'condition' && (!OPS.includes(s.op) || s.left === undefined)) errs.push(`${id}: condição inválida (op ${OPS.join(', ')})`); if (s.type === 'approval' && !['approver', 'owner'].includes(s.approverRole ?? 'approver')) errs.push(`${id}: approverRole inválido`);
    for (const n of nexts(s)) if (!steps[n]) errs.push(`${id}: destino inexistente (${n})`);
  }
  if (!errs.length) { const seen = new Set(); const stack = new Set(); const dfs = (id) => { if (stack.has(id)) { errs.push(`ciclo em ${id}`); return; } if (seen.has(id)) return; seen.add(id); stack.add(id); for (const n of nexts(steps[id])) dfs(n); stack.delete(id); }; dfs(def.start); const un = ids.filter((i) => !seen.has(i)); if (un.length) errs.push(`passos inalcançáveis: ${un.join(', ')}`); if (!ids.some((i) => steps[i].type === 'end')) errs.push('falta um passo “end”'); }
  return errs;
}
export function putWorkflow(e, p, key, d) {
  R(e, p, 'stu.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const cur = recGet(e, p, 'wfdef', key); need(!cur || cur.status === 'rascunho', 'CONFLICT', 'workflow ativo é imutável: crie nova versão voltando a rascunho');
  const def = { name: str(d.name, 'nome', { max: 120 }), start: str(d.start, 'passo inicial', { max: 48 }), steps: d.steps ?? {} }; const errs = validateWorkflow(def); need(errs.length === 0, 'BAD_REQUEST', `workflow inválido: ${errs.slice(0, 3).join('; ')}`, { reason: errs.join('; ') });
  return recPut(e, p, 'wfdef', key, def, { status: 'rascunho', auditAction: 'wf.def' });
}
export function setWorkflowStatus(e, p, key, to) {
  R(e, p, to === 'ativo' ? 'stu.decide' : 'stu.write'); const w = recMust(e, p, 'wfdef', key); const flow = { rascunho: ['ativo'], ativo: ['rascunho', 'arquivado'], arquivado: [] }; need((flow[w.status] ?? []).includes(to), 'CONFLICT', `transição inválida: ${w.status} → ${to}`);
  if (to === 'ativo') { R(e, p, 'stu.decide'); need(w.createdBy !== p.id && w.updatedBy !== p.id, 'SEPARATION_OF_DUTIES', 'quem escreveu o workflow não o ativa', { reason: 'separação de funções' }); need(validateWorkflow(w).length === 0, 'BAD_REQUEST', 'workflow inválido'); }
  return recPut(e, p, 'wfdef', key, strip(w), { status: to, auditAction: `wf.${to}` });
}
export const workflows = (e, p) => { R(e, p, 'stu.read'); return recList(e, p, 'wfdef'); };
const evalCond = (s, ctx) => { const L = typeof s.left === 'string' && s.left.startsWith('$') ? getPath(ctx, s.left.slice(1)) : s.left; const Rr = typeof s.right === 'string' && s.right.startsWith('$') ? getPath(ctx, s.right.slice(1)) : s.right; switch (s.op) { case 'exists': return L !== undefined && L !== null; case '==': return L === Rr; case '!=': return L !== Rr; case '>': return Number(L) > Number(Rr); case '<': return Number(L) < Number(Rr); case 'contains': return String(L ?? '').includes(String(Rr)); default: return false; } };
function execute(e, p, run, def) {
  let steps = 0; const log = run.log; const vars = run.vars; let at = run.pending ?? def.start; let state = 'executando';
  while (steps < 100) {
    steps += 1; const s = def.steps[at]; const ctx = { vars, trigger: run.trigger }; const entry = { step: at, type: s.type, at: nowIso() };
    if (s.type === 'end') { log.push({ ...entry, result: 'fim' }); state = 'concluido'; at = null; break; }
    if (s.type === 'approval') { log.push({ ...entry, result: 'aguardando aprovação humana' }); state = 'aguardando_aprovacao'; run.pending = at; return { state, pending: at }; }
    if (s.type === 'condition') { const r = evalCond(s, ctx); log.push({ ...entry, result: r ? 'verdadeiro' : 'falso' }); at = r ? s.then : s.else; continue; }
    const a = s.args ?? {}; if (s.handler === 'set') { vars[a.name] = render(a.value, ctx); log.push({ ...entry, result: `${a.name}=${String(vars[a.name]).slice(0, 80)}` }); } else if (s.handler === 'emit') { const r = emit(e.db, p.orgId, a.topic, { run: run.key, vars: Object.keys(vars) }, { source: 'workflow', now: e.now() }); log.push({ ...entry, result: r ? `evento ${a.topic}` : 'evento não emitido' }); } else if (s.handler === 'note') log.push({ ...entry, result: render(a.text ?? '', ctx).slice(0, 200) }); else log.push({ ...entry, result: JSON.stringify(a).slice(0, 200) });
    at = s.next;
  }
  if (state === 'executando') { state = 'falhou'; log.push({ step: at, at: nowIso(), result: 'limite de 100 passos excedido' }); }
  run.pending = null; return { state };
}
export function startRun(e, p, wfKey, { trigger = {}, test = false } = {}, { source = 'manual' } = {}) {
  R(e, p, 'stu.write'); const w = recMust(e, p, 'wfdef', wfKey); need(w.status === 'ativo' || test, 'CONFLICT', 'só workflows ativos executam (use test:true para testar um rascunho)'); const key = `run-${newId('r').slice(2, 12)}`.toLowerCase();
  const run = { key, workflow: wfKey, workflowVer: w.ver, source, test: !!test, trigger, vars: {}, log: [], pending: null, startedBy: p.id }; const r = execute(e, p, run, w);
  recPut(e, p, 'wfrun', key, { workflow: wfKey, workflowVer: w.ver, source, test: !!test, trigger, vars: run.vars, log: run.log, pending: run.pending, startedBy: p.id }, { status: r.state, auditAction: 'wf.run' }); return { key, state: r.state, pending: r.pending ?? null, log: run.log };
}
export function decideRun(e, p, runKey, approve) {
  R(e, p, 'stu.decide'); const r = recMust(e, p, 'wfrun', runKey); need(r.status === 'aguardando_aprovacao', 'CONFLICT', 'a execução não está aguardando aprovação'); need(r.startedBy !== p.id, 'SEPARATION_OF_DUTIES', 'quem iniciou a execução não a aprova', { reason: 'separação de funções' });
  const w = recMust(e, p, 'wfdef', r.workflow); const s = w.steps[r.pending]; need((p.roles ?? []).includes(s.approverRole ?? 'approver') || (p.roles ?? []).includes('owner'), 'FORBIDDEN', 'papel exigido pelo passo de aprovação ausente');
  const log = [...r.log, { step: r.pending, at: nowIso(), by: p.id, result: approve ? 'aprovado' : 'rejeitado' }]; if (!approve) return recPut(e, p, 'wfrun', runKey, { ...strip(r), log, pending: null }, { status: 'rejeitado', auditAction: 'wf.run.reject' });
  const run = { key: runKey, vars: { ...r.vars }, log, trigger: r.trigger, pending: s.next }; const out = execute(e, p, run, w); recPut(e, p, 'wfrun', runKey, { ...strip(r), vars: run.vars, log: run.log, pending: run.pending }, { status: out.state, auditAction: 'wf.run.approve' }); return { key: runKey, state: out.state, log: run.log };
}
export const runs = (e, p) => { R(e, p, 'stu.read'); return recList(e, p, 'wfrun', { limit: 100 }); };
// ================= Automation Studio =================
export function putAutomation(e, p, key, d) {
  R(e, p, 'stu.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const t = d.trigger ?? {}; const type = oneOf(t.type, ['evento', 'agenda', 'manual'], 'gatilho'); const trig = { type };
  if (type === 'evento') { trig.pattern = str(t.pattern, 'padrão do evento', { max: 80 }); need(/^[a-z0-9._*-]+$/.test(trig.pattern), 'BAD_REQUEST', 'padrão inválido'); } if (type === 'agenda') trig.everyMinutes = num(t.everyMinutes, 'intervalo (min)', { min: 5, max: 10080, int: true });
  const w = recMust(e, p, 'wfdef', str(d.workflow, 'workflow', { max: 48 })); void w; return recPut(e, p, 'auto', key, { name: str(d.name, 'nome', { max: 120 }), trigger: trig, workflow: d.workflow, lastRunAt: null, runs: 0 }, { status: 'inativa', auditAction: 'auto.def' });
}
export function setAutomation(e, p, key, on) {
  R(e, p, 'stu.decide'); const a = recMust(e, p, 'auto', key); if (on) { const w = recMust(e, p, 'wfdef', a.workflow); need(w.status === 'ativo', 'CONFLICT', 'o workflow precisa estar ativo'); need(a.createdBy !== p.id && a.updatedBy !== p.id, 'SEPARATION_OF_DUTIES', 'quem criou a automação não a ativa', { reason: 'separação de funções' }); }
  if (a.trigger.type === 'evento') recPut(e, p, 'evsub', `auto-${key}`.slice(0, 48), { pattern: a.trigger.pattern, consumer: `workflow:${a.workflow}` }, { status: on ? 'active' : 'inactive', auditAction: 'auto.sub' }); return recPut(e, p, 'auto', key, strip(a), { status: on ? 'ativa' : 'inativa', auditAction: `auto.${on ? 'on' : 'off'}` });
}
export function tick(e, p) {
  R(e, p, 'stu.write'); const now = e.now(); const out = []; for (const a of recList(e, p, 'auto', { status: 'ativa' }).filter((x) => x.trigger.type === 'agenda')) { const last = a.lastRunAt ? Date.parse(a.lastRunAt) : 0; if (now - last >= a.trigger.everyMinutes * 60000) { const r = startRun(e, svc(p.orgId), a.workflow, { trigger: { automation: a.key, schedule: true } }, { source: 'agenda' }); recPut(e, svc(p.orgId), 'auto', a.key, { ...strip(a), lastRunAt: new Date(now).toISOString(), runs: (a.runs ?? 0) + 1 }, { status: 'ativa' }); out.push({ automation: a.key, run: r.key, state: r.state }); } } return { started: out };
}
export function runAutomation(e, p, key) { R(e, p, 'stu.write'); const a = recMust(e, p, 'auto', key); need(a.status === 'ativa', 'NOT_ACTIVE', 'automação inativa'); need(a.trigger.type === 'manual', 'CONFLICT', 'só automações manuais podem ser executadas por aqui'); return startRun(e, p, a.workflow, { trigger: { automation: key, manual: true } }, { source: 'automacao' }); }
export const automations = (e, p) => { R(e, p, 'stu.read'); return recList(e, p, 'auto'); };
void uniq;

// Handlers do fluxo da EQUIPE (8 agentes, Documento 19). Cada passagem e validada FORA do modelo:
// contrato de 12 campos, coerencia com a tarefa, escrita restrita ao caminho do papel, segredos barrados antes de gravar,
// revisao independente em clone limpo e veredito final decidido por evidencias deterministicas.
import fs from 'node:fs';
import path from 'node:path';
import { sha256 } from '../db.js';
import { PROFILES } from '../profiles.js';
import { PACK } from './projectpack.js';
import { SKILLS } from './skills.js';
import { TaskError } from '../engine.js';
import { ToolDenied, git } from '../tools.js';
import { ensureCheckout, runHarness, criteriaFromState } from '../pipeline.js';
import { staticChecks, criteriaFromTests } from '../review.js';
import { scanText, scanTree } from '../../scripts/scan-secrets.mjs';

const memoryFor = (ctx, role) => ctx.db.prepare('SELECT kind, content FROM memory WHERE org_id=? AND project_id=? AND role=? ORDER BY id DESC LIMIT 5').all(ctx.session.org_id, ctx.session.project_id, role).reverse().map((m) => ({ kind: m.kind, content: m.content }));
const skillsFor = (role) => (PACK.skills[role] ?? []).map((n) => ({ name: n, state: SKILLS.find((s) => s.name === n)?.state ?? 'catalogada' }));
const latest = (ctx, key, kind) => { const a = ctx.latestArtifact(key, kind); return a ? JSON.parse(a.content) : null; };
const assignmentFor = (ctx, role) => (latest(ctx, 't-planejamento', 'assignments') ?? []).find((a) => a.role === role) ?? null;
const AUTHOR_KEYS = ['t-backend', 't-frontend', 't-infra'];
const ROLE_OF_KEY = { 't-backend': 'backend', 't-frontend': 'frontend', 't-infra': 'infra' };

// Uma "volta" do agente: monta o contexto autorizado, chama o modelo e valida a passagem contra a tarefa real.
async function turn(ctx, role, input, schemaKey) {
  const profile = PROFILES[role];
  const out = await ctx.model(role, { ...input, memory: memoryFor(ctx, role), skills: skillsFor(role) }, { schemaKey });
  ctx.checkCancel();
  const h = out.handoff; const bad = [];
  if (h.task_id !== ctx.task.id) bad.push('task_id');
  if (h.responsible !== profile.agentId) bad.push('responsible');
  if (h.project_env !== ctx.session.target_env) bad.push('project_env');
  if (bad.length) throw new TaskError('HANDOFF_INVALID', 'A passagem do agente e inconsistente com a tarefa atribuida.', { retryable: true, detail: bad.join(',') });
  return out;
}

function record(ctx, role, out) {
  const profile = PROFILES[role];
  ctx.putArtifact('handoff', `${ctx.task.key}.handoff.json`, out.handoff);
  ctx.db.prepare('INSERT OR REPLACE INTO memory(org_id,project_id,role,kind,content,task_id,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(ctx.session.org_id, ctx.session.project_id, role, 'handoff', `${ctx.task.key}: ${out.handoff.results}`.slice(0, 600), ctx.task.id, new Date().toISOString());
  for (const p of out.handoff.pending ?? []) ctx.state.add('pending', `[${role}] ${p}`, 'open', profile.agentId);
  return { producedBy: profile.agentId };
}

const canWrite = (profile, p) => (profile.writable ?? []).some((re) => new RegExp(re).test(p));
const roleOfFile = (p) => (/^src\/(ui|web)\//.test(p) || /^test\/ui/.test(p) ? 'frontend' : /^(deploy|config)\//.test(p) ? 'infra' : 'backend');

async function writeChange(ctx, role, out, { runTests }) {
  const profile = PROFILES[role]; const tools = ctx.tools();
  const base = await ensureCheckout(ctx);
  const gen = ctx.reopenCount() + 1; const trailer = `TDC-Task: ${ctx.task.id} gen:${gen}`;
  // validacoes ANTES de qualquer efeito colateral
  if (out.files.length > ctx.limits.maxFilesPerChange) throw new ToolDenied('fs_write', 'TOO_MANY_FILES');
  for (const f of out.files) {
    if (!canWrite(profile, f.path)) throw new ToolDenied('fs_write', 'PATH_NOT_WRITABLE_FOR_ROLE');
    if (scanText(f.content).length) throw new TaskError('SECRET_IN_OUTPUT', 'A saida do agente continha indicio de segredo e nao foi gravada.', { retryable: false, detail: f.path });
    if (f.path.endsWith('.json')) { try { JSON.parse(f.content); } catch { throw new TaskError('INVALID_JSON_OUTPUT', 'Arquivo JSON invalido na saida do agente.', { retryable: true, detail: f.path }); } }
  }
  for (const f of out.files) await tools.fs_write(f.path, f.content);
  await ctx.hook(`team:${role}:files_written`);
  let tests = null;
  if (runTests) {
    tests = await tools.run_tests();
    ctx.putArtifact('test-report', 'test-report.json', { ok: tests.ok, tests: tests.tests.map(({ name, pass }) => ({ name, pass })) });
    if (!tests.ok) {
      ctx.putArtifact('failure-note', 'failure-note.json', { gen, summary: `testes falharam: ${tests.tests.filter((t) => !t.pass).map((t) => t.name).join('; ') || tests.stderr.slice(0, 300)}` });
      throw new TaskError('TESTS_FAILED', 'Os testes do checkout falharam. Nova tentativa com o relato da falha, se houver saldo.', { retryable: true });
    }
  }
  const commit = await tools.git_commit(out.commit_message, trailer);
  await ctx.hook(`team:${role}:committed`);
  for (const f of out.files) ctx.putArtifact('source', f.path, f.content);
  ctx.putArtifact('commit', 'commit.json', { commit, base, gen, role, files: out.files.map((f) => f.path) });
  return { commit, tests };
}

async function resumeIfCommitted(ctx, role) {
  const dir = ctx.ws.checkout;
  if (!fs.existsSync(path.join(dir, '.git'))) return false;
  const trailer = `TDC-Task: ${ctx.task.id} gen:${ctx.reopenCount() + 1}`;
  const found = (await git(dir, ['log', '--format=%H', '--fixed-strings', `--grep=${trailer}`, '-n', '1'])).stdout.trim();
  if (!found) return false;
  const names = (await git(dir, ['show', '--name-only', '--format=', found])).stdout.trim().split('\n').filter(Boolean);
  for (const n of names) ctx.putArtifact('source', n, (await git(dir, ['show', `${found}:${n}`])).stdout);
  const base = (await git(dir, ['rev-list', '--max-parents=0', 'HEAD'])).stdout.trim().split('\n')[0];
  ctx.putArtifact('commit', 'commit.json', { commit: found, base, gen: ctx.reopenCount() + 1, role, files: names });
  return true;
}

// Falhas devolvidas pelo Supervisor (achados de Seguranca/QA para este papel) ou nota da tentativa anterior.
function previousFailure(ctx, role) {
  const notes = [];
  for (const k of ['t-seguranca', 't-qa']) {
    const r = latest(ctx, k, 'review');
    if (r && r.final_verdict !== 'approve') for (const f of r.findings) if (f.owner_role === role && ['blocker', 'major'].includes(f.severity)) notes.push(f.text);
  }
  const fn = latest(ctx, `t-${role}`, 'failure-note'); if (fn) notes.push(fn.summary);
  return notes.length ? notes.join(' | ').slice(0, 1200) : undefined;
}

export const teamHandlers = {
  async 't-planejamento'(ctx) {
    const item = JSON.parse(ctx.session.backlog_item);
    const out = await turn(ctx, 'supervisor', { backlog_item: item, as_is: item.as_is ?? 'nao_verificado' }, 'team_plan');
    const need = ['briefing_requisitos', 'arquitetura', 'backend', 'frontend', 'infra', 'seguranca', 'qa'];
    const have = new Set(out.assignments.map((a) => a.role));
    const miss = need.filter((r) => !have.has(r));
    if (miss.length) throw new TaskError('PLAN_INCOMPLETE', `O plano nao atribui: ${miss.join(', ')}.`, { retryable: true });
    for (const a of out.assignments) for (const sk of a.skills) if (!(PACK.skills[a.role] ?? []).includes(sk)) throw new TaskError('SKILL_NOT_SELECTED', 'O plano pede uma skill nao selecionada para este projeto e papel.', { retryable: true, detail: `${a.role}:${sk}` });
    ctx.putArtifact('assignments', 'assignments.json', out.assignments);
    for (const t of [...out.blockers, ...out.decisions_needed]) ctx.state.add('pending', `[supervisor] ${t}`, 'open', PROFILES.supervisor.agentId);
    return record(ctx, 'supervisor', out);
  },

  async 't-requisitos'(ctx) {
    const out = await turn(ctx, 'briefing_requisitos', { assignment: assignmentFor(ctx, 'briefing_requisitos'), backlog_item: JSON.parse(ctx.session.backlog_item), sources: PACK.references }, 'team_requirements');
    const ids = out.items.flatMap((i) => i.acceptance.map((a) => a.id));
    if (new Set(ids).size !== ids.length) throw new TaskError('DUPLICATE_ACCEPTANCE_ID', 'Criterios de aceite com IDs duplicados.', { retryable: true });
    const src = PROFILES.briefing_requisitos.agentId;
    for (const it of out.items) {
      ctx.state.add('requirement', `${it.id} ${it.title}`, 'registered', src, it.id);
      for (const a of it.acceptance) ctx.state.add('criterion', a.text, 'proposed', src, `${a.id}|${it.id}`);
    }
    ctx.putArtifact('requirements', 'requirements.json', out.items);
    return record(ctx, 'briefing_requisitos', out);
  },

  async 't-arquitetura'(ctx) {
    const items = ctx.state.list();
    const out = await turn(ctx, 'arquitetura', { assignment: assignmentFor(ctx, 'arquitetura'), requirements: { items: latest(ctx, 't-requisitos', 'requirements'), criteria: criteriaFromState(items) } }, 'team_architecture');
    ctx.putArtifact('architecture', 'architecture.json', { contracts: out.contracts, reuse: out.reuse, risks: out.risks, decisions: out.decisions });
    out.decisions.forEach((d) => ctx.state.add('decision', d, 'proposed', PROFILES.arquitetura.agentId));
    return record(ctx, 'arquitetura', out);
  },

  async 't-backend'(ctx) { return codeTask(ctx, 'backend'); },
  async 't-frontend'(ctx) { return codeTask(ctx, 'frontend'); },

  async 't-infra'(ctx) {
    if (await resumeIfCommitted(ctx, 'infra')) { return { producedBy: PROFILES.infra.agentId }; }
    const out = await turn(ctx, 'infra', { assignment: assignmentFor(ctx, 'infra'), architecture: latest(ctx, 't-arquitetura', 'architecture'), changes: await changedFiles(ctx), previous_failure: previousFailure(ctx, 'infra') }, 'team_infra');
    await writeChange(ctx, 'infra', out, { runTests: false });
    ctx.putArtifact('runbook', 'runbook.txt', out.runbook);
    return record(ctx, 'infra', out);
  },

  async 't-seguranca'(ctx) { return reviewTask(ctx, 'seguranca'); },
  async 't-qa'(ctx) { return reviewTask(ctx, 'qa'); },

  async 't-homologacao'(ctx) {
    const dir = ctx.ws.checkout;
    const head = (await git(dir, ['rev-parse', 'HEAD'])).stdout.trim();
    const reviews = Object.fromEntries(['t-seguranca', 't-qa'].map((k) => [k, latest(ctx, k, 'review')]));
    const ok = Object.values(reviews).every((r) => r && r.final_verdict === 'approve' && r.commit === head);
    const out = await turn(ctx, 'supervisor', { backlog_item: JSON.parse(ctx.session.backlog_item), reviews: Object.fromEntries(Object.entries(reviews).map(([k, r]) => [k, r ? { verdict: r.final_verdict, commit: r.commit, findings: r.findings.length } : null])), head }, 'team_homologation');
    if (!ok || out.decision !== 'approve') throw new TaskError('HOMOLOGATION_NOT_APPROVED', 'A homologacao nao foi aprovada: faltam revisoes aprovadas sobre o mesmo commit.', { retryable: false });
    ctx.putArtifact('homologation', 'homologation.json', { head, decision: out.decision, summary: out.summary });
    return record(ctx, 'supervisor', out);
  },

  async 't-entrega'(ctx) {
    const dir = ctx.ws.checkout;
    const head = (await git(dir, ['rev-parse', 'HEAD'])).stdout.trim();
    const reviews = ['t-seguranca', 't-qa'].map((k) => ({ k, r: latest(ctx, k, 'review'), task: ctx.sibling(k) }));
    if (reviews.some(({ r }) => !r || r.final_verdict !== 'approve' || r.commit !== head)) throw new TaskError('REVIEW_STALE', 'As revisoes aprovadas nao correspondem ao commit a entregar.');
    const authors = AUTHOR_KEYS.map((k) => ctx.sibling(k).produced_by);
    if (reviews.some(({ task }) => authors.includes(task.produced_by))) throw new TaskError('SELF_REVIEW_FORBIDDEN', 'Entrega sem revisao independente.');
    const env = ctx.session.target_env; const key = `deliv:${ctx.session.id}:${head}:${env}`;
    if (ctx.deliveryExists(key)) return { producedBy: 'sistema-entrega' };
    ctx.checkCancel();
    let evidence = { skipped: 'o codigo entregue nao possui funcao de promocao a ambiente; entrega registra somente a versao' };
    if (fs.existsSync(path.join(dir, 'src/transfer.js'))) {
      const h = await runHarness(ctx, [dir, path.join(ctx.ws.destination, 'store.json'), env, key, ctx.session.org_id], ctx.limits.testTimeoutMs);
      if (h.code !== 0) throw new TaskError('DELIVERY_FAILED', 'A aplicacao no ambiente de destino falhou.', { retryable: true, detail: h.err });
      evidence = JSON.parse(h.out);
      await ctx.hook('team:entrega:applied');
      if (!evidence.checks.every((c) => c.pass)) throw new TaskError('DELIVERY_VERIFICATION_FAILED', 'A verificacao do destino falhou; nada foi marcado como entregue.', { retryable: false, detail: JSON.stringify(evidence.checks) });
    }
    const approvals = ctx.db.prepare('SELECT t.key,a.decision,a.actor,a.synthetic FROM approvals a JOIN tasks t ON t.id=a.task_id WHERE t.session_id=? ORDER BY a.id').all(ctx.session.id);
    const sources = ctx.db.prepare("SELECT a.name,a.sha256 FROM artifacts a JOIN tasks t ON t.id=a.task_id WHERE t.session_id=? AND a.kind='source' ORDER BY a.name").all(ctx.session.id);
    const manifest = {
      deliveryKey: key, sessionId: ctx.session.id, flow: 'team', targetEnvironment: env, commit: head,
      files: sources.map((f) => ({ path: f.name, sha256: f.sha256 })),
      authors: Object.fromEntries(AUTHOR_KEYS.map((k) => [ROLE_OF_KEY[k], ctx.sibling(k).produced_by])),
      reviewers: Object.fromEntries(reviews.map(({ k, task }) => [k, task.produced_by])),
      approvals: approvals.map((a) => ({ gate: a.key, decision: a.decision, actor: a.actor, syntheticTestActor: Boolean(a.synthetic) })),
      provider: { name: ctx.session.provider_name, kind: ctx.session.provider_kind, realModelCall: ctx.session.provider_kind === 'real' },
      destinationEvidence: evidence,
    };
    const text = JSON.stringify(manifest, null, 2);
    ctx.putArtifact('manifest', 'manifest.json', text);
    ctx.putArtifact('destination-evidence', 'destination-evidence.json', evidence);
    ctx.recordDelivery(key, sha256(text));
    return { producedBy: 'sistema-entrega' };
  },
};

async function changedFiles(ctx) {
  const dir = ctx.ws.checkout; const base = (await git(dir, ['rev-list', '--max-parents=0', 'HEAD'])).stdout.trim().split('\n')[0];
  return (await git(dir, ['diff', '--name-status', base, 'HEAD'])).stdout.trim().split('\n').filter(Boolean);
}

async function codeTask(ctx, role) {
  await ensureCheckout(ctx);
  if (await resumeIfCommitted(ctx, role)) return { producedBy: PROFILES[role].agentId };
  const items = ctx.state.list();
  const out = await turn(ctx, role, { assignment: assignmentFor(ctx, role), requirements: { items: latest(ctx, 't-requisitos', 'requirements'), criteria: criteriaFromState(items) }, architecture: latest(ctx, 't-arquitetura', 'architecture'), previous_failure: previousFailure(ctx, role) }, 'team_code');
  await writeChange(ctx, role, out, { runTests: true });
  return record(ctx, role, out);
}

async function reviewTask(ctx, role) {
  const profile = PROFILES[role];
  const authors = AUTHOR_KEYS.map((k) => ctx.sibling(k).produced_by);
  if (authors.some((a) => !a)) throw new TaskError('NO_IMPLEMENTATION', 'Nao ha implementacao concluida para revisar.');
  if (authors.includes(profile.agentId)) throw new TaskError('SELF_REVIEW_FORBIDDEN', 'Um profissional nao pode revisar o proprio trabalho.');
  const dir = ctx.ws.checkout;
  const head = (await git(dir, ['rev-parse', 'HEAD'])).stdout.trim();
  const base = (await git(dir, ['rev-list', '--max-parents=0', 'HEAD'])).stdout.trim().split('\n')[0];

  // clone limpo no commit entregue (o revisor nao reutiliza o diretorio de trabalho dos autores)
  const rdir = `${ctx.ws.review}-${role}`; const tmp = path.join(ctx.ws.tmp, `review-${role}`);
  fs.rmSync(rdir, { recursive: true, force: true }); fs.rmSync(tmp, { recursive: true, force: true });
  if ((await git(ctx.ws.root, ['clone', '-q', '--no-hardlinks', dir, rdir])).code !== 0) throw new Error('clone do checkout falhou');
  if ((await git(rdir, ['checkout', '-q', head])).code !== 0) throw new Error('checkout do commit falhou');
  const tools = ctx.tools({ root: rdir, tmp });
  const tests = await tools.run_tests();
  const items = ctx.state.list(); const criteria = criteriaFromState(items);
  const files = (await git(rdir, ['diff', '--name-status', base, head])).stdout.trim().split('\n').filter(Boolean);

  // controles deterministicos
  const det = []; // {text, owner_role}
  for (const s of staticChecks(rdir).filter((x) => !x.pass)) det.push({ text: s.text, owner_role: roleOfFile(s.file) });
  for (const f of scanTree(rdir)) det.push({ text: `indicio de segredo (${f.type}) em ${f.where}`, owner_role: roleOfFile(f.where) });
  if (role === 'seguranca') { // auditoria de menor privilegio: cada commit so tocou caminhos do papel que o fez
    const log = (await git(rdir, ['log', '--format=%H%x09%B%x1e', `${base}..${head}`])).stdout.split('\x1e').map((x) => x.trim()).filter(Boolean);
    for (const entry of log) {
      const [sha, ...msg] = entry.split('\t'); const m = /TDC-Task: \S+:t-(\w+) gen:\d+/.exec(msg.join('\t'));
      const authorRole = m?.[1]; if (!authorRole || !PROFILES[authorRole]) continue;
      const touched = (await git(rdir, ['show', '--name-only', '--format=', sha])).stdout.trim().split('\n').filter(Boolean);
      for (const f of touched) if (!canWrite(PROFILES[authorRole], f)) det.push({ text: `commit ${sha.slice(0, 8)} do papel ${authorRole} alterou ${f}, fora do caminho permitido`, owner_role: authorRole });
    }
  }
  const derived = criteriaFromTests(criteria, tests.tests);
  const failedCriteria = derived.filter((r) => r.result !== 'pass');
  if (role === 'qa') for (const r of failedCriteria) det.push({ text: `${r.criterion_id}: ${r.result} (${r.evidence})`, owner_role: tests.tests.some((t) => t.name.startsWith(`${r.criterion_id}:`) && /^ui-/.test(t.file)) ? 'frontend' : 'backend' });
  if (!tests.ok) det.push({ text: 'a suite de testes nao passou no commit entregue', owner_role: 'backend' });

  const model = await turn(ctx, role, {
    assignment: assignmentFor(ctx, role), requirements: { items: latest(ctx, 't-requisitos', 'requirements') }, criteria, files,
    test_results: { ok: tests.ok, tests: tests.tests }, static_checks: det.map((d) => ({ pass: false, text: d.text, owner_role: d.owner_role })),
  }, 'team_review');

  const findings = [...model.findings];
  for (const d of det) if (!findings.some((f) => f.text === d.text)) findings.push({ severity: 'blocker', text: d.text, owner_role: d.owner_role });
  const deterministicOk = det.length === 0 && tests.ok;
  if (model.verdict === 'approve' && !deterministicOk) findings.push({ severity: 'major', text: 'O veredito do modelo divergiu das evidencias deterministicas e foi ignorado.', owner_role: 'backend' });
  const final = deterministicOk && model.verdict === 'approve' && !findings.some((f) => f.severity === 'blocker') ? 'approve' : 'changes_requested';

  ctx.putArtifact('review', 'review.json', {
    final_verdict: final, model_verdict: model.verdict, commit: head, base, role, findings, matrix: model.matrix, criteria_results: derived,
    tests: { ok: tests.ok, passed: tests.tests.filter((t) => t.pass).length, failed: tests.tests.filter((t) => !t.pass).length },
    independence: { authors, reviewer: profile.agentId, clean_clone: true },
  });
  record(ctx, role, model);
  if (final !== 'approve') throw new TaskError('REVIEW_CHANGES_REQUESTED', `A revisao independente (${role}) pediu alteracoes (${findings.length} achado(s)).`, { retryable: false });
  if (role === 'qa') for (const it of items.filter((i) => i.kind === 'criterion')) ctx.state.setStatus(it.id, 'verified', profile.agentId);
  return { producedBy: profile.agentId };
}

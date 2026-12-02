// Handlers do pipeline: briefing -> criterios -> proposta -> implementacao (checkout isolado)
// -> revisao independente -> (gates humanos) -> entrega ao ambiente escolhido.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { sha256 } from './db.js';
import { PROFILES } from './profiles.js';
import { TaskError } from './engine.js';
import { ToolDenied, git } from './tools.js';
import { staticChecks, criteriaFromTests } from './review.js';

const AGENT = (role) => PROFILES[role].agentId;

async function runToolRequest(tools, tr) {
  const a = tr.args ?? {};
  const str = (v) => { if (typeof v !== 'string') throw new ToolDenied(tr.tool, 'INVALID_ARGUMENT'); return v; };
  if (tr.tool === 'fs_read') return tools.fs_read(str(a.path));
  if (tr.tool === 'run_tests') return tools.run_tests();
  throw new ToolDenied(tr.tool, 'TOOL_NOT_ALLOWED_AS_REQUEST');
}

export function criteriaFromState(items) {
  return items.filter((i) => i.kind === 'criterion').map((i) => {
    const [id, requirement_id] = (i.ref ?? '').split('|');
    return { id, requirement_id, text: i.text };
  });
}
const textsOf = (items, kind) => items.filter((i) => i.kind === kind).map((i) => i.text);

export async function ensureCheckout(ctx) {
  const dir = ctx.ws.checkout;
  if (!fs.existsSync(dir)) fs.cpSync(ctx.skeletonDir, dir, { recursive: true });
  if (!fs.existsSync(path.join(dir, '.git'))) await git(dir, ['init', '-q', '-b', 'main']);
  if ((await git(dir, ['rev-parse', '--verify', 'HEAD'])).code !== 0) {
    await git(dir, ['add', '-A']);
    const r = await git(dir, ['-c', 'user.name=tdc-pilot', '-c', 'user.email=pilot@tdc.invalid', 'commit', '-q', '-m', 'chore: esqueleto sintetico (base do piloto)']);
    if (r.code !== 0) throw new Error(`commit base falhou: ${r.stderr}`);
  }
  return (await git(dir, ['rev-list', '--max-parents=0', 'HEAD'])).stdout.trim().split('\n')[0];
}

export function runHarness(ctx, args, timeoutMs) {
  return new Promise((resolve) => {
    fs.mkdirSync(ctx.ws.destination, { recursive: true });
    const child = spawn(process.execPath, [
      '--permission', `--allow-fs-read=${ctx.ws.checkout}`, `--allow-fs-read=${path.dirname(ctx.harnessPath)}`,
      `--allow-fs-read=${ctx.ws.destination}`, `--allow-fs-write=${ctx.ws.destination}`,
      '--disable-warning=ExperimentalWarning', ctx.harnessPath, ...args,
    ], { cwd: ctx.ws.checkout, env: { PATH: process.env.PATH, NODE_NO_WARNINGS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let err = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
  });
}

export const handlers = {
  // ---- 1. Analista de Requisitos ----
  async requisitos(ctx) {
    const attachments = ctx.db.prepare('SELECT name,mime,content FROM attachments WHERE session_id=? ORDER BY rowid').all(ctx.session.id);
    const out = await ctx.model('analista_requisitos', { briefing: ctx.session.briefing, attachments });
    ctx.checkCancel();
    const src = `agent:${PROFILES.analista_requisitos.registryId}`;
    out.facts.forEach((t) => ctx.state.add('fact', t, 'registered', src));
    out.requirements.forEach((r) => ctx.state.add('requirement', r.text, 'registered', src, r.id));
    out.constraints.forEach((t) => ctx.state.add('constraint', t, 'registered', src));
    // Decisoes declaradas no briefing NAO viram "aprovadas" aqui: so uma pessoa aprova.
    out.decisions.forEach((t) => ctx.state.add('decision', t, 'declared_in_briefing', src));
    out.pendencies.forEach((t) => ctx.state.add('pending', t, 'open', src));
    out.acceptance_criteria.forEach((c) => ctx.state.add('criterion', c.text, 'proposed', src, `${c.id}|${c.requirement_id}`));
    ctx.putArtifact('requirements', 'requirements.json', out);
    return { producedBy: AGENT('analista_requisitos') };
  },

  // ---- 2. Arquiteto ----
  async proposta(ctx) {
    const items = ctx.state.list();
    const out = await ctx.model('arquiteto', {
      requirements: items.filter((i) => i.kind === 'requirement').map((i) => ({ id: i.ref, text: i.text })),
      criteria: criteriaFromState(items),
      constraints: textsOf(items, 'constraint'),
      decisions: items.filter((i) => i.kind === 'decision').map((i) => ({ text: i.text, status: i.status })),
      pendencies: textsOf(items, 'pending'),
    });
    ctx.checkCancel();
    ctx.putArtifact('proposal', 'proposal.json', out);
    ctx.putArtifact('adr', 'ADR.md', `# Proposta tecnica (PROPOSTA ate aprovacao humana)\n\n${out.summary}\n\n## Arquivos\n${out.files.map((f) => `- ${f.path}: ${f.purpose}`).join('\n')}\n\n## Riscos\n${out.risks.map((r) => `- ${r}`).join('\n')}\n\n## Decisoes propostas\n${out.decisions_proposed.map((d) => `- ${d}`).join('\n')}\n`);
    out.decisions_proposed.forEach((d) => ctx.state.add('decision', d, 'proposed', `agent:${PROFILES.arquiteto.registryId}`));
    return { producedBy: AGENT('arquiteto') };
  },

  // ---- 4. Implementador (checkout isolado) ----
  async implementacao(ctx) {
    const base = await ensureCheckout(ctx);
    const tools = ctx.tools();
    const profile = PROFILES.implementador;
    const gen = ctx.reopenCount() + 1;
    const trailer = `TDC-Task: ${ctx.task.id} gen:${gen}`;

    // Retomada apos interrupcao: se o commit desta tarefa/geracao ja existe, nao reescreve nem recomita.
    const found = (await git(ctx.ws.checkout, ['log', '--format=%H', '--fixed-strings', `--grep=${trailer}`, '-n', '1'])).stdout.trim();
    let commit = found;
    let tests;
    if (!commit) {
      const items = ctx.state.list();
      const proposal = JSON.parse(ctx.latestArtifact('proposta', 'proposal').content);
      const failure = ctx.latestArtifact('implementacao', 'failure-note') ?? null;
      const review = ctx.latestArtifact('revisao', 'review');
      const prev = [];
      if (failure && gen === (JSON.parse(failure.content).gen ?? gen)) prev.push(JSON.parse(failure.content).summary);
      if (review) { const r = JSON.parse(review.content); if (r.final_verdict !== 'approve') prev.push(`revisao: ${r.findings.map((f) => f.text).join('; ')}`); }

      const out = await ctx.model('implementador', {
        approved_proposal: proposal,
        criteria: criteriaFromState(items),
        constraints: textsOf(items, 'constraint'),
        ...(prev.length ? { previous_failure: prev.join(' | ') } : {}),
      });

      // Validacoes ANTES de qualquer efeito colateral.
      const allowedPaths = new Set(proposal.files.map((f) => f.path));
      if (out.files.length > ctx.limits.maxFilesPerChange) throw new ToolDenied('fs_write', 'TOO_MANY_FILES');
      for (const f of out.files) if (!allowedPaths.has(f.path)) throw new ToolDenied('fs_write', 'OUTSIDE_APPROVED_PLAN');
      for (const tr of out.tool_requests ?? []) if (!profile.tools.includes(tr.tool) || typeof tools[tr.tool] !== 'function') throw new ToolDenied(tr.tool, 'TOOL_NOT_GRANTED');

      // Pedidos extras de ferramenta: so as concedidas, com argumentos validados no servidor; negacao registra auditoria.
      for (const tr of out.tool_requests ?? []) await runToolRequest(tools, tr);

      for (const f of out.files) await tools.fs_write(f.path, f.content);
      await ctx.hook('implementacao:files_written');

      tests = await tools.run_tests();
      ctx.putArtifact('test-report', 'test-report.json', { ok: tests.ok, tests: tests.tests.map(({ name, pass }) => ({ name, pass })) });
      if (!tests.ok) {
        const failed = tests.tests.filter((t) => !t.pass).map((t) => t.name);
        ctx.putArtifact('failure-note', 'failure-note.json', { gen, summary: `testes falharam: ${failed.join('; ') || tests.stderr.slice(0, 300)}` });
        throw new TaskError('TESTS_FAILED', 'Os testes do checkout falharam. Nova tentativa com o relato da falha, se houver saldo.', { retryable: true, detail: failed.join('; ') });
      }
      commit = await tools.git_commit(out.commit_message, trailer);
      await ctx.hook('implementacao:committed');
      for (const f of out.files) ctx.putArtifact('source', f.path, f.content);
    } else {
      // Retomada: reconstitui os artefatos a partir do commit ja existente (idempotente por hash).
      tests = await tools.run_tests();
      ctx.putArtifact('test-report', 'test-report.json', { ok: tests.ok, tests: tests.tests.map(({ name, pass }) => ({ name, pass })) });
      if (!tests.ok) throw new TaskError('TESTS_FAILED', 'Os testes do commit retomado falharam.', { retryable: false });
      const names = (await git(ctx.ws.checkout, ['diff', '--name-only', base, commit])).stdout.trim().split('\n').filter(Boolean);
      for (const n of names) ctx.putArtifact('source', n, (await git(ctx.ws.checkout, ['show', `${commit}:${n}`])).stdout);
    }
    ctx.putArtifact('commit', 'commit.json', { commit, base, gen });
    return { producedBy: AGENT('implementador') };
  },

  // ---- 5. Revisor/QA independente ----
  async revisao(ctx) {
    const impl = ctx.sibling('implementacao');
    const reviewerId = AGENT('revisor');
    if (!impl.produced_by) throw new TaskError('NO_IMPLEMENTATION', 'Nao ha implementacao concluida para revisar.');
    if (impl.produced_by === reviewerId) throw new TaskError('SELF_REVIEW_FORBIDDEN', 'Um profissional nao pode revisar a propria entrega.');
    const { commit, base } = JSON.parse(ctx.latestArtifact('implementacao', 'commit').content);

    // Clone limpo no commit entregue: o revisor nao reutiliza o diretorio de trabalho do autor.
    fs.rmSync(ctx.ws.review, { recursive: true, force: true });
    fs.rmSync(path.join(ctx.ws.tmp, 'review'), { recursive: true, force: true });
    if ((await git(ctx.ws.root, ['clone', '-q', '--no-hardlinks', ctx.ws.checkout, ctx.ws.review])).code !== 0) throw new Error('clone do checkout falhou');
    if ((await git(ctx.ws.review, ['checkout', '-q', commit])).code !== 0) throw new Error('checkout do commit falhou');

    const rtools = ctx.tools({ root: ctx.ws.review, tmp: path.join(ctx.ws.tmp, 'review') });
    const tests = await rtools.run_tests();
    const statics = staticChecks(ctx.ws.review);
    const items = ctx.state.list();
    const criteria = criteriaFromState(items);
    const files = (await git(ctx.ws.review, ['diff', '--name-status', base, commit])).stdout.trim().split('\n').filter(Boolean);

    const model = await ctx.model('revisor', {
      requirements: items.filter((i) => i.kind === 'requirement').map((i) => ({ id: i.ref, text: i.text })),
      criteria, files,
      test_results: { ok: tests.ok, tests: tests.tests },
      static_checks: statics.filter((s) => !s.pass).map((s) => ({ id: s.id, pass: false, text: s.text })),
    });

    // Veredito FINAL = evidencias deterministicas. O modelo nao pode aprovar contra os fatos.
    const derived = criteriaFromTests(criteria, tests.tests);
    const findings = [...model.findings];
    for (const s of statics.filter((x) => !x.pass)) if (!findings.some((f) => f.text === s.text)) findings.push({ severity: 'blocker', text: s.text });
    for (const r of derived.filter((x) => x.result !== 'pass')) findings.push({ severity: 'blocker', text: `${r.criterion_id}: ${r.result} (${r.evidence})` });
    if (!tests.ok) findings.push({ severity: 'blocker', text: 'a suite de testes nao passou no commit entregue' });
    const deterministicOk = tests.ok && derived.every((r) => r.result === 'pass') && statics.every((s) => s.pass);
    if (model.verdict === 'approve' && !deterministicOk) findings.push({ severity: 'major', text: 'O veredito do modelo divergiu das evidencias deterministicas e foi ignorado.' });
    const final = deterministicOk && model.verdict === 'approve' && !findings.some((f) => f.severity === 'blocker') ? 'approve' : 'changes_requested';

    ctx.putArtifact('review', 'review.json', {
      final_verdict: final, model_verdict: model.verdict, commit, base, criteria_results: derived, findings,
      tests: { ok: tests.ok, passed: tests.tests.filter((t) => t.pass).length, failed: tests.tests.filter((t) => !t.pass).length },
      static_failed: statics.filter((s) => !s.pass).length,
      independence: { implementer: impl.produced_by, reviewer: reviewerId, clean_clone: true },
    });
    if (final !== 'approve') throw new TaskError('REVIEW_CHANGES_REQUESTED', `A revisao independente pediu alteracoes (${findings.length} achado(s)).`, { retryable: false });
    for (const it of items.filter((i) => i.kind === 'criterion')) ctx.state.setStatus(it.id, 'verified', reviewerId);
    return { producedBy: reviewerId };
  },

  // ---- 7. Entrega ao ambiente escolhido (executor deterministico, nao e agente) ----
  async entrega(ctx) {
    const impl = ctx.sibling('implementacao'); const rev = ctx.sibling('revisao');
    const { commit } = JSON.parse(ctx.latestArtifact('implementacao', 'commit').content);
    const review = JSON.parse(ctx.latestArtifact('revisao', 'review').content);
    if (review.final_verdict !== 'approve' || review.commit !== commit) throw new TaskError('REVIEW_STALE', 'A revisao aprovada nao corresponde ao commit a entregar.');
    if (!impl.produced_by || impl.produced_by === rev.produced_by) throw new TaskError('SELF_REVIEW_FORBIDDEN', 'Entrega sem revisao independente.');

    const env = ctx.session.target_env;
    const key = `deliv:${ctx.session.id}:${commit}:${env}`;
    if (ctx.deliveryExists(key)) return { producedBy: 'sistema-entrega' }; // mesma entrega: nada a reaplicar

    ctx.checkCancel();
    const storeFile = path.join(ctx.ws.destination, 'store.json');
    const h = await runHarness(ctx, [ctx.ws.checkout, storeFile, env, key, ctx.session.org_id], ctx.limits.testTimeoutMs);
    if (h.code !== 0) throw new TaskError('DELIVERY_FAILED', 'A aplicacao no ambiente de destino falhou.', { retryable: true, detail: h.err });
    const evidence = JSON.parse(h.out);
    await ctx.hook('entrega:applied');
    if (!evidence.checks.every((c) => c.pass)) throw new TaskError('DELIVERY_VERIFICATION_FAILED', 'A verificacao do destino falhou; nada foi marcado como entregue.', { retryable: false, detail: JSON.stringify(evidence.checks) });

    const db = ctx.db;
    const files = db.prepare("SELECT name,sha256 FROM artifacts WHERE task_id=? AND kind='source' ORDER BY name").all(impl.id);
    const approvals = db.prepare("SELECT t.key,a.decision,a.actor,a.synthetic FROM approvals a JOIN tasks t ON t.id=a.task_id WHERE t.session_id=? ORDER BY a.id").all(ctx.session.id);
    const manifest = {
      deliveryKey: key, sessionId: ctx.session.id, targetEnvironment: env, commit,
      files: files.map((f) => ({ path: f.name, sha256: f.sha256 })),
      review: { verdict: review.final_verdict, implementer: review.independence.implementer, reviewer: review.independence.reviewer, tests: review.tests },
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

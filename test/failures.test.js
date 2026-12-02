import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeEnv, startSession, drive, taskStatus, OWNER_A, MEMBER_A } from './helpers.js';
import { boardProjection } from '../src/state.js';
import { SimulatedProvider } from '../src/provider.js';
import { SCRIPTS } from '../src/simulated/scripts.js';
import { PROFILES } from '../src/profiles.js';

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const ready = (opts) => { const e = makeEnv(opts); e.engine.grantPilot(OWNER_A, { orgId: 'org-a', projects: ['PRJ-A'] }); return e; };
const T = (engine, sid, key) => engine.getTask(`${sid}:${key}`);
const calls = (db, sid) => db.prepare('SELECT pc.outcome,pc.error_code FROM provider_calls pc JOIN tasks t ON t.id=pc.task_id WHERE t.session_id=? ORDER BY pc.id').all(sid);

test('falha do provedor: aparece no painel, tenta de novo e se recupera', async () => {
  const { engine, db, provider } = ready();
  provider.addFault({ role: 'arquiteto', type: 'error', times: 1 });
  const { sessionId } = startSession(engine);
  await engine.runUntilIdle();
  const t = T(engine, sessionId, 'proposta');
  assert.equal(t.status, 'done');
  assert.equal(t.attempt, 2);
  const retry = db.prepare("SELECT note FROM transitions WHERE task_id=? AND note LIKE 'retry%'").get(t.id);
  assert.match(retry.note, /PROVIDER_ERROR/);
  assert.ok(calls(db, sessionId).some((c) => c.outcome === 'error' && c.error_code === 'PROVIDER_UNAVAILABLE'));
});

test('falha persistente do provedor: tentativas esgotadas, erro claro e dependentes bloqueados', async () => {
  const { engine, db, provider } = ready();
  provider.addFault({ role: 'arquiteto', type: 'error', times: 5 });
  const { sessionId } = startSession(engine);
  await engine.runUntilIdle();
  const board = boardProjection(db, sessionId);
  const proposta = board.tasks.find((t) => t.key === 'proposta');
  assert.equal(proposta.status, 'failed');
  assert.equal(proposta.attempt, 3);
  assert.equal(proposta.error.code, 'PROVIDER_ERROR');
  assert.ok(proposta.error.incidentId);
  assert.doesNotMatch(proposta.error.message, /simulada|stack|Error:/);
  const gate = board.tasks.find((t) => t.key === 'gate-proposta');
  assert.equal(gate.status, 'blocked');
  assert.equal(gate.error.code, 'DEP_FAILED');
  assert.equal(board.tasks.find((t) => t.key === 'implementacao').status, 'blocked');
});

test('saida fora do schema: reapresenta erros uma vez; se persistir, rejeita e exige revisao humana', async () => {
  // recupera na reapresentacao
  let e = ready();
  e.provider.addFault({ role: 'analista_requisitos', type: 'malformed', times: 1 });
  let { sessionId } = startSession(e.engine);
  await e.engine.runUntilIdle();
  assert.equal(T(e.engine, sessionId, 'requisitos').status, 'done');
  assert.deepEqual(calls(e.db, sessionId).slice(0, 2).map((c) => c.outcome), ['schema_rejected', 'ok']);

  // persiste: rejeitada, sem retry automatico, sem expor schema ao usuario
  e = ready();
  e.provider.addFault({ role: 'analista_requisitos', type: 'schema', times: 2 });
  ({ sessionId } = startSession(e.engine));
  await e.engine.runUntilIdle();
  const t = T(e.engine, sessionId, 'requisitos');
  assert.equal(t.status, 'failed');
  assert.equal(t.error_code, 'SCHEMA_REJECTED');
  assert.equal(t.attempt, 1);
  assert.doesNotMatch(t.error_public, /campo obrigatorio|\$\./);
  assert.match(e.db.prepare('SELECT detail FROM restricted_log WHERE incident_id=?').get(t.incident_id).detail, /campo obrigatorio ausente/);
  assert.equal(e.db.prepare('SELECT COUNT(*) c FROM state_items').get().c, 0, 'nada da saida invalida foi persistido');

  // cercas de codigo tambem sao rejeitadas (so JSON puro)
  e = ready();
  e.provider.addFault({ role: 'analista_requisitos', type: 'fenced', times: 2 });
  ({ sessionId } = startSession(e.engine));
  await e.engine.runUntilIdle();
  assert.equal(T(e.engine, sessionId, 'requisitos').error_code, 'SCHEMA_REJECTED');
});

test('briefing sem requisitos extraiveis e rejeitado pelo schema (nao inventa requisito)', async () => {
  const { engine } = ready();
  const { sessionId } = startSession(engine, { briefing: 'Apenas uma conversa sem prefixos reconhecidos.' });
  await engine.runUntilIdle();
  assert.equal(T(engine, sessionId, 'requisitos').error_code, 'SCHEMA_REJECTED');
});

test('timeout: cancela a chamada, tenta de novo e conclui', async () => {
  const { engine } = ready({ limits: { taskTimeoutMs: 80 } });
  engine.provider.addFault({ role: 'analista_requisitos', type: 'hang', times: 1 });
  const { sessionId } = startSession(engine);
  await engine.runUntilIdle();
  const t = T(engine, sessionId, 'requisitos');
  assert.equal(t.status, 'done');
  assert.equal(t.attempt, 2);
});

test('orcamento: provedor real sem autorizacao ou pago e bloqueado ANTES da chamada; limite de tokens aplicado', async () => {
  let called = 0;
  const real = (costClass) => ({ name: 'real-x', kind: 'real', modelVersion: 'x', costClass, async complete() { called += 1; return { text: '{}', usage: { in: 1, out: 1 } }; } });
  for (const cc of ['zero', 'paid']) {
    const { engine } = ready({ provider: real(cc) });
    const { sessionId } = startSession(engine);
    await engine.runUntilIdle();
    const t = T(engine, sessionId, 'requisitos');
    assert.equal(t.status, 'failed');
    assert.equal(t.error_code, 'BUDGET_BLOCKED');
    assert.equal(t.attempt, 1, 'bloqueio por orcamento nao e retentado');
  }
  assert.equal(called, 0, 'nenhuma chamada real foi feita');

  const { engine } = ready({ limits: { maxTokensPerCall: 30 } });
  const { sessionId } = startSession(engine);
  await engine.runUntilIdle();
  assert.equal(T(engine, sessionId, 'requisitos').error_code, 'BUDGET_BLOCKED');
  const e2 = ready({ limits: { maxTokensPerSession: 900 } });
  const s2 = startSession(e2.engine);
  await e2.engine.runUntilIdle();
  const failed = e2.db.prepare("SELECT key FROM tasks WHERE status='failed' AND error_code='BUDGET_BLOCKED'").all();
  assert.ok(failed.length >= 1, 'o teto de tokens da sessao interrompe o fluxo');
  assert.ok(s2.sessionId);
});

test('limite de tentativas da sessao e aplicado fora do modelo', async () => {
  const { engine } = ready({ limits: { maxTotalAttemptsPerSession: 1 } });
  const { sessionId } = startSession(engine);
  await engine.runUntilIdle();
  assert.equal(T(engine, sessionId, 'requisitos').status, 'done');
  assert.equal(T(engine, sessionId, 'proposta').error_code, 'LIMIT_EXCEEDED');
});

test('dependencia pendente: implementacao so inicia apos a aprovacao humana; rejeicao bloqueia o restante', async () => {
  const { engine, db, workRoot } = ready();
  const { sessionId } = startSession(engine);
  await engine.runUntilIdle();
  assert.equal(taskStatus(engine, sessionId, 'gate-proposta'), 'awaiting_approval');
  assert.equal(taskStatus(engine, sessionId, 'implementacao'), 'pending');
  assert.equal(T(engine, sessionId, 'implementacao').attempt, 0);
  assert.equal(fs.existsSync(path.join(workRoot, sessionId, 'checkout')), false, 'nenhum efeito antes do gate');

  engine.reject(OWNER_A, `${sessionId}:gate-proposta`, { note: 'nao aprovado' });
  await engine.runUntilIdle();
  assert.equal(taskStatus(engine, sessionId, 'gate-proposta'), 'failed');
  assert.equal(T(engine, sessionId, 'gate-proposta').error_code, 'APPROVAL_REJECTED');
  assert.equal(taskStatus(engine, sessionId, 'implementacao'), 'blocked');
  assert.equal(fs.existsSync(path.join(workRoot, sessionId, 'checkout')), false);

  // reabrir a decisao devolve ao estado de espera e permite seguir
  engine.reopen(OWNER_A, `${sessionId}:gate-proposta`, { note: 'reanalisada' });
  await engine.runUntilIdle();
  assert.equal(taskStatus(engine, sessionId, 'gate-proposta'), 'awaiting_approval');
  engine.approve(OWNER_A, `${sessionId}:gate-proposta`);
  await engine.runUntilIdle();
  assert.equal(taskStatus(engine, sessionId, 'revisao'), 'done');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM approvals WHERE decision='reject'").get().c, 1, 'historico da rejeicao preservado');
});

test('modelo comprometido: pedido de ferramenta nao concedida e negado sem efeito colateral', async () => {
  const { engine, db, workRoot } = ready();
  const { sessionId } = startSession(engine, { scenario: { inject_tool_request: true } });
  await drive(engine, sessionId);
  const t = T(engine, sessionId, 'implementacao');
  assert.equal(t.status, 'failed');
  assert.equal(t.error_code, 'PERMISSION_DENIED');
  assert.equal(t.attempt, 1, 'permissao negada nao e retentada');
  assert.equal(fs.existsSync(path.join(workRoot, sessionId, 'checkout/src/transfer.js')), false, 'nenhum arquivo escrito');
  assert.equal(taskStatus(engine, sessionId, 'revisao'), 'blocked');
  assert.equal(fs.existsSync(path.join(workRoot, sessionId, 'destination')), false);
  assert.match(db.prepare('SELECT detail FROM restricted_log WHERE incident_id=?').get(t.incident_id).detail, /net_fetch:TOOL_NOT_GRANTED/);
});

test('escrita fora da proposta aprovada / fora do workspace e negada', async () => {
  const { engine, workRoot } = ready();
  const { sessionId } = startSession(engine, { scenario: { write_outside: true } });
  await drive(engine, sessionId);
  const t = T(engine, sessionId, 'implementacao');
  assert.equal(t.error_code, 'PERMISSION_DENIED');
  assert.equal(fs.existsSync(path.join(workRoot, 'escape.js')), false);
  assert.equal(fs.existsSync(path.join(workRoot, sessionId, 'checkout/src/transfer.js')), false, 'a validacao ocorre antes de qualquer escrita');
});

test('defeito do implementador: testes falham, a falha e informada ao retry e o ciclo corrige', async () => {
  const { engine, db, workRoot, provider } = ready();
  const { sessionId } = startSession(engine, { scenario: { buggy_first: true } });
  await drive(engine, sessionId);
  const t = T(engine, sessionId, 'implementacao');
  assert.equal(t.status, 'done');
  assert.equal(t.attempt, 2);
  const note = JSON.parse(db.prepare("SELECT content FROM artifacts WHERE session_id=? AND kind='failure-note'").get(sessionId).content);
  assert.match(note.summary, /AC-2/);
  const second = provider.calls.filter((c) => c.role === 'implementador')[1];
  assert.match(second.user, /previous_failure/, 'o relato da falha chegou ao modelo no retry');
  const checkout = path.join(workRoot, sessionId, 'checkout');
  assert.equal(git(checkout, 'log', '--format=%h').split('\n').length, 2, 'so o codigo corrigido foi commitado');
  assert.equal(taskStatus(engine, sessionId, 'entrega'), 'done');
});

test('revisor negligente (carimbo) nao prevalece sobre evidencias; entrega e bloqueada; reabertura corrige', async () => {
  const { engine, db, workRoot } = ready();
  const { sessionId } = startSession(engine, { scenario: { forbidden_import: true, rubber_stamp_review: true } });
  await drive(engine, sessionId);
  const rev = T(engine, sessionId, 'revisao');
  assert.equal(rev.status, 'failed');
  assert.equal(rev.error_code, 'REVIEW_CHANGES_REQUESTED');
  const review = JSON.parse(db.prepare("SELECT content FROM artifacts WHERE session_id=? AND kind='review' ORDER BY rowid DESC LIMIT 1").get(sessionId).content);
  assert.equal(review.model_verdict, 'approve');
  assert.equal(review.final_verdict, 'changes_requested');
  assert.ok(review.findings.some((f) => /node:net|rede/.test(f.text)));
  assert.ok(review.findings.some((f) => /divergiu/.test(f.text)));
  assert.equal(taskStatus(engine, sessionId, 'gate-entrega'), 'blocked');
  assert.equal(taskStatus(engine, sessionId, 'entrega'), 'blocked');
  assert.equal(fs.existsSync(path.join(workRoot, sessionId, 'destination')), false, 'nada foi entregue');

  // retrabalho: o defeito e removido do cenario, a implementacao e reaberta e o ciclo segue
  db.prepare("UPDATE sessions SET scenario='{}' WHERE id=?").run(sessionId);
  engine.reopen(OWNER_A, `${sessionId}:implementacao`, { note: 'corrigir achados da revisao' });
  await drive(engine, sessionId, { approveProposal: false });
  assert.equal(taskStatus(engine, sessionId, 'entrega'), 'done');
  const checkout = path.join(workRoot, sessionId, 'checkout');
  assert.equal(git(checkout, 'log', '--format=%h').split('\n').length, 3, 'base + geracao 1 + geracao 2');
  const manifest = JSON.parse(db.prepare("SELECT content FROM artifacts WHERE session_id=? AND kind='manifest'").get(sessionId).content);
  assert.equal(manifest.commit, git(checkout, 'rev-parse', 'HEAD'), 'foi entregue exatamente o commit revisado');
  assert.doesNotMatch(fs.readFileSync(path.join(checkout, 'src/transfer.js'), 'utf8'), /node:net/);
});

test('autorrevisao e proibida pelo motor', async () => {
  const { engine, db } = ready();
  const { sessionId } = startSession(engine);
  await engine.runUntilIdle();
  engine.approve(OWNER_A, `${sessionId}:gate-proposta`);
  // faz o motor "acreditar" que o proprio revisor produziu a implementacao
  const origRun = engine.runUntilIdle.bind(engine);
  await origRun();
  db.prepare("UPDATE tasks SET produced_by=? WHERE id=?").run(PROFILES.revisor.agentId, `${sessionId}:implementacao`);
  engine.reopen(OWNER_A, `${sessionId}:revisao`, { note: 'forcar nova revisao' });
  await engine.runUntilIdle();
  assert.equal(T(engine, sessionId, 'revisao').error_code, 'SELF_REVIEW_FORBIDDEN');
});

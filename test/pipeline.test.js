import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeEnv, startSession, drive, taskStatus, OWNER_A, MEMBER_A, HARNESS } from './helpers.js';
import { boardProjection, listState } from '../src/state.js';

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const ready = (opts) => { const e = makeEnv(opts); e.engine.grantPilot(OWNER_A, { orgId: 'org-a', projects: ['PRJ-A'] }); return e; };
const artifact = (db, sid, kind) => JSON.parse(db.prepare('SELECT content FROM artifacts WHERE session_id=? AND kind=? ORDER BY rowid DESC LIMIT 1').get(sid, kind).content);

test('piloto completo: briefing -> criterios -> proposta -> implementacao -> revisao independente -> entrega', async () => {
  const { engine, db, workRoot, provider } = ready();
  const { sessionId } = startSession(engine, { targetEnv: 'testing' });
  await drive(engine, sessionId);

  for (const k of ['requisitos', 'proposta', 'gate-proposta', 'implementacao', 'revisao', 'gate-entrega', 'entrega']) assert.equal(taskStatus(engine, sessionId, k), 'done', k);

  // saida REAL de codigo e teste no checkout permitido, versionada em git
  const checkout = path.join(workRoot, sessionId, 'checkout');
  assert.ok(fs.existsSync(path.join(checkout, 'src/transfer.js')));
  assert.ok(fs.existsSync(path.join(checkout, 'test/transfer.test.js')));
  const log = git(checkout, 'log', '--format=%an|%s').split('\n');
  assert.equal(log.length, 2, 'commit base + 1 commit do implementador');
  assert.match(log[0], /^agent:backend-engineer@0\.1\.0-pilot\|feat:/);
  assert.equal(git(checkout, 'status', '--short'), '');

  // revisao independente: outro profissional, clone limpo, criterios derivados dos testes
  const review = artifact(db, sessionId, 'review');
  assert.equal(review.final_verdict, 'approve');
  assert.notEqual(review.independence.implementer, review.independence.reviewer);
  assert.equal(review.independence.clean_clone, true);
  assert.equal(review.criteria_results.length, 5);
  assert.ok(review.criteria_results.every((r) => r.result === 'pass'));

  // destino: apenas o ambiente escolhido, com evidencia persistida
  const store = JSON.parse(fs.readFileSync(path.join(workRoot, sessionId, 'destination/store.json'), 'utf8'));
  assert.deepEqual(Object.keys(store.placements['PRJ-SINT-001']), ['testing']);
  const evidence = artifact(db, sessionId, 'destination-evidence');
  assert.ok(evidence.checks.every((c) => c.pass));

  // manifesto distingue simulado de modelo real e marca aprovacoes sinteticas
  const manifest = artifact(db, sessionId, 'manifest');
  assert.equal(manifest.provider.kind, 'simulated');
  assert.equal(manifest.provider.realModelCall, false);
  assert.ok(manifest.approvals.length === 2 && manifest.approvals.every((a) => a.syntheticTestActor === true));
  assert.equal(manifest.files.length, 2);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM deliveries').get().c, 1);

  // nenhuma chamada real: todas as chamadas do provedor foram simuladas
  assert.ok(db.prepare('SELECT provider_kind FROM provider_calls').all().every((r) => r.provider_kind === 'simulated'));
  assert.ok(provider.calls.length >= 4);
});

test('estado estrategico: preserva fatos/decisoes/pendencias sem consentimento ficticio; quadro e projecao do mesmo estado', async () => {
  const { engine, db } = ready();
  const { sessionId } = startSession(engine);
  await engine.runUntilIdle(); // ate o gate da proposta
  let items = listState(db, sessionId);
  const decl = items.filter((i) => i.kind === 'decision');
  assert.ok(decl.some((i) => i.status === 'declared_in_briefing'), 'decisao do briefing e apenas "declarada"');
  assert.ok(decl.some((i) => i.status === 'proposed'), 'decisao do arquiteto e apenas "proposta"');
  assert.ok(decl.every((i) => i.status !== 'approved'), 'nada aprovado sem pessoa');
  assert.equal(items.filter((i) => i.kind === 'pending')[0].status, 'open');

  engine.approve(OWNER_A, `${sessionId}:gate-proposta`, { note: 'teste sintetico' });
  items = listState(db, sessionId);
  assert.ok(items.filter((i) => i.kind === 'decision' && i.status === 'approved').every((i) => i.decided_by === OWNER_A.id));
  assert.equal(items.filter((i) => i.kind === 'pending')[0].status, 'open', 'pendencia nunca vira decisao sozinha');

  const board = boardProjection(db, sessionId);
  assert.deepEqual(board.state.decisions.map((d) => d.id), items.filter((i) => i.kind === 'decision').map((i) => i.id));
  assert.equal(board.tasks.length, 7);
  assert.equal(board.tasks.find((t) => t.key === 'requisitos').owner, 'Analista de Requisitos');
  assert.match(board.tasks.find((t) => t.key === 'requisitos').agent.status, /nao homologado/);
});

test('mesma entrega nao gera duas sessoes/tarefas nem aplica a mutacao duas vezes', async () => {
  const { engine, db, workRoot } = ready();
  const a = startSession(engine, { key: 'k-1' });
  const b = startSession(engine, { key: 'k-1' });
  assert.equal(a.sessionId, b.sessionId);
  assert.equal(b.replayed, true);
  assert.throws(() => startSession(engine, { key: 'k-1', targetEnv: 'sandbox' }), (e) => e.code === 'CONFLICT');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM sessions').get().c, 1);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM tasks').get().c, 7);

  await drive(engine, a.sessionId);
  const storeFile = path.join(workRoot, a.sessionId, 'destination/store.json');
  const before = fs.readFileSync(storeFile, 'utf8');
  const transitionsBefore = db.prepare('SELECT COUNT(*) c FROM transitions').get().c;

  await engine.runUntilIdle(); // reexecutar o motor: nada a fazer
  assert.equal(db.prepare('SELECT COUNT(*) c FROM transitions').get().c, transitionsBefore);

  // reabrir a entrega e rodar de novo: mesma delivery_key, nenhuma nova mutacao
  engine.reopen(OWNER_A, `${a.sessionId}:entrega`, { note: 'reexecucao deliberada' });
  await engine.runUntilIdle();
  assert.equal(taskStatus(engine, a.sessionId, 'entrega'), 'done');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM deliveries').get().c, 1);
  assert.equal(fs.readFileSync(storeFile, 'utf8'), before, 'arquivo do destino identico: mutacao nao repetida');
  assert.equal(Object.keys(JSON.parse(before).ledger).length, 1);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM artifacts WHERE kind='manifest'").get().c, 1, 'nenhum manifesto duplicado');
  assert.equal(db.prepare("SELECT COUNT(*) c FROM artifacts WHERE kind='destination-evidence'").get().c, 1, 'nenhuma evidencia duplicada');
});

test('rerodar a acao em outro ambiente do mesmo destino nao altera o ambiente ja preenchido', async () => {
  const { engine, db, workRoot } = ready();
  const { sessionId } = startSession(engine, { targetEnv: 'sandbox' });
  await drive(engine, sessionId);
  const ws = path.join(workRoot, sessionId);
  const storeFile = path.join(ws, 'destination/store.json');
  const first = JSON.parse(fs.readFileSync(storeFile, 'utf8')).placements['PRJ-SINT-001'].sandbox;

  // aplica o MESMO codigo entregue ao mesmo destino, agora em "testing" (acao distinta)
  const out = execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', HARNESS, path.join(ws, 'checkout'), storeFile, 'testing', 'op-outro-ambiente', 'org-a'], { encoding: 'utf8' });
  const ev = JSON.parse(out);
  assert.ok(ev.checks.every((c) => c.pass));
  const store = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
  assert.deepEqual(Object.keys(store.placements['PRJ-SINT-001']).sort(), ['sandbox', 'testing']);
  assert.deepEqual(store.placements['PRJ-SINT-001'].sandbox, first, 'sandbox intacto');
  assert.equal(store.placements['PRJ-SINT-001'].staging, undefined, 'staging nunca tocado');
  assert.ok(db);
});

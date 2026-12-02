import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { makeEnv, startSession, drive, taskStatus, OWNER_A } from './helpers.js';
import { SimulatedCrash } from '../src/engine.js';

const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-rec-'));
const count = (db, sql, ...p) => db.prepare(sql).get(...p).c;

// Cria um motor que "cai" uma vez em um ponto; depois sobe OUTRO motor sobre o mesmo banco/workspace.
async function crashAndResume(point, { limits } = {}) {
  const dir = tmp(); const dbFile = path.join(dir, 'p.db'); const workRoot = path.join(dir, 'work');
  let crashed = false;
  const hooks = { afterSideEffect: (p) => { if (p === point && !crashed) { crashed = true; throw new SimulatedCrash(p); } } };
  const a = makeEnv({ dbFile, workRoot, hooks, limits });
  a.engine.grantPilot(OWNER_A, { orgId: 'org-a', projects: ['PRJ-A'] });
  const { sessionId } = startSession(a.engine);
  let thrown = null;
  try { await drive(a.engine, sessionId); } catch (e) { thrown = e; }
  assert.ok(thrown instanceof SimulatedCrash, `deveria ter caido em ${point}`);
  // estado persistido apos a queda: tarefa ficou "running" com lease
  const interrupted = a.engine.db.prepare("SELECT key,status,attempt FROM tasks WHERE status='running'").get();
  const b = makeEnv({ dbFile, workRoot, limits, now: () => Date.now() + 120_000 }); // outro processo, lease ja vencido
  return { a, b, sessionId, workRoot, interrupted };
}

test('queda apos escrever arquivos: o estado persiste e a retomada conclui sem duplicar', async () => {
  const { b, sessionId, workRoot, interrupted } = await crashAndResume('implementacao:files_written');
  assert.equal(interrupted.key, 'implementacao');
  assert.equal(interrupted.attempt, 1);
  await drive(b.engine, sessionId);
  assert.equal(taskStatus(b.engine, sessionId, 'implementacao'), 'done');
  assert.equal(b.engine.getTask(`${sessionId}:implementacao`).attempt, 2);
  assert.ok(b.db.prepare("SELECT 1 FROM transitions WHERE note LIKE 'lease expirado%'").get());
  assert.equal(git(path.join(workRoot, sessionId, 'checkout'), 'log', '--format=%h').split('\n').length, 2, 'um unico commit do implementador');
  assert.equal(taskStatus(b.engine, sessionId, 'entrega'), 'done');
  assert.equal(count(b.db, 'SELECT COUNT(*) c FROM deliveries'), 1);
});

test('queda apos o commit: a retomada reaproveita o commit e reconstitui os artefatos', async () => {
  const { b, sessionId, workRoot } = await crashAndResume('implementacao:committed');
  const checkout = path.join(workRoot, sessionId, 'checkout');
  const head = git(checkout, 'rev-parse', 'HEAD');
  await drive(b.engine, sessionId);
  assert.equal(git(checkout, 'rev-parse', 'HEAD'), head, 'nenhum novo commit');
  assert.equal(git(checkout, 'log', '--format=%h').split('\n').length, 2);
  assert.equal(count(b.db, "SELECT COUNT(*) c FROM artifacts WHERE kind='source' AND session_id=?", sessionId), 2);
  const manifest = JSON.parse(b.db.prepare("SELECT content FROM artifacts WHERE kind='manifest' AND session_id=?").get(sessionId).content);
  assert.equal(manifest.files.length, 2);
  assert.equal(manifest.commit, head);
  assert.equal(taskStatus(b.engine, sessionId, 'entrega'), 'done');
});

test('queda apos aplicar no destino: a retomada nao duplica a mutacao', async () => {
  const { b, sessionId, workRoot } = await crashAndResume('entrega:applied');
  const storeFile = path.join(workRoot, sessionId, 'destination/store.json');
  const before = fs.readFileSync(storeFile, 'utf8'); // ja aplicado antes da queda
  assert.equal(count(b.db, 'SELECT COUNT(*) c FROM deliveries'), 0, 'entrega ainda nao registrada');
  await drive(b.engine, sessionId, { approveProposal: false, approveDelivery: false });
  assert.equal(taskStatus(b.engine, sessionId, 'entrega'), 'done');
  assert.equal(fs.readFileSync(storeFile, 'utf8'), before, 'destino identico');
  assert.equal(Object.keys(JSON.parse(before).ledger).length, 1);
  assert.equal(count(b.db, 'SELECT COUNT(*) c FROM deliveries'), 1);
  const ev = JSON.parse(b.db.prepare("SELECT content FROM artifacts WHERE kind='destination-evidence' AND session_id=?").get(sessionId).content);
  assert.equal(ev.alreadyApplied, true, 'a evidencia registra que a aplicacao ja existia');
  assert.ok(ev.checks.every((c) => c.pass));
});

test('queda com tentativas esgotadas: falha explicita e visivel (LEASE_EXPIRED), sem retomar em silencio', async () => {
  const { b, sessionId } = await crashAndResume('implementacao:files_written', { limits: { maxAttemptsPerTask: 1 } });
  await b.engine.runUntilIdle();
  const t = b.engine.getTask(`${sessionId}:implementacao`);
  assert.equal(t.status, 'failed');
  assert.equal(t.error_code, 'LEASE_EXPIRED');
  assert.equal(taskStatus(b.engine, sessionId, 'revisao'), 'blocked');
  // a pessoa pode reabrir e retomar
  b.engine.reopen(OWNER_A, `${sessionId}:implementacao`, { note: 'retomar apos queda' });
  await drive(b.engine, sessionId, { approveProposal: false });
  assert.equal(taskStatus(b.engine, sessionId, 'entrega'), 'done');
});

test('persistencia: um novo processo le a sessao e as transicoes gravadas pelo anterior', async () => {
  const dir = tmp(); const dbFile = path.join(dir, 'p.db'); const workRoot = path.join(dir, 'work');
  const a = makeEnv({ dbFile, workRoot });
  a.engine.grantPilot(OWNER_A, { orgId: 'org-a', projects: ['PRJ-A'] });
  const { sessionId } = startSession(a.engine);
  await a.engine.runUntilIdle();
  const b = makeEnv({ dbFile, workRoot });
  assert.equal(taskStatus(b.engine, sessionId, 'gate-proposta'), 'awaiting_approval');
  b.engine.approve(OWNER_A, `${sessionId}:gate-proposta`);
  await drive(b.engine, sessionId, { approveProposal: false });
  assert.equal(taskStatus(b.engine, sessionId, 'entrega'), 'done');
  assert.ok(count(b.db, 'SELECT COUNT(*) c FROM transitions') > 20);
});

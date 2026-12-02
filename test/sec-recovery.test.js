import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bootApi } from './api-helper.js';
import { makeEnv, SYNTHETIC_BRIEFING, taskStatus } from './helpers.js';
import { createBackup, restoreBackup } from '../src/backup.js';
import { SimulatedCrash } from '../src/engine.js';
import { authenticate, login, verifyMfa } from '../src/identity.js';
import { totpAt } from '../src/totp.js';
import { sha256 } from '../src/db.js';
import { DatabaseSync } from 'node:sqlite';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-restore-'));

test('[SEC-22][SEC-23] backup verificavel -> restauracao isolada preserva dados/permissoes/estado; NAO reativa revogacoes nem reinicia jobs sem reconciliacao', async () => {
  const dir = tmp(); const dbFile = path.join(dir, 'pilot.db'); const workRoot = path.join(dir, 'work'); const ledgerFile = path.join(dir, 'revocations.jsonl');
  let crashed = false;
  const hooks = { afterSideEffect: (p) => { if (p === 'implementacao:files_written' && !crashed) { crashed = true; throw new SimulatedCrash(p); } } };
  const a = await bootApi({ envOpts: { dbFile, workRoot, hooks }, ledgerFile });
  try {
    const member = await a.login('member-a'); const owner = await a.login('owner-a'); const viewer = await a.login('viewer-a'); const old = await a.login('member-a');
    await a.mfa(owner, 'owner-a');
    await a.call('POST', `/api/admin/auth-sessions/${sha256(old)}/revoke`, { token: owner }); // revogada ANTES do backup
    const id = (await a.call('POST', '/api/sessions', { token: member, headers: { 'Idempotency-Key': 'r1' }, body: { briefing: SYNTHETIC_BRIEFING, projectId: 'PRJ-A', targetEnv: 'testing', title: 'R' } })).json.sessionId;
    await a.engine.runUntilIdle();
    assert.equal((await a.call('POST', `/api/tasks/${id}:gate-proposta/approve`, { token: owner, body: {} })).status, 200);
    await assert.rejects(() => a.engine.runUntilIdle(), SimulatedCrash); // job fica "running" no momento do backup
    assert.equal(a.engine.getTask(`${id}:implementacao`).status, 'running');

    const backupDir = path.join(dir, 'backup');
    const b = createBackup(a.db, { workRoot, outDir: backupDir });
    assert.ok(b.files >= 2 && b.counts.sessions === 1);

    // DEPOIS do backup: revoga um usuario e suspende um agente (so o ledger externo sabe disso)
    await a.mfa(owner, 'owner-a');
    assert.equal((await a.call('POST', '/api/admin/users/viewer-a/revoke', { token: owner })).status, 200);
    assert.equal((await a.call('POST', '/api/admin/suspend', { token: owner, body: { scope: 'agent', target: 'revisor' } })).status, 200);
    const inBackup = new DatabaseSync(path.join(backupDir, 'pilot.db'), { readOnly: true }); // backup e somente leitura
    assert.equal(inBackup.prepare("SELECT disabled FROM users WHERE id='viewer-a'").get().disabled, 0, 'o backup e ANTERIOR a revogacao');
    inBackup.close();

    // restauracao em ambiente isolado (diretorio vazio e novo)
    const target = path.join(dir, 'restored');
    const r = restoreBackup({ backupDir, targetDir: target, ledgerFile });
    assert.equal(r.integrity, 'ok'); assert.equal(r.fkViolations, 0);
    assert.deepEqual(r.counts, r.expectedCounts, 'dados, vinculos e historico iguais ao backup');
    assert.ok(r.ledgerApplied >= 2 && r.sessionsRevoked >= 3 && r.jobsHeld >= 1);
    console.log(`# restore_rpo_ms=${r.rpoMs} restore_rto_ms=${r.rtoMs} ledger_aplicado=${r.ledgerApplied} jobs_retidos=${r.jobsHeld}`);

    const rs = makeEnv({ dbFile: path.join(target, 'pilot.db'), workRoot: path.join(target, 'work'), now: () => a.clock.t + 3_600_000 });
    // credenciais revogadas continuam revogadas; nenhuma sessao antiga vale
    for (const tok of [member, owner, viewer, old]) assert.equal(authenticate(rs.db, tok, a.clock.t + 3_600_000), null, 'sessao anterior nao reativada');
    assert.equal(rs.db.prepare("SELECT disabled FROM users WHERE id='viewer-a'").get().disabled, 1, 'revogacao pos-backup reaplicada pelo ledger');
    assert.ok(rs.db.prepare("SELECT 1 FROM suspensions WHERE target='revisor' AND lifted_at_ms IS NULL").get(), 'suspensao pos-backup reaplicada');
    assert.equal(login(rs.db, { userId: 'viewer-a', password: a.pw, now: a.clock.t + 3_600_000 }), null);
    // permissoes e historico de decisao preservados
    assert.deepEqual({ ...rs.db.prepare("SELECT id,roles,projects FROM users WHERE id='owner-a'").get() }, { id: 'owner-a', roles: '["owner"]', projects: '"*"' });
    assert.equal(rs.db.prepare("SELECT COUNT(*) c FROM approvals WHERE decision='approve'").get().c, 1);
    // jobs antigos NAO reiniciam
    const t = rs.engine.getTask(`${id}:implementacao`);
    assert.equal(t.status, 'blocked'); assert.equal(t.error_code, 'RESTORE_RECONCILIATION_REQUIRED'); assert.equal(t.attempt, 1);
    assert.equal(await rs.engine.runUntilIdle(), 0);
    assert.equal(rs.engine.getTask(`${id}:implementacao`).status, 'blocked', 'o motor nao libera sozinho a tarefa retida');
    assert.equal(rs.engine.getTask(`${id}:implementacao`).error_code, 'RESTORE_RECONCILIATION_REQUIRED');
    assert.equal(rs.engine.getTask(`${id}:implementacao`).attempt, 1, 'nenhuma tentativa consumida');
    assert.equal(rs.db.prepare('SELECT COUNT(*) c FROM provider_calls').get().c, a.db.prepare('SELECT COUNT(*) c FROM provider_calls').get().c, 'nenhuma chamada nova ao provedor');

    // reconciliacao: so administrador com MFA; depois o fluxo conclui normalmente
    const now = a.clock.t + 3_600_000; const tok = login(rs.db, { userId: 'owner-a', password: a.pw, now }).token;
    let p = authenticate(rs.db, tok, now);
    assert.throws(() => rs.engine.reconcileRestore(p, { action: 'resume' }), (e) => e.reason === 'MFA_REQUIRED');
    assert.ok(verifyMfa(rs.db, p, totpAt(a.users['owner-a'].totpSecret, now + 31_000), now + 31_000)); p = authenticate(rs.db, tok, now + 31_000);
    assert.equal(rs.engine.reconcileRestore(p, { action: 'resume' }), 1);
    rs.engine.resume(p, { scope: 'agent', target: 'revisor' });
    for (let i = 0; i < 3; i += 1) await rs.engine.runUntilIdle();
    assert.equal(taskStatus(rs.engine, id, 'revisao'), 'done');
    assert.equal(rs.engine.getTask(`${id}:implementacao`).status, 'done');
    assert.ok(rs.db.prepare("SELECT 1 FROM audit_events WHERE action='restore.reconcile' AND decision='allow'").get());
  } finally { await a.close(); }
});

test('[SEC-22] backup adulterado ou destino nao vazio sao recusados antes de qualquer escrita', async () => {
  const dir = tmp(); const { db, workRoot } = makeEnv({ dbFile: path.join(dir, 'p.db'), workRoot: path.join(dir, 'work') });
  fs.mkdirSync(workRoot, { recursive: true }); fs.writeFileSync(path.join(workRoot, 'x.txt'), 'dado');
  createBackup(db, { workRoot, outDir: path.join(dir, 'bk') });
  const bad = path.join(dir, 'bk-bad'); fs.cpSync(path.join(dir, 'bk'), bad, { recursive: true });
  fs.appendFileSync(path.join(bad, 'work/x.txt'), 'ADULTERADO');
  assert.throws(() => restoreBackup({ backupDir: bad, targetDir: path.join(dir, 'out1') }), (e) => e.code === 'BACKUP_CORRUPT');
  assert.equal(fs.existsSync(path.join(dir, 'out1')), false, 'nada foi criado no destino');
  fs.mkdirSync(path.join(dir, 'out2')); fs.writeFileSync(path.join(dir, 'out2/algo'), '1');
  assert.throws(() => restoreBackup({ backupDir: path.join(dir, 'bk'), targetDir: path.join(dir, 'out2') }), (e) => e.code === 'TARGET_NOT_EMPTY');
  assert.equal(restoreBackup({ backupDir: path.join(dir, 'bk'), targetDir: path.join(dir, 'ok') }).integrity, 'ok');
});

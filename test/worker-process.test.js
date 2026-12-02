import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeEnv, startTeam, OWNER_A } from './helpers.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const waitFor = async (cond, ms = 30000, what = 'condicao') => { const t0 = Date.now(); while (!(await cond())) { if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`); await new Promise((r) => setTimeout(r, 40)); } };
const spawnWorker = (home, extra = {}) => {
  const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/cli.js', 'worker'], { cwd: root, env: { PATH: process.env.PATH, TDC_PILOT_HOME: home, TDC_LEASE_MS: '800', TDC_POLL_MS: '100', ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  const out = []; child.stdout.on('data', (d) => out.push(String(d))); child.stderr.on('data', (d) => out.push(String(d)));
  child.exited = new Promise((r) => child.on('exit', (code, sig) => r({ code, sig })));
  return { child, out };
};

test('[REC-01] worker em processo separado: kill -9 no meio de uma chamada; outro processo retoma; nada se perde nem duplica', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-worker-'));
  const { engine, db } = makeEnv({ dbFile: path.join(home, 'pilot.db'), workRoot: path.join(home, 'work'), limits: { maxTokensPerCall: 30000, maxTokensPerSession: 400000 } });
  engine.grantPilot(OWNER_A, { orgId: 'org-a', projects: ['PRJ-A'] });
  const { sessionId } = startTeam(engine);
  const st = (k) => db.prepare('SELECT status,attempt FROM tasks WHERE id=?').get(`${sessionId}:${k}`);
  const spawned = []; const track = (w) => { spawned.push(w.child); return w; };
  try {

  const A = track(spawnWorker(home, { TDC_SIM_HANG_ROLE: 'backend' }));          // worker A "trava" numa chamada do backend
  await waitFor(() => db.prepare("SELECT 1 FROM usage_ledger WHERE task_id=? AND status='reserved'").get(`${sessionId}:t-backend`), 30000, 'chamada do backend pendente (reserva criada) no worker A');
  assert.equal(st('t-backend').status, 'running');
  A.child.kill('SIGKILL');                                                 // queda sem aviso
  const killed = await A.child.exited;
  assert.equal(killed.sig, 'SIGKILL');
  assert.equal(st('t-backend').status, 'running', 'o estado sobreviveu a queda do processo (persistido no banco)');

  const B = track(spawnWorker(home));                                             // worker B (outro PID) assume
  assert.notEqual(A.child.pid, B.child.pid);
  await waitFor(() => st('t-gate').status === 'awaiting_approval', 40000, 'fluxo ate o gate humano');
  assert.equal(st('t-backend').status, 'done'); assert.equal(st('t-backend').attempt, 2, 'retomada pelo outro processo (tentativa 2)');
  assert.ok(db.prepare("SELECT 1 FROM transitions WHERE note LIKE 'lease expirado%'").get());
  assert.equal(db.prepare("SELECT COUNT(*) c FROM usage_ledger WHERE status='estimated'").get().c, 1, 'chamada interrompida contada uma unica vez');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM usage_ledger').get().c, new Set(db.prepare('SELECT key FROM usage_ledger').all().map((r) => r.key)).size);

  engine.approve(OWNER_A, `${sessionId}:t-gate`, { note: 'teste sintetico' });   // pessoa aprova; o worker B segue sozinho
  await waitFor(() => st('t-entrega').status === 'done', 30000, 'entrega');
  const co = path.join(home, 'work', sessionId, 'checkout');
  assert.equal(execFileSync('git', ['log', '--format=%h'], { cwd: co, encoding: 'utf8' }).trim().split('\n').length, 4, 'um commit por autor, sem duplicados');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM deliveries').get().c, 1);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM tasks WHERE session_id=? AND status='done'").get(sessionId).c, 11);

  const t0 = Date.now(); B.child.kill('SIGTERM');                          // encerramento gracioso
  const ended = await B.child.exited;
  assert.equal(ended.code, 0); assert.ok(Date.now() - t0 < 5000, 'sai em < 5 s');
  assert.match(B.out.join(''), /worker encerrado/);
  console.log(`# recuperacao_kill9_ate_gate_ok tentativa_backend=${st('t-backend').attempt} sigterm_ms=${Date.now() - t0}`);
  } finally { for (const c of spawned) if (c.exitCode === null) c.kill('SIGKILL'); }
});

test('[REC-02] /healthz responde sem detalhes internos e sem autenticacao (para o healthcheck do contêiner)', async () => {
  const { createServer } = await import('../src/server.js');
  const { engine } = makeEnv(); const srv = createServer({ engine, background: false });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/healthz`); const j = await r.json();
    assert.equal(r.status, 200); assert.deepEqual(j, { ok: true });
    assert.equal(r.headers.get('cache-control'), 'no-store');
  } finally { await new Promise((r) => srv.close(r)); }
});

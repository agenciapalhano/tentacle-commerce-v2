import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { validateDeploy } from '../scripts/validate-deploy.mjs';
import { makeEnv, startTeam, OWNER_A } from './helpers.js';
import { createBackup } from '../src/backup.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('[DEP-01] configuracao de implantacao: reinicio, healthcheck, TLS, isolamento, sem privilegios, sem segredos (validacao ESTATICA)', () => {
  const checks = validateDeploy();
  assert.ok(checks.length >= 15);
  for (const c of checks) assert.ok(c.pass, `${c.id} ${c.detail}`);
});

test('[DEP-02] retencao de backups pelo CLI: remove so os mais antigos, so dentro da pasta de backups, e preserva o mais novo', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-ret-'));
  const parent = path.join(home, 'backups');
  const { db } = makeEnv({ dbFile: path.join(home, 'pilot.db'), workRoot: path.join(home, 'work') });
  fs.mkdirSync(parent);
  for (let i = 1; i <= 4; i += 1) { createBackup(db, { workRoot: path.join(home, 'work'), outDir: path.join(parent, `b${i}`) }); const t = new Date(Date.now() - (5 - i) * 60_000); fs.utimesSync(path.join(parent, `b${i}`), t, t); }
  fs.mkdirSync(path.join(parent, 'sem-manifesto')); fs.writeFileSync(path.join(parent, 'sem-manifesto/x'), '1'); // nao e backup: nunca removido
  db.close();
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'src/cli.js', 'backup', path.join(parent, 'b5'), '--keep', '2'], { cwd: root, env: { PATH: process.env.PATH, TDC_PILOT_HOME: home }, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const left = fs.readdirSync(parent).sort();
  assert.deepEqual(left, ['b4', 'b5', 'sem-manifesto'], 'mantem os 2 mais novos; nada alem de backups com manifesto foi tocado');
  assert.equal(JSON.parse(r.stdout).pruned, 3);
});

test('[DEP-03] install.sh: recusa IP, ambiente invalido, env ausente e chave do cofre vazia; nunca chega ao Docker com entrada ruim', () => {
  const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const run = (...a) => spawnSync('bash', [path.join(root, 'deploy/install.sh'), ...a], { cwd: root, encoding: 'utf8' });
  assert.notEqual(run('producao', 'a.exemplo.com').status, 0); assert.match(run('producao', 'a.exemplo.com').stderr, /sandbox, testing ou staging/);
  assert.match(run('sandbox', '203.0.113.7').stderr, /IP nao e aceito/);
  assert.match(run('sandbox', 'localhost').stderr, /SUBDOMINIO/);
  assert.equal(run('sandbox', 'a.exemplo.com', '--invalida').status, 2);
  const f = path.join(root, 'deploy/env/testing.env'); assert.ok(!fs.existsSync(f), 'o teste nao pode sobrescrever um env real');
  assert.match(run('testing', 'a.exemplo.com', '--check').stderr, /falta deploy\/env\/testing\.env/);
  fs.writeFileSync(f, 'TDC_VAULT_KEY=curta\n');
  try { assert.match(run('testing', 'a.exemplo.com', '--check').stderr, /TDC_VAULT_KEY ausente ou curta/); } finally { fs.unlinkSync(f); }
  const src = fs.readFileSync(path.join(root, 'deploy/install.sh'), 'utf8');
  assert.ok(!/\brm\s+-/.test(src) && !/dns|cloudflare|certbot/i.test(src.replace(/#.*$/gm, '').replace(/DNS apontando/, '')), 'sem remocao em shell e sem tocar DNS');
  assert.match(src, /-previous/); assert.match(src, /revert/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { PATTERNS, scanText, scanTree, scanHistory } from '../scripts/scan-secrets.mjs';
import { loadEnvConfig, ENV_NAMES } from '../src/envconfig.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

test('[SEC-17] dependencias fixadas: lockfile presente, sem dependencias externas, sem scripts de instalacao, sem recursos externos no HTML', () => {
  const pkg = JSON.parse(read('package.json')); const lock = JSON.parse(read('package-lock.json'));
  assert.equal(lock.lockfileVersion, 3);
  assert.deepEqual(pkg.dependencies, {}); assert.deepEqual(pkg.devDependencies, {});
  assert.equal(Object.keys(lock.packages).length, 1, 'o lockfile so descreve o proprio pacote');
  for (const k of ['preinstall', 'install', 'postinstall', 'prepare']) assert.equal(pkg.scripts[k], undefined, k);
  assert.doesNotMatch(JSON.stringify(pkg.scripts), /curl|wget|https?:/);
  assert.doesNotMatch(read('src/web/index.html'), /(?:src|href)=["']https?:/i, 'nenhum script/estilo externo (sem CDN)');
  const r = spawnSync('npm', ['ci', '--dry-run', '--ignore-scripts', '--offline'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr.slice(0, 200));
});

test('[SEC-19] Sandbox, Testing e Staging tem configuracao separada; segredos so por NOME de variavel; producao nao existe', () => {
  const cfgs = ENV_NAMES.map(loadEnvConfig);
  for (const k of ['home', 'port']) assert.equal(new Set(cfgs.map((c) => c[k])).size, 3, `${k} distintos`);
  assert.equal(new Set(cfgs.flatMap((c) => c.allowedOrigins)).size, 3, 'origens distintas');
  assert.equal(loadEnvConfig('staging').https, true); assert.ok(loadEnvConfig('staging').allowedOrigins.every((o) => o.startsWith('https://')));
  for (const c of cfgs) {
    assert.ok(c.secretEnv.every((n) => /^[A-Z][A-Z0-9_]+$/.test(n)), 'so nomes de variavel');
    assert.deepEqual(scanText(JSON.stringify(c)), []);
    assert.doesNotMatch(JSON.stringify(c), /"(?:password|secret|token|key)"\s*:/i);
  }
  assert.throws(() => loadEnvConfig('production'), /producao nao existe/);
  assert.throws(() => loadEnvConfig('../etc/passwd'));
  const example = read('.env.example').split('\n').filter((l) => /^[A-Z_]+=/.test(l));
  assert.ok(example.length > 0 && example.every((l) => /^[A-Z_]+=(?:|sandbox|0)$/.test(l)), '.env.example inerte (sem valores)');
  const ign = read('.gitignore'); for (const p of ['.env', '*.pem', '*.key', '*.db', '.tdc-pilot/', '*.map']) assert.ok(ign.includes(p), p);
});

test('[SEC-18] varredura de segredos: arvore + historico git sem indicios; o detector funciona e NUNCA imprime o valor', () => {
  assert.deepEqual(scanTree(root), [], 'arvore de trabalho');
  const h = scanHistory(root);
  assert.ok(h.commits >= 1); assert.deepEqual(h.findings, [], 'historico acessivel');
  const tracked = spawnSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).stdout.split('\n');
  assert.ok(!tracked.some((f) => /(^|\/)\.env($|\.)|\.pem$|\.key$|\.db$|\.map$/.test(f) && f !== '.env.example'), 'nenhum arquivo sensivel versionado');
  // autoteste do detector com valor sintetico montado em tempo de execucao
  const fake = `${'AKIA'}${'ABCDEFGHIJKLMNOP'}`; const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-scan-'));
  fs.writeFileSync(path.join(dir, 'a.txt'), `linha\nchave=${fake}\n`);
  const run = spawnSync(process.execPath, [path.join(root, 'scripts/scan-secrets.mjs'), dir], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.ok(!run.stdout.includes(fake) && !run.stderr.includes(fake), 'valor jamais impresso');
  assert.match(run.stdout, /chave AWS/); assert.match(run.stdout, /"line": 2/);
  assert.ok(PATTERNS.length >= 6);
});

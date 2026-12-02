// Ferramentas RESTRITAS ao workspace autorizado. Toda chamada passa por autorizacao de servidor.
// Sem rede, sem segredos no ambiente, sem processos arbitrarios: apenas git e node com argumentos fixos.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { authorizeTool } from './authz.js';

export class ToolDenied extends Error {
  constructor(tool, reason) { super(`tool_denied:${tool}:${reason}`); this.code = 'PERMISSION_DENIED'; this.tool = tool; this.reason = reason; }
}

const DEFAULT_WRITABLE = ['^(src|test)/[A-Za-z0-9_./-]+\\.js$'];

export function safeResolve(root, rel) {
  if (typeof rel !== 'string' || !rel || path.isAbsolute(rel) || rel.includes('\0')) throw new ToolDenied('path', 'INVALID_PATH');
  const abs = path.resolve(root, rel);
  const relBack = path.relative(root, abs);
  if (relBack.startsWith('..') || path.isAbsolute(relBack)) throw new ToolDenied('path', 'PATH_ESCAPE');
  if (relBack.split(path.sep).includes('.git')) throw new ToolDenied('path', 'GIT_DIR');
  // symlink: o pai existente deve resolver dentro da raiz
  let probe = path.dirname(abs);
  while (!fs.existsSync(probe) && probe !== root) probe = path.dirname(probe);
  const real = fs.realpathSync(probe);
  const realRoot = fs.realpathSync(root);
  if (!(real === realRoot || real.startsWith(realRoot + path.sep))) throw new ToolDenied('path', 'SYMLINK_ESCAPE');
  return abs;
}

const SCRUBBED_ENV = { PATH: process.env.PATH ?? '/usr/bin:/bin', LANG: 'C.UTF-8', HOME: '/nonexistent', NODE_NO_WARNINGS: '1' };

function run(cmd, args, { cwd, timeoutMs, input, env }) {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { cwd, env: { ...SCRUBBED_ENV, ...(env || {}) }, stdio: [input == null ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    let out = ''; let errOut = ''; let timedOut = false;
    const cap = (s) => (s.length > 200_000 ? s.slice(0, 200_000) : s);
    child.stdout.on('data', (d) => { out = cap(out + d); });
    child.stderr.on('data', (d) => { errOut = cap(errOut + d); });
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: timedOut ? 124 : code, timedOut, stdout: out, stderr: errOut }); });
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: 127, timedOut: false, stdout: out, stderr: String(e.message) }); });
    if (input != null) { child.stdin.on('error', () => {}); child.stdin.end(input); }
  });
}

export const git = (cwd, args, timeoutMs = 10000) =>
  run('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], { cwd, timeoutMs });

// Executa testes node:test sob o modelo de permissoes do Node: leitura somente no checkout,
// escrita somente em tmp dedicado, SEM processos filhos e SEM workers.
// LIMITE CONHECIDO: o modelo de permissoes do Node 22 nao bloqueia rede; a revisao estatica
// rejeita codigo gerado que importe modulos de rede/processos (ver review.js).
export async function runTestsConfined(checkoutRoot, { timeoutMs, tmpDir }) {
  const testDir = path.join(checkoutRoot, 'test');
  const files = fs.existsSync(testDir) ? fs.readdirSync(testDir).filter((f) => f.endsWith('.test.js')).sort() : [];
  const results = [];
  fs.mkdirSync(tmpDir, { recursive: true });
  for (const f of files) {
    const r = await run(process.execPath, [
      '--permission', `--allow-fs-read=${checkoutRoot}`, `--allow-fs-write=${tmpDir}`, `--allow-fs-read=${tmpDir}`,
      '--disable-warning=ExperimentalWarning', '--test-reporter=tap', path.join('test', f),
    ], { cwd: checkoutRoot, timeoutMs, env: { TMPDIR: tmpDir } });
    results.push({ file: f, code: r.code, timedOut: r.timedOut, tap: r.stdout, stderr: r.stderr.slice(0, 2000) });
  }
  return parseTap(results);
}

export function parseTap(results) {
  const tests = [];
  for (const r of results) {
    for (const line of r.tap.split('\n')) {
      const m = /^\s*(not ok|ok) \d+ - (.+?)(?: # .*)?$/.exec(line);
      if (m) tests.push({ file: r.file, name: m[2].trim(), pass: m[1] === 'ok' });
    }
  }
  // subtestes tap do node:test podem repetir o resumo do arquivo; mantemos so nomes com ID de criterio ou todos?
  const ok = results.length > 0 && results.every((r) => r.code === 0) && !tests.some((t) => !t.pass);
  return { ok, files: results.map(({ file, code, timedOut }) => ({ file, code, timedOut })), tests, stderr: results.map((r) => r.stderr).join('\n').trim() };
}

// Fabrica de ferramentas ligadas a UMA tarefa: cada uso confere autorizacao, cancelamento e limites.
export function makeTools({ profile, grant, task, limits, checkoutRoot, tmpDir, checkCancel, putArtifact }) {
  const gate = (name) => {
    checkCancel();
    const a = authorizeTool(profile, grant, name, task);
    if (!a.allowed) throw new ToolDenied(name, a.reason);
  };
  return {
    async fs_write(rel, content) {
      gate('fs_write');
      const patterns = (profile.writable?.length || profile.team ? profile.writable : DEFAULT_WRITABLE) ?? [];
      if (!patterns.some((p) => new RegExp(p).test(rel))) throw new ToolDenied('fs_write', 'PATH_NOT_WRITABLE');
      if (Buffer.byteLength(content) > limits.maxFileBytes) throw new ToolDenied('fs_write', 'FILE_TOO_LARGE');
      const abs = safeResolve(checkoutRoot, rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, content, 'utf8');
    },
    async fs_read(rel) {
      gate('fs_read');
      return fs.readFileSync(safeResolve(checkoutRoot, rel), 'utf8');
    },
    async run_tests() {
      gate('run_tests');
      return runTestsConfined(checkoutRoot, { timeoutMs: limits.testTimeoutMs, tmpDir });
    },
    async git_commit(message, trailer) {
      gate('git_commit');
      await git(checkoutRoot, ['add', '-A']);
      const r = await git(checkoutRoot, ['-c', `user.name=${profile.agentId}`, '-c', 'user.email=agent@tdc.invalid', 'commit', '-q', '--allow-empty', '-m', `${message}\n\n${trailer}`]);
      if (r.code !== 0) throw new Error(`git commit falhou: ${r.stderr}`);
      return (await git(checkoutRoot, ['rev-parse', 'HEAD'])).stdout.trim();
    },
    async put_artifact(kind, name, content) {
      gate('put_artifact');
      return putArtifact(kind, name, content);
    },
  };
}

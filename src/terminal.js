// Terminal e tarefas do workspace (TDC-CAP-05-05 Terminal Center / 02-02 Code Workspace). Terminal REAL, mas AUTORIZADO e CONTIDO:
// sem shell (nada de pipes, redirecionamentos, substituicao), lista fechada de comandos, arvore do commit materializada em pasta efemera
// SOMENTE LEITURA, processo Node com --permission (le so a pasta; sem escrita, sem processos filhos, sem workers), tempo e memoria limitados,
// ambiente vazio (nenhum segredo herdado), saida limitada e redigida, tudo registrado. Isolamento de REDE real: namespace de rede vazio via unshare -rn
// (src/isolate.js), fail-closed; sem ele a execucao e recusada. Por isso so papeis owner/member executam, e o historico e auditado.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { wrapSpawn, isolationState } from './isolate.js';
import { ensureWorkspace, listFiles, readFile, log as wsLog } from './workspace.js';

export const TERM_LIMITS = Object.freeze({ timeoutMs: 10_000, outputBytes: 64_000, command: 300, tokens: 16, concurrent: 2, memoryMb: 96, tests: 40 });
const bad = (code, m) => Object.assign(new Error(m ?? code), { code, detail: { reason: m ?? code } });
const META = /[;&|<>`$(){}\\*?\n\r"'!#~\[\]]/; const ARG = /^[\w.\-=:\/@+]+$/;
const SECRET_G = /(-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(-----END [A-Z ]*PRIVATE KEY-----|$)|\bsk-[A-Za-z0-9_-]{20,}|\bghp_[A-Za-z0-9]{30,}|\bAKIA[0-9A-Z]{16}\b|xox[abp]-[A-Za-z0-9-]{10,})/g;
export const redact = (t) => String(t).replace(SECRET_G, '[REDIGIDO]');
const running = new Map(); // org -> n

export const COMMANDS = Object.freeze([
  { cmd: 'help', usage: 'help', about: 'lista os comandos autorizados' },
  { cmd: 'ls', usage: 'ls [pasta]', about: 'lista arquivos da branch' },
  { cmd: 'cat', usage: 'cat <arquivo>', about: 'mostra um arquivo de texto' },
  { cmd: 'tree', usage: 'tree', about: 'árvore completa da branch' },
  { cmd: 'git', usage: 'git log | git branch', about: 'histórico e branches do workspace' },
  { cmd: 'node', usage: 'node <arquivo.js> [args] | node --check <arquivo.js>', about: 'executa/valida JavaScript em processo contido' },
  { cmd: 'test', usage: 'test [arquivo.test.js ...]', about: 'roda os arquivos *.test.js (node:test) um a um' },
  { cmd: 'run', usage: 'run <tarefa>', about: 'executa uma tarefa salva do projeto' },
]);

export function parse(command) {
  if (typeof command !== 'string' || !command.trim() || command.length > TERM_LIMITS.command) throw bad('BAD_REQUEST', `comando obrigatório (até ${TERM_LIMITS.command} caracteres)`);
  if (META.test(command)) throw bad('COMMAND_NOT_ALLOWED', 'este terminal não usa shell: pipes, redirecionamentos, aspas e substituições não são aceitos');
  const t = command.trim().split(/\s+/); if (t.length > TERM_LIMITS.tokens) throw bad('BAD_REQUEST', 'argumentos demais');
  const [cmd, ...args] = t; if (!COMMANDS.some((c) => c.cmd === cmd)) throw bad('COMMAND_NOT_ALLOWED', `comando "${cmd.slice(0, 30)}" não autorizado. Use help.`);
  for (const a of args) if (!ARG.test(a) || a.includes('..')) throw bad('COMMAND_NOT_ALLOWED', 'argumento inválido (apenas caracteres simples e caminhos relativos)');
  return { cmd, args };
}

function exec(engine, dir, file, args, deadline, pre = []) {
  return new Promise((resolve) => {
    const started = Date.now();
    const w = wrapSpawn(engine, process.execPath, ['--permission', `--allow-fs-read=${dir}`, `--max-old-space-size=${TERM_LIMITS.memoryMb}`, ...pre, path.join(dir, file), ...args]);
    const child = spawn(w.exe, w.args, { cwd: dir, env: { NODE_ENV: 'sandbox', TDC_TERMINAL: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = ''; let truncated = false; let timedOut = false;
    const take = (b) => { if (out.length < TERM_LIMITS.outputBytes) out += b.toString('utf8'); else truncated = true; };
    child.stdout.on('data', take); child.stderr.on('data', take);
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, Math.max(500, deadline - started));
    child.on('error', (e) => { clearTimeout(timer); resolve({ code: 127, out: `falha ao iniciar: ${e.code ?? 'erro'}`, truncated, timedOut }); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code: code ?? 1, out, truncated, timedOut }); });
  });
}

export async function runCommand(engine, principal, projectId, { command, branch = 'main' }) {
  engine._assert(principal, 'ws.run', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId); const db = engine.db;
  if (db.prepare('SELECT archived_at FROM project_meta WHERE project_id=?').get(p.id)?.archived_at) throw bad('CONFLICT', 'projeto arquivado: somente leitura');
  let { cmd, args } = parse(command); let label = command.trim().replace(/\s+/g, ' ');
  if (cmd === 'run') { // tarefa salva: expande para o comando real (e revalida)
    if (args.length !== 1) throw bad('BAD_REQUEST', 'use: run <tarefa>');
    const t = db.prepare('SELECT command FROM ws_tasks WHERE project_id=? AND name=?').get(p.id, args[0]); if (!t) throw bad('NOT_FOUND', 'tarefa');
    ({ cmd, args } = parse(t.command)); if (cmd === 'run') throw bad('BAD_REQUEST', 'tarefa não pode chamar outra tarefa');
  }
  const snap = listFiles(engine, principal, p.id, { branch }); const commit = snap.commit; const t0 = Date.now(); let status = 'ok'; let code = 0; let output = ''; let truncated = false;
  const tree = snap.files.map((f) => f.path);
  try {
    if (cmd === 'help') output = COMMANDS.map((c) => `${c.usage.padEnd(48)} ${c.about}`).join('\n');
    else if (cmd === 'ls') { const dir = args[0] ? `${args[0].replace(/\/$/, '')}/` : ''; const set = new Set(); for (const f of tree) if (f.startsWith(dir)) { const rest = f.slice(dir.length); set.add(rest.includes('/') ? `${rest.split('/')[0]}/` : rest); } if (!set.size && dir) throw bad('NOT_FOUND', 'pasta vazia ou inexistente'); output = [...set].sort().join('\n') || '(vazio)'; }
    else if (cmd === 'tree') output = tree.join('\n') || '(vazio)';
    else if (cmd === 'cat') { if (args.length !== 1) throw bad('BAD_REQUEST', 'use: cat <arquivo>'); const f = readFile(engine, principal, p.id, args[0], { branch }); if (f.binary) throw bad('BAD_REQUEST', 'arquivo binário'); output = f.content; }
    else if (cmd === 'git') {
      if (args[0] === 'log') output = wsLog(engine, principal, p.id, { branch, limit: 30 }).map((c) => `${c.id.slice(0, 12)}  ${c.createdAt.slice(0, 19)}  ${c.kind.padEnd(7)} ${c.message}`).join('\n');
      else if (args[0] === 'branch') output = db.prepare('SELECT name,head FROM ws_branches WHERE project_id=? ORDER BY name').all(p.id).map((b) => `${b.name === branch ? '*' : ' '} ${b.name}  ${b.head.slice(0, 12)}`).join('\n');
      else throw bad('COMMAND_NOT_ALLOWED', 'git aceita apenas: log, branch');
    } else { // node | test
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-term-'));
      try {
        for (const f of snap.files) { const full = path.join(dir, f.path); fs.mkdirSync(path.dirname(full), { recursive: true }); const r = readFile(engine, principal, p.id, f.path, { commit }); fs.writeFileSync(full, Buffer.from(r.content, r.encoding === 'base64' ? 'base64' : 'utf8'), { mode: 0o444 }); }
        const n = (running.get(p.org_id) ?? 0); if (n >= TERM_LIMITS.concurrent) throw bad('BUSY', 'muitas execuções simultâneas nesta organização; tente de novo');
        running.set(p.org_id, n + 1);
        try {
          const deadline = Date.now() + TERM_LIMITS.timeoutMs; const runs = [];
          if (cmd === 'node') {
            const check = args[0] === '--check'; const file = check ? args[1] : args[0]; if (!file || !tree.includes(file) || !/\.(m?js|cjs)$/.test(file)) throw bad('BAD_REQUEST', 'informe um arquivo .js/.mjs existente na branch');
            if (check) { const r = await exec(engine, dir, file, [], deadline, ['--check']); runs.push({ file, ...r, out: r.code === 0 ? `${file}: sintaxe válida\n` : r.out }); }
            else runs.push({ file, ...(await exec(engine, dir, file, args.slice(1), deadline)) });
          } else {
            const files = (args.length ? args : tree.filter((f) => /\.test\.m?js$/.test(f))).slice(0, TERM_LIMITS.tests); if (!files.length) throw bad('NOT_FOUND', 'nenhum arquivo *.test.js na branch'); for (const f of files) if (!tree.includes(f)) throw bad('NOT_FOUND', `arquivo de teste inexistente: ${f}`);
            for (const f of files) runs.push({ file: f, ...(await exec(engine, dir, f, [], deadline)) });
          }
          for (const r of runs) { output += (runs.length > 1 ? `── ${r.file} (saída ${r.code})\n` : '') + r.out + (r.out && !r.out.endsWith('\n') ? '\n' : ''); truncated ||= r.truncated; if (r.timedOut) status = 'timeout'; else if (r.code !== 0 && status === 'ok') status = 'failed'; if (r.code !== 0) code = r.code; }
        } finally { running.set(p.org_id, Math.max(0, (running.get(p.org_id) ?? 1) - 1)); }
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  } catch (e) {
    if (e.code === 'BUSY' || e.code === 'COMMAND_NOT_ALLOWED' || e.code === 'ISOLATION_UNAVAILABLE') throw e;
    status = 'error'; code = 1; output = e.detail?.reason ?? e.message;
  }
  output = redact(output.replaceAll(os.tmpdir(), '/tmp')); if (output.length > TERM_LIMITS.outputBytes) { output = output.slice(0, TERM_LIMITS.outputBytes); truncated = true; }
  const id = newId('run'); const ms = Date.now() - t0;
  db.prepare('INSERT INTO ws_runs(id,org_id,project_id,command,branch,commit_id,status,exit_code,output,truncated,duration_ms,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, p.org_id, p.id, label, branch, commit, status, code, output, truncated ? 1 : 0, ms, principal.id, nowIso());
  audit(db, { actor: principal.id, orgId: p.org_id, action: 'ws.run', resource: `${p.id}:${cmd}`, decision: status === 'error' ? 'deny' : 'allow', reason: status, now: engine.now() });
  return { id, command: label, branch, commit, status, exitCode: code, output, truncated, durationMs: ms, isolation: isolationState().network };
}

export function history(engine, principal, projectId, { limit = 30 } = {}) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId);
  return engine.db.prepare('SELECT id,command,branch,commit_id commitId,status,exit_code exitCode,output,truncated,duration_ms durationMs,created_by createdBy,created_at createdAt FROM ws_runs WHERE project_id=? ORDER BY created_at DESC, rowid DESC LIMIT ?').all(p.id, Math.min(limit, 100)).map((r) => ({ ...r, truncated: Boolean(r.truncated) }));
}
export function listTasks(engine, principal, projectId) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId);
  return engine.db.prepare('SELECT id,name,command,created_by createdBy,created_at createdAt FROM ws_tasks WHERE project_id=? ORDER BY name').all(p.id);
}
export function saveTask(engine, principal, projectId, { name, command }) {
  engine._assert(principal, 'ws.write', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId);
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9._-]{0,39}$/.test(name)) throw bad('BAD_REQUEST', 'nome da tarefa: minúsculas, números, ponto, hífen (até 40)');
  const { cmd } = parse(command); if (cmd === 'run') throw bad('BAD_REQUEST', 'tarefa não pode chamar outra tarefa');
  const id = newId('tsk'); engine.db.prepare('INSERT INTO ws_tasks(id,org_id,project_id,name,command,created_by,created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT(project_id,name) DO UPDATE SET command=excluded.command').run(id, p.org_id, p.id, name, command.trim().replace(/\s+/g, ' '), principal.id, nowIso());
  audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'ws.task.save', resource: `${p.id}:${name}`, decision: 'allow', now: engine.now() });
  return listTasks(engine, principal, p.id);
}
export function deleteTask(engine, principal, projectId, name) {
  engine._assert(principal, 'ws.write', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId);
  if (!engine.db.prepare('DELETE FROM ws_tasks WHERE project_id=? AND name=? RETURNING id').get(p.id, name)) throw bad('NOT_FOUND', 'tarefa'); return listTasks(engine, principal, p.id);
}

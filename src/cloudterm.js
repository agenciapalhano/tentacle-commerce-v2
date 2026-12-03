// Cloud Terminal Engine (TDC-CAP-05-06): sessoes interativas PERSISTENTES sobre o terminal contido ja existente (terminal.js).
// Reaproveita parse/lista fechada de comandos, isolamento de rede (unshare -rn, fail-closed), redacao de segredos e limites.
// Acrescenta: sessao com fila de comandos, saida em pedacos (reconexao por cursor `after`), cancelamento por API (SIGKILL do processo),
// gerenciamento de processos (lista/encerra), expiracao por ociosidade e reconciliacao apos reinicio (comando em andamento vira "interrompido").
// LIMITE HONESTO: nao ha shell nem PTY; e um terminal de comandos autorizados, nao um shell de proposito geral.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { wrapSpawn, isolationState } from './isolate.js';
import { parse, redact, runCommand, TERM_LIMITS } from './terminal.js';
import { ensureWorkspace, listFiles, readFile } from './workspace.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code, detail: { reason: m ?? code } });
export const CT_LIMITS = Object.freeze({ openPerOrg: 5, queued: 8, idleMinutes: 30, cmdTimeoutMs: 30_000, outputBytes: 128_000, memoryMb: 96 });
const live = new Map(); // cmdId -> { child, cancelled }
const chains = new Map(); // sessionId -> Promise (fila serial por sessao)

const sess = (engine, principal, id, action = 'ws.read') => {
  engine._assert(principal, action, { orgId: principal.orgId });
  const s = engine.db.prepare('SELECT * FROM ct_sessions WHERE id=?').get(id);
  if (!s || s.org_id !== principal.orgId) throw bad('NOT_FOUND', 'sessão');
  return s;
};
const shapeS = (s) => ({ id: s.id, projectId: s.project_id, branch: s.branch, status: s.status, createdBy: s.created_by, createdAt: s.created_at, lastAt: s.last_at, closedAt: s.closed_at });
const shapeC = (c) => ({ id: c.id, seq: c.seq, command: c.command, status: c.status, exitCode: c.exit_code, queuedAt: c.queued_at, startedAt: c.started_at, endedAt: c.ended_at, createdBy: c.created_by });

export function expireIdle(engine, now = Date.now()) {
  const cut = new Date(now - CT_LIMITS.idleMinutes * 60_000).toISOString(); let n = 0;
  for (const s of engine.db.prepare("SELECT id FROM ct_sessions WHERE status='open' AND last_at < ?").all(cut)) { closeInternal(engine, s.id, 'expired'); n += 1; }
  return n;
}
function closeInternal(engine, id, status) {
  for (const c of engine.db.prepare("SELECT id FROM ct_cmds WHERE session_id=? AND status IN ('queued','running')").all(id)) { const l = live.get(c.id); if (l) { l.cancelled = true; try { l.child.kill('SIGKILL'); } catch { /* ja encerrado */ } } else engine.db.prepare("UPDATE ct_cmds SET status='cancelled', ended_at=? WHERE id=?").run(nowIso(), c.id); }
  engine.db.prepare('UPDATE ct_sessions SET status=?, closed_at=? WHERE id=?').run(status, nowIso(), id);
}
// Apos reinicio do servidor nenhum processo filho sobrevive: o que estava rodando/na fila fica "interrompido" (nunca "ok").
export function reconcileCloudTerm(engine) {
  const r = engine.db.prepare("UPDATE ct_cmds SET status='interrupted', ended_at=? WHERE status IN ('queued','running')").run(nowIso());
  return Number(r.changes ?? 0);
}

export function openSession(engine, principal, projectId, { branch = 'main' } = {}) {
  engine._assert(principal, 'ws.run', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId);
  if (!isolationState().ok && (engine.isolation ?? 'required') === 'required') throw bad('ISOLATION_UNAVAILABLE', 'isolamento de rede indisponível; sessão recusada (fail-closed)');
  expireIdle(engine);
  const n = engine.db.prepare("SELECT COUNT(*) c FROM ct_sessions WHERE org_id=? AND status='open'").get(p.org_id).c;
  if (n >= CT_LIMITS.openPerOrg) throw bad('BUSY', `limite de ${CT_LIMITS.openPerOrg} sessões abertas por organização`);
  if (typeof branch !== 'string' || !/^[\w./-]{1,60}$/.test(branch)) throw bad('BAD_REQUEST', 'branch');
  const id = newId('cts'); const at = nowIso();
  engine.db.prepare('INSERT INTO ct_sessions(id,org_id,project_id,branch,status,created_by,created_at,last_at) VALUES (?,?,?,?,?,?,?,?)').run(id, p.org_id, p.id, branch, 'open', principal.id, at, at);
  audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'cterm.open', resource: id, decision: 'allow', now: engine.now() });
  return shapeS(engine.db.prepare('SELECT * FROM ct_sessions WHERE id=?').get(id));
}
export function listSessions(engine, principal, { projectId } = {}) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId });
  const rows = projectId ? engine.db.prepare('SELECT * FROM ct_sessions WHERE org_id=? AND project_id=? ORDER BY created_at DESC, rowid DESC LIMIT 50').all(principal.orgId, projectId) : engine.db.prepare('SELECT * FROM ct_sessions WHERE org_id=? ORDER BY created_at DESC, rowid DESC LIMIT 50').all(principal.orgId);
  return rows.map(shapeS);
}
export function getSession(engine, principal, id) {
  const s = sess(engine, principal, id);
  return { ...shapeS(s), commands: engine.db.prepare('SELECT * FROM ct_cmds WHERE session_id=? ORDER BY seq DESC LIMIT 50').all(id).map(shapeC).reverse() };
}
export function closeSession(engine, principal, id) {
  const s = sess(engine, principal, id, 'ws.run'); if (s.status !== 'open') return shapeS(s);
  closeInternal(engine, id, 'closed'); audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'cterm.close', resource: id, decision: 'allow', now: engine.now() });
  return shapeS(engine.db.prepare('SELECT * FROM ct_sessions WHERE id=?').get(id));
}
// Saida a partir de um cursor: o cliente que caiu reconecta com o ultimo `id` recebido e nao perde nem repete nada.
export function output(engine, principal, id, { after = 0 } = {}) {
  sess(engine, principal, id); const a = Number(after) || 0;
  const chunks = engine.db.prepare('SELECT id,cmd_id cmdId,stream,text,at FROM ct_chunks WHERE session_id=? AND id>? ORDER BY id LIMIT 500').all(id, a);
  const cmds = engine.db.prepare('SELECT * FROM ct_cmds WHERE session_id=? ORDER BY seq DESC LIMIT 20').all(id).map(shapeC).reverse();
  return { cursor: chunks.length ? chunks[chunks.length - 1].id : a, chunks, commands: cmds, active: cmds.some((c) => ['queued', 'running'].includes(c.status)) };
}
const emit = (engine, s, cmdId, stream, text) => { if (!text) return; engine.db.prepare('INSERT INTO ct_chunks(session_id,cmd_id,stream,text,at) VALUES (?,?,?,?,?)').run(s.id, cmdId, stream, redact(String(text)).replaceAll(os.tmpdir(), '/tmp'), nowIso()); };

export function submit(engine, principal, id, { command }) {
  const s = sess(engine, principal, id, 'ws.run'); if (s.status !== 'open') throw bad('CONFLICT', 'sessão encerrada');
  const { cmd } = parse(command); const label = command.trim().replace(/\s+/g, ' '); // recusa antes de enfileirar (nada de shell)
  const queued = engine.db.prepare("SELECT COUNT(*) c FROM ct_cmds WHERE session_id=? AND status IN ('queued','running')").get(id).c;
  if (queued >= CT_LIMITS.queued) throw bad('BUSY', 'fila da sessão cheia');
  const seq = (engine.db.prepare('SELECT MAX(seq) m FROM ct_cmds WHERE session_id=?').get(id).m ?? 0) + 1; const cid = newId('ctc'); const at = nowIso();
  engine.db.prepare('INSERT INTO ct_cmds(id,session_id,org_id,seq,command,status,queued_at,created_by) VALUES (?,?,?,?,?,?,?,?)').run(cid, id, s.org_id, seq, label, 'queued', at, principal.id);
  engine.db.prepare('UPDATE ct_sessions SET last_at=? WHERE id=?').run(at, id);
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'cterm.submit', resource: `${id}:${cmd}`, decision: 'allow', now: engine.now() });
  const prev = chains.get(id) ?? Promise.resolve();
  const job = prev.then(() => execute(engine, principal, s, cid, label)).catch(() => {}).finally(() => { if (chains.get(id) === job) chains.delete(id); });
  chains.set(id, job);
  return shapeC(engine.db.prepare('SELECT * FROM ct_cmds WHERE id=?').get(cid));
}
export const settled = (id) => chains.get(id) ?? Promise.resolve(); // testes e shutdown aguardam a fila

async function execute(engine, principal, s, cid, label) {
  const db = engine.db; const row = () => db.prepare('SELECT * FROM ct_cmds WHERE id=?').get(cid);
  if (row().status !== 'queued') return; // cancelado enquanto esperava
  db.prepare("UPDATE ct_cmds SET status='running', started_at=? WHERE id=?").run(nowIso(), cid);
  const fin = (status, code) => { if (row().status === 'running') db.prepare('UPDATE ct_cmds SET status=?, exit_code=?, ended_at=?, pid=NULL WHERE id=?').run(status, code, nowIso(), cid); };
  const { cmd, args } = parse(label);
  try {
    if (!['node', 'test'].includes(cmd)) { // comandos de leitura: o terminal contido ja os executa e registra; aqui a saida vira pedacos
      const r = await runCommand(engine, principal, s.project_id, { command: label, branch: s.branch }); emit(engine, s, cid, 'stdout', r.output); fin(r.status === 'ok' ? 'ok' : 'failed', r.exitCode); return;
    }
    const snap = listFiles(engine, principal, s.project_id, { branch: s.branch }); const tree = snap.files.map((f) => f.path);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-ct-'));
    try {
      for (const f of snap.files) { const full = path.join(dir, f.path); fs.mkdirSync(path.dirname(full), { recursive: true }); const r = readFile(engine, principal, s.project_id, f.path, { commit: snap.commit }); fs.writeFileSync(full, Buffer.from(r.content, r.encoding === 'base64' ? 'base64' : 'utf8'), { mode: 0o444 }); }
      const files = cmd === 'node' ? [args[0]] : (args.length ? args : tree.filter((x) => /\.test\.m?js$/.test(x))).slice(0, TERM_LIMITS.tests);
      if (!files[0] || files.some((f) => !tree.includes(f) || !/\.(m?js|cjs)$/.test(f))) { emit(engine, s, cid, 'stderr', 'arquivo .js/.mjs inexistente na branch\n'); fin('failed', 1); return; }
      let worst = 0; let status = 'ok';
      for (const f of files) {
        if (row().status !== 'running') break;
        if (files.length > 1) emit(engine, s, cid, 'stdout', `── ${f}\n`);
        const r = await spawnContained(engine, s, cid, dir, f, cmd === 'node' ? args.slice(1) : []);
        if (r.cancelled) { fin('cancelled', null); return; }
        if (r.timedOut) { status = 'timeout'; worst = 124; break; }
        if (r.code !== 0) { status = 'failed'; worst = r.code; }
      }
      fin(status, worst);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  } catch (e) { emit(engine, s, cid, 'stderr', `${e.detail?.reason ?? e.message}\n`); fin('failed', 1); }
}
function spawnContained(engine, s, cid, dir, file, args) {
  return new Promise((resolve) => {
    const w = wrapSpawn(engine, process.execPath, ['--permission', `--allow-fs-read=${dir}`, `--max-old-space-size=${CT_LIMITS.memoryMb}`, path.join(dir, file), ...args]);
    const child = spawn(w.exe, w.args, { cwd: dir, env: { NODE_ENV: 'sandbox', TDC_TERMINAL: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    const st = { child, cancelled: false }; live.set(cid, st); engine.db.prepare('UPDATE ct_cmds SET pid=? WHERE id=?').run(child.pid ?? null, cid);
    let bytes = 0; let timedOut = false;
    const take = (stream) => (b) => { bytes += b.length; if (bytes <= CT_LIMITS.outputBytes) emit(engine, s, cid, stream, b.toString('utf8')); else if (bytes - b.length <= CT_LIMITS.outputBytes) emit(engine, s, cid, 'stderr', '\n[saída truncada]\n'); };
    child.stdout.on('data', take('stdout')); child.stderr.on('data', take('stderr'));
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, CT_LIMITS.cmdTimeoutMs);
    child.on('error', () => { clearTimeout(timer); live.delete(cid); resolve({ code: 127 }); });
    child.on('close', (code) => { clearTimeout(timer); live.delete(cid); resolve({ code: code ?? 1, timedOut, cancelled: st.cancelled }); });
  });
}
// Cancelamento por API: derruba o processo em execucao ou remove da fila. Idempotente.
export function cancel(engine, principal, id, cmdId) {
  const s = sess(engine, principal, id, 'ws.run'); const c = engine.db.prepare('SELECT * FROM ct_cmds WHERE id=? AND session_id=?').get(cmdId, id); if (!c) throw bad('NOT_FOUND', 'comando');
  if (!['queued', 'running'].includes(c.status)) return { ...shapeC(c), replayed: true };
  const l = live.get(cmdId);
  if (l) { l.cancelled = true; try { l.child.kill('SIGKILL'); } catch { /* ja encerrado */ } } else engine.db.prepare("UPDATE ct_cmds SET status='cancelled', ended_at=? WHERE id=? AND status='queued'").run(nowIso(), cmdId);
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'cterm.cancel', resource: `${id}:${cmdId}`, decision: 'allow', now: engine.now() });
  return { ...shapeC(engine.db.prepare('SELECT * FROM ct_cmds WHERE id=?').get(cmdId)), replayed: false };
}
// Gerenciamento de processos: so os desta organizacao, so os que este motor iniciou.
export function processes(engine, principal) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId });
  return engine.db.prepare("SELECT c.id cmdId, c.session_id sessionId, c.command, c.pid, c.started_at startedAt, c.status FROM ct_cmds c WHERE c.org_id=? AND c.status='running' ORDER BY c.started_at").all(principal.orgId).map((r) => ({ ...r, alive: live.has(r.cmdId) }));
}
export function engineStats(engine, principal) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId });
  const by = Object.fromEntries(engine.db.prepare('SELECT status, COUNT(*) n FROM ct_cmds WHERE org_id=? GROUP BY status').all(principal.orgId).map((r) => [r.status, r.n]));
  return { sessions: engine.db.prepare("SELECT COUNT(*) c FROM ct_sessions WHERE org_id=? AND status='open'").get(principal.orgId).c, commands: by, limits: CT_LIMITS, isolation: isolationState().network, note: 'Sem shell nem PTY: comandos autorizados, em processo contido, sem rede.' };
}

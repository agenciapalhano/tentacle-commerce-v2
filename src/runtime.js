// Ambientes EXECUTAVEIS (TDC-CAP-07-05 Sandbox, 07-06 Staging): uma release imutavel por (projeto, versao) roda como processo isolado.
// Contencao: Node --permission (le so a pasta da release, escreve so na pasta de dados do ambiente; sem processos filhos, workers ou addons),
// memoria limitada, porta propria em 127.0.0.1, saude conferida antes de marcar "running". LIMITE HONESTO: o modelo de permissoes do Node
// nao bloqueia rede; em producao o isolamento de rede vem do container/rede do ambiente (deploy/). Por isso iniciar exige proprietario/aprovador
// e, em Staging, MFA. O app executado NAO e servido na mesma origem do painel (nao ha proxy), evitando roubo de sessao por codigo de projeto.
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { newId, nowIso } from './db.js';
import { ENVIRONMENTS } from './config.js';
import { audit } from './audit.js';
import { promote } from './registry.js';
import { assertControl, runningApps, limitSpawn, provisionDb } from './envs4.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const LIMITS = Object.freeze({ files: 50, totalBytes: 1_000_000, fileBytes: 400_000, healthMs: 10_000, logBytes: 200_000 });
const children = new Map(); // `${projectId}:${env}` -> ChildProcess (somente neste processo)
process.on('exit', () => { for (const c of children.values()) { try { c.kill('SIGKILL'); } catch { /* ja encerrado */ } } }); // nao deixa apps orfaos

const proj = (engine, principal, projectId) => { const p = engine.db.prepare('SELECT * FROM projects WHERE id=?').get(projectId); if (!p || p.org_id !== principal.orgId) throw bad('NOT_FOUND'); return p; };
const home = (engine) => { if (!engine.runtimeHome) throw bad('RUNTIME_NOT_CONFIGURED', 'pasta de runtime nao configurada'); return engine.runtimeHome; };
const safeRel = (p) => typeof p === 'string' && p.length <= 120 && !p.startsWith('/') && !p.includes('\\') && p.split('/').every((x) => x && x !== '.' && x !== '..' && /^[\w.\-]+$/.test(x));

export function createRelease(engine, principal, projectId, { version, entry, files }) {
  const p = proj(engine, principal, projectId);
  engine._assert(principal, 'release.create', { orgId: p.org_id });
  if (typeof version !== 'string' || !/^[\w.\-]{1,40}$/.test(version)) throw bad('BAD_REQUEST', 'version');
  if (!files || typeof files !== 'object' || Array.isArray(files)) throw bad('BAD_REQUEST', 'files');
  const names = Object.keys(files);
  if (!names.length || names.length > LIMITS.files || !names.every(safeRel)) throw bad('BAD_REQUEST', 'files');
  if (typeof entry !== 'string' || !safeRel(entry) || !/\.(m?js)$/.test(entry) || !(entry in files)) throw bad('BAD_REQUEST', 'entry');
  let total = 0;
  for (const n of names) { if (typeof files[n] !== 'string' || Buffer.byteLength(files[n]) > LIMITS.fileBytes) throw bad('BAD_REQUEST', 'arquivo grande demais'); total += Buffer.byteLength(files[n]); }
  if (total > LIMITS.totalBytes) throw bad('BAD_REQUEST', 'release grande demais');
  const sha = crypto.createHash('sha256'); for (const n of names.sort()) sha.update(`${n}\0${files[n]}\0`);
  const id = newId('rel'); const dir = path.join(home(engine), 'releases', p.org_id, p.id, version);
  if (engine.db.prepare('SELECT 1 FROM releases WHERE project_id=? AND version=?').get(p.id, version)) throw bad('CONFLICT', 'release imutavel: versao ja existe');
  fs.mkdirSync(dir, { recursive: true });
  for (const n of names) { const f = path.join(dir, n); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, files[n], { mode: 0o444 }); }
  engine.db.prepare('INSERT INTO releases(id,org_id,project_id,version,entry,sha256,files,bytes,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, p.org_id, p.id, version, entry, sha.digest('hex'), names.length, total, principal.id, nowIso());
  audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'release.create', resource: `${p.id}@${version}`, decision: 'allow', now: engine.now() });
  return { id, version, entry, files: names.length, bytes: total };
}
export function listReleases(engine, principal, projectId) {
  const p = proj(engine, principal, projectId); engine._assert(principal, 'runtime.read', { orgId: p.org_id });
  return engine.db.prepare('SELECT id,version,entry,sha256,files,bytes,created_by createdBy,created_at createdAt FROM releases WHERE project_id=? ORDER BY created_at DESC, rowid DESC').all(p.id);
}

const freePort = () => new Promise((res, rej) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => res(port)); }); s.on('error', rej); });
const probe = (port) => new Promise((resolve) => { const r = http.get({ host: '127.0.0.1', port, path: '/healthz', timeout: 1500 }, (x) => { x.resume(); resolve(x.statusCode === 200); }); r.on('error', () => resolve(false)); r.on('timeout', () => { r.destroy(); resolve(false); }); });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

export async function startRuntime(engine, principal, projectId, environment) {
  const p = proj(engine, principal, projectId);
  if (!ENVIRONMENTS.includes(environment)) throw bad('BAD_REQUEST', 'ambiente');
  engine._assert(principal, 'runtime.control', { orgId: p.org_id, critical: environment === 'staging' });
  const pl = engine.db.prepare('SELECT version FROM placements WHERE project_id=? AND environment=?').get(p.id, environment);
  if (!pl) throw bad('NOT_PLACED', 'promova o projeto a este ambiente antes de iniciar');
  const rel = engine.db.prepare('SELECT * FROM releases WHERE project_id=? AND version=?').get(p.id, pl.version);
  if (!rel) throw bad('RELEASE_MISSING', `nao ha release para a versao ${pl.version}`);
  const prof = assertControl(engine, principal, environment, p); // papeis do ambiente (perfil proprio)
  const k = `${p.id}:${environment}`;
  const cur = engine.db.prepare('SELECT * FROM runtimes WHERE project_id=? AND environment=?').get(p.id, environment);
  if (cur?.status === 'running' && cur.version === pl.version && children.has(k) && alive(cur.pid)) return { ...shapeR(cur), replayed: true };
  await stopRuntime(engine, principal, projectId, environment, { quiet: true });
  if (runningApps(engine, p.org_id, environment) >= prof.maxApps) throw bad('BUSY', `o ambiente ${environment} atingiu o limite de ${prof.maxApps} apps em execução (perfil do ambiente)`);
  const rdir = path.join(home(engine), 'releases', p.org_id, p.id, rel.version); const data = path.join(home(engine), 'data', environment, p.id); const logf = path.join(home(engine), 'logs', environment, `${p.id}.log`);
  fs.mkdirSync(data, { recursive: true }); fs.mkdirSync(path.dirname(logf), { recursive: true });
  const port = await freePort(); const log = fs.openSync(logf, 'a');
  const dbInfo = prof.dbEnabled ? provisionDb(data, environment, p.id) : null; // banco proprio do ambiente
  const sp = limitSpawn(process.execPath, ['--permission', `--allow-fs-read=${rdir}`, `--allow-fs-write=${data}`, `--max-old-space-size=${prof.memoryMb}`, path.join(rdir, rel.entry)], prof); // cota de CPU (prlimit)
  const child = spawn(sp.exe, sp.args, {
    cwd: data, stdio: ['ignore', log, log], env: { ...prof.vars, PATH: process.env.PATH, PORT: String(port), TDC_ENV: environment, TDC_DATA: data, ...(dbInfo ? { TDC_DB: dbInfo.file } : {}), NODE_ENV: 'production' },
  });
  fs.closeSync(log);
  children.set(k, child);
  const save = (status, extra = {}) => engine.db.prepare('INSERT INTO runtimes(project_id,environment,version,status,port,pid,started_at,stopped_at,last_error) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(project_id,environment) DO UPDATE SET version=excluded.version,status=excluded.status,port=excluded.port,pid=excluded.pid,started_at=excluded.started_at,stopped_at=excluded.stopped_at,last_error=excluded.last_error')
    .run(p.id, environment, rel.version, status, extra.port ?? null, extra.pid ?? null, extra.startedAt ?? null, extra.stoppedAt ?? null, extra.error ?? null);
  child.on('exit', (code, sig) => { if (children.get(k) === child) { children.delete(k); const r = engine.db.prepare('SELECT status FROM runtimes WHERE project_id=? AND environment=?').get(p.id, environment); if (r?.status === 'running') save('failed', { stoppedAt: nowIso(), error: `processo encerrou (codigo ${code}${sig ? `, sinal ${sig}` : ''})` }); } });
  let healthy = false; const t0 = Date.now();
  while (Date.now() - t0 < LIMITS.healthMs && alive(child.pid) && !child.exitCode) { if (await probe(port)) { healthy = true; break; } await new Promise((r) => setTimeout(r, 150)); }
  if (!healthy) { try { child.kill('SIGKILL'); } catch {} children.delete(k); save('failed', { stoppedAt: nowIso(), error: 'nao respondeu 200 em /healthz no prazo' }); audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'runtime.start', resource: `${p.id}@${environment}`, decision: 'deny', reason: 'UNHEALTHY', now: engine.now() }); throw bad('UNHEALTHY', 'o app nao ficou saudavel; veja os logs'); }
  save('running', { port, pid: child.pid, startedAt: nowIso() });
  audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'runtime.start', resource: `${p.id}@${environment}:${rel.version}`, decision: 'allow', now: engine.now() });
  return { ...shapeR(engine.db.prepare('SELECT * FROM runtimes WHERE project_id=? AND environment=?').get(p.id, environment)), replayed: false };
}

export async function stopRuntime(engine, principal, projectId, environment, { quiet = false } = {}) {
  const p = proj(engine, principal, projectId);
  engine._assert(principal, 'runtime.control', { orgId: p.org_id, critical: environment === 'staging' && !quiet });
  if (!quiet) assertControl(engine, principal, environment, p);
  const k = `${p.id}:${environment}`; const child = children.get(k); const row = engine.db.prepare('SELECT * FROM runtimes WHERE project_id=? AND environment=?').get(p.id, environment);
  if (child) { children.delete(k); await new Promise((res) => { child.once('exit', res); child.kill('SIGTERM'); setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 3000).unref(); }); }
  else if (row?.pid && alive(row.pid) && row.status === 'running' && procIsOurs(engine, row.pid, p)) { try { process.kill(row.pid, 'SIGTERM'); } catch {} }
  if (row && row.status !== 'stopped') engine.db.prepare("UPDATE runtimes SET status='stopped', stopped_at=?, pid=NULL, port=NULL WHERE project_id=? AND environment=?").run(nowIso(), p.id, environment);
  if (!quiet) audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'runtime.stop', resource: `${p.id}@${environment}`, decision: 'allow', now: engine.now() });
  return shapeR(engine.db.prepare('SELECT * FROM runtimes WHERE project_id=? AND environment=?').get(p.id, environment)) ?? { environment, status: 'stopped' };
}

// So encerra um pid antigo se a linha de comando ainda aponta para a pasta de releases do TDC (evita matar processo alheio por reuso de pid).
function procIsOurs(engine, pid, p) { try { return fs.readFileSync(`/proc/${pid}/cmdline`, 'utf8').includes(path.join(home(engine), 'releases', p.org_id, p.id)); } catch { return false; } }

// Ao subir o servidor: instancias marcadas "running" que nao pertencem a este processo viram "stopped" (ou ficam, se o pid ainda e nosso e vivo, sendo encerradas).
export function reconcileRuntimes(engine) {
  let fixed = 0;
  for (const r of engine.db.prepare("SELECT r.*, p.org_id FROM runtimes r JOIN projects p ON p.id=r.project_id WHERE r.status='running'").all()) {
    if (children.has(`${r.project_id}:${r.environment}`)) continue;
    if (r.pid && alive(r.pid) && procIsOurs(engine, r.pid, { org_id: r.org_id, id: r.project_id })) { try { process.kill(r.pid, 'SIGTERM'); } catch {} }
    engine.db.prepare("UPDATE runtimes SET status='stopped', stopped_at=?, pid=NULL, port=NULL, last_error='servidor reiniciado' WHERE project_id=? AND environment=?").run(nowIso(), r.project_id, r.environment); fixed += 1;
  }
  return fixed;
}

const shapeR = (r) => r && ({ environment: r.environment, version: r.version, status: r.status, port: r.port, startedAt: r.started_at, stoppedAt: r.stopped_at, error: r.last_error });
export function runtimeStatus(engine, principal, projectId) {
  const p = proj(engine, principal, projectId); engine._assert(principal, 'runtime.read', { orgId: p.org_id });
  const rows = Object.fromEntries(engine.db.prepare('SELECT * FROM runtimes WHERE project_id=?').all(p.id).map((r) => [r.environment, r]));
  const placed = Object.fromEntries(engine.db.prepare('SELECT environment, version FROM placements WHERE project_id=?').all(p.id).map((x) => [x.environment, x.version]));
  return ENVIRONMENTS.map((env) => ({ environment: env, placedVersion: placed[env] ?? null, ...(shapeR(rows[env]) ?? { status: 'stopped' }), outdated: Boolean(rows[env]?.status === 'running' && placed[env] && rows[env].version !== placed[env]) }));
}
export function runtimeLogs(engine, principal, projectId, environment) {
  const p = proj(engine, principal, projectId); engine._assert(principal, 'runtime.read', { orgId: p.org_id });
  if (!ENVIRONMENTS.includes(environment)) throw bad('BAD_REQUEST', 'ambiente');
  const f = path.join(home(engine), 'logs', environment, `${p.id}.log`);
  if (!fs.existsSync(f)) return { lines: [] };
  const st = fs.statSync(f); const fd = fs.openSync(f, 'r'); const len = Math.min(st.size, LIMITS.logBytes); const buf = Buffer.alloc(len); fs.readSync(fd, buf, 0, len, st.size - len); fs.closeSync(fd);
  return { lines: buf.toString('utf8').split('\n').slice(-200) };
}

// Rollback: volta o ambiente a versao anterior (a promocao anterior distinta) e reinicia. Idempotente por operationId.
export async function rollbackRuntime(engine, principal, projectId, environment, operationId) {
  const p = proj(engine, principal, projectId);
  engine._assert(principal, 'runtime.control', { orgId: p.org_id, critical: environment === 'staging' });
  const cur = engine.db.prepare('SELECT version FROM placements WHERE project_id=? AND environment=?').get(p.id, environment);
  const prev = engine.db.prepare("SELECT version FROM promotions WHERE project_id=? AND environment=? AND version<>? ORDER BY id DESC LIMIT 1").get(p.id, environment, cur?.version ?? '');
  if (!cur || !prev) throw bad('NOTHING_TO_ROLLBACK', 'nao ha versao anterior neste ambiente');
  promote(engine, principal, { projectId: p.id, environment, version: prev.version, operationId });
  const r = await startRuntime(engine, principal, p.id, environment);
  audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'runtime.rollback', resource: `${p.id}@${environment}:${cur.version}->${prev.version}`, decision: 'allow', now: engine.now() });
  return { ...r, rolledBackFrom: cur.version, rolledBackTo: prev.version };
}

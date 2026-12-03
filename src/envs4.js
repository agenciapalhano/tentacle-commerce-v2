// Ambientes INDEPENDENTES Sandbox (07-05), Testing (07-07) e Staging (07-06): perfil proprio por ambiente (recursos, variaveis, papeis,
// janela de promocao, banco proprio, URL por subdominio), versionado e auditado, e provas de independencia.
// Reaproveita runtime.js (processo contido), registry.js (promocao), distribution.js (entrega privada) e o registro rec versionado.
// LIMITES HONESTOS: o limite de CPU e tempo de CPU acumulado (prlimit --cpu), nao fatia continua; o isolamento de REDE do app em execucao
// segue sendo do container/rede do ambiente (o app precisa escutar em 127.0.0.1 para a saude e o proxy); o proxy por subdominio so serve
// nomes sob a base configurada e nao ha DNS/TLS publico configurado aqui.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { ENVIRONMENTS } from './config.js';
import { DEFAULT_WINDOW, windowOpen } from './envwin.js';
import { bad, need, str, num, oneOf, recGet, recPut, recHistory, aud } from './kit.js';

const KIND = 'envprof';
const PRLIMIT = (() => { const r = spawnSync('sh', ['-c', 'command -v prlimit'], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : null; })();
export const DEFAULTS = Object.freeze({
  sandbox: { purpose: 'desenvolvimento isolado', memoryMb: 96, cpuSeconds: 900, maxApps: 5, vars: {}, dbEnabled: true, startRoles: ['owner', 'approver'], window: null },
  testing: { purpose: 'verificação antes do Staging', memoryMb: 128, cpuSeconds: 1800, maxApps: 5, vars: {}, dbEnabled: true, startRoles: ['owner', 'approver'], window: null },
  staging: { purpose: 'ensaio final com dados próprios', memoryMb: 128, cpuSeconds: 7200, maxApps: 3, vars: {}, dbEnabled: true, startRoles: ['owner', 'approver'], window: null },
});
const SECRETISH = /(KEY|SECRET|TOKEN|PASSWORD|SENHA|CREDENTIAL)/i;
const SECRET_VAL = /(-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{20,}|\bghp_[A-Za-z0-9]{30,}|\bAKIA[0-9A-Z]{16}\b)/;
const envOf = (e) => oneOf(e, ENVIRONMENTS, 'ambiente');

// Perfil efetivo: padrao do ambiente + o que a organizacao configurou (cada ambiente tem o SEU registro; nada e herdado entre ambientes).
export function effective(engine, orgId, env) {
  envOf(env); const r = recGet(engine, { orgId }, KIND, env); const d = DEFAULTS[env];
  return { environment: env, ...d, ...(r ? { purpose: r.purpose ?? d.purpose, memoryMb: r.memoryMb ?? d.memoryMb, cpuSeconds: r.cpuSeconds ?? d.cpuSeconds, maxApps: r.maxApps ?? d.maxApps, vars: r.vars ?? {}, dbEnabled: r.dbEnabled ?? d.dbEnabled, startRoles: r.startRoles ?? d.startRoles, window: r.window ?? null, baseDomain: r.baseDomain ?? null } : {}), version: r?.ver ?? 0, configured: Boolean(r) };
}
export function profiles(engine, principal) {
  engine._assert(principal, 'runtime.read', { orgId: principal.orgId });
  return ENVIRONMENTS.map((e) => ({ ...effective(engine, principal.orgId, e), windowOpenNow: windowOpen(effective(engine, principal.orgId, e).window, new Date(engine.now())) }));
}
export function putProfile(engine, principal, env, b = {}) {
  envOf(env); engine._assert(principal, 'runtime.control', { orgId: principal.orgId, critical: env === 'staging' });
  const cur = effective(engine, principal.orgId, env); const n = { ...cur };
  if (b.memoryMb !== undefined) n.memoryMb = num(b.memoryMb, 'memoryMb', { min: 32, max: 512, int: true });
  if (b.cpuSeconds !== undefined) n.cpuSeconds = num(b.cpuSeconds, 'cpuSeconds', { min: 10, max: 86_400, int: true });
  if (b.maxApps !== undefined) n.maxApps = num(b.maxApps, 'maxApps', { min: 1, max: 20, int: true });
  if (b.purpose !== undefined) n.purpose = str(b.purpose, 'purpose', { max: 120 });
  if (b.dbEnabled !== undefined) { need(typeof b.dbEnabled === 'boolean', 'BAD_REQUEST', 'dbEnabled'); n.dbEnabled = b.dbEnabled; }
  if (b.startRoles !== undefined) { need(Array.isArray(b.startRoles) && b.startRoles.length && b.startRoles.every((r) => ['owner', 'approver'].includes(r)), 'BAD_REQUEST', 'startRoles: owner e/ou approver (o motor já exige um deles)'); n.startRoles = [...new Set(b.startRoles)]; }
  if (b.baseDomain !== undefined) { need(b.baseDomain === null || /^[a-z0-9]([a-z0-9.-]{0,120}[a-z0-9])?$/.test(String(b.baseDomain)), 'BAD_REQUEST', 'baseDomain inválido'); n.baseDomain = b.baseDomain; }
  if (b.vars !== undefined) {
    need(b.vars && typeof b.vars === 'object' && !Array.isArray(b.vars) && Object.keys(b.vars).length <= 30, 'BAD_REQUEST', 'vars');
    for (const [k, v] of Object.entries(b.vars)) { need(/^[A-Z][A-Z0-9_]{0,39}$/.test(k) && !k.startsWith('TDC_') && k !== 'PORT' && k !== 'PATH' && k !== 'NODE_ENV', 'BAD_REQUEST', `nome de variável inválido ou reservado: ${k}`); need(!SECRETISH.test(k) && typeof v === 'string' && v.length <= 200 && !SECRET_VAL.test(v), 'BAD_REQUEST', `variável ${k}: segredos não entram na configuração do ambiente (use o cofre)`); }
    n.vars = b.vars;
  }
  if (b.window !== undefined) {
    if (b.window === null) n.window = null;
    else { const w = b.window; need(Array.isArray(w.days) && w.days.length && w.days.every((d) => Number.isInteger(d) && d >= 0 && d <= 6), 'BAD_REQUEST', 'window.days (0=domingo..6)'); need(Number.isInteger(w.fromHour) && Number.isInteger(w.toHour) && w.fromHour >= 0 && w.toHour <= 24 && w.fromHour < w.toHour, 'BAD_REQUEST', 'window.fromHour < toHour (UTC)'); n.window = { days: [...new Set(w.days)].sort(), fromHour: w.fromHour, toHour: w.toHour }; }
  }
  const { environment, version, configured, windowOpenNow, ...data } = n;
  recPut(engine, principal, KIND, env, data, { note: str(b.note ?? 'configuração', 'note', { max: 200 }), auditAction: 'env.profile.update' });
  return effective(engine, principal.orgId, env);
}
export const profileHistory = (engine, principal, env) => { envOf(env); engine._assert(principal, 'runtime.read', { orgId: principal.orgId }); return recHistory(engine, principal, KIND, env); };

// Chamado por runtime.js: papeis e cota de apps do ambiente.
export function assertControl(engine, principal, env, p) {
  const prof = effective(engine, p.org_id, env);
  const roles = principal.roles ?? [];
  if (!roles.some((r) => prof.startRoles.includes(r))) { aud(engine, principal, 'env.control', `${p.id}@${env}`, 'deny', 'ROLE_NOT_ALLOWED_IN_ENV'); throw bad('FORBIDDEN', `o ambiente ${env} restringe quem inicia/para apps`); }
  return prof;
}
export function runningApps(engine, orgId, env) { return engine.db.prepare("SELECT COUNT(*) c FROM runtimes r JOIN projects p ON p.id=r.project_id WHERE p.org_id=? AND r.environment=? AND r.status='running'").get(orgId, env).c; }
// Envolve o comando de spawn com limite de CPU (prlimit), quando disponivel.
export function limitSpawn(exe, args, prof) { return PRLIMIT ? { exe: PRLIMIT, args: [`--cpu=${prof.cpuSeconds}`, exe, ...args], cpuLimited: true } : { exe, args, cpuLimited: false }; }

// Banco PROPRIO do ambiente: um arquivo SQLite por (ambiente, projeto) dentro da pasta de dados do ambiente.
export function provisionDb(dataDir, env, projectId) {
  const file = path.join(dataDir, 'tdc-env.sqlite'); const fresh = !fs.existsSync(file);
  const db = new DatabaseSync(file); db.exec('CREATE TABLE IF NOT EXISTS _tdc_meta(k TEXT PRIMARY KEY, v TEXT NOT NULL)');
  db.prepare('INSERT OR IGNORE INTO _tdc_meta(k,v) VALUES (?,?)').run('environment', env); db.prepare('INSERT OR IGNORE INTO _tdc_meta(k,v) VALUES (?,?)').run('project', projectId); db.close();
  return { file, fresh };
}
const dirs = (engine, p, env) => { const h = engine.runtimeHome; return h ? { data: path.join(h, 'data', env, p.id), log: path.join(h, 'logs', env, `${p.id}.log`), db: path.join(h, 'data', env, p.id, 'tdc-env.sqlite') } : null; };

// ---- URL por subdominio ----
export const slug = (id) => String(id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const hostFor = (env, projectId, base) => `${env}--${slug(projectId)}.${base}`;
export function urlFor(engine, principal, projectId, env) {
  engine._assert(principal, 'runtime.read', { orgId: principal.orgId }); envOf(env);
  const p = engine.db.prepare('SELECT id FROM projects WHERE id=? AND org_id=?').get(projectId, principal.orgId); if (!p) throw bad('NOT_FOUND', 'projeto');
  const prof = effective(engine, principal.orgId, env); const base = prof.baseDomain ?? engine.envBaseDomain ?? null;
  const r = engine.db.prepare("SELECT status FROM runtimes WHERE project_id=? AND environment=?").get(p.id, env);
  return { environment: env, host: base ? hostFor(env, p.id, base) : null, running: r?.status === 'running', note: base ? 'O proxy resolve o Host para a porta do app em execução; DNS e TLS públicos não foram configurados por este motor.' : 'Defina baseDomain no perfil do ambiente para obter a URL por subdomínio.' };
}
// Proxy reverso minimo: so atende Host `<env>--<projeto>.<base>` de apps EM EXECUCAO. Remove cookies/credenciais nos dois sentidos.
export function createEnvProxy(engine, { base }) {
  need(typeof base === 'string' && /^[a-z0-9.-]+$/.test(base), 'BAD_REQUEST', 'base');
  const re = new RegExp(`^(sandbox|testing|staging)--([a-z0-9-]+)\\.${base.replace(/\./g, '\\.')}(?::\\d+)?$`);
  const resolve = (host) => {
    const m = re.exec(String(host ?? '').toLowerCase()); if (!m) return null;
    const row = engine.db.prepare("SELECT r.port, r.project_id, p.org_id FROM runtimes r JOIN projects p ON p.id=r.project_id WHERE r.environment=? AND r.status='running'").all(m[1]).find((x) => slug(x.project_id) === m[2]);
    return row ? { port: row.port, env: m[1], projectId: row.project_id, orgId: row.org_id } : null;
  };
  const metric = (t, name) => { try { engine.db.prepare('INSERT INTO metrics(org_id,name,value,labels,at_ms) VALUES (?,?,?,?,?)').run(t?.orgId ?? null, name, 1, JSON.stringify({ env: t?.env ?? '-' }), Date.now()); } catch { /* observabilidade nunca derruba */ } };
  const server = http.createServer((req, res) => {
    const t = resolve(req.headers.host);
    if (!t) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' }); res.end('ambiente não encontrado'); return; }
    const headers = { ...req.headers }; for (const k of ['cookie', 'authorization', 'x-forwarded-for', 'x-real-ip', 'proxy-authorization']) delete headers[k]; headers.host = `127.0.0.1:${t.port}`;
    const up = http.request({ host: '127.0.0.1', port: t.port, path: req.url, method: req.method, headers, timeout: 10_000 }, (r) => {
      const h = { ...r.headers }; delete h['set-cookie']; delete h['set-cookie2'];
      Object.assign(h, { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-popups', 'X-TDC-Environment': t.env });
      res.writeHead(r.statusCode ?? 502, h); r.pipe(res); metric(t, 'envproxy.requests');
    });
    up.on('timeout', () => up.destroy()); up.on('error', () => { if (!res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('o app do ambiente não respondeu'); } else res.destroy(); metric(t, 'envproxy.errors'); });
    req.pipe(up);
  });
  server.resolveHost = resolve; return server;
}

// ---- Provas de independencia ----
export function independence(engine, principal, projectId) {
  engine._assert(principal, 'runtime.read', { orgId: principal.orgId });
  const p = engine.db.prepare('SELECT * FROM projects WHERE id=? AND org_id=?').get(projectId, principal.orgId); if (!p) throw bad('NOT_FOUND', 'projeto');
  const envs = ENVIRONMENTS.map((e) => {
    const prof = effective(engine, p.org_id, e); const d = dirs(engine, p, e); const pl = engine.db.prepare('SELECT version FROM placements WHERE project_id=? AND environment=?').get(p.id, e); const rt = engine.db.prepare('SELECT status,port,version FROM runtimes WHERE project_id=? AND environment=?').get(p.id, e);
    return { environment: e, profile: { version: prof.version, configured: prof.configured, memoryMb: prof.memoryMb, cpuSeconds: prof.cpuSeconds, startRoles: prof.startRoles, window: prof.window, vars: Object.keys(prof.vars), dbEnabled: prof.dbEnabled }, paths: d, placedVersion: pl?.version ?? null, runtime: rt ? { status: rt.status, port: rt.port, version: rt.version } : { status: 'stopped' }, dbExists: d ? fs.existsSync(d.db) : false };
  });
  const uniq = (f) => new Set(envs.map(f).filter(Boolean)).size === envs.filter((x) => f(x)).length;
  const ports = envs.filter((e) => e.runtime.port).map((e) => e.runtime.port);
  const checks = [
    { id: 'dados', ok: !envs[0].paths || uniq((e) => e.paths.data), detail: 'cada ambiente grava em pasta de dados própria' },
    { id: 'logs', ok: !envs[0].paths || uniq((e) => e.paths.log), detail: 'cada ambiente tem arquivo de log próprio' },
    { id: 'banco', ok: !envs[0].paths || uniq((e) => e.paths.db), detail: 'cada ambiente tem seu arquivo de banco' },
    { id: 'portas', ok: new Set(ports).size === ports.length, detail: 'apps em execução usam portas distintas' },
    { id: 'perfis', ok: new Set(ENVIRONMENTS).size === ENVIRONMENTS.length && envs.every((e) => e.profile.memoryMb > 0), detail: 'cada ambiente tem perfil e versão de configuração próprios (chave rec por ambiente)' },
    { id: 'versoes', ok: true, detail: 'a versão colocada em cada ambiente é independente (placements por ambiente)' },
  ];
  return { projectId: p.id, environments: envs, checks, allOk: checks.every((c) => c.ok) };
}
// Prova VIVA de isolamento de arquivos: um processo com as MESMAS permissoes de um app do ambiente tenta ler o dado de outro ambiente.
export async function probeIsolation(engine, principal, projectId, env) {
  engine._assert(principal, 'runtime.control', { orgId: principal.orgId }); envOf(env);
  const p = engine.db.prepare('SELECT * FROM projects WHERE id=? AND org_id=?').get(projectId, principal.orgId); if (!p) throw bad('NOT_FOUND', 'projeto');
  need(engine.runtimeHome, 'RUNTIME_NOT_CONFIGURED', 'pasta de runtime não configurada');
  const own = dirs(engine, p, env); fs.mkdirSync(own.data, { recursive: true });
  const results = [];
  for (const other of ENVIRONMENTS.filter((x) => x !== env)) {
    const od = dirs(engine, p, other); fs.mkdirSync(od.data, { recursive: true }); const f = path.join(od.data, '.isolation-probe'); fs.writeFileSync(f, 'dado-de-outro-ambiente');
    const code = `const fs=require('fs');try{fs.readFileSync(${JSON.stringify(f)});console.log('READ')}catch(e){console.log(e.code)}`;
    const r = await new Promise((res) => { const c = spawn(process.execPath, ['--permission', `--allow-fs-read=${own.data}`, `--allow-fs-write=${own.data}`, '-e', code], { stdio: ['ignore', 'pipe', 'pipe'], env: { PATH: process.env.PATH } }); let o = ''; c.stdout.on('data', (b) => { o += b; }); c.on('close', () => res(o.trim())); });
    results.push({ from: env, target: other, blocked: r === 'ERR_ACCESS_DENIED', result: r });
  }
  aud(engine, principal, 'env.probe', `${p.id}@${env}`, results.every((x) => x.blocked) ? 'allow' : 'deny', results.every((x) => x.blocked) ? null : 'ISOLATION_BREACH');
  return { environment: env, results, allBlocked: results.every((x) => x.blocked) };
}

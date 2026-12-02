import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { bootApi } from './api-helper.js';
import { reconcileRuntimes } from '../src/runtime.js';

const J = (r) => r.json;
const APP = (tag) => `import http from 'node:http'; import fs from 'node:fs';
const s = http.createServer((q, r) => {
  if (q.url === '/healthz') { r.end('ok'); return; }
  if (q.url === '/write') { try { fs.writeFileSync(process.env.TDC_DATA + '/ok.txt', 'x'); fs.writeFileSync('/tmp/fora-' + process.pid, 'x'); r.end('escreveu fora'); } catch (e) { r.end('bloqueado:' + e.code); } return; }
  if (q.url === '/read') { try { r.end(fs.readFileSync('/etc/hostname', 'utf8')); } catch (e) { r.end('bloqueado:' + e.code); } return; }
  if (q.url === '/spawn') { import('node:child_process').then((m) => { try { m.execSync('echo oi'); r.end('executou'); } catch (e) { r.end('bloqueado:' + e.code); } }); return; }
  r.end('${tag}');
});
s.listen(Number(process.env.PORT), '127.0.0.1');`;
const get = (port, p) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: p }, (x) => { let b = ''; x.on('data', (c) => (b += c)); x.on('end', () => res(b)); }).on('error', rej));
async function setup() {
  const a = await bootApi(); a.engine.runtimeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-rt-'));
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') };
  await a.mfa(T.owner, 'owner-a');
  const pid = J(await a.call('POST', '/api/projects', { token: T.member, body: { name: 'App executavel' } })).id;
  return { a, T, pid };
}
const rel = (a, t, pid, version, tag, extra = {}) => a.call('POST', `/api/projects/${pid}/releases`, { token: t, body: { version, entry: 'server.mjs', files: { 'server.mjs': APP(tag) }, ...extra } });
const prom = (a, t, pid, env, op, v) => a.call('POST', `/api/projects/${pid}/promote`, { token: t, headers: { 'Idempotency-Key': op }, body: { environment: env, version: v } });
const ctl = (a, t, pid, env, act, headers) => a.call('POST', `/api/projects/${pid}/runtime/${env}/${act}`, { token: t, headers });

test('[RUN-01] release: imutavel, validada (caminhos, tamanho, entrada), isolada por organizacao', async () => {
  const { a, T, pid } = await setup();
  try {
    assert.equal((await rel(a, T.viewer, pid, 'v1', 'a')).status, 403);
    assert.equal((await rel(a, T.member, pid, 'v1', 'a')).status, 201);
    assert.equal((await rel(a, T.member, pid, 'v1', 'b')).status, 409, 'versao ja existe: imutavel');
    for (const files of [{ '../fora.mjs': 'x' }, { '/abs.mjs': 'x' }, { 'a\\b.mjs': 'x' }, { 'ok.mjs': 5 }, {}]) assert.equal((await a.call('POST', `/api/projects/${pid}/releases`, { token: T.member, body: { version: 'v9', entry: 'ok.mjs', files } })).status, 400, JSON.stringify(files));
    assert.equal((await rel(a, T.member, pid, 'v2', 'a', { entry: 'nao-existe.mjs' })).status, 400);
    assert.equal((await rel(a, T.member, pid, 'v3', 'a', { entry: 'readme.txt', files: { 'readme.txt': 'x' } })).status, 400, 'entrada precisa ser .js/.mjs');
    assert.equal((await rel(a, T.other, pid, 'v4', 'a')).status, 404);
    assert.equal(J(await a.call('GET', `/api/projects/${pid}/releases`, { token: T.viewer })).length, 1);
  } finally { await a.close(); }
});

test('[RUN-02] sandbox executavel: so inicia promovido, com release e papel; saude conferida; para; staging exige MFA', async () => {
  const { a, T, pid } = await setup();
  try {
    assert.equal((await ctl(a, T.owner, pid, 'sandbox', 'start')).json.error.code, 'NOT_PLACED');
    await prom(a, T.owner, pid, 'sandbox', 'p1', 'v1');
    assert.equal((await ctl(a, T.owner, pid, 'sandbox', 'start')).json.error.code, 'RELEASE_MISSING');
    await rel(a, T.member, pid, 'v1', 'versao-1');
    assert.equal((await ctl(a, T.member, pid, 'sandbox', 'start')).status, 403, 'membro nao inicia');
    const s = await ctl(a, T.owner, pid, 'sandbox', 'start'); assert.equal(s.status, 200); assert.equal(s.json.status, 'running'); assert.equal(s.json.version, 'v1');
    assert.equal(await get(s.json.port, '/'), 'versao-1', 'o app responde de verdade');
    assert.equal((await ctl(a, T.owner, pid, 'sandbox', 'start')).json.replayed, true, 'idempotente');
    const st = J(await a.call('GET', `/api/projects/${pid}/runtime`, { token: T.viewer })); assert.equal(st.find((e) => e.environment === 'sandbox').status, 'running'); assert.equal(st.find((e) => e.environment === 'staging').status, 'stopped');
    assert.equal((await a.call('GET', `/api/projects/${pid}/runtime`, { token: T.other })).status, 404);
    const stop = await ctl(a, T.owner, pid, 'sandbox', 'stop'); assert.equal(stop.json.status, 'stopped');
    await assert.rejects(() => get(s.json.port, '/'), 'porta fechada apos parar');
    // staging: MFA
    await prom(a, T.owner, pid, 'staging', 'p2', 'v1');
    const fresh = await a.login('owner-a'); const nm = await ctl(a, fresh, pid, 'staging', 'start'); assert.equal(nm.status, 403); assert.equal(nm.json.error.code, 'MFA_REQUIRED');
    assert.equal((await ctl(a, T.owner, pid, 'staging', 'start')).json.status, 'running');
    assert.notEqual(J(await a.call('GET', `/api/projects/${pid}/runtime`, { token: T.viewer })).find((e) => e.environment === 'staging').port, null);
    await ctl(a, T.owner, pid, 'staging', 'stop');
  } finally { await ctl(a, T.owner, pid, 'sandbox', 'stop').catch(() => {}); await a.close(); }
});

test('[RUN-03] contencao: o app nao escreve fora da pasta de dados, nao le fora da release, nao cria processos', async () => {
  const { a, T, pid } = await setup();
  try {
    await rel(a, T.member, pid, 'v1', 'x'); await prom(a, T.owner, pid, 'sandbox', 'p1', 'v1');
    const s = (await ctl(a, T.owner, pid, 'sandbox', 'start')).json;
    assert.match(await get(s.port, '/write'), /bloqueado:ERR_ACCESS_DENIED/, 'escrever fora (e nao so em TDC_DATA) e negado');
    assert.ok(!fs.readdirSync('/tmp').some((f) => f.startsWith('fora-')), 'nada foi escrito fora');
    assert.match(await get(s.port, '/read'), /bloqueado:ERR_ACCESS_DENIED/, 'ler arquivo do sistema e negado');
    assert.match(await get(s.port, '/spawn'), /bloqueado:ERR_ACCESS_DENIED/, 'processo filho e negado');
    assert.ok(fs.existsSync(path.join(a.engine.runtimeHome, 'data', 'sandbox', pid, 'ok.txt')), 'pode escrever na propria pasta de dados');
    await ctl(a, T.owner, pid, 'sandbox', 'stop');
  } finally { await a.close(); }
});

test('[RUN-04] app que nao fica saudavel e recusado e marcado como falho; logs ficam visiveis; reconciliacao apos reinicio', async () => {
  const { a, T, pid } = await setup();
  try {
    await a.call('POST', `/api/projects/${pid}/releases`, { token: T.member, body: { version: 'v1', entry: 'boom.mjs', files: { 'boom.mjs': 'console.log("subiu com erro"); throw new Error("falha-proposital");' } } });
    await prom(a, T.owner, pid, 'sandbox', 'p1', 'v1');
    const r = await ctl(a, T.owner, pid, 'sandbox', 'start'); assert.equal(r.status, 502); assert.equal(r.json.error.code, 'UNHEALTHY');
    assert.equal(J(await a.call('GET', `/api/projects/${pid}/runtime`, { token: T.viewer })).find((e) => e.environment === 'sandbox').status, 'failed');
    const logs = J(await a.call('GET', `/api/projects/${pid}/runtime/sandbox/logs`, { token: T.viewer })).lines.join('\n'); assert.match(logs, /falha-proposital/);
    a.db.prepare("UPDATE runtimes SET status='running', pid=999999 WHERE project_id=?").run(pid);
    assert.equal(reconcileRuntimes(a.engine), 1); assert.equal(a.db.prepare('SELECT status FROM runtimes WHERE project_id=?').get(pid).status, 'stopped');
  } finally { await a.close(); }
});

test('[RUN-05] rollback: volta ao release anterior, reinicia e registra; versao nova no ambiente deixa a instancia desatualizada', async () => {
  const { a, T, pid } = await setup();
  try {
    await rel(a, T.member, pid, 'v1', 'um'); await rel(a, T.member, pid, 'v2', 'dois');
    await prom(a, T.owner, pid, 'sandbox', 'p1', 'v1'); const r1 = (await ctl(a, T.owner, pid, 'sandbox', 'start')).json; assert.equal(await get(r1.port, '/'), 'um');
    await prom(a, T.owner, pid, 'sandbox', 'p2', 'v2');
    assert.equal(J(await a.call('GET', `/api/projects/${pid}/runtime`, { token: T.viewer })).find((e) => e.environment === 'sandbox').outdated, true, 'rodando v1 mas o ambiente aponta v2');
    const r2 = (await ctl(a, T.owner, pid, 'sandbox', 'start')).json; assert.equal(await get(r2.port, '/'), 'dois'); assert.equal(r2.version, 'v2');
    await assert.rejects(() => get(r1.port, '/'), 'a instancia antiga foi parada');
    const rb = await ctl(a, T.owner, pid, 'sandbox', 'rollback', { 'Idempotency-Key': 'rb-1' }); assert.equal(rb.status, 200); assert.equal(rb.json.rolledBackFrom, 'v2'); assert.equal(rb.json.rolledBackTo, 'v1');
    assert.equal(await get(rb.json.port, '/'), 'um');
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='runtime.rollback'").get());
    await ctl(a, T.owner, pid, 'sandbox', 'stop');
    const none = await a.call('POST', `/api/projects/${J(await a.call('POST', '/api/projects', { token: T.member, body: { name: 'sem historico' } })).id}/runtime/sandbox/rollback`, { token: T.owner });
    assert.equal(none.status, 409);
  } finally { await ctl(a, T.owner, pid, 'sandbox', 'stop').catch(() => {}); await a.close(); }
});

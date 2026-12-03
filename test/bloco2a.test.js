import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bootApi } from './api-helper.js';
import { createUser } from './identity-shim.js';
import { isolationState } from '../src/isolate.js';
import { unzipFiles } from '../src/sources.js';
import { verifyManifest } from '../src/distribution.js';

async function setup() {
  const a = await bootApi(); a.engine.runtimeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-b2-'));
  a.users['approver-a'] = { ...createUser(a.engine.db, { id: 'approver-a', orgId: 'org-a', kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: 'org-a' };
  return { a, o: await a.login('owner-a'), m: await a.login('member-a'), v: await a.login('viewer-a'), x: await a.login('owner-b'), ap: await a.login('approver-a') };
}
const mk = async (a, t, name = 'App') => (await a.call('POST', '/api/projects', { token: t, body: { name, kind: 'project' } })).json.id;
const W = (id, s) => `/api/projects/${id}/ws/${s}`;
const wr = (p, c) => ({ op: 'write', path: p, content: c });
const commit = async (a, t, id, changes, message = 'm') => (await a.call('POST', W(id, 'commit'), { token: t, body: { message, changes } })).json;
const term = (a, t, id, command) => a.call('POST', W(id, 'term'), { token: t, body: { command } });

test('[ISO-01] terminal roda em namespace de rede vazio: rede externa impossivel, saida registra o isolamento', async () => {
  assert.equal(isolationState().ok, true, 'ambiente de teste precisa de unshare -rn');
  const { a, m } = await setup();
  try {
    const id = await mk(a, m);
    await commit(a, m, id, [wr('net.js', 'fetch("http://1.1.1.1").then(()=>console.log("REDE-ABERTA")).catch((e)=>console.log("BLOQUEADO", e.cause&&e.cause.code));\nconsole.log("ifaces", require("os").networkInterfaces ? Object.keys(require("os").networkInterfaces()).length : -1);'.replace('require("os")', 'process.getBuiltinModule("os")'))]);
    const r = (await term(a, m, id, 'node net.js')).json;
    assert.equal(r.status, 'ok'); assert.equal(r.isolation, 'netns'); assert.match(r.output, /BLOQUEADO/); assert.doesNotMatch(r.output, /REDE-ABERTA/);
    assert.match(r.output, /ifaces [01]/, 'sem interfaces externas');
    a.engine.isolation = 'required'; // fail-closed quando indisponivel
  } finally { await a.close(); }
});

test('[PRV-01] previa de app Node: executa contido, sonda rotas, registra e nunca alcanca a rede', async () => {
  const { a, m, v } = await setup();
  try {
    const id = await mk(a, m);
    const app = `const http=require('node:http');
http.createServer((q,r)=>{ if(q.url==='/healthz'){r.end('ok');return;} if(q.url==='/net'){ fetch('http://1.1.1.1').then(()=>r.end('REDE')).catch(()=>r.end('SEM-REDE')); return;} r.setHeader('content-type','text/html'); r.end('<h1>olá prévia</h1>'); }).listen(Number(process.env.PORT),'127.0.0.1',()=>console.log('up'));`;
    await commit(a, m, id, [wr('server.js', app)]);
    const r = (await a.call('POST', `/api/projects/${id}/preview`, { token: m, body: { probes: ['/', '/healthz', '/net', '/nao-existe'] } })); assert.equal(r.status, 201, r.text);
    assert.equal(r.json.status, 'ok'); assert.equal(r.json.started, true); assert.equal(r.json.isolation, 'netns');
    const by = Object.fromEntries(r.json.probes.map((p) => [p.path, p]));
    assert.match(by['/'].body, /olá prévia/); assert.equal(by['/healthz'].body, 'ok'); assert.equal(by['/net'].body, 'SEM-REDE');
    assert.match(by['/'].contentType, /text\/html/);
    const hist = (await a.call('GET', `/api/terminal-center/runs?projectId=${id}`, { token: m })).json; assert.ok(hist.some((h) => h.command.startsWith('preview server.js') && h.status === 'ok'), 'registrada no Terminal Center');
    assert.equal((await a.call('POST', `/api/projects/${id}/preview`, { token: v, body: {} })).status, 403, 'viewer nao executa');
    assert.equal((await a.call('POST', `/api/projects/${id}/preview`, { token: m, body: { probes: ['http://x'] } })).status, 400);
    await commit(a, m, id, [wr('server.js', 'throw new Error("quebrou");')], 'quebra');
    const bad = (await a.call('POST', `/api/projects/${id}/preview`, { token: m, body: {} })).json; assert.equal(bad.status, 'error'); assert.match(bad.importError ?? '', /quebrou/);
  } finally { await a.close(); }
});

test('[PRV-02] previa estatica: inlina CSS/JS/imagem, bloqueia rede externa por CSP e escapa traversal', async () => {
  const { a, m } = await setup();
  try {
    const id = await mk(a, m, 'Site');
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64').toString('base64');
    await a.call('POST', W(id, 'commit'), { token: m, body: { message: 's', changes: [wr('index.html', '<html><head><link rel="stylesheet" href="css/a.css"><script src="js/a.js"></script></head><body><img src="img/p.png"><img src="https://evil.example/t.png"><script src="https://evil.example/x.js"></script></body></html>'), wr('css/a.css', 'body{color:#123}'), wr('js/a.js', 'document.title="ok"'), { op: 'write', path: 'img/p.png', content: png, encoding: 'base64' }] } });
    const r = (await a.call('GET', `/api/projects/${id}/preview/static`, { token: m })).json;
    assert.match(r.html, /<style>body\{color:#123\}<\/style>/); assert.match(r.html, /<script>document\.title="ok"<\/script>/); assert.match(r.html, /src="data:image\/png;base64,/);
    assert.match(r.html, /Content-Security-Policy[^>]*default-src 'none'/); assert.doesNotMatch(r.html, /evil\.example\/x\.js/); assert.ok(r.blockedExternal.some((x) => x.includes('evil.example')));
    assert.equal((await a.call('GET', `/api/projects/${id}/preview/static?file=../x.html`, { token: m })).status, 404);
  } finally { await a.close(); }
});

test('[VER-01] Version Center: canais exigem integridade, evidencia, separacao de funcoes e MFA; rollback cria novo commit', async () => {
  const { a, o, m, ap } = await setup();
  try {
    const id = await mk(a, m); const c1 = await commit(a, m, id, [wr('t.test.js', 'process.exit(0)'), wr('a.js', '1')], 'v1'); const c2 = await commit(a, m, id, [wr('a.js', '2')], 'v2');
    const L = (t, body) => a.call('POST', `/api/projects/${id}/versions/label`, { token: t, body });
    assert.equal((await L(m, { commit: c1.id, channel: 'homologated', label: 'v1' })).json.error.code, 'FORBIDDEN', 'member nao homologa');
    assert.equal((await L(m, { commit: c1.id, channel: 'candidate', label: 'v1' })).status, 201);
    assert.equal((await L(m, { commit: c1.id, channel: 'candidate', label: 'v1' })).json.replayed, true, 'idempotente');
    assert.equal((await L(ap, { commit: c1.id, channel: 'homologated', label: 'v1' })).json.error.code, 'EVIDENCE_REQUIRED');
    assert.equal((await term(a, m, id, 'test')).json.status, 'ok');
    const run = (await a.call('GET', `/api/terminal-center/runs?projectId=${id}`, { token: m })).json[0]; assert.equal(run.commitId, c2.id, 'o teste rodou no head (c2), nao em c1');
    assert.equal((await L(ap, { commit: c1.id, channel: 'homologated', label: 'v1' })).json.error.code, 'EVIDENCE_REQUIRED', 'evidencia e por commit');
    await L(m, { commit: c2.id, channel: 'candidate', label: 'v2' });
    assert.equal((await L(m, { commit: c2.id, channel: 'homologated', label: 'v2' })).status, 403);
    const own = await a.call('POST', `/api/projects/${id}/versions/label`, { token: o, body: { commit: c2.id, channel: 'candidate', label: 'v2b' } }); assert.equal(own.status, 201, own.text);
    const h = await L(ap, { commit: c2.id, channel: 'homologated', label: 'v2' }); assert.equal(h.status, 201, h.text); assert.match(h.json.note, /evidência: run_/);
    assert.equal((await L(ap, { commit: c2.id, channel: 'official', label: 'v2' })).json.error.code, 'MFA_REQUIRED');
    await a.mfa(ap, 'approver-a'); assert.equal((await L(ap, { commit: c2.id, channel: 'official', label: 'v2' })).json.error.code, 'SEPARATION_OF_DUTIES', 'quem homologou nao oficializa');
    await a.mfa(o, 'owner-a'); const off = await L(o, { commit: c2.id, channel: 'official', label: 'v2' }); assert.equal(off.status, 201, off.text);
    const ov = (await a.call('GET', '/api/versions', { token: m })).json.find((p) => p.projectId === id); assert.equal(ov.channels.official.commit, c2.id); assert.equal(ov.headIsOfficial, true);
    await commit(a, m, id, [wr('a.js', '3')], 'v3');
    a.clock.t += 11 * 60_000; assert.equal((await a.call('POST', `/api/projects/${id}/versions/rollback`, { token: o, body: {} })).json.error.code, 'MFA_REQUIRED', 'MFA expira');
    await a.mfa(o, 'owner-a'); const rb = await a.call('POST', `/api/projects/${id}/versions/rollback`, { token: o, body: {} }); assert.equal(rb.status, 201, rb.text);
    assert.equal((await a.call('GET', `${W(id, 'file')}?path=a.js`, { token: m })).json.content, '2'); assert.equal((await a.call('GET', W(id, 'log'), { token: m })).json[0].kind, 'restore');
    assert.equal((await a.call('GET', `/api/projects/${id}/versions/compare?from=${c1.id}&to=${c2.id}`, { token: m })).json.summary.modified, 1);
  } finally { await a.close(); }
});

test('[DST-01] distribuicao privada: elegibilidade, token unico, ZIP assinado e verificavel, limites, expiracao e revogacao', async () => {
  const { a, o, m, ap, x } = await setup();
  try {
    const id = await mk(a, m); const c = await commit(a, m, id, [wr('app.js', 'console.log(1)'), wr('README.md', 'x')]);
    const D = (t, body) => a.call('POST', `/api/projects/${id}/distributions`, { token: t, body });
    assert.equal((await D(m, { commit: c.id, targetEnv: 'testing' })).status, 403, 'member nao distribui');
    assert.equal((await D(ap, { commit: c.id, targetEnv: 'testing' })).json.error.code, 'VERSION_NOT_ELIGIBLE');
    await a.call('POST', `/api/projects/${id}/versions/label`, { token: m, body: { commit: c.id, channel: 'candidate', label: 'rc1' } });
    assert.equal((await D(ap, { commit: c.id, targetEnv: 'staging' })).json.error.code, 'MFA_REQUIRED');
    await a.mfa(ap, 'approver-a'); assert.equal((await D(ap, { commit: c.id, targetEnv: 'staging' })).json.error.code, 'VERSION_NOT_ELIGIBLE', 'staging exige homologada');
    assert.equal((await D(ap, { commit: c.id, targetEnv: 'prod' })).status, 400); assert.equal((await D(ap, { commit: c.id, targetEnv: 'testing', ttlHours: 9999 })).status, 400);
    const d = (await D(ap, { commit: c.id, targetEnv: 'testing', maxDownloads: 2, label: 'rc1-testing' })).json; assert.match(d.token, /^tdcd_/);
    const listed = (await a.call('GET', `/api/projects/${id}/distributions`, { token: m })).json; assert.equal(listed[0].state, 'active'); assert.equal(JSON.stringify(listed).includes(d.token), false, 'token nunca listado');
    assert.equal((await a.call('GET', d.downloadPath)).status, 404, 'sem token'); assert.equal((await a.call('GET', d.downloadPath, { headers: { Authorization: 'Bearer tdcd_errado_errado_errado_errado' } })).status, 404);
    assert.equal((await a.call('GET', d.downloadPath, { token: m })).status, 404, 'sessao nao substitui o token');
    const dl = await fetch(a.base + d.downloadPath, { headers: { Authorization: `Bearer ${d.token}` } }); assert.equal(dl.status, 200); assert.equal(dl.headers.get('content-type'), 'application/zip');
    const buf = Buffer.from(await dl.arrayBuffer()); const ents = unzipFiles(buf, { stripRoot: false }).files; const names = ents.map((e) => e.path); assert.ok(names.includes('files/app.js') && names.includes('TDC-DISTRIBUTION.json')); assert.equal(ents.find((e) => e.path === 'files/app.js').content.toString(), 'console.log(1)');
    const meta = JSON.parse(ents.find((e) => e.path === 'TDC-DISTRIBUTION.json').content.toString()); assert.equal(verifyManifest(a.engine, meta.manifest, meta.signature), true);
    assert.equal(verifyManifest(a.engine, meta.manifest.replace('app.js', 'evil.js'), meta.signature), false, 'adulteracao detectada');
    const mf = JSON.parse(meta.manifest); assert.equal(mf.commit, c.id); assert.equal(mf.files.find((f) => f.path === 'app.js').size, 14);
    assert.equal((await fetch(a.base + d.downloadPath, { headers: { Authorization: `Bearer ${d.token}` } })).status, 200);
    assert.equal((await fetch(a.base + d.downloadPath, { headers: { Authorization: `Bearer ${d.token}` } })).status, 410, 'limite de downloads');
    const evs = (await a.call('GET', `/api/distributions/${d.id}/events`, { token: m })).json; assert.ok(evs.filter((e) => e.kind === 'download' && e.ok).length === 2 && evs.some((e) => !e.ok));
    const d2 = (await D(ap, { commit: c.id, targetEnv: 'sandbox' })).json; assert.equal((await a.call('POST', `/api/distributions/${d2.id}/revoke`, { token: ap })).json.state, 'revoked');
    assert.equal((await fetch(a.base + d2.downloadPath, { headers: { Authorization: `Bearer ${d2.token}` } })).status, 410);
    a.clock.t += 0; a.engine.db.prepare("UPDATE distributions SET expires_at='2000-01-01T00:00:00Z' WHERE id=?").run(d.id); assert.equal((await a.call('GET', `/api/projects/${id}/distributions`, { token: m })).json.find((z) => z.id === d.id).state, 'expired');
    assert.equal((await a.call('GET', `/api/projects/${id}/distributions`, { token: x })).status, 404, 'isolamento entre organizacoes');
  } finally { await a.close(); }
});

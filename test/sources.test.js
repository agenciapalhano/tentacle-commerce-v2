import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { bootApi } from './api-helper.js';
import { zip } from './zip-fixture.js';
import { parseGithubUrl } from '../src/sources.js';

const KEY = crypto.randomBytes(32).toString('base64'); const TOKEN = ['tok', 'sintetico', '0001'].join('-');
const seen = { auth: [], cdnAuth: [] };
const ZIP = zip([{ name: 'acme-app-abc1234/package.json', data: '{"name":"app"}' }, { name: 'acme-app-abc1234/src/index.js', data: 'export const x = 1;\n' }, { name: 'acme-app-abc1234/LICENSE', data: 'MIT License\n\nPermission is hereby granted, free of charge, to any person' }, { name: 'acme-app-abc1234/.env', data: 'A=1' }, { name: 'acme-app-abc1234/big.bin', data: Buffer.alloc(1_100_000, 1) }, { name: 'acme-app-abc1234/link', data: '../x', symlink: true }]);
const cdn = http.createServer((req, res) => { seen.cdnAuth.push(req.headers.authorization ?? null); res.writeHead(200, { 'content-type': 'application/zip' }); res.end(ZIP); });
let cdnPort; let mockPort; let mode = 'ok';
const DRIVE = { ROOT_FOLDER_ID: [{ id: 'sub0000000000001', name: 'src', mimeType: 'application/vnd.google-apps.folder' }, { id: 'file000000000001', name: 'README.md', mimeType: 'text/markdown', size: '9' }, { id: 'doc0000000000001', name: 'Briefing', mimeType: 'application/vnd.google-apps.document' }, { id: 'frm0000000000001', name: 'Form', mimeType: 'application/vnd.google-apps.form' }], sub0000000000001: [{ id: 'file000000000002', name: 'main.js', mimeType: 'text/javascript', size: '12' }, { id: 'file000000000003', name: 'huge.bin', mimeType: 'application/octet-stream', size: '9000000' }] };
const CONTENT = { file000000000001: '# readme\n', file000000000002: 'let a = 1;\n' };
const mock = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'); const auth = req.headers.authorization ?? null; seen.auth.push(auth);
  const j = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (mode === 'down') { res.writeHead(500); return res.end('x'); }
  let m;
  if ((m = /^\/repos\/([\w-]+)\/([\w.-]+)\/zipball(?:\/(.*))?$/.exec(u.pathname))) {
    if (m[2] === 'priv' && auth !== `Bearer ${TOKEN}`) return j(404, { message: 'Not Found' });
    if (m[2] === 'limited') { res.writeHead(403, { 'x-ratelimit-remaining': '0' }); return res.end(); }
    if (m[2] === 'missing') return j(404, {});
    res.writeHead(302, { location: `http://127.0.0.1:${cdnPort}/dl/${m[3] ?? 'HEAD'}` }); return res.end();
  }
  if (u.pathname === '/drive/v3/files') { if (auth !== `Bearer ${TOKEN}`) return j(401, {}); const parent = /'([^']+)' in parents/.exec(u.searchParams.get('q'))[1]; return j(200, { files: DRIVE[parent] ?? [] }); }
  if ((m = /^\/drive\/v3\/files\/(\w+)\/export$/.exec(u.pathname))) { if (auth !== `Bearer ${TOKEN}`) return j(401, {}); res.writeHead(200); return res.end('texto exportado'); }
  if ((m = /^\/drive\/v3\/files\/(\w+)$/.exec(u.pathname))) { if (auth !== `Bearer ${TOKEN}`) return j(401, {}); res.writeHead(200); return res.end(CONTENT[m[1]] ?? ''); }
  res.writeHead(404); res.end();
});
await new Promise((r) => cdn.listen(0, '127.0.0.1', r)); await new Promise((r) => mock.listen(0, '127.0.0.1', r)); cdnPort = cdn.address().port; mockPort = mock.address().port;
test.after(() => { cdn.close(); mock.close(); });
async function setup() { const a = await bootApi(); a.engine.vaultKey = KEY; a.engine.sourceBases = { github: `http://127.0.0.1:${mockPort}`, drive: `http://127.0.0.1:${mockPort}` }; mode = 'ok'; seen.auth = []; seen.cdnAuth = []; return { a, m: await a.login('member-a'), v: await a.login('viewer-a'), o: await a.login('owner-a'), x: await a.login('owner-b') }; }
const remote = (a, t, body) => a.call('POST', '/api/imports/remote', { token: t, body });

test('[SRC-01] GitHub publico: zipball, raiz removida, bloqueios, link simbolico e arquivo grande reportados, sem credencial', async () => {
  const { a, m } = await setup();
  try {
    const r = await remote(a, m, { source: 'git', url: 'https://github.com/acme/app', ref: 'main' }); assert.equal(r.status, 201, JSON.stringify(r.json));
    const pv = r.json; assert.equal(pv.source, 'git'); assert.equal(pv.label, 'acme/app@main'); assert.equal(pv.manifest.remote.archiveRoot, 'acme-app-abc1234'); assert.equal(pv.manifest.remote.usedCredential, false);
    assert.deepEqual(pv.manifest.files.map((f) => f.path).sort(), ['LICENSE', 'package.json', 'src/index.js']); assert.equal(pv.manifest.license.spdx, 'MIT'); assert.equal(pv.classification.suggested, 'project');
    assert.equal(pv.manifest.blocked[0].path, '.env'); assert.deepEqual(pv.manifest.skipped.map((s) => s.reason).sort(), ['acima de 1000000 bytes', 'link simbólico']);
    assert.deepEqual(seen.auth, [null]); // publico: nenhuma credencial enviada
    const c = (await a.call('POST', `/api/imports/${pv.id}/confirm`, { token: m, body: { dest: { kind: 'project', name: 'App do GitHub' } } })).json; assert.equal(c.status, 'done');
    assert.deepEqual((await a.call('GET', `/api/projects/${c.result.projectId}/ws/files`, { token: m })).json.files.map((f) => f.path), ['LICENSE', 'package.json', 'src/index.js'], 'entrou no workspace versionado');
    assert.match((await a.call('GET', '/api/projects', { token: m })).json.find((p) => p.id === c.result.projectId).origin, /importado \(git\)/);
  } finally { await a.close(); }
});

test('[SRC-02] GitHub privado: token do cofre vai so ao host da API, nunca ao CDN do redirecionamento; ausencia e erros tem causa legivel', async () => {
  const { a, m, o } = await setup();
  try {
    const priv = { source: 'git', url: 'https://github.com/acme/priv' };
    let r = await remote(a, m, priv); assert.equal(r.status, 424); assert.equal(r.json.error.code, 'SOURCE_NOT_FOUND', 'privado sem credencial');
    assert.equal((await (async () => { await a.mfa(o, 'owner-a'); return a.call('PUT', '/api/credentials', { token: o, body: { name: 'github.token', value: TOKEN } }); })()).status, 201);
    r = await remote(a, m, priv); assert.equal(r.status, 201); assert.equal(r.json.manifest.remote.usedCredential, true);
    assert.ok(seen.auth.includes(`Bearer ${TOKEN}`)); assert.deepEqual(seen.cdnAuth, [null], 'token nao vaza para outro host');
    assert.ok(!JSON.stringify(r.json).includes(TOKEN) && !r.text.includes(TOKEN), 'resposta nunca traz o token');
    assert.equal((await remote(a, m, { source: 'git', url: 'https://github.com/acme/limited' })).json.error.code, 'SOURCE_AUTH');
    mode = 'down'; assert.equal((await remote(a, m, { source: 'git', url: 'https://github.com/acme/app' })).status, 502);
    assert.equal((await remote(a, m, { source: 'git', url: 'https://github.com/acme/app', credential: 'nao.existe' })).json.error.code, 'CREDENTIAL_UNAVAILABLE');
    const aud = (await a.call('GET', '/api/audit', { token: o })); assert.ok(!aud.text.includes(TOKEN));
  } finally { await a.close(); }
});

test('[SRC-03] entradas invalidas e SSRF: URL fora de github.com, refs perigosas, ID de Drive invalido, papeis e isolamento', async () => {
  const { a, m, v } = await setup();
  try {
    for (const url of ['http://github.com/a/b', 'https://evil.com/a/b', 'https://github.com/a/b/../../c', 'https://github.com.evil.com/a/b', 'https://user@github.com/a/b', 'https://github.com/a', 'file:///etc/passwd', 'https://127.0.0.1/a/b', 'https://github.com/a/b?x=1']) assert.equal((await remote(a, m, { source: 'git', url })).status, 400, url);
    for (const ref of ['../x', 'a b', 'x;y', 'a..b']) assert.equal((await remote(a, m, { source: 'git', url: 'https://github.com/acme/app', ref })).status, 400, ref);
    assert.equal((await remote(a, m, { source: 'drive', folderId: "x' or '1'='1" })).status, 400); assert.equal((await remote(a, m, { source: 'ftp' })).status, 400);
    assert.equal((await remote(a, v, { source: 'git', url: 'https://github.com/acme/app' })).status, 403);
    assert.equal((await a.call('POST', '/api/imports/remote', { body: {} })).status, 401);
    assert.deepEqual(parseGithubUrl('https://github.com/acme/app.git'), { owner: 'acme', repo: 'app' });
    // o cliente nao pode se declarar git/drive no upload comum
    assert.equal((await a.call('POST', '/api/imports', { token: m, body: { source: 'git', label: 'x', files: [{ path: 'a', content: 'b' }] } })).json.error.code, 'SOURCE_BLOCKED');
  } finally { await a.close(); }
});

test('[SRC-04] Google Drive: exige token no cofre; pasta recursiva, nativos exportados, grandes e sem exportacao reportados', async () => {
  const { a, m, o } = await setup();
  try {
    const st = (await a.call('GET', '/api/imports/sources', { token: m })).json; assert.equal(st.find((s) => s.id === 'drive').state, 'needs_credential'); assert.equal(st.find((s) => s.id === 'git').state, 'implemented_unproven'); assert.equal(st.find((s) => s.id === 'computer').state, 'available');
    let r = await remote(a, m, { source: 'drive', folderId: 'ROOT_FOLDER_ID' }); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'CREDENTIAL_UNAVAILABLE'); assert.match(r.json.error.detail.reason, /google-drive\.token/);
    await a.mfa(o, 'owner-a'); await a.call('PUT', '/api/credentials', { token: o, body: { name: 'google-drive.token', value: TOKEN } });
    assert.equal((await a.call('GET', '/api/imports/sources', { token: m })).json.find((s) => s.id === 'drive').state, 'implemented_unproven');
    r = await remote(a, m, { source: 'drive', folderId: 'ROOT_FOLDER_ID', label: 'Pasta de teste' }); assert.equal(r.status, 201, JSON.stringify(r.json));
    const pv = r.json; assert.deepEqual(pv.manifest.files.map((f) => f.path).sort(), ['Briefing.txt', 'README.md', 'src/main.js']);
    assert.deepEqual(pv.manifest.skipped.map((s) => s.reason).sort(), ['acima de 1000000 bytes', 'tipo nativo sem exportação textual']);
    assert.equal(pv.manifest.remote.items.find((i) => i.path === 'src/main.js').driveId, 'file000000000002'); assert.equal(pv.label, 'Pasta de teste');
    assert.ok(!JSON.stringify(pv).includes(TOKEN));
    const c = (await a.call('POST', `/api/imports/${pv.id}/confirm`, { token: m, body: { dest: { kind: 'project', name: 'Do Drive' } } })).json; assert.equal(c.status, 'done');
    assert.equal((await a.call('GET', `/api/projects/${c.result.projectId}/ws/file?path=src/main.js`, { token: m })).json.content, 'let a = 1;\n');
  } finally { await a.close(); }
});

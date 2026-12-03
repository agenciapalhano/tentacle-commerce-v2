import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bootApi } from './api-helper.js';

async function setup() { const a = await bootApi(); a.engine.runtimeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-ws-')); return { a, o: await a.login('owner-a'), m: await a.login('member-a'), v: await a.login('viewer-a'), x: await a.login('owner-b') }; }
const mkProject = async (a, t, name = 'App') => (await a.call('POST', '/api/projects', { token: t, body: { name, kind: 'project' } })).json.id;
const W = (id, s) => `/api/projects/${id}/ws/${s}`;
const commit = (a, t, id, changes, extra = {}) => a.call('POST', W(id, 'commit'), { token: t, body: { message: 'm', changes, ...extra } });
const wr = (path, content) => ({ op: 'write', path, content });

test('[WS-01] commit, leitura, listagem, historico, diff e restauracao sem reescrever historico', async () => {
  const { a, m } = await setup();
  try {
    const id = await mkProject(a, m);
    const c1 = (await commit(a, m, id, [wr('src/a.js', 'one\ntwo\nthree\n'), wr('README.md', '# x')])).json;
    const c2 = (await commit(a, m, id, [wr('src/a.js', 'one\nTWO\nthree\nfour\n'), { op: 'delete', path: 'README.md' }, wr('b.txt', 'b')])).json;
    const files = (await a.call('GET', W(id, 'files'), { token: m })).json.files; assert.deepEqual(files.map((f) => f.path), ['b.txt', 'src/a.js']);
    const f = (await a.call('GET', `${W(id, 'file')}?path=src/a.js`, { token: m })).json; assert.equal(f.content, 'one\nTWO\nthree\nfour\n'); assert.equal(f.sha256.length, 64);
    assert.equal((await a.call('GET', `${W(id, 'file')}?path=src/a.js&commit=${c1.id}`, { token: m })).json.content, 'one\ntwo\nthree\n', 'leitura em commit antigo');
    const d = (await a.call('GET', `${W(id, 'diff')}?from=${c1.id}&to=${c2.id}`, { token: m })).json; assert.deepEqual(d.summary, { added: 1, modified: 1, deleted: 1 });
    const mod = d.files.find((x) => x.path === 'src/a.js'); assert.equal(mod.added, 2); assert.equal(mod.removed, 1); assert.ok(mod.lines.some((l) => l.t === '-' && l.text === 'two') && mod.lines.some((l) => l.t === '+' && l.text === 'TWO'));
    const lg = (await a.call('GET', W(id, 'log'), { token: m })).json; assert.deepEqual(lg.map((c) => c.kind), ['commit', 'commit', 'init']);
    const r = await a.call('POST', W(id, 'restore'), { token: m, body: { commit: c1.id } }); assert.equal(r.status, 201); assert.equal(r.json.kind, 'restore');
    assert.equal((await a.call('GET', `${W(id, 'file')}?path=README.md`, { token: m })).json.content, '# x', 'restaurou o arquivo apagado');
    assert.equal((await a.call('GET', W(id, 'log'), { token: m })).json.length, 4, 'historico preservado e acrescido');
    assert.equal((await a.call('POST', W(id, 'restore'), { token: m, body: { commit: c1.id } })).status, 409, 'ja nesse estado');
    assert.equal((await a.call('GET', `${W(id, 'verify')}?commit=${c2.id}`, { token: m })).json.ok, true);
  } finally { await a.close(); }
});

test('[WS-02] seguranca: caminhos, segredos, limites, concorrencia, papeis, isolamento e arquivamento', async () => {
  const { a, m, v, x, o } = await setup();
  try {
    const id = await mkProject(a, m);
    for (const p of ['../x', '/etc/passwd', 'a\\b', 'a//b', '']) assert.equal((await commit(a, m, id, [wr(p, 'x')])).status, 400, p);
    assert.equal((await commit(a, m, id, [wr('.env', 'A=1')])).json.error.code, 'SECRET_BLOCKED');
    assert.equal((await commit(a, m, id, [wr('k.txt', ['-----BEGIN', 'EC PRIVATE', 'KEY-----'].join(' '))])).status, 422);
    assert.equal((await commit(a, m, id, [wr('big.txt', 'x'.repeat(1_000_001))])).status, 422);
    assert.equal((await commit(a, m, id, [{ op: 'rm', path: 'a' }])).status, 400);
    assert.equal((await a.call('POST', W(id, 'commit'), { token: m, body: { message: '', changes: [wr('a', 'b')] } })).status, 400);
    const c = (await commit(a, m, id, [wr('a.txt', '1')])).json;
    assert.equal((await commit(a, m, id, [wr('a.txt', '2')], { expectedHead: 'cmt_deadbeef' })).status, 409, 'concorrencia otimista');
    assert.equal((await commit(a, m, id, [wr('a.txt', '1')])).status, 409, 'sem alteracao');
    assert.equal((await commit(a, v, id, [wr('z', '1')])).status, 403, 'viewer nao escreve');
    assert.equal((await a.call('GET', W(id, 'files'), { token: v })).status, 200, 'viewer le');
    assert.equal((await a.call('GET', W(id, 'files'), { token: x })).status, 404, 'outra organizacao');
    assert.equal((await a.call('GET', W(id, 'files'))).status, 401);
    assert.equal((await a.call('GET', `${W(id, 'diff')}?from=${c.id}&to=cmt_nope`, { token: m })).status, 404);
    assert.equal((await a.call('POST', `/api/projects/${id}/archive`, { token: m, body: { acknowledge: true } })).status, 403, 'so owner arquiva');
    assert.equal((await a.call('POST', `/api/projects/${id}/archive`, { token: o, body: {} })).status, 400, 'exige reconhecer impacto');
    assert.equal((await a.call('POST', `/api/projects/${id}/archive`, { token: o, body: { acknowledge: true } })).status, 200);
    assert.equal((await commit(a, m, id, [wr('n.txt', '1')])).status, 409, 'arquivado e somente leitura');
    assert.equal((await a.call('GET', W(id, 'files'), { token: m })).status, 200, 'leitura continua');
    assert.equal((await a.call('POST', `/api/projects/${id}/unarchive`, { token: o, body: {} })).status, 200);
    assert.equal((await commit(a, m, id, [wr('n.txt', '1')])).status, 201);
  } finally { await a.close(); }
});

test('[WS-03] branches e merge em 3 vias; conflito nunca e resolvido sozinho', async () => {
  const { a, m } = await setup();
  try {
    const id = await mkProject(a, m);
    await commit(a, m, id, [wr('x.txt', 'base'), wr('y.txt', 'y')]);
    assert.equal((await a.call('POST', W(id, 'branches'), { token: m, body: { name: 'feat/a' } })).status, 201);
    for (const bad of ['', '..x', 'a b', '-x', 'a.lock']) assert.equal((await a.call('POST', W(id, 'branches'), { token: m, body: { name: bad } })).status, 400, bad);
    assert.equal((await a.call('POST', W(id, 'branches'), { token: m, body: { name: 'feat/a' } })).status, 409);
    await commit(a, m, id, [wr('feat.txt', 'f')], { branch: 'feat/a' }); await commit(a, m, id, [wr('y.txt', 'y2')]);
    const mg = await a.call('POST', W(id, 'merge'), { token: m, body: { from: 'feat/a', into: 'main' } }); assert.equal(mg.status, 201); assert.equal(mg.json.kind, 'merge'); assert.ok(mg.json.parent2);
    const t = (await a.call('GET', W(id, 'files'), { token: m })).json.files.map((f) => f.path); assert.deepEqual(t, ['feat.txt', 'x.txt', 'y.txt']);
    assert.equal((await a.call('GET', `${W(id, 'file')}?path=y.txt`, { token: m })).json.content, 'y2');
    // conflito: os dois lados mudam x.txt
    await a.call('POST', W(id, 'branches'), { token: m, body: { name: 'c1' } });
    await commit(a, m, id, [wr('x.txt', 'main-side')]); await commit(a, m, id, [wr('x.txt', 'branch-side')], { branch: 'c1' });
    const cf = await a.call('POST', W(id, 'merge'), { token: m, body: { from: 'c1', into: 'main' } }); assert.equal(cf.status, 409); assert.equal(cf.json.error.code, 'MERGE_CONFLICT'); assert.deepEqual(cf.json.error.detail.conflicts, ['x.txt']);
    assert.equal((await a.call('GET', `${W(id, 'file')}?path=x.txt`, { token: m })).json.content, 'main-side', 'nada foi alterado');
    assert.equal((await a.call('POST', W(id, 'branches/c1/delete'), { token: m, body: {} })).status, 200);
    assert.equal((await a.call('POST', W(id, 'branches/main/delete'), { token: m, body: {} })).status, 409);
  } finally { await a.close(); }
});

test('[WS-04] integridade: blob adulterado e detectado na leitura e na verificacao', async () => {
  const { a, m } = await setup();
  try {
    const id = await mkProject(a, m); const c = (await commit(a, m, id, [wr('a.txt', 'original')])).json;
    const h = (await a.call('GET', `${W(id, 'file')}?path=a.txt`, { token: m })).json.sha256;
    a.db.prepare('UPDATE ws_blobs SET content=? WHERE sha256=?').run(Buffer.from('adulterado'), h);
    assert.equal((await a.call('GET', `${W(id, 'file')}?path=a.txt`, { token: m })).status, 500);
    const v = (await a.call('GET', `${W(id, 'verify')}?commit=${c.id}`, { token: m })).json; assert.equal(v.ok, false); assert.equal(v.problems[0].problem, 'hash divergente');
  } finally { await a.close(); }
});

test('[TERM-01] terminal: comandos autorizados executam de verdade; o que nao esta na lista e recusado', async () => {
  const { a, m, v } = await setup();
  try {
    const id = await mkProject(a, m);
    await commit(a, m, id, [wr('hello.js', "console.log('oi', process.argv.slice(2).join(','));"), wr('lib/x.js', 'export const x = 1;'), wr('bad.js', 'let = ;'), wr('a.test.js', "import test from 'node:test'; import assert from 'node:assert'; test('ok', () => assert.equal(2, 2));"), wr('fail.test.js', "import test from 'node:test'; import assert from 'node:assert'; test('no', () => assert.equal(1, 2));")]);
    const run = async (command, tok = m) => (await a.call('POST', W(id, 'term'), { token: tok, body: { command } }));
    assert.match((await run('help')).json.output, /node <arquivo/);
    assert.equal((await run('ls')).json.output, 'a.test.js\nbad.js\nfail.test.js\nhello.js\nlib/');
    assert.equal((await run('ls lib')).json.output, 'x.js');
    assert.match((await run('cat hello.js')).json.output, /console\.log/);
    assert.match((await run('git log')).json.output, /commit\s+m/);
    const n = (await run('node hello.js a b')).json; assert.equal(n.status, 'ok'); assert.equal(n.output.trim(), 'oi a,b'); assert.ok(n.durationMs >= 0);
    assert.equal((await run('node --check hello.js')).json.status, 'ok');
    assert.equal((await run('node --check bad.js')).json.status, 'failed');
    const t1 = (await run('test a.test.js')).json; assert.equal(t1.status, 'ok'); assert.match(t1.output, /pass 1/);
    assert.equal((await run('test')).json.status, 'failed', 'um dos arquivos falha');
    for (const bad of ['rm -rf x', 'ls; id', 'cat a | sh', 'node hello.js > x', 'cat $(id)', 'curl x', 'node ../x.js', 'cat ../../etc/passwd', "cat 'a'", 'bash', 'npm install']) assert.equal((await run(bad)).status, 422, bad);
    assert.equal((await run('node nope.js')).json.status, 'error');
    assert.equal((await run('help', v)).status, 403, 'viewer nao executa');
    const h = (await a.call('GET', W(id, 'runs'), { token: v })).json; assert.ok(h.length >= 8 && h[0].command && h.every((r) => r.createdBy)); // historico legivel por viewer
  } finally { await a.close(); }
});

test('[TERM-02] contencao: sem escrita, sem processo filho, sem ler fora da pasta, sem segredos no ambiente, saida redigida e tempo limitado', async () => {
  const { a, m } = await setup();
  try {
    const id = await mkProject(a, m); a.engine.process_secret_probe = 1; process.env.TDC_TEST_SECRET = 'segredo-do-servidor';
    const probe = `import fs from 'node:fs';
const t = (n, f) => { try { f(); console.log(n, 'PERMITIDO'); } catch (e) { console.log(n, 'NEGADO', e.code); } };
t('escrever', () => fs.writeFileSync('x.txt', 'x'));
t('ler-fora', () => fs.readFileSync('/etc/passwd'));
t('listar-raiz', () => fs.readdirSync('/'));
console.log('env', Object.keys(process.env).sort().join(','), process.env.TDC_TEST_SECRET ?? 'sem-segredo');
const k = ['sk', '-', 'a'.repeat(30)].join(''); console.log('chave', k);
`;
    await commit(a, m, id, [wr('probe.mjs', probe), wr('child.mjs', "import { spawnSync } from 'node:child_process'; try { spawnSync('ls'); console.log('PERMITIDO'); } catch (e) { console.log('NEGADO', e.code); }"), wr('loop.js', 'while (true) {}')]);
    const o = (await a.call('POST', W(id, 'term'), { token: m, body: { command: 'node probe.mjs' } })).json.output;
    assert.match(o, /escrever NEGADO ERR_ACCESS_DENIED/); assert.match(o, /ler-fora NEGADO ERR_ACCESS_DENIED/); assert.match(o, /listar-raiz NEGADO ERR_ACCESS_DENIED/);
    assert.match(o, /env NODE_ENV,TDC_TERMINAL sem-segredo/); assert.ok(!o.includes('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'), 'chave redigida'); assert.match(o, /\[REDIGIDO\]/);
    assert.match((await a.call('POST', W(id, 'term'), { token: m, body: { command: 'node child.mjs' } })).json.output, /NEGADO ERR_ACCESS_DENIED/);
    const t0 = Date.now(); const lp = (await a.call('POST', W(id, 'term'), { token: m, body: { command: 'node loop.js' } })).json; assert.equal(lp.status, 'timeout'); assert.ok(Date.now() - t0 < 15000);
  } finally { delete process.env.TDC_TEST_SECRET; await a.close(); }
});

test('[TERM-03] tarefas salvas rodam pelo mesmo caminho contido e nao aceitam comando fora da lista', async () => {
  const { a, m, v } = await setup();
  try {
    const id = await mkProject(a, m); await commit(a, m, id, [wr('hello.js', "console.log('tarefa ok');")]);
    assert.equal((await a.call('POST', W(id, 'tasks'), { token: m, body: { name: 'start', command: 'node hello.js' } })).status, 201);
    for (const bad of [{ name: 'Bad Name', command: 'node hello.js' }, { name: 'x', command: 'rm -rf /' }, { name: 'y', command: 'run start' }]) assert.equal((await a.call('POST', W(id, 'tasks'), { token: m, body: bad })).status >= 400, true);
    const r = (await a.call('POST', W(id, 'term'), { token: m, body: { command: 'run start' } })).json; assert.equal(r.status, 'ok'); assert.match(r.output, /tarefa ok/);
    assert.equal((await a.call('POST', W(id, 'tasks'), { token: v, body: { name: 'z', command: 'help' } })).status, 403);
    assert.equal((await a.call('POST', W(id, 'tasks/start/delete'), { token: m, body: {} })).status, 200);
    assert.equal((await a.call('POST', W(id, 'term'), { token: m, body: { command: 'run start' } })).status, 404, 'tarefa removida');
  } finally { await a.close(); }
});

test('[FAC-01] Project Factory: cria registro, Product Tree, workspace com modelo, documentos, vinculo de repositorio e plano honesto — ou nada', async () => {
  const { a, m, x } = await setup();
  try {
    const co = (await a.call('POST', '/api/product-tree/nodes', { token: m, body: { kind: 'company', name: 'Tentacle' } })).json;
    const repo = (await a.call('POST', '/api/repositories', { token: m, body: { url: 'https://github.com/tentacle/app', visibility: 'private' } })).json;
    const body = { name: 'Pay API', kind: 'project', template: 'node-api', objective: 'Cobrar com segurança', briefing: 'Briefing longo', requirements: [{ text: 'Responder /healthz', accept: 'GET /healthz = 200' }], scope: { in: ['API'], out: ['Painel'] }, nodeParentId: co.id, repositoryId: repo.id };
    const r = await a.call('POST', '/api/factory/projects', { token: m, body }); assert.equal(r.status, 201); const id = r.json.projectId; assert.ok(r.json.nodeId && r.json.commit);
    const d = (await a.call('GET', `/api/projects/${id}/detail`, { token: m })).json;
    assert.equal(d.project.origin, 'Project Factory (API Node.js)'); assert.deepEqual(d.tree.path.map((p) => p.name), ['Tentacle', 'Pay API']); assert.equal(d.links.length, 1); assert.equal(d.links[0].kind, 'repository'); assert.equal(d.repositories.length, 1);
    assert.equal(d.meta.plan.find((p) => p.id === 'briefing').state, 'feito'); assert.equal(d.meta.plan.find((p) => p.id === 'testes').state, 'pendente'); assert.equal(d.meta.plan.find((p) => p.id === 'planejamento').state, 'pendente');
    const files = (await a.call('GET', W(id, 'files'), { token: m })).json.files.map((f) => f.path); for (const f of ['package.json', 'src/index.js', 'test/health.test.js', 'README.md', 'docs/BRIEFING.md', 'docs/REQUISITOS.md', 'docs/ESCOPO.md']) assert.ok(files.includes(f), f);
    assert.match((await a.call('GET', `${W(id, 'file')}?path=docs/REQUISITOS.md`, { token: m })).json.content, /GET \/healthz = 200/);
    // o proprio modelo gerado passa no terminal contido
    const tr = (await a.call('POST', W(id, 'term'), { token: m, body: { command: 'test' } })).json; assert.equal(tr.status, 'ok', tr.output); assert.match(tr.output, /pass 1/);
    // atomicidade: falha no meio nao deixa nada para tras
    const before = (await a.call('GET', '/api/projects', { token: m })).json.length;
    assert.equal((await a.call('POST', '/api/factory/projects', { token: m, body: { ...body, name: 'Outro', nodeParentId: 'nod_inexistente' } })).status, 404);
    assert.equal((await a.call('POST', '/api/factory/projects', { token: m, body: { ...body, name: 'Pay API' } })).status, 409, 'nome repetido');
    assert.equal((await a.call('POST', '/api/factory/projects', { token: m, body: { ...body, name: 'Lib', template: 'node-lib', kind: 'project', nodeParentId: undefined } })).status, 400, 'modelo incompatível com o tipo');
    assert.equal((await a.call('GET', '/api/projects', { token: m })).json.length, before, 'nada ficou criado');
    assert.equal((await a.call('POST', '/api/factory/projects', { token: x, body: { ...body, name: 'Invasor' } })).status, 404, 'Product Tree de outra org');
    assert.equal((await a.call('GET', '/api/factory/templates', { token: m })).json.length, 4);
  } finally { await a.close(); }
});

test('[PRJ-01] detalhe do projeto: vinculos reais por tipo, tipos nao ligados recusados, release do workspace e importacao no mesmo motor', async () => {
  const { a, m, x } = await setup();
  try {
    const id = await mkProject(a, m, 'Core'); const mod = (await a.call('POST', '/api/projects', { token: m, body: { name: 'Mod', kind: 'module' } })).json.id; const other = await mkProject(a, m, 'Outro');
    await commit(a, m, id, [wr('server.mjs', "import http from 'node:http'; http.createServer((q, s) => { s.writeHead(200); s.end('ok'); }).listen(Number(process.env.PORT), '127.0.0.1');")]);
    const L = (body, tok = m) => a.call('POST', `/api/projects/${id}/links`, { token: tok, body });
    assert.equal((await L({ kind: 'module', ref: mod })).status, 201); assert.equal((await L({ kind: 'module', ref: mod })).status, 409, 'duplicado');
    assert.equal((await L({ kind: 'module', ref: other })).status, 400, 'projeto nao e modulo'); assert.equal((await L({ kind: 'module', ref: id })).status, 400);
    assert.equal((await L({ kind: 'file', ref: 'server.mjs' })).status, 201); assert.equal((await L({ kind: 'file', ref: 'nao-existe.js' })).status, 404);
    for (const k of ['panel', 'agent', 'document']) { const r = await L({ kind: k, ref: 'x' }); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'LINK_KIND_NOT_WIRED'); }
    assert.equal((await L({ kind: 'bogus', ref: 'x' })).status, 400); assert.equal((await L({ kind: 'store', ref: 'sto_x' })).status, 404);
    assert.equal((await a.call('POST', `/api/projects/${id}/links`, { token: x, body: { kind: 'module', ref: mod } })).status, 404, 'outra org');
    const d = (await a.call('GET', `/api/projects/${id}/detail`, { token: m })).json; assert.equal(d.links.length, 2); assert.equal(d.workspace.files, 1); assert.deepEqual(d.tabs.map((t) => t[0]), ['overview', 'files', 'versions', 'links', 'envs', 'repos', 'history', 'settings']);
    assert.ok(d.history.some((h) => h.action === 'ws.commit'), 'historico mostra a auditoria do projeto');
    const imp = (await a.call('GET', `/api/projects/${mod}/archive-impact`, { token: m })).json; assert.deepEqual(imp.usedAsLinkIn, [id], 'impacto mostra quem usa o modulo');
    // Distribuir: congela commit como release imutavel (motor existente) — nao promove
    const rel = await a.call('POST', W(id, 'release'), { token: m, body: { version: 'v1', entry: 'server.mjs' } }); assert.equal(rel.status, 201); assert.equal(rel.json.files, 1);
    assert.equal((await a.call('GET', `/api/projects/${id}/detail`, { token: m })).json.environments.every((e) => e.placement === null), true, 'release nao promove');
    assert.equal((await a.call('POST', W(id, 'release'), { token: m, body: { version: 'v1', entry: 'server.mjs' } })).status, 409, 'release imutavel');
    // Importacao usa o mesmo motor de versoes
    const files = [{ path: 'app/package.json', content: '{"name":"i"}' }, { path: 'app/i.js', content: 'x' }].map((f) => ({ ...f, sha256: require_sha(f.content) }));
    const pv = (await a.call('POST', '/api/imports', { token: m, body: { source: 'computer', label: 'i', files } })).json;
    const c = (await a.call('POST', `/api/imports/${pv.id}/confirm`, { token: m, body: { dest: { kind: 'project', name: 'Importado' } } })).json; assert.equal(c.status, 'done');
    const pid = c.result.projectId; assert.ok(c.result.commit);
    assert.deepEqual((await a.call('GET', W(pid, 'files'), { token: m })).json.files.map((f) => f.path), ['app/i.js', 'app/package.json']);
    assert.equal((await a.call('GET', `/api/projects/${pid}/detail`, { token: m })).json.imports[0].id, pv.id);
  } finally { await a.close(); }
});
import crypto from 'node:crypto';
const require_sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

test('[WS-05] editor vendorizado: servido so de dentro da pasta, tipos fixos, CSP propria, hashes batem com o MANIFEST', async () => {
  const { a } = await setup();
  try {
    const l = await a.call('GET', '/vendor/monaco/vs/loader.js'); assert.equal(l.status, 200); assert.match(l.headers.get('content-type'), /javascript/); assert.match(l.headers.get('content-security-policy'), /worker-src 'self'/); assert.doesNotMatch(l.text, /sourceMappingURL=\.\.\/\.\./);
    const e = await a.call('GET', '/editor.html'); assert.equal(e.status, 200); assert.match(e.headers.get('content-security-policy'), /frame-ancestors 'self'/); assert.match(e.headers.get('content-security-policy'), /connect-src 'self'/);
    const main = await a.call('GET', '/'); assert.doesNotMatch(main.headers.get('content-security-policy'), /worker-src|unsafe-inline/, 'o painel principal mantem a CSP restrita');
    for (const p of ['/vendor/monaco/vs/../../../../package.json', '/vendor/monaco/vs/%2e%2e/%2e%2e/package.json', '/vendor/monaco/vs/nope.js', '/vendor/monaco/vs/editor/', '/vendor/monaco/MANIFEST.json', '/vendor/monaco/vs/loader.html', '/vendor/monaco/vs/..%2f..%2fsrc%2fengine.js']) assert.equal((await a.call('GET', p)).status, 404, p);
    const man = JSON.parse(fs.readFileSync(new URL('../src/web/vendor/monaco/MANIFEST.json', import.meta.url), 'utf8')); assert.equal(man.license, 'MIT');
    for (const k of ['vs/loader.js', 'vs/editor/editor.main.js', 'vs/base/worker/workerMain.js']) assert.equal(crypto.createHash('sha256').update(fs.readFileSync(new URL(`../src/web/vendor/monaco/${k}`, import.meta.url))).digest('hex'), man.files[k], k);
    assert.ok(fs.existsSync(new URL('../src/web/vendor/monaco/LICENSE', import.meta.url)));
  } finally { await a.close(); }
});

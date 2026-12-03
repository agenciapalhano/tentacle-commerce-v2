import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { bootApi } from './api-helper.js';
import { createUser } from './identity-shim.js';
import { reconcileCloudTerm } from '../src/cloudterm.js';
import { createEnvProxy } from '../src/envs4.js';

const B = '/api/b4';
async function setup() {
  const a = await bootApi(); a.engine.runtimeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-b4-'));
  a.users['approver-a'] = { ...createUser(a.engine.db, { id: 'approver-a', orgId: 'org-a', kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: 'org-a' };
  const T = { o: await a.login('owner-a'), m: await a.login('member-a'), v: await a.login('viewer-a'), x: await a.login('owner-b'), ap: await a.login('approver-a') };
  await a.mfa(T.o, 'owner-a');
  const call = (t, m, p, body, headers) => a.call(m, p, { token: T[t], body, headers });
  return { a, T, g: (t, p) => call(t, 'GET', p), p: (t, p, body = {}, h) => call(t, 'POST', p, body, h) };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 8000) => { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error('timeout aguardando condição'); await sleep(60); } };
const wr = (p, c) => ({ op: 'write', path: p, content: c });
const get = (port, p, host) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: p, headers: host ? { host } : {} }, (x) => { let b = ''; x.on('data', (c) => (b += c)); x.on('end', () => res({ status: x.statusCode, headers: x.headers, body: b })); }).on('error', rej));

test('[B4-01] Cloud Terminal Engine: sessão persistente, saída por cursor (reconexão), fila, cancelamento, processos e interrupção', async () => {
  const { a, g, p } = await setup();
  try {
    const pid = (await p('m', '/api/projects', { name: 'Term', kind: 'project' })).json.id;
    await p('m', `/api/projects/${pid}/ws/commit`, { message: 'm', changes: [wr('hi.js', 'console.log("ola"); console.error("err1");'), wr('loop.js', 'console.log("tick"); while (true) {}'), wr('lento.js', 'setTimeout(()=>console.log("fim-lento"),400)')] });
    assert.equal((await p('v', `${B}/cterm/sessions`, { projectId: pid })).status, 403, 'viewer não abre sessão');
    assert.equal((await p('x', `${B}/cterm/sessions`, { projectId: pid })).status, 404, 'outra organização não enxerga');
    const s = (await p('m', `${B}/cterm/sessions`, { projectId: pid })).json; assert.equal(s.status, 'open');
    assert.equal((await p('m', `${B}/cterm/sessions/${s.id}/commands`, { command: 'rm -rf x' })).status, 422, 'comando fora da lista');
    assert.equal((await p('m', `${B}/cterm/sessions/${s.id}/commands`, { command: 'ls | cat' })).status, 422, 'sem shell');
    const c1 = (await p('m', `${B}/cterm/sessions/${s.id}/commands`, { command: 'node hi.js' })).json;
    const o1 = await until(async () => { const o = (await g('m', `${B}/cterm/sessions/${s.id}/output`)).json; return o.commands.find((c) => c.id === c1.id)?.status === 'ok' ? o : null; });
    assert.match(o1.chunks.map((c) => c.text).join(''), /ola/); assert.ok(o1.chunks.some((c) => c.stream === 'stderr' && /err1/.test(c.text)));
    const cur = o1.cursor; // reconexão: quem volta com o cursor não recebe repetição
    assert.equal((await g('m', `${B}/cterm/sessions/${s.id}/output?after=${cur}`)).json.chunks.length, 0);
    // fila serial + cancelamento por API
    const l = (await p('m', `${B}/cterm/sessions/${s.id}/commands`, { command: 'node loop.js' })).json; const q2 = (await p('m', `${B}/cterm/sessions/${s.id}/commands`, { command: 'node hi.js' })).json;
    await until(async () => (await g('m', `${B}/cterm/sessions/${s.id}/output?after=${cur}`)).json.chunks.some((c) => /tick/.test(c.text)));
    const pr = (await g('m', `${B}/cterm/processes`)).json; assert.ok(pr.some((x) => x.cmdId === l.id && x.pid && x.alive), 'processo listado');
    assert.equal((await g('x', `${B}/cterm/processes`)).json.length, 0, 'processos isolados por organização');
    assert.equal((await p('v', `${B}/cterm/sessions/${s.id}/commands/${l.id}/cancel`)).status, 403);
    const cc = (await p('m', `${B}/cterm/sessions/${s.id}/commands/${l.id}/cancel`)).json; assert.ok(['running', 'cancelled'].includes(cc.status));
    const fin = await until(async () => { const o = (await g('m', `${B}/cterm/sessions/${s.id}/output`)).json; const c = o.commands.find((x) => x.id === l.id); const c2 = o.commands.find((x) => x.id === q2.id); return c.status === 'cancelled' && c2.status === 'ok' ? o : null; });
    assert.equal(fin.active, false); assert.equal((await p('m', `${B}/cterm/sessions/${s.id}/commands/${l.id}/cancel`)).json.replayed, true, 'cancelar de novo é idempotente');
    // interrupção por reinício: o que estava na fila/rodando vira "interrompido", nunca "ok"
    const lento = (await p('m', `${B}/cterm/sessions/${s.id}/commands`, { command: 'node lento.js' })).json; await until(async () => (await g('m', `${B}/cterm/sessions/${s.id}`)).json.commands.find((c) => c.id === lento.id)?.status === 'running');
    a.engine.db.prepare("UPDATE ct_cmds SET status='running' WHERE id=?").run(lento.id); assert.ok(reconcileCloudTerm(a.engine) >= 1);
    assert.equal((await g('m', `${B}/cterm/sessions/${s.id}`)).json.commands.find((c) => c.id === lento.id).status, 'interrupted');
    assert.equal((await p('m', `${B}/cterm/sessions/${s.id}/close`)).json.status, 'closed'); assert.equal((await p('m', `${B}/cterm/sessions/${s.id}/commands`, { command: 'help' })).status, 409);
    const st = (await g('m', `${B}/cterm/stats`)).json; assert.equal(st.isolation, 'netns');
  } finally { await a.close(); }
});

const APP = `import http from 'node:http'; import fs from 'node:fs'; import { DatabaseSync } from 'node:sqlite';
http.createServer((q, r) => {
  if (q.url === '/healthz') return r.end('ok');
  if (q.url === '/info') { const db = new DatabaseSync(process.env.TDC_DB); db.exec('CREATE TABLE IF NOT EXISTS t(x)'); db.exec("INSERT INTO t VALUES ('" + process.env.TDC_ENV + "')"); const n = db.prepare('SELECT COUNT(*) c FROM t').get().c; db.close(); r.setHeader('Set-Cookie', 'a=b'); return r.end(JSON.stringify({ env: process.env.TDC_ENV, flag: process.env.FEATURE_FLAG ?? null, rows: n, db: process.env.TDC_DB })); }
  if (q.url === '/peek') { try { r.end(fs.readFileSync(process.env.TDC_DATA.replace(/\\/data\\/[a-z]+\\//, '/data/' + (process.env.TDC_ENV === 'sandbox' ? 'staging' : 'sandbox') + '/') + '/.isolation-probe', 'utf8')); } catch (e) { r.end('bloqueado:' + e.code); } return; }
  r.end('home');
}).listen(Number(process.env.PORT), '127.0.0.1');`;

test('[B4-02] Sandbox/Testing/Staging independentes: perfis, papéis, cotas, janela, banco próprio, subdomínio e isolamento provado', async () => {
  const { a, g, p } = await setup();
  try {
    const pid = (await p('m', '/api/projects', { name: 'Env', kind: 'project' })).json.id;
    // perfis independentes e versionados
    const pr0 = (await g('v', `${B}/envs/profiles`)).json; assert.deepEqual(pr0.map((x) => x.environment), ['sandbox', 'testing', 'staging']); assert.ok(pr0.every((x) => x.version === 0 && x.configured === false));
    assert.equal((await p('m', `${B}/envs/profiles/sandbox`, { memoryMb: 64 })).status, 403, 'membro não configura');
    assert.equal((await p('o', `${B}/envs/profiles/sandbox`, { vars: { API_TOKEN: 'x' } })).status, 400, 'nome sugere segredo');
    assert.equal((await p('o', `${B}/envs/profiles/sandbox`, { vars: { PORT: '1' } })).status, 400, 'variável reservada');
    assert.equal((await p('o', `${B}/envs/profiles/sandbox`, { vars: { OK: ['sk', 'abcdefghijklmnopqrstuvwxyz1234'].join('-') } })).status, 400, 'valor com cara de segredo');
    assert.equal((await p('o', `${B}/envs/profiles/sandbox`, { memoryMb: 8 })).status, 400);
    const sb = (await p('o', `${B}/envs/profiles/sandbox`, { vars: { FEATURE_FLAG: 'sandbox-on' }, memoryMb: 64, maxApps: 1, baseDomain: 'tdc.test' })).json; assert.equal(sb.version, 1); assert.equal(sb.vars.FEATURE_FLAG, 'sandbox-on');
    const all = (await g('o', `${B}/envs/profiles`)).json; assert.equal(all.find((x) => x.environment === 'staging').version, 0, 'configurar o sandbox não toca Staging'); assert.equal(all.find((x) => x.environment === 'testing').vars.FEATURE_FLAG, undefined);
    await p('o', `${B}/envs/profiles/sandbox`, { memoryMb: 80 }); assert.equal((await g('o', `${B}/envs/profiles/sandbox/history`)).json.length, 2, 'versões do perfil');
    assert.equal((await g('x', `${B}/envs/profiles`)).json.find((x) => x.environment === 'sandbox').configured, false, 'isolado por organização');
    // execução: variáveis do ambiente + banco próprio
    await p('m', `/api/projects/${pid}/releases`, { version: 'v1', entry: 'server.mjs', files: { 'server.mjs': APP } });
    await p('m', `/api/projects/${pid}/releases`, { version: 'v2', entry: 'server.mjs', files: { 'server.mjs': APP } });
    const prom = (t, env, v, op) => p(t, `/api/projects/${pid}/promote`, { environment: env, version: v }, { 'Idempotency-Key': op });
    for (const [env, v] of [['sandbox', 'v1'], ['testing', 'v1'], ['staging', 'v2']]) assert.equal((await prom('o', env, v, `op-${env}`)).status, 201);
    for (const env of ['sandbox', 'testing', 'staging']) assert.ok((await p('o', `/api/projects/${pid}/runtime/${env}/start`)).status < 300, `start ${env}`);
    const rt = Object.fromEntries((await g('o', `/api/projects/${pid}/runtime`)).json.map((r) => [r.environment, r]));
    const info = {}; for (const env of ['sandbox', 'testing', 'staging']) { info[env] = JSON.parse((await get(rt[env].port, '/info')).body); }
    assert.equal(info.sandbox.flag, 'sandbox-on'); assert.equal(info.testing.flag, null); assert.equal(info.staging.flag, null);
    assert.equal(new Set(Object.values(info).map((i) => i.db)).size, 3, 'um banco por ambiente');
    await get(rt.sandbox.port, '/info'); assert.equal(JSON.parse((await get(rt.sandbox.port, '/info')).body).rows, 3, 'sandbox acumula só os seus dados'); assert.equal(JSON.parse((await get(rt.staging.port, '/info')).body).rows, 2, 'Staging não vê as linhas do Sandbox');
    assert.deepEqual(new Set(Object.values(rt).map((r) => r.port)).size, 3);
    // cota de apps do ambiente (maxApps=1 no sandbox) e papéis
    const pid2 = (await p('m', '/api/projects', { name: 'Env2', kind: 'project' })).json.id;
    await p('m', `/api/projects/${pid2}/releases`, { version: 'v1', entry: 'server.mjs', files: { 'server.mjs': APP } }); await p('o', `/api/projects/${pid2}/promote`, { environment: 'sandbox', version: 'v1' }, { 'Idempotency-Key': 'op-s2' });
    assert.equal((await p('o', `/api/projects/${pid2}/runtime/sandbox/start`)).status, 429, 'limite de apps do ambiente');
    await p('o', `${B}/envs/profiles/testing`, { startRoles: ['owner'] }); assert.equal((await p('ap', `/api/projects/${pid}/runtime/testing/stop`)).status, 403, 'aprovador barrado pelo perfil do Testing'); assert.ok((await p('ap', `/api/projects/${pid}/runtime/sandbox/stop`)).status < 300, 'mas não no Sandbox');
    // janela de promoção do Staging (UTC) — fecha e abre conforme o relógio do motor
    const now = new Date(a.engine.now()); const wrongDay = (now.getUTCDay() + 3) % 7;
    await p('o', `${B}/envs/profiles/staging`, { window: { days: [wrongDay], fromHour: 0, toHour: 24 } });
    await p('m', `/api/projects/${pid}/releases`, { version: 'v3', entry: 'server.mjs', files: { 'server.mjs': APP } });
    const closed = await prom('o', 'staging', 'v3', 'op-win'); assert.equal(closed.status, 409); assert.ok(a.engine.db.prepare("SELECT COUNT(*) c FROM audit_events WHERE reason='WINDOW_CLOSED'").get().c >= 1, 'negativa auditada com o motivo');
    assert.equal((await prom('o', 'testing', 'v3', 'op-win-t')).status, 201, 'a janela é só do Staging');
    await p('o', `${B}/envs/profiles/staging`, { window: { days: [0, 1, 2, 3, 4, 5, 6], fromHour: 0, toHour: 24 } }); assert.equal((await prom('o', 'staging', 'v3', 'op-win2')).status, 201);
    assert.equal((await p('o', `${B}/envs/profiles/staging`, { window: { days: [9], fromHour: 5, toHour: 3 } })).status, 400);
    // independência e prova viva de isolamento de arquivos
    const ind = (await g('o', `${B}/envs/independence?projectId=${pid}`)).json; assert.equal(ind.allOk, true); assert.equal(new Set(ind.environments.map((e) => e.paths.db)).size, 3);
    const pb = (await p('o', `${B}/envs/sandbox/probe`, { projectId: pid })).json; assert.equal(pb.allBlocked, true); assert.deepEqual(pb.results.map((r) => r.result), ['ERR_ACCESS_DENIED', 'ERR_ACCESS_DENIED']);
    assert.equal((await p('m', `${B}/envs/sandbox/probe`, { projectId: pid })).status, 403);
    // subdomínio: o proxy só resolve Host válido de app em execução, remove cookies e não vaza outros ambientes
    const u = (await g('o', `${B}/envs/staging/url?projectId=${pid}`)).json; assert.equal(u.host, null, 'sem baseDomain no staging'); await p('o', `${B}/envs/profiles/staging`, { baseDomain: 'tdc.test' });
    const hs = (await g('o', `${B}/envs/staging/url?projectId=${pid}`)).json.host; assert.match(hs, /^staging--prj-[a-z0-9-]+\.tdc\.test$/);
    await p('o', `/api/projects/${pid}/runtime/staging/start`);
    await p('o', `/api/projects/${pid}/runtime/testing/stop`);
    const proxy = createEnvProxy(a.engine, { base: 'tdc.test' }); await new Promise((r) => proxy.listen(0, '127.0.0.1', r)); const pp = proxy.address().port;
    try {
      const ok = await get(pp, '/info', hs); assert.equal(ok.status, 200); assert.equal(JSON.parse(ok.body).env, 'staging'); assert.equal(ok.headers['set-cookie'], undefined, 'cookies do app não saem'); assert.match(ok.headers['content-security-policy'], /sandbox/); assert.equal(ok.headers['x-tdc-environment'], 'staging');
      assert.equal((await get(pp, '/', 'evil.example.com')).status, 404); assert.equal((await get(pp, '/', hs.replace('staging', 'testing'))).status, 404, 'host de outro ambiente (parado) não resolve para o Staging'); assert.equal((await get(pp, '/', hs.replace(/prj-[a-z0-9-]+/, 'prj-nao-existe'))).status, 404);
      await p('o', `/api/projects/${pid}/runtime/staging/stop`); assert.equal((await get(pp, '/', hs)).status, 404, 'app parado não é servido');
      assert.ok(a.engine.db.prepare("SELECT COUNT(*) c FROM metrics WHERE name='envproxy.requests'").get().c >= 1, 'observabilidade: requisições contadas');
    } finally { proxy.close(); }
    for (const env of ['sandbox', 'testing', 'staging']) await p('o', `/api/projects/${pid}/runtime/${env}/stop`);
  } finally { await a.close(); }
});

const PG = (slug, title, secs, extra = {}) => ({ slug, title, sections: secs, seo: { title: `${title} | Loja Azul`, description: `Página ${title} da Loja Azul` }, ...extra });
test('[B4-03] Site Studio: biblioteca de seções, várias páginas, auditoria SEO/links, versões, publicação em ambiente de teste e URL', async () => {
  const { a, g, p } = await setup();
  try {
    const pid = (await p('m', '/api/projects', { name: 'Site', kind: 'project' })).json.id;
    const sec = (await p('m', `${B}/site/sections/seed`)).json; assert.deepEqual(sec.map((s) => s.key).sort(), ['cta', 'features', 'footer', 'hero']);
    assert.equal((await p('v', `${B}/site/sections/xss`, { name: 'x', html: '<p>oi</p>' })).status, 403);
    const xs = (await p('m', `${B}/site/sections/xss`, { name: 'Ruim', html: '<script>alert(1)</script><p onclick="x()">oi</p><img src=javascript:alert(1)>' })).json; assert.doesNotMatch(JSON.stringify(xs), /script|onclick|javascript/, 'higienizada');
    const hero = { section: 'hero', vars: { title: 'Bem-vindo', lead: 'Tudo azul', cta: 'Ver preços', cta_href: 'precos.html' } };
    const site = { name: 'Loja Azul', projectId: pid, theme: { brand: '#0044cc' }, pages: [PG('index', 'Início', [hero, { section: 'footer', vars: { title: 'Loja Azul' } }]), PG('precos', 'Preços', [{ section: 'hero', vars: { title: 'Preços', lead: 'Planos', cta: 'Início', cta_href: 'index.html' } }, { section: 'features', vars: { title: 'Planos', f1: 'A', f2: 'B', f3: 'C' } }, { section: 'cta', vars: { title: 'Fale', cta: 'Contato', cta_href: 'contato.html' } }])] };
    assert.equal((await p('m', `${B}/site/sites/loja`, { ...site, pages: [] })).status, 400); assert.equal((await p('m', `${B}/site/sites/loja`, { ...site, pages: [PG('precos', 'P', [])] })).status, 400, 'exige index');
    assert.equal((await p('m', `${B}/site/sites/loja`, { ...site, pages: [PG('index', 'I', [{ section: 'nao-existe' }])] })).status, 404);
    assert.equal((await p('m', `${B}/site/sites/loja`, { ...site, domain: 'http://x' })).status, 400); assert.equal((await p('x', `${B}/site/sites/loja`, { ...site, projectId: pid })).status, 404, 'projeto de outra organização');
    assert.equal((await p('m', `${B}/site/sites/loja`, site)).status, 201);
    const au = (await g('m', `${B}/site/sites/loja/audit`)).json; assert.equal(au.ok, false); assert.ok(au.issues.some((i) => i.id === 'link-quebrado' && /contato/.test(i.msg)), 'link interno quebrado detectado');
    assert.equal((await p('o', `${B}/site/sites/loja/publish`, { environment: 'testing' })).status, 409, 'auditoria reprovada bloqueia publicação');
    const fixed = { ...site, pages: [...site.pages, PG('contato', 'Contato', [{ section: 'hero', vars: { title: 'Contato', lead: 'Fale', cta: 'Início', cta_href: 'index.html' } }, { section: 'features', vars: { title: 'Fale conosco', f1: 'Email', f2: 'Fone', f3: 'Chat' } }])], domain: 'azul.example.com' };
    const s2 = (await p('m', `${B}/site/sites/loja`, fixed)).json; assert.equal(s2.ver, 2); assert.equal((await g('m', `${B}/site/sites/loja/history`)).json.length, 2, 'versões do site');
    assert.equal((await g('m', `${B}/site/sites/loja/audit`)).json.ok, true);
    const sg = (await g('m', `${B}/site/sites/loja/seo/index`)).json; assert.equal(sg.source, 'deterministico'); assert.ok(sg.title.length <= 60 && sg.description.length <= 155); assert.equal(sg.ai.available, false);
    const dp = (await g('m', `${B}/site/sites/loja/domain-plan`)).json; assert.equal(dp.verified, false); assert.match(dp.records[1].value, /^tdc-site=[0-9a-f]{24}$/);
    assert.equal((await p('m', `${B}/site/sites/loja/publish`, { environment: 'testing' })).status, 403, 'membro não publica');
    const pub = await p('o', `${B}/site/sites/loja/publish`, { environment: 'testing' }); assert.equal(pub.status, 201, pub.text); assert.equal(pub.json.runtime.status, 'running');
    const port = pub.json.runtime.port; const home = await get(port, '/'); assert.equal(home.status, 200); assert.match(home.body, /<title>Início \| Loja Azul<\/title>/); assert.match(home.body, /rel="canonical" href="https:\/\/azul\.example\.com\/index\.html"/); assert.match(home.body, /<h1>Bem-vindo<\/h1>/);
    assert.equal((await get(port, '/precos.html')).status, 200); assert.equal((await get(port, '/../server.mjs')).status, 404, 'a release só serve arquivos do mapa fechado'); assert.equal((await get(port, '/server.mjs')).status, 404);
    assert.match((await get(port, '/sitemap.xml')).body, /azul\.example\.com\/precos\.html/); assert.match((await get(port, '/robots.txt')).body, /Sitemap:/); assert.match((await get(port, '/site.css')).body, /--brand:#0044cc/);
    const rep = await p('o', `${B}/site/sites/loja/publish`, { environment: 'testing' }); assert.equal(rep.status, 201, 'republicar o mesmo conteúdo é idempotente'); assert.equal(rep.json.version, pub.json.version);
    assert.equal((await g('v', `${B}/site/sites/loja`)).json.publications.length >= 1, true);
    assert.equal((await g('x', `${B}/site/sites`)).json.length, 0, 'isolado por organização');
    await p('o', `/api/projects/${pid}/runtime/testing/stop`);
  } finally { await a.close(); }
});

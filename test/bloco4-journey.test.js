import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { bootApi } from './api-helper.js';
import { createUser } from './identity-shim.js';
import { stopRuntime } from '../src/runtime.js';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const f = (p, content) => ({ path: p, content, sha256: sha(content) });
const APP = "import http from 'node:http';\nhttp.createServer((q, r) => r.end('jornada-ok')).listen(Number(process.env.PORT), '127.0.0.1');\n";
const get = (port) => new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: '/' }, (x) => { let s = ''; x.on('data', (c) => (s += c)); x.on('end', () => res(s)); }).on('error', rej));

test('[B4-10] Jornada integrada: Empresa → Produto → Projeto → Módulo → Importação → Arquitetura → Desenvolvimento → Agentes → Revisão → Segurança → Versionamento → Ambiente privado → Testes → Backup, com negativas e isolamento', async () => {
  const a = await bootApi(); a.engine.runtimeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-b4j-')); a.engine.backupRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-b4jb-'));
  a.users['approver-a'] = { ...createUser(a.engine.db, { id: 'approver-a', orgId: 'org-a', kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: 'org-a' };
  const steps = []; const ok = (name, cond, ev) => { assert.ok(cond, `${name}: ${ev ?? ''}`); steps.push(name); };
  let pid;
  try {
    const T = { o: await a.login('owner-a'), m: await a.login('member-a'), v: await a.login('viewer-a'), ap: await a.login('approver-a'), x: await a.login('owner-b') }; await a.mfa(T.o, 'owner-a'); await a.mfa(T.x, 'owner-b');
    const c = (t, me, p, body, headers) => a.call(me, p, { token: T[t], body, headers });
    // 1 Empresa
    ok('empresa', (await c('o', 'PATCH', '/api/org', { name: 'Agência Jornada' })).json.name === 'Agência Jornada'); ok('empresa-negativa', (await c('m', 'PATCH', '/api/org', { name: 'X' })).status === 403);
    // 2 Produto  3 Projeto  4 Módulo
    const comp = (await c('o', 'POST', '/api/product-tree/nodes', { kind: 'company', name: 'Agência Jornada' })).json; ok('produto-empresa-no', !!comp.id, JSON.stringify(comp));
    const prod = (await c('o', 'POST', '/api/product-tree/nodes', { parentId: comp.id, kind: 'product', name: 'Produto J' })).json; ok('produto', !!prod.id, JSON.stringify(prod));
    pid = (await c('m', 'POST', '/api/projects', { name: 'Projeto Jornada', kind: 'project' })).json.id; ok('projeto', !!pid);
    const pnode = (await c('o', 'POST', '/api/product-tree/nodes', { parentId: prod.id, kind: 'project', name: 'Projeto Jornada', projectId: pid })).json; ok('projeto-na-arvore', !!pnode.id, JSON.stringify(pnode));
    const modPrj = (await c('m', 'POST', '/api/projects', { name: 'Módulo Checkout', kind: 'module' })).json.id; const mod = (await c('o', 'POST', '/api/product-tree/nodes', { parentId: pnode.id, kind: 'module', name: 'Módulo Checkout', projectId: modPrj })).json; ok('modulo', !!mod.id, JSON.stringify(mod));
    ok('arvore-inválida-negada', (await c('o', 'POST', '/api/product-tree/nodes', { parentId: mod.id, kind: 'company', name: 'Errado' })).status === 400);
    // 5 Importação (preflight não cria; confirmação cria; original preservado)
    const FILES = [f('app/package.json', '{"name":"demo"}'), f('app/src/index.js', 'export const x = 1;\n')];
    const pv = (await c('m', 'POST', '/api/imports', { source: 'computer', label: 'pasta', files: FILES })).json; ok('importacao-preflight', pv.status === 'previewed');
    const cf = await c('m', 'POST', `/api/imports/${pv.id}/confirm`, { dest: { kind: 'project', name: 'App importado', environment: 'sandbox' } }); ok('importacao-confirmada', cf.status < 300, cf.text);
    ok('importacao-isolada', (await c('x', 'GET', '/api/imports')).json.every((i) => i.id !== pv.id));
    // 6 Arquitetura
    const d = await c('m', 'POST', '/api/architecture/discover'); ok('arquitetura-descoberta', d.status < 300, d.text);
    const ents = (await c('m', 'GET', '/api/architecture/entities?type=project')).json; ok('arquitetura-conhece-projeto', JSON.stringify(ents).includes('Projeto Jornada'));
    // 7 Desenvolvimento
    const W = (s) => `/api/projects/${pid}/ws/${s}`; const cm = (await c('m', 'POST', W('commit'), { message: 'app', changes: [{ op: 'write', path: 'server.mjs', content: APP }, { op: 'write', path: 't.test.js', content: 'process.exit(0)' }] })).json; ok('desenvolvimento-commit', !!cm.id, JSON.stringify(cm));
    ok('desenvolvimento-viewer-negado', (await c('v', 'POST', W('commit'), { message: 'x', changes: [{ op: 'write', path: 'a.js', content: '1' }] })).status === 403); ok('desenvolvimento-outra-org-negada', (await c('x', 'GET', W('log'))).status === 404);
    // 8 Agentes (equipe e orquestração de missão local indisponível sem Ollama => erro claro, não simulação)
    const ag = await c('o', 'GET', '/api/agents'); ok('agentes-lista', ag.status === 200 && Array.isArray(ag.json)); const router = (await c('m', 'GET', '/api/b4/ai/router')).json; ok('agentes-roteador-custo-zero', /custo zero/.test(router.costPolicy) && router.openrouter.keyConfigured === false);
    // 9 Revisão: homologação por aprovador (papel distinto do autor)
    await c('m', 'POST', `/api/projects/${pid}/versions/label`, { commit: cm.id, channel: 'candidate', label: 'rc1' });
    ok('teste-definir', (await c('m', 'POST', `/api/projects/${pid}/tests`, { key: 'CT-J1', title: 'Jornada', area: 'Painel', action: 'Promover' })).status < 300);
    ok('revisao-sem-evidencia-nao-homologa', (await c('ap', 'POST', `/api/projects/${pid}/versions/label`, { commit: cm.id, channel: 'homologated', label: 'h0' })).status >= 400);
    const run0 = await c('m', 'POST', `/api/projects/${pid}/tests/CT-J1/runs`, { environment: 'sandbox', result: 'pass', version: cm.id, evidence: 'execução manual conferida no sandbox' }, { 'Idempotency-Key': 'j-0' }); ok('teste-evidencia-no-commit', run0.status < 300, run0.text);
    const tr = (await c('m', 'POST', W('term'), { command: 'test' })).json; ok('revisao-testes-no-terminal-contido', tr.status === 'ok', JSON.stringify(tr).slice(0, 200));
    ok('revisao-membro-nao-homologa', (await c('m', 'POST', `/api/projects/${pid}/versions/label`, { commit: cm.id, channel: 'homologated', label: 'h1' })).status === 403); await a.mfa(T.ap, 'approver-a');
    const hom = await c('ap', 'POST', `/api/projects/${pid}/versions/label`, { commit: cm.id, channel: 'homologated', label: 'h1' }); ok('revisao-aprovador-homologa', hom.status < 300, hom.text);
    // 10 Segurança
    const post = (await c('o', 'GET', '/api/security/posture')).json; ok('seguranca-postura-com-evidencia', Array.isArray(post.checks) && post.checks.every((k) => k.evidence));
    // 11 Versionamento
    const ver = (await c('m', 'GET', '/api/versions')).json.find((p) => p.projectId === pid); ok('versionamento-canais', ver?.channels?.homologated?.commit === cm.id, JSON.stringify(ver));
    // 12 Ambiente privado: distribuição → recebimento → app executando
    const ds = (await c('ap', 'POST', `/api/projects/${pid}/distributions`, { commit: cm.id, targetEnv: 'testing' })).json; ok('ambiente-distribuicao', /^tdcd_/.test(ds.token ?? ''), JSON.stringify(ds));
    const zip = Buffer.from(await (await fetch(a.base + ds.downloadPath, { headers: { Authorization: `Bearer ${ds.token}` } })).arrayBuffer());
    const rc = await c('o', 'POST', '/api/b4/dist/receive', { zipBase64: zip.toString('base64') }); ok('ambiente-recebido', rc.status < 300, rc.text);
    const port = a.engine.db.prepare("SELECT port FROM runtimes WHERE project_id=? AND environment='testing' AND status='running'").get(pid)?.port; ok('ambiente-executando', (await get(port)) === 'jornada-ok');
    // 13 Testes
    const run = await c('m', 'POST', `/api/projects/${pid}/tests/CT-J1/runs`, { environment: 'testing', result: 'pass', version: rc.json.version, evidence: 'app respondeu jornada-ok na porta do ambiente' }, { 'Idempotency-Key': 'j-1' }); ok('teste-execucao-registrada', run.status < 300, run.text);
    ok('teste-matriz-isolada', (await c('x', 'GET', `/api/projects/${pid}/tests/matrix`)).status === 404);
    // 14 Backup + persistência
    const bk = await c('o', 'POST', '/api/custody/backups'); ok('backup-criado', bk.status < 300, bk.text); const vr = (await c('o', 'GET', `/api/custody/backups/${bk.json.name}/verify`)).json; ok('backup-verificado', vr.ok === true && vr.corrupted.length === 0);
    const rs = (await c('o', 'POST', `/api/custody/backups/${bk.json.name}/restore-check`)).json; ok('backup-restauracao-provada', rs.ok === true || rs.restored === true || !!rs.counts, JSON.stringify(rs).slice(0, 200));
    ok('persistencia-no-banco', a.engine.db.prepare('SELECT count(*) n FROM audit_events WHERE org_id=?').get('org-a').n > 20 && a.engine.db.prepare("SELECT count(*) n FROM ws_commits WHERE project_id=?").get(pid).n >= 1);
    assert.equal(steps.length >= 30, true, `passos: ${steps.length}`); fs.mkdirSync(path.join(process.cwd(), 'evidencias'), { recursive: true });
    fs.writeFileSync(path.join(process.cwd(), 'evidencias', 'bloco4-jornada.json'), `${JSON.stringify({ test: 'B4-10', steps, total: steps.length, at: new Date().toISOString() }, null, 1)}\n`);
  } finally { if (pid) { try { await stopRuntime(a.engine, { id: 'owner-a', orgId: 'org-a', kind: 'human', roles: ['owner'], projects: '*', mfaAt: a.engine.now() }, pid, 'testing'); } catch { /* ja parado */ } } await a.close(); }
});

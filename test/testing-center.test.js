import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { ingestTap } from '../src/testing.js';

const J = (r) => r.json;
async function setup() {
  const a = await bootApi();
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') };
  await a.mfa(T.owner, 'owner-a');
  const pid = J(await a.call('POST', '/api/projects', { token: T.member, body: { name: 'Projeto sob teste' } })).id;
  return { a, T, pid };
}
const def = (a, t, pid, key, extra = {}) => a.call('POST', `/api/projects/${pid}/tests`, { token: t, body: { key, title: `Caso ${key}`, area: 'Painel', action: 'Promover', ...extra } });
const run = (a, t, pid, key, op, body = {}) => a.call('POST', `/api/projects/${pid}/tests/${key}/runs`, { token: t, headers: { 'Idempotency-Key': op }, body: { environment: 'sandbox', result: 'pass', version: 'v1', evidence: 'captura 12 conferida', ...body } });
const promote = (a, t, pid, env, op, version) => a.call('POST', `/api/projects/${pid}/promote`, { token: t, headers: { 'Idempotency-Key': op }, body: { environment: env, version } });

test('[TST-01] casos e matriz: papeis, isolamento, estado por ambiente e resumo calculado', async () => {
  const { a, T, pid } = await setup();
  try {
    assert.equal((await def(a, T.viewer, pid, 'CT-01')).status, 403);
    assert.equal((await def(a, T.member, pid, 'CT-01')).status, 201);
    assert.equal((await def(a, T.member, pid, 'CT-01')).status, 409);
    assert.equal((await def(a, T.member, pid, 'x y')).status, 400); assert.equal((await def(a, T.member, pid, 'CT-02', { title: '' })).status, 400);
    assert.equal((await def(a, T.other, pid, 'CT-09')).status, 404, 'outra organizacao');
    await def(a, T.member, pid, 'CT-02');
    let m = J(await a.call('GET', `/api/projects/${pid}/tests/matrix`, { token: T.viewer }));
    assert.equal(m.rows.length, 2); assert.ok(m.rows.every((r) => ['sandbox', 'testing', 'staging'].every((e) => r.cells[e].state === 'not_run')));
    assert.deepEqual(m.summary.sandbox, { pass: 0, fail: 0, blocked: 0, stale: 0, not_run: 2, deployedVersion: null });
    assert.equal((await a.call('GET', `/api/projects/${pid}/tests/matrix`, { token: T.other })).status, 404);
    assert.equal((await a.call('GET', `/api/projects/${pid}/tests/matrix`)).status, 401);
  } finally { await a.close(); }
});

test('[TST-02] execucoes: pass exige evidencia, idempotentes, historico append-only, nao vazam entre ambientes', async () => {
  const { a, T, pid } = await setup();
  try {
    await def(a, T.member, pid, 'CT-01');
    assert.equal((await run(a, T.viewer, pid, 'CT-01', 'o1')).status, 403);
    assert.equal((await run(a, T.member, pid, 'CT-01', 'o1', { evidence: '' })).status, 400, 'pass sem evidencia');
    assert.equal((await run(a, T.member, pid, 'CT-01', 'o1', { environment: 'producao' })).status, 400);
    assert.equal((await run(a, T.member, pid, 'CT-99', 'o1')).status, 404);
    assert.equal((await a.call('POST', `/api/projects/${pid}/tests/CT-01/runs`, { token: T.member, body: { environment: 'sandbox', result: 'pass', version: 'v1', evidence: 'x' } })).status, 400, 'sem Idempotency-Key');
    const r1 = await run(a, T.member, pid, 'CT-01', 'o1'); assert.equal(r1.status, 201);
    const r2 = await run(a, T.member, pid, 'CT-01', 'o1'); assert.equal(r2.status, 200); assert.equal(r2.json.replayed, true);
    assert.equal((await run(a, T.member, pid, 'CT-01', 'o1', { result: 'fail' })).status, 409, 'operacao reutilizada com outro resultado');
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM test_runs').get().c, 1);
    await run(a, T.member, pid, 'CT-01', 'o2', { result: 'fail', evidence: 'erro 500 na tela' });
    const h = J(await a.call('GET', `/api/projects/${pid}/tests/CT-01/runs`, { token: T.viewer })); assert.deepEqual(h.map((x) => x.result), ['fail', 'pass'], 'historico preservado, mais recente primeiro');
    const m = J(await a.call('GET', `/api/projects/${pid}/tests/matrix`, { token: T.viewer }));
    assert.equal(m.rows[0].cells.sandbox.state, 'fail'); assert.equal(m.rows[0].cells.testing.state, 'not_run', 'ambientes independentes');
    assert.equal(m.rows[0].cells.sandbox.executorKind, 'human');
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='test.record' AND reason='fail'").get());
  } finally { await a.close(); }
});

test('[TST-03] resultado so vale para a versao em que foi obtido: promover versao nova torna o resultado DESATUALIZADO', async () => {
  const { a, T, pid } = await setup();
  try {
    await def(a, T.member, pid, 'CT-01');
    await promote(a, T.owner, pid, 'sandbox', 'p1', 'v1');
    await run(a, T.member, pid, 'CT-01', 'r1', { version: 'v1' });
    let m = J(await a.call('GET', `/api/projects/${pid}/tests/matrix`, { token: T.viewer }));
    assert.equal(m.rows[0].cells.sandbox.state, 'pass'); assert.equal(m.summary.sandbox.deployedVersion, 'v1');
    await promote(a, T.owner, pid, 'sandbox', 'p2', 'v2');
    m = J(await a.call('GET', `/api/projects/${pid}/tests/matrix`, { token: T.viewer }));
    assert.equal(m.rows[0].cells.sandbox.state, 'stale', 'o pass de v1 nao vale para v2'); assert.equal(m.summary.sandbox.stale, 1); assert.equal(m.summary.sandbox.pass, 0);
    await run(a, T.member, pid, 'CT-01', 'r2', { version: 'v2' });
    assert.equal(J(await a.call('GET', `/api/projects/${pid}/tests/matrix`, { token: T.viewer })).rows[0].cells.sandbox.state, 'pass');
  } finally { await a.close(); }
});

test('[TST-04] importacao de saida TAP real do node:test: cria casos, registra como automatizado, idempotente por lote, ignora skip e subtestes', async () => {
  const { a, T, pid } = await setup();
  try {
    const principal = { id: 'human:operador', kind: 'human', orgId: 'org-a', roles: ['owner'], projects: '*', mfaAt: Date.now() };
    const tap = ['TAP version 13', 'ok 1 - [SEC-01] cliente sem prompts', 'not ok 2 - [SEC-02] sem source maps', '  ok 1 - subteste ignorado', 'ok 3 - sem prefixo de id', 'ok 4 - [SEC-03] pulado # SKIP motivo', 'ok 5 - [REC-01] retomada apos kill'].join('\n');
    const o1 = ingestTap(a.engine, principal, { projectId: pid, environment: 'testing', version: 'abc123', tap, batch: 'lote-1' });
    assert.deepEqual(o1, { recorded: 3, created: 3, replayed: 0, skipped: 2 });
    const o2 = ingestTap(a.engine, principal, { projectId: pid, environment: 'testing', version: 'abc123', tap, batch: 'lote-1' });
    assert.deepEqual(o2, { recorded: 0, created: 0, replayed: 3, skipped: 2 }, 'mesmo lote nao duplica');
    const m = J(await a.call('GET', `/api/projects/${pid}/tests/matrix`, { token: T.viewer }));
    assert.deepEqual(m.rows.map((r) => [r.key, r.cells.testing.state, r.cells.testing.executorKind]), [['REC-01', 'pass', 'automated'], ['SEC-01', 'pass', 'automated'], ['SEC-02', 'fail', 'automated']]);
    assert.deepEqual({ pass: m.summary.testing.pass, fail: m.summary.testing.fail }, { pass: 2, fail: 1 });
  } finally { await a.close(); }
});

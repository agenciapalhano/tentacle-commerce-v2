import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { createUser } from './identity-shim.js';

async function setup() {
  const a = await bootApi();
  a.users['approver-a'] = { ...createUser(a.engine.db, { id: 'approver-a', orgId: 'org-a', kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: 'org-a' };
  const t = {}; for (const u of ['owner-a', 'member-a', 'viewer-a', 'owner-b', 'approver-a']) t[u] = await a.login(u);
  const call = (m, u, p, body) => a.call(m, p, { token: t[u], body });
  return { a, t, get: (u, p) => call('GET', u, p), post: (u, p, body = {}) => call('POST', u, p, body) };
}
const E = '/api/events'; const W = '/api/workflow'; const X = '/api/studio3';
const WF = { name: 'Registrar opt-out', start: 'a', steps: { a: { type: 'action', handler: 'set', args: { name: 'quem', value: '{{trigger.payload.actor}}' }, next: 'b' }, b: { type: 'action', handler: 'note', args: { text: 'evento {{trigger.topic}} de {{vars.quem}}' }, next: 'z' }, z: { type: 'end' } } };

test('[STU-01] Workflow Studio: validação, separação de funções, execução com contexto, aprovação humana e isolamento', async () => {
  const { a, get, post } = await setup();
  try {
    assert.equal((await post('member-a', `${W}/definitions/wf-ruim`, { name: 'x', start: 'a', steps: { a: { type: 'action', handler: 'shell', next: 'a' } } })).status, 400, 'ação fora da lista');
    assert.equal((await post('member-a', `${W}/definitions/wf-ciclo`, { name: 'x', start: 'a', steps: { a: { type: 'action', handler: 'note', args: { text: 'x' }, next: 'b' }, b: { type: 'action', handler: 'note', args: { text: 'y' }, next: 'a' } } })).status, 400, 'ciclo');
    assert.equal((await post('member-a', `${W}/definitions/wf-um`, WF)).status, 201);
    assert.equal((await post('member-a', `${W}/definitions/wf-um/status`, { status: 'ativo' })).status, 403, 'membro não ativa');
    assert.equal((await post('owner-a', `${W}/definitions/wf-um/run`, {})).status, 409, 'rascunho só roda em teste');
    const t1 = (await post('owner-a', `${W}/definitions/wf-um/run`, { test: true, trigger: { topic: 'x.y', payload: { actor: 'ana' } } })).json; assert.equal(t1.state, 'concluido'); assert.equal((await get('owner-a', `${W}/runs`)).json[0].vars.quem, 'ana'); assert.ok((await get('owner-a', `${W}/runs`)).json[0].log.some((l) => /evento x\.y de ana/.test(l.result)));
    assert.equal((await post('owner-a', `${W}/definitions/wf-um/status`, { status: 'ativo' })).status, 201); assert.equal((await post('member-a', `${W}/definitions/wf-um`, WF)).status, 409, 'ativo é imutável');
    const ap = { name: 'Com aprovação', start: 'c', steps: { c: { type: 'condition', left: '$trigger.valor', op: '>', right: 100, then: 'p', else: 'z' }, p: { type: 'approval', approverRole: 'approver', next: 'z' }, z: { type: 'end' } } };
    await post('member-a', `${W}/definitions/wf-ap`, ap); await post('approver-a', `${W}/definitions/wf-ap/status`, { status: 'ativo' });
    assert.equal((await post('owner-a', `${W}/definitions/wf-ap/run`, { trigger: { valor: 5 } })).json.state, 'concluido', 'ramo sem aprovação');
    const r = (await post('member-a', `${W}/definitions/wf-ap/run`, { trigger: { valor: 500 } })).json; assert.equal(r.state, 'aguardando_aprovacao');
    assert.equal((await post('member-a', `${W}/runs/${r.key}/decide`, { approve: true })).status, 403); assert.equal((await post('owner-b', `${W}/runs/${r.key}/decide`, { approve: true })).status, 404);
    const d = await post('approver-a', `${W}/runs/${r.key}/decide`, { approve: true }); assert.equal(d.status, 201); assert.equal(d.json.state, 'concluido');
    assert.equal((await get('owner-b', `${W}/definitions`)).json.length, 0, 'isolamento por organização');
  } finally { await a.close(); }
});

test('[STU-02] Barramento de eventos: assinatura → workflow, idempotência, retentativa, dead-letter e proteção contra laço', async () => {
  const { a, get, post } = await setup();
  try {
    assert.equal((await post('member-a', `${E}/publish`, { topic: 'audit.fake', payload: {} })).status, 400, 'audit.* é reservado');
    await post('member-a', `${W}/definitions/wf-um`, WF); await post('owner-a', `${W}/definitions/wf-um/status`, { status: 'ativo' });
    assert.equal((await post('member-a', `${E}/subscriptions/sub-um`, { pattern: 'crm.*', consumer: 'workflow:inexistente' })).status, 409);
    assert.equal((await post('member-a', `${E}/subscriptions/sub-um`, { pattern: 'crm.*', consumer: 'workflow:wf-um' })).status, 201);
    const e1 = await post('member-a', `${E}/publish`, { topic: 'crm.optout', payload: { actor: 'bia' }, idempotencyKey: 'k1' }); assert.equal(e1.status, 201); const e2 = await post('member-a', `${E}/publish`, { topic: 'crm.optout', payload: { actor: 'bia' }, idempotencyKey: 'k1' });
    assert.equal(e2.json.id, e1.json.id, 'mesma chave → mesmo evento');
    const dsp = (await post('member-a', `${E}/dispatch`)).json; assert.equal(dsp.delivered, 1); assert.equal((await post('member-a', `${E}/dispatch`)).json.processed, 0, 'não reentrega');
    const runs = (await get('viewer-a', `${W}/runs`)).json; assert.equal(runs.length, 1); assert.equal(runs[0].source, 'evento'); assert.equal(runs[0].vars.quem, 'bia');
    // consumidor quebrado → retentativa com backoff → dead-letter → replay
    await post('member-a', `${W}/definitions/wf-ap`, { name: 'x', start: 'z', steps: { z: { type: 'end' } } }); await post('owner-a', `${W}/definitions/wf-ap/status`, { status: 'ativo' });
    await post('member-a', `${E}/subscriptions/sub-dois`, { pattern: 'fin.*', consumer: 'workflow:wf-ap' }); await post('owner-a', `${W}/definitions/wf-ap/status`, { status: 'rascunho' });
    await post('member-a', `${E}/publish`, { topic: 'fin.pago', payload: {} });
    let dead = 0; for (let i = 0; i < 6; i++) { a.engine.db.prepare('UPDATE ev_deliveries SET next_at_ms=0').run(); const r = (await post('member-a', `${E}/dispatch`)).json; dead += r.dead; }
    assert.equal(dead, 1, 'esgotou 5 tentativas'); const dl = (await get('viewer-a', `${E}/deliveries?status=dead`)).json; assert.equal(dl.length, 1); assert.match(dl[0].lastError, /conflict|ativo|CONFLICT/i); assert.equal(dl[0].attempts, 5);
    assert.equal((await post('member-a', `${E}/deliveries/${dl[0].id}/replay`)).status, 201); assert.equal((await get('viewer-a', `${E}/deliveries?status=pending`)).json.length, 1);
    assert.equal((await get('owner-b', `${E}/deliveries`)).json.length, 0); assert.equal((await post('viewer-a', `${E}/publish`, { topic: 'a.b' })).status, 403);
    // laço: workflow que emite wf.loop e assinatura wf.* para ele mesmo → profundidade máxima
    await post('member-a', `${W}/definitions/wf-laco`, { name: 'laço', start: 'a', steps: { a: { type: 'action', handler: 'emit', args: { topic: 'wf.laco' }, next: 'z' }, z: { type: 'end' } } }); await post('owner-a', `${W}/definitions/wf-laco/status`, { status: 'ativo' });
    await post('member-a', `${E}/subscriptions/sub-laco`, { pattern: 'wf.laco', consumer: 'workflow:wf-laco' }); await post('member-a', `${W}/definitions/wf-laco/run`, {});
    for (let i = 0; i < 12; i++) { a.engine.db.prepare('UPDATE ev_deliveries SET next_at_ms=0').run(); await post('member-a', `${E}/dispatch`); }
    const st = (await get('viewer-a', `${E}/stats`)).json; assert.ok(st.events <= 40, `laço contido (eventos=${st.events})`); const lr = (await get('viewer-a', `${W}/runs`)).json.filter((r) => r.workflow === 'wf-laco'); assert.ok(lr.length >= 2 && lr.length <= 6, `execuções do laço: ${lr.length}`);
  } finally { await a.close(); }
});

test('[STU-03] Automation Studio: evento da auditoria → workflow; agenda; ativação separada', async () => {
  const { a, get, post } = await setup();
  try {
    await post('member-a', `${W}/definitions/wf-um`, WF); await post('owner-a', `${W}/definitions/wf-um/status`, { status: 'ativo' });
    assert.equal((await post('member-a', `${W}/automations/au-um`, { name: 'Ao criar prompt', trigger: { type: 'evento', pattern: 'audit.cust.prompt*' }, workflow: 'wf-um' })).status, 201);
    assert.equal((await post('member-a', `${W}/automations/au-um/status`, { on: true })).status, 403); assert.equal((await post('approver-a', `${W}/automations/au-um/status`, { on: true })).status, 201);
    const seen = (await get('viewer-a', `${E}/subscriptions`)).json; assert.ok(seen.some((s) => s.key === 'auto-au-um' && s.status === 'active'));
    const cp = await post('member-a', '/api/custody/prompts/pr-teste', { title: 'Teste', template: 'Olá {{x}}' }); assert.ok([200, 201].includes(cp.status), JSON.stringify(cp.json));
    const dsp = (await post('member-a', `${E}/dispatch`)).json; assert.ok(dsp.delivered >= 1, `entregas ${JSON.stringify(dsp)}`); assert.ok((await get('viewer-a', `${W}/runs`)).json.some((r) => r.source === 'evento' && r.workflow === 'wf-um'));
    assert.equal((await post('member-a', `${W}/automations/au-ag`, { name: 'Agenda', trigger: { type: 'agenda', everyMinutes: 1 }, workflow: 'wf-um' })).status, 400, 'mínimo 5 min');
    await post('member-a', `${W}/automations/au-ag`, { name: 'Agenda', trigger: { type: 'agenda', everyMinutes: 5 }, workflow: 'wf-um' }); await post('approver-a', `${W}/automations/au-ag/status`, { on: true });
    assert.equal((await post('member-a', `${W}/tick`)).json.started.length, 1); assert.equal((await post('member-a', `${W}/tick`)).json.started.length, 0, 'não repete antes do intervalo');
    await post('approver-a', `${W}/automations/au-um/status`, { on: false }); assert.equal((await get('viewer-a', `${E}/subscriptions`)).json.find((s) => s.key === 'auto-au-um').status, 'inactive');
  } finally { await a.close(); }
});

const MODEL = { name: 'Loja', tables: [{ name: 'cliente', columns: [{ name: 'id', type: 'integer', pk: true }, { name: 'email', type: 'text', notNull: true, unique: true }] }, { name: 'pedido', columns: [{ name: 'id', type: 'integer', pk: true }, { name: 'cliente_id', type: 'integer', notNull: true, references: { table: 'cliente', column: 'id' }, onDelete: 'CASCADE' }, { name: 'total', type: 'real' }], indexes: [{ name: 'ix_pedido_cliente', columns: ['cliente_id'] }] }] };

test('[STU-04] Database Studio: validação, DDL por dialeto, verificação real em SQLite, consulta somente-leitura, diff com avisos', async () => {
  const { a, get, post } = await setup();
  try {
    assert.equal((await post('member-a', `${X}/db/models/m-um`, { name: 'x', tables: [{ name: 'select', columns: [{ name: 'id', type: 'integer', pk: true }] }] })).status, 400, 'nome reservado');
    assert.equal((await post('member-a', `${X}/db/models/m-um`, { name: 'x', tables: [{ name: 't', columns: [{ name: 'a', type: 'integer' }] }] })).status, 400, 'sem PK');
    assert.equal((await post('member-a', `${X}/db/models/m-um`, { name: 'x', tables: [{ name: 't', columns: [{ name: 'id', type: 'integer', pk: true }, { name: 'r', type: 'text', references: { table: 'z', column: 'id' } }] }] })).status, 400, 'FK inexistente');
    assert.equal((await post('member-a', `${X}/db/models/m-um`, MODEL)).status, 201);
    const sq = (await get('viewer-a', `${X}/db/models/m-um/ddl?dialect=sqlite`)).json.sql; const pg = (await get('viewer-a', `${X}/db/models/m-um/ddl?dialect=postgres`)).json.sql;
    assert.ok(sq.indexOf('CREATE TABLE cliente') < sq.indexOf('CREATE TABLE pedido'), 'ordem por dependência'); assert.match(sq, /FOREIGN KEY \(cliente_id\) REFERENCES cliente\(id\) ON DELETE CASCADE/); assert.match(pg, /DOUBLE PRECISION/); assert.match(pg, /BIGINT/);
    const v = (await post('member-a', `${X}/db/models/m-um/verify`)).json; assert.equal(v.ok, true); assert.deepEqual(v.rows, { cliente: 3, pedido: 3 });
    const q = (await post('viewer-a', `${X}/db/models/m-um/query`, { sql: 'SELECT c.email, COUNT(p.id) n FROM cliente c JOIN pedido p ON p.cliente_id=c.id GROUP BY c.email ORDER BY c.email' })).json; assert.equal(q.count, 3);
    for (const bad of ['DROP TABLE cliente', 'SELECT 1; DELETE FROM cliente', "SELECT * FROM cliente WHERE 1=1 -- ; x\n; PRAGMA writable_schema=1", 'WITH x AS (SELECT 1) DELETE FROM cliente', 'ATTACH DATABASE x AS y']) assert.equal((await post('viewer-a', `${X}/db/models/m-um/query`, { sql: bad })).status, 400, bad);
    const M2 = JSON.parse(JSON.stringify(MODEL)); M2.tables[1].columns.push({ name: 'obs', type: 'text', notNull: true }); M2.tables[0].columns = M2.tables[0].columns.filter((c) => c.name !== 'email'); M2.tables.push({ name: 'nota', columns: [{ name: 'id', type: 'integer', pk: true }] });
    await post('member-a', `${X}/db/models/m-um`, M2); const df = (await get('viewer-a', `${X}/db/models/m-um/diff?from=1&to=3`)).json; assert.ok(df.changes.some((c) => c.op === 'add_table' && c.table === 'nota')); assert.ok(df.changes.some((c) => c.op === 'drop_column' && c.column === 'email' && c.destructive)); assert.ok(df.changes.some((c) => c.op === 'add_column' && c.blocked)); assert.ok(df.warnings.length >= 2);
    const circ = { name: 'c', tables: [{ name: 'a', columns: [{ name: 'id', type: 'integer', pk: true }, { name: 'bid', type: 'integer', references: { table: 'b', column: 'id' } }] }, { name: 'b', columns: [{ name: 'id', type: 'integer', pk: true }, { name: 'aid', type: 'integer', references: { table: 'a', column: 'id' } }] }] }; assert.equal((await post('member-a', `${X}/db/models/m-circ`, circ)).status, 400, 'dependência circular');
    assert.equal((await get('owner-b', `${X}/db/models`)).json.length, 0);
  } finally { await a.close(); }
});

const PLUG = { name: 'Normaliza', code: 'function transform(i){ log("rodou"); return { nome: String(i.nome).trim().toUpperCase() }; }', hooks: ['transform'], tests: [{ hook: 'transform', input: { nome: '  ana ' }, expect: { nome: 'ANA' } }] };

test('[STU-05] Plugin Studio: varredura estática, teste em sandbox, aprovação separada, execução e limites', async () => {
  const { a, get, post } = await setup();
  try {
    for (const code of ['function transform(i){ return require("fs").readFileSync("/etc/passwd","utf8"); }', 'function transform(i){ return process.env; }', 'function transform(i){ return this.constructor.constructor("return process")(); }']) assert.equal((await post('member-a', `${X}/plugins/pl-ruim`, { ...PLUG, code })).status, 400);
    assert.equal((await post('member-a', `${X}/plugins/pl-um`, PLUG)).status, 201); assert.equal((await post('approver-a', `${X}/plugins/pl-um/status`, { to: 'aprovado' })).status, 409, 'sem teste');
    const t = (await post('member-a', `${X}/plugins/pl-um/test`)).json; assert.equal(t.ok, true, JSON.stringify(t)); assert.deepEqual(t.results[0].logs, ['rodou']);
    assert.equal((await post('member-a', `${X}/plugins/pl-um/status`, { to: 'aprovado' })).status, 403, 'membro não aprova');
    assert.equal((await post('approver-a', `${X}/plugins/pl-um/run`, { input: { nome: 'x' } })).status, 409, 'só aprovado executa');
    assert.equal((await post('approver-a', `${X}/plugins/pl-um/status`, { to: 'aprovado' })).status, 201);
    const r = (await post('viewer-a', `${X}/plugins/pl-um/run`, { input: { nome: ' zé ' } })).json; assert.equal(r.ok, true); assert.deepEqual(r.result, { nome: 'ZÉ' });
    assert.equal((await post('member-a', `${X}/plugins/pl-um`, PLUG)).status, 409, 'aprovado é imutável');
    // teste que falha mantém rascunho; laço infinito é interrompido
    await post('member-a', `${X}/plugins/pl-loop`, { name: 'Laço', code: 'function transform(i){ while(true){} }', tests: [{ hook: 'transform', input: 1, expect: 1 }] }); const lt = (await post('member-a', `${X}/plugins/pl-loop/test`)).json; assert.equal(lt.ok, false); assert.match(lt.results[0].error, /timed out|tempo|Script execution/i);
    await post('member-a', `${X}/plugins/pl-falha`, { name: 'F', code: 'function transform(i){ return 1; }', tests: [{ hook: 'transform', input: 1, expect: 2 }] }); assert.equal((await post('member-a', `${X}/plugins/pl-falha/test`)).json.ok, false); assert.equal((await get('viewer-a', `${X}/plugins`)).json.find((p) => p.key === 'pl-falha').status, 'rascunho');
    assert.equal((await get('owner-b', `${X}/plugins`)).json.length, 0);
  } finally { await a.close(); }
});

test('[STU-06] System Builder: prontidão por componente, bloqueios nomeados e pacote determinístico com SHA-256', async () => {
  const { a, get, post } = await setup();
  try {
    await post('member-a', `${X}/db/models/m-um`, MODEL); await post('member-a', `${X}/plugins/pl-um`, PLUG);
    assert.equal((await post('member-a', `${X}/systems/sis-um`, { name: 'Loja', components: [{ type: 'dbmodel', ref: 'm-um' }, { type: 'plugin', ref: 'pl-um' }, { type: 'workflow', ref: 'nao-existe' }] })).status, 201);
    const rd = (await get('viewer-a', `${X}/systems/sis-um/readiness`)).json; assert.equal(rd.ready, false); assert.equal(rd.blockers.length, 3); assert.ok(rd.blockers.some((b) => /não existe/.test(b))); assert.equal((await post('member-a', `${X}/systems/sis-um/bundle`)).status, 409);
    await post('member-a', `${X}/db/models/m-um/verify`); await post('member-a', `${X}/plugins/pl-um/test`); await post('approver-a', `${X}/plugins/pl-um/status`, { to: 'aprovado' }); await post('member-a', `${W}/definitions/wf-um`, WF); await post('owner-a', `${W}/definitions/wf-um/status`, { status: 'ativo' });
    await post('member-a', `${X}/systems/sis-um`, { name: 'Loja', components: [{ type: 'dbmodel', ref: 'm-um' }, { type: 'plugin', ref: 'pl-um' }, { type: 'workflow', ref: 'wf-um' }] });
    assert.equal((await get('viewer-a', `${X}/systems/sis-um/readiness`)).json.ready, true);
    const b1 = (await post('member-a', `${X}/systems/sis-um/bundle`)).json; const b2 = (await post('member-a', `${X}/systems/sis-um/bundle`)).json; assert.equal(b1.bundleSha256, b2.bundleSha256, 'determinístico'); assert.deepEqual(b1.files.map((f) => f.path).sort(), ['db/m-um.postgres.sql', 'db/m-um.sqlite.sql', 'manifest.json', 'plugins/pl-um.js', 'workflows/wf-um.json']);
    const mf = JSON.parse(b1.files.find((f) => f.path === 'manifest.json').content); for (const f of mf.files) assert.equal(b1.files.find((x) => x.path === f.path).sha256, f.sha256);
    assert.equal((await post('viewer-a', `${X}/systems/sis-um/bundle`)).status, 403);
  } finally { await a.close(); }
});

test('[STU-07] Manual Development Studio: critérios com evidência, verificação de sintaxe real, revisão com separação', async () => {
  const { a, get, post } = await setup();
  try {
    const T = { title: 'Somar', spec: 'soma', criteria: [{ text: 'soma(1,2)=3' }], files: [{ path: 'src/soma.mjs', content: 'export const soma = (a, b) => a + b;\n' }, { path: 'cfg.json', content: '{"a":1}' }] };
    assert.equal((await post('member-a', `${X}/tickets/tk-um`, { ...T, files: [{ path: '../x.js', content: '' }] })).status, 400, 'caminho fora');
    assert.equal((await post('member-a', `${X}/tickets/tk-um`, T)).status, 201); assert.equal((await post('member-a', `${X}/tickets/tk-um/status`, { to: 'em_revisao' })).status, 409, 'precisa iniciar');
    await post('member-a', `${X}/tickets/tk-um/status`, { to: 'em_desenvolvimento' }); assert.equal((await post('member-a', `${X}/tickets/tk-um/status`, { to: 'em_revisao' })).status, 409, 'sem verificação');
    await post('member-a', `${X}/tickets/tk-um`, { ...T, files: [{ path: 'src/soma.mjs', content: 'export const soma = (a, b => a + b;\n' }] }); const bad = (await post('member-a', `${X}/tickets/tk-um/check`)).json; assert.equal(bad.ok, false); assert.equal(bad.results[0].syntax, 'erro');
    await post('member-a', `${X}/tickets/tk-um`, { ...T, files: [...T.files, { path: 'a.json', content: '{x' }] }); assert.equal((await post('member-a', `${X}/tickets/tk-um/check`)).json.results.find((r) => r.path === 'a.json').syntax, 'erro');
    await post('member-a', `${X}/tickets/tk-um`, T); const ok = (await post('member-a', `${X}/tickets/tk-um/check`)).json; assert.equal(ok.ok, true, JSON.stringify(ok));
    assert.equal((await post('member-a', `${X}/tickets/tk-um/status`, { to: 'em_revisao' })).status, 409, 'critério sem evidência');
    assert.equal((await post('member-a', `${X}/tickets/tk-um/criteria/c1`, { done: true })).status, 409); assert.equal((await post('member-a', `${X}/tickets/tk-um/criteria/c1`, { done: true, evidence: 'teste soma passou' })).status, 201);
    assert.equal((await post('member-a', `${X}/tickets/tk-um/status`, { to: 'em_revisao' })).status, 201); assert.equal((await post('member-a', `${X}/tickets/tk-um/status`, { to: 'aprovado' })).status, 403);
    assert.equal((await post('approver-a', `${X}/tickets/tk-um/status`, { to: 'aprovado' })).status, 201); assert.equal((await post('approver-a', `${X}/tickets/tk-um/status`, { to: 'concluido' })).status, 201);
    assert.equal((await post('member-a', `${X}/tickets/tk-um`, T)).status, 409, 'concluído é imutável');
  } finally { await a.close(); }
});

test('[STU-08] AI Workspace + Design System + Painel executivo + Publish Center', async () => {
  const { a, get, post } = await setup();
  try {
    await post('member-a', '/api/custody/docs/dc-um', { title: 'Guia', body: 'Texto do guia de marca. '.repeat(22) }); await post('member-a', '/api/custody/docs/dc-dois', { title: 'Guia 2', body: 'Texto do guia de marca. '.repeat(22) });
    assert.equal((await post('member-a', `${X}/contexts/cx-um`, { name: 'Contexto', budgetTokens: 200, sources: [{ type: 'doc', ref: 'dc-um' }, { type: 'doc', ref: 'dc-dois' }, { type: 'doc', ref: 'nao-existe' }, { type: 'text', text: 'Instrução curta' }] })).status, 201);
    const c = (await get('viewer-a', `${X}/contexts/cx-um/assemble`)).json; assert.ok(c.tokensEstimated <= 200); assert.ok(c.included.some((x) => x.startsWith('[doc:dc-um'))); assert.ok(c.warnings.some((w) => /duplicado/.test(w)) && c.warnings.some((w) => /não existe/.test(w))); assert.equal(c.execution.providerKeyConfigured, false); assert.match(c.execution.state, /desativada/);
    const ds = (await get('viewer-a', `${X}/design-system`)).json; assert.ok(ds.tokens.length > 5); assert.equal(ds.csp.ok, true); assert.ok(ds.contrast.pairs.length > 0); assert.ok(ds.components.defined > 20); assert.match(ds.note, /originais/);
    const ex = (await get('viewer-a', `${X}/executive`)).json; assert.equal(ex.security.ok, true); assert.ok(ex.backlog.total > 90); assert.equal(ex.finops.costBRL, 0); assert.ok('note' in ex);
    const g = (await get('viewer-a', `${X}/publish/gates`)).json; assert.ok(g.length >= 6 && g.every((x) => ['ok', 'falha', 'desconhecido'].includes(x.status)));
    assert.equal((await post('viewer-a', `${X}/publish/releases/rel-um`, { version: '1.0.0', env: 'teste' })).status, 403);
    assert.equal((await post('member-a', `${X}/publish/releases/rel-um`, { version: '1.0', env: 'teste' })).status, 400); assert.equal((await post('member-a', `${X}/publish/releases/rel-um`, { version: '1.0.0', env: 'producao' })).status, 201);
    assert.equal((await post('member-a', `${X}/publish/releases/rel-um/approve`)).status, 403); await a.mfa(a.t?.['approver-a'] ?? '', 'approver-a').catch(() => {});
  } finally { await a.close(); }
});

test('[STU-09] Agentes × centrais: ferramentas MCP sobre segurança/infra/custódia/eventos, só concedidas, só leitura; Publish Center com gates e separação', async () => {
  const { a, t, get, post } = await setup(); const I = '/api/integration';
  const rpc = (u, method, params) => post(u, '/api/mcp', { jsonrpc: '2.0', id: 1, method, params });
  try {
    assert.equal((await post('viewer-a', `${X}/agent-tools/seed`)).status, 403); const s1 = (await post('member-a', `${X}/agent-tools/seed`)).json; assert.equal(s1.length, 7); assert.ok(s1.every((x) => x.state === 'criada')); assert.ok((await post('member-a', `${X}/agent-tools/seed`)).json.every((x) => x.state === 'existente'), 'idempotente');
    assert.deepEqual((await rpc('member-a', 'tools/list')).json.result.tools, [], 'nada concedido');
    assert.ok((await rpc('member-a', 'tools/call', { name: 'security-posture', arguments: {} })).json.error, 'sem concessão');
    await a.mfa(t['owner-a'], 'owner-a'); for (const k of ['security-posture', 'infra-health', 'custody-recall', 'events-stats', 'exec-overview', 'publish-gates']) assert.equal((await post('owner-a', `${I}/mcp/tools/${k}/grant`, { principalId: 'member-a' })).status, 201, k);
    const names = (await rpc('member-a', 'tools/list')).json.result.tools.map((x) => x.name).sort(); assert.equal(names.length, 6); assert.ok(!names.includes('infra-finops'), 'só o concedido');
    const call = async (name, args = {}) => (await rpc('member-a', 'tools/call', { name, arguments: args })).json;
    const pos = (await call('security-posture')).result.content[0].json; assert.ok('ok' in pos && 'falha' in pos); assert.ok((await call('infra-health')).result.content[0].json.checks.length > 0); assert.ok((await call('events-stats')).result.content[0].json.events >= 0);
    await post('member-a', '/api/custody/docs/dc-agente', { title: 'Manual', body: 'procedimento de backup verificado' }); const rc = (await call('custody-recall', { q: 'backup' })).result.content[0].json; assert.ok(JSON.stringify(rc).includes('dc-agente'));
    assert.ok((await call('custody-recall', { q: 'x', extra: 1 })).error, 'propriedade não declarada'); assert.ok((await call('custody-recall', {})).error, 'q obrigatório'); assert.ok((await call('exec-overview')).result.content[0].json.security.ok); assert.ok((await call('publish-gates')).result.content[0].json.length >= 6);
    const au = a.engine.db.prepare("SELECT decision FROM audit_events WHERE action='mcp.call' AND org_id='org-a'").all().map((r) => r.decision); assert.ok(au.includes('allow') && au.includes('deny'));
    // Publish Center
    assert.equal((await post('member-a', `${X}/publish/releases/rel-prod`, { version: '1.0.0', env: 'producao' })).status, 201); assert.equal((await post('member-a', `${X}/publish/releases/rel-prod/approve`)).status, 403, 'membro não aprova');
    await a.mfa(t['approver-a'], 'approver-a'); const pr = await post('approver-a', `${X}/publish/releases/rel-prod/approve`); assert.equal(pr.status, 409); assert.match(JSON.stringify(pr.json), /Q50|bloquead/i); assert.equal((await get('viewer-a', `${X}/publish/releases`)).json.find((r) => r.key === 'rel-prod').status, 'bloqueada');
    await a.mfa(t['owner-a'], 'owner-a'); await post('owner-a', `${X}/publish/releases/rel-hml`, { version: '1.0.1', env: 'homologacao' }); assert.equal((await post('owner-a', `${X}/publish/releases/rel-hml/approve`)).status, 403, 'quem propôs não aprova');
    await post('member-a', `${X}/publish/releases/rel-teste`, { version: '1.0.2', env: 'teste' }); await a.mfa(t['owner-a'], 'owner-a'); const hr = await post('owner-a', `${X}/publish/releases/rel-teste/approve`); assert.ok([201, 409].includes(hr.status)); const gs = (await get('viewer-a', `${X}/publish/gates`)).json; if (hr.status === 201) assert.ok(gs.every((g) => g.status === 'ok')); else assert.ok(gs.some((g) => g.status !== 'ok'), 'bloqueou por gate real');
  } finally { await a.close(); }
});

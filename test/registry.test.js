import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { SYNTHETIC_BRIEFING } from './helpers.js';

const J = (r) => r.json;
async function setup() {
  const a = await bootApi({ envOpts: { limits: { maxTokensPerCall: 30000, maxTokensPerSession: 400000 } } });
  const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') };
  return { a, T };
}
const mkProject = (a, token, body = {}) => a.call('POST', '/api/projects', { token, body: { name: 'Projeto de teste', kind: 'project', ...body } });
const promote = (a, token, id, environment, key, version = 'v1') => a.call('POST', `/api/projects/${id}/promote`, { token, headers: { 'Idempotency-Key': key }, body: { environment, version } });

test('[REG-01] registro de projetos: tipos distintos, papeis, isolamento entre organizacoes e nome unico', async () => {
  const { a, T } = await setup();
  try {
    const kinds = ['project', 'module', 'tool', 'plugin', 'integration', 'own_technology'];
    for (const k of kinds) assert.equal((await mkProject(a, T.member, { name: `item-${k}`, kind: k })).status, 201, k);
    assert.equal((await mkProject(a, T.member, { name: 'x', kind: 'portfolio' })).status, 400, 'tipo fora da lista');
    assert.equal((await mkProject(a, T.member, { name: 'item-project' })).status, 409, 'nome duplicado na organizacao');
    assert.equal((await mkProject(a, T.viewer, { name: 'viewer' })).status, 403, 'viewer nao cria');
    assert.equal((await mkProject(a, T.other, { name: 'item-project' })).status, 201, 'mesmo nome em outra organizacao e permitido');
    const list = J(await a.call('GET', '/api/projects', { token: T.viewer }));
    assert.equal(list.length, 6); assert.deepEqual([...new Set(list.map((p) => p.kind))].sort(), [...kinds].sort());
    const id = list[0].id;
    assert.equal((await a.call('GET', `/api/projects/${id}`, { token: T.other })).status, 404, 'outra organizacao: inexistente');
    assert.equal((await a.call('GET', '/api/projects')).status, 401);
    assert.equal(J(await a.call('GET', '/api/projects', { token: T.other })).length, 1, 'cada organizacao ve so o que e seu');
  } finally { await a.close(); }
});

test('[REG-02] promocao: ambientes independentes, idempotente por operacao e por (projeto, ambiente, versao); staging exige MFA', async () => {
  const { a, T } = await setup();
  try {
    const id = J(await mkProject(a, T.member)).id;
    assert.equal((await promote(a, T.member, id, 'sandbox', 'op-1')).status, 403, 'membro nao promove');
    assert.equal((await promote(a, T.owner, id, 'producao', 'op-x')).status, 400, 'ambiente inexistente (nao ha producao)');
    assert.equal((await a.call('POST', `/api/projects/${id}/promote`, { token: T.owner, body: { environment: 'sandbox' } })).status, 400, 'sem Idempotency-Key');

    const first = await promote(a, T.owner, id, 'sandbox', 'op-1');
    assert.equal(first.status, 201); assert.deepEqual(Object.keys(first.json.placements), ['sandbox']);
    const at = first.json.placements.sandbox.promotedAt;
    const again = await promote(a, T.owner, id, 'sandbox', 'op-1');                 // mesma operacao
    const other = await promote(a, T.owner, id, 'sandbox', 'op-2');                 // outra operacao, mesmo destino e versao
    assert.equal(again.status, 200); assert.equal(again.json.replayed, true); assert.equal(again.json.reason, 'SAME_OPERATION');
    assert.equal(other.json.replayed, true); assert.equal(other.json.reason, 'ALREADY_PLACED');
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM promotions').get().c, 1, 'nenhuma promocao duplicada');
    assert.equal(a.db.prepare("SELECT promoted_at p FROM placements WHERE environment='sandbox'").get().p, at, 'o registro original nao foi alterado');
    assert.equal((await promote(a, T.owner, id, 'testing', 'op-1')).status, 409, 'operationId reutilizado com outro destino');

    // ambientes independentes: testing nao toca sandbox; versao nova atualiza so o ambiente alvo
    assert.equal((await promote(a, T.owner, id, 'testing', 'op-3', 'v2')).status, 201);
    const p = J(await a.call('GET', `/api/projects/${id}`, { token: T.owner }));
    assert.deepEqual(Object.keys(p.placements).sort(), ['sandbox', 'testing']); assert.equal(p.placements.sandbox.version, 'v1'); assert.equal(p.placements.testing.version, 'v2');
    assert.equal(p.placements.staging, undefined);

    // staging = promocao critica: MFA recente
    const noMfa = await promote(a, T.owner, id, 'staging', 'op-4');
    assert.equal(noMfa.status, 403); assert.equal(noMfa.json.error.code, 'MFA_REQUIRED');
    assert.equal(J(await a.call('GET', `/api/projects/${id}`, { token: T.owner })).placements.staging, undefined, 'nada mudou');
    await a.mfa(T.owner, 'owner-a');
    assert.equal((await promote(a, T.owner, id, 'staging', 'op-4')).status, 201);
    assert.equal((await promote(a, T.other, id, 'sandbox', 'op-9')).status, 404, 'outra organizacao');

    const env = J(await a.call('GET', '/api/environments', { token: T.viewer }));
    assert.deepEqual(env.map((e) => [e.environment, e.items.length]), [['sandbox', 1], ['testing', 1], ['staging', 1]]);
    assert.deepEqual(J(await a.call('GET', '/api/environments', { token: T.other })).map((e) => e.items.length), [0, 0, 0], 'ambientes de outra organizacao ficam invisiveis');
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='project.promote' AND decision='allow'").get());
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='project.promote' AND decision='deny' AND reason='MFA_REQUIRED'").get(), 'tentativa sem MFA auditada');
  } finally { await a.close(); }
});

test('[REG-03] dados reais ficam bloqueados na promocao ate a homologacao (nao ha como contornar pela API)', async () => {
  const { a, T } = await setup();
  try {
    const real = J(await mkProject(a, T.member, { name: 'cliente-real', synthetic: false }));
    assert.equal(real.synthetic, false);
    const r = await promote(a, T.owner, real.id, 'sandbox', 'op-r');
    assert.equal(r.status, 409); assert.equal(r.json.error.code, 'REAL_DATA_BLOCKED');
    assert.match(r.json.error.message, /bloqueados até a homologação/);
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM placements').get().c, 0);
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE reason='REAL_DATA_NOT_HOMOLOGATED' AND decision='deny'").get());
  } finally { await a.close(); }
});

test('[REG-04] visao geral e equipe: indicadores calculados dos registros; "configurado" nunca e apresentado como operacional', async () => {
  const { a, T } = await setup();
  try {
    let team = J(await a.call('GET', '/api/team', { token: T.viewer }));
    assert.equal(team.length, 8);
    assert.ok(team.every((t) => /configurado \(sem execução comprovada\)/.test(t.status) && t.evidence.tasksDone === 0 && !t.suspended));
    const ov0 = J(await a.call('GET', '/api/overview', { token: T.viewer }));
    assert.equal(ov0.indicators.projects, 0); assert.equal(ov0.indicators.realModelCalls, 0); assert.equal(ov0.indicators.simulatedCalls, 0);

    const id = J(await mkProject(a, T.member)).id; await promote(a, T.owner, id, 'sandbox', 'o1');
    const s = await a.call('POST', '/api/sessions', { token: T.member, headers: { 'Idempotency-Key': 'eq1' }, body: { flow: 'team', briefing: SYNTHETIC_BRIEFING, projectId: 'PRJ-A', targetEnv: 'testing', title: 'Equipe', backlogItem: { id: 'BL-1', title: 'Item', briefing: SYNTHETIC_BRIEFING, as_is: 'ausente' }, scenario: { team_forbidden_backend: true } } });
    assert.equal(s.status, 201);
    assert.equal(a.db.prepare('SELECT flow, scenario FROM sessions').get().flow, 'team'); assert.equal(a.db.prepare('SELECT scenario FROM sessions').get().scenario, '{}', 'cenario nunca vem do cliente');
    await a.engine.runUntilIdle();

    team = J(await a.call('GET', '/api/team', { token: T.viewer }));
    const be = team.find((t) => t.role === 'backend'); const qa = team.find((t) => t.role === 'qa');
    assert.match(be.status, /SIMULADO \(não é prova de modelo real\)/); assert.ok(be.evidence.tasksDone >= 1 && be.evidence.simulatedCalls >= 1 && be.evidence.realCalls === 0);
    assert.ok(qa.evidence.tasksDone >= 1);
    const ov = J(await a.call('GET', '/api/overview', { token: T.viewer }));
    assert.equal(ov.indicators.projects, 1); assert.equal(ov.indicators.awaitingApproval, 1); assert.equal(ov.indicators.realModelCalls, 0);
    assert.ok(ov.indicators.simulatedCalls >= 9 && ov.indicators.tokensUsed > 0);
    assert.deepEqual(ov.environments.map((e) => e.items.length), [1, 0, 0]);
    assert.ok(ov.recent.length > 0);
    const ap = J(await a.call('GET', '/api/approvals', { token: T.owner }));
    assert.equal(ap.length, 1); assert.equal(ap[0].gate, 't-gate'); assert.equal(ap[0].critical, true);
    // isolamento: a outra organizacao nao ve nada disso
    const ovB = J(await a.call('GET', '/api/overview', { token: T.other }));
    assert.equal(ovB.indicators.projects, 0); assert.equal(ovB.indicators.sessions, 0); assert.deepEqual(J(await a.call('GET', '/api/approvals', { token: T.other })), []);
    assert.equal(J(await a.call('GET', '/api/team', { token: T.other })).every((t) => t.evidence.tasksDone === 0), true);
    // suspensao aparece no estado da equipe
    await a.mfa(T.owner, 'owner-a');
    await a.call('POST', '/api/admin/suspend', { token: T.owner, body: { scope: 'agent', target: 'qa' } });
    assert.equal(J(await a.call('GET', '/api/team', { token: T.owner })).find((t) => t.role === 'qa').suspended, true);
  } finally { await a.close(); }
});

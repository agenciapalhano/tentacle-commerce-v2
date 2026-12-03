import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { createUser } from './identity-shim.js';

async function setup() {
  const a = await bootApi();
  for (const [id, org, roles] of [['approver-a', 'org-a', ['approver']], ['approver-b', 'org-b', ['approver']]]) a.users[id] = { ...createUser(a.engine.db, { id, orgId: org, kind: 'human', roles, projects: '*', password: a.pw, synthetic: true }), orgId: org };
  const t = {}; for (const u of ['owner-a', 'member-a', 'viewer-a', 'owner-b', 'approver-a']) t[u] = await a.login(u);
  return { a, t, get: (u, p) => a.call('GET', p, { token: t[u] }), post: (u, p, body = {}) => a.call('POST', p, { token: t[u], body }) };
}

test('[ARC-01] discovery estático monta grafo por camadas; observado não sobrescreve planejado; nada homologado', async () => {
  const { a, get, post } = await setup();
  try {
    assert.equal((await get('owner-a', '/api/architecture/overview')).json.empty, true, 'antes do discovery: vazio honesto, não zero');
    assert.equal((await post('viewer-a', '/api/architecture/discover')).status, 403);
    const d = (await post('member-a', '/api/architecture/discover')).json;
    assert.ok(d.counts.component > 30 && d.counts.datastore > 50 && d.counts.capability >= 90, JSON.stringify(d.counts));
    assert.ok(d.sources.every((s) => typeof s.method === 'string'));
    const ov = (await get('viewer-a', '/api/architecture/overview')).json;
    assert.equal(ov.layers.homologated, 0, 'nenhuma capacidade homologada');
    assert.ok(ov.layers.planned >= 90 && ov.layers.observed > 0 && ov.layers.observed <= ov.layers.planned);
    assert.ok(ov.divergences.total > 0 && ov.divergences.observedWithoutHomologation > 0);
    // camadas independentes: planejado continua existindo
    const planned = (await get('viewer-a', '/api/architecture/entities?layer=planned&type=capability')).json; assert.ok(planned.length >= 90);
    assert.equal((await get('viewer-a', '/api/architecture/entities?layer=xx')).status, 400);
    // 23 telas
    const screens = (await get('viewer-a', '/api/architecture/screens')).json; assert.equal(screens.length, 23);
    for (const s of screens) { const r = await get('viewer-a', `/api/architecture/views/${s.id}`); assert.equal(r.status, 200, `${s.id}: ${r.text.slice(0, 120)}`); }
    assert.equal((await get('viewer-a', '/api/architecture/views/ARC-99')).status, 404);
  } finally { await a.close(); }
});

test('[ARC-02] isolamento por organização; segredo e dados pessoais não entram; relação sem fonte rejeitada', async () => {
  const { a, get, post } = await setup();
  try {
    await post('owner-a', '/api/architecture/discover'); await post('owner-b', '/api/architecture/discover');
    const ea = (await get('owner-a', '/api/architecture/entities?type=organization&layer=observed')).json; const eb = (await get('owner-b', '/api/architecture/entities?type=organization&layer=observed')).json;
    assert.ok(ea.every((e) => e.ref.includes('org-a')) && eb.every((e) => e.ref.includes('org-b')), 'cada org só vê o próprio');
    const ids = new Set(ea.map((e) => e.entityId)); assert.ok(eb.every((e) => !ids.has(e.entityId)));
    const sens = (await get('owner-a', '/api/architecture/entities?type=datastore&layer=observed')).json.filter((e) => e.classification === 'restrito'); assert.ok(sens.length > 0);
    assert.ok(sens.every((e) => typeof e.attributes.columns === 'number' && !('rows' in e.attributes)), 'só metadados, nenhuma linha');
    // proposta com segredo é redigida; sem fonte é rejeitada
    const key = ['sk', 'x'.repeat(30)].join('-');
    const p1 = (await post('member-a', '/api/architecture/proposals', { type: 'service', name: 'Serviço novo', source: 'revisão de arquitetura', evidence: `nota ${key}` })).json; assert.ok(p1.entityId);
    assert.equal((await post('member-a', '/api/architecture/proposals', { type: 'service', name: 'X', source: '' })).status, 400);
    const e1 = (await get('member-a', '/api/architecture/entities?layer=proposed')).json[0]; assert.equal(e1.confidence, 'baixa'); assert.ok(!JSON.stringify(e1).includes('xxxxxxxx'));
    const [x, y] = (await get('owner-a', '/api/architecture/entities?type=component&layer=observed')).json;
    assert.equal((await post('member-a', '/api/architecture/proposals', { type: 'service', name: 'Y', source: 's', from: x.entityId, to: y.entityId, relation: 'calls' })).status, 400, 'relação sem evidência rejeitada');
    assert.equal((await post('member-a', '/api/architecture/proposals', { type: 'service', name: 'Z', source: 's', evidence: 'e', from: x.entityId, to: eb[0].entityId, relation: 'calls' })).status, 404, 'entidade de outra org não é alcançável');
  } finally { await a.close(); }
});

test('[ARC-03] impacto direto/transitivo, ciclo detectado, snapshot/diff versionado e aprovação com separação de funções', async () => {
  const { a, t, get, post } = await setup();
  try {
    await post('owner-a', '/api/architecture/discover');
    const comps = (await get('owner-a', '/api/architecture/entities?type=component&layer=observed&limit=600')).json; const db = comps.find((c) => c.ref === 'src/db.js');
    const imp = (await get('viewer-a', `/api/architecture/impact/${db.entityId}`)).json; assert.ok(imp.direct.length > 5 && imp.transitive.length >= 0 && imp.direct.some((d) => d.name === 'src/audit.js'), JSON.stringify(imp.direct.slice(0, 3)));
    // ciclo sintético via função pura
    const { cycles } = await import('../src/arch.js'); const mk = (pairs) => { const ids = [...new Set(pairs.flat())]; const out = new Map(ids.map((i) => [i, []])); for (const [x, y] of pairs) out.get(x).push(y); return { ents: ids.map((i) => ({ entity_id: i })), out }; };
    assert.equal(cycles(mk([['a', 'b'], ['b', 'c'], ['c', 'a'], ['c', 'd']])).length, 1); assert.equal(cycles(mk([['a', 'b'], ['b', 'c']])).length, 0);
    const s1 = (await post('member-a', '/api/architecture/snapshots', { evidence: 'baseline' })).json; assert.equal(s1.version, 1);
    // mudança real: novo projeto/proposta
    await post('member-a', '/api/architecture/proposals', { type: 'service', name: 'Serviço de relatórios', source: 'ADR-1' });
    const s2 = (await post('member-a', '/api/architecture/snapshots', {})).json; assert.equal(s2.version, 2); assert.notEqual(s1.graphHash, s2.graphHash);
    const df = (await get('viewer-a', `/api/architecture/diff?from=${s1.id}&to=${s2.id}`)).json; assert.equal(df.entities.added.length, 1); assert.equal(df.entities.added[0].layer, 'proposed'); assert.equal(df.entities.removed.length, 0);
    assert.equal((await post('member-a', '/api/architecture/snapshots', {})).json.graphHash, s2.graphHash, 'mesmo grafo → mesmo hash');
    assert.equal((await post('approver-a', `/api/architecture/snapshots/${s2.id}/approve`, { note: 'ok' })).status, 403, 'aprovar exige MFA recente');
    await a.mfa(t['approver-a'], 'approver-a'); assert.equal((await post('approver-a', `/api/architecture/snapshots/${s2.id}/approve`, { note: 'ok' })).status, 201);
    assert.equal((await get('viewer-a', '/api/architecture/snapshots')).json.find((x) => x.id === s2.id).approval.by, 'approver-a');
  } finally { await a.close(); }
});

test('[ARC-04] timeline real, horas (esforço ≠ janela, idempotência), cronograma com caminho crítico, estimativa sem dado inventado', async () => {
  const { a, get, post } = await setup();
  try {
    await post('member-a', '/api/architecture/discover');
    const tl = (await get('viewer-a', '/api/architecture/timeline')).json; assert.ok(tl.events.length > 0 && tl.events.every((e) => e.actor && e.at && e.evidence));
    // horas: duas tarefas paralelas de 2h => 4h de esforço e 2h de janela; espera não soma
    const t0 = '2026-12-01T10:00:00Z', t2 = '2026-12-01T12:00:00Z';
    assert.equal((await get('viewer-a', '/api/architecture/hours')).json.measured, false, 'sem eventos: não fabrica horas');
    for (const [c, k] of [['c1', 'agent'], ['c2', 'agent']]) assert.equal((await post('member-a', '/api/architecture/time', { correlationId: c, kind: k, ref: `t-${c}`, startedAt: t0, endedAt: t2 })).status, 201);
    assert.equal((await post('member-a', '/api/architecture/time', { correlationId: 'c1', kind: 'agent', ref: 'x', startedAt: t0, endedAt: t2 })).json.duplicate, true, 'evento duplicado é idempotente');
    await post('member-a', '/api/architecture/time', { correlationId: 'w1', kind: 'wait', ref: 't-c1', startedAt: t2, endedAt: '2026-12-01T20:00:00Z' });
    const h = (await get('viewer-a', '/api/architecture/hours')).json; assert.equal(h.byKind.agent.effortHours, 4); assert.equal(h.byKind.agent.windowHours, 2); assert.equal(h.calendarWindowHours, 2, 'espera fora da janela de trabalho'); assert.equal(h.byKind.human.effortHours, 0);
    assert.equal((await post('member-a', '/api/architecture/time', { correlationId: 'bad', kind: 'human', ref: 'r', startedAt: t2, endedAt: t0 })).status, 400);
    // cronograma
    assert.equal((await get('viewer-a', '/api/architecture/schedule')).json.criticalPath, null);
    for (const [k, d, deps] of [['ta', 2, []], ['tb', 3, ['ta']], ['tc', 1, ['ta']], ['td', 2, ['tb', 'tc']]]) assert.equal((await post('member-a', `/api/architecture/tasks/${k}`, { name: `Tarefa ${k}`, durationHours: d, deps })).status, 201);
    let s = (await get('viewer-a', '/api/architecture/schedule')).json; assert.deepEqual(s.criticalPath, ['ta', 'tb', 'td']); assert.equal(s.totalHours, 7); assert.equal(s.gantt.find((g) => g.key === 'tc').slackHours, 2);
    await post('member-a', '/api/architecture/tasks/te', { name: 'E', durationHours: null, deps: ['td'] }); s = (await get('viewer-a', '/api/architecture/schedule')).json; assert.equal(s.criticalPath, null); assert.match(s.reason, /duração desconhecida/); assert.deepEqual(s.durationUnknown, ['te']);
    await post('member-a', '/api/architecture/tasks/te', { name: 'E', durationHours: 1, deps: ['te2'] }); assert.match((await get('viewer-a', '/api/architecture/schedule')).json.reason, /inexistente/);
    await post('member-a', '/api/architecture/tasks/te', { name: 'E', durationHours: 1, deps: ['td'] }); await post('member-a', '/api/architecture/tasks/ta', { name: 'A', durationHours: 2, deps: ['te'] }); assert.match((await get('viewer-a', '/api/architecture/schedule')).json.reason, /ciclo/);
    // estimativas
    const es = await post('member-a', '/api/architecture/estimates/est-api', { subject: 'API', optimistic: 2, likely: 4, pessimistic: 12, assumptions: ['sem mudança de escopo'], confidence: 'media' }); assert.equal(es.json.pert, 5); assert.equal(es.json.hypothesis, true);
    assert.equal((await post('member-a', '/api/architecture/estimates/est-x', { subject: 'X', optimistic: 5, likely: 4, pessimistic: 6, assumptions: ['a'], confidence: 'alta' })).status, 400);
    assert.equal((await post('member-a', '/api/architecture/estimates/est-y', { subject: 'Y', optimistic: 1, likely: 2, pessimistic: 3, assumptions: [], confidence: 'alta' })).status, 400, 'sem premissa não vale');
  } finally { await a.close(); }
});

test('[ARC-05] marcos com PASS só com evidência; riscos; ADR com separação de funções; relatório exportado e reaberto com hash; configuração auditada', async () => {
  const { a, get, post } = await setup();
  try {
    const m = (await post('member-a', '/api/architecture/milestones/m1', { name: 'Marco 1', criteria: [{ text: 'testes verdes', weight: 3 }, { text: 'doc salva', weight: 1 }] })).json;
    assert.equal(m.criteria[0].state, 'NOT_EVALUATED'); let ms = (await get('viewer-a', '/api/architecture/milestones')).json[0]; assert.equal(ms.progress.percent, null, 'nenhum critério avaliado: sem percentual');
    assert.equal((await post('member-a', '/api/architecture/milestones/m1/criteria/c1', { state: 'PASS' })).status, 400, 'PASS sem evidência é recusado');
    await post('member-a', '/api/architecture/milestones/m1/criteria/c1', { state: 'PASS', evidence: 'run_123' }); await post('member-a', '/api/architecture/milestones/m1/criteria/c2', { state: 'BLOCKED' });
    ms = (await get('viewer-a', '/api/architecture/milestones')).json[0]; assert.equal(ms.progress.percent, 75); assert.equal(ms.progress.denominator, 4); assert.equal(ms.progress.counts.BLOCKED, 1);
    const r1 = (await post('member-a', '/api/architecture/risks/r-a', { title: 'Isolamento ausente em produção', probability: 4, impact: 5, owner: 'owner-a', treatment: 'verificar na homologação' })).json; assert.equal(r1.score, 20); assert.equal(r1.level, 'alto');
    await post('member-a', '/api/architecture/risks/r-b', { title: 'Baixo', probability: 1, impact: 2, owner: 'x', treatment: 'aceitar' }); assert.equal((await get('viewer-a', '/api/architecture/risks')).json[0].key, 'r-a');
    assert.equal((await post('member-a', '/api/architecture/risks/r-c', { title: 'x', probability: 9, impact: 2, owner: 'x', treatment: 'y' })).status, 400);
    // ADR
    const adr = { title: 'Usar SQLite', context: 'piloto', options: ['SQLite', 'Postgres'], decision: 'SQLite no piloto', consequence: 'migrar depois', source: 'AD14' };
    assert.equal((await post('member-a', '/api/architecture/adrs/adr-1', { ...adr, options: ['só uma'] })).status, 400);
    assert.equal((await post('member-a', '/api/architecture/adrs/adr-1', adr)).json.status, 'proposta');
    assert.equal((await post('member-a', '/api/architecture/adrs/adr-1/decide', { accept: true })).status, 403, 'membro não decide');
    const own = await a.login('owner-a'); const dec = (b) => a.call('POST', '/api/architecture/adrs/adr-1/decide', { token: own, body: b });
    assert.equal((await dec({ accept: true })).status, 403, 'decisão exige MFA recente'); await a.mfa(own, 'owner-a');
    await post('owner-a', '/api/architecture/adrs/adr-2', adr); // autor owner → autoaprovação negada
    await a.mfa(await a.login('owner-a'), 'owner-a');
    assert.equal((await a.call('POST', '/api/architecture/adrs/adr-2/decide', { token: own, body: { accept: true } })).status, 403, 'autor não aprova o próprio ADR');
    const ok = await dec({ accept: true, note: 'revisado' }); assert.equal(ok.status, 201); assert.equal(ok.json.status, 'aceita');
    assert.equal((await post('member-a', '/api/architecture/adrs/adr-1', adr)).status, 409, 'ADR decidido é imutável');
    // relatório
    await post('member-a', '/api/architecture/discover');
    const rep = (await post('member-a', '/api/architecture/reports', { format: 'csv', screen: 'ARC-04' })).json; assert.match(rep.sha256, /^[0-9a-f]{64}$/);
    const re = await get('viewer-a', `/api/architecture/reports/${rep.key}`); assert.equal(re.status, 200); assert.match(re.headers.get('content-type'), /text\/csv/); assert.match(re.text, /^"entityId"/); assert.ok(re.text.split('\n').length > 30);
    const svg = (await post('member-a', '/api/architecture/reports', { format: 'svg', screen: 'ARC-05' })).json; assert.equal((await get('viewer-a', `/api/architecture/reports/${svg.key}`)).text.startsWith('<svg'), true);
    assert.equal((await post('member-a', '/api/architecture/reports', { format: 'pdf', screen: 'ARC-04' })).status, 400);
    assert.equal((await get('owner-b', `/api/architecture/reports/${rep.key}`)).status, 404, 'relatório não vaza entre organizações');
    // configurações
    assert.equal((await get('viewer-a', '/api/architecture/settings')).json.isDefault, true);
    assert.equal((await post('viewer-a', '/api/architecture/settings', { layout: 'lista' })).status, 403);
    const cfg = (await post('member-a', '/api/architecture/settings', { layout: 'lista', hiddenTypes: ['screen'] })).json; assert.equal(cfg.layout, 'lista');
    assert.equal((await post('member-a', '/api/architecture/settings', { colors: { component: 'vermelho' } })).status, 400); assert.equal((await post('member-a', '/api/architecture/settings', { policy: { requireApprovalForSnapshots: false } })).status, 403, 'política obrigatória não enfraquece');
    assert.equal((await get('viewer-a', '/api/architecture/settings/history')).json.length, 1);
  } finally { await a.close(); }
});

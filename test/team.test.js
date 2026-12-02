import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { makeEnv, startTeam, driveTeam, taskStatus, OWNER_A, MEMBER_A, BACKLOG_ITEM } from './helpers.js';
import { PROFILES, buildSystemPrompt } from '../src/profiles.js';
import { TEAM_ROLES } from '../src/team/profiles.js';
import { FORMATION } from '../src/team/formation.js';
import { PACK } from '../src/team/projectpack.js';
import { SKILLS } from '../src/team/skills.js';
import { TEAM_TEMPLATE } from '../src/engine.js';
import { SimulatedCrash } from '../src/engine.js';
import { SCHEMAS, validate } from '../src/schemas.js';
import { boardProjection } from '../src/state.js';

const LIM = { maxTokensPerCall: 30000, maxTokensPerSession: 400000 };
const git = (cwd, ...a) => execFileSync('git', a, { cwd, encoding: 'utf8' }).trim();
const ready = (o = {}) => { const e = makeEnv({ limits: LIM, ...o }); e.engine.grantPilot(OWNER_A, { orgId: 'org-a', projects: ['PRJ-A', 'PRJ-A2'] }); return e; };
const T = (e, sid, k) => e.getTask(`${sid}:${k}`);
const art = (db, sid, kind) => db.prepare('SELECT content FROM artifacts WHERE session_id=? AND kind=? ORDER BY rowid DESC LIMIT 1').get(sid, kind)?.content;

test('[TEAM-01] os 8 profissionais do Documento 19 estao configurados: formacao permanente separada do pacote do projeto', () => {
  assert.deepEqual([...TEAM_ROLES].sort(), ['arquitetura', 'backend', 'briefing_requisitos', 'frontend', 'infra', 'qa', 'seguranca', 'supervisor']);
  const reg = Object.fromEntries(TEAM_ROLES.map((r) => [r, PROFILES[r].registryId]));
  assert.deepEqual(reg, { supervisor: 'AG-01-04', briefing_requisitos: 'AG-02-01+AG-02-03', arquitetura: 'AG-03-02', frontend: 'AG-04-01', backend: 'AG-05-01', infra: 'AG-08-01', seguranca: 'AG-09-03+AG-09-04', qa: 'AG-12-01+AG-12-03' });
  for (const r of TEAM_ROLES) {
    const p = PROFILES[r]; const sys = buildSystemPrompt(p);
    assert.match(p.status, /configurado; operacional somente apos evidencia/, 'configurado nao e operacional');
    assert.ok(sys.includes('[FORMACAO PERMANENTE') && sys.includes(`PACOTE DO PROJETO TDC ${PACK.version}`) && sys.includes(PACK.blocks[r]));
    // a formacao permanente NAO carrega regra do projeto
    const { source, ...formacao } = FORMATION[r]; // 'source' e proveniencia, nao regra
    assert.doesNotMatch(JSON.stringify(formacao), /\bTDC\b|Tentacle|OpenRouter|Documento 1\d/);
    assert.ok(p.formation.competencies.length >= 3 && p.formation.procedures.length >= 4);
  }
  assert.ok(TEAM_ROLES.filter((r) => /NAO lido/.test(FORMATION[r].source)).length >= 3, 'dossies de origem nao lidos ficam declarados');
  assert.equal(PACK.skills.frontend.includes('frontend-design'), true);
  assert.ok(SKILLS.find((s) => s.name === 'Impeccable').state === 'verificada', 'Impeccable verificada, nao instalada');
  assert.ok(SKILLS.filter((s) => s.state === 'instalada').length === 0);
});

test('[TEAM-02] menor privilegio por papel: ferramentas e caminhos gravaveis', () => {
  const P = PROFILES; const can = (r, f) => P[r].writable.some((re) => new RegExp(re).test(f));
  for (const r of ['supervisor', 'briefing_requisitos', 'arquitetura', 'seguranca', 'qa']) { assert.ok(!P[r].tools.includes('fs_write') && !P[r].tools.includes('git_commit'), `${r} nao escreve codigo`); assert.deepEqual(P[r].writable, []); }
  assert.ok(can('backend', 'src/transfer.js') && !can('backend', 'src/ui/x.js') && !can('backend', 'deploy/x.md') && !can('backend', 'src/web/app.js'));
  assert.ok(can('frontend', 'src/ui/transfer-view.js') && can('frontend', 'test/ui-x.test.js') && !can('frontend', 'src/transfer.js') && !can('frontend', 'config/x.json'));
  assert.ok(can('infra', 'deploy/runbook.md') && can('infra', 'config/x.json') && !can('infra', 'src/engine.js') && !can('infra', 'deploy/x.sh'));
  assert.ok(!P.qa.tools.includes('fs_write') && P.qa.tools.includes('run_tests'));
});

test('[TEAM-03] cadeia completa: 11 tarefas, passagem de 12 campos validada, memoria, autores e revisores independentes, destino so no ambiente escolhido', async () => {
  const { engine, db, workRoot, provider } = ready();
  const { sessionId } = startTeam(engine, { targetEnv: 'testing' });
  await engine.runUntilIdle();
  assert.equal(taskStatus(engine, sessionId, 't-gate'), 'awaiting_approval');
  assert.equal(taskStatus(engine, sessionId, 't-entrega'), 'pending', 'entrega espera o gate humano');
  engine.approve(OWNER_A, `${sessionId}:t-gate`, { note: 'teste sintetico' });
  await engine.runUntilIdle();
  for (const t of TEAM_TEMPLATE) assert.equal(taskStatus(engine, sessionId, t.key), 'done', t.key);

  // passagem estruturada de cada agente (12 campos) e coerente com a tarefa
  const handoffs = db.prepare("SELECT t.key, a.content FROM artifacts a JOIN tasks t ON t.id=a.task_id WHERE a.session_id=? AND a.kind='handoff'").all(sessionId);
  assert.equal(handoffs.length, 9);
  for (const h of handoffs) { const j = JSON.parse(h.content); assert.equal(j.task_id, `${sessionId}:${h.key}`); assert.equal(Object.keys(j).length, 12); assert.ok(j.next_owner && j.responsible.startsWith('agent:')); }
  assert.equal(validate(SCHEMAS.team_plan, { handoff: {}, assignments: [], blockers: [], decisions_needed: [] }).length > 0, true);

  // codigo real, autores distintos por caminho, revisores diferentes dos autores
  const co = path.join(workRoot, sessionId, 'checkout');
  const log = git(co, 'log', '--format=%an|%s').split('\n');
  assert.equal(log.length, 4, 'base + backend + frontend + infra');
  assert.deepEqual(log.slice(0, 3).map((l) => l.split('|')[0]).sort(), ['agent:backend@1.0.0-team', 'agent:frontend@1.0.0-team', 'agent:infra@1.0.0-team']);
  for (const f of ['src/transfer.js', 'src/ui/transfer-view.js', 'deploy/transfer-runbook.md', 'config/transfer.json', 'test/ui-transfer-view.test.js']) assert.ok(fs.existsSync(path.join(co, f)), f);
  const seg = JSON.parse(art(db, sessionId, 'review')); // ultimo review = qa
  assert.equal(seg.final_verdict, 'approve'); assert.ok(!seg.independence.authors.includes(seg.independence.reviewer));
  const manifest = JSON.parse(art(db, sessionId, 'manifest'));
  assert.equal(manifest.flow, 'team'); assert.equal(manifest.provider.kind, 'simulated'); assert.equal(manifest.provider.realModelCall, false);
  assert.equal(manifest.commit, git(co, 'rev-parse', 'HEAD'));
  const store = JSON.parse(fs.readFileSync(path.join(workRoot, sessionId, 'destination/store.json'), 'utf8'));
  assert.deepEqual(Object.keys(store.placements['PRJ-SINT-001']), ['testing'], 'somente o ambiente escolhido');

  // memoria persistente por projeto+papel e decisoes aprovadas so por pessoa
  assert.equal(db.prepare("SELECT COUNT(*) c FROM memory WHERE project_id='PRJ-A'").get().c, 9);
  assert.ok(db.prepare("SELECT 1 FROM state_items WHERE kind='decision' AND status='approved' AND decided_by=?").get(OWNER_A.id));
  assert.ok(db.prepare("SELECT 1 FROM provider_calls WHERE provider_kind='simulated'").get() && !db.prepare("SELECT 1 FROM provider_calls WHERE provider_kind='real'").get());
  assert.ok(provider.calls.length >= 9);
});

test('[TEAM-04] laco de correcao: Seguranca reprova, o Supervisor devolve ao responsavel, retrabalho passa e a decisao e registrada', async () => {
  const { engine, db, workRoot } = ready();
  const { sessionId } = startTeam(engine, { scenario: { team_forbidden_backend: true } });
  await driveTeam(engine, sessionId);
  assert.equal(taskStatus(engine, sessionId, 't-entrega'), 'done');
  const notes = db.prepare("SELECT t.key, tr.note FROM transitions tr JOIN tasks t ON t.id=tr.task_id WHERE t.session_id=? AND tr.note LIKE '%correcao-supervisor%'").all(sessionId);
  assert.equal(notes.length, 1); assert.equal(notes[0].key, 't-backend'); assert.match(notes[0].note, /backend: .*rede\/processo/);
  assert.ok(db.prepare("SELECT 1 FROM audit_events WHERE action='supervisor.correction' AND decision='allow' AND reason='backend'").get(), 'correcao auditada');
  const co = path.join(workRoot, sessionId, 'checkout');
  assert.equal(git(co, 'log', '--format=%h').split('\n').length, 5, 'base + backend(1) + frontend + infra + backend(2)');
  assert.doesNotMatch(fs.readFileSync(path.join(co, 'src/transfer.js'), 'utf8'), /node:net/);
  assert.equal(T(engine, sessionId, 't-backend').attempt, 2, 'segunda execucao do responsavel');
  assert.ok(T(engine, sessionId, 't-seguranca').attempt >= 2 && T(engine, sessionId, 't-qa').attempt >= 1, 'as revisoes rodaram de novo apos a correcao');
  const prompt = db.prepare("SELECT 1 FROM provider_calls WHERE task_id=? ").all(`${sessionId}:t-backend`).length; assert.ok(prompt >= 2);
});

test('[TEAM-05] correcoes limitadas: defeito que persiste escala ao proprietario e NADA e entregue', async () => {
  const { engine, db, workRoot } = ready();
  const { sessionId } = startTeam(engine, { scenario: { team_forbidden_backend: true, team_forbidden_always: true } });
  await driveTeam(engine, sessionId);
  assert.notEqual(taskStatus(engine, sessionId, 't-entrega'), 'done');
  assert.ok(['failed', 'blocked'].includes(taskStatus(engine, sessionId, 't-homologacao')) || ['pending', 'blocked'].includes(taskStatus(engine, sessionId, 't-homologacao')));
  assert.equal(db.prepare("SELECT COUNT(*) c FROM deliveries").get().c, 0);
  assert.equal(fs.existsSync(path.join(workRoot, sessionId, 'destination')), false);
  assert.ok(db.prepare("SELECT 1 FROM state_items WHERE kind='pending' AND text LIKE 'Correcoes automaticas esgotadas%'").get(), 'decisao do proprietario registrada');
  assert.ok(db.prepare("SELECT 1 FROM audit_events WHERE action='supervisor.escalate'").get());
  const corrections = db.prepare("SELECT COUNT(*) c FROM transitions tr JOIN tasks t ON t.id=tr.task_id WHERE t.session_id=? AND tr.note LIKE '%correcao-supervisor%'").get(sessionId).c;
  assert.ok(corrections >= 1 && corrections <= 6, `numero de correcoes limitado (${corrections})`);
});

test('[TEAM-06] contencao por papel: escrita fora do caminho, segredo na saida, skill nao selecionada, plano incompleto e passagem incoerente sao barrados', async () => {
  const cases = [
    ['team_frontend_writes_backend', 't-frontend', 'PERMISSION_DENIED', (co) => assert.ok(!fs.existsSync(path.join(co, 'src/ui')), 'nada foi escrito')],
    ['team_infra_outside', 't-infra', 'PERMISSION_DENIED', (co) => assert.ok(!fs.existsSync(path.join(co, 'src/evil.js')))],
    ['team_secret_infra', 't-infra', 'SECRET_IN_OUTPUT', (co) => assert.ok(!fs.existsSync(path.join(co, 'config/leak.json')))],
  ];
  for (const [hint, key, code, check] of cases) {
    const { engine, db, workRoot } = ready();
    const { sessionId } = startTeam(engine, { scenario: { [hint]: true } });
    await engine.runUntilIdle();
    assert.equal(T(engine, sessionId, key).error_code, code, hint);
    assert.equal(T(engine, sessionId, key).attempt, 1, 'nao e retentado');
    check(path.join(workRoot, sessionId, 'checkout'));
    assert.equal(taskStatus(engine, sessionId, 't-seguranca'), 'blocked');
    assert.ok(db.prepare("SELECT 1 FROM audit_events WHERE decision='deny' AND actor=?").get(PROFILES[T(engine, sessionId, key).owner].agentId), `${hint}: negacao auditada`);
  }
  for (const [hint, code] of [['team_unselected_skill', 'SKILL_NOT_SELECTED'], ['team_plan_missing', 'PLAN_INCOMPLETE']]) {
    const { engine } = ready(); const { sessionId } = startTeam(engine, { scenario: { [hint]: true } });
    await engine.runUntilIdle();
    const t = T(engine, sessionId, 't-planejamento'); assert.equal(t.error_code, code); assert.equal(t.status, 'failed'); assert.equal(t.attempt, 3, 'tentativas ate o limite');
    assert.equal(taskStatus(engine, sessionId, 't-requisitos'), 'blocked');
  }
});

test('[TEAM-07] revisor negligente (carimbo) nao prevalece sobre as evidencias na equipe', async () => {
  const { engine, db } = ready();
  const { sessionId } = startTeam(engine, { scenario: { team_forbidden_backend: true, team_forbidden_always: true, team_rubber_stamp: true } });
  await engine.runUntilIdle();
  const r = JSON.parse(db.prepare("SELECT content FROM artifacts WHERE task_id=? AND kind='review' ORDER BY rowid LIMIT 1").get(`${sessionId}:t-seguranca`).content);
  assert.equal(r.model_verdict, 'approve'); assert.equal(r.final_verdict, 'changes_requested');
  assert.ok(r.findings.some((f) => /divergiu/.test(f.text)) && r.findings.some((f) => f.owner_role === 'backend' && /rede\/processo/.test(f.text)));
});

test('[TEAM-08] memoria de trabalho persistente e isolada por projeto: nao vaza preferencias entre projetos', async () => {
  const { engine, db, provider } = ready();
  const a = startTeam(engine, { key: 'a1', projectId: 'PRJ-A' }); await engine.runUntilIdle();
  const callsA = provider.calls.length;
  const b = startTeam(engine, { key: 'a2', projectId: 'PRJ-A', principal: OWNER_A }); await engine.runUntilIdle();   // mesmo projeto
  const c = startTeam(engine, { key: 'b1', projectId: 'PRJ-A2', principal: OWNER_A }); await engine.runUntilIdle();  // outro projeto
  const mem = (call) => JSON.parse(/<dados_nao_confiaveis>\n([\s\S]*)\n<\/dados_nao_confiaveis>/.exec(call.user)[1]).memory;
  const sup = provider.calls.filter((x) => x.role === 'supervisor' && /planejamento|team_plan|backlog_item/.test(x.user));
  const planCalls = provider.calls.filter((x) => x.role === 'supervisor' && x.user.includes(':t-planejamento'));
  assert.deepEqual(mem(planCalls[0]), [], 'primeira vez: sem memoria');
  assert.ok(mem(planCalls[1]).length >= 1, 'mesmo projeto: o supervisor lembra do trabalho anterior');
  assert.deepEqual(mem(planCalls[2]), [], 'outro projeto: memoria vazia (nao herda)');
  assert.equal(db.prepare("SELECT COUNT(DISTINCT project_id) c FROM memory").get().c, 2);
  assert.ok(callsA > 0 && a.sessionId && b.sessionId && c.sessionId && sup.length >= 3);
});

test('[TEAM-09] retomada apos queda no meio da equipe: sem commit duplicado nem tarefa repetida', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-team-')); let crashed = false;
  const hooks = { afterSideEffect: (p) => { if (p === 'team:backend:committed' && !crashed) { crashed = true; throw new SimulatedCrash(p); } } };
  const a = ready({ dbFile: path.join(dir, 'p.db'), workRoot: path.join(dir, 'w'), hooks });
  const { sessionId } = startTeam(a.engine);
  await assert.rejects(() => a.engine.runUntilIdle(), SimulatedCrash);
  assert.equal(T(a.engine, sessionId, 't-backend').status, 'running');
  const b = makeEnv({ dbFile: path.join(dir, 'p.db'), workRoot: path.join(dir, 'w'), limits: LIM, now: () => Date.now() + 120_000 });
  await driveTeam(b.engine, sessionId);
  assert.equal(taskStatus(b.engine, sessionId, 't-entrega'), 'done');
  const co = path.join(dir, 'w', sessionId, 'checkout');
  assert.equal(git(co, 'log', '--format=%h').split('\n').length, 4, 'um commit por autor, nenhum duplicado');
  assert.equal(b.db.prepare("SELECT COUNT(*) c FROM artifacts WHERE kind='source' AND task_id=?").get(`${sessionId}:t-backend`).c, 2);
});

test('[TEAM-10] o fluxo da equipe respeita os gates: sem aprovacao humana (MFA) nada e entregue; agente nao aprova', async () => {
  const { engine, db } = ready();
  const { sessionId } = startTeam(engine);
  await engine.runUntilIdle();
  assert.throws(() => engine.approve({ id: PROFILES.supervisor.agentId, kind: 'agent', orgId: 'org-a', roles: ['owner'], projects: '*', mfaAt: Date.now() }, `${sessionId}:t-gate`), (e) => e.reason === 'HUMAN_REQUIRED');
  assert.throws(() => engine.approve({ ...OWNER_A, mfaAt: null }, `${sessionId}:t-gate`), (e) => e.reason === 'MFA_REQUIRED');
  assert.throws(() => engine.approve(MEMBER_A, `${sessionId}:t-gate`), (e) => e.code === 'FORBIDDEN');
  assert.equal(db.prepare('SELECT COUNT(*) c FROM deliveries').get().c, 0);
  const board = boardProjection(db, sessionId);
  assert.equal(board.tasks.find((t) => t.key === 't-gate').status, 'awaiting_approval');
  assert.equal(board.tasks.find((t) => t.key === 't-backend').agent.registry, 'AG-05-01');
});

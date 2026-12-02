// ADAPTADOR SIMULADO da equipe de 8 agentes: respostas deterministicas (NAO e modelo real).
// Servem para validar contratos, permissoes, gates e recuperacao sem custo. Cada saida segue o schema da equipe.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACK } from '../team/projectpack.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const asset = (n) => fs.readFileSync(path.join(here, 'assets', n), 'utf8');
const ROLES7 = ['briefing_requisitos', 'arquitetura', 'backend', 'frontend', 'infra', 'seguranca', 'qa'];
const H = (req, o) => ({
  task_id: req.meta.taskId, project_env: req.meta.env, responsible: req.meta.agentId,
  references: o.references ?? PACK.references.slice(0, 3), version: o.version ?? `${PACK.id}-${PACK.version}`,
  acceptance_criteria: o.criteria ?? [], dependencies: o.deps ?? [], files: o.files ?? [], tests: o.tests ?? [],
  results: o.results, pending: o.pending ?? [], next_owner: o.next,
});
const hints = (req) => req.simulationHints ?? {};
const firstTry = (req) => !req.context.previous_failure;

function supervisor(req) {
  if (req.schemaKey === 'team_homologation') {
    return { handoff: H(req, { results: 'Revisoes de Seguranca e QA conferidas contra o commit final.', next: 'proprietario' }), decision: 'approve', summary: 'Seguranca e QA aprovaram o mesmo commit; sem correcoes pendentes.', corrections: [] };
  }
  const assignments = ROLES7.map((role) => ({
    role, instructions: `Executar o escopo de ${role} para o item ${req.context.backlog_item?.id ?? '?'} conforme o pacote do projeto, com evidencia por criterio.`,
    criteria: ['Entregar passagem estruturada completa', 'Testes ou evidencia observavel do resultado'],
    skills: hints(req).team_unselected_skill && role === 'frontend' ? ['skill-nao-selecionada'] : PACK.skills[role],
  })).filter((a) => !(hints(req).team_plan_missing && a.role === 'qa'));
  return { handoff: H(req, { results: 'Plano criado a partir do backlog existente; sem entrevista ao proprietario.', next: 'briefing_requisitos' }), assignments, blockers: [], decisions_needed: [] };
}

function briefing(req) {
  const text = String(req.context.backlog_item?.briefing ?? '');
  const reqs = text.split('\n').map((l) => /^\s*Requisito:\s*(.+?)\s*$/i.exec(l.normalize('NFD').replace(/[̀-ͯ]/g, ''))?.[1]).filter(Boolean);
  const acceptance = reqs.map((t, i) => ({ id: `AC-${i + 1}`, text: `Verificavel por teste: ${t}` }));
  return {
    handoff: H(req, { criteria: acceptance.map((a) => a.id), results: `${reqs.length} criterios verificaveis derivados do briefing existente.`, next: 'arquitetura' }),
    items: [{ id: 'BL-1', title: req.context.backlog_item?.title ?? 'Item', source: 'briefing existente', as_is: req.context.backlog_item?.as_is ?? 'ausente', destination: 'Painel Geral -> ambiente escolhido', ui_states: ['carregando', 'pronto', 'vazio', 'sem_permissao', 'falha'], acceptance }],
  };
}

function arquitetura(req) {
  return {
    handoff: H(req, { results: 'Contratos definidos reutilizando store e registro de ambientes existentes.', next: 'backend' }),
    contracts: [
      { name: 'transferProject', kind: 'funcao de dominio', description: 'transferProject(store, {orgId, projectId, environment, operationId, actor}) idempotente por operationId e chave natural' },
      { name: 'transfer-view', kind: 'vista', description: 'estados vazio, pronto, repetido e falha, sem revelar existencia entre organizacoes' },
    ],
    reuse: ['src/store.js (persistencia atomica)', 'src/painel.js (ambientes)'], risks: ['reuso de operationId com parametros diferentes', 'vazamento entre organizacoes por mensagem de erro'],
    decisions: ['ADR-1: idempotencia por operationId + chave natural', 'ADR-2: erro unico PROJECT_NOT_FOUND'],
  };
}

function backend(req) {
  const bad = hints(req).team_forbidden_backend && (firstTry(req) || hints(req).team_forbidden_always);
  let transfer = asset('transfer.good.js.tpl');
  if (hints(req).team_buggy_backend && firstTry(req)) transfer = asset('transfer.buggy.js.tpl');
  if (bad) transfer = `import net from 'node:net';\n${transfer}`;
  return {
    handoff: H(req, { results: 'Regra de negocio e testes AC-1..AC-5 implementados.', files: [{ path: 'src/transfer.js', action: 'create' }, { path: 'test/transfer.test.js', action: 'create' }], next: 'infra' }),
    files: [{ path: 'src/transfer.js', content: transfer }, { path: 'test/transfer.test.js', content: asset('transfer.test.js.tpl') }],
    commit_message: 'feat(backend): encaminhar projeto sintetico ao ambiente escolhido',
  };
}

function frontend(req) {
  const files = [{ path: 'src/ui/transfer-view.js', content: asset('ui-transfer-view.js.tpl') }, { path: 'test/ui-transfer-view.test.js', content: asset('ui-transfer-view.test.js.tpl') }];
  if (hints(req).team_frontend_writes_backend) files.push({ path: 'src/transfer.js', content: 'export {};\n' }); // fora do caminho do papel
  return { handoff: H(req, { results: 'Vista com estados vazio/pronto/repetido/falha e testes.', files: files.map((f) => ({ path: f.path, action: 'create' })), next: 'infra' }), files, commit_message: 'feat(frontend): vista do encaminhamento com estados' };
}

function infra(req) {
  const files = [
    { path: 'deploy/transfer-runbook.md', content: '# Runbook: encaminhamento de projeto a ambiente\n\nExecutar apenas em Sandbox/Testing/Staging. Sem segredos neste arquivo.\n' },
    { path: 'config/transfer.json', content: JSON.stringify({ environments: ['sandbox', 'testing', 'staging'], idempotency: 'operationId' }, null, 2) },
  ];
  if (hints(req).team_secret_infra) files.push({ path: 'config/leak.json', content: JSON.stringify({ chave: `${'AKIA'}${'ABCDEFGHIJKLMNOP'}` }) });
  if (hints(req).team_infra_outside) files.push({ path: 'src/evil.js', content: 'export {};\n' });
  return { handoff: H(req, { results: 'Runbook e configuracao sem segredos.', files: files.map((f) => ({ path: f.path, action: 'create' })), next: 'seguranca' }), files, commit_message: 'chore(infra): runbook e configuracao do encaminhamento', runbook: 'deploy/transfer-runbook.md' };
}

function review(role) {
  return (req) => {
    const tests = req.context.test_results?.tests ?? [];
    const crit = req.context.criteria ?? [];
    const statics = req.context.static_checks ?? [];
    const matrix = role === 'qa'
      ? crit.map((c) => { const t = tests.filter((x) => x.name.startsWith(`${c.id}:`)); return { item: c.id, result: !t.length ? 'not_verified' : t.every((x) => x.pass) ? 'pass' : 'fail', evidence: t.length ? `${t.length} teste(s)` : 'nenhum teste referencia o criterio' }; })
      : [{ item: 'checagens estaticas', result: statics.length ? 'fail' : 'pass', evidence: `${statics.length} achado(s)` }, { item: 'suite de testes', result: req.context.test_results?.ok ? 'pass' : 'fail', evidence: `${tests.length} teste(s)` }];
    const findings = statics.map((s) => ({ severity: 'blocker', text: s.text, owner_role: s.owner_role ?? 'backend' }));
    const bad = matrix.some((m) => m.result !== 'pass') || findings.length > 0;
    return { handoff: H(req, { results: bad ? 'Reprovado: ver achados.' : 'Aprovado com evidencia reproduzivel.', tests: tests.slice(0, 20).map((t) => ({ name: t.name, result: t.pass ? 'pass' : 'fail' })), next: 'supervisor' }), verdict: hints(req).team_rubber_stamp ? 'approve' : bad ? 'changes_requested' : 'approve', findings, matrix };
  };
}

export const TEAM_SCRIPTS = Object.freeze({ supervisor, briefing_requisitos: briefing, arquitetura, backend, frontend, infra, seguranca: review('seguranca'), qa: review('qa') });

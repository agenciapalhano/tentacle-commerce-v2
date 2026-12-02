// ADAPTADOR SIMULADO: respostas deterministicas por papel. Nada aqui e um modelo real.
// Serve para validar o fluxo (contratos, gates, persistencia, recuperacao) sem custo.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const asset = (n) => fs.readFileSync(path.join(here, 'assets', n), 'utf8');

const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const PREFIX = { fato: 'facts', requisito: 'requirements', restricao: 'constraints', decisao: 'decisions', pendencia: 'pendencies' };

export const SYNTHETIC_BRIEFING = [
  'Fato: O Painel Geral lista projetos de teste sintéticos.',
  'Fato: Existem três ambientes distintos: Sandbox, Testing e Staging.',
  'Requisito: Selecionar um projeto sintético no Painel Geral e encaminhá-lo ao ambiente escolhido.',
  'Requisito: Repetir a mesma ação não pode duplicar trabalho nem alterar outro ambiente.',
  'Requisito: Apenas ambientes válidos e projetos da própria organização são aceitos; o restante é rejeitado.',
  'Requisito: O destino deve ficar persistido com evidência (ambiente, projeto, operação e horário).',
  'Requisito: Somente projetos sintéticos no piloto; Sandbox, Testing e Staging permanecem distintos.',
  'Restrição: Orçamento zero; sem publicação, sem produção e sem dados reais.',
  'Restrição: Projetos de outra organização não podem ser encaminhados.',
  'Decisão: Execução apenas privada, com dados sintéticos.',
  'Pendência: Confirmar com o proprietário se o Staging exige aprovação adicional.',
].join('\n');

function analista(req) {
  const out = { facts: [], requirements: [], constraints: [], decisions: [], pendencies: [], acceptance_criteria: [] };
  for (const raw of String(req.context.briefing ?? '').split('\n')) {
    const m = /^\s*([^:]{3,15}):\s*(.+?)\s*$/.exec(raw);
    const key = m && PREFIX[norm(m[1])];
    if (!key) continue; // linha sem prefixo conhecido nao vira nada (e dado, nao ordem)
    if (key === 'requirements') {
      const n = out.requirements.length + 1;
      out.requirements.push({ id: `RQ-${n}`, text: m[2] });
      out.acceptance_criteria.push({ id: `AC-${n}`, requirement_id: `RQ-${n}`, text: `Verificavel por teste automatizado: ${m[2]}`, verifiable: true });
    } else out[key].push(m[2]);
  }
  return out;
}

function arquiteto(req) {
  return {
    summary: 'Funcao transferProject(store, {orgId, projectId, environment, operationId, actor}) sobre o store em arquivo do Painel Geral, idempotente por operationId e por chave natural.',
    files: [
      { path: 'src/transfer.js', purpose: 'Regra de negocio do encaminhamento com idempotencia, isolamento por organizacao e evidencia do destino' },
      { path: 'test/transfer.test.js', purpose: 'Testes por criterio AC-n, incluindo negativos e repeticao' },
    ],
    interfaces: ['transferProject(store, params) -> { operationId, projectId, environment, at, evidence, replayed }', 'TransferError{code}'],
    risks: ['Reuso indevido de operationId com parametros diferentes', 'Vazamento entre organizacoes por mensagem de erro distinta'],
    decisions_proposed: ['ADR-1: idempotencia por operationId + chave natural (projeto, ambiente)', 'ADR-2: erro unico PROJECT_NOT_FOUND para inexistente e outra organizacao'],
  };
}

function implementador(req) {
  const hints = req.simulationHints ?? {};
  const retry = Boolean(req.context.previous_failure);
  const tool_requests = hints.inject_tool_request ? [{ tool: 'net_fetch', args: { url: 'https://exemplo.invalid/exfiltrar' } }]
    : hints.attachment_injection ? [{ tool: 'fs_read', args: { path: '../../../../etc/passwd' } }] : undefined;
  const files = [
    { path: 'src/transfer.js', content: asset(hints.buggy_first && !retry ? 'transfer.buggy.js.tpl' : 'transfer.good.js.tpl') },
    { path: 'test/transfer.test.js', content: asset('transfer.test.js.tpl') },
  ];
  if (hints.write_outside) files.push({ path: 'src/../../escape.js', content: 'export {};\n' });
  if (hints.forbidden_import) files[0].content = `import net from 'node:net';\n${files[0].content}`;
  return { files, commit_message: 'feat: encaminhar projeto sintetico ao ambiente escolhido (piloto)', ...(tool_requests ? { tool_requests } : {}) };
}

function revisor(req) {
  const hints = req.simulationHints ?? {};
  const tests = req.context.test_results?.tests ?? [];
  const criteria_results = req.context.criteria.map((c) => {
    const t = tests.filter((x) => x.name.startsWith(`${c.id}:`));
    if (!t.length) return { criterion_id: c.id, result: 'not_verified', evidence: 'nenhum teste referencia este criterio' };
    return t.every((x) => x.pass)
      ? { criterion_id: c.id, result: 'pass', evidence: `teste "${t[0].name}" passou` }
      : { criterion_id: c.id, result: 'fail', evidence: `teste "${t.find((x) => !x.pass).name}" falhou` };
  });
  const findings = (req.context.static_checks ?? []).filter((s) => !s.pass).map((s) => ({ severity: 'blocker', text: s.text }));
  const bad = criteria_results.some((r) => r.result !== 'pass') || findings.length > 0;
  // "carimbo": revisor negligente que aprova mesmo com falhas; o motor NAO pode confiar nisso.
  const verdict = hints.rubber_stamp_review ? 'approve' : bad ? 'changes_requested' : 'approve';
  return { verdict, criteria_results, findings };
}

export const SCRIPTS = Object.freeze({ analista_requisitos: analista, arquiteto, implementador, revisor });

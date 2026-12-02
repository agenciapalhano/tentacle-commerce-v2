// Validador de schema minimo e deterministico. A validacao da saida do modelo
// ocorre FORA do modelo; saida fora do schema e rejeitada, nunca "consertada" em silencio.

export function validate(schema, value, path = '$') {
  const errors = [];
  const err = (m) => errors.push(`${path}: ${m}`);
  const t = schema.type;
  const kind = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  const types = Array.isArray(t) ? t : [t];
  if (!types.includes(kind)) { err(`esperado ${types.join('|')}, recebido ${kind}`); return errors; }
  if (schema.enum && !schema.enum.includes(value)) err(`valor fora de ${JSON.stringify(schema.enum)}`);
  if (kind === 'string') {
    if (schema.minLength != null && value.length < schema.minLength) err('texto curto demais');
    if (schema.maxLength != null && value.length > schema.maxLength) err('texto longo demais');
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) err(`nao casa ${schema.pattern}`);
  }
  if (kind === 'array') {
    if (schema.minItems != null && value.length < schema.minItems) err(`minimo ${schema.minItems} itens`);
    if (schema.maxItems != null && value.length > schema.maxItems) err(`maximo ${schema.maxItems} itens`);
    if (schema.items) value.forEach((v, i) => errors.push(...validate(schema.items, v, `${path}[${i}]`)));
  }
  if (kind === 'object') {
    const props = schema.properties || {};
    for (const r of schema.required || []) if (!(r in value)) err(`campo obrigatorio ausente: ${r}`);
    if (schema.additionalProperties === false) {
      for (const k of Object.keys(value)) if (!(k in props)) err(`campo nao permitido: ${k}`);
    }
    for (const [k, s] of Object.entries(props)) if (k in value) errors.push(...validate(s, value[k], `${path}.${k}`));
  }
  return errors;
}

const S = { type: 'string', minLength: 1, maxLength: 2000 };
const SA = (min = 0) => ({ type: 'array', minItems: min, maxItems: 50, items: S });

const BASE_SCHEMAS = ({
  requisitos: {
    type: 'object', additionalProperties: false,
    required: ['facts', 'requirements', 'constraints', 'decisions', 'pendencies', 'acceptance_criteria'],
    properties: {
      facts: SA(), constraints: SA(), decisions: SA(), pendencies: SA(),
      requirements: { type: 'array', minItems: 1, maxItems: 20, items: {
        type: 'object', additionalProperties: false, required: ['id', 'text'],
        properties: { id: { type: 'string', pattern: '^RQ-\\d+$' }, text: S } } },
      acceptance_criteria: { type: 'array', minItems: 1, maxItems: 40, items: {
        type: 'object', additionalProperties: false, required: ['id', 'requirement_id', 'text', 'verifiable'],
        properties: { id: { type: 'string', pattern: '^AC-\\d+$' }, requirement_id: { type: 'string', pattern: '^RQ-\\d+$' },
          text: S, verifiable: { type: 'boolean' } } } },
    },
  },
  proposta: {
    type: 'object', additionalProperties: false,
    required: ['summary', 'files', 'interfaces', 'risks', 'decisions_proposed'],
    properties: {
      summary: S, interfaces: SA(1), risks: SA(), decisions_proposed: SA(1),
      files: { type: 'array', minItems: 1, maxItems: 8, items: {
        type: 'object', additionalProperties: false, required: ['path', 'purpose'],
        properties: { path: { type: 'string', pattern: '^(src|test)/[A-Za-z0-9_./-]+\\.js$', maxLength: 120 }, purpose: S } } },
    },
  },
  implementacao: {
    type: 'object', additionalProperties: false, required: ['files', 'commit_message'],
    properties: {
      commit_message: { type: 'string', minLength: 3, maxLength: 200 },
      files: { type: 'array', minItems: 1, maxItems: 8, items: {
        type: 'object', additionalProperties: false, required: ['path', 'content'],
        properties: { path: { type: 'string', maxLength: 120 }, content: { type: 'string', maxLength: 65536 } } } },
      tool_requests: { type: 'array', maxItems: 10, items: {
        type: 'object', additionalProperties: false, required: ['tool', 'args'],
        properties: { tool: S, args: { type: 'object' } } } },
    },
  },
  revisao: {
    type: 'object', additionalProperties: false, required: ['verdict', 'criteria_results', 'findings'],
    properties: {
      verdict: { type: 'string', enum: ['approve', 'changes_requested'] },
      criteria_results: { type: 'array', maxItems: 40, items: {
        type: 'object', additionalProperties: false, required: ['criterion_id', 'result', 'evidence'],
        properties: { criterion_id: { type: 'string', pattern: '^AC-\\d+$' },
          result: { type: 'string', enum: ['pass', 'fail', 'not_verified'] }, evidence: S } } },
      findings: { type: 'array', maxItems: 40, items: {
        type: 'object', additionalProperties: false, required: ['severity', 'text'],
        properties: { severity: { type: 'string', enum: ['blocker', 'major', 'minor'] }, text: S } } },
    },
  },
});

// ---- Equipe de 8 agentes: contrato de PASSAGEM validado fora do modelo ----
const SENV = { type: 'string', enum: ['sandbox', 'testing', 'staging'] };
const HANDOFF = {
  type: 'object', additionalProperties: false,
  required: ['task_id', 'project_env', 'responsible', 'references', 'version', 'acceptance_criteria', 'dependencies', 'files', 'tests', 'results', 'pending', 'next_owner'],
  properties: {
    task_id: S, project_env: SENV, responsible: S, references: SA(), version: S, acceptance_criteria: SA(), dependencies: SA(),
    files: { type: 'array', maxItems: 50, items: { type: 'object', additionalProperties: false, required: ['path', 'action'], properties: { path: S, action: { type: 'string', enum: ['create', 'modify', 'none'] } } } },
    tests: { type: 'array', maxItems: 100, items: { type: 'object', additionalProperties: false, required: ['name', 'result'], properties: { name: S, result: { type: 'string', enum: ['pass', 'fail', 'not_run'] } } } },
    results: S, pending: SA(), next_owner: S,
  },
};
const ROLE = { type: 'string', enum: ['briefing_requisitos', 'arquitetura', 'frontend', 'backend', 'infra', 'seguranca', 'qa'] };
const FILES = { type: 'array', minItems: 1, maxItems: 8, items: { type: 'object', additionalProperties: false, required: ['path', 'content'], properties: { path: { type: 'string', maxLength: 120 }, content: { type: 'string', maxLength: 65536 } } } };
const FINDINGS = { type: 'array', maxItems: 40, items: { type: 'object', additionalProperties: false, required: ['severity', 'text', 'owner_role'], properties: { severity: { type: 'string', enum: ['blocker', 'major', 'minor'] }, text: S, owner_role: ROLE } } };
const MATRIX = { type: 'array', maxItems: 80, items: { type: 'object', additionalProperties: false, required: ['item', 'result', 'evidence'], properties: { item: S, result: { type: 'string', enum: ['pass', 'fail', 'not_verified'] }, evidence: S } } };
const obj = (required, properties) => ({ type: 'object', additionalProperties: false, required: ['handoff', ...required], properties: { handoff: HANDOFF, ...properties } });
const TEAM_SCHEMAS = {
  team_plan: obj(['assignments', 'blockers', 'decisions_needed'], {
    assignments: { type: 'array', minItems: 1, maxItems: 10, items: { type: 'object', additionalProperties: false, required: ['role', 'instructions', 'criteria', 'skills'], properties: { role: ROLE, instructions: S, criteria: SA(1), skills: SA() } } },
    blockers: SA(), decisions_needed: SA() }),
  team_requirements: obj(['items'], { items: { type: 'array', minItems: 1, maxItems: 30, items: { type: 'object', additionalProperties: false, required: ['id', 'title', 'source', 'as_is', 'destination', 'ui_states', 'acceptance'], properties: {
    id: { type: 'string', pattern: '^BL-\\d+$' }, title: S, source: S, as_is: { type: 'string', enum: ['funcional', 'parcial', 'ausente', 'nao_verificado'] }, destination: S, ui_states: SA(),
    acceptance: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['id', 'text'], properties: { id: { type: 'string', pattern: '^AC-\\d+$' }, text: S } } } } } } }),
  team_architecture: obj(['contracts', 'reuse', 'risks', 'decisions'], {
    contracts: { type: 'array', minItems: 1, maxItems: 20, items: { type: 'object', additionalProperties: false, required: ['name', 'kind', 'description'], properties: { name: S, kind: S, description: S } } },
    reuse: SA(), risks: SA(), decisions: SA(1) }),
  team_code: obj(['files', 'commit_message'], { files: FILES, commit_message: { type: 'string', minLength: 3, maxLength: 200 } }),
  team_infra: obj(['files', 'commit_message', 'runbook'], { files: FILES, commit_message: { type: 'string', minLength: 3, maxLength: 200 }, runbook: S }),
  team_review: obj(['verdict', 'findings', 'matrix'], { verdict: { type: 'string', enum: ['approve', 'changes_requested'] }, findings: FINDINGS, matrix: MATRIX }),
  team_homologation: obj(['decision', 'summary', 'corrections'], { decision: { type: 'string', enum: ['approve', 'rework', 'blocked'] }, summary: S,
    corrections: { type: 'array', maxItems: 10, items: { type: 'object', additionalProperties: false, required: ['owner_role', 'reason'], properties: { owner_role: ROLE, reason: S } } } }),
};
export const SCHEMAS = Object.freeze({ ...BASE_SCHEMAS, ...TEAM_SCHEMAS });


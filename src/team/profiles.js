// Perfis executaveis dos 8 agentes = FORMACAO PERMANENTE (formation.js) + PACOTE DO PROJETO (projectpack.js)
// + permissoes minimas por papel. STATUS: "configurado". Operacional so apos evidencia de execucao (docs/EQUIPE.md).
import { SHARED_INSTRUCTION } from '../prompts-shared.js';
import { FORMATION, PROCEDURES } from './formation.js';
import { PACK } from './projectpack.js';

const VERSION = '1.0.0-team';
const ROLE_CONFIG = {
  supervisor:          { tools: ['put_artifact'], writable: [], schema: 'team_plan', ctx: ['backlog_item', 'as_is', 'memory', 'skills'] },
  briefing_requisitos: { tools: ['put_artifact', 'fs_read'], writable: [], schema: 'team_requirements', ctx: ['assignment', 'backlog_item', 'sources', 'memory', 'skills'] },
  arquitetura:         { tools: ['put_artifact', 'fs_read'], writable: [], schema: 'team_architecture', ctx: ['assignment', 'requirements', 'memory', 'skills'] },
  frontend:            { tools: ['fs_read', 'fs_write', 'run_tests', 'git_commit', 'put_artifact'], writable: ['^src/(ui|web)/[A-Za-z0-9_./-]+\\.(js|css|html)$', '^test/ui[A-Za-z0-9_./-]*\\.js$'], schema: 'team_code', ctx: ['assignment', 'requirements', 'architecture', 'previous_failure', 'memory', 'skills'] },
  backend:             { tools: ['fs_read', 'fs_write', 'run_tests', 'git_commit', 'put_artifact'], writable: ['^src/(?!ui/|web/)[A-Za-z0-9_./-]+\\.js$', '^test/(?!ui)[A-Za-z0-9_./-]+\\.js$'], schema: 'team_code', ctx: ['assignment', 'requirements', 'architecture', 'previous_failure', 'memory', 'skills'] },
  infra:               { tools: ['fs_read', 'fs_write', 'git_commit', 'put_artifact'], writable: ['^(deploy|config)/[A-Za-z0-9_./-]+\\.(md|json|yml|yaml)$'], schema: 'team_infra', ctx: ['assignment', 'architecture', 'changes', 'previous_failure', 'memory', 'skills'] },
  seguranca:           { tools: ['fs_read', 'run_tests', 'put_artifact'], writable: [], schema: 'team_review', ctx: ['assignment', 'requirements', 'files', 'test_results', 'static_checks', 'memory', 'skills'] },
  qa:                  { tools: ['fs_read', 'run_tests', 'put_artifact'], writable: [], schema: 'team_review', ctx: ['assignment', 'requirements', 'criteria', 'files', 'test_results', 'memory', 'skills'] },
};

function build(role) {
  const f = FORMATION[role]; const c = ROLE_CONFIG[role];
  const profile = {
    role, team: true, label: f.label, version: VERSION, promptVersion: `${PACK.id}-${PACK.version}`,
    agentId: `agent:${role}@${VERSION}`, registryId: f.registry.join('+'), registryName: f.label,
    status: 'configurado; operacional somente apos evidencia de execucao', masterPromptSource: `Registro Canonico AD05-A08 + Documento 19 (${f.source})`,
    // formacao permanente (independe de projeto)
    formation: { mission: f.mission, competencies: f.competencies, procedures: PROCEDURES, source: f.source },
    mission: f.mission, limits: ['Somente ferramentas e caminhos concedidos ao papel', 'Nao autoaprovar entrega critica', 'Sem segredos em Git, Drive, logs ou prompts', 'Sem varredura ofensiva, exploracao ou producao'],
    skillsCandidate: f.competencies, inputs: c.ctx, tools: c.tools, writable: c.writable,
    deliverable: { schema: c.schema, format: f.deliverable }, nextOwner: f.nextOwner, contextKeys: c.ctx,
    rolePrompt: PACK.blocks[role],
  };
  // prompt de sistema = instrucao compartilhada + formacao permanente + pacote do projeto (versionado)
  profile.buildSystem = () => [
    SHARED_INSTRUCTION,
    `[FORMACAO PERMANENTE — ${f.label} (${f.registry.join(', ')})] Missao: ${f.mission} Competencias: ${f.competencies.join('; ')}. Procedimentos: ${PROCEDURES.join('; ')}.`,
    `[PACOTE DO PROJETO ${PACK.id.toUpperCase()} ${PACK.version} — vale so para este projeto] ${PACK.common}`,
    `[BLOCO PROFISSIONAL] ${PACK.blocks[role]}`,
  ].join('\n\n');
  return Object.freeze(profile);
}

export const TEAM_ROLES = Object.freeze(Object.keys(FORMATION));
export const TEAM_PROFILES = Object.freeze(Object.fromEntries(TEAM_ROLES.map((r) => [r, build(r)])));
export const PACK_SKILLS = PACK.skills;

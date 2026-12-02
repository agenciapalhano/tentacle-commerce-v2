// Encaminha um projeto sintetico do Painel Geral a UM ambiente escolhido.
// Idempotente por operationId e por chave natural (projeto + ambiente).
import { ENVIRONMENTS } from './painel.js';

export class TransferError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

export function transferProject(store, { orgId, projectId, environment, operationId, actor }) {
  if (!ENVIRONMENTS.includes(environment)) throw new TransferError('ENVIRONMENT_UNKNOWN', 'ambiente desconhecido');
  if (typeof operationId !== 'string' || operationId.length === 0) throw new TransferError('OPERATION_ID_REQUIRED', 'operationId obrigatorio');

  // Mesmo erro para inexistente e para outra organizacao: nao permite enumerar projetos alheios.
  const project = store.data.projects[projectId];
  if (!project || project.orgId !== orgId) throw new TransferError('PROJECT_NOT_FOUND', 'projeto nao encontrado');
  if (project.synthetic !== true) throw new TransferError('NOT_SYNTHETIC', 'somente projetos sinteticos no piloto');

  const prior = store.data.ledger[operationId];
  if (prior) {
    if (prior.projectId === projectId && prior.environment === environment) return { ...prior, replayed: true };
    throw new TransferError('OPERATION_CONFLICT', 'operationId ja usado com outros parametros');
  }

  const placed = (store.data.placements[projectId] ??= {});
  if (placed[environment]) return { ...store.data.ledger[placed[environment].operationId], replayed: true, reason: 'ALREADY_PLACED' };

  const at = new Date().toISOString();
  placed[environment] = { at, operationId };
  const entry = {
    operationId,
    orgId,
    projectId,
    environment,
    actor,
    at,
    evidence: { destination: environment, placementsAfter: Object.keys(placed).sort() },
  };
  store.data.ledger[operationId] = entry;
  store.save();
  return { ...entry, replayed: false };
}

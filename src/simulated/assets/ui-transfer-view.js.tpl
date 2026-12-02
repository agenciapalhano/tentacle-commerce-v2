// Vista do encaminhamento de projeto: estados vazio, pronto, repetido e falha, sem revelar existencia de outra organizacao.
export const MESSAGES = {
  PROJECT_NOT_FOUND: 'Projeto nao encontrado.',
  ENVIRONMENT_UNKNOWN: 'Ambiente invalido.',
  OPERATION_ID_REQUIRED: 'Operacao sem identificador.',
  NOT_SYNTHETIC: 'Somente projetos de teste neste piloto.',
  OPERATION_CONFLICT: 'Esta operacao ja foi usada com outros parametros.',
};

export function describeTransfer(entry) {
  return {
    state: entry.replayed ? 'repetido' : 'pronto',
    title: entry.replayed ? 'Ja encaminhado' : 'Encaminhado',
    environment: entry.environment,
    evidence: [`projeto ${entry.projectId}`, `operacao ${entry.operationId}`, `em ${entry.at}`],
  };
}

export function describeError(code) {
  return { state: 'falha', message: MESSAGES[code] ?? 'Nao foi possivel concluir a acao.' };
}

export function emptyState() {
  return { state: 'vazio', message: 'Nenhum projeto de teste disponivel.' };
}

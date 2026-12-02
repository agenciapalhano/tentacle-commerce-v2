// Contrato de provedor de IA (intercambiavel). NENHUMA dependencia de fornecedor.
//
//   provider = { name, kind: 'simulated' | 'real', modelVersion, costClass: 'zero' | 'paid',
//                complete(request, { signal }) -> { text, usage: { in, out } } }
//
// Este incremento traz APENAS o adaptador SIMULADO (deterministico). Nao ha adaptador real,
// nao ha chamada de rede e nao ha failover: failover entre provedores NAO esta implementado
// nem testado e por isso nao e prometido.

export class ProviderError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
export class BudgetBlocked extends Error {
  constructor(reason) { super(`budget_blocked:${reason}`); this.code = 'BUDGET_BLOCKED'; this.reason = reason; }
}

export const estimateTokens = (s) => Math.ceil(String(s).length / 4);

// Guarda de custo/autorizacao, aplicada pelo motor antes de TODA chamada.
export class BudgetGuard {
  constructor({ realProviderAuthorized = false, maxTokensPerCall, maxTokensPerSession } = {}) {
    this.realProviderAuthorized = realProviderAuthorized;
    this.maxTokensPerCall = maxTokensPerCall;
    this.maxTokensPerSession = maxTokensPerSession;
  }
  check(provider, estTokensIn, sessionTokensUsed) {
    if (provider.kind === 'real') {
      if (!this.realProviderAuthorized) throw new BudgetBlocked('REAL_PROVIDER_NOT_AUTHORIZED');
      if (provider.costClass !== 'zero') throw new BudgetBlocked('NON_ZERO_COST');
    }
    if (estTokensIn > this.maxTokensPerCall) throw new BudgetBlocked('TOKENS_PER_CALL');
    if (sessionTokensUsed + estTokensIn > this.maxTokensPerSession) throw new BudgetBlocked('TOKENS_PER_SESSION');
  }
}

// Faults aceitas pelo adaptador simulado (para provar recuperacao e rejeicao):
//   { role, type: 'error' | 'malformed' | 'schema' | 'fenced' | 'hang', times }
export class SimulatedProvider {
  constructor({ scripts, faults = [], name = 'simulated-deterministic' } = {}) {
    this.name = name;
    this.kind = 'simulated';
    this.modelVersion = 'sim-1';
    this.costClass = 'zero';
    this.scripts = scripts;
    this.faults = faults.map((f) => ({ times: 1, ...f }));
    this.calls = [];
  }
  addFault(f) { this.faults.push({ times: 1, ...f }); }

  async complete(request, { signal } = {}) {
    this.calls.push({ role: request.role, attempt: request.attempt, system: request.system, user: request.user });
    const fault = this.faults.find((f) => f.role === request.role && f.times > 0);
    if (fault) {
      fault.times -= 1;
      if (fault.type === 'error') throw new ProviderError('PROVIDER_UNAVAILABLE', 'falha simulada do provedor');
      if (fault.type === 'malformed') return { text: '{"requirements": [', usage: { in: estimateTokens(request.user), out: 10 } };
      if (fault.type === 'schema') return { text: JSON.stringify({ unexpected: true }), usage: { in: estimateTokens(request.user), out: 10 } };
      if (fault.type === 'fenced') return { text: '```json\n{}\n```', usage: { in: estimateTokens(request.user), out: 10 } };
      if (fault.type === 'hang') {
        await new Promise((_, reject) => {
          if (signal?.aborted) return reject(new ProviderError('ABORTED', 'abortado'));
          signal?.addEventListener('abort', () => reject(new ProviderError('ABORTED', 'abortado')), { once: true });
        });
      }
    }
    const out = this.scripts[request.role](request);
    const text = JSON.stringify(out);
    return { text, usage: { in: estimateTokens(request.user) + estimateTokens(request.system), out: estimateTokens(text) } };
  }
}

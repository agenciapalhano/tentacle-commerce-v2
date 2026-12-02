// Limites aplicados FORA do modelo, pelo motor de execucao.
export const DEFAULT_LIMITS = Object.freeze({
  maxTasksPerSession: 12,
  maxAttemptsPerTask: 3,
  maxTotalAttemptsPerSession: 20,
  maxTokensPerCall: 4000,
  maxTokensPerSession: 40000,
  taskTimeoutMs: 20000,
  leaseMs: 30000,
  maxRunningJobs: 1,
  retryDelayMs: 0,
  maxBriefingChars: 8000,
  maxFileBytes: 64 * 1024,
  maxFilesPerChange: 8,
  testTimeoutMs: 15000,
  maxRunningPerOrg: 1,
  orgProjectTokenCeiling: 200000,
  reserveOutputTokens: 500,
  maxAttachments: 3,
  maxAttachmentBytes: 32 * 1024,
});

// Ambientes distintos do piloto. Producao NAO existe neste incremento.
export const ENVIRONMENTS = Object.freeze(['sandbox', 'testing', 'staging']);

export function mergeLimits(overrides = {}) {
  return Object.freeze({ ...DEFAULT_LIMITS, ...overrides });
}

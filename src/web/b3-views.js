// Telas do Bloco 3 (compostas a partir do kit): Architecture Center e as demais centrais.
import { createKit } from './b3kit.js';
import { createArch } from './b3-arch.js';
import { createMore } from './b3-more.js';
import { createInt } from './b3-int.js';
import { createOps } from './b3-ops.js';
export function createB3Views(ctx) {
  const K = createKit(ctx); const A = createArch(K); const M = createMore(K); const IN = createInt(K); const OP = createOps(K);
  return { arch: A.arch, ...M, ...IN, ...OP };
}

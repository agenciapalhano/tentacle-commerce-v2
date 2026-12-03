// Telas do Bloco 3 (compostas a partir do kit): Architecture Center e as demais centrais.
import { createKit } from './b3kit.js';
import { createArch } from './b3-arch.js';
import { createMore } from './b3-more.js';
import { createInt } from './b3-int.js';
import { createOps } from './b3-ops.js';
import { createStudios } from './b3-studios.js';
import { createB4 } from './b4-views.js';
export function createB3Views(ctx) {
  const K = createKit(ctx); const A = createArch(K); const M = createMore(K); const IN = createInt(K); const OP = createOps(K); const ST = createStudios(K); const B4 = createB4(K);
  return { arch: A.arch, ...M, ...IN, ...OP, ...ST, ...B4 };
}

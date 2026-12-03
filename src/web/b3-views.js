// Telas do Bloco 3 (compostas a partir do kit): Architecture Center e as demais centrais.
import { createKit } from './b3kit.js';
import { createArch } from './b3-arch.js';
import { createMore } from './b3-more.js';
export function createB3Views(ctx) {
  const K = createKit(ctx); const A = createArch(K); const M = createMore(K);
  return { arch: A.arch, ...M };
}

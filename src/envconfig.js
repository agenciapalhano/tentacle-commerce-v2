// Configuracao por ambiente. Sandbox, Testing e Staging sao SEPARADOS (home, porta, origens, tetos).
// Segredos: somente nomes de variaveis aqui; valores vem do ambiente/secret store e nunca de arquivos versionados.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'config');
export const ENV_NAMES = Object.freeze(['sandbox', 'testing', 'staging']);

export function loadEnvConfig(name) {
  if (!ENV_NAMES.includes(name)) throw new Error('ambiente desconhecido (producao nao existe neste incremento)');
  const cfg = JSON.parse(fs.readFileSync(path.join(dir, `${name}.json`), 'utf8'));
  if (cfg.environment !== name) throw new Error('config inconsistente');
  return Object.freeze(cfg);
}

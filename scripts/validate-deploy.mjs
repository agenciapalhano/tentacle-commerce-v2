// Validacao ESTATICA da configuracao de implantacao (nao substitui subir os conteineres no servidor).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scanText } from './scan-secrets.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');

export function validateDeploy() {
  const checks = [];
  const ok = (id, pass, detail = '') => checks.push({ id, pass: Boolean(pass), detail });
  const compose = read('deploy/docker-compose.yml');
  const docker = read('deploy/Dockerfile');
  const services = [...compose.matchAll(/^  (web|worker|backup):/gm)].map((m) => m[1]);
  ok('3 servicos (web, worker, backup)', services.length === 3, services.join(','));
  ok('reinicio automatico (base comum unless-stopped)', /restart: unless-stopped/.test(compose));
  ok('healthcheck do web em /healthz', /HEALTHCHECK[\s\S]*\/healthz/.test(docker));
  ok('nenhuma porta publicada no host (so via proxy)', !/^\s+ports:/m.test(compose));
  ok('rede interna isolada e proxy externo', /internal: \{ internal: true \}/.test(compose) && /external: true/.test(compose));
  ok('conteiner sem privilegios (usuario nao-root, cap_drop ALL, no-new-privileges, read_only)', /USER tdc/.test(docker) && /cap_drop: \[ ALL \]/.test(compose) && /no-new-privileges:true/.test(compose) && /read_only: true/.test(compose));
  ok('TLS via Traefik (websecure + certresolver)', /entrypoints=websecure/.test(compose) && /tls\.certresolver/.test(compose));
  ok('HTTPS ligado e origem CORS = host autorizado', /TDC_HTTPS: "1"/.test(compose) && /TDC_ALLOWED_ORIGINS: https:\/\/\$\{TDC_HOST/.test(compose));
  ok('um projeto Compose por ambiente (TDC_ENV e TDC_HOST obrigatorios)', /name: tdc-\$\{TDC_ENV:\?/.test(compose) && /TDC_HOST:\?/.test(compose));
  ok('volume persistente para o estado', /tdc-data:\/data/.test(compose));
  ok('imagem base com versao fixada (sem :latest)', /FROM node:\d+\.\d+/.test(docker) && !/:latest/.test(docker + compose));
  ok('sem instalar dependencias npm na imagem', !/npm (ci|install)/.test(docker));
  ok('retencao de backup pelo CLI (sem remocao em shell no compose)', /--keep 14/.test(compose) && !/rm -/.test(compose));
  const envs = fs.readdirSync(path.join(root, 'deploy/env')).filter((f) => f.endsWith('.env.example'));
  ok('3 arquivos de ambiente de exemplo', envs.length === 3, envs.join(','));
  const bad = envs.filter((f) => read(`deploy/env/${f}`).split('\n').filter((l) => /^[A-Z_]+=/.test(l)).some((l) => !/^(OPENROUTER_API_KEY|TDC_BUILD_ID|TDC_VAULT_KEY)=$|^TDC_LEASE_MS=\d+$/.test(l)));
  ok('exemplos inertes (segredos vazios)', bad.length === 0, bad.join(','));
  ok('sem segredos em nenhum arquivo de deploy', [compose, docker, read('deploy/README.md'), ...envs.map((f) => read(`deploy/env/${f}`))].every((t) => scanText(t).length === 0));
  return checks;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const c = validateDeploy();
  for (const x of c) console.log(`${x.pass ? 'PASS' : 'FALHOU'}  ${x.id}  ${x.detail}`);
  process.exit(c.every((x) => x.pass) ? 0 : 1);
}

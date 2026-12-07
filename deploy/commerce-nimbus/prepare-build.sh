#!/usr/bin/env bash
# Build-only. No compose up, no deployment, no DB access, no DNS changes.
set -euo pipefail
cd "$(dirname "$0")/../.."
root="$(pwd -P)"
mode="${1:-check}"
image="${COMMERCE_NODE_IMAGE:-node:22-bookworm-slim}"
target="tentacle-full-commerce:nimbus-v01-r09"
case "$mode" in check|lock|build) ;; *) echo "Uso: bash deploy/commerce-nimbus/prepare-build.sh [check|lock|build]" >&2; exit 2;; esac
command -v docker >/dev/null || { echo "Docker indisponível."; exit 1; }
docker info --format '{{.ServerVersion}}' >/dev/null
# Only a clean source tree, never a running installation.
if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then echo "Use um checkout privado do repositório."; exit 1; fi
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Alterações rastreadas não revisadas. Não compilar." >&2; exit 1
fi
if [[ "$(git rev-parse --show-toplevel)" != "$root" ]]; then echo "Raiz incorreta."; exit 1; fi
if ! getent ahosts registry.npmjs.org >/dev/null; then echo "DNS npm indisponível no host."; exit 1; fi
echo "Docker disponível; DNS npm resolvido; modo: $mode."
if [[ "$mode" == check ]]; then
  docker system df
  df -h "$root"
  if [[ -s admin-nimbus/package-lock.json ]]; then echo "Lockfile presente, ainda requer revisão."; else echo "Lockfile ausente; etapa lock necessária."; fi
  echo "Sem alterações de serviços, imagens ou banco de dados."
  exit 0
fi
if [[ "$mode" == lock ]]; then
  if [[ -e admin-nimbus/package-lock.json ]]; then echo "Lockfile já existe: revisar, não sobrescrever."; exit 1; fi
  # Temporary tool container only, no ports and no store data mounted.
  docker run --rm --user "$(id -u):$(id -g)" --cap-drop ALL --security-opt no-new-privileges \
    --mount "type=bind,src=$root/admin-nimbus,dst=/workspace" --workdir /workspace \
    --env HOME=/tmp --env npm_config_cache=/tmp/npm-cache "$image" \
    npm install --package-lock-only --ignore-scripts --no-audit --no-fund --registry=https://registry.npmjs.org/
  echo "Lockfile gerado. Revisar versões transitivas, integridade, licenças e vulnerabilidades antes do build."
  exit 0
fi
[[ -s admin-nimbus/package-lock.json ]] || { echo "Lockfile ausente. Execute lock e revise primeiro."; exit 1; }
[[ "${COMMERCE_LOCK_REVIEWED:-}" == YES ]] || { echo "Exige COMMERCE_LOCK_REVIEWED=YES após revisão real do lockfile."; exit 1; }
# Build only: no tags remote, pushes, ports, volumes or live service changes.
# Contexto somente de arquivos versionados; exclui arquivos locais da loja e credenciais.
ctx="$(mktemp -d -t commerce-build.XXXXXXXX)"
trap 'rm -rf -- "$ctx"' EXIT
git archive HEAD | tar -x -C "$ctx"
cp admin-nimbus/package-lock.json "$ctx/admin-nimbus/package-lock.json"
docker build --build-arg "NODE_IMAGE=$image" -f "$ctx/deploy/commerce-nimbus/Dockerfile" -t "$target" "$ctx"
docker image inspect --format '{{.Id}} {{.Size}}' "$target"
echo "Imagem local criada, não instalada nem iniciada. Homologação privada obrigatória."

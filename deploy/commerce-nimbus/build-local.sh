#!/usr/bin/env bash
# Executar somente em checkout privado, sem instalação de serviços.
set -euo pipefail
cd "$(dirname "$0")/../.."
mode="${1:-check}"
case "$mode" in check|lock|build) ;; *) echo 'Uso: bash deploy/commerce-nimbus/build-local.sh check|lock|build' >&2; exit 2;; esac
node -e 'if(+process.versions.node.split(".")[0]<22)process.exit(1)'
npm ping --registry=https://registry.npmjs.org/ --fetch-retries=0 --fetch-timeout=15000
node deploy/commerce-nimbus/verify-full.mjs
if [[ "$mode" == check ]]; then exit 0; fi
if [[ "$mode" == lock ]]; then
  test ! -e admin-nimbus/package-lock.json
  npm --prefix admin-nimbus install --package-lock-only --ignore-scripts --no-audit --no-fund
  echo 'Revise integridades, dependências e licenças do lockfile antes do build.'
  exit 0
fi
test -s admin-nimbus/package-lock.json
test "${COMMERCE_LOCK_REVIEWED:-}" = YES
npm --prefix admin-nimbus ci --ignore-scripts --no-audit --no-fund
npm --prefix admin-nimbus test
npm --prefix admin-nimbus run build
node deploy/commerce-nimbus/verify-full.mjs --compiled
echo 'Compilação local concluída; nenhum serviço instalado ou publicado.'

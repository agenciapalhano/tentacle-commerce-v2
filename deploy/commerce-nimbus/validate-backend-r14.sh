#!/usr/bin/env bash
# R14: execução local em clone isolado; sem instalação npm, deploy ou credenciais de provedores.
set -euo pipefail
cd "$(dirname "$0")/../.."
node -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<13))process.exit(1)'
node deploy/commerce-nimbus/verify-full.mjs
node --disable-warning=ExperimentalWarning --test test/*.test.js
printf '\nSuíte local concluída; não comprova homologação externa nem autoriza publicação.\n'

#!/usr/bin/env bash
# Validação de backend no clone privado, sem npm install, sem publicação, sem VPS ativa.
set -euo pipefail
cd "$(dirname "$0")/../.."
node -e 'const [a,b]=process.versions.node.split(".").map(Number);if(a<22||(a===22&&b<13))process.exit(1)'
node deploy/commerce-nimbus/verify-full.mjs
node --disable-warning=ExperimentalWarning --test test/release-contract.test.js test/backup-source-contract-r12.test.js test/migration-contract.test.js test/checkout.test.js test/checkout-editor.test.js test/commerce.test.js test/commerce-ops.test.js test/stockpro.test.js test/journey-full.test.js test/backup-commerce.test.js test/tenancy.test.js test/sec-identity.test.js test/sec-recovery.test.js test/migration-loss.test.js test/merchant-v13.test.js test/product-editor-details.test.js
if [[ -n "${1:-}" ]]; then node scripts/review-migration-source.mjs "$1"; fi
printf '\nValidação local concluída. Não autoriza publicação nem uso de PSP ou transportadora real.\n'

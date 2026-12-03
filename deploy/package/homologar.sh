#!/usr/bin/env bash
# Roteiro de homologação integrada do pacote. Não altera nada fora do diretório; não usa segredos.
# Uso: bash homologar.sh [--offline]
set -uo pipefail
cd "$(dirname "$0")"
FAIL=0; step() { echo; echo "== $*"; }
chk() { if "$@"; then echo "OK: $*"; else echo "FALHOU: $*"; FAIL=1; fi; }
step "0. Repositório local para a varredura de histórico (o pacote não traz .git)"
if [ ! -d .git ] && command -v git >/dev/null; then git init -q . && git add -A && git -c user.name=homologacao -c user.email=homologacao@local commit -qm "pacote de implantacao (base local para a varredura de segredos)" && echo "repositório local criado (apenas neste diretório)"; fi
step "1. Integridade do pacote (SHA-256)"; chk sha256sum -c MANIFEST.sha256 --quiet
step "2. Node >= 22.13"; chk node -e "const [a,b]=process.versions.node.split('.').map(Number); process.exit(a>22||(a===22&&b>=13)?0:1)"
step "3. Varredura de segredos"; chk node scripts/scan-secrets.mjs
step "4. Validação estática do deploy"; chk node scripts/validate-deploy.mjs
step "5. Suíte de testes (inclui jornada integrada B4-10)"; chk npm test
step "6. Registro de navegação e matrizes regeneráveis"; chk node scripts/audit-b4.mjs
if [ "${1:-}" != "--offline" ]; then
  step "7. Itens que dependem do servidor/autorização (informativo)"
  command -v docker >/dev/null && echo "docker presente" || echo "BLOQUEADO: docker ausente neste host"
  echo "BLOQUEADO até autorização do proprietário: S3, GitHub, Drive, Ollama real, OpenRouter, DNS/TLS, publicação (Q50 NO-GO)"
fi
echo; [ $FAIL -eq 0 ] && echo "HOMOLOGAÇÃO OFFLINE: todos os passos automáticos passaram (não substitui a homologação no servidor real)" || echo "HOMOLOGAÇÃO: há falhas acima"
exit $FAIL

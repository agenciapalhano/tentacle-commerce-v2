#!/usr/bin/env bash
# Auto Deploy do TDC (TDC-CAP-05-11): UM comando no servidor. Preflight -> build -> subir -> conferir saude -> reverter sozinho se falhar.
# Uso:   deploy/install.sh <sandbox|testing|staging> <subdominio.autorizado> [--check] [--rollback]
#   --check     so valida (nao altera nada)
#   --rollback  volta a imagem anterior
# NAO altera DNS, nao publica nada alem do que o Traefik ja serve para o subdominio informado, nao grava segredos.
set -euo pipefail
cd "$(dirname "$0")/.."

ENVNAME="${1:-}"; HOST="${2:-}"; MODE="deploy"
for a in "${@:3}"; do case "$a" in --check) MODE="check";; --rollback) MODE="rollback";; *) echo "opcao desconhecida: $a" >&2; exit 2;; esac; done
fail() { echo "FALHOU: $*" >&2; exit 1; }
ok()   { echo "ok: $*"; }

# ---- 1. validacao de entrada (nao depende de Docker) ----
case "$ENVNAME" in sandbox|testing|staging) ;; *) fail "ambiente deve ser sandbox, testing ou staging";; esac
[[ "$HOST" =~ ^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$ ]] || fail "informe um SUBDOMINIO (ex.: sandbox.seudominio.com); recebido: '$HOST'"
[[ "$HOST" =~ ^[0-9.]+$ ]] && fail "IP nao e aceito: use o subdominio autorizado"
ENVFILE="deploy/env/${ENVNAME}.env"
[ -f "$ENVFILE" ] || fail "falta $ENVFILE (copie ${ENVFILE}.example e preencha FORA do Git)"
grep -Eq '^TDC_VAULT_KEY=.{43,}$' "$ENVFILE" || fail "TDC_VAULT_KEY ausente ou curta em $ENVFILE (gere com: node src/cli.js vault:key)"
if git ls-files --error-unmatch "$ENVFILE" >/dev/null 2>&1; then fail "$ENVFILE esta versionado no Git: remova-o do indice"; fi
ok "entrada validada (${ENVNAME} -> ${HOST})"

# ---- 2. preflight do servidor ----
command -v docker >/dev/null || fail "docker nao encontrado"
docker compose version >/dev/null 2>&1 || fail "docker compose nao encontrado"
NET="${TRAEFIK_NETWORK:-traefik}"
docker network inspect "$NET" >/dev/null 2>&1 || fail "rede '$NET' do Traefik nao existe (defina TRAEFIK_NETWORK)"
FREE_KB=$(df -Pk . | awk 'NR==2{print $4}'); [ "${FREE_KB:-0}" -gt 2000000 ] || fail "menos de 2 GB livres em disco"
ok "docker, compose, rede ${NET} e disco"
export TDC_ENV="$ENVNAME" TDC_HOST="$HOST"
COMPOSE=(docker compose -f deploy/docker-compose.yml)
"${COMPOSE[@]}" config -q || fail "docker-compose.yml invalido para este ambiente"
ok "compose valido"
[ "$MODE" = "check" ] && { echo "PREFLIGHT COMPLETO: nada foi alterado."; exit 0; }

IMG="tdc:${ENVNAME}"
health() { for _ in $(seq 1 30); do "${COMPOSE[@]}" exec -T web node -e "fetch('http://127.0.0.1:8787/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1 && return 0; sleep 2; done; return 1; }
revert() {
  docker image inspect "${IMG}-previous" >/dev/null 2>&1 || fail "nao ha imagem anterior para reverter"
  docker tag "${IMG}-previous" "$IMG"; "${COMPOSE[@]}" up -d --no-build; health || fail "a versao anterior tambem nao ficou saudavel: intervencao manual"
  echo "REVERTIDO para a versao anterior."
}
if [ "$MODE" = "rollback" ]; then revert; exit 0; fi

# ---- 3. build e subida; a imagem atual vira 'previous' antes de ser substituida ----
if docker image inspect "$IMG" >/dev/null 2>&1; then docker tag "$IMG" "${IMG}-previous"; ok "imagem atual guardada como ${IMG}-previous"; fi
"${COMPOSE[@]}" up -d --build
if health; then echo "NO AR e saudavel: https://${HOST} (confira o DNS apontando para este servidor)"; else echo "nao ficou saudavel; revertendo..." >&2; revert || true; exit 1; fi

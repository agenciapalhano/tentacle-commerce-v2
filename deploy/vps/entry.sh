#!/bin/sh
# Gera a chave do cofre UMA vez, no volume de dados (modo 0600, fora da pasta de backups); nunca é impressa.
set -e
mkdir -p /data/secret
if [ ! -s /data/secret/vault.key ]; then umask 077; node /app/src/cli.js vault:key > /data/secret/vault.key; fi
TDC_VAULT_KEY="$(cat /data/secret/vault.key)"; export TDC_VAULT_KEY
exec "$@"

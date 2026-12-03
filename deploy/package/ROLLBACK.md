# Plano de rollback

1. **Aplicação**: `deploy/install.sh <ambiente> <host> --rollback` volta à imagem anterior (o instalador também reverte sozinho se a verificação de saúde falhar).
2. **Release de app em ambiente**: `POST /api/projects/<id>/runtime/<ambiente>/rollback` reativa a release anterior (releases são imutáveis).
3. **Versão de código**: `POST /api/projects/<id>/versions/rollback` (MFA) restaura o commit anterior preservando histórico.
4. **Dados**: restaurar o último backup verificado (ver OPERACAO-RECUPERACAO.md). O esquema do banco é idempotente (`CREATE ... IF NOT EXISTS`, sem remoção de colunas): voltar à versão anterior do código sobre o mesmo banco é seguro; colunas/tabelas novas são ignoradas.
5. **Política de segurança aplicada que bloqueou algo**: liberar com `POST /api/security/policies/<chave>/enforce {"on": false}` (owner/approver, MFA).
6. **Critério para reverter**: healthcheck falhando, `GET /api/infra/health` degradado, ou negativa de integridade (`INTEGRITY`) em distribuição/backup.

# Inicialização e recuperação

**Subida**: `node src/cli.js serve` (ou os serviços web/worker/backup do Compose). Na subida o servidor reconcilia sozinho: runtimes de apps, comandos de Cloud Terminal e missões de IA que estavam em andamento viram "interrompido"; tarefas e leases voltam do banco. Healthcheck: `GET /healthz`.

**Backup**: a cada 6 h (serviço `backup`, 14 últimos). Manual: `POST /api/custody/backups` (owner, MFA); verificar: `GET /api/custody/backups/<nome>/verify`; provar restauração em área isolada: `POST .../restore-check`. Réplica opcional no S3 do proprietário via conector (replicar → verificar SHA-256).

**Restauração**: `node src/cli.js restore <backup> <destino-vazio>` num diretório novo; conferir contagens; só então trocar o volume. Depois, com MFA, reconciliar os jobs (`POST /api/admin/reconcile`).

**Reinício após falha**: `restart: unless-stopped`; nada é perdido além do comando em voo, que é marcado como interrompido (não reexecutado automaticamente).

**Observabilidade**: coletor grava métricas a cada 30 s; alertas por regra; `GET /api/infra/prometheus` (autenticado) para scrape.

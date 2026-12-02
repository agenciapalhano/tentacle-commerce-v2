# Implantação privada (preparada, NÃO aplicada)

**Estado:** nada disto foi executado em servidor. Não há Docker neste ambiente de desenvolvimento; o que foi provado está em `test/worker-process.test.js` (recuperação com processos reais) e `test/deploy.test.js` (validação **estática**). O comportamento real dos contêineres (reinício automático, TLS, Traefik) continua **PENDENTE** de prova no servidor.

## Infraestrutura identificada (somente leitura)
VPS Hostinger **KVM 4** (4 vCPU, 16 GB, 200 GB), Ubuntu 24.04 **com Docker e Traefik**, em execução. **Nenhum domínio autorizado**: só há um domínio gratuito em `pending_setup`.

## O que depende de AUTORIZAÇÃO do proprietário (não feito)
1. Escolher o domínio/subdomínio de uso (por exemplo `sandbox.<dominio>`, `testing.<dominio>`, `staging.<dominio>`).
2. Criar o registro DNS `A` do subdomínio para o IP do VPS (alteração externa de DNS).
3. Acesso administrativo (SSH) ao VPS para rodar os comandos abaixo.

## Verificar no VPS antes de aplicar (suposições NÃO verificadas)
- Nome da rede Docker do Traefik (padrão assumido: `traefik`) e do *cert resolver* (padrão assumido: `letsencrypt`): ajuste `TRAEFIK_NETWORK` e `TRAEFIK_CERT_RESOLVER`.
- Versão do Traefik e entrypoint `websecure`.

## Aplicar (um ambiente por vez)
```
cp deploy/env/sandbox.env.example deploy/env/sandbox.env   # preencher no servidor; fora do Git
TDC_ENV=sandbox TDC_HOST=sandbox.<dominio> docker compose -f deploy/docker-compose.yml up -d --build
docker compose -p tdc-sandbox exec web node src/cli.js grant --org org-local --projects PRJ-LOCAL   # ato do operador
docker compose -p tdc-sandbox exec web node src/cli.js user:add --id <usuario> --roles owner --projects PRJ-LOCAL
```
Repetir com `testing` e `staging` (projetos Compose, volumes e hosts separados).

## Recuperação
- `restart: unless-stopped` em web, worker e backup; healthcheck em `/healthz`; tarefas e leases ficam no banco (`/data/pilot.db`).
- Backup a cada 6 h em `/data/backups/<epoch>` (14 últimos, retenção feita pelo CLI). Restauração em ambiente isolado: `node src/cli.js restore <backup> <destino-vazio>`; depois o administrador (com MFA) reconcilia os jobs.

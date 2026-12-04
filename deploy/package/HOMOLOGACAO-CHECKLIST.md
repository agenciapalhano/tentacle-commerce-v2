# Pacote de implantação — Tentacle Full Commerce V01 (preparado, NÃO aplicado)

**Nada aqui foi executado em servidor. Sem publicação pública, sem alteração de DNS, sem custo adicional. Q50 NO-GO comercial mantido.**

## 1. Requisitos
| Item | Valor |
|---|---|
| Runtime | Node.js >= 22.13 (usa `node:sqlite`, `node:test`) |
| Dependências npm | **nenhuma** (`dependencies: {}`); navegador de teste: Playwright/Chromium só para verificação, não para execução |
| Banco | SQLite em `$TDC_PILOT_HOME/pilot.db` (arquivo único) |
| Armazenamento | volume `/data` (banco, `backups/`, mídia local); espaço sugerido >= 5 GB para homologação |
| Servidor existente | VPS KVM 4 com Docker e Traefik (identificado somente em leitura) |

## 2. Variáveis de ambiente (sem segredos no Git)
`TDC_ENV` (sandbox/testing/staging) · `TDC_PILOT_HOME` · `PORT` · `TDC_BIND` · `TDC_HTTPS` · `TDC_ALLOWED_ORIGINS` · `TDC_VAULT_KEY` (obrigatória, preenchida no servidor) · `TDC_BUILD_ID`. Modelos em `deploy/env/*.env.example`. Variáveis de provedores externos (PSP, transportadora, CJ, e-mail, IA) **não são definidas**: os conectores permanecem `blocked_no_credentials` até autorização.

## 3. Migrações de banco
Esquema idempotente e aditivo (`CREATE TABLE IF NOT EXISTS`) aplicado na abertura (`src/db.js`, `src/schema*.js`, incluindo temas `SCHEMA5N`, migração `SCHEMA5O`, convites `SCHEMA5P`). Sem remoção/renomeação. Ver `MIGRACOES.md`.

## 4. Empacotamento e provisionamento
`deploy/Dockerfile`, `deploy/docker-compose.yml`, `deploy/install.sh <sandbox|testing|staging> <subdominio>` (recusa IP, ambiente inválido, env ausente). Provisionamento de organização: `node src/cli.js operator:provision` (ato do operador).

## 5. Health checks e logs
`GET /healthz` (compose healthcheck), `GET /api/infra/data` (integridade do banco), logs estruturados sem segredos, auditoria em `audit_events`.

## 6. Backup e rollback
Backup: `node src/cli.js backup <destino> --keep 14` (manifesto SHA-256; teste `[BKP-01]` prova que lojas, produtos, temas, migrações e convites sobrevivem à restauração, sessões são revogadas e adulteração é recusada). Restauração: `node src/cli.js restore <backup> <destino-vazio>`. Rollback de versão: `ROLLBACK.md`. Rollback de tema: `POST /api/stores/:sid/theme-engine/rollback`. Rollback de migração de loja: `POST .../migration/runs/:id/rollback`.

## 7. Checklist de homologação (a executar por humano, após autorização)
- [ ] Proprietário autoriza subdomínio de teste e o registro DNS (não feito).
- [ ] Acesso SSH ao VPS concedido (não feito).
- [ ] Verificar nome da rede e do cert resolver do Traefik.
- [ ] `install.sh sandbox <subdominio>`; `/healthz` = 200.
- [ ] Criar organização com `operator:provision`; login com MFA.
- [ ] Instalar tema da biblioteca, editar, salvar, aprovar (outro usuário), publicar e reverter.
- [ ] Importar pacote de migração em `dry-run`, depois `import` com confirmação; conferir slugs, ALT, canonical, JSON-LD, sitemap e 301.
- [ ] Executar backup + restauração em destino isolado; conferir `integrity_check`.
- [ ] Revisão visual humana das 20 variações de tema.
- [ ] Revisar com o proprietário as decisões pendentes (preços, taxas, comissões, regra de indicação, PSP, transportadoras, modelo de IA, domínio).
- [ ] Somente então, avaliar remover o NO-GO Q50 — decisão exclusiva do proprietário.

## 8. Fora do alcance desta etapa (não executado)
Publicação pública, DNS produtivo, cobranças reais, envio real de mensagens, integrações reais, contratação de serviços.

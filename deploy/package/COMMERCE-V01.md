# Pacote de implantação privada — Tentacle Full Commerce V01 (complemento)

**Não aplicado em nenhum servidor. Não publicar. DNS produtivo intocado. Q50 NO-GO comercial mantido.** Este documento complementa `INSTALACAO.md`, `MIGRACOES.md`, `ROLLBACK.md`, `SEGURANCA.md`, `OPERACAO-RECUPERACAO.md` e `HOMOLOGACAO-CHECKLIST.md` (todos neste pacote) com o que mudou no Commerce V01.

## 1. Dependências
- Node >= 22.13 (usa `node:sqlite` e `node:test`). **Zero dependências npm** (`dependencies` vazio) — nada a instalar além do runtime; imagem em `deploy/Dockerfile`.
- Sem Redis, sem filas externas, sem serviço de e-mail/PSP/transportadora: tudo externo é simulado ou bloqueado (ver `docs/commerce-v01/INTEGRACOES.md`).
- Verificação visual (opcional, só em homologação): Chromium + Playwright global (`NODE_PATH=$(npm root -g) node scripts/browser-*-check.mjs`).

## 2. Banco de dados
- SQLite único `pilot.db` em `$TDC_PILOT_HOME` (padrão `.tdc-pilot`); volume dedicado no Compose.
- Migração **automática e idempotente** na abertura (`CREATE TABLE IF NOT EXISTS`; `src/db.js`, `src/schema5.js`): nenhuma coluna removida; tabelas novas desta rodada (checkout digital/parcelas, geografia de eventos, importação de avaliações, biblioteca Master de temas, relatórios salvos, acesso à vitrine, campanhas push, OAuth, links de carrinho, apps fixados). Reaplicar não altera dados.
- Integridade: `PRAGMA integrity_check` e `foreign_key_check` executados na restauração (BKP-01).

## 3. Configuração (variáveis de ambiente; nenhum segredo no pacote)
| Variável | Uso |
|---|---|
| `PORT`, `TDC_BIND` | porta e interface (padrão loopback; expor só atrás do proxy) |
| `TDC_PILOT_HOME` | diretório de dados (banco, backups, ledger de revogações) |
| `TDC_VAULT_KEY` | chave-mestra do cofre (`node src/cli.js vault:key`; guardar **fora** do servidor de código; perdê-la torna os segredos ilegíveis) |
| `TDC_ALLOWED_ORIGINS`, `TDC_HTTPS` | origens permitidas e modo HTTPS |
| `TDC_ENV`, `TDC_BUILD_ID`, `TDC_COMMIT` | identificação do ambiente/versão |
| `OPENROUTER_API_KEY`, `TDC_OPENROUTER_MODEL`, `OLLAMA_URL` | **opcionais**; sem modelo autorizado a IA permanece indisponível (sem resposta simulada) |
Primeiro acesso do operador: `node src/cli.js operator:provision --id <org> --name <nome> --owner <usuario> --confirm` (senha temporária e TOTP exibidos uma vez).

## 4. Armazenamento
- Somente o arquivo SQLite e backups em disco. **A plataforma não armazena arquivos binários**: produtos digitais usam URL de arquivo hospedado pelo lojista (guarda hash/tamanho/URL); imagens são URLs https. Sem bucket/S3 nesta versão. Recomenda-se disco com margem 3× o tamanho do banco para backups.

## 5. Segurança (resumo; detalhes em `SEGURANCA.md`)
CSP restritiva e sem `innerHTML` no painel; MFA TOTP; isolamento por organização/loja (cruzado = 404, sem permissão = 403); ações sensíveis exigem motivo + MFA (Master); rate limit nas rotas públicas; webhooks HMAC e anti-SSRF; vitrine com senha (scrypt, bloqueio por tentativas); tokens OAuth de 1 h com escopos não administrativos; segredos nunca devolvidos; varredura `scripts/scan-secrets.mjs`; `scripts/validate-deploy.mjs` valida o pacote.

## 6. Backup, restauração e rollback
- Backup: `node src/cli.js backup [pasta] [--keep N]` (manifesto + SHA-256). Restauração isolada: `node src/cli.js restore <backup> <destino-vazio>` — recusa destino não vazio, recusa adulteração antes de tocar o destino, revoga todas as sessões e marca reconciliação humana pendente (BKP-01, JRN-01).
- Rollback de versão: reimplantar a imagem anterior (`ROLLBACK.md`); como as migrações só adicionam, a versão anterior abre o mesmo banco. Rollback de dados: restaurar o backup anterior em diretório novo e trocar o volume.
- Rollback de tema: reversão para a versão anterior publicada (THM-06). Migração de loja: "desfazer" por execução (MIG-01).

## 7. Roteiro de homologação (executa no servidor privado, sem publicar)
1. `bash homologar.sh --offline` (testes, validação de deploy, varredura de segredos). 2. `npm test` (suíte completa incl. BKP-01 e JRN-01). 3. `node scripts/smoke.mjs`. 4. Scripts Chromium `scripts/browser-*-check.mjs` (12 scripts, incl. `browser-final-check.mjs` e `browser-plans-check.mjs`; 482 verificações). 5. Revisão humana visual das 20 variações de tema e dos fluxos (itens "não homologado" da matriz). 6. Registrar evidências em `docs/commerce-v01/evidencias/`.

## 8. O que este pacote NÃO faz
Não contrata, não ativa integrações reais, não cobra, não envia mensagens, não altera DNS, não publica e não migra para a `main`. Pendências: `docs/commerce-v01/BLOQUEIOS-E-DECISOES.md`; integrações: `docs/commerce-v01/INTEGRACOES.md`.


## Atualização — continuidade integral
Novas tabelas idempotentes (`SCHEMA5R`, executado em `src/db.js`): store_pay_messages, credential_hints, account_recovery, dashboard_prefs, store_seat_grants, store_modalities. Novas rotas: `support/*`, `/api/me/password`, `/api/public/account/{login-help,recover}`, `dashboard`, `seats`, `modalities`, `migration/{manifest,loss-report}`, `POST /api/master/stores/:sid/seats`. Novo estático: `loja-ext3.js`. Testes: 357/357. Classificação: `matriz/CLASSIFICACAO-FINAL.md` (homologado 0; Q50 NO-GO). Zero dependências; sem mudança de infraestrutura.

## Correção crítica de planos/assinaturas (04/12/2026)
Novas tabelas aditivas (`SCHEMA5S`, em `src/db.js`): store_subscriptions, plan_requests, plan_changes, commercial_grants, billing_events; colunas `stores.realm` e `stores.limit_overrides`. Nova rota pública de eventos de pagamento (423 sem segredo; segredos só por nome de variável `TENTACLE_BILLING_SECRET_<ORIGEM>`). Novo estático `/loja-ext4.js`. Testes: 369; Chromium: 482 (12 scripts, incl. `browser-plans-check.mjs`). Cobrança real continua bloqueada; Q50 NO-GO.

## Adendo — fechamento funcional
Esquemas novos em `src/schema6.js` (aditivos). Extensão de navegador em `extension/` (carregar descompactada; só uso autorizado). Segredos de recorrência: `TENTACLE_RECURRING_SECRET_<FONTE>`. Nenhuma operação externa é executada sem credencial e autorização do proprietário.

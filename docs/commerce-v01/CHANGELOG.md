# Changelog Commerce V01 (R01) — privado, Q50 NO-GO

## Bloco 1 — Baseline + Ciclo de vida do pedido (PED-03)
- fix(deploy): imagem base fixada `node:22.23-slim` (DEP-01 do baseline passou de FAIL para PASS).
- feat: `src/orderflow.js` — 10 estados (aguardando pagamento, em análise, aprovado, separação, faturado, transporte, entregue, cancelado, reembolsado, recusado); máquina de estados no servidor; análise só pelo gateway; transporte só por rastreio; observação obrigatória nas mudanças manuais; linha do tempo; notas; rastreio individual com histórico e promoção; busca/filtros/paginação/contagens; cancelar/reembolsar com MFA, reposição de estoque idempotente e notificação apenas ENFILEIRADA (nenhum envio real). "Reembolsado" manual não estorna dinheiro (registrado).
- Migração aditiva (tabelas `order_lifecycle`, `order_timeline`, `order_tracking`); `orders.status` legado preservado; estado efetivo derivado (nunca obsoleto).
- API: GET /api/stores/:id/orders?state&q&from&to&limit&offset, GET .../orders/states, GET .../orders/:oid, POST .../orders/:oid/{state,review,tracking,notes}.
- Testes: ORD-01..04 (+4). Suíte: 294/294 PASS (`npm test`, Node 22.23.5, fixture local sintética, sem rede).
- Rollback: reverter o commit; tabelas novas são aditivas e inertes.
- Status dos requisitos: PED-03 IMPLEMENTADO-NÃO-HOMOLOGADO (PSP real e e-mail real não conectados).

## Bloco 02 — Multiloja, RBAC e isolamento (ACC-01, ACC-06, ACC-08, ADM-01..04/16, NUV-026/030/032)
- feat: `src/tenancy.js` — autorização única por loja (`loadStore`), 23 permissões, perfis embutidos (admin/gerente/catálogo/suporte/funcionário) e personalizados, vínculo `store_members` (ativo/suspenso/revogado), organizações "strict" exigem vínculo; organizações legadas mantêm papéis org-wide (compatibilidade com os 294 testes). Fora da organização/sem vínculo = 404; sem permissão = 403.
- feat: convites de funcionário (uso único, TTL 10 min, só o hash do token é guardado, token exibido uma vez, aceite público com política de senha + TOTP); suspensão/reativação/remoção de usuário e de vínculo, revogação imediata de sessão.
- feat: configuração independente por loja (versionada com `ifVersion`, CPF/CNPJ validados), edição de loja, limite de lojas por organização (`store_limit`), onboarding de 7 etapas ordenadas (confirmar = provisionamento privado, nunca publica).
- feat: `src/master.js` — organização operadora, 17 seções ADM com status honesto, visão geral, organizações (criar com senha temporária+TOTP exibidos uma vez, suspender/reativar com motivo e MFA), limite de lojas, catálogo global de lojas, bloqueio de loja, equipe global, busca de auditoria com filtros.
- feat: painel `/loja` (lojista + Master) em `src/web/loja.{html,css,js}`: seletor de loja no cabeçalho, menu de referência com identidade Tentacle, dashboard, produtos, pedidos (detalhe/estado/rastreio/notas), configurações, onboarding, funcionários/convites, telas Master; itens sem implementação aparecem como PLANEJADO com id do requisito, sem dados falsos.
- Isolamento aplicado em catálogo, estoque, pedidos, checkout, apps, temas/PDP/arquivos e configurações; clientes/pagamentos/fretes herdam o padrão quando seus módulos forem criados (hoje negam funcionário por padrão).
- Migração aditiva (`org_profile`, `store_state`, `store_members`, `store_profiles`, `staff_invites`, `store_settings`, `store_onboarding`).
- Testes: TEN-01..07 (+7) → 301/301 PASS. Chromium (privado, local): security 54, nav 20, tree 30, workspace 45, b2 44, b3 119, b4 35, loja 27 — todos PASS. Scripts antigos de navegação/segurança corrigidos (seletores obsoletos).
- Matriz: `docs/commerce-v01/matriz/MATRIZ-RASTREABILIDADE.{md,json}` (163 itens: 50 Q, 35 NUV, 17 ADM, 61 artigos), gerada e validada por `node scripts/traceability.mjs` (testes citados precisam existir; nenhum item HOMOLOGADO-PRIVADO).
- Rollback: reverter os commits do bloco; tabelas novas são aditivas. Nada foi publicado, cobrado, contratado ou enviado.
- Lacunas conhecidas: sem CLI para criar a organização operadora (função `registerOperatorOrg`); ADM-05..07/09/12..15/17 ausentes; clientes/pagamentos/fretes sem isolamento por loja até seus módulos existirem.

## Continuidade integral (ordem de 04/12/2026) — módulos comerciais, Drop, Kraken e Operadora
- Estruturais: CLI `operator:provision` (segredo exibido uma vez, recusa 2ª operadora sem `--allow-additional`, auditado; teste TEN-06); isolamento por organização/loja em clientes, fretes e pagamentos (404 entre organizações, 403 sem permissão); allowlist pública de `loja.{html,css,js}` verificada (SEC-01/02 mantidos, sem enfraquecer testes).
- Comercial (`src/mod/*`, migrações aditivas em `src/schema5.js`): clientes, fretes/fulfillment/rastreio em massa, catálogo (categorias, coleções, mídia, SEO, tags, CSV, edição em massa, digitais — só metadados), promoções/bump/upsell/downsell/brindes integrados ao checkout, configuração de pagamentos (contingência, high-ticket, conciliação, webhooks HMAC simulados), vitrine privada (páginas, menus, contato, consulta de pedido), comunicação (templates, jornadas, recuperação, push — envio simulado), analytics (pixels só config, atribuição, funil, Live View, feeds), chaves de API + OpenAPI, conectores ERP/apps (fixture local; reais `blocked_*`).
- Tentacle Drop: fornecedor `cj_fixture` (catálogo sintético) e `cj_live` bloqueado; importação idempotente em rascunho, margens, aprovação por pessoa diferente, encaminhamento simulado, rastreio, conciliação; nenhum pagamento a fornecedor.
- Kraken (KRA-01..10, backend): catálogo de ferramentas tipadas (JSON Schema, leitura/escrita/bloqueada), descritor MCP interno, propostas com prévia → confirmação explícita → execução idempotente → auditoria, conversas privadas com retenção configurável, adaptador de modelo injetável (sem modelo: `model_unavailable`, nada inventado), governança da operadora (ADM-14). Sem UI de chat (personalização posterior).
- Operadora: ADM-05/06/07/09/12/13/14/15/17 (planos com preço só após decisão registrada, faturamento SIMULADO, dunning/suspensão/reativação, suporte, avisos simulados, biblioteca de checkout, domínios/DNS/SSL simulados, privacidade).
- Testes novos: CUS, SHP, CAT, PRM, PAY, SIT, COM-06, ANA-03, API-01, DRP-01, KRA-10, ADM-05, ADM-12, INT-02, TEN-06.
- Matriz: 163 itens preservados com status atualizados em `status.txt`; complementar NAV-01..29/KRA-01..10 em `matriz/RASTREABILIDADE-COMPLEMENTAR.md` (sem duplicar ids). Nenhum item HOMOLOGADO-PRIVADO.
- Nota de escopo (Caderno 04/12): Commerce Studio/R07/GrapesJS não são obrigações deste projeto; código histórico preservado, nada removido.
- Rollback: reverter commits; tabelas novas aditivas. Nada publicado, cobrado, contratado, enviado ou alterado em DNS; Q50 NO-GO mantido.

## Ordem Mestra — desenvolvimento integral e finalização (bloco 5)
- Motor Liquid-subset próprio (`src/liquid.js`), biblioteca 4 famílias × 5 variações, editor por seções, versões/diff/restauração/aprovação/publicação/rollback, prévia por token, SSR da vitrine privada (JSON-LD, canonical, noindex). Ver `THEME-ENGINE.md`.
- Kraken KRA-07 (ferramentas de tema; publicar bloqueada).
- Migração de loja `tentacle-migration/1` (dry-run, importação idempotente, rollback, 301, ALT/SEO/hierarquia).
- Convide e ganhe (mecanismo; sem bônus sem regra do proprietário).
- Interfaces funcionais aditivas (`src/web/loja-ext.js`): Temas/editor, Kraken, Clientes, Convide e Ganhe, Migração de loja. Sem redesign.
- Maturidade de conectores em 5 níveis (catálogo); teste BKP-01 de backup/restauração do comércio; checklist de implantação.
- Testes: `npm test` 325/325 (+ BKP-01). Chromium: 8 scripts anteriores sem regressão + `browser-themes-check.mjs` 32/32 **novas** verificações (não reaproveitam a contagem anterior).

## Conclusão das pendências integrais (04/12/2026)
- Checkout digital sem frete + licença + download temporário (DIG-01); parcelamento (sem juros/Price) e desconto Pix consistentes (PAY-02); alerta de Pix pendente (PG-04); limites de carrinho e consumo do plano com alertas 70/85/95/100 (PRF-02, USG-01).
- Live View com geografia por UF (prefixo de CEP) e modo TV (ANA-04); importação de avaliações reais com atestado/dry-run/desfazer e compra verificada (REV-01); relatórios com filtros/colunas/salvos/CSV/JSON (RPT-01).
- Master: biblioteca de temas, integrações e apps (TML-01); campanhas push simuladas, apps fixados e OAuth2 PKCE (NTF-01); Kraken: auditoria de imagens e ALT em lote (KRA-05); links de carrinho (LNK-01); correção de e-mail do pedido (ORD-05); verificação Google e imagem SEO (SIT-02); proteção da vitrine por senha.
- Interface: `src/web/loja-ext2.js` (sem redesenho; componentes existentes). Chromium: `scripts/browser-pending-check.mjs` (23 verificações).
- Documentação: `LIQUID-SUBSET.md`, `INTEGRACOES.md`, `BLOQUEIOS-E-DECISOES.md`, matriz `AUDITORIA-INDIVIDUAL.{md,json}`, pacote `deploy/package/COMMERCE-V01.md`. Jornada integrada JRN-01. Suíte: 340/340.

## Continuidade integral (04/12/2026)
- Kraken: backend (2c35cd2) + widget funcional (`loja-ext3.js`), prévia antes/depois de propostas.
- Checkout: editor CHK-02 com modelo digital, frete/pagamento/botão/pós-pagamento; cota de pedidos/mês no confirm.
- Suporte (`support.js`): transações, mensagens de pagamento, credenciais mascaradas, redação, troca de senha, recuperação por código.
- Migração: manifesto e relatório de perdas (`migration2.js`). Dashboard (`dashboard.js`). Assentos (`seats.js`). Modalidades (`modalities.js`).
- Cotas: usuários (Q31), produtos (Q32), gateways/transportadoras externos (Q22/Q23), pedidos (Q33).
- Schema: `SCHEMA5R` (store_pay_messages, credential_hints, account_recovery, dashboard_prefs, store_seat_grants, store_modalities).
- Docs: `PROPOSTA-Q44-Q49.md`, `matriz/CLASSIFICACAO-FINAL`. Testes: 357; Chromium: 463 (11 scripts, incl. `browser-final-check.mjs`) — vide correção crítica abaixo (369 testes, 482 Chromium).

## Correção crítica de segurança comercial (04/12/2026) — atribuição indevida de planos
- Vulnerabilidade: `POST /api/stores/:sid/plan` (e `POST /api/stores {plan}`) permitia ao proprietário atribuir/elevar o próprio plano; `POST /api/stores {master:true}` permitia a um lojista criar projeto Master sem limites. **Corrigido**: `setStorePlan` sempre nega (403 `PLAN_CHANGE_REQUIRES_MASTER`, auditado); criação de loja só nasce Gratuita (403 `PLAN_NOT_SELF_ASSIGNABLE`); `master:true` só na organização operadora (403 `MASTER_STORE_OPERATOR_ONLY`); UI do estúdio sem seleção de plano.
- Motor de assinaturas (`src/subscription-core.js`, `src/mod/subscriptions.js`, tabelas aditivas `store_subscriptions`, `plan_requests`, `plan_changes`, `commercial_grants`, `billing_events`): estados gratuito, aguardando pagamento, ativo, demonstração, pagamento pendente, suspenso, cancelado, expirado; `stores.plan` é o plano EFETIVO, escrito só pelo motor; versão otimista contra concorrência; expiração automática.
- Lojista: consulta plano, compara os seis planos, solicita upgrade/downgrade (idempotente, uma solicitação aberta), vê limites/consumo e solicitações. Solicitar não ativa.
- Master (operadora + `master.admin` + MFA recente): atribuir plano, demonstração, concessões promocionais/limites/exceções (justificativa, validade ≤ 1 ano, revogação), suspender/reativar, decidir/autorizar solicitações, histórico completo.
- Pagamento: eventos autenticados (HMAC, janela de 5 min, idempotência por origem+evento, preço aprovado, valor conferido); sem segredo/gateway: 423 `BILLING_BLOCKED`. Nenhum pagamento simulado como real.
- Separação `realm` test/demo/production: demonstração nunca vale em produção comercial; sem Corporate como atalho.
- Revisão complementar (item 08): achados 1–3 acima corrigidos; `/api/master/*`, `setOrgLimit`, assentos, preços de planos e faturas verificados sem falha equivalente.
- Cotas no servidor: usuários, produtos, pedidos, gateways, transportadoras, créditos de IA, apps/integrações (por capacidade); exceções do Master via `limit_overrides`. Armazenamento em MB não medido; locais de estoque/PDV/sellers sem funcionalidade a limitar (documentado).
- Interface: `src/web/loja-ext4.js` (Planos e Taxas do lojista; "Assinaturas e exceções" do Master), sem redesenho.
- Testes: SUB-01..12 (+12). Suíte: **369/369**. Chromium: **482/482** (12 scripts, incl. `browser-plans-check.mjs` 19). Varredura de segredos da árvore e do histórico: sem indícios.
- Rollback: reverter o commit; tabelas/colunas (`realm`, `limit_overrides`) são aditivas. Q50 NO-GO mantido; nada publicado, cobrado ou enviado.

## Fechamento funcional (04/12/2026) — Q44, Q49, Q34, Q10, Q26, Q28, LOJ-10/11, NUV-003, conectores, 17 fontes
- feat(Q44): estoque avançado (`src/stock-core.js`, `mod/stockpro.js`, `mod/wms.js`): locais, saldo por local, transferências (expedir/receber), lotes e validade (FEFO), fornecedores, reposição, pedidos de compra (sem envio real) e WMS (bins, endereçamento, ondas, picking, contagens). `variants.stock` continua sendo o total vendável. Testes STK-01..07.
- feat(Q49): digitais com licenças/ativações/revogação, serviços e agendamentos, assinaturas do lojista (só por evento HMAC autenticado do gateway; 423 sem segredo), cursos e área de membros (`mod/q49.js`). Hospedagem de binários/vídeo permanece bloqueada. Testes DGT-01..05.
- feat(Q08): parâmetros comerciais com ciclo rascunho→aprovado (decisão registrada), 17 fontes de receita, ledger simulado e conciliação (`mod/commercial.js`). Sem valores padrão; nada ativo sem aprovação do proprietário. A 17ª fonte não consta no texto do Q08 e está marcada "a definir". Testes REV-01..03.
- feat(gate): `featuregate.js` — acesso por plano a Q49/Q26/Q28/LOJ-10/LOJ-11/NUV-003 é negado por padrão até parâmetro `features/feature_min_plan` aprovado.
- feat(Q34): armazenamento medido em bytes (ativos, código, versões de tema) e cotas oficiais aplicadas a uploads/código; vendas nunca bloqueadas; backups fora da cota. Testes STO-01..03.
- feat(Q10): demonstrações visuais autenticadas (`mod/demo.js`): loja `realm=demo`, token temporário somente leitura, sem pedidos/checkout/pagamento; trial nunca em produção. Testes DEM-01..02.
- feat(Q26/Q28): marketplace (`mod/market.js`): temas/templates e apps próprios e de terceiros, manifesto declarativo (nenhum código de terceiros executa), revisão do Master, licença, consentimento de escopos, fila de eventos sem envio. Preço/comissão só após aprovação (licença paga = `pending_payment`). Testes MKT-01..02.
- feat(LOJ-10/11): vídeos, stories e vitrines shoppable; biblioteca de 7 widgets tipados com render escapado (`mod/showcase.js`). Testes SHW-01, WDG-01.
- feat(NUV-003): extensão própria MV3 em `extension/` + importação autorizada (`mod/extimport.js`): consentimento, token temporário, staging revisável; sem rastreio automático. Teste EXT-01.
- feat(conectores): 98 provedores com contrato canônico, slots de credencial no cofre e dry-run com dados reais (`mod/connready.js`); chamada real = 423. Teste CON-01.
- feat(UI): `web/loja-ext5.js` (lojista e Master). Chromium: `scripts/browser-ext5-check.mjs` (13/13).
- Rollback: reverter o commit; as tabelas novas (schema6) são aditivas.

## Bloco R03 — Fechamento definitivo dos requisitos residuais
- feat(featuregate): matriz de planos do Caderno Mestre R03 aplicada como padrão (Q26/Q28/Q44/Q49); sobreposição pelo Master com decisão registrada; sem regra = negado.
- feat(ads): publicidade patrocinada interna (campanhas, cliques, revisão Master, rótulo "Patrocinado", ordenação) — 17ª fonte; `advertising` em parâmetros comerciais.
- feat(commercial): 17 fontes (assinatura mensal × anual/prepaga), termo de cobrança por loja (periodicidade, domínio Cloud/externo), regras Q19/Q20/Q21 (desconto exige `costMarginRef`; comissão regressiva e isentos), estorno por reembolso.
- feat(subscriptions): consentimento Q09 na solicitação de plano pago com preço aprovado.
- feat(market): venda avulsa de tema/template de terceiros sob `q26.standalone_sale`; exclusividade `minPlan`; conectores marcam marketplaces `via_hub`.
- docs: `TABELA-COMERCIAL-CONSOLIDADA.md` (propostas inativas), matriz reclassificada: 149 IN / 19 PA / 24 BL / 5 DD / 5 FORA / 0 homologado. Q50 NO-GO.

## Expansão final autorizada (04–05/12/2026) — Q40, Q45, Q46, Q47, Q48
- decisões do proprietário aplicadas: venda avulsa de temas (`q26.standalone_sale` liberado), LOJ-10 vídeos/stories e LOJ-11 widgets a partir do Plus (`loj.showcases`/`loj.widgets` = Plus); autorização obrigatória no backend mantida (featuregate).
- feat(fiscal) `mod/fiscal.js` — Central Fiscal simulada (cadastro, NCM/CFOP, regras, NF-e/NFC-e, XML/DANFE, cancelamento, correção, devolução, lote, automação, exportação contábil, multiestabelecimento, feed ERP); transmissão → 423. Testes FIS-01..04.
- feat(b2b) `mod/b2b.js` — contas, tabelas/grupos, pedido mínimo, orçamentos, catálogos exclusivos, contratos, representantes, hierarquia de aprovação, portal por token. Testes ATA-01..04.
- feat(intl) `mod/intl.js` — idiomas, moedas, mercados, preços regionais, tradução manual, destinos; países autorizados pelo Master; IA → 423. Testes INT-01..03.
- feat(pos) `mod/pos.js` — caixa, sessões, vendedores/comissão, trocas, retirada, filiais, estoque sincronizado, clientes unificados, relatórios. Testes POS-01..04.
- feat(mkp) `mod/mkp.js` — vendedores, painel por token, anúncios, comissões, split por item, frete individual, razão e repasses SIMULADOS, avaliações, disputas. Testes MKP-01..03.
- feat(UI) `web/loja-ext6.js` (cinco módulos + Master "Países autorizados") e portal `web/parceiros.html/js` (comprador B2B e vendedor). Chromium `scripts/browser-ext6-check.mjs` (11/11).
- reuso: `orders`/`order_meta` (canal), `customers`, estoque por locais (Q44), domínios Cloud, `limit_overrides`; schema aditivo `schema7.js`.
- fix: ids de campo duplicados entre formulários do painel (cada formulário tem prefixo próprio).
- matriz: 154 implementado-e-testado / 19 parcial / 24 bloqueado / 5 dependente de decisão / 0 fora do escopo / **0 homologado**. Q50 NO-GO.
- Rollback: reverter o commit; tabelas novas (schema7) são aditivas.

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

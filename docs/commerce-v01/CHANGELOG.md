# Changelog Commerce V01 (R01) — privado, Q50 NO-GO

## Bloco 1 — Baseline + Ciclo de vida do pedido (PED-03)
- fix(deploy): imagem base fixada `node:22.23-slim` (DEP-01 do baseline passou de FAIL para PASS).
- feat: `src/orderflow.js` — 10 estados (aguardando pagamento, em análise, aprovado, separação, faturado, transporte, entregue, cancelado, reembolsado, recusado); máquina de estados no servidor; análise só pelo gateway; transporte só por rastreio; observação obrigatória nas mudanças manuais; linha do tempo; notas; rastreio individual com histórico e promoção; busca/filtros/paginação/contagens; cancelar/reembolsar com MFA, reposição de estoque idempotente e notificação apenas ENFILEIRADA (nenhum envio real). "Reembolsado" manual não estorna dinheiro (registrado).
- Migração aditiva (tabelas `order_lifecycle`, `order_timeline`, `order_tracking`); `orders.status` legado preservado; estado efetivo derivado (nunca obsoleto).
- API: GET /api/stores/:id/orders?state&q&from&to&limit&offset, GET .../orders/states, GET .../orders/:oid, POST .../orders/:oid/{state,review,tracking,notes}.
- Testes: ORD-01..04 (+4). Suíte: 294/294 PASS (`npm test`, Node 22.23.5, fixture local sintética, sem rede).
- Rollback: reverter o commit; tabelas novas são aditivas e inertes.
- Status dos requisitos: PED-03 IMPLEMENTADO-NÃO-HOMOLOGADO (PSP real e e-mail real não conectados).

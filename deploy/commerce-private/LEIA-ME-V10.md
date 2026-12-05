# Tentacle Full Commerce — V10 — composição de referência
05/12/2026. Base V09 íntegra, SHA-256 39caa057d2252b4e41e308e32d46827054343db265a20b05c9b9f9e3e1efd86b. Candidata visual, sem implantação ou publicação.

## Alterações
- Dashboard agora usa GET /api/stores/:sid/dashboard?period=..., contrato NAV-01 já implementado, em vez de montar indicadores a partir de APIs genéricas. Novidades, Hoje/Ontem/Semana/Mês/Ano/Tudo, vendas pagas, sessões ativas, expedição, Pix pendente, abandonos, aprovação por meio de pagamento, faturamento horário, resumo e pedidos recentes. Sem métricas inventadas na aplicação real.
- Navegação lojista: contexto de loja na lateral; Principal, Vendas, Loja, Marketing, Sistema e centrais adicionais; clientes, pedidos, abandonos e domínios com destinos diretos. Busca, RBAC, rotas, módulos e Kraken preservados.
- Folha de estilos compartilhada: modo claro predominante, superfícies neutras, ações verdes conforme caderno, ícones vetoriais e variante escura. Paleta provisória e proporções reconstruídas; Poppins é preferência CSS, não distribuída no pacote (fallback system-ui). Preserva logotipo Tentacle existente.
- Backend não alterado. Compose atualizado apenas na identificação da versão.

## Referências e limites
Caderno: https://docs.google.com/document/d/1DODYxQWfLLRQ_gKZDRfjnUpzGVfi6q5XdEIpbJBl2pE/edit
Manual: https://docs.google.com/document/d/1vzOfuZajuggeHDDOxw-BSet_soII4f7E5udL2eWUwWg/edit
Auditoria: https://docs.google.com/document/d/1PPfK9qBa6n25q7g0y_RLZeflDYGInHgBDffUrcvx8Xo/edit
A documentação é descritiva; as capturas autenticadas originais das sessões E1–E5 não foram recuperadas. Não declarar equivalência pixel a pixel, revisão individual das 173 abas ou aprovação visual. A reprodução dos padrões documentados foi priorizada, sem copiar ativos da plataforma candidata.

## Validação e entrega
Ensaio HTTP local em banco temporário sintético: 13/13, incluindo seis períodos do dashboard, inicialização, login e arquivos estáticos. O navegador bloqueou a navegação HTTP local (ERR_BLOCKED_BY_ADMINISTRATOR); não houve homologação autenticada. PREVIA-V10.html: demonstração offline isolada, dados fictícios, sem gravação; renderizada com o código do dashboard e catálogo, demais áreas preservadas da prévia V09 e com estilo atualizado. Chromium offline: dashboard, troca de período, navegação produtos, tema escuro e viewport mobile sem page errors. As prévias não são captura da operação real. Evidências em evidencias/v10. A prévia offline não inclui todas as rotas do aplicativo.

Usar instruções privadas do LEIA-ME-V08.md com este pacote e o manifesto atualizado. Q50 NO-GO; não instalar, publicar, alterar DNS, ativar serviços, contratar ou migrar lojas sem autorização explícita. R$ 0,00 adicional.

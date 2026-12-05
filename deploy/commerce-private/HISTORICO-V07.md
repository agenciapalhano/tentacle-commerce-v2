# Tentacle Full Commerce — V07 candidata cumulativa | 05/12/2026
Base V06 (cumulativa de V03–V05), frontend original 096f0e9 e backend 141ea4f. Não instalada, não publicada, Q50 NO-GO.

## Entrega
- Gateways e política de pagamento; regiões e tarifas de entrega; cupons/promoções/brindes em rascunho com detalhe e desempenho; modelos de mensagens (edição, aprovação separada, prévia sem envio); páginas e menus (edição preserva conteúdo existente), preferências, domínios, Live View, assinatura e comparação dos planos. Preservados Dashboard, Produtos, onboarding, temas, checkouts, pedidos, clientes, App Store, Master, migração e centrais V06.
- 15 destinos principais na prévia V07, formulários dedicados onde há contrato. Alguns destinos do painel continuam no renderizador legado: não declarar 173 abas individualmente refinadas. Promoções não são ativadas pela nova interface; verificação SSL real, processamento de pagamento, comunicação, emissão fiscal e repasses continuam bloqueados.
- Duas leituras novas e isoladas (GET /site/menu e GET /site/pages/:id) para permitir editar sem apagar conteúdo. Nenhuma alteração nas regras de segurança comercial. Patch SQLite da V05 preservado.
- aplicar-v07.py: integra a camada cumulativa a uma cópia do repositório, lista estática explícita, sem mudança de CSP, backup local e verificação prévia dos assets vendor. Não instala nem publica. Necessita a base completa, incluindo src/web/vendor original. O arquivo recuperado 141ea4f não inclui vendor; tentativa de recuperar custódia 4e5f1f2 retornou 404. Não substituímos bibliotecas por stubs.

## Verificações direcionadas
- 32 chamadas diretas de handlers com dados sintéticos em SQLite isolado, incluindo duas recusas de acesso entre organizações. Não são testes HTTP de uma instalação completa. JS: node --check nos módulos. Dez telas renderizadas a partir do HTML demonstrativo em Chromium, sem exceção JS. Navegação file:// bloqueada pelo ambiente; renderização do conteúdo sintético inline, não do painel autenticado. evidencias/v07-api.json e render-v07.json. Não executada suíte geral.
- PREVIA-V07.html usa dados de ensaio, bloqueia gravações. Não representa produção, não aprova design final. Os arquivos de captura V06 estão preservados na pasta anterior.

## Aplicação privada (somente quando autorizada)
1. Restaurar a base completa e vendor original da custódia ou checkout privado do repositório. Não usar a árvore incompleta de expansão isoladamente.
2. Em uma cópia privada, executar `python3 aplicar-v07.py /copia/commerce`. O script valida patches e arquivos antes de escrever. Não executar no servidor em uso; revisar diferenças, preservar configurações e backup.
3. Validar login, rotas e fluxos de migração em ambiente isolado. Não apontar DNS, não publicar nem importar dados reais sem autorização. Q50 NO-GO.

## Referências obrigatórias preservadas
- https://docs.google.com/document/d/1DODYxQWfLLRQ_gKZDRfjnUpzGVfi6q5XdEIpbJBl2pE/edit
- https://drive.google.com/file/d/11r5gWKs_wPGpJ9jhJW3yBSl9Q5fnKKJC/view (inventário auxiliar, não modelo aprovado)
- https://docs.google.com/document/d/1LZSG1oa7ydgAkIFzyjXiVGhWhh0bL_R0QQIvVMGB0nE/edit
- https://docs.google.com/document/d/1vzOfuZajuggeHDDOxw-BSet_soII4f7E5udL2eWUwWg/edit
- https://docs.google.com/document/d/1PPfK9qBa6n25q7g0y_RLZeflDYGInHgBDffUrcvx8Xo/edit
- https://docs.google.com/document/d/1J-XU7A6PMrYLFb0VatCQiKObwwRBiewiCdGyJEidh1s/edit

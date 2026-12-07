# R10 — editor, variantes, estoque e preparação de compilação

Base R09 602174dd32466d34d91e88279fc482131a2d3275. Alterações em branch privada.

Implementados: edição parcial de dados gerais com comparação do estado anterior; detalhes de variantes (custo, código de barras, código de fabricante, dimensões); preço promocional com verificação concorrente; inclusão de SKU simples com estoque zero; gerador de combinações com preservação de SKUs; central de estoque por localização com ajuste de saldo esperado e proteção das reservas pelo backend; consultas de pagamentos, conciliação, fretes, páginas e menu. Consultas avançadas não são edição integral; ainda faltam lotes, transferências, upload de binários e demais fluxos avançados. Testes novos adicionados, não executados. JSX não compilado. Não declarar painel completo.

Node v22.16.0, npm 10.9.2; curl ao registry.npmjs.org falhou com erro 6 (DNS); cache npm sem entradas e Docker indisponível no ambiente da conversa. Preparado build-local.sh com etapas check, lock e build sem Docker, sem deploy. Não há confirmação de minutos gratuitos do GitHub Actions e nenhum workflow foi acionado. Sem acesso direto à VPS nesta sessão. Nenhum dado da loja alterado, nenhuma importação, ativação ou publicação. Q50 NO-GO.

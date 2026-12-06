# Tentacle Full Commerce — integração Nuvemshop R01
06/12/2026. Referência funcional: Nuvemshop. Nuvorafy permanece referência estrutural histórica; nenhum redesenho neste incremento.

## Implementação
Porta para Node.js 22+ do contrato de leitura de Kraken R25 (kraken25.py recuperado do Drive). Cliente independente, fixado na Admin API 2025-03; HTTPS, Bearer, User-Agent, paginação delimitada, bloqueio de redirecionamento e links externos, rejeição de dados incompletos/duplicados, preservação do JSON original, hash SHA-256. Os caminhos HTTP do Commerce são privados e exigem titular e vínculo com a loja. Nenhuma chamada automática, publicação, mudança de DNS, importação ou escrita na Nuvemshop. Nenhum campo do catálogo local modificado. A resposta é uma leitura pontual devolvida ao titular, não um snapshot persistido no servidor. Não chamar de sincronização completa.

- GET /api/stores/:sid/nuvemshop/status: diagnóstico local, sem rede e sem expor credencial.
- POST /api/stores/:sid/nuvemshop/read: body {"resource":"products","confirm":true}; recursos autorizáveis: store, products, categories, pages. Retorna JSON fonte + normalização para produtos. Os dados externos são não confiáveis; descrição HTML não deve ser renderizada sem sanitização.
- Preservação: produto, variantes, preços normal/promocional/custo, estoque nulo quando não gerenciado, dimensões, marca, tags, SEO, GTIN/barcode quando retornado, MPN, mídia, categoria, visibilidade, frete, tipo físico/digital. Ausência de campo permanece nula. Não inferir visibilidade oculta a partir de published=false.
- Configuração futura no ambiente privado por loja: COMMERCE_NUVEMSHOP_<ID_LOCAL_EM_MAIUSCULAS>_STORE_ID, _TOKEN, _ENABLED (somente true após autorização); COMMERCE_NUVEMSHOP_USER_AGENT. Nenhuma credencial no pacote. Reusar credencial do app 51717 se válida e autorizada; não pedir novo token sem necessidade. Escopos históricos read_products/read_content/write_products; não usar escrita. Credencial real não recuperada/validada.
- Limites desta R01: 100 por página, 20 páginas, 4 MB/página, 16 MB/recurso, timeout 15s/requisição; leitura incompleta recusada. 10 testes unitários com transporte simulado; não homologado em API real nem servidor. A implementação Node usa TLS padrão, não reproduz o pinning DNS customizado do Kraken; host e caminho fixos, redirects bloqueados.

## Inventário funcional para próximas instruções do proprietário
Índice oficial consultado em 06/12/2026: https://nuvemshop.dev/api/resources/2025-03.md . As 36 entradas são referências, NÃO integrações implementadas. Versão fixada por compatibilidade com R25; documentação apresenta rótulos de versão divergentes; verificar versionamento antes de migração de versão.

| Área | Recursos a avaliar |
|---|---|
| Catálogo | Produtos, variantes, imagens, categorias, kits, campos personalizados de produto/variante/categoria, tabelas de preços, metafields, locais de estoque |
| Pedidos e clientes | Pedidos, pedidos em rascunho, processamento logístico, campos personalizados de pedido/cliente, clientes |
| Checkout | Carrinhos, abandonos, checkout, Checkout SDK, cupons, descontos, regras de negócio |
| Financeiro | Cobranças, opções e provedores de pagamento, transações, contestações |
| Conteúdo e loja | Loja, páginas, blog, scripts, modelos de e-mail |
| Logística e automação | Transportadoras, webhooks |

Fontes: https://nuvemshop.dev/api/getting-started ; https://nuvemshop.dev/api/authentication ; https://nuvemshop.dev/docs-api/resources/2025-03/product ; https://nuvemshop.dev/docs-api/resources/2025-03/product-variant . Origem interna: Kraken R25, https://drive.google.com/drive/folders/1G7lkctTwUtmL8cLs9b2OzakZqCiRjIgz ; inventário Sabedoria Africana https://docs.google.com/document/d/1aizs1wff9jVfQ5go2uclsr8Qp_ZrBAW4X7k8K86qrHo/edit .

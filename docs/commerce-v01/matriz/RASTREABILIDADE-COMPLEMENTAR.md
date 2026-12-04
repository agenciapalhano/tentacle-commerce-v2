# Rastreabilidade complementar — NAV-01..29 e KRA-01..10

Rastreabilidade COMPLEMENTAR (Caderno de Navegacao 04/12/2026). Nao duplica nem altera os 163 itens: cada linha aponta para os ids existentes. Interface do painel preservada; avaliacao e do BACKEND/contrato. Nenhum item homologado.

| ID | Item | Status | Testes | Refs na matriz de 163 | Observação |
|---|---|---|---|---|---|
| NAV-01 | Dashboard | PARCIAL | ANA-03 | PED-08,LOJ-07 | metricas/funil/live via API; painel original preservado; carrossel/modal nao implementados |
| NAV-02 | Produtos | IMPLEMENTADO-NÃO-HOMOLOGADO | CAT-01 | PRO-02,PRO-06,PRO-07 | exportar/importar CSV, edicao em massa com previa, colecoes, tags; JSON/Shopify/Nuvemshop de origem ausentes |
| NAV-03 | Pedidos | IMPLEMENTADO-NÃO-HOMOLOGADO | SHP-02 | NUV-021 | rastreio individual e em massa (CSV); motor orderflow preservado |
| NAV-04 | Carrinhos Abandonados | IMPLEMENTADO-NÃO-HOMOLOGADO | COM-06 | COM-02 | varredura, recuperacao com consentimento (simulada) |
| NAV-05 | Clientes | IMPLEMENTADO-NÃO-HOMOLOGADO | CUS-01,CUS-02 | PED-05 | busca, dedup, mensagens (simuladas), CSV, apagamento |
| NAV-06 | Temas | PARCIAL | ADM-12 | LOJ-04,NUV-027 | motor existente (versoes, preview, rollback, conversao); painel Master e validacao Liquid/SSR ausentes |
| NAV-07 | Colecoes | IMPLEMENTADO-NÃO-HOMOLOGADO | CAT-01 | PRO-06 | manual e por regra; excluir colecao nao exclui catalogo |
| NAV-08 | Paginas | IMPLEMENTADO-NÃO-HOMOLOGADO | SIT-01 | LOJ-02 | CRUD + render publico previa |
| NAV-09 | Menus | IMPLEMENTADO-NÃO-HOMOLOGADO | SIT-01 | LOJ-03 | menu principal; rodape/rastreio HTML personalizado nao implementados |
| NAV-10 | Preferencias | PARCIAL | SIT-01 | — | preferencias da vitrine; protecao por senha, limites de carrinho e imagem SEO global parciais/ausentes |
| NAV-11 | Avaliacoes | PARCIAL | SIT-01 | PRO-05 | avaliacoes existentes moderadas; importacao/'Gerar Avaliacoes' nao implementados (nao inventar depoimentos) |
| NAV-12 | Live View | PARCIAL | ANA-03 | NUV-012,LOJ-07 | eventos locais; mapa, modo TV e geografia ausentes |
| NAV-13 | Checkouts | PARCIAL | PRM-01 | CHK-01,CHK-02 | One Step + bump/upsell + biblioteca ADM-09; checkout digital/pos-pagamento ausentes |
| NAV-14 | Fretes | IMPLEMENTADO-NÃO-HOMOLOGADO | SHP-01 | PED-01 | zonas/tarifas/frete gratis; SuperFrete/Melhor Envio reais bloqueados |
| NAV-15 | Dominios | PARCIAL | ADM-12 | LOJ-01 | contrato DNS/SSL simulado; DNS real bloqueado |
| NAV-16 | Cupons | IMPLEMENTADO-NÃO-HOMOLOGADO | PRM-01 | CHK-03 | previa, ativacao confirmada, desempenho |
| NAV-17 | Order Bumps | IMPLEMENTADO-NÃO-HOMOLOGADO | PRM-01 | CHK-04 | oferta pre-pagamento no mesmo pedido |
| NAV-18 | Upsell | PARCIAL | PRM-01 | CHK-01 | upsell/downsell configuraveis; fluxo pos-aprovacao com novo checkout ausente |
| NAV-19 | Brindes | IMPLEMENTADO-NÃO-HOMOLOGADO | PRM-01 | PED-04 | brinde real a preco 0 (extensao: reserva de estoque) |
| NAV-20 | Relatorios | PARCIAL | ANA-03 | PED-08 | vendas/clientes/funil; blocos ocultaveis e exportacao de planilha ausentes |
| NAV-21 | Pixels | PARCIAL | ANA-03 | MA-03 | somente configuracao + manifesto; nenhum pixel real ativado |
| NAV-22 | Pagamentos/Gateways | PARCIAL | PAY-01 | PG-05,PG-08 | contrato, saude, regras, contingencia, high-ticket; 51 gateways reais bloqueados |
| NAV-23 | Funcionarios | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-04 | ADM-04 | convites/perfis RBAC por loja (alem do escopo restrito da referencia) |
| NAV-24 | Planos e Taxas | PARCIAL | ADM-05 | ACC-03,NUV-031 | simulado; valores/taxas dependem de decisao do proprietario; NADA e cobrado |
| NAV-25 | Webhooks | IMPLEMENTADO-NÃO-HOMOLOGADO | PAY-01 | PED-09 | HMAC, anti-SSRF, entrega simulada |
| NAV-26 | E-mails | PARCIAL | COM-06 | COM-01,NUV-033 | templates com variaveis em lista permitida; envio simulado |
| NAV-27 | Apps | PARCIAL | INT-02 | NUV-022 | contratos de conectores; reais bloqueados |
| NAV-28 | Convide e ganhe | IMPLEMENTADO-NÃO-HOMOLOGADO | ACC-05 | — | mecanismo implementado (codigo, antifraude, carencia, pagamento manual simulado); bonus so com regra do proprietario |
| NAV-29 | Notificacoes Push | PARCIAL | COM-06 | — | inscricoes registradas; nenhum push real |
| KRA-01 | Interface Nuvora/widget | PARCIAL | KRA-10 | NUV-025 | API de conversas/atalhos/ajuda; widget visual NAO construido (personalizacao posterior) |
| KRA-02 | Configuracao guiada | PARCIAL | KRA-10 | — | store.readiness + help.docs (base versionada v1); preparar alteracao limitado ao catalogo |
| KRA-03 | Catalogo Lumi | PARCIAL | KRA-10 | — | criar/editar produto via proposta; foto/imagem/lote IA bloqueados (sem modelo) |
| KRA-04 | Promocoes Lumi | PARCIAL | KRA-10 | CHK-03 | cria rascunho por proposta; ativacao pelo modulo de promocoes com previa |
| KRA-05 | Vendas e envios | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10 | — | consultas reais e lista de separacao; acoes de alto impacto recusadas |
| KRA-06 | Metricas Lumi | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10 | — | vendas com comparacao, top produtos, compradores; fundamentado no Commerce |
| KRA-07 | Conteudo e design | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10 | NUV-028 | ferramentas de tema (listar, estrutura, previa, editar rascunho com confirmacao); publicar bloqueada |
| KRA-08 | Contratos tecnicos | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10 | — | catalogo tipado JSON Schema + descritor MCP interno; nenhuma chamada a Nuvemshop |
| KRA-09 | Arquitetura autonoma | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10 | — | endpoint autenticado, contexto de loja, propostas/confirmacao idempotente, auditoria, retencao; adaptador de modelo ausente (inferencia real BLOQUEADA) |
| KRA-10 | Homologacao | PARCIAL | KRA-10 | — | teste backend (2 lojas, 2 papeis, modelo falho, escopo, idempotencia, logs sem segredo); Chromium nao aplicavel sem UI |

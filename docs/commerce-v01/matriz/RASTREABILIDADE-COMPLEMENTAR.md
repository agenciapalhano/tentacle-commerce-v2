# Rastreabilidade complementar — NAV-01..29 e KRA-01..10

Rastreabilidade COMPLEMENTAR (Caderno de Navegacao 04/12/2026). Nao duplica nem altera os 163 itens: cada linha aponta para os ids existentes. Interface do painel preservada; avaliacao e do BACKEND/contrato. Nenhum item homologado.

| ID | Item | Status | Testes | Refs na matriz de 163 | Observação |
|---|---|---|---|---|---|
| NAV-01 | Dashboard | IMPLEMENTADO-NÃO-HOMOLOGADO | ANA-03,NAV-01 | PED-08,LOJ-07 | Dashboard por período (Hoje/Ontem/Semana/Mês/Ano/Tudo, UTC-3), vendas, sessões LIVE, ações rápidas, aprovação por método, série horária, pedidos recentes, carrossel e guia inicial dispensável; painel original preservado; Chromium |
| NAV-02 | Produtos | IMPLEMENTADO-NÃO-HOMOLOGADO | CAT-01 | PRO-02,PRO-06,PRO-07 | exportar/importar CSV, edicao em massa com previa, colecoes, tags; JSON/Shopify/Nuvemshop de origem ausentes |
| NAV-03 | Pedidos | IMPLEMENTADO-NÃO-HOMOLOGADO | SHP-02 | NUV-021 | rastreio individual e em massa (CSV); motor orderflow preservado |
| NAV-04 | Carrinhos Abandonados | IMPLEMENTADO-NÃO-HOMOLOGADO | COM-06 | COM-02 | varredura, recuperacao com consentimento (simulada) |
| NAV-05 | Clientes | IMPLEMENTADO-NÃO-HOMOLOGADO | CUS-01,CUS-02 | PED-05 | busca, dedup, mensagens (simuladas), CSV, apagamento |
| NAV-06 | Temas | IMPLEMENTADO-NÃO-HOMOLOGADO | ADM-12,THM-06,TML-01 | LOJ-04,NUV-027 | motor próprio versionado + biblioteca de 20 variações + painel Master (ADM-08) + SSR; subconjunto Liquid documentado em LIQUID-SUBSET.md (compatibilidade com Shopify NÃO afirmada) |
| NAV-07 | Colecoes | IMPLEMENTADO-NÃO-HOMOLOGADO | CAT-01 | PRO-06 | manual e por regra; excluir colecao nao exclui catalogo |
| NAV-08 | Paginas | IMPLEMENTADO-NÃO-HOMOLOGADO | SIT-01 | LOJ-02 | CRUD + render publico previa |
| NAV-09 | Menus | IMPLEMENTADO-NÃO-HOMOLOGADO | SIT-01 | LOJ-03 | menu principal; rodape/rastreio HTML personalizado nao implementados |
| NAV-10 | Preferencias | IMPLEMENTADO-NÃO-HOMOLOGADO | SIT-01,PRF-02,SIT-02 | — | preferências da vitrine, limites de carrinho (pedido mínimo, itens, quantidade), proteção por senha com bloqueio por tentativas, verificação Google e imagem SEO global (https) |
| NAV-11 | Avaliacoes | IMPLEMENTADO-NÃO-HOMOLOGADO | REV-01 | PRO-05 | moderação e importação de avaliações reais (atestado, dry-run, desfazer); não há geração de avaliações (não inventar depoimentos) |
| NAV-12 | Live View | IMPLEMENTADO-NÃO-HOMOLOGADO | ANA-03,ANA-04 | NUV-012,LOJ-07 | eventos locais, grade por UF (aproximada por prefixo de CEP) e modo TV; sem mapa cartográfico |
| NAV-13 | Checkouts | IMPLEMENTADO-NÃO-HOMOLOGADO | PRM-01,DIG-01,PAY-02 | CHK-01,CHK-02 | One Step, bump/upsell/downsell, biblioteca ADM-09, editor CHK-02 (modelo digital e 3 físicos, botão, aviso, entrega, pagamento, pós-pagamento, pré-visualização por dispositivo, links), parcelamento/Pix |
| NAV-14 | Fretes | IMPLEMENTADO-NÃO-HOMOLOGADO | SHP-01 | PED-01 | zonas/tarifas/frete gratis; SuperFrete/Melhor Envio reais bloqueados |
| NAV-15 | Dominios | PARCIAL | ADM-12 | LOJ-01 | contrato DNS/SSL simulado; DNS real bloqueado |
| NAV-16 | Cupons | IMPLEMENTADO-NÃO-HOMOLOGADO | PRM-01 | CHK-03 | previa, ativacao confirmada, desempenho |
| NAV-17 | Order Bumps | IMPLEMENTADO-NÃO-HOMOLOGADO | PRM-01 | CHK-04 | oferta pre-pagamento no mesmo pedido |
| NAV-18 | Upsell | IMPLEMENTADO-NÃO-HOMOLOGADO | PRM-01 | CHK-01 | upsell/downsell configuráveis; aceite (com consentimento) abre nova sessão de checkout pós-aprovação |
| NAV-19 | Brindes | IMPLEMENTADO-NÃO-HOMOLOGADO | PRM-01 | PED-04 | brinde real a preco 0 (extensao: reserva de estoque) |
| NAV-20 | Relatorios | IMPLEMENTADO-NÃO-HOMOLOGADO | ANA-03,RPT-01 | PED-08 | vendas/clientes/funil + construtor (tipos, filtros, colunas, relatórios salvos, CSV/JSON, dado pessoal só com permissão) |
| NAV-21 | Pixels | PARCIAL | ANA-03 | MA-03 | somente configuracao + manifesto; nenhum pixel real ativado |
| NAV-22 | Pagamentos/Gateways | PARCIAL | PAY-01,PAY-02 | PG-05,PG-08 | contrato, saúde, regras, contingência, high-ticket, parcelamento/Pix; 51 gateways reais bloqueados (credenciais/contratos) |
| NAV-23 | Funcionarios | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-04 | ADM-04 | convites/perfis RBAC por loja (alem do escopo restrito da referencia) |
| NAV-24 | Planos e Taxas | PARCIAL | ADM-05 | ACC-03,NUV-031 | simulado; valores/taxas dependem de decisao do proprietario; NADA e cobrado |
| NAV-25 | Webhooks | IMPLEMENTADO-NÃO-HOMOLOGADO | PAY-01 | PED-09 | HMAC, anti-SSRF, entrega simulada |
| NAV-26 | E-mails | PARCIAL | COM-06 | COM-01,NUV-033 | templates com variaveis em lista permitida; envio simulado |
| NAV-27 | Apps | IMPLEMENTADO-NÃO-HOMOLOGADO | INT-02,NTF-01,APP-01 | NUV-022 | catálogo de apps com escopo/versão/revogação, fixar no menu, revisão Master e OAuth; conectores reais bloqueados |
| NAV-28 | Convide e ganhe | IMPLEMENTADO-NÃO-HOMOLOGADO | ACC-05 | — | mecanismo implementado (codigo, antifraude, carencia, pagamento manual simulado); bonus so com regra do proprietario |
| NAV-29 | Notificacoes Push | IMPLEMENTADO-NÃO-HOMOLOGADO | NTF-01 | — | campanhas (criar, aprovar por outra pessoa, enviar simulado com opt-out e idempotência); envio real bloqueado (VAPID/serviço de push) |
| KRA-01 | Interface Nuvora/widget | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10,KRA-11 | NUV-025 | Widget funcional (botão inferior direito + atalho no cabeçalho; abas Início/Mensagens/Notícias/Ajuda; atalhos reais; sem modelo não inventa resposta; anexos declarados indisponíveis); sem personalização estética; Chromium |
| KRA-02 | Configuracao guiada | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10,KRA-12 | — | Checklist guiado (11 etapas) com rota exata, progresso real e preparação de alteração por proposta com diff; não conecta, não publica, não cobra |
| KRA-03 | Catalogo Lumi | PARCIAL | KRA-10,KRA-05 | — | criar/editar produto por proposta; auditoria de imagens e ALT em lote (determinístico); geração/edição de imagem por IA bloqueada (sem modelo autorizado) |
| KRA-04 | Promocoes Lumi | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10,KRA-13 | CHK-03 | Consultar, criar, editar (diff), ativar/pausar com validação de vigência/valor e prévia, desempenho; ativação só por proposta confirmada |
| KRA-05 | Vendas e envios | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10 | — | consultas reais e lista de separacao; acoes de alto impacto recusadas |
| KRA-06 | Metricas Lumi | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10 | — | vendas com comparacao, top produtos, compradores; fundamentado no Commerce |
| KRA-07 | Conteudo e design | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10 | NUV-028 | ferramentas de tema (listar, estrutura, previa, editar rascunho com confirmacao); publicar bloqueada |
| KRA-08 | Contratos tecnicos | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10 | — | catalogo tipado JSON Schema + descritor MCP interno; nenhuma chamada a Nuvemshop |
| KRA-09 | Arquitetura autonoma | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10 | — | endpoint autenticado, contexto de loja, propostas/confirmacao idempotente, auditoria, retencao; adaptador de modelo ausente (inferencia real BLOQUEADA) |
| KRA-10 | Homologacao | IMPLEMENTADO-NÃO-HOMOLOGADO | KRA-10,KRA-11,KRA-12,KRA-13,KRA-14 | — | Testes backend (2 lojas, 2 papéis, modelo indisponível/falho, escopo, idempotência, logs sem segredo, rascunho por texto com campos incertos, foto bloqueada) + Chromium do widget; HOMOLOGAÇÃO do proprietário não concedida |

# Classificação final dos 202 requisitos

Gerada por `node scripts/classify-final.mjs` (2026-12-05). Menu, contrato, fixture ou endpoint isolados **não** contam como implementação integral: "implementado e testado" exige teste com a tag do requisito. **Homologado: 0** (exige aceite do proprietário). Q50 NO-GO comercial mantido.

| Categoria | Itens |
|---|---:|
| IMPLEMENTADO-E-TESTADO | 154 |
| PARCIALMENTE-IMPLEMENTADO | 19 |
| BLOQUEADO-POR-TERCEIROS | 24 |
| DEPENDENTE-DE-DECISAO | 5 |
| HOMOLOGADO | 0 |
| **Total** | **202** |

| ID | Grupo | Categoria | Evidência (testes) | O que existe / o que falta |
|---|---|---|---|---|
| Q01 | Q | IMPLEMENTADO-E-TESTADO | r03.test.js, entitlements.test.js, subscriptions.test.js | catálogo dos seis planos conferido automaticamente contra a matriz quantitativa e a distribuição por plano do Caderno R03; plano só muda por Master/pagamento autenticado |
| Q02 | Q | IMPLEMENTADO-E-TESTADO | tenancy.test.js | onboarding 7 etapas + convites + loja básica (tenancy.js); suporte IA bloqueado (Q41) |
| Q03 | Q | PARCIALMENTE-IMPLEMENTADO | tenancy.test.js | jornadas individual/corporativa com permissoes / SSO e metas de escala nao definidos |
| Q04 | Q | IMPLEMENTADO-E-TESTADO | limits-q.test.js, commerce.test.js | 15 modalidades do Q05 listadas com estado real e evidência; só implementadas/parciais podem ser declaradas; demais bloqueadas |
| Q05 | Q | PARCIALMENTE-IMPLEMENTADO | commerce.test.js, commerce-ops.test.js, b2b.test.js, mkp.test.js | 15 modalidades listadas e conferidas (Q04); B2C/D2C/fisicos implementados / B2B, digitais, dropshipping, omnichannel, orcamentos parciais; marketplace, servicos, assinaturas, PDV, encomendas dependem de decisao |
| Q06 | Q | PARCIALMENTE-IMPLEMENTADO | commerce.test.js, integ2.test.js, integ3.test.js, intl.test.js | loja BR em BRL/pt-BR / configuracao regional adicional nao homologada (nao habilita outros paises) |
| Q07 | Q | IMPLEMENTADO-E-TESTADO | commercial.test.js, pending2.test.js | catálogo de receitas configurável e segregado por fonte (17), sem tarifa implícita; todos os valores são parâmetros inativos até aprovação |
| Q08 | Q | IMPLEMENTADO-E-TESTADO | commercial.test.js, pending2.test.js, market.test.js | 17 fontes do R03 conciliadas: assinaturas mensais e anuais/prepagas separadas + publicidade patrocinada interna (campanhas, revisão, cliques deduplicados, cobrança simulada); a lacuna anterior (17ª fonte) foi corrigida |
| Q09 | Q | IMPLEMENTADO-E-TESTADO | commercial.test.js, tenancy.test.js, subscriptions.test.js | nenhuma contratação paga sem consentimento explícito quando há preço aprovado; cadastro não cobra nada |
| Q10 | Q | IMPLEMENTADO-E-TESTADO | demo.test.js, limits-q.test.js, tenancy.test.js, commerce.test.js, subscriptions.test.js | demonstração visual autenticada (loja realm=demo, token temporário somente leitura, sem pedidos/pagamentos, trial nunca em produção); não libera recurso comercial pago |
| Q11 | Q | IMPLEMENTADO-E-TESTADO | commercial.test.js | regra histórica de comissão Free não é aplicada (Q12 prevalece), testado |
| Q12 | Q | IMPLEMENTADO-E-TESTADO | commercial.test.js | Free sem mensalidade/comissão; mensalidade distingue domínio Cloud e externo por parâmetro (valores, renovação e propriedade do domínio pendentes do proprietário) |
| Q13 | Q | BLOQUEADO-POR-TERCEIROS | integ2.test.js, integ3.test.js, intl.test.js | PSP real exige contrato/credencial |
| Q14 | Q | BLOQUEADO-POR-TERCEIROS | integ2.test.js, integ3.test.js, intl.test.js | transportadora real exige contrato/credencial |
| Q15 | Q | BLOQUEADO-POR-TERCEIROS | — | Cloud/DNS/SSL reais exigem contrato; simulacao existe |
| Q16 | Q | IMPLEMENTADO-E-TESTADO | entitlements.test.js | exatamente seis planos; criação dinâmica recusada |
| Q17 | Q | IMPLEMENTADO-E-TESTADO | entitlements.test.js | nomes Free..Enterprise |
| Q18 | Q | PARCIALMENTE-IMPLEMENTADO | entitlements.test.js, operator.test.js | periodicidade e faturas simuladas / cobranca real exige PSP e precos |
| Q19 | Q | IMPLEMENTADO-E-TESTADO | commercial.test.js | desconto só aprovado com referência de análise de custos/margens; simulação nunca vira preço |
| Q20 | Q | IMPLEMENTADO-E-TESTADO | commercial.test.js | comissão regressiva Essential > Plus > Business validada na aprovação; percentuais pendentes |
| Q21 | Q | IMPLEMENTADO-E-TESTADO | commercial.test.js | Free/Corporate/Enterprise isentos (recusa valor ≠ 0); percentuais pendentes |
| Q22 | Q | IMPLEMENTADO-E-TESTADO | limits-q.test.js, entitlements.test.js, center.test.js, subscriptions.test.js | limite de gateways externos aplicado (Pay/fixture fora da contagem); conector real fica bloqueado sem credenciais |
| Q23 | Q | IMPLEMENTADO-E-TESTADO | limits-q.test.js, entitlements.test.js, subscriptions.test.js | limite de transportadoras externas aplicado (manual/fixture fora da contagem); homologação real é externa |
| Q24 | Q | DEPENDENTE-DE-DECISAO | — | beneficios do Hub nao aprovados (integracao real e de terceiros) |
| Q25 | Q | IMPLEMENTADO-E-TESTADO | commerce.test.js, importer.test.js, commerce-ops.test.js, themeengine.test.js | importação/exportação CSV de catálogo e clientes; migração com redirects 301 e SEO de origem (dry-run, desfazer) |
| Q26 | Q | IMPLEMENTADO-E-TESTADO | market.test.js, marketing.test.js, themes.test.js, r03.test.js | biblioteca de temas + venda avulsa AUTORIZADA pelo proprietário (04/12/2026): autoria, revisão Master, licença, aplicar; preço/comissão continuam propostas inativas e licença paga fica pending_payment (sem cobrança) |
| Q27 | Q | IMPLEMENTADO-E-TESTADO | entitlements.test.js | gradação cumulativa verificada no construtor |
| Q28 | Q | IMPLEMENTADO-E-TESTADO | market.test.js, marketing.test.js, apps.test.js | App Store com apps próprios e de terceiros (manifesto declarativo, revisão, consentimento de escopos, fila sem envio); comissão como parâmetro pendente do proprietário |
| Q29 | Q | IMPLEMENTADO-E-TESTADO | apps.test.js, integ2.test.js, integ3.test.js, intl.test.js, commerce-ops.test.js, pending3.test.js | chaves de API com escopo, OpenAPI, webhooks simulados e OAuth 2.0 (code+PKCE, escopos não administrativos, tokens de 1 h); sem portal público/marketplace de terceiros |
| Q30 | Q | IMPLEMENTADO-E-TESTADO | tenancy.test.js | duas lojas por conta, dados/estoque/permissões independentes; cobrança separada ausente |
| Q31 | Q | IMPLEMENTADO-E-TESTADO | limits-q.test.js, entitlements.test.js, tenancy.test.js, subscriptions.test.js | limite de usuários (incluindo o titular) aplicado no convite e na reativação; assento adicional só pela operadora, com motivo e auditoria (sem preço) |
| Q32 | Q | IMPLEMENTADO-E-TESTADO | limits-q.test.js, entitlements.test.js, subscriptions.test.js | cota de produtos aplicada e auditada; variantes e mídia não consomem a cota |
| Q33 | Q | IMPLEMENTADO-E-TESTADO | limits-q.test.js, entitlements.test.js, operator.test.js, subscriptions.test.js | limite mensal e replay idempotente; franquia adicional via concessão do Master (preço pelo parâmetro addons, pendente); contagem independente do Hub |
| Q34 | Q | IMPLEMENTADO-E-TESTADO | storage.test.js, entitlements.test.js, pending4.test.js | armazenamento medido em bytes (ativos, código, versões de tema), cotas oficiais 500MB/3/10/25/50/100GB aplicadas a uploads e código; vendas nunca bloqueadas; alertas 70/85/95/100 |
| Q35 | Q | PARCIALMENTE-IMPLEMENTADO | marketing.test.js, commerce-ops.test.js, connready.test.js | feeds, sitemap, robots, canonical e redirects locais / GSC/Merchant reais exigem contas |
| Q36 | Q | BLOQUEADO-POR-TERCEIROS | — | provedor de IA nao autorizado (401); custo/validade de creditos indefinidos |
| Q37 | Q | PARCIALMENTE-IMPLEMENTADO | marketing.test.js, market.test.js, commerce-ops.test.js, connready.test.js | jornadas e recuperacao com envio simulado / e-mail/WhatsApp reais exigem contrato |
| Q38 | Q | IMPLEMENTADO-E-TESTADO | checkout.test.js, checkout-editor.test.js, commerce-ops.test.js | One Step, bump/upsell/downsell, biblioteca, experimentos A/B de checkout, roteamento de pagamento por regra e editor completo (CHK-02); modelos adicionais seguem o plano (Corporate+) |
| Q39 | Q | PARCIALMENTE-IMPLEMENTADO | marketing.test.js, commerce-ops.test.js, connready.test.js | funil, atribuicao e relatorios internos / GA4/BI externos |
| Q40 | Q | IMPLEMENTADO-E-TESTADO | fiscal.test.js | REINCLUÍDO: Central Fiscal — cadastro/multiestabelecimento, NCM/CFOP, regras de tributação, NF-e/NFC-e SIMULADAS (XML/DANFE em JSON, sem valor legal), cancelamento, carta de correção, devolução, lote, automação e exporta |
| Q41 | Q | DEPENDENTE-DE-DECISAO | operator.test.js, connready.test.js | chamados, prioridade e escalonamento / SLA numerico e canais externos pendentes |
| Q42 | Q | PARCIALMENTE-IMPLEMENTADO | center.test.js, tenancy.test.js, connready.test.js | MFA, auditoria, isolamento, backup / SSO, restauracao isolada comprovada, retencao/RPO/RTO |
| Q43 | Q | IMPLEMENTADO-E-TESTADO | operator.test.js | ciclo de vida: past_due/grace/suspended/reativação com dados preservados (simulado, sem cobrança) |
| Q44 | Q | IMPLEMENTADO-E-TESTADO | stockpro.test.js | locais, saldos, transferências, lotes/validade (FEFO), fornecedores, reposição, pedidos de compra (sem envio real) e WMS (bins, ondas, picking, contagens); limites por plano |
| Q45 | Q | IMPLEMENTADO-E-TESTADO | b2b.test.js | REINCLUÍDO: contas corporativas, tabelas/grupos de preço por faixa, pedido mínimo, orçamentos com negociação, catálogos exclusivos, contratos, representantes/comissão, hierarquia de aprovação e portal por token. Crédito  |
| Q46 | Q | IMPLEMENTADO-E-TESTADO | integ2.test.js, integ3.test.js, intl.test.js, operator.test.js | REINCLUÍDO: idiomas, moedas de exibição, mercados e preços regionais, tradução manual publicável, destinos/logística internacional e configuração tributária; países só com autorização do proprietário (BR padrão); traduçã |
| Q47 | Q | IMPLEMENTADO-E-TESTADO | pos.test.js | REINCLUÍDO: frente de caixa (sessões, troco, sangria/suprimento, fechamento), vendedores e comissão, trocas/devoluções, retirada com código, filiais com estoque próprio, clientes unificados e relatórios por canal. Cartão |
| Q48 | Q | IMPLEMENTADO-E-TESTADO | mkp.test.js | REINCLUÍDO: vendedores com homologação, painel independente por token, aprovação de anúncios, comissões por regra, pedidos multivendedor com split por item, frete individual, avaliações, devoluções e disputas; razão e re |
| Q49 | Q | IMPLEMENTADO-E-TESTADO | q49.test.js | digitais com licenças/ativações/revogação, serviços e agendamentos, assinaturas do lojista (evento autenticado do gateway), cursos e área de membros; hospedagem de binários/vídeo bloqueada por ordem (URLs https do lojist |
| Q50 | Q | DEPENDENTE-DE-DECISAO | — | NO-GO comercial mantido; piloto/publicacao exigem autorizacao do proprietario |
| NUV-001 | NUV | BLOQUEADO-POR-TERCEIROS | — | exige API oficial autorizada |
| NUV-002 | NUV | BLOQUEADO-POR-TERCEIROS | importer.test.js | formato/direitos do importador nao verificados |
| NUV-003 | NUV | IMPLEMENTADO-E-TESTADO | market.test.js | extensão própria MV3 (pasta extension/) para importação autorizada: consentimento, token temporário, staging revisável, sem rastreio automático; não é raspagem em massa |
| NUV-004 | NUV | IMPLEMENTADO-E-TESTADO | pending4.test.js | link de carrinho/produto com 1 a 20 itens, validado, público sem dado pessoal, contagem de acessos e revogação |
| NUV-005 | NUV | IMPLEMENTADO-E-TESTADO | pending4.test.js | carrinho com vários itens por link (cupom opcional); resolução pública e revogação |
| NUV-006 | NUV | IMPLEMENTADO-E-TESTADO | pending1.test.js | checkout digital: sem frete, licença reservada na captura, download por link temporário após pedido+e-mail; armazenamento de binário não incluído |
| NUV-007 | NUV | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | roteamento por regra/valor com contingência (provedores fixture) |
| NUV-008 | NUV | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | contingência de provedor por saúde (fixture) |
| NUV-009 | NUV | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | webhooks de saída assinados e simulados; seleção de campos do payload por endpoint (fields) |
| NUV-010 | NUV | PARCIALMENTE-IMPLEMENTADO | marketing.test.js, commerce-ops.test.js, connready.test.js | jornadas e consentimento / envio real ausente |
| NUV-011 | NUV | BLOQUEADO-POR-TERCEIROS | — | WhatsApp real sem autorizacao |
| NUV-012 | NUV | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | Live View baseada em eventos locais |
| NUV-013 | NUV | IMPLEMENTADO-E-TESTADO | pending2.test.js | modo TV: agregados (online, carrinhos, pedidos e receita 24 h, UF), atualização de 15 s, sem dado pessoal; interface testada em Chromium |
| NUV-014 | NUV | IMPLEMENTADO-E-TESTADO | pending2.test.js | geografia por UF a partir do prefixo de CEP informado (tabela local; aproximada, sem IP nem geolocalização) |
| NUV-015 | NUV | IMPLEMENTADO-E-TESTADO | commerce.test.js, kraken-widget.test.js | rascunho de IA só com revisão humana; prévia antes/depois (diff campo a campo) no widget e na tela do Kraken |
| NUV-016 | NUV | IMPLEMENTADO-E-TESTADO | themeengine.test.js | versões, diff por campo, restauração e reversão do tema ativo (testado) |
| NUV-017 | NUV | BLOQUEADO-POR-TERCEIROS | — | fornecedor/CJ sujeito a contrato |
| NUV-018 | NUV | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | mapeamento SKU fornecedor/variantes (fixture CJ) |
| NUV-019 | NUV | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | encaminhamento SIMULADO com aprovação separada |
| NUV-020 | NUV | BLOQUEADO-POR-TERCEIROS | — | pagamento de fornecedor exige autorizacao |
| NUV-021 | NUV | IMPLEMENTADO-E-TESTADO | orderflow.test.js, commerce-ops.test.js | rastreio individual, em massa (CSV) e sincronização do fornecedor fixture |
| NUV-022 | NUV | IMPLEMENTADO-E-TESTADO | pending3.test.js | fixar apps no topo do menu (até 10; só instalados) |
| NUV-023 | NUV | IMPLEMENTADO-E-TESTADO | studios.test.js, studios3.test.js, commerce-ops.test.js, pending3.test.js | OpenAPI, chaves por loja e OAuth 2.0 PKCE com cadastro de clientes no painel; sem portal público |
| NUV-024 | NUV | IMPLEMENTADO-E-TESTADO | pending1.test.js | parcelamento (sem juros exato ou tabela Price) e desconto Pix configuráveis, cotação e confirmação consistentes; liquidação real depende do PSP (bloqueado) |
| NUV-025 | NUV | PARCIALMENTE-IMPLEMENTADO | kraken.test.js | contratos, ferramentas tipadas, permissoes e testes / inferencia real bloqueada (sem modelo autorizado) |
| NUV-026 | NUV | IMPLEMENTADO-E-TESTADO | tenancy.test.js | onboarding 7 etapas; adaptativo ausente |
| NUV-027 | NUV | IMPLEMENTADO-E-TESTADO | themeengine.test.js | biblioteca 4 famílias x 5 variações e instalação (rótulos de referência; visual não homologado) |
| NUV-028 | NUV | IMPLEMENTADO-E-TESTADO | themeengine.test.js | editor por seções/blocos, ordenação, globais, grupos (API + interface testada em Chromium) |
| NUV-029 | NUV | IMPLEMENTADO-E-TESTADO | themeengine.test.js | prévia por token de 10 min, desktop/mobile, noindex |
| NUV-030 | NUV | IMPLEMENTADO-E-TESTADO | tenancy.test.js | confirmação = provisionamento privado idempotente |
| NUV-031 | NUV | IMPLEMENTADO-E-TESTADO | commercial.test.js | faturamento simulado de comissão com estorno por reembolso (idempotente); percentuais pendentes |
| NUV-032 | NUV | IMPLEMENTADO-E-TESTADO | tenancy.test.js | controle multiloja com escopo |
| NUV-033 | NUV | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | templates/jornadas/histórico com envio simulado |
| NUV-034 | NUV | IMPLEMENTADO-E-TESTADO | themeengine.test.js | temas autorais (20) versionados no motor próprio; sem importação de temas de terceiros |
| NUV-035 | NUV | IMPLEMENTADO-E-TESTADO | migration-loss.test.js, themes.test.js, importer.test.js | manifesto de capacidades do importador e relatório de perdas por pacote (campos descartados, seções ignoradas, limitações permanentes) |
| ADM-01 | ADM | IMPLEMENTADO-E-TESTADO | operator-provision.test.js, tenancy.test.js | overview Master com indicadores reais; receita/GMV ausentes |
| ADM-02 | ADM | IMPLEMENTADO-E-TESTADO | operator-provision.test.js, tenancy.test.js | lista/ficha de organizações; chamados ausentes |
| ADM-03 | ADM | IMPLEMENTADO-E-TESTADO | operator-provision.test.js, tenancy.test.js | catálogo global de lojas com bloqueio |
| ADM-04 | ADM | IMPLEMENTADO-E-TESTADO | tenancy.test.js, operator-provision.test.js | convites, suspensão, revogação; sessões ausentes |
| ADM-05 | ADM | IMPLEMENTADO-E-TESTADO | operator.test.js, subscriptions.test.js | planos, preços só após decisão registrada, simulação de troca de plano; atribuição manual, concessões, suspensão/reativação com MFA e auditoria |
| ADM-06 | ADM | IMPLEMENTADO-E-TESTADO | operator.test.js | MRR/GMV/faturas simulados; sem gateway nem cobrança |
| ADM-07 | ADM | IMPLEMENTADO-E-TESTADO | operator.test.js | dunning idempotente, grace, suspensão e reativação |
| ADM-08 | ADM | IMPLEMENTADO-E-TESTADO | pending2.test.js | Master: ativar/desativar, plano mínimo, destaque por variação; motivo + MFA; instalações existentes preservadas |
| ADM-09 | ADM | IMPLEMENTADO-E-TESTADO | operator.test.js | biblioteca versionada de modelos de checkout; aplica como rascunho |
| ADM-10 | ADM | IMPLEMENTADO-E-TESTADO | pending2.test.js, center.test.js | Master: chave geral por conector e contagem de instâncias/lojas; motivo + MFA |
| ADM-11 | ADM | IMPLEMENTADO-E-TESTADO | pending2.test.js, apps.test.js | Master: revisão/suspensão de apps (suspende instalações e bloqueia novas); motivo + MFA |
| ADM-12 | ADM | IMPLEMENTADO-E-TESTADO | operator.test.js | suporte com notas internas e isolamento por loja |
| ADM-13 | ADM | IMPLEMENTADO-E-TESTADO | operator.test.js | avisos da operadora registrados como queued_simulated |
| ADM-14 | ADM | IMPLEMENTADO-E-TESTADO | operator.test.js, kraken.test.js | chave geral, ferramentas desligáveis e teto de créditos |
| ADM-15 | ADM | PARCIALMENTE-IMPLEMENTADO | operator.test.js, connready.test.js | dominios/DNS/SSL como contrato simulado / infraestrutura real ausente |
| ADM-16 | ADM | IMPLEMENTADO-E-TESTADO | operator-provision.test.js, tenancy.test.js | busca de auditoria com filtros |
| ADM-17 | ADM | IMPLEMENTADO-E-TESTADO | operator.test.js | solicitações de titular (exportar/apagar) e configurações |
| PG-01 | ARTIGO | BLOQUEADO-POR-TERCEIROS | pending1.test.js | logica Pix local (desconto, expiracao, alerta) / Pix real exige PSP |
| PG-02 | ARTIGO | IMPLEMENTADO-E-TESTADO | support.test.js, commerce.test.js | transações recusadas/em análise com motivo traduzido, histórico de tentativas, mensagem ao cliente editável; sem dado sensível |
| PG-03 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | gateway real |
| PG-04 | ARTIGO | IMPLEMENTADO-E-TESTADO | pending1.test.js | alerta de Pix pendente/expirando e varredura manual; sem envio real |
| PG-05 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | catálogo de provedores fixture/bloqueados |
| PG-06 | ARTIGO | IMPLEMENTADO-E-TESTADO | support.test.js, center.test.js | credenciais mascaradas (4 últimos), campo vazio preserva, rotação invalida a anterior, redação de segredos em texto de suporte |
| PG-07 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | conexoes reais |
| PG-08 | ARTIGO | PARCIALMENTE-IMPLEMENTADO | commerce-ops.test.js, connready.test.js | retentativa e contingencia em fixture / reprocessamento real exige PSP |
| PRO-01 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce.test.js | cadastro/variantes/estoque |
| PRO-02 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce.test.js, pending3.test.js | CSV de catálogo/clientes e relatórios em CSV/JSON (neutralização de fórmula) |
| PRO-03 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | fornecedor real |
| PRO-04 | ARTIGO | IMPLEMENTADO-E-TESTADO | themeengine.test.js, importer.test.js | migração por pacote com dry-run, confirmação, redirects 301 e desfazer; leitura de plataformas específicas (WBuy) bloqueada sem formato/direitos |
| PRO-05 | ARTIGO | IMPLEMENTADO-E-TESTADO | commercial.test.js, pending2.test.js | moderação, importação de avaliações reais com atestado/dry-run/idempotência/desfazer, compra verificada; nenhuma avaliação é gerada |
| PRO-06 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | coleções manuais e por regra |
| PRO-07 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | edição em massa com prévia e idempotência |
| CHK-01 | ARTIGO | IMPLEMENTADO-E-TESTADO | checkout.test.js, commerce-ops.test.js, pending1.test.js | bump/upsell/downsell (upsell pós-aprovação abre nova sessão de checkout com consentimento explícito), entrega digital pós-pagamento |
| CHK-02 | ARTIGO | IMPLEMENTADO-E-TESTADO | checkout-editor.test.js, checkout.test.js | editor de checkout: modelo digital + 3 físicos, botão, aviso, entrega, pagamento (ordem/recusa), pós-pagamento, pré-visualização por dispositivo, links; preço sempre do servidor |
| CHK-03 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | cupons/promoções com prévia e ativação confirmada |
| CHK-04 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | order bump/upsell/downsell |
| MA-01 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | GA4 real |
| MA-02 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | Meta real |
| MA-03 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | pixels reais |
| MA-04 | ARTIGO | IMPLEMENTADO-E-TESTADO | marketing.test.js, commerce-ops.test.js | atribuição UTM por evento |
| MA-05 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | catalogos reais |
| MA-06 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | Pinterest real |
| MA-07 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | conversao paga exige contas de anuncios |
| MA-08 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | Merchant/Meta reais |
| PED-01 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | zonas por UF/CEP, tarifas e transportadoras manuais |
| PED-02 | ARTIGO | IMPLEMENTADO-E-TESTADO | orderflow.test.js | rastreio por pedido |
| PED-03 | ARTIGO | IMPLEMENTADO-E-TESTADO | orderflow.test.js | 10 estados, efeitos idempotentes |
| PED-04 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | frete grátis e brindes por promoção |
| PED-05 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | clientes, histórico, busca, deduplicação, CSV e apagamento |
| PED-06 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | Melhor Envio real |
| PED-07 | ARTIGO | PARCIALMENTE-IMPLEMENTADO | commerce-ops.test.js, connready.test.js | conciliacao com fixture / Pix real ausente |
| PED-08 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | relatórios de vendas/clientes e funil |
| PED-09 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | webhooks de saída HMAC simulados |
| PED-10 | ARTIGO | IMPLEMENTADO-E-TESTADO | pending4.test.js | correção do e-mail do pedido com motivo, auditoria, recusa de e-mail alheio, sem exibir o e-mail anterior |
| LOJ-01 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | DNS real |
| LOJ-02 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | páginas institucionais |
| LOJ-03 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | menu da vitrine |
| LOJ-04 | ARTIGO | IMPLEMENTADO-E-TESTADO | themeengine.test.js, pending2.test.js | editor por seções/blocos, versões, prévia, publicação, biblioteca de 20 variações (visual não homologado) |
| LOJ-05 | ARTIGO | IMPLEMENTADO-E-TESTADO | tenancy.test.js | checklist = onboarding |
| LOJ-06 | ARTIGO | IMPLEMENTADO-E-TESTADO | tenancy.test.js | identidade na etapa 5 |
| LOJ-07 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js, pending2.test.js | Live View local com geografia e modo TV |
| LOJ-08 | ARTIGO | IMPLEMENTADO-E-TESTADO | pending4.test.js | meta de verificação do Google na vitrine e no tema; a verificação efetiva é feita pelo Google |
| LOJ-09 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | formulário de contato com honeypot |
| LOJ-10 | ARTIGO | IMPLEMENTADO-E-TESTADO | market.test.js | vídeos (YouTube/Vimeo/arquivo https), stories e vitrines shoppable validados no servidor; LIBERADO a partir do Plus por decisão do proprietário (04/12/2026) |
| LOJ-11 | ARTIGO | IMPLEMENTADO-E-TESTADO | market.test.js | biblioteca de 7 widgets tipados e personalizáveis, posicionamento e render com escape; LIBERADO a partir do Plus por decisão do proprietário (04/12/2026) |
| ACC-01 | ARTIGO | IMPLEMENTADO-E-TESTADO | tenancy.test.js | funcionários, convites, perfis |
| ACC-02 | ARTIGO | IMPLEMENTADO-E-TESTADO | support.test.js, sec-server.test.js | ajuda pública sem enumerar usuários, troca de senha (senha atual, política, MFA fresco, encerra outras sessões), recuperação assistida com código de uso único |
| ACC-03 | ARTIGO | PARCIALMENTE-IMPLEMENTADO | operator.test.js | cobranca SaaS simulada / cobranca real exige PSP e precos |
| ACC-04 | ARTIGO | IMPLEMENTADO-E-TESTADO | support.test.js | alteração de credenciais: senha (ACC-02) e credenciais de integração com rotação e máscara (PG-06) |
| ACC-05 | ARTIGO | IMPLEMENTADO-E-TESTADO | operator.test.js | convide e ganhe: código, antifraude, carência, pagamento manual simulado; bônus só com regra do proprietário |
| ACC-06 | ARTIGO | IMPLEMENTADO-E-TESTADO | tenancy.test.js | multiloja |
| ACC-07 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | atendimento humano real |
| ACC-08 | ARTIGO | IMPLEMENTADO-E-TESTADO | tenancy.test.js, operator-provision.test.js | bloqueio e suspensão |
| ACC-09 | ARTIGO | DEPENDENTE-DE-DECISAO | — | taxa Pix depende de precos (Q12/Q28) |
| ACC-10 | ARTIGO | IMPLEMENTADO-E-TESTADO | sec-server.test.js | 2FA TOTP |
| COM-01 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | e-mails automáticos simulados (queued_simulated) |
| COM-02 | ARTIGO | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | recuperação de carrinho com consentimento (simulado) |
| COM-03 | ARTIGO | BLOQUEADO-POR-TERCEIROS | — | WhatsApp real |
| NAV-01 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js, dashboard.test.js, navigation.test.js | Dashboard por período (Hoje/Ontem/Semana/Mês/Ano/Tudo, UTC-3), vendas, sessões LIVE, ações rápidas, aprovação por método, série horária, pedidos recentes, carrossel e guia inicial dispensável; painel original preservado; |
| NAV-02 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | exportar/importar CSV, edicao em massa com previa, colecoes, tags; JSON/Shopify/Nuvemshop de origem ausentes |
| NAV-03 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | rastreio individual e em massa (CSV); motor orderflow preservado |
| NAV-04 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | varredura, recuperacao com consentimento (simulada) |
| NAV-05 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | busca, dedup, mensagens (simuladas), CSV, apagamento |
| NAV-06 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | operator.test.js, themeengine.test.js, pending2.test.js | motor próprio versionado + biblioteca de 20 variações + painel Master (ADM-08) + SSR; subconjunto Liquid documentado em LIQUID-SUBSET.md (compatibilidade com Shopify NÃO afirmada) |
| NAV-07 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | manual e por regra; excluir colecao nao exclui catalogo |
| NAV-08 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | CRUD + render publico previa |
| NAV-09 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | menu principal; rodape/rastreio HTML personalizado nao implementados |
| NAV-10 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js, pending3.test.js, pending4.test.js | preferências da vitrine, limites de carrinho (pedido mínimo, itens, quantidade), proteção por senha com bloqueio por tentativas, verificação Google e imagem SEO global (https) |
| NAV-11 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commercial.test.js, pending2.test.js | moderação e importação de avaliações reais (atestado, dry-run, desfazer); não há geração de avaliações (não inventar depoimentos) |
| NAV-12 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js, pending2.test.js | eventos locais, grade por UF (aproximada por prefixo de CEP) e modo TV; sem mapa cartográfico |
| NAV-13 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js, pending1.test.js | One Step, bump/upsell/downsell, biblioteca ADM-09, editor CHK-02 (modelo digital e 3 físicos, botão, aviso, entrega, pagamento, pós-pagamento, pré-visualização por dispositivo, links), parcelamento/Pix |
| NAV-14 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | zonas/tarifas/frete gratis; SuperFrete/Melhor Envio reais bloqueados |
| NAV-15 | COMPLEMENTAR | PARCIALMENTE-IMPLEMENTADO | operator.test.js | contrato DNS/SSL simulado / DNS real bloqueado |
| NAV-16 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | previa, ativacao confirmada, desempenho |
| NAV-17 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | oferta pre-pagamento no mesmo pedido |
| NAV-18 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | upsell/downsell configuráveis; aceite (com consentimento) abre nova sessão de checkout pós-aprovação |
| NAV-19 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | brinde real a preco 0 (extensao: reserva de estoque) |
| NAV-20 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js, pending3.test.js | vendas/clientes/funil + construtor (tipos, filtros, colunas, relatórios salvos, CSV/JSON, dado pessoal só com permissão) |
| NAV-21 | COMPLEMENTAR | PARCIALMENTE-IMPLEMENTADO | commerce-ops.test.js | configuracao e manifesto / nenhum pixel real ativado |
| NAV-22 | COMPLEMENTAR | PARCIALMENTE-IMPLEMENTADO | commerce-ops.test.js, pending1.test.js | contrato, saude, regras, contingencia, high-ticket, parcelamento/Pix / gateways reais bloqueados |
| NAV-23 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | tenancy.test.js | convites/perfis RBAC por loja (alem do escopo restrito da referencia) |
| NAV-24 | COMPLEMENTAR | DEPENDENTE-DE-DECISAO | operator.test.js | simulado / valores e taxas dependem de decisao; nada e cobrado |
| NAV-25 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | commerce-ops.test.js | HMAC, anti-SSRF, entrega simulada |
| NAV-26 | COMPLEMENTAR | PARCIALMENTE-IMPLEMENTADO | commerce-ops.test.js | templates com variaveis permitidas / envio simulado |
| NAV-27 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | integ2.test.js, integ3.test.js, intl.test.js, operator.test.js, pending3.test.js, apps.test.js | catálogo de apps com escopo/versão/revogação, fixar no menu, revisão Master e OAuth; conectores reais bloqueados |
| NAV-28 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | operator.test.js | mecanismo implementado (codigo, antifraude, carencia, pagamento manual simulado); bonus so com regra do proprietario |
| NAV-29 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | pending3.test.js | campanhas (criar, aprovar por outra pessoa, enviar simulado com opt-out e idempotência); envio real bloqueado (VAPID/serviço de push) |
| KRA-01 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | kraken.test.js, kraken-widget.test.js | Widget funcional (botão inferior direito + atalho no cabeçalho; abas Início/Mensagens/Notícias/Ajuda; atalhos reais; sem modelo não inventa resposta; anexos declarados indisponíveis); sem personalização estética; Chromiu |
| KRA-02 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | kraken.test.js, kraken-widget.test.js | Checklist guiado (11 etapas) com rota exata, progresso real e preparação de alteração por proposta com diff; não conecta, não publica, não cobra |
| KRA-03 | COMPLEMENTAR | PARCIALMENTE-IMPLEMENTADO | kraken.test.js, pending3.test.js | criar/editar produto por proposta, rascunho por texto, auditoria de imagem/ALT / geracao/edicao de imagem por IA bloqueada (sem modelo autorizado) |
| KRA-04 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | kraken.test.js, kraken-widget.test.js | Consultar, criar, editar (diff), ativar/pausar com validação de vigência/valor e prévia, desempenho; ativação só por proposta confirmada |
| KRA-05 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | kraken.test.js | consultas reais e lista de separacao; acoes de alto impacto recusadas |
| KRA-06 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | kraken.test.js | vendas com comparacao, top produtos, compradores; fundamentado no Commerce |
| KRA-07 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | kraken.test.js | ferramentas de tema (listar, estrutura, previa, editar rascunho com confirmacao); publicar bloqueada |
| KRA-08 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | kraken.test.js | catalogo tipado JSON Schema + descritor MCP interno; nenhuma chamada a Nuvemshop |
| KRA-09 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | kraken.test.js | endpoint autenticado, contexto de loja, propostas/confirmacao idempotente, auditoria, retencao; adaptador de modelo ausente (inferencia real BLOQUEADA) |
| KRA-10 | COMPLEMENTAR | IMPLEMENTADO-E-TESTADO | kraken.test.js, kraken-widget.test.js | Testes backend (2 lojas, 2 papéis, modelo indisponível/falho, escopo, idempotência, logs sem segredo, rascunho por texto com campos incertos, foto bloqueada) + Chromium do widget; HOMOLOGAÇÃO do proprietário não concedid |

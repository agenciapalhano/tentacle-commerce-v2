# Matriz de rastreabilidade — Tentacle Full Commerce V01

Gerada por `scripts/traceability.mjs` a partir de `requisitos-fonte.json` e `status.txt`. Nenhum item está HOMOLOGADO-PRIVADO; Q50 permanece NO-GO comercial.

## Resumo

| Grupo | EXISTENTE-VERIFICADO | PARCIAL | AUSENTE | BLOQUEADO | IMPLEMENTADO-NÃO-HOMOLOGADO | HOMOLOGADO-PRIVADO |
|---|---|---|---|---|---|---|
| Q | 3 | 9 | 0 | 6 | 32 | 0 |
| NUV | 0 | 2 | 0 | 5 | 28 | 0 |
| ADM | 0 | 1 | 0 | 0 | 16 | 0 |
| ARTIGO | 2 | 3 | 0 | 16 | 40 | 0 |

## Q

| ID | Requisito | Status | Testes | Observação |
|---|---|---|---|---|
| Q01 | Comparar política com R03; modelo personalizado sem substituição por pacote genérico. | IMPLEMENTADO-NÃO-HOMOLOGADO | RTR-01, RTR-02, ENT-01, SUB-01, SUB-12 | catálogo dos seis planos conferido automaticamente contra a matriz quantitativa e a distribuição por plano do Caderno R03; plano só muda por Master/pagamento autenticado |
| Q02 | Novo lojista cadastra e configura loja sem intervenção de agência; onboarding e suporte IA disponíveis conform | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-03, TEN-04 | onboarding 7 etapas + convites + loja básica (tenancy.js); suporte IA bloqueado (Q41) |
| Q03 | Validar jornadas individual e corporativa com permissões e capacidades correspondentes; metas de escala a defi | PARCIAL | TEN-01, TEN-07 | organização merchant/operator; jornada corporativa sem SSO |
| Q04 | Conferir modalidades configuráveis contra Q05, sem omissões. | IMPLEMENTADO-NÃO-HOMOLOGADO | LIM-04, COM-01 | 15 modalidades do Q05 listadas com estado real e evidência; só implementadas/parciais podem ser declaradas; demais bloqueadas |
| Q05 | Demonstrar cada modalidade B2C/B2B/D2C, marketplace próprio, dropshipping nacional/internacional, físicos/digi | PARCIAL | COM-01, COM-03, CAT-02, DRP-01, ATA-01, MKP-02 | B2C; digitais (somente metadados) e dropshipping com fixture; B2B/atacado e marketplace próprio implementados (Q45/Q48, não homologados) |
| Q06 | Loja BR em BRL/português; configuração regional independente sem habilitar países não homologados. | PARCIAL | COM-01, INT-01 | BRL/pt-BR padrão; idiomas, moedas de exibição e mercados por loja (Q46) sem cobrança internacional |
| Q07 | Catálogo de receitas configurável e segregado conforme Q08; sem tarifa implícita. | IMPLEMENTADO-NÃO-HOMOLOGADO | REV-01, REV-02, REV-04 | catálogo de receitas configurável e segregado por fonte (17), sem tarifa implícita; todos os valores são parâmetros inativos até aprovação |
| Q08 | Conciliar as 17 fontes R03: assinatura, comissão, temas, templates, apps próprios, comissão apps terceiros, IA | IMPLEMENTADO-NÃO-HOMOLOGADO | REV-01, REV-02, REV-03, REV-04, ADS-01 | 17 fontes do R03 conciliadas: assinaturas mensais e anuais/prepagas separadas + publicidade patrocinada interna (campanhas, revisão, cliques deduplicados, cobrança simulada); a lacuna anterior (17ª fonte) foi corrigida |
| Q09 | Cadastro inicial segue Q10; nenhuma contratação paga automática sem consentimento. | IMPLEMENTADO-NÃO-HOMOLOGADO | REV-07, TEN-03, SUB-04, SUB-09 | nenhuma contratação paga sem consentimento explícito quando há preço aprovado; cadastro não cobra nada |
| Q10 | Cadastro gratuito, sandbox separado, loja básica e reativação preservada; negar trial pago/premium/app e demo  | IMPLEMENTADO-NÃO-HOMOLOGADO | DEM-01, DEM-02, LIM-10, TEN-03, COM-04, SUB-05, SUB-10 | demonstração visual autenticada (loja realm=demo, token temporário somente leitura, sem pedidos/pagamentos, trial nunca em produção); não libera recurso comercial pago |
| Q11 | Verificar que regra histórica de comissão Free não é aplicada; Q12 prevalece. | IMPLEMENTADO-NÃO-HOMOLOGADO | REV-02, REV-05 | regra histórica de comissão Free não é aplicada (Q12 prevalece), testado |
| Q12 | Free sem mensalidade/comissão, subdomínio e hospedagem; pagos distinguem domínio Cloud/externo; bloquear cobra | IMPLEMENTADO-NÃO-HOMOLOGADO | REV-04, REV-05 | Free sem mensalidade/comissão; mensalidade distingue domínio Cloud e externo por parâmetro (valores, renovação e propriedade do domínio pendentes do proprietário) |
| Q13 | Pay prioritária; Free/Essential não ativam gateway externo; demais respeitam Q22. | BLOQUEADO | INT-01 | Pay: PSP real bloqueado (sem contrato/credencial) |
| Q14 | Envios prioritária; Free/Essential não ativam logística externa; demais respeitam Q23. | BLOQUEADO | INT-01 | Envios: transportadora real bloqueada |
| Q15 | Provisionar capacidade por plano com Cloud central e DNS/SSL comprovados; falha não marca loja pronta. | BLOQUEADO | — | Cloud central/DNS/SSL reais sem contrato; apenas simulação |
| Q16 | Catálogo contém exatamente seis planos fixos; criação dinâmica recusada. | EXISTENTE-VERIFICADO | ENT-01 | exatamente seis planos; criação dinâmica recusada |
| Q17 | Nomes Free, Essential, Plus, Business, Corporate, Enterprise; não usar três planos legados. | EXISTENTE-VERIFICADO | ENT-01 | nomes Free..Enterprise |
| Q18 | Cinco pagos oferecem mensal/trimestral/semestral/anual; Free não gera fatura de assinatura. | PARCIAL | ENT-01, ADM-05 | periodicidade e faturas SIMULADAS (billing/run); sem cobrança real |
| Q19 | Descontos só após custos/margens e aprovação registrada; simulação não vira preço. | IMPLEMENTADO-NÃO-HOMOLOGADO | REV-04 | desconto só aprovado com referência de análise de custos/margens; simulação nunca vira preço |
| Q20 | Comissão regressiva e Pay obrigatório nos dois primeiros; taxa processamento separada. | IMPLEMENTADO-NÃO-HOMOLOGADO | REV-05 | comissão regressiva Essential > Plus > Business validada na aprovação; percentuais pendentes |
| Q21 | Free/Corporate/Enterprise zero; Essential > Plus > Business; percentuais pendentes. | IMPLEMENTADO-NÃO-HOMOLOGADO | REV-05 | Free/Corporate/Enterprise isentos (recusa valor ≠ 0); percentuais pendentes |
| Q22 | Limites externos 0/0/5/10/20/30; Pay fora da contagem; negar excedente e conector não homologado. | IMPLEMENTADO-NÃO-HOMOLOGADO | LIM-22, ENT-01, CEN-04, SUB-11 | limite de gateways externos aplicado (Pay/fixture fora da contagem); conector real fica bloqueado sem credenciais |
| Q23 | Limites 0/0/5/10/20/ilimitado; Envios fora da contagem; exigir homologação. | IMPLEMENTADO-NÃO-HOMOLOGADO | LIM-22, ENT-01, SUB-11 | limite de transportadoras externas aplicado (manual/fixture fora da contagem); homologação real é externa |
| Q24 | Todos os planos acessam marketplace externo somente via Hub; assinatura e franquia independentes; benefícios p | BLOQUEADO | — | Hub de marketplace externo sem benefícios aprovados |
| Q25 | Importar progressivamente produtos; categorias/imagens; clientes/estoque; pedidos/histórico/SEO/redirects; val | IMPLEMENTADO-NÃO-HOMOLOGADO | COM-02, IMP-01, CAT-01, MIG-01 | importação/exportação CSV de catálogo e clientes; migração com redirects 301 e SEO de origem (dry-run, desfazer) |
| Q26 | Temas inclusos progressivos, comunitários com licença compatível e premium próprios; venda avulsa pendente. | IMPLEMENTADO-NÃO-HOMOLOGADO | MKT-01, THM-02, RTR-02 | biblioteca de temas + venda avulsa AUTORIZADA pelo proprietário (04/12/2026): autoria, revisão Master, licença, aplicar; preço/comissão continuam propostas inativas e licença paga fica pending_payment (sem cobrança) |
| Q27 | Verificar editor visual básico/completo, CSS, Liquid/HTML/CSS/JS, componentes/versões, APIs por plano; publica | EXISTENTE-VERIFICADO | ENT-03 | gradação cumulativa verificada no construtor |
| Q28 | Instalar/atualizar/remover app homologado em ambiente de teste; permissões revogadas, catálogo e cobrança conf | IMPLEMENTADO-NÃO-HOMOLOGADO | MKT-02, APP-01, APP-02 | App Store com apps próprios e de terceiros (manifesto declarativo, revisão, consentimento de escopos, fila sem envio); comissão como parâmetro pendente do proprietário |
| Q29 | Free sem API própria; Essential produtos/estoque/pedidos; Plus webhooks/OAuth; Business avançada; Corporate lo | IMPLEMENTADO-NÃO-HOMOLOGADO | APP-01, INT-01, API-01, NTF-01 | chaves de API com escopo, OpenAPI, webhooks simulados e OAuth 2.0 (code+PKCE, escopos não administrativos, tokens de 1 h); sem portal público/marketplace de terceiros |
| Q30 | Uma conta, duas lojas: dados, estoque, cobrança e permissões separados; ação em A não altera B. | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-01, TEN-02 | duas lojas por conta, dados/estoque/permissões independentes; cobrança separada ausente |
| Q31 | Limites usuários incluindo dono 1/3/5/15/30/ilimitado; MFA, papéis e auditoria; adicional autorizado. | IMPLEMENTADO-NÃO-HOMOLOGADO | LIM-31, ENT-01, ENT-02, TEN-07, SUB-11 | limite de usuários (incluindo o titular) aplicado no convite e na reativação; assento adicional só pela operadora, com motivo e auditoria (sem preço) |
| Q32 | Limites produtos 100/500/2000/10000/50000/ilimitado; variantes/mídia separados; testar limite e excedente. | IMPLEMENTADO-NÃO-HOMOLOGADO | LIM-32, ENT-01, ENT-02, SUB-11 | cota de produtos aplicada e auditada; variantes e mídia não consomem a cota |
| Q33 | Pedidos/mês 100/500/2000/10000/50000/ilimitado; adicional e contagem independente Hub; duplicata não consome d | IMPLEMENTADO-NÃO-HOMOLOGADO | LIM-33, ENT-01, ADM-05, SUB-11 | limite mensal e replay idempotente; franquia adicional via concessão do Master (preço pelo parâmetro addons, pendente); contagem independente do Hub |
| Q34 | 500MB/3/10/25/50/100GB; alertas 70/85/95/100%; no limite bloquear upload, não vendas; backup separado. | IMPLEMENTADO-NÃO-HOMOLOGADO | STO-01, STO-02, STO-03, ENT-01, USG-01 | armazenamento medido em bytes (ativos, código, versões de tema), cotas oficiais 500MB/3/10/25/50/100GB aplicadas a uploads e código; vendas nunca bloqueadas; alertas 70/85/95/100 |
| Q35 | Conferir progressão meta/URL/sitemap/robots, GSC/estruturados/canonical/redirect, auditoria/keywords/Merchant, | PARCIAL | MKT-04, ANA-03, CON-01 | feeds Google/Meta locais; sem GSC/Merchant reais  |
| Q36 | Créditos 50/200/500/1500/5000/15000; recarga, reserva e débito único; custo/validade pendentes; sem fallback p | BLOQUEADO | — | IA/OpenRouter 401; créditos sem custo definido |
| Q37 | Validar progressão cupons/cadastro, carrinho/e-mail/segmentação, CRM/WhatsApp/avaliações, funis/fidelidade/cas | PARCIAL | MKT-05, MKT-01, COM-06, CON-01 | jornadas e recuperação com envio SIMULADO; e-mail/WhatsApp reais ausentes  |
| Q38 | Checkout responsivo One Step; identidade progressiva, campos/bump, upsell/downsell/A-B, regras e APIs por plan | IMPLEMENTADO-NÃO-HOMOLOGADO | CHK-01, CHK-02, PRM-01, PAY-01 | One Step, bump/upsell/downsell, biblioteca, experimentos A/B de checkout, roteamento de pagamento por regra e editor completo (CHK-02); modelos adicionais seguem o plano (Corporate+) |
| Q39 | Conferir indicadores básicos, ticket/conversão, GA4/funil/exportação, CAC/LTV/ROAS/coortes, previsão/multicana | PARCIAL | MKT-03, ANA-03, CON-01 | funil, atribuição e relatórios internos; GA4/BI ausentes  |
| Q40 | Cadastro fiscal/NCM, NF-e/XML/DANFE, NFC-e/cancelamento/correção, lote/contabilidade, CNPJs autorizados, ERP/A | IMPLEMENTADO-NÃO-HOMOLOGADO | FIS-01, FIS-02, FIS-03, FIS-04 | REINCLUÍDO: Central Fiscal — cadastro/multiestabelecimento, NCM/CFOP, regras de tributação, NF-e/NFC-e SIMULADAS (XML/DANFE em JSON, sem valor legal), cancelamento, carta de correção, devolução, lote, automação e exportação contábil; transmissão SEFAZ → 423 (depende de certificado, fornecedor homologado e regras validadas por contador). Não homologado |
| Q41 | IA primeira camada, chamados, prioridade, especialista, SLA e dedicado conforme plano; escalonamento registrad | PARCIAL | ADM-12, CON-01 | chamados com resposta e nota interna; SLA e canais externos ausentes  |
| Q42 | SSL/MFA/isolamento/backup em todos; sessões, auditoria, restauração, SSO e governança progressivos; restauraçã | PARCIAL | CEN-01, TEN-04, TEN-05, CON-01 | MFA, auditoria, isolamento; SSO/restauração isolada ausentes  |
| Q43 | Vencimento, suspensão após tolerância aprovada, preservação, migração Free elegível, pagamento conciliado e no | IMPLEMENTADO-NÃO-HOMOLOGADO | ADM-05 | ciclo de vida: past_due/grace/suspended/reativação com dados preservados (simulado, sem cobrança) |
| Q44 | Estoque básico/movimentos, fornecedores e 3 locais, 10/transferência/lotes, 30/CD/reposição, ilimitado/WMS; co | IMPLEMENTADO-NÃO-HOMOLOGADO | STK-01, STK-02, STK-03, STK-04, STK-05, STK-06, STK-07 | locais, saldos, transferências, lotes/validade (FEFO), fornecedores, reposição, pedidos de compra (sem envio real) e WMS (bins, ondas, picking, contagens); limites por plano |
| Q45 | CPF/CNPJ, atacado/mínimo, tabelas/grupos/orçamento, catálogos/representantes/aprovação, portal/crédito/contrat | IMPLEMENTADO-NÃO-HOMOLOGADO | ATA-01, ATA-02, ATA-03, ATA-04 | REINCLUÍDO: contas corporativas, tabelas/grupos de preço por faixa, pedido mínimo, orçamentos com negociação, catálogos exclusivos, contratos, representantes/comissão, hierarquia de aprovação e portal por token. Crédito é limite interno (sem cobrança). Não homologado |
| Q46 | BRL/português, destinos, 3 idiomas/moedas, 10/10, mercados/domínios/tributos, Enterprise sem limite comercial  | IMPLEMENTADO-NÃO-HOMOLOGADO | INT-01, INT-02, INT-03 | REINCLUÍDO: idiomas, moedas de exibição, mercados e preços regionais, tradução manual publicável, destinos/logística internacional e configuração tributária; países só com autorização do proprietário (BR padrão); tradução por IA → 423; sem cobrança internacional (liquidação BRL). Não homologado |
| Q47 | Venda manual, caixa, 3 PDVs, 10/trocas/retirada, 30/filiais, ilimitado/ERP; conciliar estoque/fiscal; offline/ | IMPLEMENTADO-NÃO-HOMOLOGADO | POS-01, POS-02, POS-03, POS-04 | REINCLUÍDO: frente de caixa (sessões, troco, sangria/suprimento, fechamento), vendedores e comissão, trocas/devoluções, retirada com código, filiais com estoque próprio, clientes unificados e relatórios por canal. Cartão/Pix registrados manualmente; sem dispositivo/offline. Não homologado |
| Q48 | Free/Essential módulo avulso; 10/50/250/ilimitado vendedores; pedidos multivendedor, frete, disputas e repasse | IMPLEMENTADO-NÃO-HOMOLOGADO | MKP-01, MKP-02, MKP-03 | REINCLUÍDO: vendedores com homologação, painel independente por token, aprovação de anúncios, comissões por regra, pedidos multivendedor com split por item, frete individual, avaliações, devoluções e disputas; razão e repasses SIMULADOS (execução real → 423). Comissões sem valor padrão. Não homologado |
| Q49 | Digitais/serviços, entrega/agendamento, licenças/recorrência, membros/cursos, proteção e APIs progressivas; li | IMPLEMENTADO-NÃO-HOMOLOGADO | DGT-01, DGT-02, DGT-03, DGT-04, DGT-05 | digitais com licenças/ativações/revogação, serviços e agendamentos, assinaturas do lojista (evento autenticado do gateway), cursos e área de membros; hospedagem de binários/vídeo bloqueada por ordem (URLs https do lojista); acesso por plano depende de aprovação do proprietário |
| Q50 | Evidências dos 50 requisitos, UX desktop/mobile, segurança, desempenho, recuperação, contratos e custos; pilot | BLOQUEADO | — | NO-GO comercial mantido; piloto/publicação exigem autorização |

## NUV

| ID | Requisito | Status | Testes | Observação |
|---|---|---|---|---|
| NUV-001 | Conector Nuvorafy, apenas se API oficial autorizada e contrato disponível. PEND. | BLOQUEADO | — | conector exige API oficial autorizada |
| NUV-002 | Importador WBuy, com formato e direitos de uso verificados. DOC. | BLOQUEADO | IMP-01 | importador WBuy sem formato/direitos verificados |
| NUV-003 | Extensão comercial Chrome com escopo e importação revisável. OBS/DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | EXT-01 | extensão própria MV3 (pasta extension/) para importação autorizada: consentimento, token temporário, staging revisável, sem rastreio automático; não é raspagem em massa |
| NUV-004 | Link de checkout por produto/variante, com validação no servidor. DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | LNK-01 | link de carrinho/produto com 1 a 20 itens, validado, público sem dado pessoal, contagem de acessos e revogação |
| NUV-005 | Link de carrinho múltiplo e preservação UTM autorizada. DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | LNK-01 | carrinho com vários itens por link (cupom opcional); resolução pública e revogação |
| NUV-006 | Checkout de produto digital, entrega/acesso conforme modelo. DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | DIG-01 | checkout digital: sem frete, licença reservada na captura, download por link temporário após pedido+e-mail; armazenamento de binário não incluído |
| NUV-007 | Roteamento financeiro por valor, modalidade e capacidade. DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | PAY-01 | roteamento por regra/valor com contingência (provedores fixture) |
| NUV-008 | Contingência de PSP com reconciliação e idempotência. DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | PAY-01 | contingência de provedor por saúde (fixture) |
| NUV-009 | Seleção granular de payload de webhook. DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | PAY-01 | webhooks de saída assinados e simulados; seleção de campos do payload por endpoint (fields) |
| NUV-010 | Jornadas de recuperação comercial com consentimento e dedup. DOC. | PARCIAL | MKT-05, COM-06, CON-01 | jornadas/consentimento; envio real ausente  |
| NUV-011 | Contingência de números de WhatsApp com autorização. DOC. | BLOQUEADO | — | WhatsApp real sem autorização |
| NUV-012 | Live View de comércio com eventos minimizados. OBS. | IMPLEMENTADO-NÃO-HOMOLOGADO | ANA-03 | Live View baseada em eventos locais |
| NUV-013 | Modo TV para operação. DOC/PEND. | IMPLEMENTADO-NÃO-HOMOLOGADO | ANA-04 | modo TV: agregados (online, carrinhos, pedidos e receita 24 h, UF), atualização de 15 s, sem dado pessoal; interface testada em Chromium |
| NUV-014 | Geografia de visitas com privacidade; validar origem. PEND. | IMPLEMENTADO-NÃO-HOMOLOGADO | ANA-04 | geografia por UF a partir do prefixo de CEP informado (tabela local; aproximada, sem IP nem geolocalização) |
| NUV-015 | Revisão visual/diff de alterações propostas por IA. DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | COM-05, KRA-13 | rascunho de IA só com revisão humana; prévia antes/depois (diff campo a campo) no widget e na tela do Kraken |
| NUV-016 | Reversão individual de campos e rollback da release. DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | THM-06 | versões, diff por campo, restauração e reversão do tema ativo (testado) |
| NUV-017 | Conector CJ Dropshipping, de responsabilidade do Tentacle Drop, sujeito a contrato. DOC. | BLOQUEADO | — | CJ/Tentacle Drop sujeito a contrato (DEC-01) |
| NUV-018 | Mapeamento de SKU/variantes de fornecedores. DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | DRP-01 | mapeamento SKU fornecedor/variantes (fixture CJ) |
| NUV-019 | Encaminhamento de pedidos com aprovação e dedup. DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | DRP-01 | encaminhamento SIMULADO com aprovação separada |
| NUV-020 | Pagamento de fornecedor com autorização explícita. DOC. | BLOQUEADO | — | pagamento de fornecedor exige autorização |
| NUV-021 | Sincronização de rastreio e edição em massa. OBS/DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | ORD-01, SHP-02 | rastreio individual, em massa (CSV) e sincronização do fornecedor fixture |
| NUV-022 | App fixável em menu, escopo e revogação. DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | NTF-01 | fixar apps no topo do menu (até 10; só instalados) |
| NUV-023 | Portal de integração de terceiros, OpenAPI/versionamento próprios. OBS/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | STU-01, API-01, NTF-01 | OpenAPI, chaves por loja e OAuth 2.0 PKCE com cadastro de clientes no painel; sem portal público |
| NUV-024 | Parcelamento e Pix consistentes entre vitrine e checkout. OBS/DOC. | IMPLEMENTADO-NÃO-HOMOLOGADO | PAY-02 | parcelamento (sem juros exato ou tabela Price) e desconto Pix configuráveis, cotação e confirmação consistentes; liquidação real depende do PSP (bloqueado) |
| NUV-025 | Assistente contextual e encaminhamento humano. OBS/DOC. | PARCIAL | KRA-10 | contratos, ferramentas tipadas, permissões e testes; inferência real bloqueada (sem modelo autorizado) |
| NUV-026 | Onboarding Engine completo, incluindo etapas adaptativas e rascunho. OBS/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-03 | onboarding 7 etapas; adaptativo ausente |
| NUV-027 | Catálogo família/preset/demo/instalação com classificação de segmento. OBS/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | THM-05, THM-06 | biblioteca 4 famílias x 5 variações e instalação (rótulos de referência; visual não homologado) |
| NUV-028 | Editor de seções: árvore, canvas, propriedades, arraste, visibilidade. OBS/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | THM-06 | editor por seções/blocos, ordenação, globais, grupos (API + interface testada em Chromium) |
| NUV-029 | Preview privado desktop/tablet/mobile, sem vazamento de rascunho. OBS/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | THM-06 | prévia por token de 10 min, desktop/mobile, noindex |
| NUV-030 | Provisionamento idempotente, privado e checklist pós-onboarding. CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-03 | confirmação = provisionamento privado idempotente |
| NUV-031 | Billing de comissão/ciclos, estorno e status de inadimplência. OBS/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | REV-02, REV-06 | faturamento simulado de comissão com estorno por reembolso (idempotente); percentuais pendentes |
| NUV-032 | Controle multiloja com escopo e separação de identidade. OBS/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-01, TEN-02, TEN-07 | controle multiloja com escopo |
| NUV-033 | Biblioteca de notificações/push e status operacional. OBS/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | COM-06 | templates/jornadas/histórico com envio simulado |
| NUV-034 | Temas autorais com revisão, versionamento, licença e compatibilidade. DOC/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | THM-05, THM-06 | temas autorais (20) versionados no motor próprio; sem importação de temas de terceiros |
| NUV-035 | Importação/migração por plataforma com manifesto de capacidades e relatório de perdas. OBS/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | NUV-035, THM-03, IMP-01 | manifesto de capacidades do importador e relatório de perdas por pacote (campos descartados, seções ignoradas, limitações permanentes) |

## ADM

| ID | Requisito | Status | Testes | Observação |
|---|---|---|---|---|
| ADM-01 | Dashboard Master | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-06 | overview Master com indicadores reais; receita/GMV ausentes |
| ADM-02 | Lojistas | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-06 | lista/ficha de organizações; chamados ausentes |
| ADM-03 | Multiloja | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-06 | catálogo global de lojas com bloqueio |
| ADM-04 | Usuários e permissões | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-04, TEN-05, TEN-06 | convites, suspensão, revogação; sessões ausentes |
| ADM-05 | Planos e limites | IMPLEMENTADO-NÃO-HOMOLOGADO | ADM-05, SUB-02, SUB-03, SUB-06, SUB-08 | planos, preços só após decisão registrada, simulação de troca de plano; atribuição manual, concessões, suspensão/reativação com MFA e auditoria |
| ADM-06 | Financeiro da operadora | IMPLEMENTADO-NÃO-HOMOLOGADO | ADM-05 | MRR/GMV/faturas simulados; sem gateway nem cobrança |
| ADM-07 | Inadimplência e ciclo de vida | IMPLEMENTADO-NÃO-HOMOLOGADO | ADM-05 | dunning idempotente, grace, suspensão e reativação |
| ADM-08 | Biblioteca de temas | IMPLEMENTADO-NÃO-HOMOLOGADO | TML-01 | Master: ativar/desativar, plano mínimo, destaque por variação; motivo + MFA; instalações existentes preservadas |
| ADM-09 | Biblioteca de checkout | IMPLEMENTADO-NÃO-HOMOLOGADO | ADM-12 | biblioteca versionada de modelos de checkout; aplica como rascunho |
| ADM-10 | Integrações e gateways | IMPLEMENTADO-NÃO-HOMOLOGADO | TML-01, CEN-04 | Master: chave geral por conector e contagem de instâncias/lojas; motivo + MFA |
| ADM-11 | Aplicativos | IMPLEMENTADO-NÃO-HOMOLOGADO | TML-01, APP-01 | Master: revisão/suspensão de apps (suspende instalações e bloqueia novas); motivo + MFA |
| ADM-12 | Suporte | IMPLEMENTADO-NÃO-HOMOLOGADO | ADM-12 | suporte com notas internas e isolamento por loja |
| ADM-13 | Comunicação | IMPLEMENTADO-NÃO-HOMOLOGADO | ADM-12 | avisos da operadora registrados como queued_simulated |
| ADM-14 | IA | IMPLEMENTADO-NÃO-HOMOLOGADO | ADM-12, KRA-10 | chave geral, ferramentas desligáveis e teto de créditos |
| ADM-15 | Infraestrutura | PARCIAL | ADM-12, CON-01 | domínios/DNS/SSL contratos simulados; infraestrutura real ausente  |
| ADM-16 | Segurança e auditoria | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-06 | busca de auditoria com filtros |
| ADM-17 | Privacidade e configurações | IMPLEMENTADO-NÃO-HOMOLOGADO | ADM-12 | solicitações de titular (exportar/apagar) e configurações |

## ARTIGO

| ID | Requisito | Status | Testes | Observação |
|---|---|---|---|---|
| PG-01 | Ativação Pix e visibilidade no checkout | BLOQUEADO | PAY-02 | Pix real exige PSP/contrato; lógica transacional Pix local implementada (desconto, expiração, alerta) |
| PG-02 | Cartão recusado ou em análise | IMPLEMENTADO-NÃO-HOMOLOGADO | PG-02, COM-04 | transações recusadas/em análise com motivo traduzido, histórico de tentativas, mensagem ao cliente editável; sem dado sensível |
| PG-03 | Conexão de gateway | BLOQUEADO | — | gateway real |
| PG-04 | Alerta por e-mail de falhas Pix | IMPLEMENTADO-NÃO-HOMOLOGADO | PAY-02 | alerta de Pix pendente/expirando e varredura manual; sem envio real |
| PG-05 | Catálogo e solicitação de provedor | IMPLEMENTADO-NÃO-HOMOLOGADO | PAY-01 | catálogo de provedores fixture/bloqueados |
| PG-06 | Credencial exposta no suporte | IMPLEMENTADO-NÃO-HOMOLOGADO | PG-06, CEN-01 | credenciais mascaradas (4 últimos), campo vazio preserva, rotação invalida a anterior, redação de segredos em texto de suporte |
| PG-07 | Conexões Mercado Pago, PagBank, Appmax | BLOQUEADO | — | conexões reais |
| PG-08 | Retentativa e high-ticket | PARCIAL | PAY-01, CON-01 | política de retentativa/contingência; reprocessamento real ausente  |
| PRO-01 | Cadastro, variações e estoque | EXISTENTE-VERIFICADO | COM-01 | cadastro/variantes/estoque |
| PRO-02 | Importação CSV e JSON | IMPLEMENTADO-NÃO-HOMOLOGADO | COM-02, RPT-01 | CSV de catálogo/clientes e relatórios em CSV/JSON (neutralização de fórmula) |
| PRO-03 | CJ Dropshipping | BLOQUEADO | — | CJ |
| PRO-04 | Migração de catálogo | IMPLEMENTADO-NÃO-HOMOLOGADO | MIG-01, IMP-01 | migração por pacote com dry-run, confirmação, redirects 301 e desfazer; leitura de plataformas específicas (WBuy) bloqueada sem formato/direitos |
| PRO-05 | Avaliações de produtos | IMPLEMENTADO-NÃO-HOMOLOGADO | REV-01 | moderação, importação de avaliações reais com atestado/dry-run/idempotência/desfazer, compra verificada; nenhuma avaliação é gerada |
| PRO-06 | Coleções e contagem zero | IMPLEMENTADO-NÃO-HOMOLOGADO | CAT-01 | coleções manuais e por regra |
| PRO-07 | Edição em massa | IMPLEMENTADO-NÃO-HOMOLOGADO | CAT-01 | edição em massa com prévia e idempotência |
| CHK-01 | Upsell após pagamento | IMPLEMENTADO-NÃO-HOMOLOGADO | CHK-01, PRM-01, DIG-01 | bump/upsell/downsell (upsell pós-aprovação abre nova sessão de checkout com consentimento explícito), entrega digital pós-pagamento |
| CHK-02 | Editor de checkout | IMPLEMENTADO-NÃO-HOMOLOGADO | CHK-02 | editor de checkout: modelo digital + 3 físicos, botão, aviso, entrega, pagamento (ordem/recusa), pós-pagamento, pré-visualização por dispositivo, links; preço sempre do servidor |
| CHK-03 | Cupons | IMPLEMENTADO-NÃO-HOMOLOGADO | PRM-01 | cupons/promoções com prévia e ativação confirmada |
| CHK-04 | Order bump | IMPLEMENTADO-NÃO-HOMOLOGADO | PRM-01 | order bump/upsell/downsell |
| MA-01 | GA4 e Google Ads | BLOQUEADO | — | GA4 real |
| MA-02 | Meta Pixel e CAPI | BLOQUEADO | — | Meta real |
| MA-03 | Pixels TikTok e Kwai | BLOQUEADO | — | pixels reais |
| MA-04 | UTM e Utmify | IMPLEMENTADO-NÃO-HOMOLOGADO | MKT-06, ANA-03 | atribuição UTM por evento |
| MA-05 | Catálogos Pinterest e TikTok | BLOQUEADO | — | catálogos reais |
| MA-06 | Pinterest Tag | BLOQUEADO | — | Pinterest |
| MA-07 | Conversão paga ausente | BLOQUEADO | — | conversão paga exige contas/credenciais das plataformas de anúncios (Google/Meta); nenhuma ativada |
| MA-08 | Google Merchant e catálogo Meta | BLOQUEADO | — | Merchant/Meta |
| PED-01 | Frete manual e regional | IMPLEMENTADO-NÃO-HOMOLOGADO | SHP-01 | zonas por UF/CEP, tarifas e transportadoras manuais |
| PED-02 | Código de rastreio | IMPLEMENTADO-NÃO-HOMOLOGADO | ORD-02 | rastreio por pedido |
| PED-03 | Estados e efeitos do pedido | IMPLEMENTADO-NÃO-HOMOLOGADO | ORD-01, ORD-03 | 10 estados, efeitos idempotentes |
| PED-04 | Frete grátis, brindes e mínimo | IMPLEMENTADO-NÃO-HOMOLOGADO | PRM-01 | frete grátis e brindes por promoção |
| PED-05 | Clientes e histórico | IMPLEMENTADO-NÃO-HOMOLOGADO | CUS-01, CUS-02 | clientes, histórico, busca, deduplicação, CSV e apagamento |
| PED-06 | Melhor Envio | BLOQUEADO | — | Melhor Envio real |
| PED-07 | Conciliação Pix pendente | PARCIAL | PAY-01, CON-01 | conciliação com fixture; Pix real ausente  |
| PED-08 | Relatórios e funil | IMPLEMENTADO-NÃO-HOMOLOGADO | ANA-03 | relatórios de vendas/clientes e funil |
| PED-09 | Webhooks de loja | IMPLEMENTADO-NÃO-HOMOLOGADO | PAY-01 | webhooks de saída HMAC simulados |
| PED-10 | Correção de e-mail de comprador | IMPLEMENTADO-NÃO-HOMOLOGADO | ORD-05 | correção do e-mail do pedido com motivo, auditoria, recusa de e-mail alheio, sem exibir o e-mail anterior |
| LOJ-01 | DNS e domínio personalizado | BLOQUEADO | — | DNS real |
| LOJ-02 | Páginas institucionais | IMPLEMENTADO-NÃO-HOMOLOGADO | SIT-01 | páginas institucionais |
| LOJ-03 | Menu da vitrine | IMPLEMENTADO-NÃO-HOMOLOGADO | SIT-01 | menu da vitrine |
| LOJ-04 | Tema e editor visual | IMPLEMENTADO-NÃO-HOMOLOGADO | THM-05, THM-06, TML-01 | editor por seções/blocos, versões, prévia, publicação, biblioteca de 20 variações (visual não homologado) |
| LOJ-05 | Checklist da loja | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-03 | checklist = onboarding |
| LOJ-06 | Identidade e logo | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-03 | identidade na etapa 5 |
| LOJ-07 | Live View e modo TV | IMPLEMENTADO-NÃO-HOMOLOGADO | ANA-03, ANA-04 | Live View local com geografia e modo TV |
| LOJ-08 | Verificação Google TXT | IMPLEMENTADO-NÃO-HOMOLOGADO | SIT-02 | meta de verificação do Google na vitrine e no tema; a verificação efetiva é feita pelo Google |
| LOJ-09 | Formulário de contato | IMPLEMENTADO-NÃO-HOMOLOGADO | SIT-01 | formulário de contato com honeypot |
| LOJ-10 | Vídeos, stories e atalhos | IMPLEMENTADO-NÃO-HOMOLOGADO | SHW-01 | vídeos (YouTube/Vimeo/arquivo https), stories e vitrines shoppable validados no servidor; LIBERADO a partir do Plus por decisão do proprietário (04/12/2026) |
| LOJ-11 | Widgets e código externo | IMPLEMENTADO-NÃO-HOMOLOGADO | WDG-01 | biblioteca de 7 widgets tipados e personalizáveis, posicionamento e render com escape; LIBERADO a partir do Plus por decisão do proprietário (04/12/2026) |
| ACC-01 | Funcionários | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-04, TEN-05 | funcionários, convites, perfis |
| ACC-02 | Problemas de login | IMPLEMENTADO-NÃO-HOMOLOGADO | ACC-02, SEC-01 | ajuda pública sem enumerar usuários, troca de senha (senha atual, política, MFA fresco, encerra outras sessões), recuperação assistida com código de uso único |
| ACC-03 | Cobrança SaaS | PARCIAL | ADM-05 | cobrança SaaS simulada; nada é cobrado |
| ACC-04 | Alteração de credenciais | IMPLEMENTADO-NÃO-HOMOLOGADO | ACC-02, PG-06 | alteração de credenciais: senha (ACC-02) e credenciais de integração com rotação e máscara (PG-06) |
| ACC-05 | Programa de indicações | IMPLEMENTADO-NÃO-HOMOLOGADO | ACC-05 | convide e ganhe: código, antifraude, carência, pagamento manual simulado; bônus só com regra do proprietário |
| ACC-06 | Multiloja | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-01, TEN-02 | multiloja |
| ACC-07 | Assistente e suporte humano | BLOQUEADO | — | assistente/suporte humano |
| ACC-08 | Bloqueio e suspensão | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-05, TEN-06 | bloqueio e suspensão |
| ACC-09 | Conciliação da taxa Pix | BLOQUEADO | — | taxa Pix depende de decisão de preços do proprietário (Q12/Q28) |
| ACC-10 | 2FA | EXISTENTE-VERIFICADO | SEC-01 | 2FA TOTP |
| COM-01 | E-mails automáticos | IMPLEMENTADO-NÃO-HOMOLOGADO | COM-06 | e-mails automáticos simulados (queued_simulated) |
| COM-02 | Recuperação de carrinhos | IMPLEMENTADO-NÃO-HOMOLOGADO | COM-06 | recuperação de carrinho com consentimento (simulado) |
| COM-03 | WhatsApp e jornadas | BLOQUEADO | — | WhatsApp real |

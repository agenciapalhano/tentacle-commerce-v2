# Auditoria individual — 163 requisitos principais + 39 complementares

Gerada por `node scripts/audit-requirements.mjs` em 2026-12-04. Colunas automáticas (código, API, persistência, segurança, interface) são **heurísticas** derivadas dos testes etiquetados, módulos importados e itens do menu; o **status** é o da matriz e nunca promove a "homologado". Nada nesta auditoria é homologação.

## Resumo

| Status | Qtde |
|---|---|
| PARCIAL | 34 |
| IMPLEMENTADO-NÃO-HOMOLOGADO | 125 |
| BLOQUEADO | 30 |
| EXISTENTE-VERIFICADO | 5 |
| AUSENTE | 8 |

| Tipo de pendência | Qtde |
|---|---|
| Bloqueio externo (credencial/contrato) | 27 |
| Concluído (não homologado) | 104 |
| Concluído (não homologado); limitação registrada | 19 |
| Decisão do proprietário | 24 |
| Existente verificado | 5 |
| Parcial; restante depende de terceiros/decisão | 23 |

Sem inconsistências (todo IMPLEMENTADO tem teste etiquetado existente).

## Itens

| ID | Grupo | Status | Tipo | Testes (tags) | API | Persist. | Segur. | UI | Nota |
|---|---|---|---|---|---|---|---|---|---|
| Q01 | Q | PARCIAL | Decisão do proprietário | ENT-01 | sim | — | sim | — | catálogo de planos em src/entitlements; comparação com R03 pendente de homologação |
| Q02 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | TEN-03, TEN-04 | sim | sim | sim | — | onboarding 7 etapas + convites + loja básica (tenancy.js); suporte IA bloqueado (Q41) |
| Q03 | Q | PARCIAL | Parcial; restante depende de terceiros/decisão | TEN-01, TEN-07 | sim | sim | sim | — | organização merchant/operator; jornada corporativa sem SSO |
| Q04 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | LIM-04, COM-01 | sim | sim | sim | — | 15 modalidades do Q05 listadas com estado real e evidência; só implementadas/parciais podem ser declaradas; demais bloqueadas |
| Q05 | Q | PARCIAL | Decisão do proprietário | COM-01, COM-03, CAT-02, DRP-01 | sim | sim | sim | — | B2C; digitais (somente metadados) e dropshipping com fixture; B2B/marketplace ausentes |
| Q06 | Q | PARCIAL | Decisão do proprietário | COM-01 | sim | sim | sim | — | BRL/pt-BR apenas; configuração regional independente ausente |
| Q07 | Q | PARCIAL | Decisão do proprietário | ENT-01 | sim | — | sim | — | catálogo de planos sem receitas segregadas completas |
| Q08 | Q | PARCIAL | Decisão do proprietário | ENT-01 | sim | — | sim | — | 17 fontes de receita R03 não conciliadas |
| Q09 | Q | PARCIAL | Decisão do proprietário | TEN-03 | sim | sim | sim | — | cadastro sem contratação paga automática (nada é cobrado) |
| Q10 | Q | PARCIAL | Decisão do proprietário | LIM-10, TEN-03, COM-04 | sim | sim | sim | — | Free/sandbox, sem demo pública e reativação preservada verificados; demo visual distinta e regra de acesso dependem de decisão do proprietário |
| Q11 | Q | PARCIAL | Decisão do proprietário | ENT-01 | sim | — | sim | — | comissão Free histórica não aplicada |
| Q12 | Q | PARCIAL | Parcial; restante depende de terceiros/decisão | ENT-01 | sim | — | sim | — | Free sem mensalidade/comissão; domínio Cloud/externo ausente |
| Q13 | Q | BLOQUEADO | Bloqueio externo (credencial/contrato) | INT-01 | sim | sim | sim | — | Pay: PSP real bloqueado (sem contrato/credencial) |
| Q14 | Q | BLOQUEADO | Bloqueio externo (credencial/contrato) | INT-01 | sim | sim | sim | — | Envios: transportadora real bloqueada |
| Q15 | Q | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | — | Cloud central/DNS/SSL reais sem contrato; apenas simulação |
| Q16 | Q | EXISTENTE-VERIFICADO | Existente verificado | ENT-01 | sim | — | sim | — | exatamente seis planos; criação dinâmica recusada |
| Q17 | Q | EXISTENTE-VERIFICADO | Existente verificado | ENT-01 | sim | — | sim | — | nomes Free..Enterprise |
| Q18 | Q | PARCIAL | Parcial; restante depende de terceiros/decisão | ENT-01, ADM-05 | sim | sim | sim | — | periodicidade e faturas SIMULADAS (billing/run); sem cobrança real |
| Q19 | Q | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | — | descontos dependem de custos/margens e aprovação registrada |
| Q20 | Q | BLOQUEADO | Decisão do proprietário | — | — | — | — | — | percentuais de comissão pendentes de decisão |
| Q21 | Q | BLOQUEADO | Decisão do proprietário | — | — | — | — | — | percentuais pendentes de decisão |
| Q22 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Parcial; restante depende de terceiros/decisão | LIM-22, ENT-01, CEN-04 | sim | sim | sim | — | limite de gateways externos aplicado (Pay/fixture fora da contagem); conector real fica bloqueado sem credenciais |
| Q23 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Parcial; restante depende de terceiros/decisão | LIM-22, ENT-01 | sim | sim | sim | — | limite de transportadoras externas aplicado (manual/fixture fora da contagem); homologação real é externa |
| Q24 | Q | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | — | Hub de marketplace externo sem benefícios aprovados |
| Q25 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | COM-02, IMP-01, CAT-01, MIG-01 | sim | sim | sim | — | importação/exportação CSV de catálogo e clientes; migração com redirects 301 e SEO de origem (dry-run, desfazer) |
| Q26 | Q | PARCIAL | Decisão do proprietário | THM-02 | sim | sim | sim | — | biblioteca R05; venda avulsa pendente |
| Q27 | Q | EXISTENTE-VERIFICADO | Existente verificado | ENT-03 | sim | — | sim | — | gradação cumulativa verificada no construtor |
| Q28 | Q | PARCIAL | Decisão do proprietário | APP-01, APP-02 | sim | sim | sim | — | apps homologados em teste; comissão pendente |
| Q29 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | APP-01, INT-01, API-01, NTF-01 | sim | sim | sim | — | chaves de API com escopo, OpenAPI, webhooks simulados e OAuth 2.0 (code+PKCE, escopos não administrativos, tokens de 1 h); sem portal público/marketplace de terceiros |
| Q30 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | TEN-01, TEN-02 | sim | sim | sim | — | duas lojas por conta, dados/estoque/permissões independentes; cobrança separada ausente |
| Q31 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | LIM-31, ENT-01, ENT-02, TEN-07 | sim | sim | sim | — | limite de usuários (incluindo o titular) aplicado no convite e na reativação; assento adicional só pela operadora, com motivo e auditoria (sem preço) |
| Q32 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | LIM-32, ENT-01, ENT-02 | sim | sim | sim | — | cota de produtos aplicada e auditada; variantes e mídia não consomem a cota |
| Q33 | Q | PARCIAL | Parcial; restante depende de terceiros/decisão | LIM-33, ENT-01, ADM-05 | sim | sim | sim | — | excedente mensal negado antes de cobrar e replay idempotente não consome duas vezes; adicional pago e contagem independente do Hub dependem de decisão |
| Q34 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ENT-01, USG-01 | sim | sim | sim | — | consumo dos limites com alertas 70/85/95/100 (idempotentes); armazenamento em MB não medido (a plataforma não guarda binários) |
| Q35 | Q | PARCIAL | Parcial; restante depende de terceiros/decisão | MKT-04, ANA-03 | sim | sim | sim | — | feeds Google/Meta locais; sem GSC/Merchant reais |
| Q36 | Q | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | — | IA/OpenRouter 401; créditos sem custo definido |
| Q37 | Q | PARCIAL | Parcial; restante depende de terceiros/decisão | MKT-05, MKT-01, COM-06 | sim | sim | sim | — | jornadas e recuperação com envio SIMULADO; e-mail/WhatsApp reais ausentes |
| Q38 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | CHK-01, CHK-02, PRM-01, PAY-01 | sim | sim | sim | — | One Step, bump/upsell/downsell, biblioteca, experimentos A/B de checkout, roteamento de pagamento por regra e editor completo (CHK-02); modelos adicionais seguem o plano (Corporate+) |
| Q39 | Q | PARCIAL | Parcial; restante depende de terceiros/decisão | MKT-03, ANA-03 | sim | sim | sim | — | funil, atribuição e relatórios internos; GA4/BI ausentes |
| Q40 | Q | AUSENTE | Decisão do proprietário | — | — | — | — | — | módulo fiscal inexistente — fora do escopo aprovado até confirmação expressa do proprietário (não implementado por decisão de escopo) |
| Q41 | Q | PARCIAL | Parcial; restante depende de terceiros/decisão | ADM-12 | sim | sim | sim | — | chamados com resposta e nota interna; SLA e canais externos ausentes |
| Q42 | Q | PARCIAL | Parcial; restante depende de terceiros/decisão | CEN-01, TEN-04, TEN-05 | sim | sim | sim | — | MFA, auditoria, isolamento; SSO/restauração isolada ausentes |
| Q43 | Q | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ADM-05 | sim | sim | sim | — | ciclo de vida: past_due/grace/suspended/reativação com dados preservados (simulado, sem cobrança) |
| Q44 | Q | PARCIAL | Decisão do proprietário | COM-03 | sim | sim | sim | — | movimentos de estoque idempotentes; locais/transferências ausentes |
| Q45 | Q | AUSENTE | Decisão do proprietário | — | — | — | — | — | B2B/atacado — fora do escopo aprovado até confirmação do proprietário (não implementado por decisão de escopo) |
| Q46 | Q | AUSENTE | Decisão do proprietário | — | — | — | — | — | multi-idioma/moeda — fora do escopo aprovado até confirmação do proprietário (não implementado por decisão de escopo) |
| Q47 | Q | AUSENTE | Decisão do proprietário | — | — | — | — | — | PDV — fora do escopo aprovado até confirmação do proprietário (não implementado por decisão de escopo) |
| Q48 | Q | AUSENTE | Decisão do proprietário | — | — | — | — | — | marketplace próprio — fora do escopo aprovado até confirmação do proprietário (não implementado por decisão de escopo) |
| Q49 | Q | PARCIAL | Decisão do proprietário | CAT-02, DIG-01 | sim | sim | sim | — | produtos digitais: metadados, URL do arquivo hospedado pelo lojista, chave de licença e link temporário pós-pagamento; a plataforma NÃO armazena os binários |
| Q50 | Q | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | — | NO-GO comercial mantido; piloto/publicação exigem autorização |
| NUV-001 | NUV | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | — | conector exige API oficial autorizada |
| NUV-002 | NUV | BLOQUEADO | Bloqueio externo (credencial/contrato) | IMP-01 | sim | sim | sim | — | importador WBuy sem formato/direitos verificados |
| NUV-003 | NUV | AUSENTE | Decisão do proprietário | — | — | — | — | — | extensão Chrome não construída: depende de decisão do proprietário (termos da plataforma de referência restringem raspagem/engenharia reversa) |
| NUV-004 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | LNK-01 | sim | sim | sim | — | link de carrinho/produto com 1 a 20 itens, validado, público sem dado pessoal, contagem de acessos e revogação |
| NUV-005 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | LNK-01 | sim | sim | sim | — | carrinho com vários itens por link (cupom opcional); resolução pública e revogação |
| NUV-006 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | DIG-01 | sim | sim | sim | — | checkout digital: sem frete, licença reservada na captura, download por link temporário após pedido+e-mail; armazenamento de binário não incluído |
| NUV-007 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PAY-01 | sim | sim | sim | — | roteamento por regra/valor com contingência (provedores fixture) |
| NUV-008 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PAY-01 | sim | sim | sim | — | contingência de provedor por saúde (fixture) |
| NUV-009 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PAY-01 | sim | sim | sim | — | webhooks de saída assinados e simulados; seleção de campos do payload por endpoint (fields) |
| NUV-010 | NUV | PARCIAL | Parcial; restante depende de terceiros/decisão | MKT-05, COM-06 | sim | sim | sim | — | jornadas/consentimento; envio real ausente |
| NUV-011 | NUV | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | — | WhatsApp real sem autorização |
| NUV-012 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ANA-03 | sim | sim | sim | — | Live View baseada em eventos locais |
| NUV-013 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ANA-04 | sim | sim | sim | — | modo TV: agregados (online, carrinhos, pedidos e receita 24 h, UF), atualização de 15 s, sem dado pessoal; interface testada em Chromium |
| NUV-014 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ANA-04 | sim | sim | sim | — | geografia por UF a partir do prefixo de CEP informado (tabela local; aproximada, sem IP nem geolocalização) |
| NUV-015 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | COM-05, KRA-13 | sim | sim | sim | — | rascunho de IA só com revisão humana; prévia antes/depois (diff campo a campo) no widget e na tela do Kraken |
| NUV-016 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | THM-06 | sim | sim | sim | — | versões, diff por campo, restauração e reversão do tema ativo (testado) |
| NUV-017 | NUV | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | — | CJ/Tentacle Drop sujeito a contrato (DEC-01) |
| NUV-018 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | DRP-01 | sim | sim | sim | — | mapeamento SKU fornecedor/variantes (fixture CJ) |
| NUV-019 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | DRP-01 | sim | sim | sim | — | encaminhamento SIMULADO com aprovação separada |
| NUV-020 | NUV | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | — | pagamento de fornecedor exige autorização |
| NUV-021 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ORD-01, SHP-02 | sim | sim | sim | — | rastreio individual, em massa (CSV) e sincronização do fornecedor fixture |
| NUV-022 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | NTF-01 | sim | sim | sim | — | fixar apps no topo do menu (até 10; só instalados) |
| NUV-023 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | STU-01, API-01, NTF-01 | sim | sim | sim | — | OpenAPI, chaves por loja e OAuth 2.0 PKCE com cadastro de clientes no painel; sem portal público |
| NUV-024 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | PAY-02 | sim | sim | sim | — | parcelamento (sem juros exato ou tabela Price) e desconto Pix configuráveis, cotação e confirmação consistentes; liquidação real depende do PSP (bloqueado) |
| NUV-025 | NUV | PARCIAL | Parcial; restante depende de terceiros/decisão | KRA-10 | sim | sim | sim | — | contratos, ferramentas tipadas, permissões e testes; inferência real bloqueada (sem modelo autorizado) |
| NUV-026 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | TEN-03 | sim | sim | sim | — | onboarding 7 etapas; adaptativo ausente |
| NUV-027 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | THM-05, THM-06 | sim | sim | sim | — | biblioteca 4 famílias x 5 variações e instalação (rótulos de referência; visual não homologado) |
| NUV-028 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | THM-06 | sim | sim | sim | — | editor por seções/blocos, ordenação, globais, grupos (API + interface testada em Chromium) |
| NUV-029 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | THM-06 | sim | sim | sim | — | prévia por token de 10 min, desktop/mobile, noindex |
| NUV-030 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TEN-03 | sim | sim | sim | — | confirmação = provisionamento privado idempotente |
| NUV-031 | NUV | PARCIAL | Parcial; restante depende de terceiros/decisão | ADM-05 | sim | sim | sim | — | faturamento simulado; comissão por venda ausente (percentuais pendentes) |
| NUV-032 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TEN-01, TEN-02, TEN-07 | sim | sim | sim | — | controle multiloja com escopo |
| NUV-033 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | COM-06 | sim | sim | sim | — | templates/jornadas/histórico com envio simulado |
| NUV-034 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | THM-05, THM-06 | sim | sim | sim | — | temas autorais (20) versionados no motor próprio; sem importação de temas de terceiros |
| NUV-035 | NUV | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | NUV-035, THM-03, IMP-01 | sim | sim | sim | — | manifesto de capacidades do importador e relatório de perdas por pacote (campos descartados, seções ignoradas, limitações permanentes) |
| ADM-01 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | TEN-06 | sim | sim | sim | sim | overview Master com indicadores reais; receita/GMV ausentes |
| ADM-02 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | TEN-06 | sim | sim | sim | sim | lista/ficha de organizações; chamados ausentes |
| ADM-03 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TEN-06 | sim | sim | sim | sim | catálogo global de lojas com bloqueio |
| ADM-04 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | TEN-04, TEN-05, TEN-06 | sim | sim | sim | sim | convites, suspensão, revogação; sessões ausentes |
| ADM-05 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ADM-05 | sim | sim | sim | sim | planos, preços só após decisão registrada, simulação de troca de plano |
| ADM-06 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ADM-05 | sim | sim | sim | sim | MRR/GMV/faturas simulados; sem gateway nem cobrança |
| ADM-07 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ADM-05 | sim | sim | sim | sim | dunning idempotente, grace, suspensão e reativação |
| ADM-08 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TML-01 | sim | sim | sim | sim | Master: ativar/desativar, plano mínimo, destaque por variação; motivo + MFA; instalações existentes preservadas |
| ADM-09 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ADM-12 | sim | sim | sim | sim | biblioteca versionada de modelos de checkout; aplica como rascunho |
| ADM-10 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TML-01, CEN-04 | sim | sim | sim | sim | Master: chave geral por conector e contagem de instâncias/lojas; motivo + MFA |
| ADM-11 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TML-01, APP-01 | sim | sim | sim | sim | Master: revisão/suspensão de apps (suspende instalações e bloqueia novas); motivo + MFA |
| ADM-12 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ADM-12 | sim | sim | sim | sim | suporte com notas internas e isolamento por loja |
| ADM-13 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ADM-12 | sim | sim | sim | sim | avisos da operadora registrados como queued_simulated |
| ADM-14 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ADM-12, KRA-10 | sim | sim | sim | sim | chave geral, ferramentas desligáveis e teto de créditos |
| ADM-15 | ADM | PARCIAL | Parcial; restante depende de terceiros/decisão | ADM-12 | sim | sim | sim | sim | domínios/DNS/SSL contratos simulados; infraestrutura real ausente |
| ADM-16 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TEN-06 | sim | sim | sim | sim | busca de auditoria com filtros |
| ADM-17 | ADM | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ADM-12 | sim | sim | sim | sim | solicitações de titular (exportar/apagar) e configurações |
| PG-01 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | PAY-02 | sim | sim | sim | sim | Pix real exige PSP/contrato; lógica transacional Pix local implementada (desconto, expiração, alerta) |
| PG-02 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PG-02, COM-04 | sim | sim | sim | sim | transações recusadas/em análise com motivo traduzido, histórico de tentativas, mensagem ao cliente editável; sem dado sensível |
| PG-03 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | gateway real |
| PG-04 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PAY-02 | sim | sim | sim | sim | alerta de Pix pendente/expirando e varredura manual; sem envio real |
| PG-05 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | PAY-01 | sim | sim | sim | sim | catálogo de provedores fixture/bloqueados |
| PG-06 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PG-06, CEN-01 | sim | sim | sim | sim | credenciais mascaradas (4 últimos), campo vazio preserva, rotação invalida a anterior, redação de segredos em texto de suporte |
| PG-07 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | conexões reais |
| PG-08 | ARTIGO | PARCIAL | Parcial; restante depende de terceiros/decisão | PAY-01 | sim | sim | sim | sim | política de retentativa/contingência; reprocessamento real ausente |
| PRO-01 | ARTIGO | EXISTENTE-VERIFICADO | Existente verificado | COM-01 | sim | sim | sim | sim | cadastro/variantes/estoque |
| PRO-02 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | COM-02, RPT-01 | sim | sim | sim | sim | CSV de catálogo/clientes e relatórios em CSV/JSON (neutralização de fórmula) |
| PRO-03 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | CJ |
| PRO-04 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | MIG-01, IMP-01 | sim | sim | sim | sim | migração por pacote com dry-run, confirmação, redirects 301 e desfazer; leitura de plataformas específicas (WBuy) bloqueada sem formato/direitos |
| PRO-05 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | REV-01 | sim | sim | sim | sim | moderação, importação de avaliações reais com atestado/dry-run/idempotência/desfazer, compra verificada; nenhuma avaliação é gerada |
| PRO-06 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | CAT-01 | sim | sim | sim | sim | coleções manuais e por regra |
| PRO-07 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | CAT-01 | sim | sim | sim | sim | edição em massa com prévia e idempotência |
| CHK-01 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | CHK-01, PRM-01, DIG-01 | sim | sim | sim | sim | bump/upsell/downsell (upsell pós-aprovação abre nova sessão de checkout com consentimento explícito), entrega digital pós-pagamento |
| CHK-02 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | CHK-02 | sim | — | sim | sim | editor de checkout: modelo digital + 3 físicos, botão, aviso, entrega, pagamento (ordem/recusa), pós-pagamento, pré-visualização por dispositivo, links; preço sempre do servidor |
| CHK-03 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PRM-01 | sim | sim | sim | sim | cupons/promoções com prévia e ativação confirmada |
| CHK-04 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PRM-01 | sim | sim | sim | sim | order bump/upsell/downsell |
| MA-01 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | GA4 real |
| MA-02 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | Meta real |
| MA-03 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | pixels reais |
| MA-04 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | MKT-06, ANA-03 | sim | sim | sim | sim | atribuição UTM por evento |
| MA-05 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | catálogos reais |
| MA-06 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | Pinterest |
| MA-07 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | conversão paga exige contas/credenciais das plataformas de anúncios (Google/Meta); nenhuma ativada |
| MA-08 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | Merchant/Meta |
| PED-01 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | SHP-01 | sim | sim | sim | sim | zonas por UF/CEP, tarifas e transportadoras manuais |
| PED-02 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ORD-02 | sim | sim | sim | sim | rastreio por pedido |
| PED-03 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ORD-01, ORD-03 | sim | sim | sim | sim | 10 estados, efeitos idempotentes |
| PED-04 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PRM-01 | sim | sim | sim | sim | frete grátis e brindes por promoção |
| PED-05 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | CUS-01, CUS-02 | sim | sim | sim | sim | clientes, histórico, busca, deduplicação, CSV e apagamento |
| PED-06 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | Melhor Envio real |
| PED-07 | ARTIGO | PARCIAL | Parcial; restante depende de terceiros/decisão | PAY-01 | sim | sim | sim | — | conciliação com fixture; Pix real ausente |
| PED-08 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ANA-03 | sim | sim | sim | — | relatórios de vendas/clientes e funil |
| PED-09 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PAY-01 | sim | sim | sim | sim | webhooks de saída HMAC simulados |
| PED-10 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ORD-05 | sim | sim | sim | sim | correção do e-mail do pedido com motivo, auditoria, recusa de e-mail alheio, sem exibir o e-mail anterior |
| LOJ-01 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | DNS real |
| LOJ-02 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | SIT-01 | sim | sim | sim | sim | páginas institucionais |
| LOJ-03 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | SIT-01 | sim | sim | sim | sim | menu da vitrine |
| LOJ-04 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | THM-05, THM-06, TML-01 | sim | sim | sim | sim | editor por seções/blocos, versões, prévia, publicação, biblioteca de 20 variações (visual não homologado) |
| LOJ-05 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TEN-03 | sim | sim | sim | sim | checklist = onboarding |
| LOJ-06 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TEN-03 | sim | sim | sim | sim | identidade na etapa 5 |
| LOJ-07 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ANA-03, ANA-04 | sim | sim | sim | sim | Live View local com geografia e modo TV |
| LOJ-08 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | SIT-02 | sim | sim | sim | sim | meta de verificação do Google na vitrine e no tema; a verificação efetiva é feita pelo Google |
| LOJ-09 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | SIT-01 | sim | sim | sim | sim | formulário de contato com honeypot |
| LOJ-10 | ARTIGO | AUSENTE | Decisão do proprietário | — | — | — | — | sim | vídeos/stories: especificação funcional não definida; aguarda decisão do proprietário (não ampliar escopo) |
| LOJ-11 | ARTIGO | AUSENTE | Decisão do proprietário | — | — | — | — | sim | widgets: especificação funcional não definida; aguarda decisão do proprietário (não ampliar escopo) |
| ACC-01 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TEN-04, TEN-05 | sim | sim | sim | sim | funcionários, convites, perfis |
| ACC-02 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ACC-02, SEC-01 | sim | sim | sim | sim | ajuda pública sem enumerar usuários, troca de senha (senha atual, política, MFA fresco, encerra outras sessões), recuperação assistida com código de uso único |
| ACC-03 | ARTIGO | PARCIAL | Parcial; restante depende de terceiros/decisão | ADM-05 | sim | sim | sim | sim | cobrança SaaS simulada; nada é cobrado |
| ACC-04 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ACC-02, PG-06 | sim | sim | sim | sim | alteração de credenciais: senha (ACC-02) e credenciais de integração com rotação e máscara (PG-06) |
| ACC-05 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ACC-05 | sim | sim | sim | sim | convide e ganhe: código, antifraude, carência, pagamento manual simulado; bônus só com regra do proprietário |
| ACC-06 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TEN-01, TEN-02 | sim | sim | sim | sim | multiloja |
| ACC-07 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | assistente/suporte humano |
| ACC-08 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TEN-05, TEN-06 | sim | sim | sim | sim | bloqueio e suspensão |
| ACC-09 | ARTIGO | BLOQUEADO | Decisão do proprietário | — | — | — | — | sim | taxa Pix depende de decisão de preços do proprietário (Q12/Q28) |
| ACC-10 | ARTIGO | EXISTENTE-VERIFICADO | Existente verificado | SEC-01 | sim | sim | sim | sim | 2FA TOTP |
| COM-01 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | COM-06 | sim | sim | sim | sim | e-mails automáticos simulados (queued_simulated) |
| COM-02 | ARTIGO | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | COM-06 | sim | sim | sim | sim | recuperação de carrinho com consentimento (simulado) |
| COM-03 | ARTIGO | BLOQUEADO | Bloqueio externo (credencial/contrato) | — | — | — | — | sim | WhatsApp real |
| NAV-01 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ANA-03, NAV-01 | sim | sim | sim | — | Dashboard por período (Hoje/Ontem/Semana/Mês/Ano/Tudo, UTC-3), vendas, sessões LIVE, ações rápidas, aprovação por método, série horária, pedidos recentes, carrossel e guia inicial dispensável; painel original preservado; Chromium |
| NAV-02 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | CAT-01 | sim | sim | sim | — | exportar/importar CSV, edicao em massa com previa, colecoes, tags; JSON/Shopify/Nuvemshop de origem ausentes |
| NAV-03 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | SHP-02 | sim | sim | sim | — | rastreio individual e em massa (CSV); motor orderflow preservado |
| NAV-04 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | COM-06 | sim | sim | sim | — | varredura, recuperacao com consentimento (simulada) |
| NAV-05 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | CUS-01, CUS-02 | sim | sim | sim | — | busca, dedup, mensagens (simuladas), CSV, apagamento |
| NAV-06 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ADM-12, THM-06, TML-01 | sim | sim | sim | — | motor próprio versionado + biblioteca de 20 variações + painel Master (ADM-08) + SSR; subconjunto Liquid documentado em LIQUID-SUBSET.md (compatibilidade com Shopify NÃO afirmada) |
| NAV-07 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | CAT-01 | sim | sim | sim | — | manual e por regra; excluir colecao nao exclui catalogo |
| NAV-08 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | SIT-01 | sim | sim | sim | — | CRUD + render publico previa |
| NAV-09 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | SIT-01 | sim | sim | sim | — | menu principal; rodape/rastreio HTML personalizado nao implementados |
| NAV-10 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | SIT-01, PRF-02, SIT-02 | sim | sim | sim | — | preferências da vitrine, limites de carrinho (pedido mínimo, itens, quantidade), proteção por senha com bloqueio por tentativas, verificação Google e imagem SEO global (https) |
| NAV-11 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | REV-01 | sim | sim | sim | — | moderação e importação de avaliações reais (atestado, dry-run, desfazer); não há geração de avaliações (não inventar depoimentos) |
| NAV-12 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ANA-03, ANA-04 | sim | sim | sim | — | eventos locais, grade por UF (aproximada por prefixo de CEP) e modo TV; sem mapa cartográfico |
| NAV-13 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PRM-01, DIG-01, PAY-02 | sim | sim | sim | — | One Step, bump/upsell/downsell, biblioteca ADM-09, editor CHK-02 (modelo digital e 3 físicos, botão, aviso, entrega, pagamento, pós-pagamento, pré-visualização por dispositivo, links), parcelamento/Pix |
| NAV-14 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | SHP-01 | sim | sim | sim | — | zonas/tarifas/frete gratis; SuperFrete/Melhor Envio reais bloqueados |
| NAV-15 | COMPLEMENTAR | PARCIAL | Parcial; restante depende de terceiros/decisão | ADM-12 | sim | sim | sim | — | contrato DNS/SSL simulado; DNS real bloqueado |
| NAV-16 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PRM-01 | sim | sim | sim | — | previa, ativacao confirmada, desempenho |
| NAV-17 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PRM-01 | sim | sim | sim | — | oferta pre-pagamento no mesmo pedido |
| NAV-18 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PRM-01 | sim | sim | sim | — | upsell/downsell configuráveis; aceite (com consentimento) abre nova sessão de checkout pós-aprovação |
| NAV-19 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PRM-01 | sim | sim | sim | — | brinde real a preco 0 (extensao: reserva de estoque) |
| NAV-20 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ANA-03, RPT-01 | sim | sim | sim | — | vendas/clientes/funil + construtor (tipos, filtros, colunas, relatórios salvos, CSV/JSON, dado pessoal só com permissão) |
| NAV-21 | COMPLEMENTAR | PARCIAL | Parcial; restante depende de terceiros/decisão | ANA-03 | sim | sim | sim | — | somente configuracao + manifesto; nenhum pixel real ativado |
| NAV-22 | COMPLEMENTAR | PARCIAL | Parcial; restante depende de terceiros/decisão | PAY-01, PAY-02 | sim | sim | sim | — | contrato, saúde, regras, contingência, high-ticket, parcelamento/Pix; 51 gateways reais bloqueados (credenciais/contratos) |
| NAV-23 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | TEN-04 | sim | sim | sim | — | convites/perfis RBAC por loja (alem do escopo restrito da referencia) |
| NAV-24 | COMPLEMENTAR | PARCIAL | Decisão do proprietário | ADM-05 | sim | sim | sim | — | simulado; valores/taxas dependem de decisao do proprietario; NADA e cobrado |
| NAV-25 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | PAY-01 | sim | sim | sim | — | HMAC, anti-SSRF, entrega simulada |
| NAV-26 | COMPLEMENTAR | PARCIAL | Parcial; restante depende de terceiros/decisão | COM-06 | sim | sim | sim | — | templates com variaveis em lista permitida; envio simulado |
| NAV-27 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | INT-02, NTF-01, APP-01 | sim | sim | sim | — | catálogo de apps com escopo/versão/revogação, fixar no menu, revisão Master e OAuth; conectores reais bloqueados |
| NAV-28 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | ACC-05 | sim | sim | sim | — | mecanismo implementado (codigo, antifraude, carencia, pagamento manual simulado); bonus so com regra do proprietario |
| NAV-29 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | NTF-01 | sim | sim | sim | sim | campanhas (criar, aprovar por outra pessoa, enviar simulado com opt-out e idempotência); envio real bloqueado (VAPID/serviço de push) |
| KRA-01 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | KRA-10, KRA-11 | sim | sim | sim | — | Widget funcional (botão inferior direito + atalho no cabeçalho; abas Início/Mensagens/Notícias/Ajuda; atalhos reais; sem modelo não inventa resposta; anexos declarados indisponíveis); sem personalização estética; Chromium |
| KRA-02 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | KRA-10, KRA-12 | sim | sim | sim | — | Checklist guiado (11 etapas) com rota exata, progresso real e preparação de alteração por proposta com diff; não conecta, não publica, não cobra |
| KRA-03 | COMPLEMENTAR | PARCIAL | Parcial; restante depende de terceiros/decisão | KRA-10, KRA-05 | sim | sim | sim | — | criar/editar produto por proposta; auditoria de imagens e ALT em lote (determinístico); geração/edição de imagem por IA bloqueada (sem modelo autorizado) |
| KRA-04 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | KRA-10, KRA-13 | sim | sim | sim | — | Consultar, criar, editar (diff), ativar/pausar com validação de vigência/valor e prévia, desempenho; ativação só por proposta confirmada |
| KRA-05 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | KRA-10 | sim | sim | sim | — | consultas reais e lista de separacao; acoes de alto impacto recusadas |
| KRA-06 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | KRA-10 | sim | sim | sim | — | vendas com comparacao, top produtos, compradores; fundamentado no Commerce |
| KRA-07 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | KRA-10 | sim | sim | sim | — | ferramentas de tema (listar, estrutura, previa, editar rascunho com confirmacao); publicar bloqueada |
| KRA-08 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado) | KRA-10 | sim | sim | sim | — | catalogo tipado JSON Schema + descritor MCP interno; nenhuma chamada a Nuvemshop |
| KRA-09 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | KRA-10 | sim | sim | sim | — | endpoint autenticado, contexto de loja, propostas/confirmacao idempotente, auditoria, retencao; adaptador de modelo ausente (inferencia real BLOQUEADA) |
| KRA-10 | COMPLEMENTAR | IMPLEMENTADO-NÃO-HOMOLOGADO | Concluído (não homologado); limitação registrada | KRA-10, KRA-11, KRA-12, KRA-13, KRA-14 | sim | sim | sim | — | Testes backend (2 lojas, 2 papéis, modelo indisponível/falho, escopo, idempotência, logs sem segredo, rascunho por texto com campos incertos, foto bloqueada) + Chromium do widget; HOMOLOGAÇÃO do proprietário não concedida |

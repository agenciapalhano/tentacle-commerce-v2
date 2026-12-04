# Matriz de rastreabilidade — Tentacle Full Commerce V01

Gerada por `scripts/traceability.mjs` a partir de `requisitos-fonte.json` e `status.txt`. Nenhum item está HOMOLOGADO-PRIVADO; Q50 permanece NO-GO comercial.

## Resumo

| Grupo | EXISTENTE-VERIFICADO | PARCIAL | AUSENTE | BLOQUEADO | IMPLEMENTADO-NÃO-HOMOLOGADO | HOMOLOGADO-PRIVADO |
|---|---|---|---|---|---|---|
| Q | 3 | 28 | 8 | 9 | 2 | 0 |
| NUV | 0 | 13 | 13 | 6 | 3 | 0 |
| ADM | 0 | 3 | 9 | 0 | 5 | 0 |
| ARTIGO | 2 | 11 | 28 | 13 | 7 | 0 |

## Q

| ID | Requisito | Status | Testes | Observação |
|---|---|---|---|---|
| Q01 | Comparar política com R03; modelo personalizado sem substituição por pacote genérico. | PARCIAL | ENT-01 | catálogo de planos em src/entitlements; comparação com R03 pendente de homologação |
| Q02 | Novo lojista cadastra e configura loja sem intervenção de agência; onboarding e suporte IA disponíveis conform | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-03, TEN-04 | onboarding 7 etapas + convites + loja básica (tenancy.js); suporte IA bloqueado (Q41) |
| Q03 | Validar jornadas individual e corporativa com permissões e capacidades correspondentes; metas de escala a defi | PARCIAL | TEN-01, TEN-07 | organização merchant/operator; jornada corporativa sem SSO |
| Q04 | Conferir modalidades configuráveis contra Q05, sem omissões. | PARCIAL | COM-01 | modalidades configuráveis só no nível de catálogo/pedido |
| Q05 | Demonstrar cada modalidade B2C/B2B/D2C, marketplace próprio, dropshipping nacional/internacional, físicos/digi | PARCIAL | COM-01, COM-03 | B2C básico; B2B/D2C/marketplace/dropshipping/digitais ausentes |
| Q06 | Loja BR em BRL/português; configuração regional independente sem habilitar países não homologados. | PARCIAL | COM-01 | BRL/pt-BR apenas; configuração regional independente ausente |
| Q07 | Catálogo de receitas configurável e segregado conforme Q08; sem tarifa implícita. | PARCIAL | ENT-01 | catálogo de planos sem receitas segregadas completas |
| Q08 | Conciliar as 17 fontes R03: assinatura, comissão, temas, templates, apps próprios, comissão apps terceiros, IA | PARCIAL | ENT-01 | 17 fontes de receita R03 não conciliadas |
| Q09 | Cadastro inicial segue Q10; nenhuma contratação paga automática sem consentimento. | PARCIAL | TEN-03 | cadastro sem contratação paga automática (nada é cobrado) |
| Q10 | Cadastro gratuito, sandbox separado, loja básica e reativação preservada; negar trial pago/premium/app e demo  | PARCIAL | TEN-03, COM-04 | sandbox separado existe; reativação preservada parcial |
| Q11 | Verificar que regra histórica de comissão Free não é aplicada; Q12 prevalece. | PARCIAL | ENT-01 | comissão Free histórica não aplicada |
| Q12 | Free sem mensalidade/comissão, subdomínio e hospedagem; pagos distinguem domínio Cloud/externo; bloquear cobra | PARCIAL | ENT-01 | Free sem mensalidade/comissão; domínio Cloud/externo ausente |
| Q13 | Pay prioritária; Free/Essential não ativam gateway externo; demais respeitam Q22. | BLOQUEADO | INT-01 | Pay: PSP real bloqueado (sem contrato/credencial) |
| Q14 | Envios prioritária; Free/Essential não ativam logística externa; demais respeitam Q23. | BLOQUEADO | INT-01 | Envios: transportadora real bloqueada |
| Q15 | Provisionar capacidade por plano com Cloud central e DNS/SSL comprovados; falha não marca loja pronta. | BLOQUEADO | — | Cloud central/DNS/SSL reais sem contrato; apenas simulação |
| Q16 | Catálogo contém exatamente seis planos fixos; criação dinâmica recusada. | EXISTENTE-VERIFICADO | ENT-01 | exatamente seis planos; criação dinâmica recusada |
| Q17 | Nomes Free, Essential, Plus, Business, Corporate, Enterprise; não usar três planos legados. | EXISTENTE-VERIFICADO | ENT-01 | nomes Free..Enterprise |
| Q18 | Cinco pagos oferecem mensal/trimestral/semestral/anual; Free não gera fatura de assinatura. | PARCIAL | ENT-01 | periodicidades no catálogo; faturas ausentes |
| Q19 | Descontos só após custos/margens e aprovação registrada; simulação não vira preço. | BLOQUEADO | — | descontos dependem de custos/margens e aprovação registrada |
| Q20 | Comissão regressiva e Pay obrigatório nos dois primeiros; taxa processamento separada. | BLOQUEADO | — | percentuais de comissão pendentes de decisão |
| Q21 | Free/Corporate/Enterprise zero; Essential > Plus > Business; percentuais pendentes. | BLOQUEADO | — | percentuais pendentes de decisão |
| Q22 | Limites externos 0/0/5/10/20/30; Pay fora da contagem; negar excedente e conector não homologado. | PARCIAL | ENT-01, CEN-04 | limites literais 0/0/5/10/20/30; ativação exige homologação; contagem completa ausente |
| Q23 | Limites 0/0/5/10/20/ilimitado; Envios fora da contagem; exigir homologação. | PARCIAL | ENT-01 | limites literais; homologação de transportadora ausente |
| Q24 | Todos os planos acessam marketplace externo somente via Hub; assinatura e franquia independentes; benefícios p | BLOQUEADO | — | Hub de marketplace externo sem benefícios aprovados |
| Q25 | Importar progressivamente produtos; categorias/imagens; clientes/estoque; pedidos/histórico/SEO/redirects; val | PARCIAL | COM-02, IMP-01 | importação CSV; clientes/pedidos/SEO/redirects ausentes |
| Q26 | Temas inclusos progressivos, comunitários com licença compatível e premium próprios; venda avulsa pendente. | PARCIAL | THM-02 | biblioteca R05; venda avulsa pendente |
| Q27 | Verificar editor visual básico/completo, CSS, Liquid/HTML/CSS/JS, componentes/versões, APIs por plano; publica | EXISTENTE-VERIFICADO | ENT-03 | gradação cumulativa verificada no construtor |
| Q28 | Instalar/atualizar/remover app homologado em ambiente de teste; permissões revogadas, catálogo e cobrança conf | PARCIAL | APP-01, APP-02 | apps homologados em teste; comissão pendente |
| Q29 | Free sem API própria; Essential produtos/estoque/pedidos; Plus webhooks/OAuth; Business avançada; Corporate lo | PARCIAL | APP-01, INT-01 | APIs por plano parciais; webhooks/OAuth ausentes |
| Q30 | Uma conta, duas lojas: dados, estoque, cobrança e permissões separados; ação em A não altera B. | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-01, TEN-02 | duas lojas por conta, dados/estoque/permissões independentes; cobrança separada ausente |
| Q31 | Limites usuários incluindo dono 1/3/5/15/30/ilimitado; MFA, papéis e auditoria; adicional autorizado. | PARCIAL | ENT-01, ENT-02, TEN-07 | limites literais; MFA/papéis/auditoria presentes |
| Q32 | Limites produtos 100/500/2000/10000/50000/ilimitado; variantes/mídia separados; testar limite e excedente. | PARCIAL | ENT-01, ENT-02 | cota de produtos aplicada; variantes/mídia separadas ausentes |
| Q33 | Pedidos/mês 100/500/2000/10000/50000/ilimitado; adicional e contagem independente Hub; duplicata não consome d | PARCIAL | ENT-01 | limite literal; contagem mensal de pedidos não aplicada |
| Q34 | 500MB/3/10/25/50/100GB; alertas 70/85/95/100%; no limite bloquear upload, não vendas; backup separado. | PARCIAL | ENT-01 | limites literais; alertas 70/85/95/100 ausentes |
| Q35 | Conferir progressão meta/URL/sitemap/robots, GSC/estruturados/canonical/redirect, auditoria/keywords/Merchant, | PARCIAL | MKT-04 | SEO local de fixture; sem GSC/Merchant |
| Q36 | Créditos 50/200/500/1500/5000/15000; recarga, reserva e débito único; custo/validade pendentes; sem fallback p | BLOQUEADO | — | IA/OpenRouter 401; créditos sem custo definido |
| Q37 | Validar progressão cupons/cadastro, carrinho/e-mail/segmentação, CRM/WhatsApp/avaliações, funis/fidelidade/cas | PARCIAL | MKT-05, MKT-01 | CRM/consentimento; carrinho/e-mail reais ausentes |
| Q38 | Checkout responsivo One Step; identidade progressiva, campos/bump, upsell/downsell/A-B, regras e APIs por plan | PARCIAL | CHK-01, CHK-02 | One Step existente; upsell/A-B/regras ausentes |
| Q39 | Conferir indicadores básicos, ticket/conversão, GA4/funil/exportação, CAC/LTV/ROAS/coortes, previsão/multicana | PARCIAL | MKT-03 | métricas determinísticas; GA4/BI ausentes |
| Q40 | Cadastro fiscal/NCM, NF-e/XML/DANFE, NFC-e/cancelamento/correção, lote/contabilidade, CNPJs autorizados, ERP/A | AUSENTE | — | módulo fiscal inexistente |
| Q41 | IA primeira camada, chamados, prioridade, especialista, SLA e dedicado conforme plano; escalonamento registrad | AUSENTE | — | suporte/SLA inexistente (ADM-12) |
| Q42 | SSL/MFA/isolamento/backup em todos; sessões, auditoria, restauração, SSO e governança progressivos; restauraçã | PARCIAL | CEN-01, TEN-04, TEN-05 | MFA, auditoria, isolamento; SSO/restauração isolada ausentes |
| Q43 | Vencimento, suspensão após tolerância aprovada, preservação, migração Free elegível, pagamento conciliado e no | AUSENTE | — | inadimplência/ciclo de vida de assinatura inexistente (ADM-07) |
| Q44 | Estoque básico/movimentos, fornecedores e 3 locais, 10/transferência/lotes, 30/CD/reposição, ilimitado/WMS; co | PARCIAL | COM-03 | movimentos de estoque idempotentes; locais/transferências ausentes |
| Q45 | CPF/CNPJ, atacado/mínimo, tabelas/grupos/orçamento, catálogos/representantes/aprovação, portal/crédito/contrat | AUSENTE | — | B2B/atacado ausente |
| Q46 | BRL/português, destinos, 3 idiomas/moedas, 10/10, mercados/domínios/tributos, Enterprise sem limite comercial  | AUSENTE | — | multi-idioma/moeda ausente |
| Q47 | Venda manual, caixa, 3 PDVs, 10/trocas/retirada, 30/filiais, ilimitado/ERP; conciliar estoque/fiscal; offline/ | AUSENTE | — | PDV ausente |
| Q48 | Free/Essential módulo avulso; 10/50/250/ilimitado vendedores; pedidos multivendedor, frete, disputas e repasse | AUSENTE | — | marketplace próprio ausente |
| Q49 | Digitais/serviços, entrega/agendamento, licenças/recorrência, membros/cursos, proteção e APIs progressivas; li | AUSENTE | — | digitais/serviços ausentes |
| Q50 | Evidências dos 50 requisitos, UX desktop/mobile, segurança, desempenho, recuperação, contratos e custos; pilot | BLOQUEADO | — | NO-GO comercial mantido; piloto/publicação exigem autorização |

## NUV

| ID | Requisito | Status | Testes | Observação |
|---|---|---|---|---|
| NUV-001 | Conector Nuvorafy, apenas se API oficial autorizada e contrato disponível. PEND. | BLOQUEADO | — | conector exige API oficial autorizada |
| NUV-002 | Importador WBuy, com formato e direitos de uso verificados. DOC. | BLOQUEADO | IMP-01 | importador WBuy sem formato/direitos verificados |
| NUV-003 | Extensão comercial Chrome com escopo e importação revisável. OBS/DOC. | AUSENTE | — | extensão Chrome ausente |
| NUV-004 | Link de checkout por produto/variante, com validação no servidor. DOC. | PARCIAL | CHK-01 | link de checkout por produto parcial |
| NUV-005 | Link de carrinho múltiplo e preservação UTM autorizada. DOC. | AUSENTE | — | carrinho múltiplo por link |
| NUV-006 | Checkout de produto digital, entrega/acesso conforme modelo. DOC. | AUSENTE | — | checkout digital |
| NUV-007 | Roteamento financeiro por valor, modalidade e capacidade. DOC. | AUSENTE | — | roteamento financeiro |
| NUV-008 | Contingência de PSP com reconciliação e idempotência. DOC. | AUSENTE | — | contingência de PSP |
| NUV-009 | Seleção granular de payload de webhook. DOC. | AUSENTE | — | seleção de payload de webhook |
| NUV-010 | Jornadas de recuperação comercial com consentimento e dedup. DOC. | PARCIAL | MKT-05 | consentimento/dedup; jornadas reais ausentes |
| NUV-011 | Contingência de números de WhatsApp com autorização. DOC. | BLOQUEADO | — | WhatsApp real sem autorização |
| NUV-012 | Live View de comércio com eventos minimizados. OBS. | PARCIAL | — | Live View marcada PLANEJADO no painel |
| NUV-013 | Modo TV para operação. DOC/PEND. | AUSENTE | — | modo TV |
| NUV-014 | Geografia de visitas com privacidade; validar origem. PEND. | AUSENTE | — | geografia de visitas |
| NUV-015 | Revisão visual/diff de alterações propostas por IA. DOC. | PARCIAL | COM-05 | rascunho de IA só com revisão humana; diff visual ausente |
| NUV-016 | Reversão individual de campos e rollback da release. DOC. | PARCIAL | COM-05 | rollback de versão de tema; reversão por campo ausente |
| NUV-017 | Conector CJ Dropshipping, de responsabilidade do Tentacle Drop, sujeito a contrato. DOC. | BLOQUEADO | — | CJ/Tentacle Drop sujeito a contrato (DEC-01) |
| NUV-018 | Mapeamento de SKU/variantes de fornecedores. DOC. | AUSENTE | — | mapeamento SKU fornecedor |
| NUV-019 | Encaminhamento de pedidos com aprovação e dedup. DOC. | AUSENTE | — | encaminhamento de pedidos |
| NUV-020 | Pagamento de fornecedor com autorização explícita. DOC. | BLOQUEADO | — | pagamento de fornecedor exige autorização |
| NUV-021 | Sincronização de rastreio e edição em massa. OBS/DOC. | PARCIAL | ORD-01 | rastreio por pedido; sincronização/massa ausentes |
| NUV-022 | App fixável em menu, escopo e revogação. DOC. | PARCIAL | APP-01 | app com escopo/revogação; fixar no menu ausente |
| NUV-023 | Portal de integração de terceiros, OpenAPI/versionamento próprios. OBS/CAND. | PARCIAL | STU-01 | API Studio/OpenAPI; portal de terceiros ausente |
| NUV-024 | Parcelamento e Pix consistentes entre vitrine e checkout. OBS/DOC. | AUSENTE | — | parcelamento/Pix consistente |
| NUV-025 | Assistente contextual e encaminhamento humano. OBS/DOC. | BLOQUEADO | — | assistente IA bloqueado |
| NUV-026 | Onboarding Engine completo, incluindo etapas adaptativas e rascunho. OBS/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-03 | onboarding 7 etapas; adaptativo ausente |
| NUV-027 | Catálogo família/preset/demo/instalação com classificação de segmento. OBS/CAND. | PARCIAL | THM-02 | catálogo de temas; segmento/instalação parciais |
| NUV-028 | Editor de seções: árvore, canvas, propriedades, arraste, visibilidade. OBS/CAND. | PARCIAL | COM-05 | editor de seções parcial |
| NUV-029 | Preview privado desktop/tablet/mobile, sem vazamento de rascunho. OBS/CAND. | PARCIAL | COM-05 | prévia privada |
| NUV-030 | Provisionamento idempotente, privado e checklist pós-onboarding. CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-03 | confirmação = provisionamento privado idempotente |
| NUV-031 | Billing de comissão/ciclos, estorno e status de inadimplência. OBS/CAND. | AUSENTE | — | billing de comissão |
| NUV-032 | Controle multiloja com escopo e separação de identidade. OBS/CAND. | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-01, TEN-02, TEN-07 | controle multiloja com escopo |
| NUV-033 | Biblioteca de notificações/push e status operacional. OBS/CAND. | AUSENTE | — | biblioteca de notificações (apenas outbox ORD) |
| NUV-034 | Temas autorais com revisão, versionamento, licença e compatibilidade. DOC/CAND. | PARCIAL | THM-01, THM-02, THM-03 | temas autorais versionados |
| NUV-035 | Importação/migração por plataforma com manifesto de capacidades e relatório de perdas. OBS/CAND. | PARCIAL | THM-03, IMP-01 | manifesto de capacidades parcial |

## ADM

| ID | Requisito | Status | Testes | Observação |
|---|---|---|---|---|
| ADM-01 | Dashboard Master | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-06 | overview Master com indicadores reais; receita/GMV ausentes |
| ADM-02 | Lojistas | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-06 | lista/ficha de organizações; chamados ausentes |
| ADM-03 | Multiloja | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-06 | catálogo global de lojas com bloqueio |
| ADM-04 | Usuários e permissões | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-04, TEN-05, TEN-06 | convites, suspensão, revogação; sessões ausentes |
| ADM-05 | Planos e limites | AUSENTE | — | planos e limites (apenas limite de lojas por org) |
| ADM-06 | Financeiro da operadora | AUSENTE | — | financeiro da operadora |
| ADM-07 | Inadimplência e ciclo de vida | AUSENTE | — | inadimplência |
| ADM-08 | Biblioteca de temas | PARCIAL | THM-02 | biblioteca de temas sem painel Master |
| ADM-09 | Biblioteca de checkout | AUSENTE | — | biblioteca de checkout |
| ADM-10 | Integrações e gateways | PARCIAL | CEN-04 | integrações sem painel Master completo |
| ADM-11 | Aplicativos | PARCIAL | APP-01 | apps sem revisão Master |
| ADM-12 | Suporte | AUSENTE | — | suporte |
| ADM-13 | Comunicação | AUSENTE | — | comunicação |
| ADM-14 | IA | AUSENTE | — | IA |
| ADM-15 | Infraestrutura | AUSENTE | — | infraestrutura |
| ADM-16 | Segurança e auditoria | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-06 | busca de auditoria com filtros |
| ADM-17 | Privacidade e configurações | AUSENTE | — | privacidade/solicitações |

## ARTIGO

| ID | Requisito | Status | Testes | Observação |
|---|---|---|---|---|
| PG-01 | Ativação Pix e visibilidade no checkout | AUSENTE | — | Pix real |
| PG-02 | Cartão recusado ou em análise | PARCIAL | COM-04 | recusado/aprovado sandbox |
| PG-03 | Conexão de gateway | BLOQUEADO | — | gateway real |
| PG-04 | Alerta por e-mail de falhas Pix | AUSENTE | — | alerta Pix |
| PG-05 | Catálogo e solicitação de provedor | AUSENTE | — | catálogo de provedor |
| PG-06 | Credencial exposta no suporte | PARCIAL | CEN-01 | cofre nunca devolve segredo |
| PG-07 | Conexões Mercado Pago, PagBank, Appmax | BLOQUEADO | — | conexões reais |
| PG-08 | Retentativa e high-ticket | AUSENTE | — | retentativa |
| PRO-01 | Cadastro, variações e estoque | EXISTENTE-VERIFICADO | COM-01 | cadastro/variantes/estoque |
| PRO-02 | Importação CSV e JSON | PARCIAL | COM-02 | CSV; JSON ausente |
| PRO-03 | CJ Dropshipping | BLOQUEADO | — | CJ |
| PRO-04 | Migração de catálogo | PARCIAL | IMP-01 | migração parcial |
| PRO-05 | Avaliações de produtos | AUSENTE | — | avaliações |
| PRO-06 | Coleções e contagem zero | AUSENTE | — | coleções |
| PRO-07 | Edição em massa | AUSENTE | — | edição em massa |
| CHK-01 | Upsell após pagamento | PARCIAL | CHK-01 | upsell pós-pagamento ausente |
| CHK-02 | Editor de checkout | PARCIAL | CHK-02 | editor de checkout parcial |
| CHK-03 | Cupons | AUSENTE | — | cupons |
| CHK-04 | Order bump | AUSENTE | — | order bump |
| MA-01 | GA4 e Google Ads | BLOQUEADO | — | GA4 real |
| MA-02 | Meta Pixel e CAPI | BLOQUEADO | — | Meta real |
| MA-03 | Pixels TikTok e Kwai | BLOQUEADO | — | pixels reais |
| MA-04 | UTM e Utmify | PARCIAL | MKT-06 | UTM |
| MA-05 | Catálogos Pinterest e TikTok | BLOQUEADO | — | catálogos reais |
| MA-06 | Pinterest Tag | BLOQUEADO | — | Pinterest |
| MA-07 | Conversão paga ausente | AUSENTE | — | conversão paga |
| MA-08 | Google Merchant e catálogo Meta | BLOQUEADO | — | Merchant/Meta |
| PED-01 | Frete manual e regional | AUSENTE | — | frete manual/regional |
| PED-02 | Código de rastreio | IMPLEMENTADO-NÃO-HOMOLOGADO | ORD-02 | rastreio por pedido |
| PED-03 | Estados e efeitos do pedido | IMPLEMENTADO-NÃO-HOMOLOGADO | ORD-01, ORD-03 | 10 estados, efeitos idempotentes |
| PED-04 | Frete grátis, brindes e mínimo | AUSENTE | — | frete grátis/brindes |
| PED-05 | Clientes e histórico | AUSENTE | — | clientes e histórico (CSV pendente) |
| PED-06 | Melhor Envio | BLOQUEADO | — | Melhor Envio real |
| PED-07 | Conciliação Pix pendente | AUSENTE | — | conciliação Pix |
| PED-08 | Relatórios e funil | AUSENTE | — | relatórios/funil |
| PED-09 | Webhooks de loja | AUSENTE | — | webhooks de loja |
| PED-10 | Correção de e-mail de comprador | AUSENTE | — | correção de e-mail |
| LOJ-01 | DNS e domínio personalizado | BLOQUEADO | — | DNS real |
| LOJ-02 | Páginas institucionais | AUSENTE | — | páginas institucionais |
| LOJ-03 | Menu da vitrine | AUSENTE | — | menu da vitrine |
| LOJ-04 | Tema e editor visual | PARCIAL | COM-05 | tema/editor |
| LOJ-05 | Checklist da loja | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-03 | checklist = onboarding |
| LOJ-06 | Identidade e logo | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-03 | identidade na etapa 5 |
| LOJ-07 | Live View e modo TV | PARCIAL | — | Live View PLANEJADO |
| LOJ-08 | Verificação Google TXT | AUSENTE | — | verificação Google |
| LOJ-09 | Formulário de contato | AUSENTE | — | formulário de contato |
| LOJ-10 | Vídeos, stories e atalhos | AUSENTE | — | vídeos/stories |
| LOJ-11 | Widgets e código externo | AUSENTE | — | widgets |
| ACC-01 | Funcionários | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-04, TEN-05 | funcionários, convites, perfis |
| ACC-02 | Problemas de login | PARCIAL | SEC-01 | login/MFA |
| ACC-03 | Cobrança SaaS | AUSENTE | — | cobrança SaaS |
| ACC-04 | Alteração de credenciais | PARCIAL | SEC-01 | alteração de credenciais |
| ACC-05 | Programa de indicações | AUSENTE | — | indicações |
| ACC-06 | Multiloja | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-01, TEN-02 | multiloja |
| ACC-07 | Assistente e suporte humano | BLOQUEADO | — | assistente/suporte humano |
| ACC-08 | Bloqueio e suspensão | IMPLEMENTADO-NÃO-HOMOLOGADO | TEN-05, TEN-06 | bloqueio e suspensão |
| ACC-09 | Conciliação da taxa Pix | AUSENTE | — | taxa Pix |
| ACC-10 | 2FA | EXISTENTE-VERIFICADO | SEC-01 | 2FA TOTP |
| COM-01 | E-mails automáticos | AUSENTE | — | e-mails automáticos (apenas outbox) |
| COM-02 | Recuperação de carrinhos | AUSENTE | — | carrinho abandonado |
| COM-03 | WhatsApp e jornadas | BLOQUEADO | — | WhatsApp real |

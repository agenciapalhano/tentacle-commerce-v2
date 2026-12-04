# Pendências separadas: programação restante × bloqueios externos × decisões do proprietário

Derivado de `AUDITORIA-INDIVIDUAL.json` (2026-12-04). Q50 NO-GO comercial mantido. Nada foi homologado.

## A. Programação restante (executável, não concluída nesta rodada) (17)

| ID | Status | Descrição / motivo |
|---|---|---|
| Q04 | PARCIAL | modalidades configuráveis só no nível de catálogo/pedido |
| Q10 | PARCIAL | sandbox separado existe; reativação preservada parcial |
| Q31 | PARCIAL | limites literais; MFA/papéis/auditoria presentes |
| Q32 | PARCIAL | cota de produtos aplicada; variantes/mídia separadas ausentes |
| Q44 | PARCIAL | movimentos de estoque idempotentes; locais/transferências ausentes |
| Q49 | PARCIAL | produtos digitais: metadados, URL do arquivo hospedado pelo lojista, chave de licença e link temporário pós-pagamento; a plataforma NÃO armazena os binários |
| NUV-015 | PARCIAL | rascunho de IA só com revisão humana; diff visual ausente |
| NUV-035 | PARCIAL | manifesto de capacidades parcial |
| PG-02 | PARCIAL | recusado/aprovado sandbox |
| PG-06 | PARCIAL | cofre nunca devolve segredo |
| CHK-02 | PARCIAL | editor de checkout parcial |
| ACC-02 | PARCIAL | login/MFA |
| NAV-01 | PARCIAL | metricas/funil/live via API; painel original preservado; carrossel/modal nao implementados |
| KRA-01 | PARCIAL | API de conversas/atalhos/ajuda; widget visual NAO construido (personalizacao posterior) |
| KRA-02 | PARCIAL | store.readiness + help.docs (base versionada v1); preparar alteracao limitado ao catalogo |
| KRA-04 | PARCIAL | cria rascunho por proposta; ativacao pelo modulo de promocoes com previa |
| KRA-10 | PARCIAL | teste backend (2 lojas, 2 papeis, modelo falho, escopo, idempotencia, logs sem segredo); Chromium nao aplicavel sem UI |

## B. Parciais cujo restante depende de terceiros ou decisão (24)

| ID | Status | Descrição / motivo |
|---|---|---|
| Q03 | PARCIAL | organização merchant/operator; jornada corporativa sem SSO |
| Q12 | PARCIAL | Free sem mensalidade/comissão; domínio Cloud/externo ausente |
| Q18 | PARCIAL | periodicidade e faturas SIMULADAS (billing/run); sem cobrança real |
| Q22 | PARCIAL | limites literais 0/0/5/10/20/30; ativação exige homologação; contagem completa ausente |
| Q23 | PARCIAL | limites literais; homologação de transportadora ausente |
| Q33 | PARCIAL | contagem de pedidos usada na simulação de troca de plano; bloqueio mensal em tempo real ausente |
| Q35 | PARCIAL | feeds Google/Meta locais; sem GSC/Merchant reais |
| Q37 | PARCIAL | jornadas e recuperação com envio SIMULADO; e-mail/WhatsApp reais ausentes |
| Q39 | PARCIAL | funil, atribuição e relatórios internos; GA4/BI ausentes |
| Q41 | PARCIAL | chamados com resposta e nota interna; SLA e canais externos ausentes |
| Q42 | PARCIAL | MFA, auditoria, isolamento; SSO/restauração isolada ausentes |
| NUV-010 | PARCIAL | jornadas/consentimento; envio real ausente |
| NUV-025 | PARCIAL | contratos, ferramentas tipadas, permissões e testes; inferência real bloqueada (sem modelo autorizado) |
| NUV-031 | PARCIAL | faturamento simulado; comissão por venda ausente (percentuais pendentes) |
| ADM-15 | PARCIAL | domínios/DNS/SSL contratos simulados; infraestrutura real ausente |
| PG-08 | PARCIAL | política de retentativa/contingência; reprocessamento real ausente |
| PED-07 | PARCIAL | conciliação com fixture; Pix real ausente |
| ACC-03 | PARCIAL | cobrança SaaS simulada; nada é cobrado |
| ACC-04 | PARCIAL | alteração de credenciais |
| NAV-15 | PARCIAL | contrato DNS/SSL simulado; DNS real bloqueado |
| NAV-21 | PARCIAL | somente configuracao + manifesto; nenhum pixel real ativado |
| NAV-22 | PARCIAL | contrato, saúde, regras, contingência, high-ticket, parcelamento/Pix; 51 gateways reais bloqueados (credenciais/contratos) |
| NAV-26 | PARCIAL | templates com variaveis em lista permitida; envio simulado |
| KRA-03 | PARCIAL | criar/editar produto por proposta; auditoria de imagens e ALT em lote (determinístico); geração/edição de imagem por IA bloqueada (sem modelo autorizado) |

## C. Bloqueios externos (credencial/contrato) (27)

| ID | Status | Descrição / motivo |
|---|---|---|
| Q13 | BLOQUEADO | Pay: PSP real bloqueado (sem contrato/credencial) |
| Q14 | BLOQUEADO | Envios: transportadora real bloqueada |
| Q15 | BLOQUEADO | Cloud central/DNS/SSL reais sem contrato; apenas simulação |
| Q19 | BLOQUEADO | descontos dependem de custos/margens e aprovação registrada |
| Q24 | BLOQUEADO | Hub de marketplace externo sem benefícios aprovados |
| Q36 | BLOQUEADO | IA/OpenRouter 401; créditos sem custo definido |
| Q50 | BLOQUEADO | NO-GO comercial mantido; piloto/publicação exigem autorização |
| NUV-001 | BLOQUEADO | conector exige API oficial autorizada |
| NUV-002 | BLOQUEADO | importador WBuy sem formato/direitos verificados |
| NUV-011 | BLOQUEADO | WhatsApp real sem autorização |
| NUV-017 | BLOQUEADO | CJ/Tentacle Drop sujeito a contrato (DEC-01) |
| NUV-020 | BLOQUEADO | pagamento de fornecedor exige autorização |
| PG-01 | BLOQUEADO | Pix real exige PSP/contrato; lógica transacional Pix local implementada (desconto, expiração, alerta) |
| PG-03 | BLOQUEADO | gateway real |
| PG-07 | BLOQUEADO | conexões reais |
| PRO-03 | BLOQUEADO | CJ |
| MA-01 | BLOQUEADO | GA4 real |
| MA-02 | BLOQUEADO | Meta real |
| MA-03 | BLOQUEADO | pixels reais |
| MA-05 | BLOQUEADO | catálogos reais |
| MA-06 | BLOQUEADO | Pinterest |
| MA-07 | BLOQUEADO | conversão paga exige contas/credenciais das plataformas de anúncios (Google/Meta); nenhuma ativada |
| MA-08 | BLOQUEADO | Merchant/Meta |
| PED-06 | BLOQUEADO | Melhor Envio real |
| LOJ-01 | BLOQUEADO | DNS real |
| ACC-07 | BLOQUEADO | assistente/suporte humano |
| COM-03 | BLOQUEADO | WhatsApp real |

## D. Decisões exclusivas do proprietário (21)

| ID | Status | Descrição / motivo |
|---|---|---|
| Q01 | PARCIAL | catálogo de planos em src/entitlements; comparação com R03 pendente de homologação |
| Q05 | PARCIAL | B2C; digitais (somente metadados) e dropshipping com fixture; B2B/marketplace ausentes |
| Q06 | PARCIAL | BRL/pt-BR apenas; configuração regional independente ausente |
| Q07 | PARCIAL | catálogo de planos sem receitas segregadas completas |
| Q08 | PARCIAL | 17 fontes de receita R03 não conciliadas |
| Q09 | PARCIAL | cadastro sem contratação paga automática (nada é cobrado) |
| Q11 | PARCIAL | comissão Free histórica não aplicada |
| Q20 | BLOQUEADO | percentuais de comissão pendentes de decisão |
| Q21 | BLOQUEADO | percentuais pendentes de decisão |
| Q26 | PARCIAL | biblioteca R05; venda avulsa pendente |
| Q28 | PARCIAL | apps homologados em teste; comissão pendente |
| Q40 | AUSENTE | módulo fiscal inexistente — fora do escopo aprovado até confirmação expressa do proprietário (não implementado por decisão de escopo) |
| Q45 | AUSENTE | B2B/atacado — fora do escopo aprovado até confirmação do proprietário (não implementado por decisão de escopo) |
| Q46 | AUSENTE | multi-idioma/moeda — fora do escopo aprovado até confirmação do proprietário (não implementado por decisão de escopo) |
| Q47 | AUSENTE | PDV — fora do escopo aprovado até confirmação do proprietário (não implementado por decisão de escopo) |
| Q48 | AUSENTE | marketplace próprio — fora do escopo aprovado até confirmação do proprietário (não implementado por decisão de escopo) |
| NUV-003 | AUSENTE | extensão Chrome não construída: depende de decisão do proprietário (termos da plataforma de referência restringem raspagem/engenharia reversa) |
| LOJ-10 | AUSENTE | vídeos/stories: especificação funcional não definida; aguarda decisão do proprietário (não ampliar escopo) |
| LOJ-11 | AUSENTE | widgets: especificação funcional não definida; aguarda decisão do proprietário (não ampliar escopo) |
| ACC-09 | BLOQUEADO | taxa Pix depende de decisão de preços do proprietário (Q12/Q28) |
| NAV-24 | PARCIAL | simulado; valores/taxas dependem de decisao do proprietario; NADA e cobrado |

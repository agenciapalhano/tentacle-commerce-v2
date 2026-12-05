# Pendências separadas: programação restante × bloqueios externos × decisões do proprietário

Derivado de `AUDITORIA-INDIVIDUAL.json` (2026-12-04). Q50 NO-GO comercial mantido. Nada foi homologado.

## A. Programação restante (executável, não concluída nesta rodada) (0)

| ID | Status | Descrição / motivo |
|---|---|---|

## B. Parciais cujo restante depende de terceiros ou decisão (23)

| ID | Status | Descrição / motivo |
|---|---|---|
| Q03 | PARCIAL | organização merchant/operator; jornada corporativa sem SSO |
| Q12 | PARCIAL | Free sem mensalidade/comissão; domínio Cloud/externo ausente |
| Q18 | PARCIAL | periodicidade e faturas SIMULADAS (billing/run); sem cobrança real |
| Q22 | IMPLEMENTADO-NÃO-HOMOLOGADO | limite de gateways externos aplicado (Pay/fixture fora da contagem); conector real fica bloqueado sem credenciais |
| Q23 | IMPLEMENTADO-NÃO-HOMOLOGADO | limite de transportadoras externas aplicado (manual/fixture fora da contagem); homologação real é externa |
| Q33 | PARCIAL | excedente mensal negado antes de cobrar e replay idempotente não consome duas vezes; adicional pago e contagem independente do Hub dependem de decisão |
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

## D. Decisões exclusivas do proprietário (24)

| ID | Status | Descrição / motivo |
|---|---|---|
| Q01 | PARCIAL | catálogo de planos em src/entitlements; comparação com R03 pendente de homologação |
| Q05 | PARCIAL | B2C; digitais (somente metadados) e dropshipping com fixture; B2B/marketplace ausentes |
| Q06 | PARCIAL | BRL/pt-BR apenas; configuração regional independente ausente |
| Q07 | PARCIAL | catálogo de planos sem receitas segregadas completas |
| Q08 | PARCIAL | 17 fontes de receita R03 não conciliadas |
| Q09 | PARCIAL | cadastro sem contratação paga automática (nada é cobrado) |
| Q10 | PARCIAL | Free/sandbox, sem demo pública e reativação preservada verificados; demo visual distinta e regra de acesso dependem de decisão do proprietário |
| Q11 | PARCIAL | comissão Free histórica não aplicada |
| Q20 | BLOQUEADO | percentuais de comissão pendentes de decisão |
| Q21 | BLOQUEADO | percentuais pendentes de decisão |
| Q26 | IMPLEMENTADO-NÃO-HOMOLOGADO | venda avulsa de temas AUTORIZADA pelo proprietário em 04/12/2026; preços/comissões seguem propostas inativas |
| Q28 | PARCIAL | apps homologados em teste; comissão pendente |
| Q40 | IMPLEMENTADO-NÃO-HOMOLOGADO | REINCLUÍDO em 04/12/2026: Central Fiscal simulada (sem valor legal). Emissão oficial depende de certificado digital, fornecedor fiscal homologado, regras tributárias validadas por contador e autorização/homologação específica |
| Q44 | PARCIAL | movimentos de estoque idempotentes; locais/transferências ausentes |
| Q45 | IMPLEMENTADO-NÃO-HOMOLOGADO | REINCLUÍDO: B2B/atacado completo; crédito é limite interno de exposição (sem cobrança real) |
| Q46 | IMPLEMENTADO-NÃO-HOMOLOGADO | REINCLUÍDO: idiomas/moedas/mercados/logística; sem cobrança internacional, sem câmbio automático, tradução por IA bloqueada; países só com autorização do proprietário |
| Q47 | IMPLEMENTADO-NÃO-HOMOLOGADO | REINCLUÍDO: PDV/omnichannel; cartão/Pix registrados manualmente (sem maquininha/TEF), sem modo offline |
| Q48 | IMPLEMENTADO-NÃO-HOMOLOGADO | REINCLUÍDO: marketplace multivendedor; split/repasse real bloqueado (423) até homologação jurídica/técnica e Pay Marketplace; Free/Essential só por contratação separada (limit_overrides do Master) |
| Q49 | PARCIAL | produtos digitais: metadados, URL do arquivo hospedado pelo lojista, chave de licença e link temporário pós-pagamento; a plataforma NÃO armazena os binários |
| NUV-003 | AUSENTE | extensão Chrome não construída: depende de decisão do proprietário (termos da plataforma de referência restringem raspagem/engenharia reversa) |
| LOJ-10 | IMPLEMENTADO-NÃO-HOMOLOGADO | liberado a partir do Plus por decisão do proprietário (04/12/2026) |
| LOJ-11 | IMPLEMENTADO-NÃO-HOMOLOGADO | liberado a partir do Plus por decisão do proprietário (04/12/2026) |
| ACC-09 | BLOQUEADO | taxa Pix depende de decisão de preços do proprietário (Q12/Q28) |
| NAV-24 | PARCIAL | simulado; valores/taxas dependem de decisao do proprietario; NADA e cobrado |

## Planos e assinaturas (04/12/2026)
- **Bloqueado por terceiros:** confirmação real de pagamento (gateway/PSP) — rota `/api/public/billing/events/:source` responde 423 sem segredo configurado; nenhum pagamento é simulado como real.
- **Decisão do proprietário:** preços dos planos (Q12/Q28) — sem preço aprovado nenhum pagamento ativa plano; regra de demonstração visual (Q10); medição de armazenamento em MB; funcionalidades de locais de estoque/PDV/sellers (sem implementação, sem limite a aplicar).

## Fechamento funcional (04/12/2026) — o que permanece com o proprietário/terceiros
- **Acesso por plano** a Q49, Q26, Q28, LOJ-10, LOJ-11 e NUV-003: não definido nos documentos oficiais; bloqueado por padrão até o proprietário aprovar `feature_min_plan` em Parâmetros comerciais.
- **Preços, comissões, descontos e taxas** (Q08, Q11, Q12, Q18, Q26, Q28): parâmetros existem, todos inativos; licença paga permanece `pending_payment` e nada é cobrado (Q50 NO-GO).
- **17 fontes de receita (Q08) — RESOLVIDO**: a 17ª é a separação entre assinaturas mensais e anuais/prepagas; publicidade patrocinada interna implementada (`src/mod/ads.js`). Valores continuam sem aprovação (proposta em `TABELA-COMERCIAL-CONSOLIDADA.md`).
- **Conectores de terceiros (98)**: preparados (contrato + dry-run); chamada real exige credencial no cofre + autorização do proprietário (423).
- **Hospedagem de binários/vídeo (Q49)**: bloqueada por ordem; o lojista informa URLs https próprias.
- **NUV-003**: a extensão só exporta páginas do próprio titular, sob clique; uso sobre lojas de terceiros sem autorização continua vedado pelos termos das plataformas.
- **Q50**: NO-GO comercial mantido. Homologado = 0.

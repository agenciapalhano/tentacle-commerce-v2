# Residuais — decisões do proprietário e dependências de terceiros

Estado após o fechamento R03: **149 implementados · 19 parciais · 24 bloqueados · 5 dependentes de decisão · 5 fora de escopo · 0 homologados** (`matriz/CLASSIFICACAO-FINAL.md`). Q50 permanece **NO-GO comercial**. Nada aqui foi publicado, cobrado ou contratado.

## A. Fechados nesta rodada (saíram de decisão/parcial)
Q01, Q07, Q08 (17 fontes + publicidade interna), Q09, Q11, Q12, Q19, Q20, Q21, Q33, NUV-031 — ficaram **IN** com teste (RTR/REV/ADS). Q26, Q28, Q44, Q49 passaram a usar a distribuição por plano do Caderno R03 (sem bloqueio). Persistem apenas os *valores* (proposta inativa em `TABELA-COMERCIAL-CONSOLIDADA.md`).

## B. Dependentes de decisão — 5 remanescentes
| Req. | Decisão necessária |
|---|---|
| Q24 | Aprovar benefícios do Hub por plano (descontos/redução de comissão — proposta na tabela §9) |
| Q41 | Aprovar SLA numérico, canais e prazos de suporte (proposta §10) |
| Q50 | Autorização expressa para piloto/publicação (mantido NO-GO) |
| NAV-24 | Aprovar valores/taxas de Pay e Envios (proposta §8) |
| ACC-09 | Aprovar taxa Pix (depende de Q12/Q28 e do custo do PSP) |

Decisões comerciais transversais (ativam parâmetros inativos): mensalidades Cloud/externo, descontos (exigem `costMarginRef`), comissões, adicionais, preços de IA e recargas, venda avulsa de temas (`q26.standalone_sale`), plano mínimo de LOJ-10/11, política de assinatura Q43.

## C. Parciais — 19 remanescentes (dependência real)
| Req. | O que existe | Dependência que impede fechar |
|---|---|---|
| Q03 | organização merchant/operator | SSO corporativo (IdP real) |
| Q05 | B2C, digitais, dropshipping (fixture) | B2B e marketplace multivendedor: decisão de escopo/produto |
| Q06 | BRL/pt-BR | internacionalização (decisão de produto; moedas/idiomas) |
| Q18 | periodicidades e faturas simuladas | gateway de cobrança real (contrato) |
| Q35 | feeds locais | Search Console / Merchant reais (contas) |
| Q37 | jornadas, envio simulado | provedor real de e-mail/WhatsApp |
| Q39 | funil e relatórios internos | GA4/BI reais |
| Q42 | MFA, auditoria, isolamento | SSO e restauração isolada (infra) |
| NUV-010 | jornadas/consentimento | envio real |
| NUV-025 | contratos, ferramentas, permissões | modelo de IA autorizado |
| KRA-03 | proposta/rascunho/auditoria de imagem | geração de imagem por IA (modelo autorizado) |
| ADM-15 | domínios/DNS/SSL simulados | infraestrutura Cloud real |
| NAV-15 | contrato DNS/SSL simulado | DNS real |
| PG-08 | retentativa/contingência | reprocessamento real (PSP) |
| PED-07 | conciliação por fixture | Pix real (PSP) |
| NAV-21 | configuração/manifesto de pixels | pixels reais |
| NAV-22 | contrato, saúde, regras | gateways reais |
| NAV-26 | templates e variáveis | envio real |
| ACC-03 | cobrança SaaS simulada | cobrança real (contrato) |

Observação: os números 13 (decisão) e 22 (parciais) da ordem referem-se ao estado anterior; dos 13, oito foram fechados (A) e cinco permanecem (B); dos 22, três foram fechados (Q01, Q07/Q08 já contados em A/Q33/NUV-031) e 19 permanecem (C) — todos por terceiro real ou decisão de produto, sem programação interna pendente.

## Atualização 05/12/2026
Q40/Q45/Q46/Q47/Q48 e os planos de LOJ-10/11 e venda avulsa deixaram de estar pendentes (ver `EXPANSAO-Q40-Q48.md`). Permanecem dependentes de terceiros: certificado/fornecedor fiscal, Pay Marketplace/split, dispositivos de PDV, modelo de IA para tradução e Pay/Envios internacionais.

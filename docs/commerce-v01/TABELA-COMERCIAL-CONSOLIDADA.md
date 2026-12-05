# Tabela comercial consolidada — Tentacle Commerce

Gerada por `node scripts/gen-tabela-comercial.mjs`. **PROPOSTA - NAO ATIVA. Nenhum valor aqui existe em commercial_params; so passa a valer com aprovacao do proprietario (Master, decisao registrada). Premissas de custo/margem NAO foram verificadas (Q19).**

**Legenda:** 🟢 APROVADO no Caderno Mestre R03 (escopo/progressão/limites) · 🟡 PROPOSTA (valor sugerido, inativo) · ⚪ a definir pelo proprietário. Nenhuma cobrança, publicação ou contratação é executada (Q50 NO-GO).

## 1. Seis planos e funcionalidades 🟢

Fonte: R03 Seção III (matriz quantitativa) e Q25–Q49 (progressão). O código aplica estes limites (teste RTR-01).

| Recurso (limite) | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| Usuários | 1 | 3 | 5 | 15 | 30 | ilimitado |
| Produtos | 100 | 500 | 2.000 | 10.000 | 50.000 | ilimitado |
| Pedidos/mês | 100 | 500 | 2.000 | 10.000 | 50.000 | ilimitado |
| Armazenamento | 500 MB | 3 GB | 10 GB | 25 GB | 50 GB | 100 GB |
| Créditos de IA/mês | 50 | 200 | 500 | 1500 | 5000 | 15000 |
| Gateways externos | 0 | 0 | 5 | 10 | 20 | 30 |
| Logística externa | 0 | 0 | 5 | 10 | 20 | ilimitada |
| Locais de estoque | básico | básico | 3 | 10 | 30 | ilimitado |
| PDVs (não implementado) | não fixado | não fixado | 3 | 10 | 30 | ilimitado |
| Vendedores próprios do marketplace (não implementado) | 0 | 0 | 10 | 50 | 250 | ilimitado |

| Funcionalidade (progressão) | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| Design Studio (Q27) | visual básico | visual completo | CSS | Liquid/HTML/CSS/JS | componentes e versões | APIs + desenvolvimento completo |
| APIs (Q29) | integrações nativas | produtos/estoque/pedidos | expandidas, webhooks, OAuth | avançadas | sandbox e lote | expostas e personalizadas |
| Migração (Q25) | produtos (básico) | + categorias e imagens | + clientes e estoque | + pedidos, SEO, redirects | validação avançada | migração avançada |
| SEO (Q35) | meta/URLs/sitemap/robots | + Search Console, estruturados, canonical, redirects | + auditoria, palavras-chave, Merchant | + IA SEO, concorrentes, lote | + automação, GEO/AEO, internacional | + APIs e relatórios |
| Marketing/CRM (Q37) | cupons e promoções | + carrinho, e-mail, segmentação | + CRM, automações, avaliações, WhatsApp | + funis, fidelidade, cashback, A/B | + multicanal e predição | + jornadas e APIs |
| Checkout (Q38) | One Step padrão | + logo, cores, tipografia | + campos, Order Bump, externo homologado | + Upsell/Downsell, A/B, pós-compra | + regras condicionais | + APIs e componentes |
| Analytics (Q39) | vendas e visitantes | + ticket médio e conversão | + GA4, funil, exportação | + CAC, LTV, ROAS, coortes | + BI e previsão | + BI completo e DW |
| Fiscal (Q40) ✔ implementado (simulado) | cadastro fiscal, NCM | + NF-e/DANFE | + automática, NFC-e | + tributação, lote | + multiestabelecimento | + APIs/ERP |
| Segurança (Q42) | SSL, MFA, isolamento, backup | + sessões e alertas | + auditoria e recuperação assistida | + restauração granular | + SSO e governança | + recuperação dedicada |
| Estoque (Q44) ✔ implementado | quantidades e alertas | entradas/saídas/movimentos | inventário, fornecedores, 3 locais | 10 locais, transferências, lotes e validade | 30 locais, CDs, reposição | ilimitado, WMS |
| Digitais/serviços/recorrência (Q49) ✔ implementado | básico (catálogo) | entrega e agendamento | recorrência, licenças, downloads | membros, cursos, conteúdos | licenciamento e proteção | APIs e jornadas |
| Temas (Q26) ✔ | básicos + comunitários | comunitários | premium (seleção progressiva) | premium (seleção progressiva) | premium (seleção progressiva) | todos |
| Apps (Q28) ✔ | próprios e de terceiros homologados — todos os planos; exclusividade por plano por item | próprios e de terceiros homologados — todos os planos; exclusividade por plano por item | próprios e de terceiros homologados — todos os planos; exclusividade por plano por item | próprios e de terceiros homologados — todos os planos; exclusividade por plano por item | próprios e de terceiros homologados — todos os planos; exclusividade por plano por item | próprios e de terceiros homologados — todos os planos; exclusividade por plano por item |

*Itens sem “✔ implementado” seguem o R03 como escopo aprovado. Q40, Q45, Q46, Q47 e Q48 foram reincluídos e implementados em 04/12/2026 (ver `EXPANSAO-Q40-Q48.md`); Free/Essential no marketplace (Q48) apenas por contratação separada. Valores, taxas e comissões continuam propostas inativas.*

## 2. Mensalidades — domínio Cloud × domínio externo 🟡

Valores mensais por plano. 'cloud' = dominio contratado via Tentacle Cloud (reduzida); 'externo' = dominio externo (maior) - Q12. Free: zero. Enterprise: licenciamento por contrato (piso proposto).

| Mensalidade (mensal) | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| Domínio via Cloud | R$ 0 | R$ 49,00 | R$ 99,00 | R$ 249,00 | R$ 599,00 | R$ 1.490,00 |
| Domínio externo | R$ 0 | R$ 59,00 | R$ 119,00 | R$ 299,00 | R$ 699,00 | R$ 1.690,00 |
| Diferença | R$ 0 | R$ 10,00 | R$ 20,00 | R$ 50,00 | R$ 100,00 | R$ 200,00 |

Parâmetros: `subscription/price_monthly` (variante `cloud` ou `external`; sem variante = padrão). Free não gera mensalidade (Q12).

## 3. Periodicidades e descontos 🟡

Mensal/trimestral/semestral/anual nos cinco pagos (Q18); desconto aplicado sobre mensalidade x meses (apenas periodos nao mensais).

| Periodicidade | Meses | Desconto proposto |
|---|---:|---:|
| mensal | 1 | 0,00% |
| trimestral | 3 | 5,00% |
| semestral | 6 | 10,00% |
| anual | 12 | 15,00% |

| Exemplo anual (cobrança única) | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| Cloud | R$ 0 | R$ 499,80 | R$ 1.009,80 | R$ 2.539,80 | R$ 6.109,80 | R$ 15.198,00 |
| Externo | R$ 0 | R$ 601,80 | R$ 1.213,80 | R$ 3.049,80 | R$ 7.129,80 | R$ 17.238,00 |

Descontos só podem ser aprovados com referência de análise de custos e margens (Q19; `costMarginRef`).

## 4. Comissões sobre vendas 🟡

Regressiva e independente da taxa Pay (Q20/Q21). Free, Corporate e Enterprise isentos.

| Comissão Commerce | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| % sobre o valor do pedido | 0,00% | 2,00% | 1,00% | 0,50% | 0,00% | 0,00% |

R03 aprova a forma (zero / maior / média / menor / zero / zero); os percentuais são proposta. Aplicação validada no servidor: Essential > Plus > Business; Corporate/Enterprise = 0.

## 5. Adicionais e franquias 🟡

| Item | Unidade | Valor proposto | Parâmetro |
|---|---|---:|---|
| Usuario adicional | usuario/mes | R$ 19,00 | `addons/price_monthly` |
| Local de estoque adicional | local/mes | R$ 15,00 | `addons/price_monthly` |
| Franquia de pedidos adicional | 1.000 pedidos/mes | R$ 29,00 | `addons/price_monthly` |
| Armazenamento adicional (Cloud) | 10 GB/mes | R$ 15,00 | `addons/price_monthly` |
| PDV adicional | PDV/mes | R$ 25,00 | `addons/price_monthly` |
| Vendedor adicional (marketplace proprio) | vendedor/mes | R$ 9,00 | `addons/price_monthly` |
| Idiomas/moedas adicionais | pacote de 3/mes | R$ 29,00 | `addons/price_monthly` |
| Caixa de e-mail profissional | caixa/mes | R$ 12,00 | `emails/price_monthly` |
| Dominio .com.br (Cloud) | ano | R$ 60,00 | `domains/unit_price (variante cloud)` |
| Pacote de 1.000 mensagens (e-mail/WhatsApp) | pacote | R$ 49,00 | `addons/unit_price` |

## 6. Temas e aplicativos

**Temas (R03 Q26 🟢 / valores 🟡).** Q26: temas inclusos na assinatura com selecao premium progressiva; comunitarios gratuitos (licenca compativel) e premium proprios. VENDA AVULSA NAO CONFIRMADA - o preco avulso abaixo e apenas preparacao.

| Temas premium inclusos | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| Quantidade proposta | 0 | 1 | 3 | 6 | 12 | todos |

- Temas comunitários: gratuitos em todos os planos (licença compatível). Premium originais próprios.
- Venda avulsa (⚪ não confirmada): premium R$ 297,00, template R$ 147,00; comissão sobre temas de terceiros 30,00%. O código só a libera com o recurso `q26.standalone_sale` aprovado.

**Aplicativos (R03 Q28 🟢 / valores 🟡).** Q28: apps proprios e de terceiros homologados; gratuitos ou premium (compra/assinatura); exclusividade por plano via minPlan no manifesto. Apps próprios premium: R$ 19,00 a R$ 49,00/mês; comissão de apps de terceiros 20,00% (`apps_third_party/commission`).

## 7. Créditos de IA 🟡

Q36: creditos mensais fixos por plano; recargas separadas. Custo por operacao e validade sao propostas.

| Créditos/mês 🟢 | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| Créditos incluídos | 50 | 200 | 500 | 1500 | 5000 | 15000 |

- Custo por operação (proposta): texto 1, imagem 5, vídeo curto 20 crédito(s).
- Validade: mensal, nao cumulativo. Recargas: 100 créditos por R$ 19,00 (validade 12 meses); 500 créditos por R$ 79,00 (validade 12 meses); 2000 créditos por R$ 249,00 (validade 12 meses).
- Inferência real continua bloqueada (sem modelo autorizado); fixtures não são IA.

## 8. Tarifas de pagamento (Pay) e Envios 🟡

Taxa de processamento Pay (separada da comissao). Obrigatorio em Free/Essential, opcional a partir de Plus (Q20). Precisa ser validada contra o custo real do PSP.

| Tarifa Pay | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| Cartão (%) | 3,99% | 3,99% | 3,79% | 3,49% | 3,19% | contrato |
| Cartão (fixo) | R$ 0,39 | R$ 0,39 | R$ 0,39 | R$ 0,35 | R$ 0,30 | contrato |
| Pix (%) | 0,99% | 0,99% | 0,89% | 0,79% | 0,69% | contrato |
| Boleto | R$ 3,49 | R$ 3,49 | R$ 3,29 | R$ 2,99 | R$ 2,49 | contrato |

| Tentacle Envios (sobre a etiqueta) | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| Percentual | 8,00% | 8,00% | 7,00% | 6,00% | 5,00% | contrato |

Gateways/transportadoras externas: limites 0/0/5/10/20/30 e 0/0/5/10/20/ilimitado (🟢); Pay e Envios não contam nesses limites. Nenhum PSP real está contratado: as tarifas não podem ser validadas contra custo real.

## 9. Benefícios integrados ao ecossistema Tentacle 🟡

Q24: marketplaces externos somente via Hub (produto independente). Free: sem mensalidade, comissao maior. Beneficios progressivos por plano Commerce.

| Hub (marketplaces externos, somente via Hub) | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| Desconto na mensalidade Hub | 0,00% | 5,00% | 10,00% | 15,00% | 20,00% | 25,00% |
| Redução da comissão Hub (p.p.) | 0,00% | 0,20% | 0,40% | 0,60% | 0,80% | 1,00% |

- Hub Free: sem mensalidade, comissão base proposta 3,00%.
- Cloud: capacidade conforme assinatura; domínio Cloud reduz a mensalidade Commerce (seção 2). Social AI/Image Gateway: créditos (seção 7). Marketing Hub: sem duplicação de envio (V13 I11). Cada produto mantém assinatura e franquia independentes (V13).
- Publicidade patrocinada interna (Q08): CPC proposto R$ 0,40, mínimo 50 cliques por campanha (`advertising/unit_price`).

## 10. Suporte, SLA e políticas de assinatura 🟡

Q41: prazos e custos pendentes; propostas. IA 24h e a primeira camada em todos.

| Suporte (Q41) | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| Nível | IA 24h + base de conhecimento | Chamados (1a resposta 48h uteis) | IA especializada + prioridade (24h uteis) | Diagnostico e suporte especializado (8h uteis) | Prioridade e SLA (4h uteis; disponibilidade 99,5%) | Dedicado e SLA personalizado (1h criticos; disponibilidade 99,9%) |
| 1ª resposta (h úteis) | — | 48 | 24 | 8 | 4 | 1 |
| Disponibilidade-alvo | — | — | — | — | 99.5% | 99.9% |

- Suporte adicional: R$ 149/mes por pacote de 5 chamados prioritarios (proposta).

**Política de assinatura (Q43):**
- Avisos pré-vencimento: D-7, D-3, D-1; tolerância 7 dias antes da suspensão.
- Retenção: 90 dias após suspensão; 180 dias após cancelamento (exportação conforme LGPD).
- Reembolso: 7 dias corridos da contratacao online (direito de arrependimento do consumidor); depois, sem reembolso do ciclo corrente.
- Upgrade: imediato, cobranca proporcional ao restante do ciclo. Downgrade: ao fim do ciclo, respeitando limites do plano de destino. Reativação: automatica apos pagamento, novo ciclo.

## 11. As 17 fontes de receita do R03 × estado no sistema

| # | Fonte (R03 Q08) | Parâmetros | Medição simulada |
|---:|---|---|---|
| 1 | Assinaturas mensais | `subscription` | sim (assinaturas ativas) |
| 2 | Assinaturas anuais/prepagas | `subscription (período) + billing-term` | sim |
| 3 | Comissão sobre vendas | `commission` | sim (+ estorno por reembolso) |
| 4 | Temas premium | `themes` | sim (licenças) |
| 5 | Templates premium | `templates` | sim (licenças) |
| 6 | Apps próprios | `apps_own` | sim (instalações) |
| 7 | Comissão de apps de terceiros | `apps_third_party` | sim (licenças) |
| 8 | Créditos de IA | `ai` | não (sem modelo autorizado) |
| 9 | Adicionais | `addons` | sim (concessões) |
| 10 | Pay | `pay` | não (sem PSP) |
| 11 | Envios | `shipping` | não (sem transportadora) |
| 12 | Cloud | `cloud` | não (produto independente) |
| 13 | Hub | `hub` | não (produto independente) |
| 14 | Licenciamento Enterprise | `enterprise` | não (contratos) |
| 15 | Domínios | `domains` | sim (variantes cloud/external) |
| 16 | E-mails profissionais | `emails` | não (sem provedor) |
| 17 | Publicidade patrocinada interna | `advertising` | sim (cliques de campanhas) |

Lacuna anterior corrigida: o texto do Q08 lista 16 itens nomeados; a 17ª fonte decorre de **assinaturas mensais e anuais** serem receitas distintas (e “publicidade patrocinada interna” agora está implementada).

## 12. Decisões do proprietário para ativar

1. Aprovar (ou ajustar) cada valor 🟡 como parâmetro em *Parâmetros comerciais* (decisão registrada; descontos exigem análise de custos/margens).
2. Definir a venda avulsa de temas (R03: não confirmada) — `q26.standalone_sale`.
3. Definir plano mínimo de LOJ-10 (vídeos/stories) e LOJ-11 (widgets), não presentes na matriz R03.
4. Validar tarifas Pay/Envios contra custos reais de PSP/transportadora (exige contratos, hoje inexistentes).
5. SLA numérico, retenção, tolerância, reembolso e proporcionalidade (seção 10).

Q50 permanece **NO-GO comercial**; nada acima é cobrado ou publicado.
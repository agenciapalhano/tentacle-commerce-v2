# Expansão autorizada — Q40, Q45, Q46, Q47, Q48 (04–05/12/2026)

Autorização: documento oficial do proprietário (reinclusão de todos os módulos retirados; venda avulsa de temas; LOJ-10/11 a partir do Plus). A aprovação **não** autoriza valores, taxas, comissões, contratação, publicação, implantação, emissão fiscal oficial, cobrança ou despesa. **Nada é homologado.** Q50 permanece NO-GO comercial. Orçamento adicional R$ 0,00.

## Distribuição por plano (Caderno R03) e limites
| Módulo | Free | Essential | Plus | Business | Corporate | Enterprise |
|---|---|---|---|---|---|---|
| Fiscal Q40 | — | cadastro fiscal, NCM | + NF-e/DANFE/XML | + emissão automática, NFC-e | + tributação avançada, lote | + multiestabelecimento, API/ERP |
| B2B Q45 | documentos/orçamento básico | pedido mínimo e atacado | + tabelas e grupos de preço | + catálogos exclusivos, representantes, contratos, hierarquia | + portal corporativo | + API/ERP |
| Internacional Q46 | 1 idioma / 1 moeda | 1 / 1 | + destinos, 3 idiomas/moedas | + preços regionais, IA (bloqueada) | + mercados, domínios, tributação, 10/10 | + global/API |
| PDV Q47 | venda manual (1 PDV) | caixa (1 PDV) | + vendedores/leitor (3 PDVs) | + comissões, trocas, retirada (10) | + filiais e omnichannel (30) | ilimitado + API |
| Marketplace Q48 | contratação separada | contratação separada | módulo (10 vendedores) | + comissões por regra (50) | + financeiro/repasses simulados (250) | + API/feed (ilimitado) |

Os números de cada coluna são aplicados por `src/entitlements.js` (LIMITS/CAPS) e testados (FIS-01, ATA-01, INT-01, POS-01, MKP-01). Free/Essential no marketplace só com `limit_overrides` do Master (contratação separada, sem preço definido). Corporate em idiomas/moedas: o R03 não fixa o valor — mantido 10/10 (decisão pendente do proprietário).

## O que existe (frontend + backend integrados ao painel)
Painel da loja: menu "Expansões comerciais" (Central Fiscal, B2B e Atacado, Internacionalização, PDV e Omnichannel, Marketplace próprio) e Master "Países autorizados". Portal externo `/parceiros.html` (comprador B2B e vendedor do marketplace) com token opaco emitido uma única vez (só o hash é guardado).
Reuso: pedidos (`orders` + `order_meta.channel`), clientes unificados, estoque por locais (Q44), domínios (Cloud), Tentacle Pay (eventos de pagamento simulados) e parâmetros comerciais.

## Bloqueios reais (dependem de terceiros ou autorização)
- **Fiscal:** certificado digital A1/A3, fornecedor fiscal/SEFAZ homologado, regras tributárias vigentes validadas por contador, autorização do proprietário. Hoje: documentos `simulada`, sem assinatura, `legalValue:false`; `transmit` → 423.
- **B2B:** crédito é limite interno de exposição; faturamento/cobrança real depende do Pay.
- **Internacional:** cobrança multimoeda, câmbio automático, tributos e frete internacionais reais; tradução por IA (modelo não autorizado → 423); países só com decisão registrada do proprietário (BR padrão).
- **PDV:** maquininha/TEF, impressora fiscal/SAT, leitor por hardware, modo offline (cartão/Pix são registrados manualmente).
- **Marketplace:** split e repasses reais exigem homologação jurídica/técnica e conta de pagamento dos vendedores; `payout/execute` → 423; frete individual é o valor informado pelo vendedor; comissões sem valor padrão (regras do operador).

## Evidências (verificações direcionadas, sem repetir a bateria geral)
`node --test test/fiscal.test.js test/b2b.test.js test/intl.test.js test/pos.test.js test/mkp.test.js` (18 testes); testes afetados pelas decisões (market, r03, studios, limits-q) e Chromium `browser-ext5-check` 13/13 e `browser-ext6-check` 11/11.

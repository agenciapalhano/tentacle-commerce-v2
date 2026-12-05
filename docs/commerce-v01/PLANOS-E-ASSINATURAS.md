# Planos, assinaturas e cotas — documentação técnica (correção crítica de segurança comercial)

Nada aqui define preços, comissões ou tarifas (Q12/Q28 seguem pendentes do proprietário). Os limites são os da tabela oficial (`src/entitlements.js`, R02 PLAN-02/03). Q50 NO-GO comercial.

## Regra central
`stores.plan` é o **plano efetivo** e só é escrito pelo motor de assinaturas (`src/subscription-core.js`). O lojista **não** atribui, altera nem eleva plano: ele consulta, compara e **solicita**. Solicitar não ativa.

| Quem | Pode | Não pode |
|---|---|---|
| Lojista (titular com `commerce.plan`) | consultar plano/limites/consumo, comparar os 6 planos, solicitar upgrade/downgrade, cancelar a própria solicitação | ativar plano, conceder demonstração/exceção, criar loja com plano ≠ Gratuito, criar projeto Master |
| Funcionário / chave de API | consultar (conforme perfil) | solicitar plano |
| Master autorizado (+ MFA recente, justificativa) | atribuir plano, demonstração, promoção/limite/exceção (validade obrigatória, máx. 1 ano), suspender/reativar, decidir e autorizar solicitações | — (tudo auditado) |
| Evento de pagamento autenticado | confirmar pagamento de solicitação em `awaiting_payment` | ativar sem preço aprovado, sem valor/período corretos, fora de produção comercial |

## Estados persistentes (`store_subscriptions.state`)
`free` (Gratuito) · `awaiting_payment` · `active` · `trial` (demonstração) · `payment_pending` · `suspended` · `cancelled` · `expired`.
Efeito no plano efetivo: `active`/`payment_pending` = plano contratado; `trial` = plano de demonstração (somente fora de produção); `awaiting_payment`, `suspended`, `cancelled`, `expired`, `free` = Gratuito. `payment_pending` mantém o plano (sem prazo inventado; o ciclo de inadimplência da operadora existente — 7/14 dias — move para suspenso). Reativar restaura a assinatura que estava ativa.

## Ambientes (`stores.realm`)
`test` (sandbox/testing/staging) · `demo` · `production` (operação comercial). O realm é imutável (não há rota para alterá-lo).
- Demonstração **nunca** vale em `production` (conceder = 409; qualquer `trial` forçado em produção é descartado na reconciliação).
- Evento de pagamento só vale em `production`; sandbox/testing/staging/demo são recusados (`ENVIRONMENT_NOT_COMMERCIAL`).
- Uma loja `production` ainda executa em modo sandbox técnico (sem gateway real). O plano Corporate **não** é usado para contornar testes: não há atalho de plano por ambiente.

## Motor de pagamento (bloqueado por padrão)
`POST /api/public/billing/events/:source` responde **423 BILLING_BLOCKED** enquanto não houver segredo de gateway configurado (`engine.billingSecrets[source]` ou `TENTACLE_BILLING_SECRET_<FONTE>`). Nenhum pagamento é simulado como real.
Quando houver gateway real: assinatura HMAC-SHA256 sobre `fonte.eventId.storeId.requestId.type.amountCents.periodEndMs.ts`; janela de 5 min; `eventId` único por fonte (repetição = 200 `duplicate`, nunca reaplica; evento recusado repetido = 409); solicitação deve pertencer à loja e estar `awaiting_payment`; valor = preço **aprovado** pelo proprietário (sem preço aprovado a confirmação é recusada); fim de período futuro. Tipos: `payment.confirmed`, `payment.failed`, `subscription.cancelled`.

## Trilha e auditoria
Toda mudança grava em `plan_changes` (ator, organização, loja, plano anterior/novo, origem, justificativa, solicitação, estado anterior/novo, comercial?, data) e em `audit_events` (`subscription.change`, `master.subscription.*`, `commerce.plan.set` negados).
Origens: `master-manual`, `master-authorization`, `master-decision`, `master-demo`, `master-grant:*`, `master-suspend/reactivate`, `payment-confirmed`, `payment-failed`, `subscription-cancelled`, `lifecycle`, `expiry`, `reconcile`, `merchant-cancel`.

## Cotas aplicadas no servidor (por plano efetivo)
| Limite | Onde é aplicado |
|---|---|
| Usuários (inclui titular) | convite/reativação (`assertSeat`) |
| Produtos | criação/importação/Kraken (`createProduct`) |
| Pedidos/mês | pedido e confirmação de checkout |
| Gateways externos / transportadoras externas | `payconfig.js` / `shipping.js` |
| Créditos de IA | Kraken (teto por plano) |
| Aplicativos / integrações / recursos pagos | capacidades por plano (`requireCap`); apps sem fonte Q37 negados ao lojista |
| Armazenamento (MB) | não medido (a plataforma não guarda binários) — declarado |
| Locais de estoque, PDVs, vendedores de marketplace | sem funcionalidade implementada (Q44/Q47/Q48): nada a aplicar; limites existem na tabela |
Exceções comerciais (`commercial_grants`, kind `limit`/`exception`) sobrepõem o limite com justificativa e validade e expiram sozinhas. Projeto Master ignora limites comerciais (somente na organização operadora).

## Revisão complementar de endpoints comerciais (item 08)
Falhas equivalentes encontradas e corrigidas: (1) `POST /api/stores {plan}` permitia escolher qualquer plano; (2) `POST /api/stores {master:true}` permitia ao titular criar projeto Master sem limites; (3) a tela “Projetos de loja” (studio) oferecia troca de plano. Verificados sem falha: `/api/master/*` (operadora + MFA), limite de lojas (`setOrgLimit`, Master), assentos adicionais (Master), preços de plano (Master + referência do proprietário), faturas.

## Recursos por plano ainda não definidos (04/12/2026)
Q49, Q26, Q28, LOJ-10, LOJ-11 e NUV-003 usam `featuregate.js`: plano mínimo vem da matriz aprovada no Caderno Mestre R03 (`R03_DEFAULTS`: Q44 estoque, Q49 digitais, Q26 temas, Q28 apps); o Master pode sobrepor via parâmetro `features/feature_min_plan` aprovado com decisão registrada. Sem regra em R03 (LOJ-10/11, venda avulsa de temas `q26.standalone_sale`) permanece negado por padrão até decisão do proprietário. Limites oficiais dos seis planos (incl. locais de estoque e armazenamento) permanecem inalterados.

## Atualização 05/12/2026
Q40/Q45/Q46/Q47/Q48 e os planos de LOJ-10/11 e venda avulsa deixaram de estar pendentes (ver `EXPANSAO-Q40-Q48.md`). Permanecem dependentes de terceiros: certificado/fornecedor fiscal, Pay Marketplace/split, dispositivos de PDV, modelo de IA para tradução e Pay/Envios internacionais.

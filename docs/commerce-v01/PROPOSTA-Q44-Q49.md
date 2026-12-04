# Proposta técnica — Q44 (estoque avançado) e Q49 (digitais, serviços, assinaturas, membros)

Estado: **PROPOSTA PARA DECISÃO DO PROPRIETÁRIO. Nenhuma alteração estrutural foi feita.** O que existe hoje continua como está; nada abaixo é implementado até a aprovação formal de cada opção.

## 1. Q44 — Estoque: locais, transferências, lotes, reposição

### 1.1 O que existe hoje (verificado no código)
- Saldo por variante em `variants.stock` (um único saldo por SKU).
- Movimentos idempotentes em `stock_events(store_id, event_id, sku, delta, reason, at)` (ajuste manual, venda, migração).
- Reserva de carrinho em `inventory_reservations` (por sessão, com validade), consumida na confirmação do pagamento.
- `fulfillments.location` (texto, padrão `principal`) — só rótulo; não há saldo por local.
- Limites por plano já definidos: `stockLocations` 1/1/3/10/30/ilimitado (Free/Essential "não fixado": mínimo operacional 1).
- Reconciliação: movimentos sem duplicidade comprovada por teste (idempotência por `event_id`).

### 1.2 O que o critério Q44 pede e ainda não existe
Locais (3/10/30/ilimitado), transferência entre locais, lotes (com validade), reposição/sugestão, fornecedores, "WMS ilimitado".

### 1.3 Opções
| Opção | Escopo | Impacto estrutural |
|---|---|---|
| **A (recomendada)** | Locais + saldo por local + transferências + reposição por ponto de pedido. Sem lotes. | Nova tabela `stock_locations` e `stock_levels(store_id, location_id, sku, qty)`. `variants.stock` passa a ser **soma derivada** (mantida por transação) para não quebrar vitrine, checkout, relatórios e importador. Migração: um local `principal` com o saldo atual. |
| B | A + lotes/validade (FEFO) + fornecedores e pedidos de compra | A mais `stock_lots`, regra de baixa (FEFO/FIFO), alertas de vencimento. Muda a baixa na confirmação do pagamento. |
| C | Manter como está (um saldo por SKU) e declarar Q44 como "não implementado" | Nenhuma. Q44 permanece parcial, com limites de plano só informativos. |

### 1.4 Decisões que o proprietário precisa tomar (bloqueiam a implementação)
1. Opção A, B ou C.
2. **Política de reserva e baixa com vários locais**: reservar do local de maior saldo, do local padrão da loja ou por regra de proximidade (CEP)? O checkout hoje calcula disponibilidade pelo saldo único.
3. Transferência exige aprovação de segundo usuário (4 olhos) ou só registro?
4. Free/Essential: 1 local (mínimo operacional) é aceito?
5. Lotes: regra FEFO ou FIFO; o que fazer com lote vencido (bloquear venda automaticamente?).
6. Fornecedores: cadastro simples (nome/contato) ou ciclo de compra completo?

### 1.5 Impactos (se A for aprovada)
- Banco: 2 tabelas novas (aditivas, `IF NOT EXISTS`), backfill do local `principal`; sem remoção de colunas.
- Checkout: `availability()` passa a somar `stock_levels` dos locais elegíveis; reservas ganham `location_id`.
- Pedidos/fulfillments: `fulfillments.location` passa a referenciar `stock_locations`.
- Importador/migração: estoque inicial vai para o local `principal`.
- Relatórios/Kraken/API: novos campos de leitura; ferramentas `stock.*` do Kraken precisam informar o local.
- Testes: concorrência de reserva entre locais, transferência atômica, idempotência por `event_id`, isolamento entre lojas, limite do plano.

### 1.6 Dependências e riscos
- Dependência: decisões 1–6 acima. Nenhum serviço de terceiros é necessário (R$ 0 adicional).
- Risco **alto**: mudança do caminho de baixa/reserva (concorrência, oversell). Mitigação: manter `variants.stock` como soma derivada transacional e suíte de concorrência antes de ligar.
- Risco médio: divergência entre soma por local e saldo legado durante a migração. Mitigação: conferência automática e relatório de divergência antes do corte.
- Risco de escopo: "WMS ilimitado" não é entregável sem definição (endereçamento, picking por rota) — recomenda-se tratá-lo fora do escopo aprovado.
- Esforço estimado (A): médio; (B): grande.

## 2. Q49 — Digitais, serviços, assinaturas, membros/cursos, proteção e APIs

### 2.1 O que existe hoje (verificado)
- Produtos digitais: metadados, URL do arquivo **hospedado pelo lojista** (`digital_file_urls`), chave de licença por pedido (`license_keys`), link temporário pós-pagamento; modelo de checkout **digital** (sem entrega/frete) no editor.
- A plataforma **não armazena binários** e **não promete proteção anticópia absoluta** (declarado na interface e na documentação).
- Entrega de e-mails reais e cobrança recorrente real: bloqueadas (sem credenciais/contrato).

### 2.2 O que não existe
Serviços com agendamento; assinaturas/recorrência; área de membros/cursos; revogação e ciclos de licença; hospedagem de arquivos; APIs progressivas de acesso.

### 2.3 Opções
| Opção | Escopo | Custo/dependência |
|---|---|---|
| **A (recomendada)** | Fortalecer o digital atual: revogação de link/licença, expiração configurável, limite de downloads, registro de acessos. Sem hospedagem de binários. | R$ 0; só código interno. |
| B | A + serviços com agendamento (agenda, disponibilidade, confirmação) sem pagamento recorrente | R$ 0; código interno; e-mail real continua simulado. |
| C | A + B + assinaturas/membros/cursos | Exige cobrança recorrente em PSP real (contrato) e armazenamento/entrega de conteúdo (custo) — **fora do orçamento zero**. |
| D | Manter como está e declarar Q49 como parcial | Nenhuma. |

### 2.4 Decisões do proprietário
1. Opção A, B, C ou D.
2. Onde ficam os arquivos (sempre no lojista, ou haverá armazenamento da plataforma — o que gera custo e responsabilidade de conteúdo/LGPD).
3. Política de revogação/reembolso para digitais já baixados.
4. Para assinaturas: PSP aprovado, regras de retentativa e de cancelamento.
5. Para membros/cursos: modelo de progresso e certificados (ou fora do escopo).

### 2.5 Impactos e riscos
- A: tabelas aditivas (`digital_access_log`, colunas de expiração/limite em `digital_file_urls`); sem mudança no checkout.
- B: novas tabelas de agenda; risco de dupla reserva de horário (mitigar com restrição única e teste de concorrência).
- C: risco **alto** (financeiro, jurídico, LGPD, disponibilidade). Não executável sem contrato, custo e política aprovados.
- Risco de comunicação em todas as opções: nunca prometer proteção anticópia absoluta.

## 3. Como seguir
- Sem resposta do proprietário, **nada muda**. As demais atividades continuam.
- Ao receber a decisão, cada opção aprovada vira um bloco com migração aditiva, testes de concorrência/isolamento e atualização das matrizes (Q44/Q49 continuam "Dependente de decisão" até lá).

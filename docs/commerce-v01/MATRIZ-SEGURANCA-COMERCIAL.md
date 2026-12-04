# Matriz de segurança comercial (testes negativos)

| Ameaça | Controle | Teste |
|---|---|---|
| Lojista altera/eleva o próprio plano (rota) | `POST /api/stores/:sid/plan` sempre 403 + auditoria | SUB-01, ENT-02, LIM-10 |
| Escolher plano ao criar a loja | 403 `PLAN_NOT_SELF_ASSIGNABLE` | SUB-01 |
| Criar projeto Master (sem limites) | 403 fora da operadora | SUB-01, ENT-02 |
| Manipulação de requisição (campos plan/state/status/limits em corpo/query) | campos ignorados; só `toPlan` | SUB-01 |
| Escalada de privilégios (funcionário, chave de API) | `commerce.plan` + bloqueio de API key | SUB-02 |
| Acesso entre organizações | 404 em assinatura, pedidos e cancelamento; Master 403 ao lojista | SUB-02 |
| Alteração indevida de cotas/exceções | só Master + MFA + justificativa + validade; chaves/valores validados | SUB-02, SUB-07 |
| Pagamento falso / adulterado | HMAC, janela de tempo, valor/período/loja/solicitação/ambiente validados; sem gateway = 423 | SUB-09 |
| Reutilização de evento | `billing_events` (fonte,eventId) idempotente | SUB-09, SUB-11 |
| Assinatura expirada/demonstração vencida | reconciliação em `loadStore` + varredura Master | SUB-06, SUB-07, SUB-10 |
| Concorrência (autorização, solicitação, evento, cota de produtos) | transições condicionadas por status/versão; cota síncrona | SUB-11 |
| Liberação indevida de recurso pago | capacidades/limites do plano efetivo; demonstração fora de produção | SUB-06, SUB-10, SUB-12 |
| Demonstração em produção | 409 + descarte na reconciliação | SUB-06 |
| Interface | lojista só solicita; Master decide (Chromium) | `browser-plans-check.mjs` |

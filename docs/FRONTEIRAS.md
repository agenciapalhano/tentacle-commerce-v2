# Fronteiras de integração com o TDC oficial (a confrontar quando o repositório estiver acessível)

| Peça do piloto | Substituída/ligada a | Observação |
|---|---|---|
| `src/authz.js`, tokens sintéticos | Identity Core / Security Core | Manter as ações (`task.approve` humano-only, escopo org/projeto). |
| `pilot_grants` | Team Assignment / Agent Factory | Perfis são candidatos; habilitação é decisão do proprietário. |
| `src/engine.js` + tabelas | Work Center / Event Engine | Contrato de tarefa: id estável, deps, status, tentativa, erro, transições. |
| `fixtures/target-skeleton` | Painel Geral / Project Registry reais | Só o contrato `transferProject` e o `store` são do piloto. |
| `src/provider.js` | AI Orchestrator / adaptador de IA existente | Contrato multi-provedor; **sem failover implementado**. |
| acompanhamento | ONE | **Sem contrato implementado**: não criada integração provisória. |
| Mapa mental | — | Não implementado: não há componente compatível. |
| Custódia Drive/Git | Repository Manager / Drive Manager | O piloto grava manifesto + commit local; **não** grava no Drive nem faz push. |

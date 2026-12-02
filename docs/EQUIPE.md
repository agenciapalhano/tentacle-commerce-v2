# Equipe de agentes do TDC: estado real

Regra da ordem executiva: nenhum agente conta como operacional antes de comprovar execução. Este documento separa três níveis.

| Nível | Significado |
|---|---|
| Configurado | perfil, formação, permissões e pacote do projeto existem em código e são testados |
| Executado (simulado) | rodou no fluxo `team` com o provedor determinístico; prova o encadeamento, a persistência e os controles, **não** a qualidade de um modelo |
| Executado (modelo real) | chamada real ao OpenRouter com modelo gratuito |

| Agente | Perfil | Configurado | Executado simulado | Modelo real |
|---|---|---|---|---|
| Supervisor | `agent:supervisor@1.0.0-team` | sim | sim (planejamento, correção, gate, entrega) | não |
| Briefing/Requisitos | `agent:briefing_requisitos@1.0.0-team` | sim | sim | não |
| Arquitetura | `agent:arquitetura@1.0.0-team` | sim | sim | não |
| Frontend | `agent:frontend@1.0.0-team` | sim | sim | não |
| Backend | `agent:backend@1.0.0-team` | sim | sim | não |
| Infra/DevOps | `agent:infra@1.0.0-team` | sim | sim (só artefatos; nada aplicado) | não |
| Segurança | `agent:seguranca@1.0.0-team` | sim | sim (veredito por evidência determinística) | não |
| QA | `agent:qa@1.0.0-team` | sim | sim (critérios AC-n × testes) | não |

## Bloqueio atual do modelo real
`scripts/real-provider-smoke.mjs` foi repetido nesta sessão e continua **FALHOU**: o OpenRouter recusa a credencial (401 `PROVIDER_AUTH`). O adaptador, o catálogo gratuito, a ausência de fallback e o bloqueio por custo estão testados com dublês; a chamada real não. Ação do proprietário: conferir/recolocar a chave do OpenRouter no ambiente `tentacle-digital` e pedir a repetição. Nada é cobrado: só modelos gratuitos verificados no catálogo são aceitos.

## Skills
Autorizadas por perfil em `src/team/skills.js`. Impeccable: **não instalada** (exige liberar `github.com` e escopo local; decisão pendente do proprietário).

## O que não foi feito (depende de autorização)
Aplicar `deploy/` no servidor, DNS/subdomínio, TLS, publicação pública, MFA em IdP real, cofre de credenciais.

## Próximos blocos (ver `docs/BACKLOG-TDC.md`)
Prioridade P1: Organization Registry, Repository Center, Credential Engine, Integration Center, Testing Center, ambientes executáveis (Sandbox/Staging), Auto Deploy. Execução real do backlog pela equipe exige o modelo real funcionando.

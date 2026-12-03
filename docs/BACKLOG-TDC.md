# Backlog do TDC: estado as-is das 94 capacidades

Classificado pelo **código existente** (não pela documentação). "Parcial" aponta para um arquivo real do repositório. **Nenhuma capacidade está "funcional"**: nenhuma foi homologada com modelo real nem em ambiente de servidor.

**Totais:** 94 capacidades · 0 funcionais · 94 parciais · 0 ausentes · 0 não verificadas.

## Marketing (7 de 7 com alguma implementação)

| ID | Capacidade | Estado | Evidência no código | Próximo incremento | Prioridade |
|---|---|---|---|---|---|
| TDC-CAP-10-01 | Marketing Factory | parcial | `src/marketing.js` | integração real com provedores (publicação/envio/gasto ficam bloqueados por política N1), pesquisa de mercado automatizada | P2 |
| TDC-CAP-10-02 | Brand Center | parcial | `src/marketing.js` | distribuição automática ao Design Studio e verificação visual do kit | P2 |
| TDC-CAP-10-03 | Creative Studio | parcial | `src/marketing.js` | geração de criativos por IA (depende de chave OpenRouter) e edição visual | P2 |
| TDC-CAP-10-04 | Analytics | parcial | `src/marketing.js` | conectores de API dos provedores (hoje só importação CSV) e atribuição multi-toque | P2 |
| TDC-CAP-10-05 | SEO e conteúdo | parcial | `src/marketing.js` | rastreamento externo, ranqueamento e velocidade (hoje auditoria de HTML fornecido) | P2 |
| TDC-CAP-10-06 | CRM e relacionamento | parcial | `src/marketing.js` | envio real de mensagens (hoje simulado, com consentimento e opt-out aplicados) | P2 |
| TDC-CAP-10-07 | Mídia e publicidade | parcial | `src/marketing.js` | contas de anúncio conectadas e gasto real (bloqueados; verba proposta ≠ autorizada ≠ gasta) | P2 |

## Core (9 de 9 com alguma implementação)

| ID | Capacidade | Estado | Evidência no código | Próximo incremento | Prioridade |
|---|---|---|---|---|---|
| TDC-CAP-01-01 | Identity Core | parcial | `src/secops.js` | SSO/OIDC, convite e recuperação de senha, passkeys (hoje: usuários, MFA e sessões com revogação) | P1 |
| TDC-CAP-01-02 | Security Core | parcial | `src/secops.js` | ABAC aplicado (as políticas são simuladas, não aplicadas) | P1 |
| TDC-CAP-01-03 | Privacy & Compliance | parcial | `src/secops.js` | parecer jurídico, DPIA completa e canal do titular externo | P2 |
| TDC-CAP-01-04 | Organization Registry | parcial | `src/center.js` | convites, papéis por projeto, suspensão/retomada pela interface | P1 |
| TDC-CAP-01-05 | Project Registry | parcial | `src/registry.js` | importação, vínculo com repositório/Drive, Product Tree | P1 |
| TDC-CAP-01-06 | Product Tree | parcial | `src/producttree.js` | permissões por nó e templates de árvore; homologação | P2 |
| TDC-CAP-01-07 | Design System | parcial | `src/studios3.js` | comparação visual com os originais aprovados (não anexados), biblioteca de componentes navegável com pré-visualização | P2 |
| TDC-CAP-01-08 | Event Engine | parcial | `src/events.js` | consumidores externos (webhook de saída) e política de retenção de eventos | P2 |
| TDC-CAP-01-09 | Audit Engine | parcial | `src/secops.js` | assinatura/encadeamento de hash dos eventos e exportação agendada | P2 |

## Desenvolvimento (13 de 13 com alguma implementação)

| ID | Capacidade | Estado | Evidência no código | Próximo incremento | Prioridade |
|---|---|---|---|---|---|
| TDC-CAP-02-01 | AI Workspace | parcial | `src/studios3.js` | execução da conversa com o provedor (depende de chave do proprietário), voz e anexos | P2 |
| TDC-CAP-02-02 | Code Workspace | parcial | `src/workspace.js` | chat contextual comprovado com provedor real; terminal interativo em container; homologação | P1 |
| TDC-CAP-02-03 | Manual Development Studio | parcial | `src/studios3.js` | execução de testes do ticket em isolamento e revisão por diff | P3 |
| TDC-CAP-02-04 | Project Factory | parcial | `src/factory.js` | modelos adicionais, repositório remoto privado criado de fato, homologação | P2 |
| TDC-CAP-02-05 | System Builder | parcial | `src/studios3.js` | implantação do pacote gerado em ambiente (hoje só gera e assina) | P3 |
| TDC-CAP-02-06 | Panel Studio | parcial | `src/studios.js` | widgets avançados, dados reais por API, edição visual; homologação | P3 |
| TDC-CAP-02-07 | Module Studio | parcial | `src/studios.js` | execução/empacotamento de módulos e registro de eventos; homologação | P3 |
| TDC-CAP-02-08 | Plugin Studio | parcial | `src/studios3.js` | sandbox endurecida para código não confiável e catálogo de permissões | P3 |
| TDC-CAP-02-09 | Chat Studio | parcial | `src/ai.js` | comprovar chamada real ao provedor (chave do proprietário); streaming; voz | P3 |
| TDC-CAP-02-10 | API Studio | parcial | `src/studios.js` | mock server dedicado e testes de contrato executados contra o serviço; homologação | P3 |
| TDC-CAP-02-11 | Database Studio | parcial | `src/studios3.js` | execução de migrações em banco real (somente após backup verificado) | P3 |
| TDC-CAP-02-12 | Automation Studio | parcial | `src/events.js` | gatilhos externos (webhook de entrada) e calendário por horário/fuso | P3 |
| TDC-CAP-02-13 | Workflow Studio | parcial | `src/events.js` | editor visual de grafo, ações com conectores aprovados e tempo-limite de aprovação | P3 |

## Profissionais (8 de 8 com alguma implementação)

| ID | Capacidade | Estado | Evidência no código | Próximo incremento | Prioridade |
|---|---|---|---|---|---|
| TDC-CAP-03-01 | Agent Factory | parcial | `src/agents.js` | agentes executando tarefas reais com grants por projeto; homologação | P1 |
| TDC-CAP-03-02 | Skill Center | parcial | `src/agents.js` | instalação real de skills externas (Impeccable pendente de decisão); distribuição por projeto | P2 |
| TDC-CAP-03-03 | Training Center | parcial | `src/agents.js` | banco de exercícios maior; avaliação por modelo comprovada com provedor real | P2 |
| TDC-CAP-03-04 | Team Assignment | parcial | `src/agents.js` | atribuição automática encadeada à orquestração de sessões | P1 |
| TDC-CAP-03-05 | Supervision Center | parcial | `src/agents.js` | integração das decisões ao motor de sessões; políticas por projeto | P1 |
| TDC-CAP-03-06 | Evaluation Center | parcial | `src/agents.js` | métricas de produção; recertificação periódica | P3 |
| TDC-CAP-03-07 | Work Center | parcial | `src/engine.js` | agenda, estimativas, capacidade e checkpoints na interface | P1 |
| TDC-CAP-03-08 | AI Orchestrator | parcial | `src/ai.js` | chamada real ao OpenRouter ainda não comprovada neste ambiente; roteamento automático por custo/latência | P1 |

## Integrações (9 de 9 com alguma implementação)

| ID | Capacidade | Estado | Evidência no código | Próximo incremento | Prioridade |
|---|---|---|---|---|---|
| TDC-CAP-04-01 | Integration Center | parcial | `src/integ2.js` | conexão real por parceiro (exige conta/app OAuth de teste); 98 provedores catalogados não são 98 integrações | P1 |
| TDC-CAP-04-02 | Connector Builder | parcial | `src/integ3.js` | chamada live (sem egress/credencial homologada), importação de OpenAPI de terceiros e OAuth por conector | P2 |
| TDC-CAP-04-03 | API Center | parcial | `src/integ3.js` | documentação interativa (Swagger UI) e versionamento paralelo de APIs | P2 |
| TDC-CAP-04-04 | API Gateway | parcial | `src/integ3.js` | proxy para upstream externo, mTLS e cota por plano (hoje só handlers internos allowlisted) | P2 |
| TDC-CAP-04-05 | Credential Engine | parcial | `src/vault.js` | chave-mestra em KMS/HSM, rotação agendada, expiração e escopo por projeto | P1 |
| TDC-CAP-04-06 | MCP Gateway | parcial | `src/integ3.js` | transporte stdio/SSE, ferramentas de escrita e servidores MCP externos | P2 |
| TDC-CAP-04-07 | Technology Center | parcial | `src/integ3.js` | detecção de licença por SBOM e checagem de compatibilidade automatizada | P2 |
| TDC-CAP-04-08 | Biblioteca universal | parcial | `src/integ3.js` | busca semântica e dependências entre itens | P2 |
| TDC-CAP-04-09 | Marketplace privado | parcial | `src/integ3.js` | distribuição entre organizações e pacotes assinados (hoje catálogo privado por organização) | P3 |

## Infraestrutura (12 de 12 com alguma implementação)

| ID | Capacidade | Estado | Evidência no código | Próximo incremento | Prioridade |
|---|---|---|---|---|---|
| TDC-CAP-05-01 | Infrastructure Center | parcial | `src/infra.js` | coleta contínua agendada, múltiplos nós e traces distribuídos (hoje amostra manual do processo) | P1 |
| TDC-CAP-05-02 | Hosting Center | parcial | `src/infra.js` | aplicar a stack em servidor real (depende de servidor e autorização) | P3 |
| TDC-CAP-05-03 | Storage Center | parcial | `src/custody.js` | destinos Drive/S3 reais (sem credenciais) e deduplicação entre organizações | P2 |
| TDC-CAP-05-04 | Data Center | parcial | `src/infra.js` | réplica/PITR e outros engines (hoje SQLite com integrity_check) | P3 |
| TDC-CAP-05-05 | Terminal Center | parcial | `src/termcenter.js` | terminal interativo em container dedicado por sessão (fora do escopo atual) | P2 |
| TDC-CAP-05-06 | Cloud Terminal Engine | parcial | `src/tools.js` | sessões interativas, reconexão e cancelamento por API | P2 |
| TDC-CAP-05-07 | Domain Center | parcial | `src/infra.js` | consulta DNS e emissão TLS reais (dependem de domínio e autorização) | P1 |
| TDC-CAP-05-08 | Mail Center | parcial | `src/infra.js` | envio/leitura de e-mail e provisionamento de caixas (só validação de registros) | P3 |
| TDC-CAP-05-09 | Migration Center | parcial | `src/infra.js` | execução automatizada dos passos (hoje plano, gates e evidência manual) | P3 |
| TDC-CAP-05-10 | Backup & Recovery | parcial | `src/custody.js` | destino remoto, agendamento e restauração sobre produção (hoje criar/verificar/provar em área isolada) | P1 |
| TDC-CAP-05-11 | Auto Deploy | parcial | `deploy/install.sh` | rodar no servidor real (depende de servidor e subdomínio) e integrar ao painel | P1 |
| TDC-CAP-05-12 | AI FinOps | parcial | `src/infra.js` | custo por modelo pago (não utilizado) e alertas por e-mail | P2 |

## Custódia e conhecimento (7 de 7 com alguma implementação)

| ID | Capacidade | Estado | Evidência no código | Próximo incremento | Prioridade |
|---|---|---|---|---|---|
| TDC-CAP-06-01 | Drive Manager | parcial | `src/custody.js` | acesso real ao Drive por OAuth (hoje registro e verificação de hash informado) | P2 |
| TDC-CAP-06-02 | Repository Center | parcial | `src/center.js` | criação/clonagem por conector autorizado, branches e commits vinculados a versões | P1 |
| TDC-CAP-06-03 | Version Center | parcial | `src/versions.js` | tags/releases por organização, integração com promoção de ambiente | P2 |
| TDC-CAP-06-04 | Document Center | parcial | `src/custody.js` | edição colaborativa em tempo real e anexos por documento | P3 |
| TDC-CAP-06-05 | Recall AI | parcial | `src/custody.js` | recuperação semântica por embeddings e resposta gerada (hoje TF-IDF com fonte) | P2 |
| TDC-CAP-06-06 | Prompt Center | parcial | `src/custody.js` | execução do prompt em modelo e avaliação automática (hoje versão, aprovação e renderização) | P2 |
| TDC-CAP-06-07 | Intranet | parcial | `src/custody.js` | comentários, busca por página e navegação em árvore | P3 |

## Gestão e qualidade (8 de 8 com alguma implementação)

| ID | Capacidade | Estado | Evidência no código | Próximo incremento | Prioridade |
|---|---|---|---|---|---|
| TDC-CAP-07-01 | Painel central | parcial | `src/overview.js` | filtros por projeto/departamento, gráficos e cronograma | P1 |
| TDC-CAP-07-02 | Painel executivo | parcial | `src/studios3.js` | estimativa por capacidade e previsão dinâmica dependem de tarefas registradas no Architecture Center | P2 |
| TDC-CAP-07-03 | Architecture Center | parcial | `src/arch.js` | telemetria OpenTelemetry (dependências observadas em runtime), layout automático ELK, renderer interativo com zoom/pan e PDF | P2 |
| TDC-CAP-07-04 | Security Center | parcial | `src/secops.js` | varredura de vulnerabilidades de dependências (sem base offline) e integração com SIEM | P1 |
| TDC-CAP-07-05 | Sandbox | parcial | `src/runtime.js` | isolamento de rede por container, URL por subdomínio do ambiente, cotas de CPU | P1 |
| TDC-CAP-07-06 | Staging | parcial | `src/runtime.js` | dados e banco próprios do ambiente, URL por subdomínio, janela de promoção | P1 |
| TDC-CAP-07-07 | Testing Center | parcial | `src/testing.js` | execução de testes pelo próprio ambiente (hoje só registro e importação do operador), testes de interface gravados | P1 |
| TDC-CAP-07-08 | Publish Center | parcial | `src/studios3.js` | publicação externa real (bloqueada: Q50 NO-GO), gates com evidências de homologação | P1 |

## Criação (15 de 15 com alguma implementação)

| ID | Capacidade | Estado | Evidência no código | Próximo incremento | Prioridade |
|---|---|---|---|---|---|
| TDC-CAP-08-01 | Design & Creative Factory | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-02 | Brand Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-03 | Graphic Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-04 | UI/UX Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-05 | Image Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-06 | Web Design | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-07 | Video Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-08 | Motion Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-09 | 3D Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-10 | Audio Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-11 | Social Design | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-12 | Presentation Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-13 | Campaign Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-14 | Template Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |
| TDC-CAP-08-15 | Prototype Studio | parcial | `src/design.js` | IA generativa (sem chave), ferramentas externas citadas (Penpot/Whisper/Lottie) não integradas | P3 |

## Sites e comércio (6 de 6 com alguma implementação)

| ID | Capacidade | Estado | Evidência no código | Próximo incremento | Prioridade |
|---|---|---|---|---|---|
| TDC-CAP-09-01 | Site Studio | parcial | `src/builder.js` | publicação em destino de teste com domínio, tags/SEO por IA (depende da chave), várias páginas e biblioteca de seções do site | P1 |
| TDC-CAP-09-02 | Commerce Studio | parcial | `src/commerce.js` | conectores reais com conta de teste, Checkout/Product Page/Mobile Studio, App Store, aprovação visual das famílias de temas pelo proprietário | P1 |
| TDC-CAP-09-03 | Checkout Studio | parcial | `src/checkout.js` | PSP real com conta de teste; Q38 final do proprietário; interface de edição de campos | P1 |
| TDC-CAP-09-04 | Theme Studio | parcial | `src/themelab.js` | adaptadores Twig/Stencil, regressão visual, aprovação estética das famílias (src/families.js) | P1 |
| TDC-CAP-09-05 | Store Builder | parcial | `src/builder.js` | páginas por rota ligadas ao tema, vitrines com dados reais da loja, publicação em destino de teste | P2 |
| TDC-CAP-09-06 | Commerce App Store | parcial | `src/apps.js` | Q37 (planos mínimos) e envio real de mensagens (exige provedor) | P2 |

## Critério de prioridade

P1 = fundação e jornada real até ambiente; P2 = depende da fundação; P3 = estúdios e módulos de criação, importação e marketing (só após a plataforma operar). O proprietário decide a ordem de importação de projetos e produtos; nada foi pré-cadastrado.

# Correspondência das 404 linhas de navegação (Caderno 18) — Bloco 4

Gerada por `node scripts/audit-b4.mjs`. Todas as rotas, menus e submenus aprovados foram **preservados** (registro canônico, teste NAV-01..08). Esta tabela diz, linha a linha, onde cada item aprovado está hoje. Estado de teste de cada linha: NOT_TESTED (nenhuma linha foi homologada). A coluna "classificação anterior" é a heurística do Bloco 1, mantida para rastreio (não representa o estado atual).

**Totais:** 404 linhas · 135 × A — rota preservada, visão dedicada e destino resolvido · 217 × B — rota preservada e visão dedicada; destino do anexo não resolvido a outra rota · 43 × D — rota preservada (página de capacidade), sem visão dedicada nem destino · 9 × C — rota preservada (página de capacidade), destino resolvido

| Linha | Capacidade | Rótulo aprovado | Ação | Destino aprovado | Rota atual | Visão | Destino resolvido | Classe |
|---|---|---|---|---|---|---|---|---|
| NAV-01-01-01 | 01-01 | Sessões | Listar dispositivos e revogar sessão | Security Center | /tdc/organizacao/identity-core | ident | /tdc/organizacao/security-center (inferido) | A |
| NAV-01-01-02 | 01-01 | Autenticação | Configurar MFA e método aprovado | Identidade e Acesso | /tdc/organizacao/identity-core | ident | /tdc/organizacao/identity-core (inferido) | A |
| NAV-01-01-03 | 01-01 | Identidades de serviço | Emitir vínculo escopado | Credential Engine | /tdc/organizacao/identity-core | ident | /tdc/integracoes/credential-engine (inferido) | A |
| NAV-01-01-04 | 01-01 | Eventos | Registrar autenticação e revogação | Audit Engine | /tdc/organizacao/identity-core | ident | /tdc/organizacao/audit-engine (inferido) | A |
| NAV-01-02-01 | 01-02 | Políticas | Avaliar ação e objeto | resultado permitido ou bloqueado | /tdc/organizacao/security-core | secpol | — | B |
| NAV-01-02-02 | 01-02 | Proteção de recursos | Classificar escopo de novo ativo | inventário de segurança | /tdc/organizacao/security-core | secpol | — | B |
| NAV-01-02-03 | 01-02 | Contenção | Suspender acesso autorizado | runtime e Audit Engine | /tdc/organizacao/security-core | secpol | /tdc/organizacao/audit-engine (inferido) | A |
| NAV-01-02-04 | 01-02 | Verificações | Executar controles defensivos | Testing Center | /tdc/organizacao/security-core | secpol | /tdc/ambientes/testing (inferido) | A |
| NAV-01-03-01 | 01-03 | Inventário de tratamento | Registrar categoria, responsável e finalidade | acervo de privacidade | /tdc/organizacao/privacy-e-compliance | privacy | — | B |
| NAV-01-03-02 | 01-03 | Titulares | Receber e acompanhar solicitações | fila restrita | /tdc/organizacao/privacy-e-compliance | privacy | — | B |
| NAV-01-03-03 | 01-03 | Retenção | Revisar política e descarte autorizado | Storage Center | /tdc/organizacao/privacy-e-compliance | privacy | /tdc/infra/storage-center (inferido) | A |
| NAV-01-03-04 | 01-03 | Evidências | Vincular incidentes e relatórios | Document Center | /tdc/organizacao/privacy-e-compliance | privacy | /tdc/custodia/document-center (inferido) | A |
| NAV-01-04-01 | 01-04 | Organizações | Criar e editar titular | organização | /tdc/organizacao/organization-registry | org | — | B |
| NAV-01-04-02 | 01-04 | Empresas e marcas | Vincular identidade | Brand Center | /tdc/organizacao/organization-registry | org | /tdc/marketing/brand-center (inferido) | A |
| NAV-01-04-03 | 01-04 | Membros | Convidar e atribuir papel autorizado | Identity Core | /tdc/organizacao/organization-registry | org | /tdc/organizacao/identity-core (inferido) | A |
| NAV-01-04-04 | 01-04 | Histórico | Revisar mudanças de titularidade | Audit Engine | /tdc/organizacao/organization-registry | org | /tdc/organizacao/audit-engine (inferido) | A |
| NAV-01-05-01 | 01-05 | Projetos | Listar por titular e estado | detalhe do projeto | /tdc/painel/project-registry | projects | — | B |
| NAV-01-05-02 | 01-05 | Novo projeto | Registrar escopo e ID | Project Factory | /tdc/painel/project-registry | projects | /tdc/code/project-factory (inferido) | A |
| NAV-01-05-03 | 01-05 | Recursos vinculados | Listar vínculos por tipo | estúdio compatível | /tdc/painel/project-registry | projects | — | B |
| NAV-01-05-04 | 01-05 | Versões e arquivamento | Consultar ou encerrar referência | Version Center | /tdc/painel/project-registry | projects | /tdc/custodia/version-center (inferido) | A |
| NAV-01-06-01 | 01-06 | Árvore | Expandir empresa, família, produto, projeto e módulo | detalhe | /tdc/painel/product-tree | ptree | — | B |
| NAV-01-06-02 | 01-06 | Pesquisa | Localizar item por nome e ID | resultado filtrado | /tdc/painel/product-tree | ptree | — | B |
| NAV-01-06-03 | 01-06 | Reorganização | Alterar classificação lógica com arrastar e soltar | árvore atualizada | /tdc/painel/product-tree | ptree | — | B |
| NAV-01-06-04 | 01-06 | Destinos | Escolher ambiente manualmente | Sandbox, Testing ou Staging | /tdc/painel/product-tree | ptree | /tdc/ambientes/sandbox (inferido) | A |
| NAV-01-07-01 | 01-07 | Tokens | Consultar regras de tema, cor e tipografia | versão | /tdc/organizacao/design-system | dsys | — | B |
| NAV-01-07-02 | 01-07 | Componentes | Visualizar estados e acessibilidade | prévia | /tdc/organizacao/design-system | dsys | — | B |
| NAV-01-07-03 | 01-07 | Bibliotecas | Vincular versão autorizada | estúdio selecionado | /tdc/organizacao/design-system | dsys | — | B |
| NAV-01-07-04 | 01-07 | Propostas | Revisar mudança e aprovar | Version Center | /tdc/organizacao/design-system | dsys | /tdc/custodia/version-center (inferido) | A |
| NAV-01-08-01 | 01-08 | Fluxos de eventos | Filtrar por correlação | cadeia do projeto | /tdc/organizacao/event-engine | events | — | B |
| NAV-01-08-02 | 01-08 | Entregas | Inspecionar consumidor e estado | diagnóstico | /tdc/organizacao/event-engine | events | — | B |
| NAV-01-08-03 | 01-08 | Reprocessamento | Reenfileirar evento autorizado e idempotente | fila | /tdc/organizacao/event-engine | events | — | B |
| NAV-01-08-04 | 01-08 | Contratos | Revisar tipo e versão | API Center | /tdc/organizacao/event-engine | events | /tdc/integracoes/api-center (inferido) | A |
| NAV-01-09-01 | 01-09 | Trilhas | Buscar evento por ator e recurso | detalhe | /tdc/organizacao/audit-engine | auditc | — | B |
| NAV-01-09-02 | 01-09 | Evidências | Consultar origem e versões relacionadas | Git ou Drive conforme acesso | /tdc/organizacao/audit-engine | auditc | — | B |
| NAV-01-09-03 | 01-09 | Exportar | Produzir relatório redigido | Document Center | /tdc/organizacao/audit-engine | auditc | /tdc/custodia/document-center (inferido) | A |
| NAV-01-09-04 | 01-09 | Retenção | Consultar prazo e política | Privacy & Compliance | /tdc/organizacao/audit-engine | auditc | /tdc/organizacao/privacy-e-compliance (inferido) | A |
| NAV-02-01-01 | 02-01 | Nova conversa | Enviar texto, voz e anexos | chat persistido | /tdc/ia/ai-workspace | aiws | — | B |
| NAV-02-01-02 | 02-01 | Histórico e busca | Abrir conversa anterior | sessão contextual | /tdc/ia/ai-workspace | aiws | — | B |
| NAV-02-01-03 | 02-01 | Espaços e tarefas | Vincular contexto autorizado | Work Center | /tdc/ia/ai-workspace | aiws | /tdc/profissionais/work-center (inferido) | A |
| NAV-02-01-04 | 02-01 | Plugins e biblioteca | Escolher ferramenta compatível | Integration Center ou Biblioteca universal | /tdc/ia/ai-workspace | aiws | /tdc/integracoes/biblioteca-universal (inferido) | A |
| NAV-02-01-05 | 02-01 | Configurações | Escolher política permitida de modelo e preferências | AI Orchestrator | /tdc/ia/ai-workspace | aiws | /tdc/profissionais/ai-orchestrator (inferido) | A |
| NAV-02-02-01 | 02-02 | Visão geral | Iniciar uma das seis ações ou conversar | projeto ou chat | /tdc/code/code-workspace | workspace | — | B |
| NAV-02-02-02 | 02-02 | Meus projetos e Meus arquivos | Criar, importar e abrir checkout | projeto individual | /tdc/code/code-workspace | workspace | — | B |
| NAV-02-02-03 | 02-02 | Repositórios e Desenvolvimento | Selecionar branch, acessar código e diff | operação contextual | /tdc/code/code-workspace | workspace | — | B |
| NAV-02-02-04 | 02-02 | Agentes, Módulos e Integrações | Vincular capacidades com autorização | Agent Factory, Module Studio ou Integration Center | /tdc/code/code-workspace | workspace | /tdc/integracoes/integration-center (inferido) | A |
| NAV-02-02-05 | 02-02 | Banco, Terminais e Servidores | Abrir ferramentas do ambiente | Data/Terminal/Hosting Center | /tdc/code/code-workspace | workspace | /tdc/infra/hosting-center (inferido) | A |
| NAV-02-02-06 | 02-02 | Testes, Publicações e Meus trabalhos | Acompanhar resultado e liberar versão autorizada | Testing, Publish ou Work Center | /tdc/code/code-workspace | workspace | /tdc/profissionais/work-center (inferido) | A |
| NAV-02-02-07 | 02-02 | Configurações | Editar preferências, tema e ambiente | Code Workspace | /tdc/code/code-workspace | workspace | /tdc/code/code-workspace (inferido) | A |
| NAV-02-02-08 | 02-02 | No projeto | Home, Novo chat, Buscar chats, Espaços, Tarefas, Plugins, Mais, histórico, composer e ações Salvar/Distribuir/Prévia/Publicar | contexto do projeto | /tdc/code/code-workspace | workspace | — | B |
| NAV-02-03-01 | 02-03 | Projetos | Selecionar branch e ambiente | sessão isolada | /tdc/code/manual-development-studio | mdev | — | B |
| NAV-02-03-02 | 02-03 | Editor | Editar manualmente e acompanhar diff | Repository Center | /tdc/code/manual-development-studio | mdev | /tdc/custodia/repository-center (inferido) | A |
| NAV-02-03-03 | 02-03 | Terminal e testes | Rodar ação autorizada | Terminal e Testing Center | /tdc/code/manual-development-studio | mdev | /tdc/ambientes/testing (inferido) | A |
| NAV-02-03-04 | 02-03 | Entrega | Registrar commit e evidências | Version Center | /tdc/code/manual-development-studio | mdev | /tdc/custodia/version-center (inferido) | A |
| NAV-02-04-01 | 02-04 | Novo e Meus projetos | Criar, importar ou abrir | projeto | /tdc/code/project-factory | factory | — | B |
| NAV-02-04-02 | 02-04 | Briefing e requisitos | Registrar objetivo e aceite | backlog | /tdc/code/project-factory | factory | — | B |
| NAV-02-04-03 | 02-04 | Escopo, planejamento e equipes | Aprovar plano e atribuir | Work Center | /tdc/code/project-factory | factory | /tdc/profissionais/work-center (inferido) | A |
| NAV-02-04-04 | 02-04 | Arquitetura, Repositório e Infraestrutura | Vincular contratos e ambientes | respectivas centrais | /tdc/code/project-factory | factory | — | B |
| NAV-02-04-05 | 02-04 | UX/UI, Dados, Frontend, Backend, Integrações e Segurança | Abrir frente | estúdio contextual | /tdc/code/project-factory | factory | — | B |
| NAV-02-04-06 | 02-04 | Testes, Documentação, Versões e Entrega | Homologar e custodiar | Testing e Version Center | /tdc/code/project-factory | factory | /tdc/custodia/version-center (inferido) | A |
| NAV-02-05-01 | 02-05 | Base de projeto | Selecionar arquitetura e versão | composição | /tdc/code/system-builder | sysb | — | B |
| NAV-02-05-02 | 02-05 | Módulos e dependências | Vincular e validar contratos | grafo | /tdc/code/system-builder | sysb | — | B |
| NAV-02-05-03 | 02-05 | Painéis e integrações | Associar telas e conectores | Panel Studio e Integration Center | /tdc/code/system-builder | sysb | /tdc/integracoes/integration-center (inferido) | A |
| NAV-02-05-04 | 02-05 | Validar e distribuir | Produzir versão candidata | Sandbox ou Staging autorizado | /tdc/code/system-builder | sysb | /tdc/ambientes/sandbox (inferido) | A |
| NAV-02-06-01 | 02-06 | Biblioteca | Escolher template próprio ou importável | prévia | /tdc/code/panel-studio | st-panel | — | B |
| NAV-02-06-02 | 02-06 | Editor | Compor páginas, menu, submenus, formulários e ações | painel editável | /tdc/code/panel-studio | st-panel | — | B |
| NAV-02-06-03 | 02-06 | Dados e permissões | Vincular contrato e papel | API Center e Security Core | /tdc/code/panel-studio | st-panel | /tdc/organizacao/security-core (inferido) | A |
| NAV-02-06-04 | 02-06 | Prévia e versões | Testar navegação e exportar | Code Workspace e Version Center | /tdc/code/panel-studio | st-panel | /tdc/custodia/version-center (inferido) | A |
| NAV-02-07-01 | 02-07 | Catálogo | Abrir módulo e histórico | detalhe | /tdc/code/module-studio | st-module | — | B |
| NAV-02-07-02 | 02-07 | Criar/editar | Modelar capacidade, configuração e manifesto | versão candidata | /tdc/code/module-studio | st-module | — | B |
| NAV-02-07-03 | 02-07 | Contratos | Vincular API, eventos e dependências | API Center | /tdc/code/module-studio | st-module | /tdc/integracoes/api-center (inferido) | A |
| NAV-02-07-04 | 02-07 | Distribuição | Publicar versão internamente autorizada | Biblioteca universal e projetos | /tdc/code/module-studio | st-module | /tdc/integracoes/biblioteca-universal (inferido) | A |
| NAV-02-08-01 | 02-08 | Catálogo e compatibilidade | Selecionar host e permissões | ficha | /tdc/code/plugin-studio | plug | — | B |
| NAV-02-08-02 | 02-08 | Editor | Criar manifesto, ações e pontos de extensão | build | /tdc/code/plugin-studio | plug | — | B |
| NAV-02-08-03 | 02-08 | Teste isolado | Verificar contrato e escopo | Testing Center | /tdc/code/plugin-studio | plug | /tdc/ambientes/testing (inferido) | A |
| NAV-02-08-04 | 02-08 | Distribuir | Disponibilizar versão aprovada | Marketplace privado | /tdc/code/plugin-studio | plug | /tdc/integracoes/marketplace-privado (inferido) | A |
| NAV-02-09-01 | 02-09 | Configurar sala | Definir contexto, identidade, ferramentas e acesso | configuração versionada | /tdc/code/chat-studio | chat | — | B |
| NAV-02-09-02 | 02-09 | Composer | Configurar texto, voz e anexos | prévia | /tdc/code/chat-studio | chat | — | B |
| NAV-02-09-03 | 02-09 | Histórico e dados | Escolher retenção e escopo | Security e Privacy | /tdc/code/chat-studio | chat | — | B |
| NAV-02-09-04 | 02-09 | Homologação | Testar sessão e troca de contexto | Testing Center | /tdc/code/chat-studio | chat | /tdc/ambientes/testing (inferido) | A |
| NAV-02-10-01 | 02-10 | Catálogo | Pesquisar serviços | contrato | /tdc/code/api-studio | st-api | — | B |
| NAV-02-10-02 | 02-10 | Editor | Definir operações, schemas e erros | API Center | /tdc/code/api-studio | st-api | /tdc/integracoes/api-center (inferido) | A |
| NAV-02-10-03 | 02-10 | Segurança | Atribuir identidade, cotas e permissões | API Gateway | /tdc/code/api-studio | st-api | /tdc/integracoes/api-gateway (inferido) | A |
| NAV-02-10-04 | 02-10 | Teste e distribuição | Validar contrato e versão | Testing e Integration Center | /tdc/code/api-studio | st-api | /tdc/integracoes/integration-center (inferido) | A |
| NAV-02-11-01 | 02-11 | Modelagem | Desenhar schema e relações | Data Center | /tdc/code/database-studio | dbs | /tdc/infra/data-center (inferido) | A |
| NAV-02-11-02 | 02-11 | Migrações | Revisar diff e dependências | Migration Center | /tdc/code/database-studio | dbs | /tdc/infra/migration-center (inferido) | A |
| NAV-02-11-03 | 02-11 | Consultas | Executar leitura autorizada e registrar evidência | terminal SQL escopado | /tdc/code/database-studio | dbs | — | B |
| NAV-02-11-04 | 02-11 | Segurança e backup | Conferir políticas e restauração | Security e Backup | /tdc/code/database-studio | dbs | — | B |
| NAV-02-12-01 | 02-12 | Regras | Definir evento, filtro e ação autorizada | automação | /tdc/code/automation-studio | auto | — | B |
| NAV-02-12-02 | 02-12 | Gatilhos | Escolher calendário ou evento registrado | Event Engine | /tdc/code/automation-studio | auto | /tdc/organizacao/event-engine (inferido) | A |
| NAV-02-12-03 | 02-12 | Simulação | Usar entrada sintética e conferir efeito | Testing Center | /tdc/code/automation-studio | auto | /tdc/ambientes/testing (inferido) | A |
| NAV-02-12-04 | 02-12 | Execuções | Acompanhar erro, retry e cancelamento | Work Center | /tdc/code/automation-studio | auto | /tdc/profissionais/work-center (inferido) | A |
| NAV-02-13-01 | 02-13 | Fluxos | Abrir modelo ou versão | editor visual | /tdc/code/workflow-studio | wfs | — | B |
| NAV-02-13-02 | 02-13 | Dependências e tarefas | Atribuir papéis, entradas e gates | grafo | /tdc/code/workflow-studio | wfs | — | B |
| NAV-02-13-03 | 02-13 | Aprovações | Confirmar pontos humanos e timeout | Work Center | /tdc/code/workflow-studio | wfs | /tdc/profissionais/work-center (inferido) | A |
| NAV-02-13-04 | 02-13 | Publicação interna | Validar cenário e distribuir versão privada | Biblioteca universal | /tdc/code/workflow-studio | wfs | /tdc/integracoes/biblioteca-universal (inferido) | A |
| NAV-03-01-01 | 03-01 | Workspace | Abrir profissionais, equipes, projetos vinculados e trabalhos ativos | ficha ou tarefa | /tdc/profissionais/agent-factory | agentf | — | B |
| NAV-03-01-02 | 03-01 | Briefing Center | Criar entrevista, requisitos e escopo | Work Center | /tdc/profissionais/agent-factory | agentf | /tdc/profissionais/work-center (inferido) | A |
| NAV-03-01-03 | 03-01 | Agent Library | Navegar departamentos, perfis, importar e clonar | estação profissional | /tdc/profissionais/agent-factory | agentf | — | B |
| NAV-03-01-04 | 03-01 | Skills e Training | Vincular tecnologias e exercícios | Skill/Training Center | /tdc/profissionais/agent-factory | agentf | /tdc/profissionais/training-center (inferido) | A |
| NAV-03-01-05 | 03-01 | Atribuição, supervisão e avaliação | Validar prontidão | Team Assignment, Supervision e Evaluation Center | /tdc/profissionais/agent-factory | agentf | /tdc/profissionais/evaluation-center (inferido) | A |
| NAV-03-02-01 | 03-02 | Biblioteca e próprias | Filtrar origem, versão e finalidade | ficha | /tdc/profissionais/skill-center | skillc | — | B |
| NAV-03-02-02 | 03-02 | Importar, criar e editor | Validar licença, conteúdo e dependências | candidata | /tdc/profissionais/skill-center | skillc | — | B |
| NAV-03-02-03 | 03-02 | Compatibilidade | Testar em tarefa sintética | Evaluation Center | /tdc/profissionais/skill-center | skillc | /tdc/profissionais/evaluation-center (inferido) | A |
| NAV-03-02-04 | 03-02 | Distribuir | Vincular versão por projeto e agente | Agent Factory | /tdc/profissionais/skill-center | skillc | /tdc/profissionais/agent-factory (inferido) | A |
| NAV-03-03-01 | 03-03 | Formação | Consultar trilhas, exemplos e preferências autorizadas | currículo | /tdc/profissionais/training-center | train | — | B |
| NAV-03-03-02 | 03-03 | Exercícios | Executar prática isolada | Evaluation Center | /tdc/profissionais/training-center | train | /tdc/profissionais/evaluation-center (inferido) | A |
| NAV-03-03-03 | 03-03 | Feedback | Registrar desempenho e melhorias | dossiê | /tdc/profissionais/training-center | train | — | B |
| NAV-03-03-04 | 03-03 | Histórico | Consultar versão e evidência de conclusão | Agent Factory | /tdc/profissionais/training-center | train | /tdc/profissionais/agent-factory (inferido) | A |
| NAV-03-04-01 | 03-04 | Projetos e equipes | Selecionar escopo e necessidade | composição | /tdc/profissionais/team-assignment | assign | — | B |
| NAV-03-04-02 | 03-04 | Seleção | Filtrar competência, licença e disponibilidade | lista elegível | /tdc/profissionais/team-assignment | assign | — | B |
| NAV-03-04-03 | 03-04 | Autorizações | Conferir runtime, ferramenta e papel | autorização do responsável | /tdc/profissionais/team-assignment | assign | — | B |
| NAV-03-04-04 | 03-04 | Atribuição | Criar trabalho persistente | Work Center | /tdc/profissionais/team-assignment | assign | /tdc/profissionais/work-center (inferido) | A |
| NAV-03-05-01 | 03-05 | Equipe | Ver responsáveis e carga | distribuição | /tdc/profissionais/supervision-center | superv | — | B |
| NAV-03-05-02 | 03-05 | Trabalhos e bloqueios | Priorizar e devolver correção | responsável no Work Center | /tdc/profissionais/supervision-center | superv | /tdc/profissionais/work-center (inferido) | A |
| NAV-03-05-03 | 03-05 | Aprovações | Escalar decisões e conferir independência | fluxo de revisão | /tdc/profissionais/supervision-center | superv | — | B |
| NAV-03-05-04 | 03-05 | Relatórios | Consultar atraso, resultado e evidências | Painel executivo | /tdc/profissionais/supervision-center | superv | /tdc/painel/painel-executivo (inferido) | A |
| NAV-03-06-01 | 03-06 | Competências | Abrir critérios por cargo e skill | avaliação | /tdc/profissionais/evaluation-center | evalc | — | B |
| NAV-03-06-02 | 03-06 | Casos práticos | Executar prova sintética | Testing Center | /tdc/profissionais/evaluation-center | evalc | /tdc/ambientes/testing (inferido) | A |
| NAV-03-06-03 | 03-06 | Resultados | Registrar esperado, observado e reteste | histórico | /tdc/profissionais/evaluation-center | evalc | — | B |
| NAV-03-06-04 | 03-06 | Habilitação | Encaminhar parecer para responsável | Agent Factory | /tdc/profissionais/evaluation-center | evalc | /tdc/profissionais/agent-factory (inferido) | A |
| NAV-03-07-01 | 03-07 | Visão geral e todos os trabalhos | Filtrar ativos, fila e histórico | tarefa | /tdc/profissionais/work-center | work | — | B |
| NAV-03-07-02 | 03-07 | Agendamentos, estimativas e equipes | Planejar capacidade | execução remota | /tdc/profissionais/work-center | work | — | B |
| NAV-03-07-03 | 03-07 | Aprovações e checkpoints | Revisar entrega e dependências | etapa seguinte | /tdc/profissionais/work-center | work | — | B |
| NAV-03-07-04 | 03-07 | Resultados e monitoramento | Consultar artefatos e falhas | Git, Drive ou diagnóstico | /tdc/profissionais/work-center | work | — | B |
| NAV-03-07-05 | 03-07 | Configurações e painel executivo | Revisar políticas e indicadores | Supervision Center | /tdc/profissionais/work-center | work | /tdc/profissionais/supervision-center (inferido) | A |
| NAV-03-08-01 | 03-08 | Provedores e modelos | Configurar adaptadores autorizados | catálogo de execução | /tdc/profissionais/ai-orchestrator | aiorch | — | B |
| NAV-03-08-02 | 03-08 | Roteamento | Escolher capacidade conforme política | tarefa | /tdc/profissionais/ai-orchestrator | aiorch | — | B |
| NAV-03-08-03 | 03-08 | Execuções | Registrar etapas, erro e checkpoint | Work Center | /tdc/profissionais/ai-orchestrator | aiorch | /tdc/profissionais/work-center (inferido) | A |
| NAV-03-08-04 | 03-08 | Consumo | Conferir cota, custo e bloqueios | AI FinOps | /tdc/profissionais/ai-orchestrator | aiorch | /tdc/infra/ai-finops (inferido) | A |
| NAV-04-01-01 | 04-01 | Catálogo e tecnologias próprias | Pesquisar por categoria e compatibilidade | ficha | /tdc/integracoes/integration-center | integrations | — | B |
| NAV-04-01-02 | 04-01 | Meus conectores | Consultar vínculos e estados | gestão | /tdc/integracoes/integration-center | integrations | — | B |
| NAV-04-01-03 | 04-01 | Configurar | Abrir autorização oficial e voltar para parâmetros específicos | conexão | /tdc/integracoes/integration-center | integrations | — | B |
| NAV-04-01-04 | 04-01 | Criar conector e Arquiteturas | Testar contrato e mapeamento | Connector Builder | /tdc/integracoes/integration-center | integrations | /tdc/integracoes/connector-builder (inferido) | A |
| NAV-04-01-05 | 04-01 | Diagnósticos, monitoramento e documentação | Revisar validade, eventos e erros | evidência e API Center | /tdc/integracoes/integration-center | integrations | /tdc/integracoes/api-center (inferido) | A |
| NAV-04-02-01 | 04-02 | Novo e Contrato | Selecionar protocolo, auth e capacidades | versão | /tdc/integracoes/connector-builder | connb | — | B |
| NAV-04-02-02 | 04-02 | Mapeamento | Transformar campos e validar schema | testes | /tdc/integracoes/connector-builder | connb | — | B |
| NAV-04-02-03 | 04-02 | Simulação | Testar erros, limites e eventos | evidência | /tdc/integracoes/connector-builder | connb | — | B |
| NAV-04-02-04 | 04-02 | Distribuir | Liberar versão validada | catálogo contextual | /tdc/integracoes/connector-builder | connb | — | B |
| NAV-04-03-01 | 04-03 | Catálogo e guias | Abrir API versionada | documentação | /tdc/integracoes/api-center | apic | — | B |
| NAV-04-03-02 | 04-03 | Contratos | Importar ou editar OpenAPI/schema | versão | /tdc/integracoes/api-center | apic | — | B |
| NAV-04-03-03 | 04-03 | Validação e exemplos | Rodar casos próprios autorizados | Testing Center | /tdc/integracoes/api-center | apic | /tdc/ambientes/testing (inferido) | A |
| NAV-04-03-04 | 04-03 | Distribuição | Disponibilizar contrato | Connector Builder e Intranet | /tdc/integracoes/api-center | apic | /tdc/integracoes/connector-builder (inferido) | A |
| NAV-04-04-01 | 04-04 | Rotas e políticas | Vincular contrato, identidade e escopo | configuração | /tdc/integracoes/api-gateway | gateway | — | B |
| NAV-04-04-02 | 04-04 | Cotas e limites | Aplicar políticas por ator | monitoramento | /tdc/integracoes/api-gateway | gateway | — | B |
| NAV-04-04-03 | 04-04 | Eventos e erros | Observar operação redigida | diagnóstico | /tdc/integracoes/api-gateway | gateway | — | B |
| NAV-04-04-04 | 04-04 | Versões | Revisar e restaurar configuração autorizada | Version Center | /tdc/integracoes/api-gateway | gateway | /tdc/custodia/version-center (inferido) | A |
| NAV-04-05-01 | 04-05 | Referências | Listar entradas redigidas por empresa | detalhe autorizado | /tdc/integracoes/credential-engine | vault | — | B |
| NAV-04-05-02 | 04-05 | Vincular | Autorizar identidade de serviço por escopo | integração | /tdc/integracoes/credential-engine | vault | — | B |
| NAV-04-05-03 | 04-05 | Rotação e revogação | Registrar ação e expiração | Audit Engine | /tdc/integracoes/credential-engine | vault | /tdc/organizacao/audit-engine (inferido) | A |
| NAV-04-05-04 | 04-05 | Diagnóstico | Exibir validade sem valores | Integration Center | /tdc/integracoes/credential-engine | vault | /tdc/integracoes/integration-center (inferido) | A |
| NAV-04-06-01 | 04-06 | Servidores e ferramentas | Cadastrar contrato e capacidades | catálogo | /tdc/integracoes/mcp-gateway | mcpg | — | B |
| NAV-04-06-02 | 04-06 | Conexões | Validar autorização e escopo | vínculo | /tdc/integracoes/mcp-gateway | mcpg | — | B |
| NAV-04-06-03 | 04-06 | Chamadas | Acompanhar execução e rejeições | Work Center | /tdc/integracoes/mcp-gateway | mcpg | /tdc/profissionais/work-center (inferido) | A |
| NAV-04-06-04 | 04-06 | Auditoria | Consultar trilha por aplicação | Security Center | /tdc/integracoes/mcp-gateway | mcpg | /tdc/organizacao/security-center (inferido) | A |
| NAV-04-07-01 | 04-07 | Inventário | Filtrar módulos próprios, runtime, SDK, APIs e ferramentas | ficha | /tdc/integracoes/technology-center | tech | — | B |
| NAV-04-07-02 | 04-07 | Compatibilidade | Revisar versão, licença e dependências | avaliação | /tdc/integracoes/technology-center | tech | — | B |
| NAV-04-07-03 | 04-07 | Vinculação | Escolher projeto e uso permitido | estúdio | /tdc/integracoes/technology-center | tech | — | B |
| NAV-04-07-04 | 04-07 | Histórico | Conferir origem e atualização | Version Center | /tdc/integracoes/technology-center | tech | /tdc/custodia/version-center (inferido) | A |
| NAV-04-08-01 | 04-08 | Catálogos | Listar painéis, módulos, componentes, plugins, temas, APIs, agentes, skills e workflows | ficha | /tdc/integracoes/biblioteca-universal | lib | — | B |
| NAV-04-08-02 | 04-08 | Importar/criar | Classificar e validar origem | entrada versionada | /tdc/integracoes/biblioteca-universal | lib | — | B |
| NAV-04-08-03 | 04-08 | Prévia e seleção | Verificar dependências e escolher skill | estúdio | /tdc/integracoes/biblioteca-universal | lib | — | B |
| NAV-04-08-04 | 04-08 | Versões e vínculo | Preservar origem e aplicar no projeto escolhido | Version Center | /tdc/integracoes/biblioteca-universal | lib | /tdc/custodia/version-center (inferido) | A |
| NAV-04-09-01 | 04-09 | Catálogo | Explorar capacidades disponíveis à organização | ficha | /tdc/integracoes/marketplace-privado | mktp | — | B |
| NAV-04-09-02 | 04-09 | Avaliação | Revisar licença, origem e permissões | revisão | /tdc/integracoes/marketplace-privado | mktp | — | B |
| NAV-04-09-03 | 04-09 | Solicitar instalação | Criar pedido com destino | Work Center | /tdc/integracoes/marketplace-privado | mktp | /tdc/profissionais/work-center (inferido) | A |
| NAV-04-09-04 | 04-09 | Aplicados | Consultar versão e revogar vínculo autorizado | integração ou biblioteca | /tdc/integracoes/marketplace-privado | mktp | — | B |
| NAV-05-01-01 | 05-01 | Inventário e topologia | Localizar servidor, rede e ambiente | Hosting ou Architecture | /tdc/infra/infrastructure-center | infra | — | B |
| NAV-05-01-02 | 05-01 | Configurações | Visualizar runtimes, cotas e dependências | ficha | /tdc/infra/infrastructure-center | infra | — | B |
| NAV-05-01-03 | 05-01 | Monitoramento | Abrir eventos e métricas | painel contextual | /tdc/infra/infrastructure-center | infra | — | B |
| NAV-05-01-04 | 05-01 | Mudanças | Criar solicitação aprovada | Work Center | /tdc/infra/infrastructure-center | infra | /tdc/profissionais/work-center (inferido) | A |
| NAV-05-02-01 | 05-02 | Servidores e ambientes | Selecionar runtime, capacidade e versão | instância | /tdc/infra/hosting-center | hosting | — | B |
| NAV-05-02-02 | 05-02 | Provisionamento | Validar autorização e custo | tarefa | /tdc/infra/hosting-center | hosting | — | B |
| NAV-05-02-03 | 05-02 | Aplicações | Consultar deploy e URL privada | prévia | /tdc/infra/hosting-center | hosting | — | B |
| NAV-05-02-04 | 05-02 | Monitoramento | Ver alertas, rede e logs | Infrastructure Center | /tdc/infra/hosting-center | hosting | /tdc/infra/infrastructure-center (inferido) | A |
| NAV-05-03-01 | 05-03 | Volumes e objetos | Buscar recurso e titular | detalhe | /tdc/infra/storage-center | storage | — | B |
| NAV-05-03-02 | 05-03 | Acesso e retenção | Revisar políticas, links temporários e quotas | Security e Privacy | /tdc/infra/storage-center | storage | — | B |
| NAV-05-03-03 | 05-03 | Transferências | Acompanhar progresso e integridade | Drive Manager | /tdc/infra/storage-center | storage | /tdc/custodia/drive-manager (inferido) | A |
| NAV-05-03-04 | 05-03 | Backup | Vincular política e abrir restauração | Backup & Recovery | /tdc/infra/storage-center | storage | /tdc/infra/backup-e-recovery (inferido) | A |
| NAV-05-04-01 | 05-04 | Bancos | Listar e classificar schemas e ambientes | detalhe | /tdc/infra/data-center | datac | — | B |
| NAV-05-04-02 | 05-04 | Acesso | Rever identidade e privilégios | Security Center | /tdc/infra/data-center | datac | /tdc/organizacao/security-center (inferido) | A |
| NAV-05-04-03 | 05-04 | Dados e migrações | Abrir consulta permitida ou plano versionado | Database Studio/Migration Center | /tdc/infra/data-center | datac | /tdc/infra/migration-center (inferido) | A |
| NAV-05-04-04 | 05-04 | Backup e topologia | Conferir origem e restauração | Backup e Architecture | /tdc/infra/data-center | datac | — | B |
| NAV-05-05-01 | 05-05 | Sessões | Escolher organização, projeto, runtime e diretório | terminal real | /tdc/infra/terminal-center | termc | — | B |
| NAV-05-05-02 | 05-05 | Ferramentas | Identificar comandos autorizados | execução | /tdc/infra/terminal-center | termc | — | B |
| NAV-05-05-03 | 05-05 | Histórico e reconexão | Retomar e exportar registros redigidos | Work Center | /tdc/infra/terminal-center | termc | /tdc/profissionais/work-center (inferido) | A |
| NAV-05-05-04 | 05-05 | Configurações | Conferir limites e permissões | Security Center | /tdc/infra/terminal-center | termc | /tdc/organizacao/security-center (inferido) | A |
| NAV-05-06-01 | 05-06 | Executores | Registrar versões, quotas e disponibilidade | configuração | /tdc/infra/cloud-terminal-engine | cterm | — | B |
| NAV-05-06-02 | 05-06 | Sessão e execução | Processar comandos autorizados | saída e código de retorno | /tdc/infra/cloud-terminal-engine | cterm | — | B |
| NAV-05-06-03 | 05-06 | Cancelamento e reconexão | Controlar ciclo de sessão | Console | /tdc/infra/cloud-terminal-engine | cterm | — | B |
| NAV-05-06-04 | 05-06 | Auditoria | Persistir evidência redigida | Work Center e Audit Engine | /tdc/infra/cloud-terminal-engine | cterm | /tdc/organizacao/audit-engine (inferido) | A |
| NAV-05-07-01 | 05-07 | Domínios e subdomínios | Selecionar projeto e destino | ficha | /tdc/infra/domain-center | domainc | — | B |
| NAV-05-07-02 | 05-07 | DNS | Validar propriedade, registro e resolução | configuração | /tdc/infra/domain-center | domainc | — | B |
| NAV-05-07-03 | 05-07 | TLS | Verificar emissão e validade | estado | /tdc/infra/domain-center | domainc | — | B |
| NAV-05-07-04 | 05-07 | Trocar endereço | Preparar CNAME ou método aplicável e rollback | publicação contextual | /tdc/infra/domain-center | domainc | — | B |
| NAV-05-08-01 | 05-08 | Contas e domínios | Listar origens autorizadas | configuração | /tdc/infra/mail-center | mailc | — | B |
| NAV-05-08-02 | 05-08 | DNS e autenticação | Conferir requisitos e estado | Domain Center | /tdc/infra/mail-center | mailc | /tdc/infra/domain-center (inferido) | A |
| NAV-05-08-03 | 05-08 | Filas e logs | Diagnosticar entrega redigida | monitoramento | /tdc/infra/mail-center | mailc | — | B |
| NAV-05-08-04 | 05-08 | Modelos e testes | Validar envio controlado quando autorizado | evidência | /tdc/infra/mail-center | mailc | — | B |
| NAV-05-09-01 | 05-09 | Origem e destino | Registrar versões, ambientes e dependências | plano | /tdc/infra/migration-center | migr | — | B |
| NAV-05-09-02 | 05-09 | Alterações e impacto | Revisar diff e riscos | aprovação | /tdc/infra/migration-center | migr | — | B |
| NAV-05-09-03 | 05-09 | Testes e execução | Simular e, se autorizado, aplicar | registros | /tdc/infra/migration-center | migr | — | B |
| NAV-05-09-04 | 05-09 | Recuperação e evidências | Verificar rollback e consistência | Backup e Version Center | /tdc/infra/migration-center | migr | /tdc/custodia/version-center (inferido) | A |
| NAV-05-10-01 | 05-10 | Políticas | Selecionar ativos, escopo e retenção | agendamento | /tdc/infra/backup-e-recovery | backup | — | B |
| NAV-05-10-02 | 05-10 | Execuções | Conferir versão, criptografia e integridade | histórico | /tdc/infra/backup-e-recovery | backup | — | B |
| NAV-05-10-03 | 05-10 | Restaurar | Testar em ambiente isolado | evidência | /tdc/infra/backup-e-recovery | backup | — | B |
| NAV-05-10-04 | 05-10 | Incidentes e recuperação | Registrar ponto e tempo | Security Center | /tdc/infra/backup-e-recovery | backup | /tdc/organizacao/security-center (inferido) | A |
| NAV-05-11-01 | 05-11 | Pipelines | Vincular fonte, ambiente e artefato | configuração | /tdc/infra/auto-deploy | runtime | — | B |
| NAV-05-11-02 | 05-11 | Preflight | Validar build, dependências e permissões | decisão | /tdc/infra/auto-deploy | runtime | — | B |
| NAV-05-11-03 | 05-11 | Execução | Distribuir versão aprovada | runtime privado | /tdc/infra/auto-deploy | runtime | — | B |
| NAV-05-11-04 | 05-11 | Rollback e logs | Reverter versão autorizada e preservar eventos | Version Center | /tdc/infra/auto-deploy | runtime | /tdc/custodia/version-center (inferido) | A |
| NAV-05-12-01 | 05-12 | Visão de uso | Agrupar consumo por projeto, modelo e agente | série conciliada | /tdc/infra/ai-finops | finops | — | B |
| NAV-05-12-02 | 05-12 | Orçamentos | Definir teto e escopo | AI Orchestrator | /tdc/infra/ai-finops | finops | /tdc/profissionais/ai-orchestrator (inferido) | A |
| NAV-05-12-03 | 05-12 | Cotas e alertas | Identificar aproximação e pausa | Work Center | /tdc/infra/ai-finops | finops | /tdc/profissionais/work-center (inferido) | A |
| NAV-05-12-04 | 05-12 | Relatórios | Exportar consumo auditável sem segredo | Painel executivo | /tdc/infra/ai-finops | finops | /tdc/painel/painel-executivo (inferido) | A |
| NAV-06-01-01 | 06-01 | Meu Drive e Compartilhados | Navegar pastas autorizadas | arquivo | /tdc/custodia/drive-manager | drivem | — | B |
| NAV-06-01-02 | 06-01 | Contas e pastas vinculadas | Conferir escopo e destino | configuração | /tdc/custodia/drive-manager | drivem | — | B |
| NAV-06-01-03 | 06-01 | Importação e sincronização | Confirmar cópia/versão | transferências | /tdc/custodia/drive-manager | drivem | — | B |
| NAV-06-01-04 | 06-01 | Backups e histórico | Reler, verificar hash e retomar falha | Version Center | /tdc/custodia/drive-manager | drivem | /tdc/custodia/version-center (inferido) | A |
| NAV-06-02-01 | 06-02 | Meus repositórios | Filtrar projeto e conta | painel do repo | /tdc/custodia/repository-center | repos | — | B |
| NAV-06-02-02 | 06-02 | Branches e commits | Abrir diff e origem | Code Workspace | /tdc/custodia/repository-center | repos | /tdc/code/code-workspace (inferido) | A |
| NAV-06-02-03 | 06-02 | PRs | Revisar checks e evidência | Testing Center | /tdc/custodia/repository-center | repos | /tdc/ambientes/testing (inferido) | A |
| NAV-06-02-04 | 06-02 | Releases | Abrir pacote e versão | Version Center | /tdc/custodia/repository-center | repos | /tdc/custodia/version-center (inferido) | A |
| NAV-06-02-05 | 06-02 | Acessos | Conferir vínculo autorizado | Security Center | /tdc/custodia/repository-center | repos | /tdc/organizacao/security-center (inferido) | A |
| NAV-06-03-01 | 06-03 | Histórico | Listar versões por recurso e ambiente | detalhe | /tdc/custodia/version-center | versions | — | B |
| NAV-06-03-02 | 06-03 | Comparar | Visualizar diff, origem e aprovações | revisão | /tdc/custodia/version-center | versions | — | B |
| NAV-06-03-03 | 06-03 | Integridade | Confrontar hash, manifesto e commit | evidência | /tdc/custodia/version-center | versions | — | B |
| NAV-06-03-04 | 06-03 | Recuperar | Selecionar versão autorizada e simular rollback | ambiente de teste | /tdc/custodia/version-center | versions | — | B |
| NAV-06-04-01 | 06-04 | Acervo por disciplina | Abrir briefing, requisito, arquitetura, código, testes e entrega | documento | /tdc/custodia/document-center | docc | — | B |
| NAV-06-04-02 | 06-04 | Pesquisa | Filtrar projeto, versão e categoria | resultados | /tdc/custodia/document-center | docc | — | B |
| NAV-06-04-03 | 06-04 | Editor e revisão | Salvar candidato e solicitar aprovação | histórico | /tdc/custodia/document-center | docc | — | B |
| NAV-06-04-04 | 06-04 | Publicar internamente | Distribuir versão aprovada | Intranet | /tdc/custodia/document-center | docc | /tdc/custodia/intranet (inferido) | A |
| NAV-06-05-01 | 06-05 | Pesquisar | Consultar registros autorizados com origem | contexto encontrado | /tdc/custodia/recall-ai | recall | — | B |
| NAV-06-05-02 | 06-05 | Fontes e sessões | Abrir evidência | conversa ou documento | /tdc/custodia/recall-ai | recall | — | B |
| NAV-06-05-03 | 06-05 | Revisar memória | Confirmar, corrigir ou invalidar | nova versão | /tdc/custodia/recall-ai | recall | — | B |
| NAV-06-05-04 | 06-05 | Distribuir contexto | Fornecer apenas registros escopados | chat ou agente | /tdc/custodia/recall-ai | recall | — | B |
| NAV-06-06-01 | 06-06 | Biblioteca | Filtrar por profissional, projeto e formato | ficha | /tdc/custodia/prompt-center | promptc | — | B |
| NAV-06-06-02 | 06-06 | Editor | Gerar versão candidata e esquemas | revisão | /tdc/custodia/prompt-center | promptc | — | B |
| NAV-06-06-03 | 06-06 | Avaliação | Comparar comportamento com exemplos sintéticos | Evaluation Center | /tdc/custodia/prompt-center | promptc | /tdc/profissionais/evaluation-center (inferido) | A |
| NAV-06-06-04 | 06-06 | Distribuir e reverter | Vincular versão aprovada | Agent Factory | /tdc/custodia/prompt-center | promptc | /tdc/profissionais/agent-factory (inferido) | A |
| NAV-06-07-01 | 06-07 | Home e busca | Navegar acervo por links compactos | resultado | /tdc/custodia/intranet | intranet | — | B |
| NAV-06-07-02 | 06-07 | Categorias | Abrir coleção | lista | /tdc/custodia/intranet | intranet | — | B |
| NAV-06-07-03 | 06-07 | Leitura | Abrir documento em tela cheia com breadcrumbs | página integral | /tdc/custodia/intranet | intranet | — | B |
| NAV-06-07-04 | 06-07 | Referência API | Consultar contrato, guias e exportações autorizadas | API Center | /tdc/custodia/intranet | intranet | /tdc/integracoes/api-center (inferido) | A |
| NAV-06-07-05 | 06-07 | Voltar/Home | Restaurar contexto | acervo | /tdc/custodia/intranet | intranet | — | B |
| NAV-07-01-01 | 07-01 | Home | Ver recentes, trabalhos e alertas | detalhe pertinente | /tdc/painel | overview | — | B |
| NAV-07-01-02 | 07-01 | Product Tree e projetos | Localizar empresa e recurso | ambiente compatível | /tdc/painel | overview | — | B |
| NAV-07-01-03 | 07-01 | Importar | Classificar projeto ou módulo e escolher destino | transferências | /tdc/painel | overview | — | B |
| NAV-07-01-04 | 07-01 | Ambientes | Abrir Sandbox, Testing ou Staging | menu próprio | /tdc/painel | overview | — | B |
| NAV-07-02-01 | 07-02 | Visão geral | Consolidar progresso, riscos e marcos | indicador com origem | /tdc/painel/painel-executivo | exec | — | B |
| NAV-07-02-02 | 07-02 | Projetos e equipes | Filtrar responsabilidades | detalhe | /tdc/painel/painel-executivo | exec | — | B |
| NAV-07-02-03 | 07-02 | Capacidade, horas e custos | Conferir unidade e período | Work Center/FinOps | /tdc/painel/painel-executivo | exec | /tdc/profissionais/work-center (inferido) | A |
| NAV-07-02-04 | 07-02 | Relatórios | Exportar visão aprovada | Document Center | /tdc/painel/painel-executivo | exec | /tdc/custodia/document-center (inferido) | A |
| NAV-07-03-01 | 07-03 | Visão geral | Selecionar ecossistema, projeto e ambiente | mapa | /tdc/arquitetura/architecture-center | arch | — | B |
| NAV-07-03-02 | 07-03 | Empresarial, Funcional, Software, Dados, Infraestrutura, Segurança, Integrações, Agentes/Workflows, Armazenamento e Implantação | Explorar entidades, fontes e relações | diagrama ou detalhe | /tdc/arquitetura/architecture-center | arch | — | B |
| NAV-07-03-03 | 07-03 | Dependências e Fluxos/Jornadas | Inspecionar ligação e impacto | projeto ou contrato | /tdc/arquitetura/architecture-center | arch | — | B |
| NAV-07-03-04 | 07-03 | Timeline, Cronograma, Estimativas, Horas e Marcos | Conferir estado e relógio persistido | Work Center | /tdc/arquitetura/architecture-center | arch | /tdc/profissionais/work-center (inferido) | A |
| NAV-07-03-05 | 07-03 | Riscos, Decisões, Versões/Histórico, Relatórios e Configurações | Revisar, comparar ou exportar | evidência versionada | /tdc/arquitetura/architecture-center | arch | — | B |
| NAV-07-04-01 | 07-04 | Visão geral | Filtrar postura, cobertura e pendências | evidência | /tdc/organizacao/security-center | seccenter | — | B |
| NAV-07-04-02 | 07-04 | Identidade e acesso | Administrar organizações, usuários, papéis, MFA, sessões e identidades de serviço | Identity Core | /tdc/organizacao/security-center | seccenter | /tdc/organizacao/identity-core (inferido) | A |
| NAV-07-04-03 | 07-04 | Proteção de projetos | Classificar ambientes, Git, arquivos, bancos, APIs, storage e rede | inventário | /tdc/organizacao/security-center | seccenter | — | B |
| NAV-07-04-04 | 07-04 | Agentes e integrações | Conferir ferramentas, escopos, conexões e runtime | Agent Factory e Integration Center | /tdc/organizacao/security-center | seccenter | /tdc/integracoes/integration-center (inferido) | A |
| NAV-07-04-05 | 07-04 | Políticas, cofre e criptografia | Versionar regra ou exceção e pedir revisão | Security Core | /tdc/organizacao/security-center | seccenter | /tdc/organizacao/security-core (inferido) | A |
| NAV-07-04-06 | 07-04 | Vulnerabilidades e dependências | Acompanhar achado defensivo e reteste | Testing Center | /tdc/organizacao/security-center | seccenter | /tdc/ambientes/testing (inferido) | A |
| NAV-07-04-07 | 07-04 | Alertas, incidentes e contenção | Registrar evidências e suspender acesso autorizado | Audit Engine | /tdc/organizacao/security-center | seccenter | /tdc/organizacao/audit-engine (inferido) | A |
| NAV-07-04-08 | 07-04 | Backups e recuperação | Verificar restauração isolada | Backup & Recovery | /tdc/organizacao/security-center | seccenter | /tdc/infra/backup-e-recovery (inferido) | A |
| NAV-07-04-09 | 07-04 | Privacidade e auditoria | Consultar tratamento, trilhas e relatórios | Privacy e Document Center | /tdc/organizacao/security-center | seccenter | /tdc/custodia/document-center (inferido) | A |
| NAV-07-05-01 | 07-05 | Workspace, Projetos e Product Tree | Abrir trabalho de desenvolvimento | checkout | /tdc/ambientes/sandbox | envcfg-sandbox | — | B |
| NAV-07-05-02 | 07-05 | Importação, módulos e plugins | Classificar e vincular | biblioteca ou projeto | /tdc/ambientes/sandbox | envcfg-sandbox | — | B |
| NAV-07-05-03 | 07-05 | Estúdios, agentes e repositórios | Iniciar trabalho autorizado | ferramentas contextuais | /tdc/ambientes/sandbox | envcfg-sandbox | — | B |
| NAV-07-05-04 | 07-05 | Integrações, dados, infraestrutura e versões | Configurar escopo | centrais pertinentes | /tdc/ambientes/sandbox | envcfg-sandbox | — | B |
| NAV-07-05-05 | 07-05 | Prévia, Testes e Publish | Preparar e encaminhar versão autorizada | Testing ou Staging | /tdc/ambientes/sandbox | envcfg-sandbox | /tdc/ambientes/staging (inferido) | A |
| NAV-07-06-01 | 07-06 | Visão geral, Aplicações e Ambientes | Selecionar versão candidata | configuração de homologação | /tdc/ambientes/staging | envcfg-staging | — | B |
| NAV-07-06-02 | 07-06 | Deploy Center | Aplicar preflight e registrar implantação autorizada | instância | /tdc/ambientes/staging | envcfg-staging | — | B |
| NAV-07-06-03 | 07-06 | Servidores, dados, storage, rede e integrações | Conferir dependências | diagnóstico | /tdc/ambientes/staging | envcfg-staging | — | B |
| NAV-07-06-04 | 07-06 | Monitoramento e preparação operacional | Revisar evidências e bloqueios | gate de homologação | /tdc/ambientes/staging | envcfg-staging | — | B |
| NAV-07-06-05 | 07-06 | Publicações | Encaminhar decisão aprovada | Publish Center | /tdc/ambientes/staging | envcfg-staging | /tdc/ambientes/publish-center (inferido) | A |
| NAV-07-07-01 | 07-07 | Planos e casos | Vincular cenários à versão | execução | /tdc/ambientes/testing | tests | — | B |
| NAV-07-07-02 | 07-07 | Ambientes e execução | Rodar testes autorizados | resultado | /tdc/ambientes/testing | tests | — | B |
| NAV-07-07-03 | 07-07 | Evidências e falhas | Registrar artefato e devolver correção | Work Center | /tdc/ambientes/testing | tests | /tdc/profissionais/work-center (inferido) | A |
| NAV-07-07-04 | 07-07 | Regressão e homologação | Reexecutar e pedir aprovação | parecer | /tdc/ambientes/testing | tests | — | B |
| NAV-07-07-05 | 07-07 | Releases e relatórios | Custodiar prova | Publish e Document Center | /tdc/ambientes/testing | tests | /tdc/custodia/document-center (inferido) | A |
| NAV-07-08-01 | 07-08 | Versões e destinos | Selecionar artefato, Sandbox, Testing, Staging, servidor, GitHub, API ou painel autorizado | preflight | /tdc/ambientes/publish-center | pubc | — | B |
| NAV-07-08-02 | 07-08 | Publicar para Teste | Registrar envio a ambiente permitido | execução | /tdc/ambientes/publish-center | pubc | — | B |
| NAV-07-08-03 | 07-08 | Publicar público | Solicitar aprovação específica | gate | /tdc/ambientes/publish-center | pubc | — | B |
| NAV-07-08-04 | 07-08 | Domínio e HTTPS | Validar endereço e preservar prévia até a troca passar | Domain Center | /tdc/ambientes/publish-center | pubc | /tdc/infra/domain-center (inferido) | A |
| NAV-07-08-05 | 07-08 | Histórico e rollback | Consultar logs e recuperar versão autorizada | Version Center | /tdc/ambientes/publish-center | pubc | /tdc/custodia/version-center (inferido) | A |
| NAV-08-01-01 | 08-01 | Home e Meus trabalhos | Abrir marca, peça ou projeto | estação | /tdc/design/factory | ds-home | — | B |
| NAV-08-01-02 | 08-01 | Biblioteca | Buscar assets, temas e referências | editor | /tdc/design/factory | ds-home | — | B |
| NAV-08-01-03 | 08-01 | Departamentos | Abrir Brand, Graphic, UI/UX, Image, Web, Video/Motion, 3D, Audio, Social, Presentation, Campaign, Template ou Prototype | estação especializada | /tdc/design/factory | ds-home | — | B |
| NAV-08-01-04 | 08-01 | Chats, Plugins e Integrações | Trabalhar no contexto | conector ou conversa | /tdc/design/factory | ds-home | — | B |
| NAV-08-01-05 | 08-01 | Revisão e exportação | Aprovar versão e gerar artefato | Drive, Code Workspace ou estúdio consumidor | /tdc/design/factory | ds-home | /tdc/code/code-workspace (inferido) | A |
| NAV-08-02-01 | 08-02 | Marcas e briefing | Consultar escopo e referências | kit | /tdc/design/brand-studio | ds-ds-02 | — | D |
| NAV-08-02-02 | 08-02 | Identidade | Editar símbolos, tipografia, cor e sistemas gráficos | versão | /tdc/design/brand-studio | ds-ds-02 | — | D |
| NAV-08-02-03 | 08-02 | Manual | Compor diretrizes e exportar | biblioteca | /tdc/design/brand-studio | ds-ds-02 | — | D |
| NAV-08-02-04 | 08-02 | Revisão | Aprovar assets e permissões | Brand Center | /tdc/design/brand-studio | ds-ds-02 | /tdc/marketing/brand-center (inferido) | C |
| NAV-08-03-01 | 08-03 | Novo e Meus trabalhos | Selecionar formato gráfico | canvas | /tdc/design/graphic-studio | ds-ds-03 | — | D |
| NAV-08-03-02 | 08-03 | Ferramentas | Vetor, raster, camadas, máscaras e composição | arquivo editável | /tdc/design/graphic-studio | ds-ds-03 | — | D |
| NAV-08-03-03 | 08-03 | Revisão e prévia | Avaliar editorial, embalagem ou impressão | versão | /tdc/design/graphic-studio | ds-ds-03 | — | D |
| NAV-08-03-04 | 08-03 | Exportar | Gerar formato com perfil e dimensão | biblioteca | /tdc/design/graphic-studio | ds-ds-03 | — | D |
| NAV-08-04-01 | 08-04 | Pesquisa e jornadas | Registrar evidências, fluxo e estados | mapa da interface | /tdc/design/ui-ux-studio | st-ux | — | B |
| NAV-08-04-02 | 08-04 | Componentes | Selecionar design system e configurar variantes | canvas | /tdc/design/ui-ux-studio | st-ux | — | B |
| NAV-08-04-03 | 08-04 | Acessibilidade e teste | Conferir teclado, contraste e tarefa | evidência | /tdc/design/ui-ux-studio | st-ux | — | B |
| NAV-08-04-04 | 08-04 | Entrega | Distribuir especificação aprovada | Prototype Studio/Code Workspace | /tdc/design/ui-ux-studio | st-ux | /tdc/design/prototype-studio (inferido) | A |
| NAV-08-05-01 | 08-05 | Projetos, referências e direitos | Selecionar assets permitidos | editor | /tdc/design/image-studio | ds-ds-05 | — | D |
| NAV-08-05-02 | 08-05 | Criar e editar | Recortar, retocar, compor, expandir ou gerar quando autorizado | versões | /tdc/design/image-studio | ds-ds-05 | — | D |
| NAV-08-05-03 | 08-05 | Comparar e revisar | Aprovar variante | asset | /tdc/design/image-studio | ds-ds-05 | — | D |
| NAV-08-05-04 | 08-05 | Exportar | Guardar formato e origem | Biblioteca universal | /tdc/design/image-studio | ds-ds-05 | /tdc/integracoes/biblioteca-universal (inferido) | C |
| NAV-08-06-01 | 08-06 | Páginas e blocos | Compor em canvas GrapesJS | projeto editável | /tdc/design/web-design | ds-ds-06 | — | D |
| NAV-08-06-02 | 08-06 | Estilos e interações | Ajustar responsividade, eventos e WebGL/shaders quando suportados | prévia | /tdc/design/web-design | ds-ds-06 | — | D |
| NAV-08-06-03 | 08-06 | Inspector e histórico | Revisar propriedades, desfazer/refazer | revisão | /tdc/design/web-design | ds-ds-06 | — | D |
| NAV-08-06-04 | 08-06 | Entrega | Exportar artefato testado | Site Studio/Code Workspace | /tdc/design/web-design | ds-ds-06 | /tdc/code/code-workspace (inferido) | C |
| NAV-08-07-01 | 08-07 | Projetos e mídia | Importar gravações autorizadas | biblioteca | /tdc/design/video-studio | ds-ds-07 | — | D |
| NAV-08-07-02 | 08-07 | Timeline | Cortar, reenquadrar e ajustar áudio | versão editável | /tdc/design/video-studio | ds-ds-07 | — | D |
| NAV-08-07-03 | 08-07 | Legendas e revisão | Transcrever, corrigir e abrir prévia | versão aprovada | /tdc/design/video-studio | ds-ds-07 | — | D |
| NAV-08-07-04 | 08-07 | Exportar | Renderizar MP4 e legendas | Drive ou Social Design | /tdc/design/video-studio | ds-ds-07 | /tdc/design/social-design (inferido) | C |
| NAV-08-08-01 | 08-08 | Cenas e referências | Escolher composição e ativos | projeto | /tdc/design/motion-studio | ds-ds-08 | — | D |
| NAV-08-08-02 | 08-08 | Timeline e efeitos | Editar chaves, transições e títulos | prévia | /tdc/design/motion-studio | ds-ds-08 | — | D |
| NAV-08-08-03 | 08-08 | Revisões | Comparar versão e comentários | aprovação | /tdc/design/motion-studio | ds-ds-08 | — | D |
| NAV-08-08-04 | 08-08 | Renderizar | Guardar saída e fonte | Biblioteca universal | /tdc/design/motion-studio | ds-ds-08 | /tdc/integracoes/biblioteca-universal (inferido) | C |
| NAV-08-09-01 | 08-09 | Cenas | Importar ou criar modelo autorizado | viewport | /tdc/design/3d-studio | ds-ds-09 | — | D |
| NAV-08-09-02 | 08-09 | Materiais e iluminação | Editar malha, texturas, luz e câmera | cena | /tdc/design/3d-studio | ds-ds-09 | — | D |
| NAV-08-09-03 | 08-09 | Render | Selecionar parâmetros e acompanhar job | prévia | /tdc/design/3d-studio | ds-ds-09 | — | D |
| NAV-08-09-04 | 08-09 | Exportar | Empacotar versão editável e imagens | biblioteca | /tdc/design/3d-studio | ds-ds-09 | — | D |
| NAV-08-10-01 | 08-10 | Mídia e direitos | Importar trilha ou voz autorizada | sessão | /tdc/design/audio-studio | ds-ds-10 | — | D |
| NAV-08-10-02 | 08-10 | Edição e transcrição | Editar, limpar e legendar | versões | /tdc/design/audio-studio | ds-ds-10 | — | D |
| NAV-08-10-03 | 08-10 | Locução | Preparar narração autorizada | prévia | /tdc/design/audio-studio | ds-ds-10 | — | D |
| NAV-08-10-04 | 08-10 | Exportação | Gerar áudio e transcrição | vídeo ou biblioteca | /tdc/design/audio-studio | ds-ds-10 | — | D |
| NAV-08-11-01 | 08-11 | Pauta e marca | Escolher canal, formato e referências | briefing visual | /tdc/design/social-design | ds-ds-11 | — | D |
| NAV-08-11-02 | 08-11 | Editor | Criar post, capa, carrossel ou story | peça | /tdc/design/social-design | ds-ds-11 | — | D |
| NAV-08-11-03 | 08-11 | Revisão | Aprovar cada variação | versão | /tdc/design/social-design | ds-ds-11 | — | D |
| NAV-08-11-04 | 08-11 | Exportar | Gerar dimensões por canal e encaminhar | Campaign Studio ou publicação autorizada | /tdc/design/social-design | ds-ds-11 | /tdc/design/campaign-studio (inferido) | C |
| NAV-08-12-01 | 08-12 | Projetos e modelos | Escolher formato e marca | slides | /tdc/design/presentation-studio | ds-ds-12 | — | D |
| NAV-08-12-02 | 08-12 | Editor | Organizar texto, mídia e dados | apresentação | /tdc/design/presentation-studio | ds-ds-12 | — | D |
| NAV-08-12-03 | 08-12 | Prévia e revisão | Testar navegação e receber aprovações | versão | /tdc/design/presentation-studio | ds-ds-12 | — | D |
| NAV-08-12-04 | 08-12 | Exportar | Gerar pacote no formato suportado | Drive | /tdc/design/presentation-studio | ds-ds-12 | — | D |
| NAV-08-13-01 | 08-13 | Briefing e objetivos | Registrar marca, período e canal | campanha | /tdc/design/campaign-studio | ds-ds-13 | — | D |
| NAV-08-13-02 | 08-13 | Peças e equipe | Distribuir conteúdo, arte e roteiro | Work Center | /tdc/design/campaign-studio | ds-ds-13 | /tdc/profissionais/work-center (inferido) | C |
| NAV-08-13-03 | 08-13 | Revisão e calendário | Aprovar versão e planejar datas | plano | /tdc/design/campaign-studio | ds-ds-13 | — | D |
| NAV-08-13-04 | 08-13 | Entrega | Distribuir campanha e rastrear origem | Marketing Factory | /tdc/design/campaign-studio | ds-ds-13 | /tdc/marketing/marketing-factory (inferido) | C |
| NAV-08-14-01 | 08-14 | Biblioteca | Pesquisar por marca, licença e formato | prévia | /tdc/design/template-studio | ds-ds-14 | — | D |
| NAV-08-14-02 | 08-14 | Editor | Definir campos, componentes e versões | modelo | /tdc/design/template-studio | ds-ds-14 | — | D |
| NAV-08-14-03 | 08-14 | Testar | Gerar amostra sintética | evidência | /tdc/design/template-studio | ds-ds-14 | — | D |
| NAV-08-14-04 | 08-14 | Distribuir | Liberar template autorizado | biblioteca do estúdio | /tdc/design/template-studio | ds-ds-14 | — | D |
| NAV-08-15-01 | 08-15 | Jornadas, telas e estados | Ordenar fluxo | protótipo | /tdc/design/prototype-studio | ds-ds-15 | — | D |
| NAV-08-15-02 | 08-15 | Interações | Ligar ações e destinos | preview navegável | /tdc/design/prototype-studio | ds-ds-15 | — | D |
| NAV-08-15-03 | 08-15 | Testes e revisão | Validar tarefa, responsividade e acessibilidade | evidência | /tdc/design/prototype-studio | ds-ds-15 | — | D |
| NAV-08-15-04 | 08-15 | Entregar | Enviar versão aprovada | Code Workspace | /tdc/design/prototype-studio | ds-ds-15 | /tdc/code/code-workspace (inferido) | C |
| NAV-09-01-01 | 09-01 | Visão geral e Meus sites | Listar somente sites, landing pages, portais e blogs | projeto de site | /tdc/sites/site-studio | sitest | — | B |
| NAV-09-01-02 | 09-01 | Temas e editor | Escolher versão e compor páginas | prévia | /tdc/sites/site-studio | sitest | — | B |
| NAV-09-01-03 | 09-01 | Conteúdo, Marketing, Analytics, SEO e Aplicativos | Operar capacidades do site | página de domínio | /tdc/sites/site-studio | sitest | — | B |
| NAV-09-01-04 | 09-01 | Domínios, Hospedagem e Integrações | Configurar vínculo autorizado | central contextual | /tdc/sites/site-studio | sitest | — | B |
| NAV-09-01-05 | 09-01 | Publicações e Configurações | Homologar release e parâmetros | Publish Center | /tdc/sites/site-studio | sitest | /tdc/ambientes/publish-center (inferido) | A |
| NAV-09-02-01 | 09-02 | Visão geral e Minhas lojas | Abrir ou importar loja | contexto comercial | /tdc/commerce/commerce-studio | cs-home | — | B |
| NAV-09-02-02 | 09-02 | Produtos | Todos, Cadastrar, Categorias, Estoque e Importar | catálogo e movimentações | /tdc/commerce/commerce-studio | cs-home | — | B |
| NAV-09-02-03 | 09-02 | Vendas/Pedidos, Clientes e Marketing | Operar por loja e ambiente | registros rastreáveis | /tdc/commerce/commerce-studio | cs-home | — | B |
| NAV-09-02-04 | 09-02 | Loja virtual, Layout, Temas, Conversor e Checkout | Criar ou converter versão | prévia | /tdc/commerce/commerce-studio | cs-home | — | B |
| NAV-09-02-05 | 09-02 | Aplicativos, Financeiro, Pagamentos e Envios | Configurar operações autorizadas | reconciliação e tracking | /tdc/commerce/commerce-studio | cs-home | — | B |
| NAV-09-02-06 | 09-02 | Domínios, E-mails, Integrações, Publicações e Configurações | Conectar, testar e publicar pela mesma instância | painel contextual | /tdc/commerce/commerce-studio | cs-home | — | B |
| NAV-09-02-07 | 09-02 | Agentes e chats | Pedir trabalho autorizado | Supervisor e Work Center | /tdc/commerce/commerce-studio | cs-home | /tdc/profissionais/work-center (inferido) | A |
| NAV-09-03-01 | 09-03 | Layouts | Escolher one page, multistep, express, minimal, custom e split quando suportado | layout | /tdc/commerce/checkout-studio | cs-checkout | — | B |
| NAV-09-03-02 | 09-03 | Campos | Configurar convidado, endereço, cupom, frete, resumo e order bump | versão | /tdc/commerce/checkout-studio | cs-checkout | — | B |
| NAV-09-03-03 | 09-03 | Pagamentos e envio | Validar tokenização e adaptadores compatíveis | conexões | /tdc/commerce/checkout-studio | cs-checkout | — | B |
| NAV-09-03-04 | 09-03 | Teste e versão | Simular pedido e eventos em sandbox | Testing Center e Commerce | /tdc/commerce/checkout-studio | cs-checkout | /tdc/ambientes/testing (inferido) | A |
| NAV-09-04-01 | 09-04 | Biblioteca | Filtrar Shopify, Nuvemshop e módulos autorizados | prévia e licença | /tdc/commerce/theme-studio | cs-themes | — | B |
| NAV-09-04-02 | 09-04 | Editor | Ajustar seções, cores, textos e componentes | tema versionado | /tdc/commerce/theme-studio | cs-themes | — | B |
| NAV-09-04-03 | 09-04 | Converter | Escolher origem e destino, mapear diferenças | versão candidata e relatório | /tdc/commerce/theme-studio | cs-themes | — | B |
| NAV-09-04-04 | 09-04 | Homologar e distribuir | Testar páginas, carrinho e rollback | loja e Publish Center | /tdc/commerce/theme-studio | cs-themes | /tdc/ambientes/publish-center (inferido) | A |
| NAV-09-05-01 | 09-05 | Nova loja | Confirmar marca, origem e ambiente | cadastro | /tdc/commerce/store-builder | cs-editor | — | B |
| NAV-09-05-02 | 09-05 | Catálogo e páginas | Mapear produtos, variantes, coleções e conteúdo | Commerce Studio | /tdc/commerce/store-builder | cs-editor | /tdc/commerce/commerce-studio (inferido) | A |
| NAV-09-05-03 | 09-05 | Tema e checkout | Escolher contratos e integrações | preview | /tdc/commerce/store-builder | cs-editor | — | B |
| NAV-09-05-04 | 09-05 | Preparar entrega | Validar pagamentos, frete e privacidade em teste | homologação | /tdc/commerce/store-builder | cs-editor | — | B |
| NAV-09-06-01 | 09-06 | Catálogo | Pesquisar kits, recomendações, promoções, fidelidade, alertas, avaliações e banners | ficha e compatibilidade | /tdc/commerce/commerce-app-store | cs-apps | — | B |
| NAV-09-06-02 | 09-06 | Configurar | Conectar oficialmente e ajustar preferências | app escopado à loja | /tdc/commerce/commerce-app-store | cs-apps | — | B |
| NAV-09-06-03 | 09-06 | Testes | Simular regra, desfazimento e eventos | evidência | /tdc/commerce/commerce-app-store | cs-apps | — | B |
| NAV-09-06-04 | 09-06 | Versão e desvínculo | Consultar estado e remover vínculo autorizado | loja | /tdc/commerce/commerce-app-store | cs-apps | — | B |
| NAV-10-01-01 | 10-01 | Visão geral, projetos, clientes e marcas | Abrir frente autorizada | projeto | /tdc/marketing/marketing-factory | mkt | — | B |
| NAV-10-01-02 | 10-01 | Briefing, planejamento, mercado e estratégia | Registrar evidências e priorizar | campanha | /tdc/marketing/marketing-factory | mkt | — | B |
| NAV-10-01-03 | 10-01 | Design, conteúdo, redes, mídia e CRM | Distribuir trabalho | estúdio e Work Center | /tdc/marketing/marketing-factory | mkt | /tdc/profissionais/work-center (inferido) | A |
| NAV-10-01-04 | 10-01 | Automações, analytics e biblioteca | Conferir execução e ativos | relatórios | /tdc/marketing/marketing-factory | mkt | — | B |
| NAV-10-01-05 | 10-01 | Integrações, publicações e configurações | Vincular operações permitidas | Integration/Publish Center | /tdc/marketing/marketing-factory | mkt | /tdc/ambientes/publish-center (inferido) | A |
| NAV-10-02-01 | 10-02 | Clientes e marcas | Selecionar organização | ficha | /tdc/marketing/brand-center | brand | — | B |
| NAV-10-02-02 | 10-02 | Identidade e voz | Registrar ativos e preferências | kit | /tdc/marketing/brand-center | brand | — | B |
| NAV-10-02-03 | 10-02 | Referências e direitos | Conferir origem e aprovação | biblioteca | /tdc/marketing/brand-center | brand | — | B |
| NAV-10-02-04 | 10-02 | Distribuição | Vincular kit versionado aos projetos | estúdios e agentes | /tdc/marketing/brand-center | brand | — | B |
| NAV-10-03-01 | 10-03 | Briefing e conceito | Receber campanha e marca | proposta de criação | /tdc/marketing/creative-studio | creative | — | B |
| NAV-10-03-02 | 10-03 | Produção | Encaminhar formatos aos editores específicos | Design & Creative Factory | /tdc/marketing/creative-studio | creative | /tdc/design/factory (inferido) | A |
| NAV-10-03-03 | 10-03 | Revisão e variações | Aprovar versões e devolver ajustes | equipe | /tdc/marketing/creative-studio | creative | — | B |
| NAV-10-03-04 | 10-03 | Entrega | Relacionar arquivos e canais | Campaign Studio | /tdc/marketing/creative-studio | creative | /tdc/design/campaign-studio (inferido) | A |
| NAV-10-04-01 | 10-04 | Fontes e período | Escolher conector e janela | dataset identificado | /tdc/marketing/analytics | mktan | — | B |
| NAV-10-04-02 | 10-04 | Indicadores | Rastrear agregados e divergências | relatório | /tdc/marketing/analytics | mktan | — | B |
| NAV-10-04-03 | 10-04 | Alertas | Encaminhar mudança comprovada | Work Center | /tdc/marketing/analytics | mktan | /tdc/profissionais/work-center (inferido) | A |
| NAV-10-04-04 | 10-04 | Exportar | Registrar origem e versão para análise | Document Center | /tdc/marketing/analytics | mktan | /tdc/custodia/document-center (inferido) | A |
| NAV-10-05-01 | 10-05 | Consultas e páginas | Abrir fontes autorizadas e métricas | oportunidade | /tdc/marketing/seo-e-conteudo | seo | — | B |
| NAV-10-05-02 | 10-05 | Auditoria e hipóteses | Priorizar correções com origem | backlog | /tdc/marketing/seo-e-conteudo | seo | — | B |
| NAV-10-05-03 | 10-05 | Briefings | Converter oportunidade em trabalho editorial | Studio | /tdc/marketing/seo-e-conteudo | seo | — | B |
| NAV-10-05-04 | 10-05 | Revisão e mensuração | Acompanhar publicação autorizada e resultado | Analytics | /tdc/marketing/seo-e-conteudo | seo | /tdc/marketing/analytics (inferido) | A |
| NAV-10-06-01 | 10-06 | Contatos e segmentos | Consultar perfil conforme escopo | lista | /tdc/marketing/crm-e-relacionamento | crm | — | B |
| NAV-10-06-02 | 10-06 | Jornada e comunicação | Definir tarefa de relacionamento | revisão | /tdc/marketing/crm-e-relacionamento | crm | — | B |
| NAV-10-06-03 | 10-06 | Consentimentos e canais | Observar finalidades e permissões | Privacy/Integration Center | /tdc/marketing/crm-e-relacionamento | crm | /tdc/integracoes/integration-center (inferido) | A |
| NAV-10-06-04 | 10-06 | Relatórios | Medir atendimento e retenção com origem | Analytics | /tdc/marketing/crm-e-relacionamento | crm | /tdc/marketing/analytics (inferido) | A |
| NAV-10-07-01 | 10-07 | Contas e campanhas | Vincular origem autorizada e ler dados | painel | /tdc/marketing/midia-e-publicidade | media | — | B |
| NAV-10-07-02 | 10-07 | Criativos e planejamento | Relacionar peças e objetivos | Creative Studio | /tdc/marketing/midia-e-publicidade | media | /tdc/marketing/creative-studio (inferido) | A |
| NAV-10-07-03 | 10-07 | Orçamento e aprovação | Revisar propostas e impedir gasto sem autorização | gate | /tdc/marketing/midia-e-publicidade | media | — | B |
| NAV-10-07-04 | 10-07 | Resultados | Reconciliar métricas e datas | Analytics | /tdc/marketing/midia-e-publicidade | media | /tdc/marketing/analytics (inferido) | A |

Legenda das classes: A — rota preservada, visão dedicada e destino resolvido; B — rota preservada e visão dedicada; destino do anexo não resolvido a outra rota; C — rota preservada (página de capacidade), destino resolvido; D — rota preservada (página de capacidade), sem visão dedicada nem destino.

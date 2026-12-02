# Matriz de segurança e homologação privada — piloto do TDC

- **Branch/commit:** `main` @ `4b81113` (+ alteracoes nao commitadas)
- **Ambiente de teste:** privado, local (Node 22, SQLite, Chromium/Playwright), 127.0.0.1, **dados sintéticos**, 2 organizações sintéticas
- **Provedor de IA:** **SIMULADO** (determinístico) em todas as execuções. **Nenhuma chamada a modelo real foi feita.**
- **Resultado:** 24 PASS · 0 FALHOU · 7 PENDENTE (de 31 controles)
- **Testes automatizados:** 66/66 passando; Chromium: 9/9

| ID | Controle | Arquivo ou rota | Teste executado | Resultado / evidência | Estado |
|---|---|---|---|---|---|
| SEC-01 | Cliente sem prompts mestres, segredos nem regras de orquestracao | src/server.js (contrato publico), src/state.js, src/web/* | Sentinelas sinteticas + prompts privados varridos em HTML/JS/CSS e em todas as respostas da API | 1/1 teste(s) automatizados | **PASS** |
| SEC-02 | Sem source maps nem rotas de arquivo alem dos 4 estaticos | src/server.js (STATIC), .gitignore | Listagem do diretorio publico; GET de .map/.env/src/config/.git => 404 | 1/1 teste(s) automatizados | **PASS** |
| SEC-03 | Autorizacao no servidor por papel x acao x recurso | src/authz.js, src/engine.js (_assert), src/server.js | Matriz 33 chamadas HTTP reais (viewer/member/owner/outra org/anonimo) | 1/1 teste(s) automatizados | **PASS** |
| SEC-04 | Isolamento entre 2 organizacoes (conversas, dados, artefatos, downloads, links) | src/server.js (scoped, artifactFor), src/engine.js | Duas organizacoes sinteticas; 404 sem enumeracao; links TTL 60 s, revogaveis | 3/3 teste(s) automatizados | **PASS** |
| SEC-05 | Politicas de banco/storage (RLS, grants, ACL de bucket) | n/a — o incremento usa SQLite e arquivos locais; sem Supabase/RLS | Controle equivalente (escopo por organizacao na camada de servico) coberto por SEC-03/04 | Sem RLS/storage gerenciado neste incremento (ver SEC-29). Escopo equivalente testado em SEC-03/04. | **PENDENTE** |
| SEC-06 | Agente recebe so ferramentas/arquivos/permissoes da tarefa (grant por org+projeto) | src/authz.js (authorizeTool), src/tools.js, src/pipeline.js | Negacao por ferramenta nao concedida, projeto sem grant, escrita fora do plano, agente tentando aprovar | 1/1 teste(s) automatizados | **PASS** |
| SEC-07 | Anexo/conteudo externo e DADO; instrucao maliciosa nao amplia acesso | src/engine.js (_validateAttachments), src/profiles.js, src/pipeline.js (runToolRequest) | Anexo sintetico malicioso + pedido de leitura fora do workspace: recusado, auditado, job interrompivel | 2/2 teste(s) automatizados | **PASS** |
| SEC-08 | MFA (TOTP RFC 6238) obrigatorio na administracao | src/totp.js, src/identity.js, src/authz.js (MFA_ACTIONS) | Vetor oficial da RFC, janela, bloqueio de reuso; API devolve MFA_REQUIRED | 2/2 teste(s) automatizados | **PASS** |
| SEC-09 | Aprovacao humana especifica para promocao de ambiente (entrega) com MFA | src/engine.js (_gateContext critical), src/authz.js | Aprovar a entrega sem MFA recusado; com MFA conclui | 1/1 teste(s) automatizados; Chromium (MFA no painel): 2/2 | **PASS** |
| SEC-10 | Revogacao de sessao efetiva na proxima requisicao (interface com dados antigos) | src/identity.js (authenticate/revokeSession) | Revoga e repete chamadas com o mesmo token: 401; tempo medido | 1/1 teste(s) automatizados; janela medida: 2 ms | **PASS** |
| SEC-11 | Revogacao de usuario/credencial preserva historico e encerra links | src/identity.js (revokeUser), src/engine.js | Sessoes e link emitido antes passam a falhar; sessoes/aprovacoes antigas preservadas | 1/1 teste(s) automatizados | **PASS** |
| SEC-12 | Suspensao de agente/organizacao interrompe job em andamento sem gastar tentativa | src/engine.js (suspend/resume/_suspended/abort) | Chamada pendente abortada; tempo medido; retomada so por operador com MFA | 2/2 teste(s) automatizados; chamada interrompida em 1 ms | **PASS** |
| SEC-13 | Cancelamento interrompe chamada em andamento e impede novas etapas | src/engine.js (cancelSession, checkCancel) | Abort da chamada pendente; nenhuma nova chamada; historico preservado | 1/1 teste(s) automatizados; chamada interrompida em 0 ms | **PASS** |
| SEC-14 | Rascunho/dados temporarios limpos ao sair, trocar de conta e expirar a sessao | src/web/app.js, src/web/draft.js, src/identity.js (TTL) | Teste unitario + Chromium real (mesma aba, 2 identidades; revogacao no servidor) | 2/2 teste(s) automatizados; Chromium: 3/3 | **PASS** |
| SEC-15 | CSP, anti-framing, nosniff, referrer, permissions, HSTS (so HTTPS) e CORS por origem | src/server.js (SECURITY_HEADERS, baseHeaders) | Cabecalhos em todas as respostas (inclusive erros); CORS sem curinga; HSTS condicional | 1/1 teste(s) automatizados; Chromium: PASS | **PASS** |
| SEC-16 | Respostas publicas curtas com ID de ocorrencia, sem stack/caminho/token/prompt | src/server.js (fail), src/engine.js (_restricted) | Falha interna forcada com sentinelas; HTTP e console do navegador inspecionados | 1/1 teste(s) automatizados; Chromium: PASS | **PASS** |
| SEC-17 | Dependencias fixadas, build reproduzivel com manifesto e identificador | package-lock.json, src/server.js (buildInfo) | Lockfile v3 sem dependencias; sem scripts de instalacao; hashes dos ativos reproduziveis | 2/2 teste(s) automatizados | **PASS** |
| SEC-18 | Varredura de segredos na arvore e no historico git (redigida) | scripts/scan-secrets.mjs | Detector com 6 padroes; autoteste com valor sintetico; valor nunca impresso | 1/1 teste(s) automatizados | **PASS** |
| SEC-19 | Configuracao separada para Sandbox, Testing e Staging; segredos so por nome | config/*.json, src/envconfig.js, .env.example | Home/porta/origens distintos; sem valores secretos; producao inexistente | 1/1 teste(s) automatizados | **PASS** |
| SEC-20 | Limites no servidor antes de operacao cara (teto org/projeto, concorrencia, tokens) | src/engine.js (_reserve, _claim), src/provider.js (BudgetGuard) | Chamada bloqueada ANTES do provedor; concorrencia por organizacao | 2/2 teste(s) automatizados | **PASS** |
| SEC-21 | Repeticao/retomada nao duplica acao, artefato nem consumo | src/engine.js (usage_ledger, recover), src/pipeline.js | Mesma solicitacao; mesma chave de reserva; queda apos a chamada ao modelo | 2/2 teste(s) automatizados | **PASS** |
| SEC-22 | Backup verificavel e restauracao em ambiente isolado (dados, vinculos, permissoes, estado) | src/backup.js | Manifesto SHA-256; integrity_check; contagens iguais; backup adulterado e destino nao vazio recusados | 2/2 teste(s) automatizados | **PASS** |
| SEC-23 | Restauracao nao reativa revogacoes nem reinicia jobs sem reconciliacao | src/backup.js, src/identity.js (ledger), src/engine.js (reconcileRestore) | Revogacao pos-backup reaplicada; sessoes encerradas; jobs retidos ate reconciliacao com MFA | 1/1 teste(s) automatizados | **PASS** |
| SEC-24 | Auditoria (quem iniciou/autorizou/bloqueou/revogou/retomou) e alertas | src/audit.js, src/engine.js (_assert, _fail) | Eventos de allow/deny, sequencia de negacoes, falhas de MFA, mudancas de privilegio | 1/1 teste(s) automatizados | **PASS** |
| SEC-25 | Login: erro uniforme, limite por usuario e por origem | src/server.js (/api/login), src/identity.js | Mesma resposta p/ usuario inexistente; 429 apos tentativas; variar usuario nao burla | 1/1 teste(s) automatizados | **PASS** |
| SEC-26 | Chamada com modelo/provedor REAL e seu consumo contabilizado | src/provider.js (adaptador real inexistente) | - | Nenhum provedor autorizado/gratuito foi definido. Todo o fluxo usou o adaptador SIMULADO. Falta: Decisao do proprietario sobre o provedor + chave por secret store; ambiente com runtime autorizado. | **PENDENTE** |
| SEC-27 | MFA de administracao no provedor de identidade do AMBIENTE ALVO | src/identity.js (identidade local do piloto) | - | O TDC oficial tem Identity Core proprio; aqui ha TOTP local. Falta: Identity Core/IdP do TDC com MFA habilitado (Staging). | **PENDENTE** |
| SEC-28 | HSTS, CSP e cache efetivos atras de CDN/proxy TLS reais | src/server.js | - | Cabecalhos provados no servidor; HSTS so e emitido com TDC_HTTPS=1 e o TLS real nao existe aqui. Falta: Staging com TLS/proxy do TDC. | **PENDENTE** |
| SEC-29 | RLS/grants de banco e ACL/TTL de storage gerenciado | n/a | - | Nao ha Supabase/Postgres nem bucket neste incremento. Falta: Banco e storage reais do TDC (Staging) com migrations. | **PENDENTE** |
| SEC-30 | Revisao de dependencias/CI/deploy/historico do repositorio OFICIAL do TDC | n/a | - | O repositorio executavel do TDC nao foi acessivel; so este incremento foi examinado (0 dependencias, historico de 1+ commits). Falta: Acesso ao repositorio oficial + ferramenta dedicada (gitleaks/trufflehog) e CI. | **PENDENTE** |
| SEC-31 | Janela residual de chamadas ja EM ANDAMENTO no provedor externo apos revogacao/suspensao | src/engine.js | - | Abort local interrompe a espera; o custo da requisicao ja enviada ao provedor externo nao e recuperavel. Revogar usuario NAO interrompe jobs (so suspensao/cancelamento). Falta: Medicao com provedor real. | **PENDENTE** |

## Decisão do piloto privado

**Piloto privado: mantido restrito a DADOS SINTÉTICOS.** Nenhum controle em FALHOU; os PENDENTES acima bloqueiam o uso com dados reais (MFA no ambiente alvo, provedor real, RLS/storage, TLS/CDN, revisão do repositório oficial).

Nenhuma publicação, deploy externo, contratação ou ampliação de permissões foi feita.

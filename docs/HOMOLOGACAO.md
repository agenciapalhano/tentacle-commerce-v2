# Roteiro de homologação do TDC

Objetivo: você conecta no servidor, roda os passos abaixo e confere cada resultado. Nada aqui depende de modelo real, exceto o bloco 6.
Marque cada item como PASSOU, FALHOU ou NÃO APLICÁVEL e guarde a evidência (captura ou saída do terminal).

## 0. O que você precisa fornecer (uma vez)
| Item | Onde entra |
|---|---|
| Servidor com Docker, Docker Compose e o Traefik rodando (rede `traefik`) | máquina |
| Subdomínio por ambiente (ex.: `sandbox.seudominio.com`) apontando para o servidor | DNS, feito por você |
| Chave-mestra do cofre: `node src/cli.js vault:key` | `deploy/env/<ambiente>.env`, campo `TDC_VAULT_KEY` |
| Chave do OpenRouter | painel, Cofre de credenciais, nome `openrouter.key` (ou `OPENROUTER_API_KEY` no `.env`) |

## 1. Subir (um comando por ambiente)
```bash
git clone https://github.com/agenciapalhano/tentacle-digital.git && cd tentacle-digital
cp deploy/env/sandbox.env.example deploy/env/sandbox.env     # preencha TDC_VAULT_KEY; o arquivo nunca vai ao Git
deploy/install.sh sandbox sandbox.seudominio.com --check      # só valida, não altera nada
deploy/install.sh sandbox sandbox.seudominio.com              # build, sobe, confere /healthz, reverte sozinho se falhar
```
Reverter à mão: `deploy/install.sh sandbox sandbox.seudominio.com --rollback`.
Repita para `testing` e `staging`. Cada ambiente tem volume, rede e banco próprios.

## 2. Primeiro acesso
```bash
docker compose -f deploy/docker-compose.yml exec web node src/cli.js user:add --id voce --org org-local --roles owner --projects '*'
```
Guarde a senha e o segredo TOTP (aparecem uma vez) e cadastre o TOTP no autenticador.

## 3. Conferências no painel
| # | O que fazer | Resultado esperado |
|---|---|---|
| 1 | Entrar com a senha | entra; sessão expira sozinha em 30 min parada |
| 2 | Projetos e módulos: registrar projeto; marcar "dados reais" e tentar promover | promoção recusada (dados reais bloqueados até a homologação) |
| 3 | Execução dos ambientes: criar release `v1` (código de exemplo na tela), promover a `v1` em Ambientes, Iniciar no Sandbox | status Rodando; Reiniciar é idempotente |
| 4 | Criar `v2`, promover, Iniciar | instância passa a `v2`; antes de reiniciar aparece "desatualizada" |
| 5 | Reverter | volta a `v1` e o app responde a versão antiga |
| 6 | Parar e Ver logs | status Parado; logs mostram a saída do app |
| 7 | Release com código que não abre porta | Iniciar recusado ("não ficou saudável"), status Falhou, log com o motivo |
| 8 | Staging: Iniciar sem MFA recente | pede o código do autenticador |
| 9 | Matriz de testes: definir caso, registrar Aprovado sem evidência | recusado |
| 10 | Matriz: registrar Aprovado com evidência na versão `v1`, promover `v2` | resultado vira "Desatualizado" |
| 11 | Cofre: guardar um valor | nunca reaparece na tela; lista mostra só nome e versão |
| 12 | Repositórios: registrar `http://...` e um repositório público | ambos recusados; privado do GitHub aceito |
| 13 | Conexões: ativar sem credencial no cofre | recusado; com credencial e MFA, ativa |
| 14 | Equipe de agentes | 8 agentes "configurado"; os que rodaram aparecem "SIMULADO" |
| 15 | Segurança: Auditoria e alertas | cada ação acima aparece, sem nenhum valor de segredo |

## 4. Resiliência (no servidor)
| # | Passo | Esperado |
|---|---|---|
| R1 | `docker compose -f deploy/docker-compose.yml restart web` | painel volta; apps de ambiente aparecem "Parados" (reconciliação); iniciar de novo funciona |
| R2 | `docker kill` no worker durante um trabalho | o container reinicia e o trabalho é retomado |
| R3 | `node src/cli.js backup /data/backups/teste` e `restore` num diretório isolado | restauração íntegra; sessões antigas revogadas |

## 5. Suíte automatizada no servidor
```bash
npm test                                   # 100+ testes, todos devem passar
node scripts/security-matrix.mjs           # matriz de segurança: 0 FALHOU
node scripts/scan-secrets.mjs              # 0 indícios
```

## 6. Modelo real (depende da chave do OpenRouter)
`NODE_USE_ENV_PROXY=1 node scripts/real-provider-smoke.mjs` deve registrar PASSOU. Só então uma tarefa da equipe pode ser marcada como executada com modelo real.

## Limites conhecidos (não esconda na homologação)
- O isolamento do app de ambiente usa o modelo de permissões do Node (arquivos e processos). **Rede não é bloqueada por ele**; o isolamento de rede vem do container.
- O app de ambiente é acessado pela porta local; ainda não há URL por subdomínio por ambiente executável.
- Os agentes só rodaram com o provedor simulado até a chave real funcionar.
- 66 das 94 capacidades do mapa ainda não existem (estúdios de criação, sites, comércio, marketing e outros). Ver `docs/BACKLOG-TDC.md`.

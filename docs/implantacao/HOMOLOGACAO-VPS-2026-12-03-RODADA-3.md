# Homologacao real na VPS - rodada 3 (2026-12-04): componentes de execucao e log completo

Build `9c15504-hom4`. Escopo: manter 290/290, provar que terminal, previas e ferramentas de midia funcionam nos componentes reais (web e worker), nao so no conteiner de homologacao, e arquivar o log completo das 94 capacidades. Sem novas verificacoes de itens ja concluidos.

## O que mudou
- `web` e `worker` agora usam a mesma configuracao do conteiner de homologacao (`deploy/vps/exec-start.sh`): perfil seccomp `seccomp-tdc.json` aplicado pelo Docker, FFmpeg/Poppler/Python/LibreOffice instalados no inicio, rebaixamento para uid 1000 sem capabilities. `backup` permanece com a imagem padrao e perfil padrao.
- Cada componente imprime, a cada inicio, a autoverificacao do PROPRIO processo de servico (mesmo uid/capabilities/seccomp/AppArmor) em linhas `EXEC|`.

## Verificacao efetiva do seccomp nos componentes (linhas EXEC| verbatim, 2026-12-04)
| Componente | Resultado |
|---|---|
| web (`tdc-web`) | `seguranca|OK|uid=1000 Seccomp=2 NoNewPrivs=1 CapEff=0000000000000000 CapBnd=00000000000000fb apparmor=docker-default (enforce)`; `isolamento-rede|OK|netns unshare -rn`; ferramentas: ffmpeg 5.1.9, ffprobe, pdftotext 22.12.0, LibreOffice 7.4.7.2, Python 3.11.2 |
| worker (`tdc-worker`) | idem (seguranca OK, isolamento-rede OK, mesmas ferramentas) |
| homolog (`tdc-homolog`) | idem; suite 290/290 (109 s) |
`Seccomp=2` = filtro seccomp ativo (modo filter); `CapEff=0` = nenhuma capability efetiva; `isolamento-rede|OK` = `isolationState()` de `src/isolate.js` executado pelo mesmo codigo do servico confirma namespace de rede vazio.
Conclusao: o terminal e as previas (que dependem de `unshare -rn`) e os estudios de midia (FFmpeg/Poppler/LibreOffice/Python) tem tudo o que precisam no proprio `web`/`worker`.
Limite honesto: o conector nao permite exec nem sessao autenticada no web real (nao ha owner criado; nao criei usuario de teste em producao). A prova funcional ponta a ponta pela interface do painel com usuario real fica para o primeiro acesso do dono (manual, secao 5.3). A prova funcional dos mesmos caminhos de codigo (terminal, previas, midia) sob o MESMO perfil esta na suite 290/290 do `homolog`.

## Resultado
`HOM|suite.testes|PASS|290/290 aprovados, 0 falhas, 109s` (preservado). 22 PASS, 0 FAIL, 1 BLOCKED (OpenRouter sem chave). 94/94 capacidades; log completo em `LOG-COMPLETO-VPS-9c15504-hom4.txt` (SHA-256 das 94 linhas CAP conferido contra o hash impresso pelo harness: `5dfd3403...ccdd4b`).
Incidente corrigido nesta rodada: a 1a execucao do `hom3` interrompeu a etapa de capacidades por um erro do proprio harness (`capLines is not defined`, introduzido por mim ao adicionar o hash); a suite 290/290 dessa execucao ja havia passado. Corrigido em `2433c70` e reexecutado (hom4).

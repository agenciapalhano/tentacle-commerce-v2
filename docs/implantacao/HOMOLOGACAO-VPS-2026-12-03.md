# Homologacao real na VPS - tdc-private (2026-12-03)

Executada DENTRO do projeto `tdc-private` (Docker, node:22-bookworm, usuario 1000, read-only, cap_drop ALL) a partir do codigo entregue por upload privado
(pacote oficial do Drive, SHA-256 verificado, correcoes ate o commit 9c15504 + pacote complementar `overlay-homolog.tgz`
sha256 `1b0659ec9ffcd409505188158694d0b61ad71ccdb1524b49cc402d5b88aa03d6`, 2 entradas, conferido pelo loader contra MANIFEST-VPS.sha256).
Build id: `9c15504-hom1`. Node v22.23.5. Custo adicional: R$ 0,00. Nenhum token, nenhuma URL publica, repositorio nao tornado publico.

## Resultado (linhas HOM| do log do contêiner homolog-1)

| Verificacao | Status | Detalhe |
|---|---|---|
| runtime.node>=22.13 / node:sqlite | PASS | v22.23.5 / disponivel |
| integridade.manifesto-VPS | PASS | todos os arquivos conferem |
| integridade.zero-dependencias | PASS | dependencies=0 |
| estatica.scan-segredos | PASS | 0 indicios |
| estatica.validate-deploy | PASS | ok |
| web.healthz / spa-index / csp-sem-inline / cabecalhos / ativos-estaticos | PASS | 200, 200, CSP sem inline, nosniff, 2/2 |
| web.sem-sessao-401 (/api/me, /api/navigation, /api/projects) | PASS | HTTP 401 |
| ollama.tags / geracao-real / embedding | PASS | qwen3:4b + nomic-embed-text; geracao HTTP 200 (87 caracteres, 32,9 s); embedding dim=768 |
| auth.login-mfa | PASS | mfaVerified=true |
| api.varredura-GET-autenticada | PASS | 111/114 2xx (3 exigem parametros: /api/infra/series 400; /api/b4/envs/independence e /api/architecture/diff 404) |
| ia.roteador-status-via-TDC | PASS | ordem ollama, openrouter; politica somente custo zero |
| capacidades.94-navegacao+modulo | PASS | 94/94 (TDC-CAP-01-01 .. 10-07) |
| openrouter.chave | BLOCKED | sem chave no cofre; provedor externo fora do escopo da 1a instalacao |
| **suite.testes** | **FAIL** | **276/290 aprovados, 14 falhas** |

Resumo emitido pelo harness: `pass=21 fail=13 bloqueados=1 duracao=140s`.

## Falhas da suite (14) - NAO homologadas

ISO-01, PRV-01, VER-01, B4-10, B4-01, DS-02/03, DS-07, DS-10, DS-12, DS-12b, TERM-01, TERM-02 (e uma segunda ocorrencia contada no mesmo grupo de terminal).

Classificacao (hipotese a confirmar; o log so traz os titulos, nao o motivo detalhado):
- Isolamento de rede/terminal (ISO-01, PRV-01, TERM-01/02, B4-01 e provavelmente VER-01/B4-10, que usam terminal/previa): exigem criar namespace de rede (`unshare`), que o contêiner endurecido (`cap_drop: ALL`, `no-new-privileges`) nao permite.
- Midia (DS-02/03, DS-07, DS-10, DS-12, DS-12b): dependem de ffmpeg/ffprobe, pdftotext, python (wave) e LibreOffice, ausentes na imagem `node:22-bookworm`.
No ambiente de desenvolvimento (com essas ferramentas e privilegios) as mesmas 290 provas passam.

## Conclusao honesta
- Instalacao privada: CONCLUIDA e saudavel (web healthy, worker, backup; Ollama existente preservado; sem exposicao publica; acesso por tunel SSH em 127.0.0.1:8787).
- 94 capacidades: presentes e navegaveis no ambiente implantado (94/94 nav+modulo). Isso NAO equivale a homologacao funcional completa.
- Homologacao funcional completa: PENDENTE para os 14 testes acima (requer decisao do dono: imagem de homologacao com ferramentas de midia e/ou capacidade de namespace; nao alterado sem autorizacao por preservar o endurecimento e o orcamento zero).
- Pendentes obrigatorios mantidos: recuperacao visual (item 06), autenticacao de conectores, provedores reais (OpenRouter/S3/GitHub/Drive). Q50 permanece NO-GO comercial.

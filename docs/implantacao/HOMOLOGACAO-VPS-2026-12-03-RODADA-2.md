# Homologacao real na VPS - rodada 2 (2026-12-03): suite 290/290

Build id `9c15504-hom2`, Node v22.23.5, kernel 6.8.0-151, Docker/Ubuntu 24.04. Custo adicional: R$ 0,00. Demais projetos (Traefik, Ollama, media-studio, socket-proxy) nao foram alterados.

## Causas exatas das 14 falhas da rodada 1 (confirmadas pelo diagnostico na VPS)
1. **Isolamento de rede (terminal/previas; ISO-01, PRV-01, TERM-01/02, B4-01 e os testes que dependem deles: VER-01, B4-10):** `src/isolate.js` executa `unshare -rn`. O perfil seccomp padrao do Docker bloqueia `unshare` sem CAP_SYS_ADMIN. O kernel (user.max_user_namespaces=63818) e o AppArmor `docker-default` ja permitiam.
2. **Midia (DS-02/03, DS-07, DS-10, DS-12, DS-12b):** a imagem `node:22-bookworm` nao traz ffmpeg/ffprobe, pdftotext (Poppler) nem LibreOffice (python3 ja existia).

## Correcoes aplicadas (sem privilegios, sem expor o socket Docker, sem remover protecoes)
- `deploy/vps/seccomp-tdc.json`: perfil padrao do Docker (moby/profiles) + UMA regra extra: `unshare` permitido somente quando os flags sao subconjunto de `CLONE_NEWUSER|CLONE_NEWNET` (mascara 0xAFFFFFFF == 0). Mount/pid/ipc/uts/cgroup namespaces, `setns`, `clone3` seguem bloqueados.
- Conteiner de homologacao dedicado (`homolog`): sem `privileged`, sem socket Docker, `no-new-privileges`, `cap_add` minimo apenas para o `apt` (CHOWN, DAC_OVERRIDE, FOWNER, FSETID, SETUID, SETGID, KILL); apos instalar FFmpeg 5.1.9, Poppler 22.12, LibreOffice 7.4.7 (writer/impress/draw/core) e Python 3.11, o processo e rebaixado com `setpriv` para uid/gid 1000, **CapEff=0, bounding set reduzido, NoNewPrivs=1, Seccomp=2 (filtro ativo)**.
- Observacao honesta: o conector Hostinger executa `compose up` sem `--build` (tentativa com `build:`/`pull_policy: build` falhou: "No such image"), entao a "imagem dedicada" foi materializada como conteiner dedicado que instala as dependencias gratuitas ao iniciar (apt rc=0). As imagens dos servicos de producao (web/worker/backup) permanecem `node:22-bookworm`, sem as ferramentas de midia.
- Perfil copiado para o diretorio do projeto (`/docker/tdc-private/seccomp-tdc.json`) por um servico `seed` de uso unico (bind do proprio diretorio do projeto), pois o Compose le o perfil como arquivo relativo.
- Pacote complementar `overlay-2.tgz` (sha256 `ea725beb143dbd1088fdeb714502bf7e85a77d9b7be004a18f721071b8202b9f`, 4 entradas) entregue pelo loader autenticado; manifesto conferido (PACOTE_RECEBIDO_E_VERIFICADO). Segredo de upload removido do ambiente apos o uso.

## Diagnostico no conteiner (linhas HOM| verbatim)
```
HOM|instalacao.dependencias|INFO|apt rc=0 ffmpeg=/usr/bin/ffmpeg soffice=/usr/bin/soffice pdftotext=/usr/bin/pdftotext
HOM|inicio|INFO|node v22.23.5 commit 9c15504-hom2
HOM|diag.proc-status|INFO|CapEff: 0000000000000000 CapBnd: 00000000000000fb NoNewPrivs: 1 Seccomp: 2 Seccomp_filters: 1
HOM|diag.userns|INFO|max_user_namespaces=63818 apparmor=docker-default (enforce) uid=1000 kernel=6.8.0-151-generic
HOM|diag.unshare-rn|INFO|status=0 out=1,0 err=
HOM|diag.ferramenta:ffmpeg|INFO|ffmpeg version 5.1.9-0+deb12u1
HOM|diag.ferramenta:pdftotext|INFO|pdftotext version 22.12.0
HOM|diag.ferramenta:soffice|INFO|LibreOffice 7.4.7.2 40(Build:2)
HOM|diag.ferramenta:python3|INFO|Python 3.11.2
```

## Resultado (linhas HOM| verbatim, exceto CAP compactado)
```
HOM|runtime.node>=22.13|PASS|v22.23.5
HOM|runtime.node:sqlite|PASS|disponivel
HOM|integridade.manifesto-VPS|PASS|todos os arquivos conferem
HOM|integridade.zero-dependencias|PASS|dependencies=0
HOM|estatica.scan-segredos|PASS|0 indicios
HOM|estatica.validate-deploy|PASS|ok
HOM|suite.testes|PASS|290/290 aprovados, 0 falhas, 106s
HOM|web.healthz|PASS|200 {"ok":true}
HOM|web.spa-index|PASS|HTTP 200
HOM|web.csp-sem-inline|PASS|default-src 'none'; script-src 'self'; ...
HOM|web.cabecalhos|PASS|x-content-type-options=nosniff
HOM|web.ativos-estaticos|PASS|2/2
HOM|web.sem-sessao-401 (/api/me, /api/navigation, /api/projects)|PASS|HTTP 401
HOM|ollama.tags|PASS|nomic-embed-text:latest,qwen3:4b
HOM|ollama.geracao-real|PASS|HTTP 200 14873ms 102 caracteres
HOM|ollama.embedding|PASS|dim=768
HOM|openrouter.chave|BLOCKED|sem chave configurada (cofre); provedor externo fora do escopo da primeira instalacao
HOM|auth.login-mfa|PASS|mfaVerified=true
HOM|api.varredura-GET-autenticada|PASS|111/114 respondem 2xx (3 exigem parametros: /api/infra/series 400; /api/b4/envs/independence e /api/architecture/diff 404)
HOM|ia.roteador-status-via-TDC|PASS|HTTP 200 (ollama, openrouter; somente custo zero)
CAP|TDC-CAP-01-01 .. 10-07 (94 linhas)|PASS|nav=ok|modulo=ok   [compactado aqui; 94/94]
HOM|capacidades.94-navegacao+modulo|PASS|94/94
HOM|resumo|PASS|pass=22 fail=0 bloqueados=1 duracao=128s falhas=
```

## Conclusao
- Suite de 290 testes **no runtime da VPS: 290/290**, incluindo terminal/previas com isolamento de rede real (netns) e as provas de midia (FFmpeg/ffprobe, Poppler, LibreOffice, Python wave).
- 94/94 capacidades com navegacao+modulo; 22 verificacoes PASS, 0 FAIL, 1 BLOCKED (OpenRouter sem chave no cofre).
- Ainda NAO provado: OpenRouter/S3/GitHub/Drive reais, recuperacao visual (item 06), autenticacao de conectores. Q50 permanece NO-GO comercial.

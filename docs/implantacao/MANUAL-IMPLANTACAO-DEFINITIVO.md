# Manual definitivo de implantacao privada do TDC (VPS Hostinger / Docker)

Estado de referencia: build `9c15504-hom4`, projeto Compose `tdc-private`, homologacao 290/290 na VPS (ver `HOMOLOGACAO-VPS-2026-12-03-RODADA-2.md` e `HOMOLOGACAO-VPS-2026-12-03-RODADA-3.md`). Orcamento adicional: R$ 0,00. Nenhum token, nenhuma URL publica, repositorio nao publico.

## 1. Arquitetura implantada
| Servico | Funcao | Perfil de execucao |
|---|---|---|
| `web` | Sala de Trabalho (painel), terminal, previas, estudios de midia | `exec-start.sh`: seccomp `seccomp-tdc.json`, ferramentas de midia, uid 1000, CapEff=0, NoNewPrivs=1; porta 127.0.0.1:8787 (acesso por tunel SSH); Traefik desligado por padrao |
| `worker` | execucao duravel de tarefas (provedor `simulated` por padrao) | idem `web` |
| `backup` | backup a cada 6 h, retencao 14 | imagem padrao, somente leitura, sem capabilities |
| `homolog` | homologacao real (uso transitorio, `restart: no`) | idem `web` |
Volumes: `tdc-app` (codigo, somente leitura nos servicos) e `tdc-data` (dados, segredos e cofre). Rede propria `proxy` + rede externa `tentacle-agent_agentnet` (somente para alcançar o Ollama existente em `http://ollama:11434`). Ollama, Traefik, socket-proxy e media-studio nao sao alterados.

## 2. Por que o codigo chega por upload e nao por fetch
A API de projetos Docker do conector aceita no maximo **8192 caracteres** de compose e nao tem exec/upload/build (o `compose up` roda sem `--build`: tentativas com `build:` falharam com "No such image"). Por isso: (a) o codigo e entregue por um **loader de uso unico** (`docker-compose.tdc-update.yml`), autenticado por segredo, que confere SHA-256 do pacote, caminhos seguros e o `MANIFEST-VPS.sha256`, grava `/app/.commit` e encerra; (b) as ferramentas de midia sao instaladas no inicio dos componentes que executam codigo (`exec-start.sh`), em vez de uma imagem propria.

## 3. Isolamento de rede do terminal/previas (seccomp)
`src/isolate.js` usa `unshare -rn`. O perfil padrao do Docker bloqueia `unshare` sem CAP_SYS_ADMIN. `deploy/vps/seccomp-tdc.json` = perfil padrao (moby/profiles) + uma regra: `unshare` somente quando os flags sao subconjunto de `CLONE_NEWUSER|CLONE_NEWNET` (mascara 0xAFFFFFFF==0). Continuam bloqueados: mount, pid/ipc/uts/cgroup namespaces, `setns`, `clone3`. Sem `privileged`, sem socket Docker, sem remover AppArmor (`docker-default`), `no-new-privileges` ativo. Requisitos do host: `user.max_user_namespaces>0` (verificado: 63818).
O Compose le o perfil como arquivo relativo ao diretorio do projeto (`/docker/tdc-private/seccomp-tdc.json`); o servico `seed` do compose de atualizacao o copia de `/app/deploy/vps/seccomp-tdc.json` (bind do proprio diretorio do projeto).

## 4. Inicio dos componentes de execucao (`deploy/vps/exec-start.sh`)
1. Roda como root com `cap_add` minimo (CHOWN, DAC_OVERRIDE, FOWNER, FSETID, SETUID, SETGID, KILL) apenas para o `apt`; instala FFmpeg, Poppler, Python 3, LibreOffice (core/writer/impress/draw) e fontes se faltarem. Falha de rede so e registrada (`EXEC|...|apt|rc=`): o servico sobe mesmo sem as ferramentas.
2. Executa `exec-check.mjs` com o MESMO uid/capabilities/seccomp do servico e imprime `EXEC|<servico>|seguranca|OK` (Seccomp=2, NoNewPrivs=1, CapEff=0), `EXEC|<servico>|isolamento-rede|OK|netns` e `EXEC|<servico>|ferramentas|...`.
3. `setpriv --reuid=1000 --regid=1000 --clear-groups --inh-caps=-all --bounding-set=-all` e `exec` do comando. O servico nunca roda como root nem com capabilities.
Custo/tempo: ~30 s de instalacao a cada (re)criacao do contêiner; `start_period` do healthcheck do web = 300 s. Rootfs do web/worker e gravavel (necessario ao apt); apos o rebaixamento o processo nao consegue escrever fora de /tmp, /data.
Limites: web 1,5 GB/1,5 CPU; worker 1 GB/1 CPU; homolog 3 GB/2 CPU (transitorio); `/tmp` tmpfs 1 GB (web/worker) e 2 GB (homolog).

## 5. Procedimentos
### 5.1 Instalacao inicial / atualizacao de codigo
1. Gerar pacote (`tar.gz` + `MANIFEST-VPS.sha256` completo, sem dependencias npm) e o SHA-256. Nunca por URL publica nem token.
2. Implantar `docker-compose.tdc-update.yml` com env: `TDC_COMMIT=<novo id>`, `RECV_SECRET=<64 hex gerado na hora>`, `TDC_PKG_SHA256=<sha do pacote>`, `LOADER_PREFIX=/_tdc/<24 hex>`, `LOADER_HOST=<hostname da VPS>`, `TDC_PROVIDER=simulated`.
3. Enviar: `curl -X PUT -H "Authorization: Bearer $RECV_SECRET" --data-binary @pacote.tgz https://<host>/_tdc/<prefixo>/upload` (HTTP 200 = SHA-256 e manifesto conferidos; 404 = loader ainda subindo; 422 = SHA divergente).
4. Reimplantar `docker-compose.tdc.yml` com `TDC_COMMIT` igual e **sem** `RECV_SECRET`/`TDC_PKG_SHA256`/`LOADER_*` (remove o segredo gasto do ambiente do projeto).
### 5.2 Homologacao
O servico `homolog` executa `scripts/homolog-live.mjs` e imprime `HOM|...` e `CAP|...` (94 linhas, com SHA-256 das linhas CAP). Ler com `vps_docker_logs`.
### 5.3 Primeiro acesso (owner)
`docker exec -it tdc-private-web-1 node src/cli.js user:add --id <id> --org org-local --roles owner --projects PRJ-LOCAL` (guardar o TOTP no autenticador) e abrir `ssh -L 8787:127.0.0.1:8787 root@<ip>`; navegador em http://127.0.0.1:8787.
### 5.4 Rollback
Snapshot da VPS (expira em 2026-12-04T19:59Z; conferir custo) e/ou reimplantar o pacote anterior (Drive, pasta de evidencias). Dados em `tdc-data` e backups em `/data/backups`.
### 5.5 Operacao diaria
`vps_docker_containers` (saude), `vps_docker_logs` (linhas `EXEC|` mostram o perfil efetivo a cada inicio). Nao ha exec no VM pelo conector.

## 6. Limites e pendencias (nao homologados)
OpenRouter/S3/GitHub/Drive reais (sem chave no cofre), recuperacao visual (item 06) e autenticacao de conectores. Q50 permanece NO-GO comercial. Exposicao publica via Traefik so com `TDC_TRAEFIK=true`, `TDC_HOST`, `TDC_ORIGIN`, `TDC_HTTPS=1` e `TDC_ALLOW_CIDR` (decisao do dono; nao feita).

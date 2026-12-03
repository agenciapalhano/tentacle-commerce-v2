# TDC — Plano de implantação privada (VPS Hostinger KVM 4)

Status: **PREPARADO, NÃO EXECUTADO.** Nada foi alterado na VPS. Inventário feito só com operações de leitura.
Pacote oficial verificado: SHA-256 `bb93144b02e43d471cbb2d5205bf04ccfd0e89015bebd43f83fe809bf028bc2d` (27.221.773 bytes) = esperado; 5 partes conferem com PARTES.sha256; MANIFEST.sha256 = 634 arquivos OK; `dependencies: {}`; 290/290 testes.

## 1. Inventário efetivo (VM 2193449, srv2193449.hstgr.cloud, IPv4 179.197.73.82)
| Item | Achado |
|---|---|
| Plano / SO | KVM 4: 4 vCPU, 16 GB RAM, 200 GB disco; Ubuntu 24.04 com Docker e Traefik; ligada há ~2 dias |
| Uso (24 h) | CPU ~0,3%; RAM 0,65–0,89 GB; disco ~12,5 GB usado (≈6%) |
| Projetos Compose | `socket-proxy` (tecnativa, 172.16.0.2:2375, somente leitura, POST=0), `traefik`, `tentacle-agent` |
| Traefik | `network_mode: host`; provider Docker via socket-proxy; entrypoints `web` :80 (redireciona p/ HTTPS) e `websecure` :443; resolver ACME **`letsencrypt`** (HTTP-01); `exposedbydefault=false` |
| Ollama | projeto `tentacle-agent`, serviço `ollama`, rede **`tentacle-agent_agentnet`**, porta 11434 **não publicada** no host, limite 8 GB; modelos `qwen3:4b` e `nomic-embed-text`; 0,2 GB em uso ocioso |
| `personal-agent` | declarado no compose do tentacle-agent, mas **não há contêiner em execução** (projeto "exited(1), running(1)"); o host `srv2193449.hstgr.cloud` está sem serviço |
| Tentacle Cloud Desktop | **nenhum contêiner com esse nome** na VPS; não confirmado nesta VPS (pode ser o próprio tentacle-agent) |
| Firewall Hostinger | **nenhum** associado à VM (portas filtradas só pelo host, se houver ufw — não verificável pelo conector) |
| Backups | 1 backup semanal automático (2026-12-02, 12 MB); **sem snapshot** |
| SSH | 1 chave autorizada (`tentacle-vps`, ed25519) |
| DNS | nenhum domínio autorizado informado |

## 2. Dimensionamento
Reservas do TDC (limites do Compose): web 768 MB/1 CPU, worker 512 MB/0,5, backup 256 MB/0,25, execução de homologação transitória ≤512 MB. **Total ≤ ~2 GB e ≤ 2 vCPU** em pico.
Existente: ~0,9 GB + Ollama até 8 GB (qwen3:4b carregado ≈ 3 GB). Pior caso somado ≈ 11 GB de 16 GB; CPU com folga. Disco: imagem node ~1 GB + dados < 1 GB frente a 187 GB livres. **Cabe sem aumentar o plano (R$ 0,00).**
Risco: carga simultânea de inferência (Ollama) e homologação → rodar homologação fora de picos do agente.

## 3. Defeito achado e corrigido antes da instalação
`serve` escutava só em `127.0.0.1` dentro do contêiner: Traefik/outros contêineres jamais alcançariam o web (o deploy do Bloco 3 nunca foi provado em Docker real). Correção: variável `TDC_BIND` (padrão `127.0.0.1`, inalterado fora de contêiner; no Compose `0.0.0.0`). Suíte: 290/290.

## 4. Desenho (arquivos novos: `deploy/vps/docker-compose.tdc.yml`, `deploy/vps/entry.sh`)
- Projeto novo e isolado **`tdc-private`**. Não toca em Traefik, Ollama, socket-proxy nem tentacle-agent.
- **Ollama reaproveitado**: web e worker entram na rede `tentacle-agent_agentnet` (somente para resolver `http://ollama:11434`). Nenhuma instância nova.
- Rede própria `tdc-private_proxy`; contêineres sem root, `read_only`, `cap_drop ALL`, `no-new-privileges`, limites de memória/CPU/PIDs.
- **Acesso padrão privado**: porta publicada só em `127.0.0.1:8787` do host (túnel SSH). Traefik fica **desligado** (`TDC_TRAEFIK=false`). Para HTTPS com domínio: `TDC_TRAEFIK=true`, `TDC_HOST`, `TDC_ALLOW_CIDR` (lista de IPs do dono) e `TDC_HTTPS=1`, `TDC_ORIGIN=https://<host>`; o roteador usa `letsencrypt`/`websecure` e middleware `ipallowlist`.
- Código: serviço `fetch` baixa o tarball do **commit fixado** no GitHub (repositório privado) com token **somente-leitura** informado pelo dono no ambiente do projeto (hPanel); confere o prefixo do commit, exige `dependencies` vazias e descarta o token.
- Chave do cofre: gerada uma vez na VPS (`/data/secret/vault.key`, 0600), nunca impressa, fora da pasta de backups.
- Backup interno a cada 6 h (retenção 14) + backup semanal Hostinger + **snapshot antes de subir**.
- Primeiro usuário owner: criado **pelo dono** no SSH (a senha e o segredo TOTP aparecem uma única vez no terminal dele; nunca em logs lidos por mim).

## 5. Rollback
1. Antes: snapshot da VM (`vps_snapshots_create`; não há snapshot atual a sobrescrever).
2. Falha de subida: `vps_docker_stop`/`vps_docker_delete` **apenas do projeto `tdc-private`** (recém-criado; não afeta outros projetos).
3. Troca de versão: reimplantar com `TDC_COMMIT` anterior; dados em `tdc-data` preservados.
4. Dados: `node src/cli.js restore <backup> <alvo>` (provado nos testes).
5. Último recurso: restaurar o snapshot da VM (reverte TUDO na VM, inclusive outros sistemas: só com autorização expressa).

## 6. Comandos definitivos (a executar após autorização)
Todos via conector Hostinger, exceto os marcados **[DONO]**.
1. `vps_snapshots_create {virtualMachineId: 2193449}` — snapshot de segurança.
2. **[DONO]** hPanel > Docker Manager: criar o projeto `tdc-private` com o conteúdo de `deploy/vps/docker-compose.tdc.yml` + `deploy/vps/entry.sh` (ao lado do compose) e variáveis `TDC_COMMIT=<commit fixado>`, `GH_READ_TOKEN=<token somente-leitura do repositório tentacle-digital>`, `TDC_PROVIDER=simulated`. (Alternativa: eu crio via `vps_docker_create` sem o token e o dono acrescenta o token no hPanel.)
3. `vps_docker_containers {projectName: "tdc-private"}` e `vps_docker_logs` — conferir `fetch` concluído, `web` saudável.
4. **[DONO]** `docker exec -it tdc-private-web-1 node src/cli.js user:add --id <seu-id> --org org-local --roles owner --projects PRJ-LOCAL` e cadastrar o TOTP no autenticador.
5. **[DONO]** túnel: `ssh -L 8787:127.0.0.1:8787 root@179.197.73.82` e abrir `http://127.0.0.1:8787`.
6. Configurar no TDC (tela IA/Roteador): `ollama.url = http://ollama:11434` (padrão via `OLLAMA_URL`).
7. Homologação real (passo 10): harness executado no próprio projeto, relatório e SHA-256 arquivados no Drive.

## 7. Decisões do dono necessárias
a) Acesso: **padrão = privado por túnel SSH** (sem domínio, sem DNS, Traefik intocado) ou HTTPS via Traefik com domínio e IPs liberados (informe o host e o CIDR).
b) Entrega do código: token somente-leitura inserido **por você** no hPanel (recomendado; mesmo padrão do tentacle-agent) — nada de token no chat.
c) Snapshot antes de subir (recomendado; confirme que não gera custo no seu plano).
d) Opcional, fora da primeira instalação: firewall Hostinger permitindo apenas 22/80/443 (muda a VPS compartilhada; só com autorização separada).

## 8. Não condicionam a primeira instalação (seguem obrigatórios p/ fechamento)
Recuperação das interfaces originais (item 06), autenticação de todos os conectores externos, homologação de todos os provedores. Q50 permanece **NO-GO comercial**.

# Manual de instalação — pacote privado de implantação do TDC

**Este pacote NÃO foi aplicado em nenhum servidor.** Cada passo abaixo depende de autorização do proprietário e é executado por ele (ou por quem ele autorizar) no VPS. Nada aqui contém segredos.

## 1. Pré-requisitos (verificar, não assumir)
- Ubuntu 24.04 com Docker e Compose; Traefik em execução (nome da rede e do *cert resolver* a confirmar no servidor: `TRAEFIK_NETWORK`, `TRAEFIK_CERT_RESOLVER`).
- Subdomínio autorizado por ambiente (`sandbox.`, `testing.`, `staging.<domínio>`) com registro DNS A para o IP do VPS (alteração externa feita pelo proprietário).
- Node >= 22.13 apenas se for rodar fora do contêiner (o pacote não tem dependências npm: `dependencies` vazio).
- Opcional: Ollama no VPS (loopback ou rede privada) para IA local; chave OpenRouter só se o proprietário decidir (modelos gratuitos).

## 2. Conferir a integridade do pacote
```
sha256sum -c MANIFEST.sha256        # todos os arquivos devem estar "OK"
bash homologar.sh --offline         # roteiro de homologação sem rede (testes, validação de deploy, scan de segredos)
```

## 3. Segredos (fora do Git, fora do pacote)
```
node src/cli.js vault:key           # gera a chave-mestra do cofre (guarde fora do servidor de código)
cp deploy/env/sandbox.env.example deploy/env/sandbox.env   # preencher TDC_VAULT_KEY no servidor
```
Chaves de S3, GitHub, Google Drive e OpenRouter **nunca** entram em arquivo do pacote: são cadastradas no Credential Engine pela interface (nomes: `s3.access-key-id`, `s3.secret-access-key`, `github.token`, `google-drive.token`, `openrouter.key`).

## 4. Subir um ambiente por vez
```
deploy/install.sh sandbox sandbox.<dominio> --check     # só valida
deploy/install.sh sandbox sandbox.<dominio>             # preflight → build → subir → saúde → reverte sozinho se falhar
```
Repetir para `testing` e `staging` (projetos Compose, volumes e hosts separados). Staging exige MFA e respeita a janela de promoção configurada.

## 5. Primeiro acesso
```
docker compose -p tdc-sandbox exec web node src/cli.js grant --org <org> --projects <PRJ>
docker compose -p tdc-sandbox exec web node src/cli.js user:add --id <usuario> --roles owner --projects <PRJ>
```
Depois: configurar MFA do owner e cadastrar as credenciais no cofre.

## 6. Variáveis opcionais do Bloco 4
| Variável | Efeito |
|---|---|
| `TDC_ENV_BASE_DOMAIN` | liga o proxy de ambientes (`<ambiente>--<projeto>.<base>`); exige DNS curinga e TLS no Traefik (decisão do proprietário) |
| `TDC_ENV_PROXY_PORT` | porta do proxy de ambientes (padrão 8788, só loopback) |
| `TDC_COLLECTOR` / `TDC_COLLECTOR_MS` | coletor de métricas (padrão ligado, 30 s); `0` desliga |

## 7. Homologação integrada
`bash homologar.sh` (com rede e já no servidor) roda o roteiro completo; os itens que dependem de serviços externos (S3, GitHub, Drive, Ollama, OpenRouter, DNS/TLS) só passam depois que o proprietário cadastrar credenciais/domínio — até lá aparecem como **bloqueados por falta de autorização**, nunca como aprovados.

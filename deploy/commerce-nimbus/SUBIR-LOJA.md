# Subir a loja (painel do lojista) — passo a passo

Imagem: `ghcr.io/agenciapalhano/tentacle-commerce-v2-lojista:latest` (gerada pelo workflow *Full Commerce - build do painel lojista e imagem*).

## 1. Servidor
```
docker login ghcr.io          # usuario do GitHub + token com read:packages
docker pull ghcr.io/agenciapalhano/tentacle-commerce-v2-lojista:latest
docker volume create fc-data
# chave do cofre: gere uma vez e guarde FORA do servidor/repositorio
docker run --rm ghcr.io/agenciapalhano/tentacle-commerce-v2-lojista:latest node src/cli.js vault:key
```

## 2. Iniciar (somente painel do lojista)
```
docker run -d --name fc --restart unless-stopped \
  -e TDC_ENV=sandbox -e COMMERCE_NIMBUS_PREVIEW=1 -e TDC_HTTPS=1 \
  -e TDC_ALLOWED_ORIGINS=https://SEU-ENDERECO \
  -e TDC_VAULT_KEY=COLE_A_CHAVE_AQUI \
  -v fc-data:/data -p 127.0.0.1:8787:8787 \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true \
  ghcr.io/agenciapalhano/tentacle-commerce-v2-lojista:latest
```
Coloque atras de HTTPS (Traefik/Nginx). Com `COMMERCE_NIMBUS_PREVIEW=1`, tudo redireciona para `/loja-nimbus` e os outros paineis ficam bloqueados. Teste: `curl http://127.0.0.1:8787/healthz` deve responder `{"ok":true}`.

## 3. Usuario administrador (super admin do lojista)
```
docker exec -it fc node src/cli.js user:add --id SEU_USUARIO --roles owner --projects PRJ-LOCAL
```
Senha e segredo MFA (TOTP) aparecem uma unica vez: guarde-os.

## 4. Dados e layout (depois que o painel abrir)
- Catalogo: importar pelo modulo de migracao (`migration/dry-run` primeiro, depois `import`) ou por `catalog/import-csv`. Fonte: planilha Catalogo 2026-12-04 (70 produtos, 75 variantes, 17 categorias).
- Clientes: importar pelo modulo de clientes (`customers/import`).
- Layout Amazonas: pacotes R201–R203 e `amazonas_r21.py` (primeiro `python3 amazonas_r21.py` sem argumentos so mostra o resumo; `--apply` pede usuario, senha e MFA e cria um tema candidato SEM ativar). O script exige uma loja com slug `sabedoria-africana-teste` e um tema base ativo.

## Limites conhecidos
Checkout, pagamentos e envios estao em modo simulado ate conectar os servicos reais. Imagens: 61 arquivos ainda sem binario local (ver HOMOLOGACAO-BACKEND-R17.md).

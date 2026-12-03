# Procedimentos de segurança — implantação privada

1. **Segredos**: somente no cofre (AES-256-GCM, chave-mestra em `TDC_VAULT_KEY` fora do Git). Nenhuma rota devolve o valor. Varredura: `node scripts/scan-secrets.mjs` deve dar 0 indícios antes de empacotar e antes de subir.
2. **Acesso**: login com senha em hash, MFA TOTP, sessões revogáveis; ações críticas (publicar, promover a staging, executar backup, aplicar política) exigem MFA recente. Políticas da organização só restringem; ações protegidas não podem ser bloqueadas por política.
3. **Rede**: contêineres sem privilégios (`USER tdc`, `cap_drop: ALL`, `read_only`), nenhuma porta publicada no host (só via Traefik), rede interna isolada. Apps de ambientes rodam com `node --permission` e terminal com namespace de rede próprio (fail-closed).
4. **Custo zero de IA**: só Ollama local (URL loopback/privada) e modelos gratuitos do OpenRouter; nenhum provedor pago é aceito pelo roteador.
5. **Efeitos externos** (S3, GitHub, Drive, publicação, envio, gasto) ficam bloqueados (`EXTERNAL_BLOCKED`) até existir configuração + credencial no cofre + decisão do proprietário; cada tentativa é auditada.
6. **Resposta a incidente**: revogar sessões (Security Center), revogar credencial (`DELETE /api/credentials/<nome>`), suspender sessões/agentes (`/api/admin/suspend`), coletar auditoria (`/api/audit`) e métricas (`/api/infra/prometheus`).
7. **Q50 permanece NO-GO comercial**: nada neste pacote autoriza venda, publicação externa ou contratação.

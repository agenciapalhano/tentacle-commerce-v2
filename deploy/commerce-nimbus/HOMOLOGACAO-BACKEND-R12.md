# Full Commerce — R12.1 / backend prioritário
Data: 2026-12-07. Base: R11 7366533a86c3bea90240720c25ded30ab14d9778. Implementações cumulativas R12 edecc7211f192bd7617430eafc28bef259149e01 e R12.1 4140e55cb3cc6254cd6b8535f6b9265fb17f0a8f.

## Sete pendências
| Motor | Alteração efetiva | Limite |
|---|---|---|
| Checkout | Conferência de frete antes da confirmação, origem e valor original da tarifa persistidos, replay compara sessão/cotação/modalidade/parcelas | Jornada HTTP integral ainda não executada; não é liberação comercial. |
| Tentacle Pay | Bloqueio de PSP fixture no realm production e no evento legado; consistência de replay de roteamento e reembolso | Adaptador Pagar.me do Pay V07 R18 é separado e exclusivamente sandbox; confirmação externa não está ligada ao checkout. Não há Pix/cartão/boleto real homologado. |
| Frete | Sem fallback fixture em production; validação de faixa CEP e prazos; recotação no checkout | Tarifas manuais/fixtures em laboratório, transportadoras externas ainda bloqueadas. |
| Migração | Endpoint POST /api/stores/:sid/migration/source-review e CLI scripts/review-migration-source.mjs: confere inventário, ativos e correspondência por entidade; não grava produtos | Arquivo de evidência separado, não importado no banco real; preços e estoque observados não são exportação oficial. |
| SEO | Rotas compatíveis de produto na prévia privada /produtos/:ps/ e metadados do produto, auditoria de caminhos | Categorias, páginas, regras de redirect e domínio público ainda exigem validação de rota; noindex preservado. |
| Segurança | Permissão customers.write explícita para administrador; não concedida automaticamente a gerente/atendimento/chave API; bloqueios de fixture, replay e escopo por loja | Revisão HTTP RBAC integrada pendente. |
| Backup/restauração | Valida lista exata e SHA-256, recusa links simbólicos e caminhos inválidos, proíbe sobreposição e sobrescrita de backup; restaura em temporário e só move após verificações | Teste de contrato passou; restauração integral com banco e arquivos do Commerce ainda pendente. |

## Evidência executada
- Node v22.16.0. 12/12 testes unitários R11/R12 (7 novos e 5 anteriores), hashes Git conferidos dos quatro módulos puros e três arquivos de testes antes da execução.
- Inventário real executado com validateSourceReview: 91 caminhos, 66/66 produtos com título e preço observado, 10 SKUs explícitos, 37 saldos observados, 135 referências únicas de imagens (74 correspondências de ZIP, 61 URLs CDN confirmadas). 29 páginas consultadas em 2026-12-07, sem inferir SKU/estoque. O arquivo sabedoria-africana-catalogo-evidencias-r12.1.json tem SHA-256 aa439510fece6331914876f17981114ba5faa3b25b8decc1acc963e7d2efd87e. Não é importação definitiva.
- Tentacle Pay V07 I09 R18: ZIP original SHA-256 04395c003504758849959d481ea91e1e0c9ecf1876be5db826dee5baee5437f7, 19/19 testes de adaptador Pagar.me com transporte injetado (após corrigir diretório de execução para preservar import relativo). Não houve chamada real. Não foi integrado ao checkout.
- Manifesto R12.1: 529 arquivos conferidos contra árvore Git, sem divergências. Não representa execução integral.
- Script de homologação local preparado para os módulos críticos, sem npm ou build do Nimbus. Ainda não executado de ponta a ponta neste ambiente: código completo privado não materializado; nenhum deploy/CI remunerado ou comando na VPS.
- Nenhum gateway, frete, loja, DNS ou tema publicado; custo adicional zero.

## Decisão
Candidato backend para continuar desenvolvimento, NÃO-GO comercial. Não confundir proteção contra simulação com integração de PSP real. Preservar versão anterior e origem.

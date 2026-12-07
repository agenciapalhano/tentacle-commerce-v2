# R08 — continuidade da homologação privada

Base imutável: 8948fe403969b89708ca95251b756a988a1fb52a. Nenhuma alteração no main, loja ativa ou VPS. R07 preservada.

- Cliente: descarta respostas de sessão anterior (inclusive 401 e sucesso), bloqueia login concorrente e aceita IDs de loja com hífen nas escritas previamente permitidas. Sem novas permissões de escrita.
- Migração: a tela agora exibe o inventário, os problemas do dry-run, perdas por entidade/campo e limitações permanentes do importador, sem importar nem publicar.
- Identificação R08 e tag local de build atualizadas. Manifesto atualizado para os blobs desta revisão.
- Quatro casos de regressão adicionados ao teste do cliente. Execução Node v22.16.0: 9/9 testes do cliente passaram (incluindo 4 regressões novas), zero falhas. Blobs executados conferidos com git hash-object: API a34ccf858c3af3f5621a81392b667149750fcdf7; testes 2a27bc24ada6168b36693702e65845f240ee0b5d. Sem build Nimbus nem browser homologado: DNS do npm continua indisponível no ambiente de trabalho; não há lockfile resolvido e revisado. Nenhum workflow foi disparado intencionalmente.
- Mantêm-se os impedimentos R07: PSP/frete reais sem homologação autorizada; vitrine/mídia e catálogo atual sem conferência; telas avançadas ainda no painel legado; suíte integral e checkout completo ainda sem evidência nesta revisão. Q50 NO-GO.

Verificação remota do manifesto contra a árvore Git R08: 518 arquivos, zero divergências, zero arquivos extras nos diretórios inventariados. Isso não equivale a homologação integral.

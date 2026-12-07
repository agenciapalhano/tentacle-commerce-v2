# R08 — continuidade da homologação privada

Base imutável: 8948fe403969b89708ca95251b756a988a1fb52a. Nenhuma alteração no main, loja ativa ou VPS. R07 preservada.

- Cliente: descarta respostas de sessão anterior (inclusive 401 e sucesso), bloqueia login concorrente e aceita IDs de loja com hífen nas escritas previamente permitidas. Sem novas permissões de escrita.
- Migração: a tela agora exibe o inventário, os problemas do dry-run, perdas por entidade/campo e limitações permanentes do importador, sem importar nem publicar.
- Identificação R08 e tag local de build atualizadas. Manifesto atualizado para os blobs desta revisão.
- Quatro casos de regressão adicionados ao teste do cliente. Execução Node desta revisão não confirmada. Sem build Nimbus nem browser homologado: DNS do npm continua indisponível no ambiente de trabalho; não há lockfile resolvido e revisado. Nenhum workflow foi disparado intencionalmente.
- Mantêm-se os impedimentos R07: PSP/frete reais sem homologação autorizada; vitrine/mídia e catálogo atual sem conferência; telas avançadas ainda no painel legado; suíte integral e checkout completo ainda sem evidência nesta revisão. Q50 NO-GO.

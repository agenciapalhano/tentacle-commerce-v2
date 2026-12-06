# V14 R02 — Central de Produtos: referência operacional Nuvemshop
Data: 06/12/2026. Fonte: descrição direta do proprietário em sessão de homologação, após aprovação visual da V14 R01. Não confundir Nuvemshop (referência de operação) com Nimbus (referência visual anterior). Preservar layout aprovado, 70 produtos, IDs, variantes, estoque, mídias, redirecionamentos, isolamento por organização e versões. Nenhuma publicação. Não considerar esta especificação como homologação de implementação.

## 01 — Listagem
- L01: ordem exata: seleção | Produto | Estoque | Preço | Promocional | Variações | Ações. Retirar colunas independentes SKU, status e categoria; manter filtros de status/categoria e busca por SKU.
- L02: miniatura principal, título clicável e tags reais abaixo do título; estado vazio honesto, sem inventar tags.
- L03: estoque real agregado, preço normal e promocional editáveis na própria linha; R$; validação e gravação no servidor, feedback de sucesso/erro; não zerar nem igualar preços diferenciados de variantes sem escolha explícita.
- L04: variações acionáveis; ações compartilhar, duplicar e eliminar. Duplicação cria rascunho com identificadores únicos; exclusão exige confirmação, integridade referencial e rastreabilidade; não compartilhar links públicos enquanto sandbox.
- L05: exemplo apresentado: Òsún Ritualístico Premium 3g – Essência de Axé para Práticas Sagradas; estoque 20; tags Axé, Proteção, Ritual, Sabedoria, artigos africanos de Ifá, osun, osun africano, osun ritualistico, produtos africanos rituais, òsún para rituais. Não presumir que todos os dados já estejam no banco.

## 02 — Cabeçalho global
- H01: lupa de busca; botão do assistente de IA (referência Lumi/Lume), tooltip “Iniciar [assistente]”, atalho Ctrl+Shift+L; marca Tentacle a definir, não copiar marca alheia.
- H02: ajuda e mensagens não lidas (contador real, não fixar seis); menu dropdown com identificação comercial e nome da loja.
- H03: dropdown: Planos e pagamentos, Dados do negócio, Informações financeiras, nome e e-mail reais do usuário, Dados da conta, Medidas de segurança, Sessões de dispositivos, Sair.
- H04: aviso amarelo de vencimento e Pagar agora apenas quando houver cobrança legítima de loja comercial; jamais exibir cobrança fictícia, nem aviso de plano para Sabedoria Africana. 15/12 foi exemplo do painel de origem.

## 03 — Cabeçalho e descrição do produto
- E01: Campos personalizados; título/nome; botão externo Ver produto (prévia privada atualizada enquanto sandbox); Aplicativos (somente conectados e autorizados); Mais opções: Duplicar, Copiar ID, Compartilhar link do carrinho, Histórico de alterações, Eliminar; Salvar/Produto salvo.
- E02: descrição com Gerar com IA, revisão humana, sem executar modelo não autorizado ou gerar despesa.

## 04 — Fotos e vídeos
- M01: renomear Mídia para Fotos e vídeos; upload múltiplo por arrastar/soltar ou selecionar arquivo; armazenamento próprio, isolamento, validação de formato/tamanho e conteúdo. WebP, PNG, JPG, GIF. Usuário mencionou 1280 e 2200 pixels; confirmar significado exato (mínimo/recomendado) antes de impor limite.
- M02: miniaturas lado a lado, reordenação drag/drop; primeira foto é capa, ordem persistida; editar fotos em drawer da direita; voltar para lista de fotos.
- M03: edição individual com fundo beta, borracha inteligente, texto alternativo; desfazer/guardar original; não simular motor IA indisponível.
- M04: ajuda sobre formatos/resolução; link de vídeo externo YouTube/Vimeo (validar URL, sem incorporação arbitrária).

## 05 — Preço
- P01: preço normal, preço promocional em vez de SKU nesse bloco; calcular margem de lucro com custo informado.
- P02: toggle Mostrar na loja; desativado representa preço sob consulta (referência Nuvemshop salva zero e troca botão). Garantir que consulta não permita compra grátis; confirmação explícita e restauração do preço anterior quando reativado. Não confundir com invisibilidade do produto. Salvar alterações.
- P03: preço promocional persistente e refletido em vitrine, carrinho, checkout, exportações e variantes; não confundir com cupom ou substituir silenciosamente preço original.

## 06 — Tipo, identificação, variantes e inventário
- T01: físico/digital; bloco pesos e dimensões com orientação de frete e Gerar com IA (sugestão revisável).
- T02: físico: peso, comprimento, largura, altura; digital oculta campos físicos. Ambos: SKU (código interno de estoque), GTIN/EAN/UPC/ISBN (código de barras).
- T03: Variações: propriedades como cor/tamanho/sabor, botão Adicionar; persistência, SKU e estoque por variante; inventário real (exemplo 20 unidades), sem sobrescrever saldo importado.

## 07 — Categorias e destaque
- C01: categorias atuais; Gerar com IA ou Editar; seleção múltipla acionável, busca e criação de categoria.
- C02: Destaque na loja: drawer Escolher, seções Destaques, Lançamentos, Promoções, contagem e seleção; refletir automaticamente na vitrine de prévia; limite 40 por seção para lojistas comerciais conforme regra; Sabedoria Africana corporativa sem limite comercial de destaques. Regra aplicada no servidor, não apenas UI; limites técnicos de segurança permanecem.

## 08 — SEO e busca
- S01: seção recolhível; tags editáveis e sugestões IA; marca (exemplo Sabedoria Africana), título SEO (exemplo título | Sabedoria Africana), descrição SEO e URL curta editável; preservar slugs e redirects; não sobrescrever textos originais.
- S02: Instagram e Google Shopping: MPN, faixa etária, gênero e ajuda sobre MPN; canais externos desativados até autorização; conteúdo de atendimento próprio posterior.

## 09 — Produtos relacionados
- R01: Alternativos: drawer lateral direito com subtítulo “Para o produto [nome]”, busca por nome/SKU/tags, filtros, total real, miniatura, título SEO (fallback título), disponibilidade/estoque real, seleção persistida e retorno à edição. Excluir próprio produto. Exemplo 70 produtos total do catálogo, não fixar contador. Produtos similares, sem cruzar organizações.

## 10 — Nota fiscal
- F01: origem da mercadoria com códigos fiscais oficiais (descrição do usuário inclui nacional, importação direta, mercado interno); tipo produção própria/revenda, NCM, CEST (usuário pronunciou SEST); ajuda contextual para consulta SEFAZ.
- F02: regras fiscais atribuídas, bloco recolhível, estado sem regra, acesso à seleção de regras fiscais e ajuda. Confirmar dados via API autorizada Nuvemshop quando disponíveis; não inventar classificação fiscal nem emitir documento real. Validar fontes normativas antes da emissão.

## 11 — Visibilidade, frete e rodapé
- V01: Visível, Não listado, Oculto; persistência e efeito distinto na busca, vitrine, canais e acesso direto; sandbox permanece sem publicação; status de migração rascunho não deve ser alterado automaticamente.
- V02: toggle Frete grátis por produto, ligado ao motor de frete; Cancelar e Salvar/Produto salvo; ajuda Mais informações sobre produtos.

## 12 — Fluxos corporativos e comerciais
- Loja Sabedoria Africana, id sto_113e1dcedaca: loja própria, sem assinatura/limites comerciais, acesso integral sem transformar lojista em operador Master; autorização exclusiva do Master, auditoria; migração do cadastro existente sem recriar loja ou perder dados.
- Cadastro autônomo de lojistas comuns: gratuito, assistente de configuração, biblioteca de temas, provisionamento automático e dashboard, sem terminal. Sem ativação pública neste ambiente.
- Modelo de permissões e segregação de dados mantidos. IA, pagamentos e apps somente se conectores reais autorizados; custo zero nesta etapa.

## 13 — Critérios transversais de aceite
- Alterações reais e persistentes, erros visíveis, recarga consistente, acesso por loja, ações destrutivas confirmadas, logs, rollback e preservação dos dados.
- Usar V14 R01 como base visual; testes com dados sintéticos antes da aplicação privada; homologação do proprietário com os produtos reais. Nenhuma implantação pública.
- Verificar dados de origem não importados (preço promocional, marca, dimensões, fiscal, visibilidade, frete, fotos) a partir da fonte autorizada antes de preencher. Não reimportar catálogo nem usar dados inventados. O conjunto de requisitos não representa funcionalidade concluída.

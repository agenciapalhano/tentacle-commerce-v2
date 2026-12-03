# Matriz de testes (gerada)

Commit `535c9a8` · tests 198.

| resultado | teste |
|---|---|
| PASS | [APP-01] catalogo tem os 15 apps com manifesto, escopos e versao; sem fonte Q37 o app e negado ao lojista e liberado ao Master |
| PASS | [APP-02] planos: Essential recuperacao de carrinho; Plus avaliacoes e order bump; Business fidelidade/cashback/upsell/downsell (cumulativo) |
| PASS | [APP-03] ciclo de vida: instalar, config validada, desativar, reativar, atualizar (migra), rollback, remover, revogar (MFA); logs; isolamento |
| PASS | [APP-04] regras de carrinho no backend: desconto progressivo, compre junto, compre e ganhe, frete gratis; revogado/desativado nao executa |
| PASS | [APP-05] desconto progressivo exclusivo nao empilha com cupom; desconto total nunca passa do subtotal |
| PASS | [APP-06] cashback e pontos: creditados so com pedido pago, estornados proporcionalmente no reembolso, nunca negativos |
| PASS | [APP-07] avaliacoes: so compra verificada, uma por item, moderacao antes de publicar, texto sem HTML |
| PASS | [APP-08] avise-me e recuperacao de carrinho: exigem consentimento; mensagens ficam na fila (nao enviadas); uma vez por carrinho |
| PASS | [APP-09] upsell/downsell pos-compra: consentimento explicito, downsell so apos recusar upsell, resposta unica; aceite vira sessao com desconto |
| PASS | [APP-10] order bump via app: opt-in explicito, desconto, sugestoes/banners/cross-sell somente leitura sem item ja no carrinho |
| PASS | [BKL-01] backlog: 94 capacidades unicas do mapa, por familia, com estado valido |
| PASS | [BKL-02] honestidade do backlog: "parcial" so com arquivo real como evidencia; nada "funcional" sem homologacao; JSON versionado confere |
| PASS | [BLD-01] higienizacao remove script, handlers, urls perigosas e css ativo |
| PASS | [BLD-02] SEO: erros e avisos deterministicos |
| PASS | [BLD-03] construtor: salvar versao higienizada, ativar com MFA, rollback e isolamento entre organizacoes |
| PASS | [BLD-04] pagina do editor tem CSP propria e nao puxa nada de fora; GrapesJS e local e integro |
| PASS | [CEN-01] cofre: valor so cifrado, nunca devolvido, rotacao revoga a anterior, MFA e papel exigidos, auditado sem o valor |
| PASS | [CEN-02] sem chave-mestra o cofre recusa gravar (nada em claro, nada de chave improvisada) |
| PASS | [CEN-03] repositorios: so privados, so hospedeiros permitidos, sem credenciais na URL, isolados por organizacao |
| PASS | [CEN-04] integracoes: ativar e decisao critica (MFA), exige credencial pronta, idempotente, isolada; nao ha chamada externa |
| PASS | [CEN-05] organizacao: cada uma ve so a propria; renomear exige proprietario com MFA; criar so por operador |
| PASS | [CEN-06] OpenRouter resolve a chave do cofre da organizacao da tarefa; sem cofre cai no ambiente; nunca vaza |
| PASS | [CHK-01] dinheiro em centavos inteiros: arredondamento explicito e alocacao deterministica somam exatamente |
| PASS | [CHK-02] cliente nao dita preco: campo de preco e rejeitado e a cotacao recalcula do catalogo; cotacao e versionada e imutavel |
| PASS | [CHK-03] cupom: valido, invalido, expirado, minimo, esgotado; desconto rateado por linha soma exatamente |
| PASS | [CHK-04] cartao aprovado: pedido pago, estoque baixado uma vez, ledger, Idempotency-Key nao cobra duas vezes; PAN/CVV rejeitados |
| PASS | [CHK-05] ultima unidade: duas sessoes concorrentes - so uma reserva e uma cobra; reserva expira e libera |
| PASS | [CHK-06] preco ou frete mudam entre cotacao e confirmacao: exige nova confirmacao e nunca cobra valor diferente |
| PASS | [CHK-07] cartao recusado e 3DS: recusa volta a cotado sem pedido nem baixa; 3DS fica requires_action e navegador nao prova pagamento |
| PASS | [CHK-08] webhook: assinatura invalida recusada, replay deduplicado, fora de ordem ignorado, eventos nao alteram estado terminal |
| PASS | [CHK-09] timeout com efeito posterior: tentativa desconhecida bloqueia nova cobranca ate reconciliar; reconciliar captura ou libera |
| PASS | [CHK-10] Pix: pendente expira; pagamento tardio nao cria pedido sozinho (revisao); boleto pendente nao baixa estoque |
| PASS | [CHK-11] reembolso parcial e total: MFA, limite, idempotente, ledger liquido; pedido so vira refunded no total |
| PASS | [CHK-12] layouts Q38: campos obrigatorios nao saem; slots sem HTML; chaves de preco/credencial proibidas; plano gateia recursos |
| PASS | [CHK-13] layout: so versao aprovada vai ao ar (MFA); rollback; preview com 4 estados escapados; Order Bump so com opt-in explicito |
| PASS | [CHK-14] experimento A/B estavel por sujeito (Business+); matriz de compatibilidade nunca declara destino externo como testado |
| PASS | [COD-01] Q27 no backend: cada tipo de arquivo exige o plano minimo correto (matriz plano x arquivo) |
| PASS | [COD-02] Master: ambiente completo (todas as linguagens), mas validacao de seguranca continua valendo |
| PASS | [COD-03] validadores: CSS, HTML, JS (sintaxe sem executar), Liquid/Twig e JSON com linha e severidade |
| PASS | [COD-04] versionamento, comparacao, publicacao com MFA, rollback, previa isolada sem JS, caminhos e isolamento |
| PASS | [COD-05] diff de linhas (LCS) correto |
| PASS | [PRF-01] motor de performance: medicao antes/depois com ganho efetivo e problemas de acessibilidade detectados |
| PASS | [COM-01] lojas e catalogo: papeis, isolamento, SKU unico, variantes, produto reabre completo |
| PASS | [COM-02] importacao: resultado por linha, linha ruim nao derruba as outras, reimportar nao duplica nem zera estoque |
| PASS | [COM-03] estoque e pedidos: movimento idempotente, sem saldo negativo, pedido idempotente, preco congelado |
| PASS | [COM-04] pagamento sandbox: recusado nao confirma, aprovado baixa estoque UMA vez, evento repetido nao repete, sem estoque bloqueia, reembolso exige MFA e devolve estoque uma vez |
| PASS | [COM-05] tema: versoes, previa, ativar exige MFA, rollback, idempotente; rascunho de IA so entra com revisao humana |
| PASS | [DEP-01] configuracao de implantacao: reinicio, healthcheck, TLS, isolamento, sem privilegios, sem segredos (validacao ESTATICA) |
| PASS | [DEP-02] retencao de backups pelo CLI: remove so os mais antigos, so dentro da pasta de backups, e preserva o mais novo |
| PASS | [DEP-03] install.sh: recusa IP, ambiente invalido, env ausente e chave do cofre vazia; nunca chega ao Docker com entrada ruim |
| PASS | [DS-CORE-01] documentos: criar, editar por comandos, versionar, undo/redo, restaurar, conflito de revisao, itens bloqueados |
| PASS | [DS-CORE-02] validacao e seguranca: path/cor/texto invalidos, perfil viewer, outra organizacao, ativo inexistente, limites |
| PASS | [DS-ASSET-01] ativos: assinatura real do arquivo, hash, deduplicacao, licenca; sem direitos o export e recusado |
| PASS | [DS-BRAND-01] kit de marca: tokens versionados, restauracao, referencia $brand, token/fonte ausentes avisam, fonte exige licenca |
| PASS | [DS-02/03] Brand e Graphic: SVG valido (leitor XML independente), PNG com pixels corretos, PDF legivel (pdftotext), reabre editavel |
| PASS | [DS-04] UI/UX: artboards, componentes/variantes, contraste WCAG calculado, handoff de tokens |
| PASS | [DS-05] Image: operacoes locais nao destrutivas, antes/depois, undo, origem enviada, falhas claras, sem IA |
| PASS | [DS-06] Web Design: pagina saneada (sem script/evento/formulario), breakpoint em CSS, reabre e exporta HTML |
| PASS | [DS-07] Video: timeline sem sobreposicao, EDL, SRT/VTT, render real com ffmpeg verificado por ffprobe, bloqueio honesto, retomada |
| PASS | [DS-08] Motion: keyframes e easing, SVG animado valido, render por quadros com cancelamento e retomada, determinismo |
| PASS | [DS-09] 3D: cena de primitivas exporta glTF 2.0 consistente (limites de acessores e indices verificados) |
| PASS | [DS-10] Audio: mixagem multitrack com fades, WAV lido por leitor independente (python wave), picos, silencio e mudo |
| PASS | [DS-11] Social: formatos e areas seguras, variantes por formato, SVG por formato, texto na zona perigosa e sinalizado |
| PASS | [DS-12] Presentation: slides, HTML autonomo, PDF com uma pagina por slide (pdftotext), notas fora do slide |
| PASS | [DS-13] Campaign: briefing, pecas multicanal ligadas a documentos, revisao; nenhum disparo ou publicacao existe |
| PASS | [DS-14] Template: slots tipados, instancia independente (editar o modelo nao altera a peca), slot inexistente recusado, direitos registrados |
| PASS | [DS-15] Prototype: telas e links validados, alcancabilidade, HTML navegavel sem JavaScript, rotulado como simulacao |
| PASS | [DS-01] Factory: briefing -> roteamento ao editor -> revisao -> encaminhamento a outro estudio sem duplicar marca/briefing -> entrega |
| PASS | [DS-REV-01] revisao: comentario aberto bloqueia aprovacao, aprovacao exige MFA e papel, edicao depois da aprovacao volta a rascunho, IA indisponivel |
| PASS | [DS-12b] PPTX editavel: pacote OOXML valido, texto/formas/tabela/imagem NATIVOS (nao rasterizados), LibreOffice abre e converte, notas declaradas como limite |
| PASS | [DS-09b] 3D: export GLB binario valido (cabecalho, chunks JSON/BIN, acessores dentro do buffer) e coerente com o glTF |
| PASS | [ENT-01] exatamente seis planos e limites literais da R02 (Q31-Q34, Q22/23) |
| PASS | [ENT-02] plano aplicado no backend: cota de produtos, plano muda so com MFA do dono, Master sem limite comercial |
| PASS | [ENT-03] Q27 cumulativo no construtor: Free so textos, Essential estrutura, Plus CSS, Business HTML; Master tudo |
| PASS | [INT-01] ficha do fornecedor: contrato, autenticacao, parametros, logo pendente por direitos, limites honestos; desconhecido = 404 |
| PASS | [INT-02] configurar: RBAC, validacao de parametros, HTTPS obrigatorio, hosts privados bloqueados (SSRF), parametros desconhecidos rejeitados |
| PASS | [INT-03] teste de conexao: usa o cofre, nunca vaza segredo, fixture => "testado" (nao conectado), falha de auth, logs redigidos |
| PASS | [INT-04] falhas: circuit breaker abre apos 3 falhas transitorias, bloqueia chamadas, reset manual restaura; ativar e bloqueado enquanto aberto |
| PASS | [INT-05] OAuth2 com PKCE: URL com S256+state, troca de codigo verificada pelo servidor, state de uso unico/expira, token vai ao cofre, nunca a resposta |
| PASS | [INT-06] vinculo por loja/projeto, ativacao com MFA, desativacao independente, revogacao (credencial apagada, estado revogado, teste bloqueado) e monitoramento |
| PASS | [LIB-01] Section Library: >=55 componentes, todos com versao, categoria, schema e render sem erro; propriedades invalidas rejeitadas |
| PASS | [LIB-02] depoimentos e selos so aparecem com verificacao/comprovacao; XSS escapado; formularios sao estrutura nao interativa |
| PASS | [PDP-01] salvar/ativar/rollback por escopo; precedencia produto > categoria > padrao; MFA para ativar; RBAC; isolamento |
| PASS | [PDP-02] pagina usa dados REAIS: variantes, estoque, frete por CEP, JSON-LD com disponibilidade, SEO, avaliacoes aprovadas e recomendacoes da categoria |
| PASS | [PDP-03] permissoes por plano: Free so escolhe layout (visual.basic); secoes proprias exigem Essential+; JSON-LD pode ser desligado; configuracao malformada rejeitada |
| PASS | [MOB-01] Mobile Studio: configuracao versionada/ativada/revertida; aplica-se ao mesmo motor (ordem, visibilidade, galeria, CTA fixo, modelo de checkout) |
| PASS | [MOB-02] tema completo em mobile: ordem por dispositivo, visibilidade, breakpoint e escala tipografica no CSS |
| PASS | [SEC-26] OpenRouter: chamada so a modelo gratuito verificado; sem lista de fallback; tokens mapeados; JSON em cerca normalizado |
| PASS | [SEC-26] sem fallback pago: modelo pago/ausente do catalogo e recusado ANTES da chamada de chat |
| PASS | [SEC-26] erros do provedor: 402 bloqueia sem retry, 429/5xx sao falha do provedor, custo reportado trava o adaptador, chave nunca vaza |
| PASS | [SEC-26] abort e tempo limite interrompem a chamada em andamento |
| PASS | [SEC-26] integracao com o motor: provedor real exige autorizacao explicita do operador; autorizado, o fluxo usa o adaptador e contabiliza |
| PASS | [REG-01] registro de projetos: tipos distintos, papeis, isolamento entre organizacoes e nome unico |
| PASS | [REG-02] promocao: ambientes independentes, idempotente por operacao e por (projeto, ambiente, versao); staging exige MFA |
| PASS | [REG-03] dados reais ficam bloqueados na promocao ate a homologacao (nao ha como contornar pela API) |
| PASS | [REG-04] visao geral e equipe: indicadores calculados dos registros; "configurado" nunca e apresentado como operacional |
| PASS | [RUN-01] release: imutavel, validada (caminhos, tamanho, entrada), isolada por organizacao |
| PASS | [RUN-02] sandbox executavel: so inicia promovido, com release e papel; saude conferida; para; staging exige MFA |
| PASS | [RUN-03] contencao: o app nao escreve fora da pasta de dados, nao le fora da release, nao cria processos |
| PASS | [RUN-04] app que nao fica saudavel e recusado e marcado como falho; logs ficam visiveis; reconciliacao apos reinicio |
| PASS | [RUN-05] rollback: volta ao release anterior, reinicia e registra; versao nova no ambiente deixa a instancia desatualizada |
| PASS | [SEC-07] anexo com instrucao maliciosa: a ferramenta recusa, o evento e auditado, o operador interrompe o job |
| PASS | [SEC-12] suspender o agente interrompe a chamada EM ANDAMENTO, nao consome tentativa e so retoma por decisao do operador |
| PASS | [SEC-12] suspender a ORGANIZACAO bloqueia todos os jobs; suspensao e retomada exigem MFA e ficam auditadas |
| PASS | [SEC-13] cancelar interrompe a chamada em andamento (abort), impede novas etapas e preserva o historico |
| PASS | [SEC-20] teto por organizacao/projeto no servidor: a chamada cara e bloqueada ANTES do provedor |
| PASS | [SEC-20] concorrencia limitada por organizacao no servidor |
| PASS | [SEC-21] repeticao e retomada nao duplicam acao, artefato nem consumo |
| PASS | [SEC-21] queda APOS a chamada ao modelo: consumo contado uma vez (estimado), retomada sem efeito duplicado |
| PASS | [SEC-06] contencao do agente: ferramentas fora do escopo, outra organizacao e projeto sem grant sao negados e auditados |
| PASS | [SEC-08] TOTP: vetor oficial RFC 6238, janela de tolerancia e bloqueio de reuso |
| PASS | [SEC-08] administracao exige papel owner E MFA recente; sem MFA a API recusa com codigo proprio |
| PASS | [SEC-09] aprovar a ENTREGA (promocao de ambiente) exige MFA recente; a proposta nao |
| PASS | [SEC-10] revogar a sessao vale na PROXIMA requisicao, mesmo com a interface exibindo dados antigos |
| PASS | [SEC-11] revogar usuario encerra todas as sessoes e links e preserva o historico |
| PASS | [SEC-14] sessao expira por inatividade e por duracao total; token nunca e gravado em claro |
| PASS | [SEC-25] login: erro uniforme (sem enumeracao), limite de tentativas e auditoria |
| PASS | [SEC-22][SEC-23] backup verificavel -> restauracao isolada preserva dados/permissoes/estado; NAO reativa revogacoes nem reinicia jobs sem reconciliacao |
| PASS | [SEC-22] backup adulterado ou destino nao vazio sao recusados antes de qualquer escrita |
| PASS | [SEC-03][SEC-04] matriz papel x acao x recurso com duas organizacoes sinteticas (rejeicao no servidor, dados preservados) |
| PASS | [SEC-04] organizacoes isoladas: listas, auditoria e links so veem o proprio escopo |
| PASS | [SEC-04] links temporarios: so com autorizacao vigente, TTL curto, revalidados e revogaveis; resposta como anexo |
| PASS | [SEC-15] cabecalhos em TODAS as respostas (inclusive erros); HSTS so em HTTPS; CORS por origem permitida, nunca curinga |
| PASS | [SEC-16] erros publicos: mensagem curta + ID de ocorrencia, sem stack, caminho, token, prompt ou objeto bruto |
| PASS | [SEC-07] anexos: tipo, tamanho, conteudo e nome validados no servidor; sao DADOS dentro do envelope nao confiavel |
| PASS | [SEC-01][SEC-02] artefato entregue ao navegador: sem prompts mestres, sem segredos, sem source maps, sem rotas de arquivo extras |
| PASS | [SEC-14] cliente: sem innerHTML/scripts inline; rascunho minimo, vinculado a conta, expira e e limpo na saida/troca/401 |
| PASS | [SEC-24] auditoria e alertas: quem iniciou/autorizou/bloqueou/revogou; sequencia de negacoes e falhas de MFA geram alerta |
| PASS | [SEC-17] manifesto de build: hashes dos ativos publicos reproduziveis e identificador de build |
| PASS | [SEC-17] dependencias fixadas: lockfile presente, sem dependencias externas, sem scripts de instalacao, sem recursos externos no HTML |
| PASS | [SEC-19] Sandbox, Testing e Staging tem configuracao separada; segredos so por NOME de variavel; producao nao existe |
| PASS | [SEC-18] varredura de segredos: arvore + historico git sem indicios; o detector funciona e NUNCA imprime o valor |
| PASS | [TEAM-01] os 8 profissionais do Documento 19 estao configurados: formacao permanente separada do pacote do projeto |
| PASS | [TEAM-02] menor privilegio por papel: ferramentas e caminhos gravaveis |
| PASS | [TEAM-03] cadeia completa: 11 tarefas, passagem de 12 campos validada, memoria, autores e revisores independentes, destino so no ambiente escolhido |
| PASS | [TEAM-04] laco de correcao: Seguranca reprova, o Supervisor devolve ao responsavel, retrabalho passa e a decisao e registrada |
| PASS | [TEAM-05] correcoes limitadas: defeito que persiste escala ao proprietario e NADA e entregue |
| PASS | [TEAM-06] contencao por papel: escrita fora do caminho, segredo na saida, skill nao selecionada, plano incompleto e passagem incoerente sao barrados |
| PASS | [TEAM-07] revisor negligente (carimbo) nao prevalece sobre as evidencias na equipe |
| PASS | [TEAM-08] memoria de trabalho persistente e isolada por projeto: nao vaza preferencias entre projetos |
| PASS | [TEAM-09] retomada apos queda no meio da equipe: sem commit duplicado nem tarefa repetida |
| PASS | [TEAM-10] o fluxo da equipe respeita os gates: sem aprovacao humana (MFA) nada e entregue; agente nao aprova |
| PASS | [TST-01] casos e matriz: papeis, isolamento, estado por ambiente e resumo calculado |
| PASS | [TST-02] execucoes: pass exige evidencia, idempotentes, historico append-only, nao vazam entre ambientes |
| PASS | [TST-03] resultado so vale para a versao em que foi obtido: promover versao nova torna o resultado DESATUALIZADO |
| PASS | [TST-04] importacao de saida TAP real do node:test: cria casos, registra como automatizado, idempotente por lote, ignora skip e subtestes |
| PASS | [ANA-01] analisador: estrutura, tipografia, paleta, responsividade, comercio, acessibilidade e tecnologia observavel |
| PASS | [ANA-02] API do analisador: exige origem e base de direitos, registra evidencias/limites, nao copia material de terceiros, isola organizacoes |
| PASS | [GEN-01] gerador manual: tema valido e editavel, versoes, paleta com contraste corrigido, referencias so contribuem a ordem de secoes, IA bloqueada sem chave e nunca apresentada como IA |
| PASS | [CNV-01] conversor Liquid: pacote ZIP licenciado -> tema Tentacle parcial com diagnosticos honestos; quarentena sem licenca bloqueia; rejeitado nunca converte |
| PASS | [FAM-01] familias premium autorais: 4 segmentos, composicoes distintas (nao so cores), contraste AA, 8 paginas, preview renderiza em desktop e mobile, aprovacao estetica pendente |
| PASS | [THM-01] schema canonico: valida, rejeita props/rotas/cores invalidas e nao aceita codigo executavel |
| PASS | [THM-02] catalogo: 75 referencias R05, classes A/B/C, reprovados fora da biblioteca ativa, adaptadores honestos |
| PASS | [THM-03] compatibilidade e conversao: relatorio por pagina; so o alvo tentacle gera arquivo; destinos externos nao fingem conversao |
| PASS | [THM-04] API: criar tema, previa, aprovacao visual so do dono com MFA, instancia por loja sem tocar o original, conversao registrada, isolamento |
| PASS | [ZIP-01] pacote valido: hash, plataforma, licenca declarada; nenhum adaptador disponivel |
| PASS | [ZIP-02] traversal, caminho absoluto, barra invertida, symlink, criptografado, executavel e duplicata sao rejeitados |
| PASS | [ZIP-03] ZIP-bomb por razao de compressao, entradas demais e arquivo truncado |
| PASS | [ZIP-04] sem licenca: quarentena; PHP e tipos desconhecidos so geram aviso e nunca executam |
| PASS | [ZIP-05] API: importar, repetir (idempotente por hash), RBAC, resolver licenca com MFA, rejeitado nao sai de rejeitado |
| PASS | [AI-01] /api/ai/status: sem chave => indisponivel, sem vazar segredo, sem fallback pago |
| PASS | [REC-01] worker em processo separado: kill -9 no meio de uma chamada; outro processo retoma; nada se perde nem duplica |
| PASS | [REC-02] /healthz responde sem detalhes internos e sem autenticacao (para o healthcheck do contêiner) |

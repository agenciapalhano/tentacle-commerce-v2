# Motor de temas, biblioteca e editor — documentação tecnológica

Status: **implementado e testado localmente (fixture/privado); NÃO homologado; nada publicado.** Q50 NO-GO comercial mantido.

## 1. Investigação da tecnologia de referência (Nuvorafy) — o que é confirmado e o que não é

| Tema investigado | Situação | Evidência / limite |
|---|---|---|
| Quatro famílias (Padrão, Essência, Rise, Mono) e 20 demonstrações comerciais | **Identificadas** como estrutura funcional/visual de referência | Inventário Tecnológico da pasta oficial. Usadas só como rótulos de referência. |
| Linguagem dos templates | **Hipótese** (Liquid) | Evidência **indireta** (E-LIQ-01: registros HTML de terceiros). Não há acesso ao código-fonte proprietário. |
| Motor Liquid, biblioteca e versão | **Não verificável** | Não é possível afirmar LiquidJS ou outra. Não se alega que LiquidJS seja o motor original. |
| Renderizador TypeScript / SSR | **Hipótese** | Referência `liquid-renderer/src/paginas.ts` tratada como pista **indireta**; o arquivo não foi recuperado, então nada sobre seu conteúdo é afirmado. |
| Estrutura de arquivos, JSON de configuração, formato de pacote | **Não confirmados** | Formato proprietário não recuperável. |
| Compatibilidade com Shopify | **Não confirmada** | Os termos da plataforma de referência restringem raspagem e engenharia reversa; não foi feita extração. |
| Editor nativo (seções, blocos, preview, rascunho, publicação) | **Funcionalidades observadas na documentação**; implementação interna desconhecida | Reproduzidas por **implementação própria** a partir dos requisitos observados. |

Conclusão: nenhuma hipótese é apresentada como tecnologia confirmada. Onde a informação proprietária não pôde ser recuperada, foi proposta e implementada uma solução **própria e compatível com os requisitos observados**. Nenhum ativo, código ou tema proprietário foi importado.

## 2. Implementação própria

### 2.1 Motor `src/liquid.js` (subconjunto Liquid, zero dependências)
- Sintaxe `{{ }}`, `{% %}` e controle de espaço (`-`). Tags: `if/elsif/else/unless`, `case/when`, `for` (limit/offset/reversed/forloop/else), `assign`, `capture`, `comment`, `raw`, `break/continue`, `render/include`, `section`, `increment/decrement`, `schema`.
- ~40 filtros (inclui `money` em centavos BRL, `json` seguro, `handleize`, `date`).
- **Segurança:** escape HTML automático; o filtro `raw` só deixa passar valores `Safe`; acesso a propriedades bloqueia protótipos; limites de 400 mil passos, 2 MB de saída, profundidade 12 e laços de 5 mil iterações. Sem acesso a arquivos, rede ou `eval`.
- **Compatibilidade com Shopify limitada a este subconjunto**; não é o motor original da Nuvorafy.

### 2.2 Pacote de tema = mapa `caminho → conteúdo`
`layout/theme.liquid`, `sections/*.liquid` (com `{% schema %}`), `snippets/*.liquid`, `templates/{index,product,collection,page}.json`, `config/groups.json` (anúncio, cabeçalho, rodapé), `config/settings_schema.json`, `config/settings_data.json`, `assets/theme.css`, `theme.json`.
Limites: 200 KB por arquivo, 900 KB por pacote, 15 temas instalados por loja. Tipos de configuração: text, textarea, color (#hex), checkbox, range, select, font_picker (somente pilhas de fontes do sistema), url (https, `/`, `#`, `mailto`), image_url (somente https).

### 2.3 Biblioteca inicial (`src/themes-lib`)
4 famílias × 5 variações = 20 pacotes (`padrao`, `essencia`, `rise`, `mono`). Paletas, textos e CSS são próprios; sem ativos externos. 12 seções reutilizáveis (cabeçalho, barra de anúncio, hero, produtos em destaque, lista de coleções, texto rico, selos de confiança, FAQ, produto, coleção, página, rodapé). Expansão futura: basta adicionar pacote/seções ao registro `FAMILIES`/`PRESETS`.

### 2.4 SSR da vitrine
`src/mod/themeengine.js` renderiza as quatro rotas públicas (home, produto, coleção, página) com os dados comerciais (produtos, variantes, estoque, SEO). Emite JSON-LD (WebSite, Product, BreadcrumbList), canonical, meta title/description e `robots noindex` em ambiente privado. Sem tema ativo, a vitrine usa o layout legado (nada foi removido).

### 2.5 Editor e fluxo de versões
API `/api/stores/:sid/theme-engine/*` e interface em **Temas** (`src/web/loja-ext.js`, sem redesenho do painel):
biblioteca e instalação; tema ativo × em preparação; edição por seções (adicionar, remover, reordenar, blocos); configurações globais (cores, fontes, imagens); cabeçalho/rodapé; prévia desktop (1280) e mobile (390) por **token temporário de 10 min**, noindex, não publicada; rascunho → salva → aprovada → publicada → arquivada; comparação por campo; restauração (cria novo rascunho); reversão para a versão anterior.
Regras: aprovação por usuário diferente de quem editou; publicação exige versão aprovada + confirmação explícita; edição de código (CSS/HTML) depende do plano; tudo auditado; isolamento por loja/organização (acesso cruzado = 404, sem permissão = 403).

### 2.6 Kraken KRA-07
Ferramentas `theme.list`, `theme.get_structure`, `theme.preview_url`, `theme.update_section` (somente rascunho, proposta + confirmação, idempotente, reversível por restauração) e `theme.publish` (**bloqueada**: publicação segue o fluxo humano). Sem modelo de IA autorizado o chat permanece indisponível, sem resposta simulada.

## 3. Evidências
`test/themeengine.test.js` (THM-04, THM-05, THM-06, KRA-07, MIG-01) e `scripts/browser-themes-check.mjs` (Chromium, 32 verificações novas do bloco 5, evidência em `docs/commerce-v01/evidencias/bloco5/`).

## 4. Pendências honestas
- Fidelidade pixel-a-pixel às demos da Nuvorafy não é afirmada (variações são interpretações próprias).
- ~~Painel Master da biblioteca (ADM-08)~~ **concluído** (TML-01: ativar/desativar, plano mínimo, destaque; motivo + MFA).
- Subconjunto Liquid documentado com precisão em `LIQUID-SUBSET.md`; incompatibilidades com Shopify listadas (compatibilidade integral **não** afirmada).
- Importação/exportação de pacote `.zip` de tema (formato próprio, sem compatibilidade comprovada com outro).
- Homologação visual por revisão humana do proprietário.

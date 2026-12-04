# Subconjunto Liquid implementado — referência precisa e limitações

Status: motor **próprio** (`src/liquid.js`, zero dependências), testado localmente; **NÃO** é o motor original da Nuvorafy e **NÃO** é LiquidJS. **Compatibilidade com Shopify: parcial e não comprovada.** Temas escritos para Shopify **não funcionam sem adaptação**. Tudo abaixo foi verificado por execução (sondagem em 04/12/2026); o que não está listado **não existe**.

## 1. Sintaxe
- Saída `{{ expr | filtro: arg, arg }}`; tags `{% tag %}`; controle de espaço `{{-`, `-}}`, `{%-`, `-%}`; literais string (aspas simples/duplas), número, `true`/`false`/`nil`/`empty`; acesso `a.b`, `a["b"]`, `a[0]`.
- Escape HTML **automático** em toda saída; só valores marcados como `Safe` (ex.: filtro `json`, saídas de seção/snippet) não são escapados. O filtro `raw` **não** desativa o escape de texto comum.

## 2. Tags (lista fechada)
| Tag | Observações |
|---|---|
| `if / elsif / else / endif`, `unless / endunless` | Operadores `==`, `!=`, `<>`, `<`, `>`, `<=`, `>=`, `contains` (string e array); `and` / `or` avaliados **da esquerda para a direita** (a Shopify avalia da direita para a esquerda — **incompatibilidade**); sem parênteses. `empty` suportado. |
| `case / when / else` | `when` com vários valores (`,` ou `or`). |
| `for / else / endfor` | Opções `limit`, `offset`, `reversed`; `forloop.{index,index0,first,last,length,rindex}`; `break`, `continue`. Sem `forloop.parentloop`, sem `rindex0`, sem faixas `(1..5)`. Máx. 5 000 iterações por laço. |
| `assign`, `capture / endcapture` | Variáveis locais ao render. |
| `comment / endcomment`, `raw / endraw` | |
| `increment`, `decrement` | |
| `render "snippet", chave: valor`, `include "snippet"` | Snippet do pacote do tema (`snippets/<nome>.liquid`); profundidade máx. 12. `include` herda escopo; `render` recebe só os argumentos passados. |
| `section "nome"` | Renderiza `sections/<nome>.liquid` com suas configurações. |
| `schema / endschema` | Metadado JSON lido à parte (nome, `settings`, `blocks`, `max_blocks`, `presets`); não renderiza. |

**Não implementadas (erro "tag desconhecida", verificado):** `cycle`, `tablerow`, `paginate`, `form`, `liquid`, `style`, `javascript`, `stylesheet`, `ifchanged`, `layout`, `sections` (grupos), `content_for`, `echo`, `theme`.

## 3. Filtros (lista fechada, 37)
Texto: `escape`, `raw`, `upcase`, `downcase`, `capitalize`, `strip`, `lstrip`, `rstrip`, `strip_html`, `newline_to_br`, `truncate`, `truncatewords`, `replace`, `remove`, `append`, `prepend`, `url_encode`, `handleize`.
Lista: `join`, `split`, `first`, `last`, `reverse`, `uniq`, `sort`, `map`, `where`, `size`, `default`.
Número: `plus`, `minus`, `times`, `divided_by`, `modulo`, `round`, `floor`, `ceil`, `abs`.
Específicos do Tentacle: `money` (centavos → `R$ 1.234,56`), `json` (JSON seguro para HTML), `date` (formatos `%d %m %Y %H %M %S` etc.).
**Ausentes (verificado):** `asset_url`, `img_url`/`image_url`, `t` (tradução), `concat`, `compact`, `slice`, `sum`, `at_least`, `at_most`, `strip_newlines`, `escape_once`, `stylesheet_tag`, `script_tag`, `link_to`, `money_with_currency` e demais filtros Shopify. Um filtro desconhecido gera erro de template, nunca é ignorado.

## 4. Objetos disponíveis aos templates (SSR da vitrine)
`shop` (`name`, `description`, `language`, `url`, `currency`), `products`, `collections`, `pages`, `linklists.main` / `linklists.footer`, `settings` (configurações globais do tema), `template`, `request.path`, `section` / `block` (configurações da seção e blocos), e no layout: `page_title`, `page_description`, `canonical_url`, `robots`, `content_for_layout`. Objetos por rota: `product` (variantes, estoque, SEO), `collection`, `page`. **Não existem:** `cart` (a vitrine não possui carrinho com Liquid; o fluxo carrinho/checkout é via API), `customer`, `routes`, `localization`, `request.design_mode`, `canonical_url` de variantes, `metafields`.

## 5. Estrutura do pacote
`layout/theme.liquid`, `sections/*.liquid` (com `{% schema %}`), `snippets/*.liquid`, `templates/{index,product,collection,page}.json`, `config/{groups,settings_schema,settings_data}.json`, `assets/theme.css`, `theme.json`. **Sem** `templates/*.liquid` (só JSON), **sem** `locales/`, **sem** `templates/customers/*`, **sem** `templates/cart` / `search`, **sem** arquivos de imagem/JS binários (assets de texto até 200 KB).

## 6. Segurança e limites
Sem acesso a arquivos, rede, `eval` ou protótipos (`__proto__`, `constructor`, `prototype` bloqueados); 400 000 passos, 2 MB de saída, profundidade 12, 5 000 iterações por laço, 200 KB por arquivo, 900 KB por pacote. Erros viram `TEMPLATE_ERROR` (400) no editor/prévia e **nunca** quebram a vitrine publicada (cai no layout legado).

## 7. Incompatibilidades com Shopify (resumo)
1. Tags e filtros ausentes (seções 2 e 3) — a maioria dos temas Shopify usa `paginate`, `form`, `cycle`, `asset_url`, `img_url`, `t`.
2. Precedência de `and`/`or` diferente.
3. Sem `cart`, `customer`, `routes`, `metafields`, internacionalização.
4. `templates/*.json` em formato próprio (seções + `order`), não garantidamente idêntico ao Online Store 2.0.
5. `money` fixo em BRL.
6. Sem `{% schema %}` completo de Shopify (tipos de campo limitados: text, textarea, color, checkbox, range, select, font_picker de pilhas do sistema, url, image_url somente https).
**Conclusão:** o motor executa os 20 temas próprios do Tentacle. Importar temas de terceiros exigirá conversão manual e **não está prometido**.

## 8. Evidências
`test/themeengine.test.js` (THM-04/05/06, KRA-07, MIG-01), `test/themelab.test.js`, `scripts/browser-themes-check.mjs`. Esta lista foi conferida contra `FILTERS` e o `switch` de tags em `src/liquid.js`.

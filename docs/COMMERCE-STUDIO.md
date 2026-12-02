# Commerce Studio Master — estado de implementação (02/12/2026)

Fontes confrontadas: R02, R03, R04, R05 (lidas do Drive). Não lidos nesta rodada: Masterbook, Integration Center (AD02), Arquitetura das centrais (AD03), Q01–Q50, Especificação operacional dos painéis, Caderno de menus. Código histórico (studio-v51.js, liquid-engine-subset.js etc.): **não localizado/ não recuperado** (as pastas C28 listadas na R03 não foram acessadas; o repositório privado Commerce/TDC não está nesta sessão).

Q50 permanece NO-GO comercial. Nada foi publicado, comprado, conectado a terceiros ou cobrado.

## Implementado e testado (código + testes + Chromium)
| Capacidade | Onde | Prova |
|---|---|---|
| Planos no backend (6 exatos, limites R02 Q31–Q34/Q22/Q23/Q36, Master sem plano) | `src/entitlements.js`, `src/commerce.js` | `test/entitlements.test.js` ENT-01..03 |
| Capacidades pendentes de decisão (Q27: edição visual completa, CSS, HTML/JS, componentes) **negadas ao lojista** | `entitlements.js` | ENT-01/03 |
| Editor visual GrapesJS 0.23.9 local, isolado (CSP própria, sem rede, sem telemetria), arrastar blocos, SEO, versões, ativar com MFA, rollback | `src/builder.js`, `src/web/builder.*`, `vendor/grapesjs` | BLD-01..04; Chromium: arrastar bloco, salvar, ativar |
| Higienização servidor (allowlist HTML/CSS, URLs) | `builder.js` | BLD-01 |
| Schema canônico de tema, 15 componentes registrados, validação, renderização segura, visibilidade desktop/mobile | `src/theme-schema.js` | THM-01 |
| Biblioteca: 75 referências R05, 10 fontes/starters A/B/C da R03 com licença e restrições, 2 temas reprovados fora da lista ativa | `catalog/themes-catalog.json` | THM-02 |
| Matriz de adaptadores (9 plataformas, estados da R03) | `catalog/adapters.json` | THM-02 |
| Compatibilidade (7 classes) e conversor: **só o alvo Tentacle gera arquivo**; demais geram relatório | `src/themes.js` | THM-03/04; Chromium |
| Instância por cliente (cópia independente com marca) e aprovação visual separada da técnica (MFA) | `themes.js` | THM-04 |
| Catálogo de integrações (98 provedores, 13 categorias), estado real: nenhum "conectado" | `catalog/integrations.json`, `center.js` | Chromium |
| Interface: abertura estilo conversa, menu próprio, projetos, editor, temas, integrações | `src/web/studio.js` | Chromium (15 jornadas do estúdio) |

## NÃO implementado (honesto)
Editor de código (Monaco), terminal, Puck, Checkout Studio, Product Page Studio, Mobile Experience Studio, Commerce App Store e os 15 apps, Theme Reference Analyzer (Playwright/Cheerio), Theme Generator AI (depende da chave OpenRouter, ainda 401), Brand Engine além da instância simples, Performance Engine, conectores reais de qualquer plataforma/PSP/frete/ERP (exigem conta de teste), adaptadores Liquid/Twig/Stencil de verdade, regressão visual, famílias de temas premium (exigem moodboard e aprovação visual do proprietário, R04), importação de ZIP de temas, Integration Center completo (página Configurar com OAuth, gerenciador de chaves).

## Decisões que dependem do proprietário
1. Mapa Q27 (o que cada plano pode editar: CSS/HTML/JS/componentes/API) — hoje tudo negado ao lojista.
2. Conceitos e aprovação visual das famílias de temas (R04).
3. Contas de teste de Nuvemshop/Shopify/PSP para conectores.
4. Acesso às pastas C28 / repositório histórico para recuperar o código existente.

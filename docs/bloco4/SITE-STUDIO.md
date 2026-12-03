# Site Studio (TDC-CAP-09-01)

`src/sitestudio.js`: biblioteca de seções (placeholders `{{x}}` protegidos do sanitizador), sites de até 30 páginas (index obrigatório), renderização estática (`site.css`, `robots.txt`, `sitemap.xml`, `server.mjs`), auditoria (SEO via builder, links quebrados, títulos duplicados), plano de domínio e publicação em ambiente de teste do TDC (release `site-<sha12>` imutável → promoção → execução contida; exige `build.publish` com MFA).
**Limites honestos**: sugestão de SEO por IA cai para regra determinística sem provedor (a resposta indica a origem); domínio não é verificado externamente; publicação externa continua bloqueada (Q50 NO-GO).
Rotas: `/api/b4/site/*`. Teste: B4-03; navegador: 35/35 em `scripts/browser-b4-check.mjs`.

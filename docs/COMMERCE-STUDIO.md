# Commerce Studio / Checkout Studio / Design Studio — estado (03/12/2026)

Base: commits 5e4885b, 0c609a0 e posteriores preservados (GrapesJS, 6 planos, isolamento, permissões, ZIP/quarentena, versionamento/rollback). Q50 permanece **NO-GO comercial**. Nada foi publicado, comprado, cobrado ou conectado a terceiros. "PASS" significa teste automatizado em ambiente sintético local; **não** significa homologação com parceiro, PSP ou servidor real.

Prova: `docs/MATRIZ-REQUISITOS.md` (gerada por `scripts/requirements-matrix.mjs` a partir da execução real da suíte), `docs/MATRIZ-TESTES.md`, `docs/REGISTRO-VERSOES.md`, `docs/INVENTARIOS.md`, `docs/BLOQUEIOS.md`, `docs/DESIGN-STUDIO.md`.

## Implementado e testado (resumo; detalhe na matriz)
- Planos/Q27 no backend (6 planos, cumulativo, Master sem limite comercial mas com validações de segurança).
- Editor visual GrapesJS isolado; Section Library (58 componentes versionados); Product Page Studio e Mobile Studio (versionados, MFA, rollback, dados reais); Editor de código (Q27 no backend, JS só compilado, preview sem JS).
- Theme Reference Analyzer (HTML fornecido + base de direitos; sem rede), Theme Generator **manual (não-IA)**, Theme Converter (Liquid/HTML parcial; Twig/Stencil inventário), importação ZIP com quarentena.
- Performance Engine (antes/depois), Compatibility Engine (7 classes), instância por cliente com marca.
- Biblioteca de 4 famílias premium autorais (`src/families.js`; criadas como *proposta*; aprovação estética é do proprietário).
- Checkout Studio: motor em centavos, cotação versionada, reserva com TTL, idempotência, webhook assinado, reconciliação, reembolso/ledger, layouts Q38, A/B.
- 15 apps da Commerce App Store com ciclo de vida e regras executadas no backend.
- Integration Center (contrato HTTP genérico, OAuth2 PKCE, guarda SSRF, circuit breaker, vínculo, revogação). Fixture local nunca vira "conectado".
- Design Studio: 15 ambientes com motores reais, PPTX editável, 3D Three.js/glTF/GLB.

## Não implementado / BLOCKED
Ver `docs/BLOQUEIOS.md`. Principais: chave OpenRouter válida (401 → IA = AI_UNAVAILABLE), contas de teste de plataformas/PSP, Monaco, adaptadores Twig/Stencil, ferramentas externas citadas no Design Studio, código histórico (C28) não recuperado nesta sessão.

## Decisões do proprietário
1. Mapa Q27 final; 2. Q37 planos mínimos dos apps; 3. Aprovação estética das famílias; 4. Liberação de campos de formulário (DS-06); 5. Contas de teste/chave OpenRouter; 6. Acesso às pastas C28 do Drive.

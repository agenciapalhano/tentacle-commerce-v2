# TDC Sala de Trabalho — incremento isolado do piloto (PRIVADO)

> **Este NÃO é o repositório oficial do Tentacle Development Center.** O repositório executável do TDC
> não estava acessível quando este incremento foi construído (workspace vazio, sem GitHub vinculado, sem
> pacote de código no Drive). Aqui há apenas um incremento isolado, com contrato, persistência e evidência,
> pronto para ser acoplado ao repositório oficial. O "Painel Geral" usado no teste é um **esqueleto sintético**
> (`fixtures/target-skeleton`). Não publicar, não fazer deploy, não usar dados reais.

## Segurança e homologação privada
Ver `docs/MATRIZ-SEGURANCA.md` (gerada dos resultados reais), `docs/CONTRATO-PUBLICO.md` e `docs/MODELO-DE-AMEACAS.md`.
```
npm test                                   # 66 testes: [SEC-nn] + pipeline (adaptador SIMULADO)
node scripts/mutation-check.mjs            # 44 mutacoes: cada controle quebrado deve deixar a suite vermelha (ONLY=texto filtra)
NODE_PATH=$(npm root -g) node scripts/browser-security-check.mjs   # Chromium real
node scripts/scan-secrets.mjs .            # segredos: arvore + historico (nunca imprime valores)
node scripts/security-matrix.mjs           # regenera a matriz
node src/cli.js user:add --id ana --roles owner --projects PRJ-LOCAL   # senha + segredo TOTP exibidos uma vez
node src/cli.js backup [dir]  |  node src/cli.js restore <backup> <destino-vazio>
```

## O que faz
Briefing por texto → estado estratégico (fatos, requisitos, restrições, decisões, pendências, critérios) →
7 tarefas com responsáveis: Requisitos (Analista) → Proposta (Arquiteto) → **gate humano** → Implementação
(Implementador, checkout git isolado) → Revisão independente (QA, clone limpo) → **gate humano** → Entrega ao
ambiente escolhido (sandbox | testing | staging). O quadro é uma projeção do mesmo estado (sem segunda fonte).

## Executar (Node >= 22.13, zero dependências)
```
npm test                                   # 39 testes, determinísticos, adaptador SIMULADO
node scripts/mutation-check.mjs            # 22 mutações: cada controle quebrado deve deixar a suíte vermelha
node src/cli.js demo --grant-pilot         # roda até o gate; aprovação por pessoa:
node src/cli.js approve <sessao>:gate-proposta   # (e depois :gate-entrega)
node src/cli.js demo --grant-pilot --synthetic-approvals   # demonstração com aprovadores SINTÉTICOS marcados
node src/cli.js serve --grant-pilot [--port 8787]          # painel em http://127.0.0.1:8787 (credenciais no stdout)
```
Estado em `./.tdc-pilot` (ou `TDC_PILOT_HOME`). `--grant-pilot` é o ato explícito do operador que autoriza os
perfis **candidatos** a rodar neste piloto (dados sintéticos). Sem ele nada executa.

## Inicialização no ambiente privado
1. Node >= 22.13 e git no host. 2. `TDC_PILOT_HOME=/caminho/privado node src/cli.js serve --grant-pilot`.
3. Colocar atrás de TLS/rede privada (o servidor só escuta 127.0.0.1). 4. Substituir `src/authz.js` e os tokens
sintéticos pelo Identity/Security Core do TDC oficial.

## Mapa do código
`src/engine.js` motor (estados, lease, retry, cancelamento, timeout, gates) · `src/pipeline.js` handlers ·
`src/profiles.js` 4 perfis (AG-02-03, AG-03-02, AG-05-01, AG-12-01) · `src/provider.js` contrato + guarda de
orçamento + adaptador simulado · `src/tools.js` ferramentas confinadas · `src/review.js` checagens estáticas ·
`src/state.js` estado único + quadro · `src/server.js` + `src/web/` API e painel · `docs/` fronteiras e relatório.

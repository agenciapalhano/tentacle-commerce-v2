// INVENTARIO de skills/ferramentas. Distingue: catalogada -> verificada -> instalada -> carregada -> comprovada.
// Uma ferramenta catalogada NAO e uma ferramenta operacional.
export const SKILLS = Object.freeze([
  { name: 'Impeccable', origin: 'github.com/pbakaus/impeccable', version: '4.13.0 (engine 0.1.34)', license: 'Apache-2.0', roles: ['frontend', 'qa'], state: 'verificada',
    evidence: 'registro npm consultado; pacote inspecionado sem executar (1 arquivo CLI, 0 dependencias, sem scripts de instalacao)',
    pending: 'NAO instalada: a CLI baixa e executa um binario nativo do GitHub Releases (so integridade por SHA-256 verificavel). Requer liberar github.com e decisao do proprietario; usar IMPECCABLE_HOME local ao projeto.' },
  { name: 'GrapesJS', origin: 'github.com/GrapesJS/grapesjs', version: '0.23.9', license: 'BSD-3-Clause', roles: ['frontend'], state: 'verificada',
    evidence: 'registro npm consultado', pending: 'NAO instalada: o construtor visual exige adicionar dependencia (o incremento hoje tem zero dependencias); decidir na tarefa de Site/Design Studio.' },
  { name: 'frontend-design', origin: 'plugin do Claude Code (runtime de DESENVOLVIMENTO)', version: 'instalada no runtime', license: 'n/a', roles: ['frontend'], state: 'carregada',
    evidence: 'disponivel na sessao de desenvolvimento', pending: 'Nao e skill do runtime autonomo dos agentes do TDC.' },
  { name: 'playwright', origin: 'Chromium + Playwright pre-instalados no ambiente', version: 'do ambiente', license: 'Apache-2.0', roles: ['qa', 'seguranca', 'frontend'], state: 'comprovada',
    evidence: 'scripts/browser-security-check.mjs (9/9 em Chromium real)' },
  { name: 'node:test', origin: 'Node.js 22', version: '22.x', license: 'MIT', roles: ['backend', 'qa'], state: 'comprovada', evidence: 'suite completa' },
  { name: 'git', origin: 'git 2.43', version: '2.43.0', license: 'GPL-2.0', roles: ['backend', 'frontend', 'infra', 'supervisor'], state: 'comprovada', evidence: 'commits por tarefa, clone limpo na revisao' },
  { name: 'scan-secrets-local', origin: 'scripts/scan-secrets.mjs (proprio)', version: '1', license: 'proprio', roles: ['seguranca'], state: 'comprovada', evidence: 'autoteste com valor sintetico; arvore e historico sem indicios' },
  { name: 'contratos-json-schema', origin: 'src/schemas.js (proprio)', version: '1', license: 'proprio', roles: ['arquitetura', 'backend'], state: 'comprovada', evidence: 'validacao de saida de modelo fora do modelo' },
  { name: 'ferramentas candidatas dos dossies (OpenAPI, Mermaid/C4, Semgrep, OWASP ZAP, Lighthouse, axe-core, Storybook)', origin: 'dossies AD05', version: '-', license: 'a verificar', roles: ['arquitetura', 'seguranca', 'frontend'], state: 'catalogada',
    evidence: 'listadas nos dossies', pending: 'versao, licenca e compatibilidade nao verificadas; nao instaladas.' },
  { name: 'skills do carrossel (slide 3 em diante)', origin: 'instagram.com/p/Dfx8FZagPaw', version: '-', license: '-', roles: [], state: 'catalogada',
    evidence: '-', pending: 'Carrossel inacessivel neste ambiente; nomes sem fonte permanecem PENDENTES (nao instalar nomes presumidos).' },
]);
export const skillsFor = (role) => SKILLS.filter((s) => s.roles.includes(role)).map((s) => ({ name: s.name, state: s.state }));

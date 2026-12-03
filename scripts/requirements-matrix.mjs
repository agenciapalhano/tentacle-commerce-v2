// Gera docs/MATRIZ-REQUISITOS.md e docs/MATRIZ-TESTES.md a partir do resultado REAL da suite (node --test, reporter spec).
// PASS so se o teste citado existe e passou nesta execucao; BLOCKED exige motivo; nada e PASS por documentacao.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout.trim();
const head = git('rev-parse', '--short', 'HEAD');
const AMB = 'Node 22 + node:sqlite local (CI sintetico); Chromium/Playwright onde indicado; sem servidor real';

// [id, funcionalidade, arquivo, rota/interface, tecnologia, tag do teste, commit, bloqueio residual]
const R = [
  ['PLN-01', 'Seis planos e limites no backend', 'src/entitlements.js', 'PUT /api/commerce/plan', 'Node', 'ENT-01', 'a9a4915', '-'],
  ['PLN-02', 'Q27 cumulativo (visual/CSS/HTML/componentes/dev)', 'src/entitlements.js', 'requireCap', 'Node', 'ENT-03', 'ee1c07b', 'Mapa Q27 final depende do proprietario'],
  ['BLD-01', 'Editor visual GrapesJS isolado + higienizacao', 'src/builder.js', '/builder', 'GrapesJS 0.23.9', 'BLD-01', '5e4885b', '-'],
  ['BLD-02', 'Versoes, ativar com MFA, rollback', 'src/builder.js', '/api/.../builder', 'Node', 'BLD-03', '5e4885b', '-'],
  ['ZIP-01', 'Importacao ZIP segura com quarentena e licenca', 'src/themezip.js', '/api/theme-imports', 'Node (parser proprio)', 'ZIP-02', '0c609a0', '-'],
  ['ZIP-02', 'ZIP-bomb, traversal, symlink, criptografado', 'src/themezip.js', '/api/theme-imports', 'Node', 'ZIP-03', '0c609a0', '-'],
  ['LIB-01', 'Section Library (58 componentes versionados)', 'src/theme-schema.js', 'GET componentes', 'Node', 'LIB-01', '1e4bfad', '-'],
  ['PDP-01', 'Product Page Studio com dados reais e rollback', 'src/pdp.js', '/api/.../pdp', 'Node', 'PDP-02', '1e4bfad', 'Aprovacao visual do proprietario'],
  ['PDP-02', 'PDP por plano', 'src/pdp.js', '/api/.../pdp', 'Node', 'PDP-03', '1e4bfad', '-'],
  ['MOB-01', 'Mobile Experience Studio versionado', 'src/pdp.js', '/api/.../mobile', 'Node', 'MOB-01', '1e4bfad', 'Teste em dispositivo fisico nao feito'],
  ['MOB-02', 'Tema em mobile (ordem, visibilidade, escala)', 'src/theme-schema.js', 'preview device=mobile', 'Node', 'MOB-02', '1e4bfad', '-'],
  ['ANA-01', 'Theme Reference Analyzer (HTML fornecido, sem rede)', 'src/themelab.js', '/api/theme-lab/analyze', 'Node', 'ANA-01', 'e972277', 'Sem Playwright/Cheerio no runtime (zero deps): parser proprio'],
  ['ANA-02', 'Analyzer exige direitos e nao copia terceiros', 'src/themelab.js', '/api/theme-lab/analyze', 'Node', 'ANA-02', 'e972277', '-'],
  ['GEN-01', 'Theme Generator manual (nao-IA)', 'src/themelab.js', '/api/theme-lab/generate', 'Node', 'GEN-01', 'e972277', 'Geracao por IA: BLOCKED (sem chave OpenRouter valida)'],
  ['CNV-01', 'Converter Liquid/HTML -> tema Tentacle (parcial)', 'src/themelab.js', '/api/theme-lab/convert', 'Node', 'CNV-01', 'e972277', 'Twig/Stencil: so inventario (BLOCKED honesto)'],
  ['COD-01', 'Editor de codigo com Q27 no backend', 'src/codefiles.js', '/api/.../code', 'Node (vm.Script so compila)', 'COD-01', 'be6d6b5', 'Monaco nao vendorizado (editor textual local)'],
  ['COD-02', 'Versoes, diff, publicar com MFA, rollback, previa isolada', 'src/codefiles.js', '/api/.../code', 'Node', 'COD-04', 'be6d6b5', '-'],
  ['PRF-01', 'Performance Engine antes/depois', 'src/perf.js', '/api/.../performance', 'Node', 'PRF-01', 'be6d6b5', 'Lighthouse real nao executado no runtime'],
  ['CMP-01', 'Compatibility Engine (7 classes, relatorio por pagina)', 'src/themes.js', '/api/themes/.../compat', 'Node', 'THM-03', 'a9a4915', 'Versao/licenca/API de plataformas externas dependem de conta de teste'],
  ['BRD-01', 'Instancia por cliente com marca', 'src/themes.js', '/api/themes/.../instance', 'Node', 'THM-04', 'a9a4915', 'Logo/grafismos em header/footer alem da instancia simples: parcial'],
  ['FAM-01', 'Biblioteca de lojas premium autorais (4 familias)', 'src/families.js', '/api/theme-lab/families', 'Node', 'FAM-01', 'a3ff71d', 'Aprovacao estetica e do proprietario (pendencia visual)'],
  ['CHK-01', 'Motor de checkout (centavos, cotacao, reserva, idempotencia)', 'src/checkout.js', '/api/.../checkout', 'Node', 'CHK-04', '7cab443', 'PSP real: sem conta de teste'],
  ['CHK-02', 'Concorrencia de ultima unidade e TTL', 'src/checkout.js', '/api/.../checkout', 'Node', 'CHK-05', '7cab443', '-'],
  ['CHK-03', 'Webhook assinado, replay, ordem, reconciliacao', 'src/checkout.js', '/api/.../webhook', 'Node', 'CHK-08', '7cab443', '-'],
  ['CHK-04', 'Pix/boleto, reembolso e ledger', 'src/checkout.js', '/api/.../refund', 'Node', 'CHK-11', '7cab443', '-'],
  ['CHK-05', 'Layouts Q38 (One Step/Multistep/Express/Minimal/Custom), versionados', 'src/checkout.js', '/api/.../checkout-layouts', 'Node', 'CHK-13', '7cab443', 'Q38 final do proprietario'],
  ['CHK-06', 'A/B estavel e matriz de compatibilidade', 'src/checkout.js', '/api/.../experiments', 'Node', 'CHK-14', '7cab443', '-'],
  ['APP-01', 'Catalogo dos 15 apps com manifesto e escopos', 'src/apps.js', '/api/.../apps', 'Node', 'APP-01', '0d2ea8b', 'Q37 planos minimos (decisao do proprietario)'],
  ['APP-02', 'Planos por app (cumulativo)', 'src/apps.js', '/api/.../apps', 'Node', 'APP-02', '0d2ea8b', '-'],
  ['APP-03', 'Ciclo de vida, MFA, logs, isolamento', 'src/apps.js', '/api/.../apps', 'Node', 'APP-03', '0d2ea8b', '-'],
  ['APP-04', 'Desconto progressivo, compre junto/ganhe, frete gratis', 'src/apps.js', 'checkout', 'Node', 'APP-04', '0d2ea8b', '-'],
  ['APP-05', 'Nao empilha com cupom; teto no subtotal', 'src/apps.js', 'checkout', 'Node', 'APP-05', '0d2ea8b', '-'],
  ['APP-06', 'Cashback e pontos', 'src/apps.js', 'checkout', 'Node', 'APP-06', '0d2ea8b', '-'],
  ['APP-07', 'Avaliacoes verificadas', 'src/apps.js', 'loja', 'Node', 'APP-07', '0d2ea8b', '-'],
  ['APP-08', 'Avise-me e recuperacao de carrinho (fila, sem envio)', 'src/apps.js', 'loja', 'Node', 'APP-08', '0d2ea8b', 'Envio real exige provedor de mensageria'],
  ['APP-09', 'Upsell/downsell pos-compra', 'src/apps.js', 'loja', 'Node', 'APP-09', '0d2ea8b', '-'],
  ['APP-10', 'Order bump, cross-sell, banners', 'src/apps.js', 'checkout', 'Node', 'APP-10', '0d2ea8b', '-'],
  ['INT-01', 'Integration Center: ficha por fornecedor', 'src/integ2.js', '/api/integrations/providers/:id', 'Node', 'INT-01', '9504f71', '98 provedores catalogados != 98 integracoes operacionais'],
  ['INT-02', 'Configurar com validacao/SSRF', 'src/integ2.js', '/api/integrations/providers/:id/configure', 'Node', 'INT-02', '9504f71', '-'],
  ['INT-03', 'Teste de conexao (fixture != conectado)', 'src/integ2.js', '.../test', 'Node', 'INT-03', '9504f71', 'Conexao real exige credencial de teste do parceiro'],
  ['INT-04', 'Circuit breaker', 'src/integ2.js', '-', 'Node', 'INT-04', '9504f71', '-'],
  ['INT-05', 'OAuth2 PKCE', 'src/integ2.js', '.../oauth', 'Node', 'INT-05', '9504f71', 'App OAuth do parceiro nao registrado'],
  ['INT-06', 'Vinculo, ativacao MFA, revogacao, monitoramento', 'src/integ2.js', '.../bindings', 'Node', 'INT-06', '9504f71', '-'],
  ['DS-01', 'Design Studio: nucleo versionado/undo/redo/ativos/marca/revisao', 'src/design.js', '/api/design', 'Node', 'DS-CORE-01', '0d47896', 'IA generativa: BLOCKED (sem chave)'],
  ['DS-02', 'Brand/Graphic: SVG, PNG, PDF validados', 'src/design/media.js', 'export', 'Node', 'DS-02/03', '0d47896', '-'],
  ['DS-03', 'UI/UX com contraste WCAG', 'src/design.js', '/api/design', 'Node', 'DS-04', '0d47896', 'Fabric/Paper/Penpot nao usados (zero deps; canvas 2D proprio)'],
  ['DS-04', 'Video: EDL, SRT/VTT, render ffmpeg', 'src/design/media.js', 'export', 'ffmpeg', 'DS-07', '0d47896', 'Whisper/WebCodecs/OpenCut: BLOCKED (infra/licenca)'],
  ['DS-05', 'Motion: keyframes, SVG animado', 'src/design/media.js', 'export', 'Node', 'DS-08', '0d47896', 'Lottie nao integrado'],
  ['DS-06', '3D: glTF e GLB + viewport Three.js', 'src/design/scene.js', 'viewport 3D', 'three 0.170 (vendor)', 'DS-09b', '9333e90', 'Blender so com infraestrutura autorizada'],
  ['DS-07', 'Audio: mixagem WAV', 'src/design/media.js', 'export', 'Node', 'DS-10', '0d47896', 'Wavesurfer nao integrado'],
  ['DS-08', 'Presentation: PPTX editavel OOXML', 'src/design/pptx.js', 'export pptx', 'OOXML nativo', 'DS-12b', '2fce314', 'Notas do apresentador: limite declarado'],
  ['DS-09', 'Prototype navegavel (simulacao rotulada)', 'src/design.js', 'export html', 'Node', 'DS-15', '0d47896', '-'],
  ['DS-10', 'Web Design (formularios nao interativos)', 'src/design.js', '/api/design', 'Node', 'DS-06', '0d47896', 'Formularios dependem de decisao de seguranca (DS-06)'],
  ['SEC-01', 'Varredura de segredos arvore + historico', 'scripts/scan-secrets.mjs', 'CLI', 'Node', 'SEC-18', '01dc086', '-'],
  ['SEC-02', 'Cofre cifrado, nunca devolvido', 'src/vault.js', '/api/vault', 'Node crypto', 'CEN-01', '5056f9b', 'Chave-mestra em KMS/HSM pendente'],
  ['SEC-03', 'Provedor de IA somente OpenRouter, so modelo gratuito', 'src/providers/openrouter.js', '/api/ai/status', 'Node', 'SEC-26', 'fe68635', 'Chave valida: BLOCKED (401 do provedor)'],
  ['REC-01', 'Recuperacao de falhas (kill -9, retomada)', 'src/worker.js', 'worker', 'Node', 'REC-01', '17dbd2f', '-'],
];

const run = spawnSync('node', ['--disable-warning=ExperimentalWarning', '--test', '--test-reporter=spec', ...fs.readdirSync(path.join(root, 'test')).filter((f) => f.endsWith('.test.js')).map((f) => 'test/' + f)], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
const lines = (run.stdout + run.stderr).split('\n').map((l) => l.trim());
const results = lines.filter((l) => /^[✔✖]/.test(l)).map((l) => ({ ok: l.startsWith('✔'), name: l.slice(2).replace(/ \([\d.]+ms\)$/, '') }));
const total = (lines.find((l) => /^ℹ tests/.test(l)) || '').replace('ℹ ', '');
const status = (tag) => { const m = results.filter((r) => r.name.includes(`[${tag}]`) || r.name.includes(`[${tag.replace(/-\d+$/, '')}`) && false); const hit = results.filter((r) => r.name.includes(`[${tag}`)); if (!hit.length) return 'FAIL (teste inexistente)'; return hit.every((h) => h.ok) ? 'PASS' : 'FAIL'; };

const rows = R.map(([id, fn, file, route, tech, tag, commit, block]) => {
  const exists = fs.existsSync(path.join(root, file));
  const st = exists ? status(tag) : 'FAIL (arquivo ausente)';
  const result = st === 'PASS' && /BLOCKED/.test(block) ? 'PASS (com BLOCKED residual)' : st;
  return { id, fn, file, route, tech, test: `[${tag}]`, result, commit, env: AMB, evidence: `test/*.test.js ${tag}`, block };
});
const esc = (s) => String(s).replace(/\|/g, '\\|');
const md = ['# Matriz de requisitos (gerada)', '', `Gerada por \`node scripts/requirements-matrix.mjs\` em ${new Date().toISOString().slice(0, 10)} sobre o commit \`${head}\`. Resultado vem da execucao real da suite (${total}); nada e PASS por documentacao. PASS refere-se ao ambiente sintetico local, **nao** a homologacao em servidor/parceiro real.`, '',
  `**Resumo:** ${rows.filter((r) => r.result.startsWith('PASS')).length} PASS · ${rows.filter((r) => r.result.startsWith('FAIL')).length} FAIL · ${rows.filter((r) => /BLOCKED/.test(r.block)).length} com bloqueio residual BLOCKED.`, '',
  '| id | funcionalidade | arquivo | rota/interface | tecnologia | teste | resultado | commit | ambiente | evidencia | bloqueio residual |', '|---|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map((r) => `| ${[r.id, r.fn, `\`${r.file}\``, r.route, r.tech, r.test, r.result, `\`${r.commit}\``, r.env, r.evidence, r.block].map(esc).join(' | ')} |`), ''];
fs.writeFileSync(path.join(root, 'docs/MATRIZ-REQUISITOS.md'), md.join('\n'));
fs.writeFileSync(path.join(root, 'docs/matriz-requisitos.json'), JSON.stringify(rows, null, 2));
const tm = ['# Matriz de testes (gerada)', '', `Commit \`${head}\` · ${total}.`, '', '| resultado | teste |', '|---|---|', ...results.filter((r) => r.name.startsWith('[')).map((r) => `| ${r.ok ? 'PASS' : 'FAIL'} | ${esc(r.name)} |`), ''];
fs.writeFileSync(path.join(root, 'docs/MATRIZ-TESTES.md'), tm.join('\n'));
console.log(md[4]); console.log(total);
if (rows.some((r) => r.result.startsWith('FAIL'))) { for (const r of rows.filter((x) => x.result.startsWith('FAIL'))) console.log('FAIL', r.id, r.test); process.exit(1); }

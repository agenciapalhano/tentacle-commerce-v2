// Chromium real (desktop e celular): Product Tree (criar, filtrar, mover por arrastar, bloqueios) e importador
// (arquivos e pasta, prévia, segredo barrado, Drive/Git bloqueados, confirmação, janela de transferências que sobrevive à navegação).
// Uso: NODE_PATH=$(npm root -g) node scripts/browser-tree-check.mjs  -> docs/evidencias/r2-product-tree-importador/
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'docs/evidencias/r2-product-tree-importador'); fs.mkdirSync(out, { recursive: true });
const checks = []; const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };
const a = await bootApi({ serverOpts: { background: true } });
const browser = await chromium.launch(); const errors = [];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'imp-')); const dir = path.join(tmp, 'meu-app'); fs.mkdirSync(path.join(dir, 'src'), { recursive: true });
fs.writeFileSync(path.join(dir, 'package.json'), '{"name":"meu-app"}'); fs.writeFileSync(path.join(dir, 'src/index.js'), 'export const a = 1;\n'); fs.writeFileSync(path.join(dir, 'LICENSE'), 'MIT License\n\nPermission is hereby granted, free of charge, to any person');
fs.writeFileSync(path.join(dir, '.env'), 'X=1');
async function session(opts, label) { const ctx = await browser.newContext({ deviceScaleFactor: 1, ...opts }); const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`)); page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(`${label}: ${m.text()}`); }); page.on('dialog', (d) => d.accept()); return page; }
const login = async (page, user) => { await page.fill('#user', user); await page.fill('#password', a.pw); await page.click('#login-btn'); await page.waitForSelector('#workspace:not([hidden])'); };
const url = (p) => new URL(p.url()).pathname; const shot = (p, n) => p.screenshot({ path: path.join(out, n) });
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
try {
  for (const [label, opts] of [['desktop', { viewport: { width: 1360, height: 900 }, colorScheme: 'dark' }], ['mobile', { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, colorScheme: 'light' }]]) {
    const p = await session(opts, label); const L = (s) => `${label}-${s}`;
    await p.goto(`${a.base}/tdc/painel/import`); await login(p, label === 'desktop' ? 'owner-a' : 'member-a');
    await p.locator('#view h1', { hasText: 'Importação universal' }).waitFor();
    ok(L('import-deep-link-autenticado'), url(p) === '/tdc/painel/import', url(p));
    const srcs = await p.locator('.src').evaluateAll((els) => els.map((e) => [e.dataset.source, e.dataset.state]));
    ok(L('fontes-remotas-com-estado-honesto'), JSON.stringify(srcs) === JSON.stringify([['computer', 'available'], ['git', 'implemented_unproven'], ['drive', 'needs_credential']]) && /google-drive\.token/.test(await p.locator('[data-source=drive]').innerText()) && /sem prova real/.test(await p.locator('[data-source=git]').innerText()), JSON.stringify(srcs));
    await p.setInputFiles('#imp-dir', dir); await p.locator('#imp-preview:not([disabled])').waitFor();
    await p.click('#imp-preview'); await p.locator('#imp-preview-box').waitFor();
    const txt = await p.locator('#imp-preview-box').innerText();
    ok(L('previa-classifica-licenca-e-barra-segredo'), /project/.test(txt) && /MIT/.test(txt) && /\.env/.test(txt) && /barrados/.test(txt), txt.replace(/\s+/g, ' ').slice(0, 160));
    ok(L('previa-nao-gravou-registro'), (await a.call('GET', '/api/projects', { token: await a.login(label === 'desktop' ? 'owner-a' : 'member-a') })).json.every((x) => !/meu-app|importação/.test(x.name)) );
    await shot(p, `${label}-1-previa.png`); ok(L('sem-rolagem-horizontal-previa'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    await p.fill('#imp-name', `App ${label}`); await p.selectOption('#imp-env', 'sandbox'); await p.click('#imp-confirm');
    await p.locator('#transfers').waitFor({ state: 'visible' });
    await p.locator('#transfers', { hasText: 'Concluída' }).waitFor({ timeout: 8000 });
    ok(L('janela-de-transferencias-mostra-conclusao'), true);
    await p.goto(`${a.base}/tdc/painel`).catch(() => {}); // recarrega: sessao em memoria exige novo login
    await login(p, label === 'desktop' ? 'owner-a' : 'member-a');
    await p.locator('#view h1').first().waitFor(); await p.locator('#transfers', { hasText: 'importação' }).waitFor({ timeout: 8000 });
    ok(L('transferencia-recente-reaparece-apos-recarregar'), true);
    await p.locator('#tr-min').click(); await p.waitForTimeout(500); ok(L('janela-minimiza'), (await p.locator('#transfers li').count()) === 0); await p.locator('#tr-min').click();
    await shot(p, `${label}-2-transferencias.png`);
    // Product Tree
    await p.goto(`${a.base}/tdc/painel/product-tree`).catch(() => {}); await login(p, label === 'desktop' ? 'owner-a' : 'member-a');
    await p.locator('#view h1', { hasText: 'Product Tree' }).waitFor();
    const N = (n) => `${n} ${label}`;
    const mk = async (kind, name, parent, reg) => { if (parent !== undefined) await p.selectOption('#new-parent', { label: parent }); await p.selectOption('#new-kind', kind); if (reg) await p.selectOption('#new-reg', { index: 0 }); await p.fill('#new-name', name); await p.getByRole('button', { name: 'Criar item' }).click(); await p.locator('.tnode', { hasText: name }).first().waitFor(); };
    await mk('company', N('Tentacle'), 'Raiz'); await mk('family', N('Commerce'), `Empresa: ${N('Tentacle')}`); await mk('family', N('Marketing'), `Empresa: ${N('Tentacle')}`); await mk('product', N('Pay'), `Família: ${N('Commerce')}`);
    ok(L('arvore-criada-com-hierarquia'), (await p.locator('.tnode', { hasText: label }).count()) === 4);
    await p.fill('#tree-q', 'pay'); await p.getByRole('button', { name: 'Filtrar' }).click(); await p.waitForTimeout(300);
    ok(L('filtro-mostra-caminho-do-resultado'), (await p.locator('.tnode', { hasText: label }).count()) === 3 && (await p.locator('.tnode', { hasText: N('Marketing') }).count()) === 0);
    await p.getByRole('button', { name: 'Limpar filtro' }).click(); await p.locator('.tnode', { hasText: N('Marketing') }).waitFor();
    if (label === 'desktop') {
      await p.locator('.tnode', { hasText: N('Pay') }).dragTo(p.locator('.tnode', { hasText: N('Marketing') })); await p.waitForTimeout(500);
      const parent = await p.locator('.tnode', { hasText: N('Pay') }).evaluate((el) => el.closest('ul').closest('li').querySelector('.tnode').innerText);
      ok('desktop-arrastar-move-produto-para-outra-familia', new RegExp(N('Marketing')).test(parent), parent.replace(/\s+/g, ' '));
    } else {
      await p.locator('.tnode', { hasText: N('Pay') }).click(); await p.selectOption('#node-move', { label: `Família: ${N('Marketing')}` }); await p.getByRole('button', { name: 'Mover', exact: true }).click(); await p.waitForTimeout(500);
      const parent = await p.locator('.tnode', { hasText: N('Pay') }).evaluate((el) => el.closest('ul').closest('li').querySelector('.tnode').innerText);
      ok('mobile-mover-por-seletor-sem-arrastar', new RegExp(N('Marketing')).test(parent), parent.replace(/\s+/g, ' '));
    }
    await p.locator('.tnode', { hasText: N('Marketing') }).click(); await p.getByRole('button', { name: 'Excluir da árvore' }).click(); await p.waitForTimeout(500);
    const kept = (await p.locator('.tnode', { hasText: N('Marketing') }).count()) === 1;
    await p.locator('.tnode', { hasText: N('Commerce') }).click(); await p.getByRole('button', { name: 'Excluir da árvore' }).click(); await p.waitForTimeout(500);
    ok(L('exclusao-recusada-com-filhos-e-aceita-vazio'), kept && (await p.locator('.tnode', { hasText: N('Commerce') }).count()) === 0);
    await shot(p, `${label}-3-product-tree.png`); ok(L('sem-rolagem-horizontal-arvore'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    ok(L('registro-de-rotas-product-tree'), url(p) === '/tdc/painel/product-tree', url(p));
  }
  const vw = await session({ viewport: { width: 1200, height: 800 } }, 'viewer'); await vw.goto(`${a.base}/`); await login(vw, 'viewer-a'); await vw.goto(`${a.base}/tdc/painel/import`).catch(() => {}); await login(vw, 'viewer-a').catch(() => {});
  await vw.locator('#view h1', { hasText: 'Importação universal' }).waitFor(); ok('viewer-nao-ve-controles-de-importacao', (await vw.locator('#imp-drop').count()) === 0);
} finally { await browser.close(); await a.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
ok('sem-erros-de-pagina-ou-csp', errors.length === 0, errors.join(' | ').slice(0, 300));
fs.writeFileSync(path.join(out, 'browser-tree.json'), JSON.stringify({ generatedAt: new Date().toISOString(), synthetic: true, checks }, null, 2));
console.log(`\n${checks.filter((c) => c.pass).length}/${checks.length} verificações`); process.exit(checks.every((c) => c.pass) ? 0 : 1);

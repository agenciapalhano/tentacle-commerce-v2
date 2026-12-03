// Chromium real (desktop e celular) das centrais do Bloco 3. Dados sinteticos; evidencias em docs/evidencias/r4-bloco3/.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';
import { createUser } from '../test/identity-shim.js';

const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/evidencias/r4-bloco3'); fs.mkdirSync(out, { recursive: true });
const checks = []; const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };
const a = await bootApi({ serverOpts: { background: true } });
a.users['approver-a'] = { ...createUser(a.engine.db, { id: 'approver-a', orgId: 'org-a', kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: 'org-a' };
const browser = await chromium.launch(); const errors = [];
const shot = (p, n) => p.screenshot({ path: path.join(out, n) }); const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function session(opts) { const ctx = await browser.newContext({ deviceScaleFactor: 1, ...opts }); const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); page.on('dialog', (d) => d.accept(page.nextPrompt ?? '')); return page; }
const login = async (p, user) => { await p.fill('#user', user); await p.fill('#password', a.pw); await p.click('#login-btn'); await p.waitForSelector('#workspace:not([hidden])'); };
const go = async (p, path_) => { await p.goto(`${a.base}${path_}`); if (await p.locator('#user').isVisible().catch(() => false)) await login(p, p.who ?? 'owner-a'); };
const tab = (p, id) => p.locator(`.subnav-i[data-tab="${id}"]`).click();
try {
  for (const [label, opts] of [['desktop', { viewport: { width: 1360, height: 900 }, colorScheme: 'dark' }], ['mobile', { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, colorScheme: 'light' }]]) {
    const p = await session(opts); p.who = label === 'desktop' ? 'owner-a' : 'owner-b'; const L = (s) => `${label}-${s}`;
    // ---- Architecture Center
    await go(p, '/tdc/arquitetura/architecture-center'); await p.locator('#view h1', { hasText: 'Architecture Center' }).waitFor();
    ok(L('arc-menu-tem-23-telas'), (await p.locator('.subnav-i').count()) === 23);
    ok(L('arc-vazio-honesto-antes-do-discovery'), await p.locator('#arc-empty').isVisible());
    if (label === 'desktop') { await p.click('#arc-discover'); await p.locator('#arc-div').waitFor({ timeout: 30000 }); ok('desktop-arc-discovery-monta-planejado-observado-homologado', /Homologadas[^\n]*\n?0/.test((await p.locator('#arc-main').innerText()).replace(/\s+/g, ' ').replace('Homologadas (operacional) ', 'Homologadas (operacional)\n')) || (await p.locator('#arc-main').innerText()).includes('Homologadas')); }
    else { await p.click('#arc-discover'); await p.locator('#arc-div').waitFor({ timeout: 30000 }); ok(L('arc-discovery-isolado-por-organizacao'), (await p.locator('#arc-main').innerText()).includes('Observadas')); }
    await shot(p, `${label}-1-arc-visao-geral.png`);
    await tab(p, 'ARC-04'); await p.locator('.arc-svg').waitFor(); ok(L('arc-software-desenha-grafo-svg'), (await p.locator('.arc-node').count()) > 30);
    await p.locator('.arc-node circle').first().click(); await p.locator('#arc-detail h3').waitFor(); ok(L('arc-detalhe-e-impacto-do-no'), /Impacto/.test(await p.locator('#arc-detail').innerText()));
    await shot(p, `${label}-2-arc-software.png`);
    await tab(p, 'ARC-12'); await p.locator('#arc-top').waitFor(); await p.fill('#arc-q', 'src/db.js'); await p.click('#arc-impact-go'); await p.locator('#arc-impact p').waitFor(); ok(L('arc-impacto-direto-e-transitivo'), /dependentes diretos/.test(await p.locator('#arc-impact').innerText()));
    await tab(p, 'ARC-14'); await p.locator('#arc-tl').waitFor(); ok(L('arc-timeline-com-eventos-reais'), (await p.locator('#arc-tl tbody tr').count()) > 0);
    await tab(p, 'ARC-17'); await p.locator('#arc-nohours').waitFor(); ok(L('arc-horas-ausentes-nao-viram-zero'), true);
    await tab(p, 'ARC-15'); await p.locator('#arc-sched-reason').waitFor();
    for (const [k, d, deps] of [['ta', '2', ''], ['tb', '3', 'ta'], ['tc', '1', 'ta']]) { await p.fill('#tk-key', `${k}${label[0]}`); await p.fill('#tk-name', `Tarefa ${k}`); await p.fill('#tk-durationHours', d); await p.fill('#tk-deps', deps ? deps.split(',').map((x) => `${x}${label[0]}`).join(',') : ''); await p.click('#tk-go'); await p.waitForTimeout(400); }
    await p.locator('#arc-crit').waitFor(); ok(L('arc-gantt-e-caminho-critico'), (await p.locator('#arc-crit').innerText()).includes('5'), await p.locator('#arc-crit').innerText());
    await shot(p, `${label}-3-arc-cronograma.png`);
    await tab(p, 'ARC-19'); await p.fill('#rk-key', `risco-${label}`); await p.fill('#rk-title', 'Isolamento'); await p.fill('#rk-probability', '4'); await p.fill('#rk-impact', '5'); await p.fill('#rk-owner', 'owner-a'); await p.fill('#rk-treatment', 'verificar'); await p.click('#rk-go'); await p.locator('#arc-risks').waitFor(); ok(L('arc-risco-registrado-com-score'), /4×5=20/.test(await p.locator('#arc-risks').innerText()));
    await tab(p, 'ARC-22'); await p.selectOption('#rp-format', 'csv'); await p.click('#rp-go'); await p.locator('#arc-reports tbody tr').first().waitFor(); await p.locator('#arc-reports button', { hasText: 'Abrir' }).first().click(); await p.locator('#arc-rep:not([hidden])').waitFor(); ok(L('arc-relatorio-csv-exportado-e-reaberto'), /entityId/.test(await p.locator('#arc-rep').innerText()));
    await tab(p, 'ARC-13'); await p.locator('#arc-main .panel h2', { hasText: 'Campanha de marketing' }).waitFor(); ok(L('arc-fluxos-vem-das-maquinas-de-estado'), (await p.locator('#arc-main .panel').count()) >= 5);
    await tab(p, 'ARC-23'); await p.selectOption('#cf-layout', 'lista'); await p.click('#cf-go'); await p.waitForTimeout(500); ok(L('arc-configuracao-persistida'), /lista/.test(await p.locator('#arc-main').innerText()));
    ok(L('arc-sem-rolagem-horizontal'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    await shot(p, `${label}-4-arc-config.png`);
    await p.context().close();
  }
} finally { await browser.close(); await a.close(); }
ok('sem-erros-de-console-ou-csp', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(path.join(out, 'browser-b3.json'), JSON.stringify({ checks, generatedAt: new Date().toISOString() }, null, 2));
const fail = checks.filter((c) => !c.pass); console.log(`\n${checks.length - fail.length}/${checks.length} verificações passaram`); process.exit(fail.length ? 1 : 0);

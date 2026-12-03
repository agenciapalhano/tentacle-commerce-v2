// Chromium real (desktop e celular) das centrais do Bloco 4. Dados sinteticos; evidencias em docs/evidencias/r5-bloco4/.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';
import { createUser } from '../test/identity-shim.js';

const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/evidencias/r5-bloco4'); fs.mkdirSync(out, { recursive: true });
const checks = []; const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };
const a = await bootApi({ serverOpts: { background: true } });
a.users['approver-a'] = { ...createUser(a.engine.db, { id: 'approver-a', orgId: 'org-a', kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: 'org-a' };
const browser = await chromium.launch(); const errors = [];
const shot = (p, n) => p.screenshot({ path: path.join(out, n) }); const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function session(opts) { const ctx = await browser.newContext({ deviceScaleFactor: 1, ...opts }); const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); page.on('dialog', (d) => d.accept(page.nextPrompt ?? '')); return page; }
const login = async (p, user) => { await p.fill('#user', user); await p.fill('#password', a.pw); await p.click('#login-btn'); await p.waitForSelector('#workspace:not([hidden])'); };
const go = async (p, path_) => { await p.goto(`${a.base}${path_}`); if (await p.locator('#user').isVisible().catch(() => false)) await login(p, p.who ?? 'owner-a'); };
const tab = async (p, id) => { await p.locator(`.subnav-i[data-tab="${id}"]`).click(); await p.waitForTimeout(450); };
const SITE = { name: 'Site UI', pages: [{ slug: 'index', title: 'Início', seo: { title: 'Início | Site UI', description: 'Página inicial do site de teste' }, sections: [{ section: 'hero', vars: { title: 'Olá', lead: 'Teste', cta: 'Ver', cta_href: 'index.html' } }, { section: 'footer', vars: { title: 'Site UI' } }] }] };
try {
  for (const [label, opts] of [['desktop', { viewport: { width: 1360, height: 900 }, colorScheme: 'dark' }], ['mobile', { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, colorScheme: 'light' }]]) {
    const user = label === 'desktop' ? 'owner-a' : 'owner-b'; const tok = await a.login(user);
    const pid = (await a.call('POST', '/api/projects', { token: tok, body: { name: `Projeto ${label}`, kind: 'project' } })).json.id;
    await a.call('POST', `/api/projects/${pid}/ws/commit`, { token: tok, body: { message: 'm', changes: [{ op: 'write', path: 'a.js', content: 'console.log("ok-ui")' }] } });
    const p = await session(opts); p.who = user; const L = (s) => `${label}-${s}`; const sub = async (id) => { await p.click(`#${id}-go`); await p.waitForTimeout(500); };
    // ---- Cloud Terminal Engine
    await go(p, '/tdc/infra/cloud-terminal-engine'); await p.locator('#view h1', { hasText: 'Cloud Terminal Engine' }).waitFor({ timeout: 8000 });
    await p.click('#ct-open'); await p.locator('#ct-cmd').waitFor({ timeout: 8000 });
    await p.fill('#ct-cmd', 'node a.js'); await p.click('#ct-run'); await p.locator('#ct-out', { hasText: 'ok-ui' }).waitFor({ timeout: 15000 });
    ok(L('cterm-executa-e-mostra-saida-real'), true); await p.fill('#ct-cmd', 'help'); await p.click('#ct-run'); await p.locator('#ct-out', { hasText: 'comandos autorizados' }).waitFor({ timeout: 15000 });
    ok(L('cterm-historico-da-sessao-lista-comandos'), (await p.locator('.tbl tbody tr').count()) >= 2);
    await tab(p, 'est'); ok(L('cterm-estado-informa-isolamento-de-rede'), /netns/.test(await p.locator('#view').innerText()));
    await shot(p, `${label}-1-cloud-terminal.png`);
    // ---- Sandbox / Staging / Testing: painéis independentes
    await go(p, '/tdc/ambientes/sandbox/envcfg-sandbox'); await p.locator('#view h1', { hasText: 'Sandbox — recursos' }).waitFor({ timeout: 8000 });
    ok(L('sandbox-tem-menu-proprio-com-recursos'), /Recursos e configuração/.test(await p.locator('#menu').innerText()));
    await tab(p, 'cfg'); await p.fill('#ecfg-sandbox-memoryMb', '80'); await p.fill('#ecfg-sandbox-maxApps', '4'); await sub('ecfg-sandbox'); await tab(p, 'per');
    ok(L('sandbox-perfil-salvo-aparece-versionado'), /Memória \(MB\)\s*80/.test((await p.locator('#view').innerText()).replace(/\n/g, ' ')) && /Versão\s*1/.test((await p.locator('#view').innerText()).replace(/\n/g, ' ')));
    await go(p, '/tdc/ambientes/staging/envcfg-staging'); await p.locator('#view h1', { hasText: 'Staging — recursos' }).waitFor({ timeout: 8000 });
    ok(L('staging-nao-herda-o-perfil-do-sandbox'), !/Memória \(MB\)\s*80/.test((await p.locator('#view').innerText()).replace(/\n/g, ' ')) && /Versão\s*0/.test((await p.locator('#view').innerText()).replace(/\n/g, ' ')));
    await tab(p, 'ind'); await p.locator('#view .tbl').first().waitFor({ timeout: 8000 }); ok(L('staging-independencia-lista-verificacoes'), (await p.locator('#view .tbl').first().innerText()).includes('banco'));
    await go(p, '/tdc/ambientes/testing/envcfg-testing'); await p.locator('#view h1', { hasText: 'Testing — recursos' }).waitFor({ timeout: 8000 }); await tab(p, 'url'); ok(L('testing-url-orienta-dominio-base'), /baseDomain|subdomínio/.test(await p.locator('#view').innerText()));
    await shot(p, `${label}-2-ambientes.png`);
    // ---- Site Studio
    await go(p, '/tdc/sites/site-studio'); await p.locator('#view h1', { hasText: 'Site Studio' }).waitFor({ timeout: 8000 });
    await tab(p, 'sec'); await p.click('#ss-seed'); await p.waitForTimeout(600); ok(L('site-biblioteca-semeada'), (await p.locator('#view .tbl').first().innerText()).includes('hero'));
    await tab(p, 'edi'); await p.fill('#sse-key', 'site-ui'); await p.fill('#sse-site', JSON.stringify(SITE)); await sub('sse'); await tab(p, 'lis');
    await p.locator('button[data-site="site-ui"]').waitFor({ timeout: 8000 }); ok(L('site-salvo-aparece-na-lista'), true); await p.click('button[data-site="site-ui"]'); await p.waitForTimeout(500);
    ok(L('site-auditoria-aprovada'), /aprovado/.test(await p.locator('#view').innerText())); await p.click('button[data-seo="index"]'); await p.locator('#ss-seo-out').waitFor({ timeout: 8000 }); ok(L('site-seo-sugerido-identifica-origem'), /deterministico/.test(await p.locator('#ss-seo-out').innerText()));
    await shot(p, `${label}-3-site-studio.png`); ok(L('sem-rolagem-horizontal'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    // ---- Storage Center: conectores externos (S3/GitHub/Drive) — bloqueados sem credencial, sem simular sucesso
    await go(p, '/tdc/infra/storage-center'); await p.locator('#view h1', { hasText: 'Storage Center' }).waitFor({ timeout: 8000 }); await tab(p, 'ext'); await p.locator('#view .tbl').first().waitFor({ timeout: 8000 });
    const ext = (await p.locator('#view').innerText()).replace(/\n/g, ' '); ok(L('conectores-externos-listam-s3-github-drive'), /S3/.test(ext) && /GitHub/.test(ext) && /Drive/.test(ext)); ok(L('conectores-externos-nao-simulam-sucesso'), /precisa de configuração/.test(ext) && !/pronto, sem prova/.test(ext));
    // ---- Roteador de IA (03-08): sem Ollama e sem chave => indisponível, nunca simulado
    await go(p, '/tdc/profissionais/ai-orchestrator/airouter'); await p.locator('#view h1', { hasText: 'Roteador de IA' }).waitFor({ timeout: 8000 }); await p.locator('#view').getByText('somente custo zero').first().waitFor({ timeout: 8000 });
    const air = (await p.locator('#view').innerText()).replace(/\n/g, ' '); ok(L('roteador-ia-mostra-indisponivel-sem-ollama'), /indisponível/.test(air) && /sem chave no cofre/.test(air)); await tab(p, 'mis'); await p.locator('#view .tbl,#view .muted').first().waitFor({ timeout: 8000 }); ok(L('roteador-ia-missoes-listam'), true);
    await p.context().close();
  }
} finally { await browser.close(); await a.close(); }
ok('sem-erros-de-console-ou-csp', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(path.join(out, 'browser-b4.json'), JSON.stringify({ checks, generatedAt: new Date().toISOString() }, null, 2));
const fail = checks.filter((c) => !c.pass); console.log(`\n${checks.length - fail.length}/${checks.length} verificações passaram`); process.exit(fail.length ? 1 : 0);

// Chromium real (desktop e celular): Project Factory -> detalhe do projeto (abas) -> Code Workspace (Monaco, arvore, commit, diff, terminal, tarefas, versoes)
// -> importacao de GitHub (servidor simulado local) -> ambientes independentes preservados. Dados sinteticos.
// Uso: NODE_PATH=$(npm root -g) node scripts/browser-workspace-check.mjs -> docs/evidencias/r2-workspace/
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';
import { zip } from '../test/zip-fixture.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/evidencias/r2-workspace'); fs.mkdirSync(out, { recursive: true });
const checks = []; const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };
const ZIP = zip([{ name: 'acme-demo-abc1234/package.json', data: '{"name":"demo"}' }, { name: 'acme-demo-abc1234/index.js', data: 'console.log(1);\n' }, { name: 'acme-demo-abc1234/.env', data: 'A=1' }]);
const mock = http.createServer((req, res) => { if (/\/repos\/acme\/demo\/zipball/.test(req.url)) { res.writeHead(200, { 'content-type': 'application/zip' }); return res.end(ZIP); } res.writeHead(404); res.end(); });
await new Promise((r) => mock.listen(0, '127.0.0.1', r));
const a = await bootApi({ serverOpts: { background: true } }); a.engine.runtimeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-wsb-')); a.engine.sourceBases = { github: `http://127.0.0.1:${mock.address().port}` };
const browser = await chromium.launch(); const errors = [];
async function session(opts, label) { const ctx = await browser.newContext({ deviceScaleFactor: 1, ...opts }); const page = await ctx.newPage(); page.dialogs = []; page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`)); page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(`${label}: ${m.text()}`); }); page.on('dialog', async (d) => { page.dialogs.push(d.message()); await (page.dialogMode === 'dismiss' ? d.dismiss() : d.accept(page.dialogValue)); }); return page; }
const login = async (page, user) => { await page.fill('#user', user); await page.fill('#password', a.pw); await page.click('#login-btn'); await page.waitForSelector('#workspace:not([hidden])'); };
const url = (p) => new URL(p.url()).pathname; const shot = (p, n) => p.screenshot({ path: path.join(out, n) }); const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const tok = await a.login('owner-a'); const api = async (m, p, body) => (await a.call(m, p, { token: tok, body })).json;
const co = await api('POST', '/api/product-tree/nodes', { kind: 'company', name: 'Tentacle' });
const repo = await api('POST', '/api/repositories', { url: 'https://github.com/tentacle/pay', visibility: 'private' });
const runIn = (frame, sel) => frame.locator(sel);
try {
  for (const [label, opts] of [['desktop', { viewport: { width: 1360, height: 900 }, colorScheme: 'dark' }], ['mobile', { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, colorScheme: 'light' }]]) {
    const p = await session(opts, label); const L = (s) => `${label}-${s}`; const name = `Pay ${label}`;
    await p.goto(`${a.base}/tdc/code/project-factory`); await login(p, 'owner-a'); await p.locator('#view h1', { hasText: 'Project Factory' }).waitFor();
    ok(L('factory-deep-link-autenticado'), url(p) === '/tdc/code/project-factory', url(p));
    await p.fill('#fc-name', name); await p.selectOption('#fc-tpl', 'node-api'); await p.fill('#fc-obj', 'Cobrar com segurança'); await p.fill('#fc-brief', 'Briefing do projeto'); await p.fill('.rq-t', 'Responder /healthz'); await p.fill('.rq-a', 'GET /healthz = 200'); await p.fill('#fc-in', 'API'); await p.fill('#fc-out', 'Painel');
    await p.selectOption('#fc-parent', { label: 'company: Tentacle' }); await p.selectOption('#fc-repo', { index: 1 }); await shot(p, `${label}-1-factory.png`);
    await p.click('#fc-go'); await p.locator('#open-ws').waitFor(); const pid = url(p).split('/').pop();
    ok(L('factory-cria-e-abre-detalhe-do-projeto'), /^prj_/.test(pid) && url(p) === `/tdc/painel/project-registry/${pid}`, url(p));
    ok(L('detalhe-mostra-posicao-na-product-tree-e-plano-honesto'), (await p.locator('.crumbs').innerText()).includes('Tentacle') && (await p.locator('#plan li[data-state=feito]').count()) === 5 && (await p.locator('#plan li[data-state=pendente]').count()) === 7);
    await shot(p, `${label}-2-detalhe.png`); ok(L('sem-rolagem-horizontal-detalhe'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    for (const [tab, expect] of [['files', 'src/index.js'], ['versions', 'Project Factory: modelo'], ['links', 'Repositório'], ['envs', 'Sandbox'], ['repos', 'pay'], ['history', 'project.create'], ['settings', 'Arquivamento']]) { await p.locator(`.tab[data-tab=${tab}]`).click(); await p.waitForURL(`**/${pid}/${tab}`); await p.locator('.tabpanel', { hasText: expect }).waitFor(); }
    ok(L('abas-do-detalhe-tem-rota-propria-e-conteudo'), true);
    // recarregar mantem a aba pelo deep link (apos novo login)
    await p.goto(`${a.base}/tdc/painel/project-registry/${pid}/versions`); await login(p, 'owner-a'); await p.locator('.tabpanel', { hasText: 'Project Factory: modelo' }).waitFor(); ok(L('deep-link-da-aba-restaura-destino'), url(p).endsWith(`/${pid}/versions`));
    // vinculo de modulo
    const modId = (await api('POST', '/api/projects', { name: `Mod ${label}`, kind: 'module' })).id;
    await p.locator('.tab[data-tab=links]').click(); await p.locator('#lk-add').waitFor(); await p.selectOption('#lk-kind', 'module'); await p.locator('#lk-ref option').first().waitFor({ state: 'attached' }); await p.click('#lk-add'); await p.locator('[data-kind=module]').waitFor(); ok(L('vinculo-de-modulo-pela-interface'), (await p.locator('[data-kind=module]').innerText()).includes(`Mod ${label}`));
    // ===== Code Workspace =====
    await p.locator('#open-ws').click().catch(async () => { await p.locator('.tab[data-tab=overview]').click(); await p.locator('#open-ws').click(); });
    await p.waitForURL(`**/tdc/code/code-workspace/${pid}`); const frame = p.frameLocator('#ws-frame'); await frame.locator('.monaco-editor, #ed').first().waitFor({ timeout: 20000 });
    await p.locator('.tn', { hasText: 'index.js' }).click(); await frame.locator('.monaco-editor .view-lines').first().waitFor({ timeout: 20000 });
    ok(L('monaco-abre-arquivo-da-arvore'), (await frame.locator('.monaco-editor .view-lines').first().innerText()).includes('createServer') || (await frame.locator('.monaco-editor .view-lines').first().innerText()).includes('handler'));
    await frame.locator('.monaco-editor .view-lines').first().click(); await p.keyboard.press('Control+End'); await p.keyboard.type('\n// editado no workspace'); await p.locator('#ws-tabs', { hasText: '●' }).waitFor();
    ok(L('edicao-marca-arquivo-nao-salvo'), true);
    p.dialogMode = 'dismiss'; await p.locator('#nav-home').click().catch(() => {}); await p.waitForTimeout(300); ok(L('sair-com-alteracao-pede-confirmacao'), p.dialogs.some((m) => /não enviado|não salv/i.test(m)) && url(p).includes('code-workspace'), p.dialogs.join('|').slice(0, 80)); p.dialogMode = 'accept';
    await p.locator('#ws-compare').click(); await frame.locator('.monaco-diff-editor').waitFor({ timeout: 10000 }); ok(L('comparar-abre-diff-do-monaco'), true); await shot(p, `${label}-3-workspace-diff.png`);
    await p.locator('.tn', { hasText: 'index.js' }).click(); await frame.locator('.monaco-editor .view-lines').first().waitFor();
    await p.fill('#ws-msg', 'edição pelo workspace'); await p.click('#ws-save'); await p.waitForFunction(() => !document.querySelector('#ws-tabs')?.innerText.includes('●'), null, { timeout: 8000 });
    const lg = await api('GET', `/api/projects/${pid}/ws/log`); ok(L('salvar-cria-commit-versionado'), lg[0].message === 'edição pelo workspace' && lg.length === 3, lg[0].message);
    const f = await api('GET', `/api/projects/${pid}/ws/file?path=src/index.js`); ok(L('conteudo-salvo-confere'), f.content.includes('// editado no workspace'));
    // terminal
    const term = async (c) => { await p.fill('#term-in', c); await p.press('#term-in', 'Enter'); await p.waitForFunction((x) => document.querySelector('#term-out').innerText.includes(`$ ${x}`) && /\[(ok|failed|error|timeout)/.test(document.querySelector('#term-out').innerText.split(`$ ${x}`).pop()), c, { timeout: 15000 }); return (await p.locator('#term-out').innerText()).split(`$ ${c}`).pop(); };
    ok(L('terminal-executa-teste-real-do-modelo'), /pass 1/.test(await term('test')) );
    ok(L('terminal-node-check-valida-sintaxe'), /sintaxe válida/.test(await term('node --check src/index.js')));
    await p.fill('#term-in', 'rm -rf /'); await p.press('#term-in', 'Enter'); await p.waitForFunction(() => /não autorizado|não usa shell/i.test(document.querySelector('#flash')?.innerText ?? ''), null, { timeout: 5000 }).catch(() => {}); ok(L('terminal-recusa-comando-fora-da-lista'), /autorizado|shell/i.test(await p.locator('#flash').innerText()), await p.locator('#flash').innerText());
    await p.locator('[data-ptab=tasks]').click(); await p.fill('#tk-name', 'verificar'); await p.fill('#tk-cmd', 'node --check src/index.js'); await p.click('#tk-save'); await p.locator('.row', { hasText: 'verificar' }).waitFor(); await p.locator('.row', { hasText: 'verificar' }).getByRole('button', { name: 'Executar' }).click(); await p.waitForFunction(() => document.querySelector('#term-out')?.innerText.includes('sintaxe válida'), null, { timeout: 10000 }); ok(L('tarefa-salva-executa-pelo-terminal'), true);
    await p.locator('[data-ptab=hist]').click(); await p.locator('.row[data-commit]').first().getByRole('button').first().click(); await p.locator('#ws-diff .dl-add').first().waitFor(); ok(L('versoes-mostram-diff-do-commit'), (await p.locator('#ws-diff').innerText()).includes('editado no workspace'));
    await shot(p, `${label}-4-workspace.png`); ok(L('sem-rolagem-horizontal-workspace'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    ok(L('publicar-fica-desabilitado-com-motivo-e-previa-esta-ativa'), (await p.locator('#ws-publish').isDisabled()) && !(await p.locator('#ws-preview').isDisabled()) && Boolean(await p.locator('#ws-publish').getAttribute('title')));
    // ambientes independentes preservados
    await p.goto(`${a.base}/tdc/ambientes/sandbox`).catch(() => {}); await login(p, 'owner-a').catch(() => {}); await p.locator('.menu .gname', { hasText: 'Ambiente Sandbox' }).waitFor({ state: 'attached' }); ok(L('ambiente-sandbox-continua-independente'), url(p) === '/tdc/ambientes/sandbox');
    // importacao GitHub (simulado)
    if (label === 'desktop') {
      await p.goto(`${a.base}/tdc/painel/import`).catch(() => {}); await login(p, 'owner-a').catch(() => {}); await p.locator('#gh-url').waitFor(); await p.fill('#gh-url', 'https://github.com/acme/demo'); await p.fill('#gh-ref', 'main'); await p.click('#gh-go'); await p.locator('#imp-remote').waitFor();
      const t = await p.locator('#imp-preview-box').innerText(); ok('desktop-importar-github-gera-previa-com-fonte-e-segredo-barrado', /acme\/demo@main/.test(t) && /\.env/.test(t) && /project/.test(t), t.replace(/\s+/g, ' ').slice(0, 140));
      await p.fill('#imp-name', 'Demo GitHub'); await p.click('#imp-confirm'); await p.locator('#transfers', { hasText: 'Concluída' }).waitFor({ timeout: 8000 });
      const ps = await api('GET', '/api/projects'); const dp = ps.find((x) => x.name === 'Demo GitHub'); const wf = await api('GET', `/api/projects/${dp.id}/ws/files`); ok('desktop-import-github-entra-no-workspace-versionado', wf.files.map((x) => x.path).join() === 'index.js,package.json', wf.files.map((x) => x.path).join());
      await shot(p, 'desktop-5-importacao-github.png');
    }
  }
} finally { await browser.close(); await a.close(); mock.close(); }
ok('sem-erros-de-pagina-ou-csp', errors.length === 0, errors.join(' | ').slice(0, 400));
fs.writeFileSync(path.join(out, 'browser-workspace.json'), JSON.stringify({ generatedAt: new Date().toISOString(), synthetic: true, githubSource: 'servidor simulado local (sem prova contra o GitHub real)', checks }, null, 2));
console.log(`\n${checks.filter((c) => c.pass).length}/${checks.length} verificações`); process.exit(checks.every((c) => c.pass) ? 0 : 1);

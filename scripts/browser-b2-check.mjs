// Chromium real (desktop e celular): Module/API/Panel/UI-UX Studio, Version Center (+distribuicao), Terminal Center (isolamento), previa no workspace,
// AI Orchestrator/Chat Studio (estado honesto sem chave; provedor de TESTE rotulado) e centrais de agentes. Dados sinteticos.
// Uso: NODE_PATH=$(npm root -g) node scripts/browser-b2-check.mjs -> docs/evidencias/r3-bloco2/
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';
import { createUser } from '../test/identity-shim.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/evidencias/r3-bloco2'); fs.mkdirSync(out, { recursive: true });
const checks = []; const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };
const a = await bootApi({ serverOpts: { background: true } }); a.engine.runtimeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-b2b-'));
a.users['approver-a'] = { ...createUser(a.engine.db, { id: 'approver-a', orgId: 'org-a', kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: 'org-a' };
const tok = await a.login('owner-a'); const api = async (m, p, body) => { const r = await a.call(m, p, { token: tok, body }); if (r.status >= 400) throw new Error(`${m} ${p} ${r.status} ${r.text}`); return r.json; };
const FAKE = { name: 'teste-injetado', kind: 'simulated', costClass: 'zero', modelVersion: 'fake', async complete() { return { text: 'Resposta de TESTE sobre o arquivo.', usage: { in: 40, out: 10 }, model: 'fake/free-1' }; }, async catalog() { return new Map([['fake/free-1', { free: true, params: [] }]]); } };
const browser = await chromium.launch(); const errors = [];
const url = (p) => new URL(p.url()).pathname; const shot = (p, n) => p.screenshot({ path: path.join(out, n) }); const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function session(opts) { const ctx = await browser.newContext({ deviceScaleFactor: 1, ...opts }); const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); page.on('dialog', (d) => d.accept(page.nextPrompt ?? '')); return page; }
const login = async (page, user) => { await page.fill('#user', user); await page.fill('#password', a.pw); await page.click('#login-btn'); await page.waitForSelector('#workspace:not([hidden])'); };
const go = async (p, path_) => { await p.goto(`${a.base}${path_}`); if (await p.locator('#user').isVisible().catch(() => false)) await login(p, 'owner-a'); };
const seed = await api('POST', '/api/projects', { name: 'Loja Demo', kind: 'project' });
await api('POST', `/api/projects/${seed.id}/ws/commit`, { message: 'base', changes: [{ op: 'write', path: 'server.js', content: "require('node:http').createServer((q,r)=>{if(q.url==='/healthz'){r.end('ok');return;}r.setHeader('content-type','text/html');r.end('<h1>Loja</h1>');}).listen(Number(process.env.PORT),'127.0.0.1');\n" }, { op: 'write', path: 'a.test.js', content: 'process.exit(0)\n' }] });
try {
  for (const [label, opts] of [['desktop', { viewport: { width: 1360, height: 900 }, colorScheme: 'dark' }], ['mobile', { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, colorScheme: 'light' }]]) {
    const p = await session(opts); const L = (s) => `${label}-${s}`; const sfx = label === 'desktop' ? 'a' : 'b';
    // ---- API Studio
    await go(p, '/tdc/code/api-studio'); await p.locator('#view h1', { hasText: 'API Studio' }).waitFor(); await p.fill('#st-id', `pedidos-${sfx}`); await p.click('#st-new'); await p.click('#st-validate'); await p.waitForFunction(() => /válido/.test(document.querySelector('#flash')?.innerText ?? ''));
    await p.click('#st-save'); await p.locator('.row[data-id]', { hasText: `pedidos-${sfx}` }).waitFor(); ok(L('api-studio-valida-e-salva-como-arquivo-do-workspace'), (await api('GET', `/api/projects/${seed.id}/ws/files`)).files.some((f) => f.path === `studio/api/pedidos-${sfx}.openapi.json`));
    await p.click('#st-cases'); await p.locator('#st-out', { hasText: 'caso(s) de contrato' }).waitFor(); ok(L('api-studio-gera-casos-de-contrato'), true); await shot(p, `${label}-1-api-studio.png`);
    await p.fill('#st-doc', '{ "openapi": "2.0" }'); await p.click('#st-validate'); await p.locator('#st-out .findings li.error').first().waitFor(); ok(L('api-studio-mostra-erros-do-documento-invalido'), true);
    ok(L('api-studio-sem-rolagem-horizontal'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    // ---- Module Studio
    await go(p, '/tdc/code/module-studio'); await p.fill('#st-id', `vendas-${sfx}`); await p.click('#st-new'); await p.click('#st-save'); await p.locator('.row[data-id]', { hasText: `vendas-${sfx}` }).waitFor(); await p.click('#st-check'); await p.locator('#st-out', { hasText: 'Verificação do projeto' }).waitFor(); ok(L('module-studio-salva-e-verifica-o-projeto'), true); await shot(p, `${label}-2-module-studio.png`);
    // ---- Panel Studio (painel com widget de texto + preview)
    await go(p, '/tdc/code/panel-studio'); await p.fill('#st-id', `resumo-${sfx}`); await p.click('#st-new'); await p.click('#st-save'); await p.locator('.row[data-id]', { hasText: `resumo-${sfx}` }).waitFor(); await p.click('#st-prev'); const fr = p.frameLocator('#st-frame'); await fr.locator('h2').waitFor(); ok(L('panel-studio-previa-em-iframe-sandbox'), (await p.locator('#st-frame').getAttribute('sandbox')) === '' && (await fr.locator('h2').innerText()).includes('resumo'));
    // ---- UI/UX Studio
    await go(p, '/tdc/design/ui-ux-studio'); await p.fill('#st-id', `marca-${sfx}`); await p.click('#st-new'); await p.click('#st-save'); await p.locator('.row[data-id]', { hasText: `marca-${sfx}` }).waitFor(); await p.click('#st-css'); await p.locator('#st-out', { hasText: '--color-destaque' }).waitFor(); ok(L('ux-studio-exporta-css-e-contraste-wcag'), /:1/.test(await p.locator('#st-out').innerText())); await shot(p, `${label}-3-ux-studio.png`);
    // ---- Terminal Center
    await go(p, '/tdc/infra/terminal-center'); await p.locator('#tc-guarantees').waitFor(); ok(L('terminal-center-mostra-rede-isolada'), /Rede isolada/.test(await p.locator('#view').innerText()));
    await p.fill('#tc-cmd', 'help'); await p.click('#tc-run'); await p.waitForFunction(() => /rede: netns/.test(document.querySelector('#tc-out')?.innerText ?? ''), null, { timeout: 15000 }); ok(L('terminal-center-executa-no-namespace-de-rede-vazio'), true); await shot(p, `${label}-4-terminal-center.png`);
    // ---- Version Center
    await go(p, '/tdc/custodia/version-center'); await p.locator('#ver-overview').waitFor(); p.nextPrompt = `rc-${sfx}`; await p.locator('.row[data-commit]').first().getByRole('button', { name: 'Candidata' }).click(); await p.locator('.chip', { hasText: `Candidata rc-${sfx}` }).first().waitFor(); ok(L('version-center-marca-candidata'), true);
    await go(p, "/tdc/custodia/version-center"); await p.locator('#ver-overview').waitFor(); p.nextPrompt = 'testing'; await p.locator('.row[data-commit]').first().getByRole('button', { name: 'Distribuir (teste)' }).click(); await p.locator('#ver-out', { hasText: 'Token (mostrado UMA vez' }).waitFor(); ok(L('version-center-gera-distribuicao-privada-com-token-unico'), /tdcd_/.test(await p.locator('#ver-out').innerText())); await shot(p, `${label}-5-version-center.png`);
    ok(L('version-center-sem-rolagem-horizontal'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    // ---- Preview no workspace
    await go(p, `/tdc/code/code-workspace/${seed.id}`); await p.locator('#ws-preview').waitFor(); await p.click('#ws-preview'); await p.waitForFunction(() => /prévia server\.js/.test(document.querySelector('#term-out')?.innerText ?? '') && /\[ok\]/.test(document.querySelector('#term-out')?.innerText ?? ''), null, { timeout: 25000 }); ok(L('workspace-executa-previa-contida-sem-rede'), /rede: netns/.test(await p.locator('#term-out').innerText()) && /<h1>Loja<\/h1>/.test(await p.locator('#term-out').innerText())); await shot(p, `${label}-6-workspace-previa.png`);
    // ---- AI + Chat (estado honesto sem chave)
    await go(p, '/tdc/profissionais/ai-orchestrator'); await p.locator('#ai-state').waitFor(); ok(L('ai-orchestrator-sem-chave-diz-needs_credential'), (await p.locator('#ai-state').innerText()) === 'needs_credential' && /indisponível/.test(await p.locator('#ai-banner').innerText()));
    await go(p, '/tdc/code/chat-studio'); await p.locator('#ai-banner').waitFor(); ok(L('chat-studio-sem-chave-mostra-indisponibilidade'), /indisponível/.test(await p.locator('#ai-banner').innerText())); await shot(p, `${label}-7-ai-sem-chave.png`);
    // ---- Agentes
    await go(p, '/tdc/profissionais/agent-factory'); await p.fill('#ag-name', `Agente ${label}`); await p.selectOption('#ag-base', 'qa'); await p.click('#ag-create'); await p.locator('.row[data-agent]', { hasText: `Agente ${label}` }).waitFor(); ok(L('agent-factory-cria-agente-em-rascunho'), /draft/.test(await p.locator('.row[data-agent]', { hasText: `Agente ${label}` }).innerText())); await shot(p, `${label}-8-agent-factory.png`);
    await go(p, '/tdc/profissionais/skill-center'); await p.click('#sk-seed').catch(() => {}); await p.locator('.row[data-skill]').first().waitFor(); ok(L('skill-center-importa-inventario-sem-promover'), (await p.locator('.row[data-skill] .state', { hasText: 'comprovada' }).count()) === 0);
    await go(p, '/tdc/profissionais/supervision-center'); await p.locator('h1', { hasText: 'Supervision Center' }).waitFor(); ok(L('supervision-center-abre'), true);
    await go(p, '/tdc/profissionais/evaluation-center'); await p.locator('#ev-score').waitFor(); ok(L('evaluation-center-mostra-nota-por-evidencia'), /Nota:/.test(await p.locator('#ev-score').innerText()));
    await go(p, '/tdc/profissionais/training-center'); await p.locator('h1', { hasText: 'Training Center' }).waitFor(); await go(p, '/tdc/profissionais/team-assignment'); await p.locator('h1', { hasText: 'Team Assignment' }).waitFor(); ok(L('training-e-team-assignment-abrem'), true);
    ok(L('sem-rolagem-horizontal-agentes'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    if (label === 'desktop') { // chat com provedor de TESTE rotulado
      a.engine.aiProvider = FAKE; const c = await api('POST', '/api/conversations', { projectId: seed.id, title: 'Conversa de teste' });
      await go(p, '/tdc/code/chat-studio'); await p.locator(`.row[data-conv="${c.id}"] button`).click(); await p.fill('#ch-files', 'server.js'); await p.fill('#ch-msg', 'O que faz este arquivo?'); await p.click('#ch-send'); await p.locator('.chat-msg.assistant', { hasText: 'Resposta de TESTE' }).waitFor(); ok('desktop-chat-envia-contexto-e-rotula-provedor-simulado', /simulated/.test(await p.locator('#flash').innerText()) && /1 arquivo/.test(await p.locator('#flash').innerText()), await p.locator('#flash').innerText()); await shot(p, 'desktop-9-chat.png');
      a.engine.aiProvider = null;
    }
    await p.context().close();
  }
} finally { await browser.close(); await a.close(); }
ok('sem-erros-de-console-ou-csp', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(path.join(out, 'browser-b2.json'), JSON.stringify({ checks, generatedAt: new Date().toISOString() }, null, 2));
const fail = checks.filter((c) => !c.pass); console.log(`\n${checks.length - fail.length}/${checks.length} verificações passaram`); process.exit(fail.length ? 1 : 0);

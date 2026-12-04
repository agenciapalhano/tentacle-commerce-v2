// Verificacao em Chromium real (desktop e celular) da fundacao de navegacao: rotas reais, historico, deep link, voltar contextual, contexto,
// ambientes independentes, estados de erro e guarda de trabalho nao salvo. Dados sinteticos, servidor local privado.
// Uso: NODE_PATH=$(npm root -g) node scripts/browser-nav-check.mjs   -> docs/evidencias/r2-navegacao/
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/evidencias/r2-navegacao'); fs.mkdirSync(out, { recursive: true });
const checks = []; const toSpec = (page) => page.evaluate(() => { const to = `${location.pathname}/especificacao`; history.pushState({ i: 99, from: location.pathname, ctx: {} }, '', to); dispatchEvent(new PopStateEvent('popstate', { state: history.state })); });
const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };
const a = await bootApi({ serverOpts: { background: true } });
const browser = await chromium.launch();
const errors = [];
async function session(opts, label) {
  const ctx = await browser.newContext({ deviceScaleFactor: 1, ...opts }); const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`${label}: ${e.message}`)); page.on('console', (m) => { if (/Content Security Policy|Refused to/i.test(m.text())) errors.push(`${label}: ${m.text()}`); });
  return page;
}
const login = async (page, user) => { await page.fill('#user', user); await page.fill('#password', a.pw); await page.click('#login-btn'); await page.waitForSelector('#workspace:not([hidden])'); };
const url = (page) => new URL(page.url()).pathname;
const h1 = (page) => page.locator('#view h1').first().innerText();
const menu = (page, label) => page.locator('.menu .mi.sub', { hasText: label }).first();
const shot = (page, name) => page.screenshot({ path: path.join(out, name) });
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
try {
  // ===== DESKTOP =====
  const d = await session({ viewport: { width: 1360, height: 900 }, colorScheme: 'dark' }, 'desktop');
  await d.goto(`${a.base}/`); await login(d, 'owner-a');
  ok('nav-login-abre-painel-geral-em-rota-real', url(d) === '/tdc/painel' && (await h1(d)) === 'Painel Geral', `URL ${url(d)}`);
  await shot(d, 'nav-1-painel-geral.png');

  await menu(d, 'Sandbox').click(); await d.locator('#view h1', { hasText: 'Sandbox' }).waitFor();
  ok('nav-ambiente-sandbox-tem-rota-e-menu-proprios', url(d) === '/tdc/ambientes/sandbox' && (await d.locator('.menu .gname', { hasText: 'Ambiente Sandbox' }).count()) === 1 && (await d.locator('.menu .mi.sub', { hasText: 'Trabalhos' }).count()) === 0, 'menu vertical do ambiente substitui o menu global');
  await shot(d, 'nav-2-sandbox-independente.png');
  await menu(d, 'Projetos e versões').click(); await d.waitForURL('**/tdc/ambientes/sandbox/projetos');
  await menu(d, 'Execução e logs').click(); await d.waitForURL('**/tdc/ambientes/sandbox/execucao');
  await d.goBack(); await d.waitForURL('**/tdc/ambientes/sandbox/projetos'); const backUrl = url(d);
  await d.goForward(); await d.waitForURL('**/tdc/ambientes/sandbox/execucao');
  ok('nav-historico-voltar-e-avancar-do-navegador', backUrl === '/tdc/ambientes/sandbox/projetos' && url(d) === '/tdc/ambientes/sandbox/execucao', 'back/forward restauram a página do ambiente');

  await menu(d, 'Outros ambientes').count(); await d.locator('.menu .mi.sub', { hasText: 'Testing' }).first().click(); await d.waitForURL('**/tdc/ambientes/testing');
  ok('nav-testing-tem-itens-proprios-e-sandbox-nao', (await d.locator('.menu .mi.sub', { hasText: 'Casos e matriz' }).count()) === 1, 'Casos e matriz existe só no ambiente Testing');
  await d.locator('.menu .mi.sub', { hasText: 'Casos e matriz' }).click(); await d.locator('h1', { hasText: 'Testing Center' }).waitFor();
  ok('nav-visao-legada-vive-sob-caminho-canonico', url(d) === '/tdc/ambientes/testing/tests', 'matriz de testes preservada, agora em rota própria');
  await shot(d, 'nav-3-testing-casos.png');

  // deep link + recarga: a sessao vive so na memoria (decisao de seguranca); apos recarregar e entrar, o destino da URL e restaurado
  await d.goto(`${a.base}/tdc/ambientes/staging/execucao`); await d.waitForSelector('#login:not([hidden])');
  ok('nav-deep-link-sem-sessao-pede-login-sem-expor-dados', !(await d.locator('body').innerText()).includes('Staging') || (await d.locator('#workspace').isHidden()), 'a página de login aparece; nenhum dado do destino é carregado');
  await login(d, 'owner-a'); await d.locator('#view h1', { hasText: 'Staging' }).waitFor();
  ok('nav-recarregar-e-link-direto-restauram-o-destino', url(d) === '/tdc/ambientes/staging/execucao', 'após entrar, abre exatamente o endereço pedido');

  // central, capacidade, filtro persistente e voltar contextual
  await d.locator('.menu .mi.sub', { hasText: 'Voltar ao Painel Geral' }).click(); await d.waitForURL('**/tdc/painel');
  await d.locator('.menu .mi.sub', { hasText: 'Infraestrutura' }).first().click(); await d.locator('#view h1', { hasText: 'Infraestrutura' }).waitFor();
  await shot(d, 'nav-4-central-custodia.png');
  await d.locator('.card', { hasText: 'Cloud Terminal Engine' }).click(); await d.locator('#view h1', { hasText: 'Cloud Terminal Engine' }).waitFor();
  // A capacidade ganhou tela funcional propria; os 4 estados separados ficam na pagina de especificacao e contrato da mesma capacidade (navegacao no cliente: a sessao vive so na memoria).
  await toSpec(d); await d.locator('#view h1', { hasText: 'Cloud Terminal Engine' }).waitFor();
  const estados = await d.locator('.states .gauge').count(); const sepText = await d.locator('.states').innerText();
  ok('nav-capacidade-separa-implementacao-interface-teste-homologacao', estados === 4 && /Homologação operacional/.test(sepText) && /Não homologada/.test(sepText), '4 dimensões separadas; nenhuma capacidade aparece homologada');
  const firstEntry = (await d.locator('.nav-entry').first().innerText()).split(/\s+/).find((w) => w.length > 4) ?? 'Cloud'; await d.fill('#cap-filter', firstEntry); await d.waitForTimeout(150);
  const filtered = await d.locator('.nav-entry').count();
  await d.locator('.menu .mi.sub', { hasText: 'Painel Geral' }).first().click(); await d.waitForURL('**/tdc/painel');
  await d.goBack(); await d.locator('#view h1', { hasText: 'Cloud Terminal Engine' }).waitFor();
  ok('nav-filtro-preservado-ao-voltar', (await d.inputValue('#cap-filter')) === firstEntry && (await d.locator('.nav-entry').count()) === filtered && filtered >= 1, `filtro restaurado (${filtered} entrada)`);
  await shot(d, 'nav-5-capacidade-version-center.png');

  // abrir destino especificado e Voltar contextual
  await d.locator('.menu .mi.sub', { hasText: 'Infraestrutura' }).first().click(); await d.locator('.card', { hasText: 'Cloud Terminal Engine' }).click(); await d.locator('#view h1', { hasText: 'Cloud Terminal Engine' }).waitFor(); await toSpec(d); await d.locator('#view h1', { hasText: 'Cloud Terminal Engine' }).waitFor();
  const origem = url(d); if (await d.locator('#cap-filter').count()) await d.fill('#cap-filter', ''); const abrir = d.locator('.nav-entry .btn.primary').first(); await abrir.waitFor({ timeout: 6000 }).catch(() => {});
  if (await abrir.count()) { await abrir.click(); await d.waitForFunction((o) => location.pathname !== o, origem); const destino = url(d); await d.click('#nav-back'); await d.waitForFunction((o) => location.pathname === o, origem); ok('nav-abrir-destino-e-voltar-contextual', destino !== origem && url(d) === origem, `${origem} → ${destino} → voltar`); }
  else ok('nav-abrir-destino-e-voltar-contextual', false, `nenhum destino navegável em ${url(d)}: ${await d.locator('.nav-entry').count()} entradas`);

  // erro e bloqueio
  await d.evaluate(() => { history.pushState({}, '', '/tdc/nao-existe'); dispatchEvent(new PopStateEvent('popstate', { state: {} })); }); await d.locator('#view h1', { hasText: 'Página não encontrada' }).waitFor();
  ok('nav-endereco-inexistente-informa-e-nao-redireciona', url(d) === '/tdc/nao-existe' && (await d.locator('#view').innerText()).includes('não foi redirecionado'), 'mensagem clara, URL preservada, sem troca silenciosa de projeto');
  await shot(d, 'nav-6-nao-encontrada.png');

  // guarda de trabalho nao salvo
  await d.goto(`${a.base}/`); await login(d, 'owner-a'); await d.locator('.menu .mi.sub', { hasText: 'Novo trabalho' }).click(); await d.fill('#briefing', 'TEXTO-NAO-ENVIADO');
  let dialogs = 0; d.once('dialog', (dl) => { dialogs++; dl.dismiss(); }); await d.locator('.menu .mi.sub', { hasText: 'Trabalhos' }).first().click(); await d.waitForTimeout(250);
  const stayed = (await d.inputValue('#briefing')) === 'TEXTO-NAO-ENVIADO' && url(d).endsWith('/new');
  d.once('dialog', (dl) => { dialogs++; dl.accept(); }); await d.locator('.menu .mi.sub', { hasText: 'Trabalhos' }).first().click(); await d.waitForFunction(() => !location.pathname.endsWith('/new'));
  ok('nav-guarda-de-trabalho-nao-salvo', stayed && dialogs === 2, 'cancelar mantém o texto e a página; confirmar sai');

  // logout limpa navegacao; tema persiste entre rotas
  await d.click('#theme'); const th = await d.evaluate(() => document.documentElement.dataset.theme); await d.locator('.menu .mi.sub', { hasText: 'Sandbox' }).first().click(); await d.waitForURL('**/tdc/ambientes/sandbox');
  ok('nav-tema-claro-escuro-persiste-entre-rotas', (await d.evaluate(() => document.documentElement.dataset.theme)) === th, `tema ${th} mantido`);
  await d.click('#logout'); await d.waitForSelector('#login:not([hidden])');
  ok('nav-logout-limpa-caminho-e-contexto', url(d) === '/' && (await d.evaluate(() => sessionStorage.getItem('tdc.ctx'))) === null, 'URL volta à raiz; contexto removido');

  // teclado
  await login(d, 'owner-a'); await d.focus('.menu .mi.sub'); await d.keyboard.press('Enter'); await d.waitForURL('**/tdc/ambientes/sandbox', { timeout: 5000 }).catch(() => {});
  ok('nav-menu-operavel-por-teclado', url(d) === '/tdc/ambientes/sandbox', `foco no primeiro item do menu e Enter abrem ${url(d)}`);

  // ===== CELULAR =====
  const m = await session({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, colorScheme: 'dark', deviceScaleFactor: 2 }, 'mobile');
  await m.goto(`${a.base}/`); await login(m, 'owner-a');
  const menuCollapsed = await m.locator('#menu.collapsed').count();
  await m.click('#toggle-menu'); await m.locator('.menu .mi.sub', { hasText: 'Staging' }).first().click(); await m.locator('#view h1', { hasText: 'Staging' }).waitFor();
  ok('nav-celular-menu-recolhivel-e-ambiente-abre', menuCollapsed === 1 && url(m) === '/tdc/ambientes/staging', 'menu começa recolhido; item abre o ambiente');
  await shot(m, 'nav-7-mobile-staging.png');
  ok('nav-celular-sem-rolagem-horizontal-ambiente', (await overflow(m)) <= 0, `excesso ${await overflow(m)}px`);
  await m.goto(`${a.base}/tdc/custodia/version-center`); await login(m, 'owner-a'); await m.locator('#view h1', { hasText: 'Version Center' }).waitFor();
  ok('nav-celular-sem-rolagem-horizontal-capacidade', (await overflow(m)) <= 0, `excesso ${await overflow(m)}px`); await shot(m, 'nav-8-mobile-capacidade.png');
  const unnamed = await m.evaluate(() => [...document.querySelectorAll('button, a, input, select, textarea')].filter((e) => e.offsetParent && !(e.getAttribute('aria-label') || e.textContent.trim() || e.labels?.length || e.placeholder)).length);
  ok('nav-celular-controles-com-nome-acessivel', unnamed === 0, `${unnamed} sem nome`);
  ok('nav-sem-violacao-de-csp-nem-erro-de-pagina', errors.length === 0, errors.slice(0, 2).join(' | ') || 'console sem violação de CSP; sem pageerror');
} catch (e) { ok('execucao-sem-excecao', false, e.message.slice(0, 300)); }
fs.writeFileSync(path.join(out, 'browser-nav.json'), JSON.stringify({ ambiente: 'Chromium (Playwright), servidor privado local 127.0.0.1, dados sinteticos', viewport: ['1360x900 desktop', '390x844 celular'], geradoEm: new Date().toISOString(), resultado: checks.every((c) => c.pass) ? 'PASS' : 'FALHOU', checks }, null, 1));
await browser.close(); await a.close();
console.log(`${checks.filter((c) => c.pass).length}/${checks.length}`);
process.exit(checks.every((c) => c.pass) ? 0 : 1);

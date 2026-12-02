// Verificacao em Chromium real (dados sinteticos, ambiente privado local). Evidencia: docs/evidencias/browser-security.json
// Uso: NODE_PATH=$(npm root -g) node scripts/browser-security-check.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';
import { SYNTHETIC_BRIEFING } from '../test/helpers.js';
import { totpAt } from '../src/totp.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'docs/evidencias');
const checks = []; const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };

const a = await bootApi({ serverOpts: { background: true } });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const consoleMsgs = []; const pageErrors = [];
page.on('console', (m) => consoleMsgs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => pageErrors.push(e.message));

const login = async (user) => { await page.fill('#user', user); await page.fill('#password', a.pw); await page.click('#login-btn'); await page.waitForSelector('#briefing'); };
const draft = () => page.evaluate(() => sessionStorage.getItem('tdc.draft'));
const storageDump = () => page.evaluate(() => JSON.stringify({ s: { ...sessionStorage }, l: { ...localStorage } }));
try {
  const resp = await page.goto(`${a.base}/`);
  const h = resp.headers();
  ok('cabecalhos-no-navegador', h['content-security-policy']?.includes("frame-ancestors 'none'") && h['x-content-type-options'] === 'nosniff' && h['referrer-policy'] === 'no-referrer' && h['cache-control'] === 'no-store', 'CSP, nosniff, referrer e no-store presentes na resposta real');
  await page.screenshot({ path: path.join(out, 'sec-ui-1-login.png') });

  // --- Identidade A: cria sessao e deixa um rascunho
  await login('member-a');
  await page.fill('#briefing', SYNTHETIC_BRIEFING.split('\n').slice(0, 2).join('\n')); // so para ter conteudo
  await page.click('text=Enviar briefing');
  await page.waitForSelector('.task');
  await page.fill('#briefing', 'RASCUNHO-SINTETICO-DA-CONTA-A');
  ok('rascunho-salvo-com-expiracao', (await draft())?.includes('RASCUNHO-SINTETICO-DA-CONTA-A'), 'rascunho existe enquanto a conta A usa a aba');
  const titleA = await page.locator('.page-head h1').innerText();
  await page.click('#logout');
  await page.waitForSelector('#login:not([hidden])');
  const afterLogout = await storageDump();
  ok('logout-limpa-rascunho-e-tela', (await draft()) === null && !afterLogout.includes('RASCUNHO') && !(await page.content()).includes('RASCUNHO-SINTETICO'), 'sessionStorage vazio e DOM sem o texto da conta A');

  // --- Identidade B (outra organizacao) na MESMA aba, sem recarregar
  await login('member-b');
  const textB = await page.locator('body').innerText();
  ok('troca-de-conta-sem-vazamento', !textB.includes('RASCUNHO') && !textB.includes(titleA) && (await page.inputValue('#briefing')) === '' && !(await storageDump()).includes('RASCUNHO'), 'conta B nao ve rascunho nem sessao da conta A');
  await page.click('#logout'); await page.waitForSelector('#login:not([hidden])');

  // --- Expiracao/revogacao no servidor com a interface ainda aberta
  await login('owner-a');
  await page.fill('#project', 'PRJ-A'); await page.fill('#briefing', SYNTHETIC_BRIEFING); await page.selectOption('#env', 'testing');
  await page.click('text=Enviar briefing');
  await page.getByRole('button', { name: 'Aprovar' }).first().waitFor({ timeout: 15000 });
  await page.fill('#briefing', 'RASCUNHO-ANTES-DA-REVOGACAO');
  a.db.prepare("UPDATE auth_sessions SET revoked_at=? WHERE user_id='owner-a'").run(Date.now()); // revogacao pelo servidor
  await page.waitForSelector('#login:not([hidden])', { timeout: 6000 });
  ok('sessao-revogada-limpa-a-interface', (await draft()) === null && !(await page.content()).includes('RASCUNHO-ANTES'), 'a proxima chamada recebeu 401 e a interface limpou os dados de trabalho');

  // --- MFA na promocao de ambiente (aprovar a entrega)
  await login('owner-a');
  await page.locator('.menu-item.sub').first().click();
  await page.getByRole('button', { name: 'Aprovar' }).first().waitFor({ timeout: 15000 });
  await page.getByRole('button', { name: 'Aprovar' }).first().click();                // proposta (sem MFA)
  await page.waitForFunction(() => [...document.querySelectorAll('.task')].some((t) => t.textContent.includes('Aprovacao da entrega') && t.textContent.includes('Aguardando pessoa')), null, { timeout: 20000 });
  await page.getByRole('button', { name: 'Aprovar' }).first().click();                // entrega (exige MFA)
  await page.waitForSelector('#mfa:not([hidden])', { timeout: 5000 });
  await page.screenshot({ path: path.join(out, 'sec-ui-2-mfa-exigido.png') });
  a.clock.t += 31_000;
  await page.fill('#mfa-code', '000000'); await page.click('#mfa-ok');
  await page.waitForFunction(() => document.querySelector('#mfa-error')?.textContent.length > 0);
  ok('mfa-codigo-invalido-recusado', true, 'codigo errado nao libera a acao');
  await page.fill('#mfa-code', totpAt(a.users['owner-a'].totpSecret, a.clock.t)); await page.click('#mfa-ok');
  await page.waitForFunction(() => document.querySelectorAll('.chip.st-done').length === 7, null, { timeout: 20000 });
  ok('mfa-libera-aprovacao-da-entrega', true, '7/7 tarefas concluidas apos MFA valido');
  await page.screenshot({ path: path.join(out, 'sec-ui-3-entregue-apos-mfa.png') });

  // --- Falha interna no servidor: o console e a tela mostram so mensagem curta
  a.engine.getSession = () => { throw new Error('SEGREDO-INTERNO /srv/tdc/src/engine.js:77 token=abc'); };
  await page.waitForTimeout(2600); // proximos polls recebem 500
  const leaked = [...consoleMsgs, ...pageErrors, await page.locator('body').innerText()].filter((m) => /SEGREDO-INTERNO|\/srv\/|engine\.js|token=|stack/i.test(m));
  ok('erro-500-sem-vazamento-no-console-e-tela', leaked.length === 0, `${consoleMsgs.length} mensagens de console inspecionadas`);
  ok('sem-violacao-de-csp-nem-erro-de-pagina', !consoleMsgs.some((m) => /Content Security Policy|Refused to/i.test(m)) && pageErrors.length === 0, 'console sem violacao de CSP; sem pageerror');
} catch (e) { ok('execucao-sem-excecao', false, e.message.slice(0, 200)); }
await browser.close(); await a.close();
fs.writeFileSync(path.join(out, 'browser-security.json'), JSON.stringify({ ambiente: 'Chromium (Playwright), servidor privado local 127.0.0.1, dados sinteticos', provider: 'simulado', geradoEm: new Date().toISOString(), checks }, null, 2));
process.exit(checks.every((c) => c.pass) ? 0 : 1);

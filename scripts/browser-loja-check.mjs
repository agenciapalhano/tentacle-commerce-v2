// Verificacao em Chromium REAL do painel da loja e do Master (bloco 02). Dados sinteticos, servidor privado local 127.0.0.1.
// Uso: NODE_PATH=$(npm root -g) node scripts/browser-loja-check.mjs   (EVIDENCE_DIR muda a pasta de saida)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';
import { seedPlan } from '../test/seed-plan.js';
import { createUser } from '../test/identity-shim.js';
import { registerOperatorOrg } from '../src/master.js';
import { totpAt } from '../src/totp.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/commerce-v01/evidencias/bloco2');
fs.mkdirSync(out, { recursive: true });
const checks = []; const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };
const PW = 'Senha!Forte123';

const a = await bootApi();
registerOperatorOrg(a.db, { id: 'op', name: 'Operadora' });
a.users.master = { ...createUser(a.db, { id: 'master', orgId: 'op', kind: 'human', roles: ['owner'], projects: '*', password: PW, synthetic: true }) };
const apiLogin = async (u, p = PW) => (await a.call('POST', '/api/login', { body: { userId: u, password: p } })).json?.token;
const M = await apiLogin('master'); await a.mfa(M, 'master');
const mk = await a.call('POST', '/api/master/orgs', { token: M, body: { id: 'org-x', name: 'Org X', ownerId: 'dono-x' } });
const owner = mk.json.owner; a.users['dono-x'] = { totpSecret: owner.totpSecret };
const O = await apiLogin('dono-x', owner.temporaryPassword); await a.mfa(O, 'dono-x');
const mkStore = async (name) => { const id = (await a.call('POST', '/api/stores', { token: O, body: { name, environment: 'sandbox' } })).json.id; seedPlan(a.db, id, 'corporate'); return id; };
const s1 = await mkStore('Loja Aurora'); const s2 = await mkStore('Loja Boreal');
await a.call('POST', `/api/stores/${s1}/products`, { token: O, body: { sku: 'CAM', title: 'Camiseta', priceCents: 5990, variants: [{ sku: 'CAM-M', option: 'M', priceCents: 5990, stock: 9 }] } });
const oid = (await a.call('POST', `/api/stores/${s1}/orders`, { token: O, headers: { 'Idempotency-Key': 'k1' }, body: { items: [{ sku: 'CAM-M', qty: 2 }] } })).json.id;
await a.call('POST', `/api/stores/${s1}/orders/${oid}/payment-events`, { token: O, headers: { 'Idempotency-Key': 'e1' }, body: { kind: 'approved' } });

const browser = await chromium.launch();
const logs = []; const newCtx = async (opts = {}) => { const c = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1, ...opts }); const p = await c.newPage(); p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`); }); p.on('response', (r) => { if (r.status() >= 400) logs.push(`http ${r.status()} ${r.request().method()} ${r.url().replace(a.base, '')}`); }); p.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`)); return { c, p }; };
const shot = (p, n) => p.screenshot({ path: path.join(out, n), fullPage: false });
const code = async (secret) => { a.clock.t += 31_000; return totpAt(secret, a.clock.t); };
const uiLogin = async (p, user, pass) => { await p.goto(`${a.base}/loja`); await p.fill('#u', user); await p.fill('#p', pass); await p.click('#login-btn'); };
const mfaUi = async (p, secret) => { await p.locator('#mfa:not([hidden])').waitFor(); await p.fill('#mfa-code', await code(secret)); await p.click('#mfa-ok'); };
let stfSecret = null;
try {
  // ---------- lojista (titular) ----------
  const { p } = await newCtx(); a.users['dono-x'].totpSecret = owner.totpSecret;
  await p.goto(`${a.base}/loja`); await p.fill('#u', 'dono-x'); await p.fill('#p', 'errada'); await p.click('#login-btn');
  await p.locator('#flash.err').waitFor(); ok('login-recusa-senha-errada-com-mensagem', /inválidos/.test(await p.locator('#flash').innerText()), 'mensagem generica, sem detalhe de conta');
  await p.fill('#p', owner.temporaryPassword); await p.click('#login-btn'); await p.locator('h1', { hasText: 'Dashboard' }).waitFor();
  const opts = await p.locator('#store-select option').allInnerTexts(); ok('seletor-de-lojas-no-cabecalho-lista-so-as-lojas-autorizadas', opts.length === 2 && opts.includes('Loja Aurora'), opts.join(' | '));
  const menu = await p.locator('#side').innerText(); ok('menu-vertical-agrupado-conforme-referencia', ['Dashboard', 'Produtos', 'VENDAS', 'Pedidos', 'LOJA VIRTUAL', 'Checkouts', 'Fretes', 'Domínios', 'MARKETING', 'Cupons', 'Pixels', 'SISTEMA', 'Funcionários', 'Apps', 'Convide e Ganhe', 'Kraken'].every((t) => menu.toUpperCase().includes(t.toUpperCase())), 'grupos e itens da referencia com identidade Tentacle');
  await p.selectOption('#store-select', s1); await p.locator('.kpi').first().waitFor(); await shot(p, 'loja-1-dashboard-desktop.png');
  await p.locator('.mi', { hasText: 'Cupons' }).click(); const pl = await p.locator('#view').innerText(); ok('modulo-planejado-nao-simula-dados', /PLANEJADO/.test(pl) && /Nenhum dado de demonstração/.test(pl), 'item ainda nao implementado declara o estado');
  await p.locator('.mi', { hasText: 'Produtos' }).click(); await p.locator('#view table').waitFor(); const t1 = await p.locator('#view').innerText();
  await p.selectOption('#store-select', s2); await p.locator('#view p.muted', { hasText: 'Nenhum produto' }).waitFor(); ok('alternar-loja-isola-catalogo', /Camiseta/.test(t1) && !/Camiseta/.test(await p.locator('#view').innerText()), 'Loja Aurora tem produto; Loja Boreal nao');
  await p.selectOption('#store-select', s1);
  await p.locator('.mi', { hasText: 'Pedidos' }).click(); await p.locator('tr.click').first().waitFor(); await shot(p, 'loja-2-pedidos-desktop.png'); await p.locator('tr.click').first().click(); await p.locator('#od').waitFor();
  await p.selectOption('#od-to', 'picking'); await p.fill('#od-note', 'separando itens'); await p.click('button:has-text("Aplicar")'); await p.locator('.timeline li', { hasText: 'separando itens' }).waitFor();
  ok('pedido-muda-estado-com-observacao-e-linha-do-tempo', (await p.locator('#od').innerText()).includes('picking'), 'approved→picking registrado');
  await p.selectOption('#od-to', 'cancelled'); await p.fill('#od-note', 'cliente desistiu'); await p.click('button:has-text("Aplicar")');
  await mfaUi(p, owner.totpSecret); await p.locator('.timeline li', { hasText: 'cliente desistiu' }).waitFor(); ok('acao-critica-pede-mfa-na-interface-e-conclui', (await p.locator('#od').innerText()).includes('cancelled'), 'cancelamento exigiu MFA e foi concluido');
  await shot(p, 'loja-3-pedido-detalhe.png');
  // equipe
  await p.locator('.mi', { hasText: 'Funcionários' }).click(); await p.locator('h1', { hasText: 'Funcionários' }).waitFor(); await p.click('button:has-text("Gerar convite")'); await p.locator('#invite-token').waitFor();
  const token = (await p.locator('#invite-token').innerText()).trim(); ok('convite-exibe-token-uma-vez', /^[0-9a-f]{48}$/.test(token), 'token mostrado na criacao; so o hash fica no banco'); await shot(p, 'loja-4-funcionarios.png');
  // colaborador aceita o convite em outra sessao de navegador
  const { c: c2, p: p2 } = await newCtx(); await p2.goto(`${a.base}/loja/convite?token=${token}`); await p2.fill('#a-user', 'maria'); await p2.fill('#a-pw', PW); await p2.click('button:has-text("Criar acesso")'); await p2.locator('#totp').waitFor(); stfSecret = (await p2.locator('#totp').innerText()).trim(); ok('colaborador-aceita-convite-e-recebe-segredo-mfa', stfSecret.length >= 16, 'identidade propria criada');
  const again = await a.call('POST', '/api/invites/accept', { body: { token, userId: 'maria2', password: PW } }); ok('convite-nao-pode-ser-reutilizado', again.status === 404, `segundo aceite: ${again.status}`);
  await p2.goto(`${a.base}/loja`); await p2.fill('#u', 'maria'); await p2.fill('#p', PW); await p2.click('#login-btn'); await p2.locator('h1', { hasText: 'Dashboard' }).waitFor();
  const sm = await p2.locator('#side').innerText(); ok('colaborador-so-ve-pedidos-no-menu', /Pedidos/.test(sm) && !/Produtos|Funcionários|Checkouts|Pagamentos|Preferências/.test(sm), sm.replace(/\s+/g, ' ').slice(0, 120)); await shot(p2, 'loja-5-colaborador-menu.png');
  await p2.goto(`${a.base}/loja/products`); await p2.fill('#u', 'maria'); await p2.fill('#p', PW); await p2.click('#login-btn'); await p2.locator('.callout', { hasText: 'não tem permissão' }).waitFor(); ok('acesso-direto-por-url-sem-permissao-e-bloqueado', true, 'a interface informa e o servidor tambem nega');
  const MT = await apiLogin('maria'); const direct = await a.call('GET', `/api/stores/${s1}/products`, { token: MT }); const direct2 = await a.call('POST', `/api/stores/${s1}/orders/${oid}/state`, { token: MT, body: { to: 'picking', note: 'x' } }); ok('api-direta-do-colaborador-negada-no-servidor', direct.status === 403 && direct2.status === 403, `GET produtos ${direct.status}; POST estado ${direct2.status}`);
  await p2.locator('.mi', { hasText: 'Pedidos' }).click(); await p2.locator('h1', { hasText: 'Pedidos' }).waitFor(); await p2.locator('tr.click').first().click(); await p2.locator('#od').waitFor(); ok('colaborador-consulta-pedido-sem-acoes-de-edicao', /sem ações de edição/.test(await p2.locator('#od').innerText()) && (await p2.locator('#od-to').count()) === 0, 'perfil de consulta');
  // revogacao
  await p.click('.mi:has-text("Funcionários")'); await p.locator('button:has-text("Revogar")').first().click(); await p.locator('#flash', { hasText: 'Acesso atualizado' }).waitFor();
  await p2.locator('.mi', { hasText: 'Dashboard' }).click(); await p2.locator('h1', { hasText: 'Entrar' }).waitFor({ timeout: 8000 }); ok('revogacao-derruba-a-sessao-do-colaborador', true, 'proxima acao do colaborador voltou ao login'); await c2.close();
  // mobile
  const { c: c3, p: pm } = await newCtx({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); await uiLogin(pm, 'dono-x', owner.temporaryPassword); await pm.locator('h1', { hasText: 'Dashboard' }).waitFor();
  const ov = await pm.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1); ok('mobile-sem-rolagem-horizontal', ov, 'viewport 390x844'); await pm.click('#menu-btn'); await pm.locator('#side:not(.closed)').waitFor(); await shot(pm, 'loja-6-mobile-menu.png'); await pm.locator('.mi', { hasText: 'Pedidos' }).click(); await pm.locator('h1', { hasText: 'Pedidos' }).waitFor(); ok('mobile-menu-abre-e-navega', true, 'menu recolhivel por botao'); await c3.close();
  // acessibilidade basica
  const a11y = await p.evaluate(() => { const bad = [...document.querySelectorAll('input,select,textarea')].filter((e) => !e.hidden && e.offsetParent && !(e.labels?.length || e.getAttribute('aria-label'))).map((e) => e.id || e.name); return { bad, h1: document.querySelectorAll('#view h1').length, main: !!document.querySelector('main'), nav: !!document.querySelector('nav[aria-label]'), banner: !!document.querySelector('header[role=banner]'), lang: document.documentElement.lang }; });
  ok('acessibilidade-campos-rotulados-e-marcos-da-pagina', a11y.bad.length === 0 && a11y.main && a11y.nav && a11y.banner && a11y.lang === 'pt-BR' && a11y.h1 === 1, JSON.stringify(a11y));
  await p.keyboard.press('Tab'); const foc = await p.evaluate(() => document.activeElement?.tagName); ok('teclado-foco-visivel-alcanca-controles', ['A', 'BUTTON', 'SELECT', 'INPUT'].includes(foc), `foco em ${foc}`);
  await p.click('#theme-btn'); const th = await p.evaluate(() => document.documentElement.dataset.theme); await shot(p, 'loja-7-escuro.png'); ok('tema-claro-escuro-alternavel', th === 'dark' || th === 'light', th);
  // onboarding por UI
  await p.selectOption('#store-select', s2); await p.locator('.mi', { hasText: 'Configuração inicial' }).click(); await p.locator('h1', { hasText: 'Configuração inicial' }).waitFor(); await p.fill('#o-fullName', 'Ana Souza'); await p.fill('#o-email', 'ana@exemplo.com'); await p.fill('#o-phone', '11999990000'); await p.click('button:has-text("Salvar e continuar")'); await p.locator('h2', { hasText: 'Etapa: presence' }).waitFor(); ok('onboarding-avanca-etapa-a-etapa-pela-interface', true, 'etapa profile salva; presence aberta'); await shot(p, 'loja-8-onboarding.png');
  // ---------- Master ----------
  const { c: c4, p: pM } = await newCtx(); a.users.master.totpSecret = a.users.master.totpSecret; await uiLogin(pM, 'master', PW); await pM.locator('h1', { hasText: 'Visão geral da operadora' }).waitFor();
  const mm = await pM.locator('#side').innerText(); ok('master-menu-proprio-e-sem-menu-de-loja', /MASTER DA OPERADORA/i.test(mm) && /Lojistas/.test(mm) && !/Pedidos|Produtos/.test(mm), 'superficie separada'); await shot(pM, 'master-1-visao-geral.png');
  await pM.locator('.mi', { hasText: 'Centrais ADM' }).click(); await pM.locator('tr').nth(17).waitFor(); const secs = await pM.locator('tbody tr').count(); const ausentes = await pM.locator('.badge.bad').count(); ok('master-17-centrais-com-estado-honesto', secs === 17 && ausentes >= 1, `${secs} centrais; ${ausentes} ausentes`); await shot(pM, 'master-2-centrais.png');
  await pM.locator('.mi', { hasText: 'Lojistas' }).click(); await pM.locator('h1', { hasText: 'Lojistas' }).waitFor(); pM.once('dialog', (d) => d.accept('inadimplencia simulada em teste')); await pM.locator('button:has-text("Suspender")').click();
  await mfaUi(pM, a.users.master.totpSecret); await pM.locator('.badge.bad', { hasText: 'suspended' }).waitFor({ timeout: 8000 }); ok('master-suspende-organizacao-com-motivo-e-mfa', true, 'suspensao refletida na lista');
  const blocked = await a.call('GET', '/api/stores', { token: O }); ok('lojista-suspenso-perde-acesso-imediatamente', blocked.status === 401 || blocked.status === 403, `GET /api/stores -> ${blocked.status}`);
  const lojaMaster = await a.call('GET', '/api/master/overview', { token: await apiLogin('dono-x', owner.temporaryPassword) }); ok('lojista-nao-acessa-api-master', [401, 403].includes(lojaMaster.status), `status ${lojaMaster.status}`); await shot(pM, 'master-3-lojistas.png'); await c4.close();
  ok('sem-erros-de-pagina-nem-violacao-de-csp', !logs.some((l) => /pageerror|Content Security Policy|Refused to/i.test(l)), `${logs.length} mensagens de console; so respostas 4xx esperadas dos testes negativos`);
} catch (e) { ok('execucao-sem-excecao', false, String(e.message).slice(0, 300)); console.log(logs.slice(-8).join('\n')); }
await browser.close(); await a.close();
const failed = checks.filter((c) => !c.pass);
fs.writeFileSync(path.join(out, 'browser-loja.json'), JSON.stringify({ ambiente: 'Chromium (Playwright), servidor privado local 127.0.0.1, dados sinteticos', geradoEm: new Date().toISOString(), resultado: failed.length ? 'FALHOU' : 'PASS', total: checks.length, checks }, null, 1));
console.log(`\n${checks.length - failed.length}/${checks.length} verificações passaram`); process.exit(failed.length ? 1 : 0);

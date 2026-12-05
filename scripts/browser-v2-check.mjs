// Verificacao visual V02 em Chromium REAL: percorre TODAS as paginas/abas do painel /painel (lojista e Master), conta estados de erro,
// exercita fluxos (criar produto, categoria, cupom, pedido, onboarding, Kraken) e gera capturas desktop + mobile para aprovacao.
// Uso: NODE_PATH=$(npm root -g) node scripts/browser-v2-check.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';
import { createUser } from '../test/identity-shim.js';
import { registerOperatorOrg } from '../src/master.js';
import { seedPlan } from '../test/seed-plan.js';
import { STORE } from '../src/web/v2/pages-a.js';
import { STORE_B } from '../src/web/v2/pages-b.js';
import { MASTER } from '../src/web/v2/pages-m.js';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/commerce-v01/evidencias/visual-v02');
fs.mkdirSync(out, { recursive: true });
const checks = []; const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };
const PW = 'Senha!Forte123'; const a = await bootApi();
registerOperatorOrg(a.db, { id: 'op', name: 'Operadora' });
a.users.master = { ...createUser(a.db, { id: 'master', orgId: 'op', kind: 'human', roles: ['owner'], projects: '*', password: PW, synthetic: true }) };
const apiLogin = async (u, p = PW) => (await a.call('POST', '/api/login', { body: { userId: u, password: p } })).json?.token;
const M = await apiLogin('master'); await a.mfa(M, 'master');
const mk = await a.call('POST', '/api/master/orgs', { token: M, body: { id: 'org-v', name: 'Org V', ownerId: 'dono-v' } });
a.users['dono-v'] = { totpSecret: mk.json.owner.totpSecret }; const O = await apiLogin('dono-v', mk.json.owner.temporaryPassword); await a.mfa(O, 'dono-v');
const sid = (await a.call('POST', '/api/stores', { token: O, body: { name: 'Loja Visual', environment: 'sandbox' } })).json.id; seedPlan(a.db, sid, 'corporate');
for (const [sku, t, c, st] of [['CAM-1', 'Camiseta Rubi', 5990, 'active'], ['BON-1', 'Boné Grafite', 3990, 'active'], ['CAN-1', 'Caneca', 2990, 'draft']]) await a.call('POST', `/api/stores/${sid}/products`, { token: O, body: { sku, title: t, priceCents: c, status: st, category: 'Moda', variants: [{ sku: `${sku}-U`, option: 'U', priceCents: c, stock: 10 }] } });
const browser = await chromium.launch(); const logs = [];
const ctx = async (w, h) => { const c = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 }); const p = await c.newPage(); p.on('console', (m) => { if (m.type() === 'error') logs.push(m.text()); }); p.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`)); return p; };
const login = async (p, u, pw) => { await p.goto(`${a.base}/painel`); await p.fill('#u', u); await p.fill('#p', pw); await p.click('#login-btn'); await p.locator('#main').waitFor({ timeout: 8000 }); };
const settle = async (p) => { await p.waitForFunction(() => !document.querySelector('#tab-box .skel') && document.querySelector('#main h1, #main .alert, #main .card'), null, { timeout: 8000 }).catch(() => {}); };
const walk = async (p, groups, tag, shots) => { let n = 0; const bad = [];
  for (const g of groups) for (const pg of g.items) for (const t of pg.tabs) { await p.goto(`${a.base}/painel#/${pg.k}/${t.id}`); await p.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange'))); await settle(p); n++;
    const h1 = await p.locator('#main h1').first().innerText().catch(() => ''); const err = await p.locator('#tab-box .alert.er').count(); const txt = err ? (await p.locator('#tab-box .alert.er').first().innerText()).slice(0, 90) : '';
    if (!h1 || err) bad.push(`${pg.k}/${t.id}: ${h1 ? txt : 'sem titulo'}`); if (shots.has(`${pg.k}/${t.id}`)) await p.screenshot({ path: path.join(out, `${tag}-${pg.k}-${t.id}.png`) }); }
  return { n, bad }; };
try {
  const d = await ctx(1360, 860); await login(d, 'dono-v', mk.json.owner.temporaryPassword);
  ok('V2-01 login + shell', await d.locator('.side').count() === 1 && await d.locator('.top .logo').count() === 1, 'sidebar+topbar');
  await d.locator('#main h1', { hasText: 'Dashboard' }).waitFor(); await settle(d); await d.screenshot({ path: path.join(out, 'desktop-dashboard.png') });
  const shots = new Set(['produtos/todos', 'vendas/pedidos', 'vendas/clientes', 'loja/temas', 'checkouts/lista', 'marketing/cupons', 'pagamentos/gateways', 'estoque/visao', 'fiscal/visao', 'b2b/contas', 'marketplace/visao', 'pdv/visao', 'apps/explorar', 'planos/atual', 'webhooks/endpoints', 'analytics/vendas']);
  const r = await walk(d, [...STORE, ...STORE_B], 'desktop', shots); ok('V2-02 todas as abas do lojista renderizam', r.bad.length === 0, `${r.n} abas; falhas: ${r.bad.join(' | ') || 'nenhuma'}`);
  // fluxos
  await d.goto(`${a.base}/painel#/produtos/todos`); await d.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange'))); await settle(d);
  ok('V2-03 lista de produtos', (await d.locator('#tab-box tbody tr').count()) === 3, 'tabela com 3 produtos');
  await d.fill('input[aria-label="Buscar"]', 'rubi'); ok('V2-04 busca na tabela', (await d.locator('#tab-box tbody tr').count()) === 1, 'filtro');
  await d.fill('input[aria-label="Buscar"]', '');
  await d.getByRole('button', { name: 'Novo produto' }).first().click(); const m = d.locator('.modal'); const f = m.locator('.fld');
  await f.nth(0).locator('input').fill('LIV-1'); await f.nth(1).locator('input').fill('Livro'); await f.nth(2).locator('input').fill('19.90'); await m.getByRole('button', { name: 'Salvar' }).click(); await d.locator('.toast').waitFor();
  await settle(d); ok('V2-05 criar produto (contrato existente)', (await d.locator('#tab-box tbody tr').count()) === 4, 'quarto produto');
  await d.goto(`${a.base}/painel#/produtos/ativos`); await d.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange'))); await settle(d); ok('V2-06 aba Ativos filtra', (await d.locator('#tab-box tbody tr').count()) === 2, 'só ativos');
  await d.goto(`${a.base}/painel#/marketing/cupons`); await d.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange'))); await settle(d); ok('V2-07 estado vazio com guia de 3 passos', (await d.locator('#tab-box .steps div').count()) === 3, 'empty state');
  await d.getByRole('button', { name: 'Novo cupom' }).first().click(); const mm = d.locator('.modal .fld'); await mm.nth(0).locator('input').fill('Boas-vindas'); await mm.nth(1).locator('input').fill('BEMVINDO'); await mm.nth(2).locator('select').selectOption('percent'); await mm.nth(3).locator('input').fill('1000'); await d.locator('.modal').getByRole('button', { name: 'Salvar' }).click(); await d.locator('.toast').waitFor(); await settle(d);
  await d.waitForTimeout(800); console.log('TOAST:', await d.locator('.toast').innerText().catch(() => 'none')); await settle(d); console.log('CUPOM:', (await d.locator('#tab-box').innerText()).slice(0, 300).replace(/\n/g, ' | ')); ok('V2-08 criar cupom', (await d.locator('#tab-box tbody tr').count()) === 1, 'cupom listado');
  await d.goto(`${a.base}/painel#/onboarding`); await d.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange'))); await d.locator('#main h1', { hasText: 'Configuração inicial' }).waitFor(); ok('V2-09 onboarding/checklist', await d.locator('#onb-go').count() === 1, 'etapa atual');
  // Kraken
  await d.click('#kw-open'); await d.locator('.kpanel').waitFor(); await d.locator('.kpanel .tabs a', { hasText: 'Início' }).waitFor(); ok('V2-10 Kraken widget (canto inferior direito)', await d.locator('.kpanel .tabs a').count() === 4, 'abas Início/Mensagens/Notícias/Ajuda'); await d.screenshot({ path: path.join(out, 'desktop-kraken.png') });
  await d.click('#kw-open'); await d.click('#kw-help'); ok('V2-11 atalho de ajuda no topo abre Kraken', await d.locator('.kpanel').count() === 1, 'header');
  await d.click('#theme-btn'); ok('V2-12 modo escuro', await d.evaluate(() => document.body.classList.contains('dark')), 'dark'); await d.screenshot({ path: path.join(out, 'desktop-dashboard-escuro.png') }); await d.click('#theme-btn');
  // mobile
  const mob = await ctx(390, 800); await login(mob, 'dono-v', mk.json.owner.temporaryPassword); await settle(mob);
  ok('V2-13 mobile: menu recolhido e acionavel', (await mob.locator('.menu-btn').isVisible()) && !(await mob.locator('.side').evaluate((e) => e.getBoundingClientRect().left >= 0)), 'drawer');
  await mob.click('.menu-btn'); await mob.screenshot({ path: path.join(out, 'mobile-menu.png') }); await mob.click('.menu-btn');
  for (const [k, t] of [['dashboard', 'resumo'], ['produtos', 'todos'], ['vendas', 'pedidos'], ['loja', 'temas'], ['marketing', 'cupons'], ['b2b', 'contas']]) { await mob.goto(`${a.base}/painel#/${k}/${t}`); await mob.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange'))); await settle(mob); await mob.screenshot({ path: path.join(out, `mobile-${k}-${t}.png`) }); }
  console.log('OVERFLOW', await mob.evaluate(() => [document.documentElement.scrollWidth, [...document.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > window.innerWidth + 1).slice(0, 4).map((e) => e.tagName + '.' + e.className)])); ok('V2-14 mobile sem rolagem horizontal da página', await mob.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'sem overflow');
  // Master
  const ms = await ctx(1360, 860); await ms.goto(`${a.base}/painel`); await ms.fill('#u', 'master'); await ms.fill('#p', PW); await ms.click('#login-btn'); await ms.waitForTimeout(1500); console.log('MASTER body:', (await ms.locator('body').innerText()).slice(0, 300).replace(/\n/g, ' | '));
  try { await ms.locator('#mfa-code').waitFor({ timeout: 1500 }); } catch { /* sem MFA */ }
  await ms.locator('#main h1').first().waitFor(); const mr = await walk(ms, MASTER, 'master', new Set(['m-visao/v', 'm-orgs/orgs', 'm-planos/planos', 'm-financeiro/fin'])); ok('V2-15 todas as abas Master renderizam', mr.bad.length === 0, `${mr.n} abas; falhas: ${mr.bad.join(' | ') || 'nenhuma'}`);
  ok('V2-16 Master sem menu de loja', (await ms.locator('.side a', { hasText: 'Produtos' }).count()) === 0, 'separação Master/lojista');
  const csp = logs.filter((l) => /Content Security Policy|pageerror/.test(l)); ok('V2-17 sem violação de CSP nem erro de script', csp.length === 0, csp.slice(0, 3).join(' | ') || 'limpo');
} catch (e) { ok('V2-ERRO execução', false, e.stack?.split('\n').slice(0, 3).join(' ')); }
await browser.close(); await a.close?.();
fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify({ checks, consoleErrors: logs.slice(0, 30) }, null, 1));
const bad = checks.filter((c) => !c.pass); console.log(`\n${checks.length - bad.length}/${checks.length} verificações`); if (logs.length) console.log('console:', logs.slice(0, 8)); process.exit(bad.length ? 1 : 0);

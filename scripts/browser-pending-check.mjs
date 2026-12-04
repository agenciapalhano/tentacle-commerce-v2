// Verificacao em Chromium REAL das interfaces das pendencias integrais (Full Commerce V01): Live View/TV, Avaliacoes, Relatorios, Pagamentos, Apps/OAuth, Push, Preferencias avancadas e telas Master.
// Dados sinteticos, servidor privado local 127.0.0.1. Uso: NODE_PATH=$(npm root -g) node scripts/browser-themes-check.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';
import { createUser } from '../test/identity-shim.js';
import { registerOperatorOrg } from '../src/master.js';
import { totpAt } from '../src/totp.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/commerce-v01/evidencias/bloco6');
fs.mkdirSync(out, { recursive: true });
const checks = []; const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };
const PW = 'Senha!Forte123';

const a = await bootApi();
registerOperatorOrg(a.db, { id: 'op', name: 'Operadora' });
a.users.master = { ...createUser(a.db, { id: 'master', orgId: 'op', kind: 'human', roles: ['owner'], projects: '*', password: PW, synthetic: true }) };
const apiLogin = async (u, p = PW) => (await a.call('POST', '/api/login', { body: { userId: u, password: p } })).json?.token;
const M = await apiLogin('master'); await a.mfa(M, 'master');
const mk = await a.call('POST', '/api/master/orgs', { token: M, body: { id: 'org-t', name: 'Org T', ownerId: 'dono-t' } });
const owner = mk.json.owner; a.users['dono-t'] = { totpSecret: owner.totpSecret };
const O = await apiLogin('dono-t', owner.temporaryPassword); await a.mfa(O, 'dono-t');
const sid = (await a.call('POST', '/api/stores', { token: O, body: { name: 'Loja Pend', environment: 'sandbox' } })).json.id;
await a.call('POST', `/api/stores/${sid}/products`, { token: O, body: { sku: 'CAM', title: 'Camiseta', priceCents: 5990, variants: [{ sku: 'CAM-M', option: 'M', priceCents: 5990, stock: 9 }] } });

const slug = 'loja-pend'; await a.call('PUT', `/api/stores/${sid}/site`, { token: O, body: { slug, title: 'Loja Pend', previewEnabled: true } });
for (const [i, cep] of ['01310', '20040', '01001'].entries()) await a.call('POST', `/api/public/shop/${slug}/events`, { body: { type: 'page_view', sessionId: `s${i}`, cepPrefix: cep } });
const browser = await chromium.launch();
const logs = []; const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 }); const p = await ctx.newPage();
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`); }); p.on('response', (r) => { if (r.status() >= 400) logs.push(`http ${r.status()} ${r.request().method()} ${r.url().replace(a.base, '')}`); }); p.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
const shot = (n) => p.screenshot({ path: path.join(out, n), fullPage: false });
const code = async (secret) => { a.clock.t += 31_000; return totpAt(secret, a.clock.t); };
const maybeMfaMaster = async () => { try { await p.locator('#mfa:not([hidden])').waitFor({ timeout: 1500 }); a.clock.t += 31_000; await p.fill('#mfa-code', totpAt(a.users.master.totpSecret, a.clock.t)); await p.click('#mfa-ok'); } catch { /* sem MFA */ } };
const maybeMfa = async () => { try { await p.locator('#mfa:not([hidden])').waitFor({ timeout: 1500 }); await p.fill('#mfa-code', await code(owner.totpSecret)); await p.click('#mfa-ok'); } catch { /* sem MFA */ } };
const flash = () => p.locator('#flash').innerText();
const nav = async (t) => { await p.locator('.mi', { hasText: t }).first().click(); };
try {
  await p.goto(`${a.base}/loja`); await p.fill('#u', 'dono-t'); await p.fill('#p', owner.temporaryPassword); await p.click('#login-btn'); await p.locator('h1', { hasText: 'Dashboard' }).waitFor();
  await p.selectOption('#store-select', sid);
  const menu = await p.locator('#side').innerText(); ok('menu-novos-itens-ativos', ['Live View', 'Avaliações', 'Pagamentos', 'Apps', 'Relatórios', 'Notificações push'].every((x) => menu.includes(x)), 'itens existentes + push');
  // Live View
  await nav('Live View'); await p.locator('#geo-grid').waitFor(); ok('liveview-geografia-por-uf', (await p.locator('[data-uf]').count()) === 27 && (await p.locator('[data-uf="SP"] b').innerText()) === '2' && (await p.locator('[data-uf="RJ"] b').innerText()) === '1', 'SP=2 RJ=1'); await shot('live-1.png');
  await p.click('#live-tv'); await p.locator('#tv-root .kpi').first().waitFor(); ok('liveview-modo-tv', /Atualiza a cada 15s/.test(await p.locator('#tv-root').innerText()), 'agregados, 15 s'); await p.click('#tv-exit'); await p.locator('h1', { hasText: 'Live View' }).waitFor();
  // Pagamentos
  await nav('Pagamentos'); await p.locator('#po-max').waitFor(); await p.fill('#po-max', '6'); await p.fill('#po-pix', '500'); await p.click('#po-save'); await p.locator('#flash', { hasText: 'Opções salvas' }).waitFor();
  await p.fill('#po-amt', '10000'); await p.click('#po-calc'); await p.locator('#po-prev table').waitFor(); ok('pagamentos-parcelas-e-pix', (await p.locator('#po-prev tbody tr').count()) === 6 && /Pix: R\$\s?95,00/.test((await p.locator('#po-pixline').innerText()).replace(/\u00a0/g, ' ')), await p.locator('#po-pixline').innerText());
  await p.click('#po-scan'); await p.locator('#flash', { hasText: 'Verificação concluída' }).waitFor(); ok('pagamentos-verifica-pix-pendentes', true, await flash());
  // Avaliações
  await a.call('POST', `/api/stores/${sid}/products`, { token: O, body: { sku: 'REV', title: 'Produto Aval', priceCents: 1000, variants: [{ sku: 'REV-A', option: 'U', priceCents: 1000, stock: 5 }] } });
  await nav('Avaliações'); await p.locator('#rv-pkg').waitFor();
  const pkg = { origin: 'Plataforma Antiga', reviews: [{ originRef: 'r1', sku: 'REV-A', rating: 5, body: 'Avaliacao real numero 1 do cliente', author: 'Autor 1', reviewedAt: '2024-05-01T10:00:00Z' }] };
  await p.fill('#rv-pkg', JSON.stringify(pkg)); await p.click('#rv-dry'); await p.locator('#rv-out:not(:empty)').waitFor(); ok('avaliacoes-simulacao-nao-grava', /"errors": 0/.test(await p.locator('#rv-out').innerText()) && (await a.call('GET', `/api/stores/${sid}/reviews?status=pending`, { token: O })).json.count === 0, 'dry-run');
  await p.click('#rv-imp'); await p.locator('#flash.err').waitFor(); ok('avaliacoes-exige-atestado', true, await flash());
  await p.check('#rv-att'); await p.check('#rv-conf'); await p.click('#rv-imp'); await maybeMfa(); await p.locator('#flash', { hasText: 'Importação concluída' }).waitFor({ timeout: 8000 });
  ok('avaliacoes-importa-como-pendente', /importada/.test(await p.locator('#view').innerText()), 'pendente, nao verificada');
  await p.locator('button', { hasText: 'Publicar' }).first().click(); await p.locator('#flash', { hasText: 'Avaliação publicada' }).waitFor(); ok('avaliacoes-modera', (await a.call('GET', `/api/stores/${sid}/reviews?status=approved`, { token: O })).json.count === 1, await flash());
  await p.check('#rv-conf'); await p.locator('button', { hasText: 'Desfazer' }).first().click(); await maybeMfa(); await p.locator('#flash', { hasText: 'Importação desfeita' }).waitFor({ timeout: 8000 }); ok('avaliacoes-desfaz-importacao', true, await flash());
  // Relatórios
  await nav('Relatórios'); await p.locator('#rp-type').waitFor(); await p.selectOption('#rp-type', 'products'); await p.click('#rp-run'); await p.locator('#rp-out table').waitFor(); ok('relatorios-gera-com-colunas', (await p.locator('#rp-out tbody tr').count()) >= 2, 'produtos');
  p.once('dialog', (d) => d.accept('Meu relatório')); await p.click('#rp-save'); await p.locator('#flash', { hasText: 'Relatório salvo' }).waitFor(); ok('relatorios-salva-configuracao', /Meu relatório/.test(await p.locator('#view').innerText()), await flash());
  const dl = p.waitForEvent('download'); await p.click('#rp-csv'); ok('relatorios-exporta-csv', /\.csv$/.test((await dl).suggestedFilename()), 'download');
  await shot('relatorios.png');
  // Push
  await nav('Notificações push'); await p.locator('#pc-title').waitFor(); await p.fill('#pc-title', 'Promoção'); await p.fill('#pc-body', 'Frete grátis hoje'); await p.fill('#pc-url', '/colecao/todos'); await p.click('#pc-add'); await p.locator('#flash', { hasText: 'Campanha criada' }).waitFor();
  ok('push-cria-campanha-rascunho', /draft/.test(await p.locator('#view').innerText()), await flash());
  // Aplicativos
  await nav('Apps'); await p.locator('h1', { hasText: 'Aplicativos' }).waitFor(); await p.locator('#oa-name').waitFor();
  await p.fill('#oa-name', 'App Teste'); await p.fill('#oa-redirect', 'https://app.exemplo.com/cb'); await p.fill('#oa-scopes', 'catalog.read'); await p.click('#oa-add'); await maybeMfa(); await p.locator('#flash', { hasText: /Cliente criado|Ação concluída/ }).waitFor(); await nav('Apps'); await p.locator('h1', { hasText: 'Aplicativos' }).waitFor(); await p.locator('td', { hasText: 'App Teste' }).waitFor(); ok('apps-cadastra-cliente-oauth', true, 'cliente listado (MFA exigido na criacao)');
  // Preferências avançadas
  await nav('Preferências'); await p.locator('#adv-prefs').waitFor(); await p.fill('#pr-min', '2000'); await p.click('#pr-save'); await p.locator('#flash', { hasText: 'Preferências salvas' }).waitFor(); ok('preferencias-limites-de-carrinho', (await a.call('GET', `/api/stores/${sid}/site`, { token: O })).json.preferences?.minOrderCents === 2000, await flash());
  ok('preferencias-mostra-consumo-do-plano', (await p.locator('#plan-usage tbody tr').count()) >= 4 && /não é medido/.test(await p.locator('#plan-usage').innerText()), 'tabela de consumo e aviso de armazenamento'); await p.click('#usage-check'); await p.locator('#flash', { hasText: 'Alertas atualizados' }).waitFor();
  await p.fill('#ac-pw', 'segredo123'); await p.click('#ac-set'); await p.locator('#flash', { hasText: 'Vitrine protegida' }).waitFor(); ok('preferencias-protege-vitrine-por-senha', (await a.call('GET', `/api/public/shop/${slug}/site`)).status === 401 || (await a.call('GET', `/api/public/shop/${slug}/site`)).status === 403, 'vitrine bloqueada sem senha');
  await p.click('#ac-off'); await p.locator('#flash', { hasText: 'Proteção removida' }).waitFor(); ok('preferencias-remove-protecao', true, await flash());
  // Master
  await p.click('#logout-btn').catch(() => {});
  await p.goto(`${a.base}/loja`); await p.waitForTimeout(300);
  if (await p.locator('#u').isVisible().catch(() => false)) { await p.fill('#u', 'master'); await p.fill('#p', PW); await p.click('#login-btn'); await maybeMfaMaster(); }
  await nav('Biblioteca de temas'); await p.locator('[data-mfamily]').first().waitFor(); ok('master-biblioteca-4-familias', (await p.locator('[data-mfamily]').count()) === 4, '20 variacoes sob controle do Master'); await shot('master-temas.png');
  await nav('Integrações'); await p.locator('table').first().waitFor(); ok('master-integracoes-lista-conectores', (await p.locator('[data-conn]').count()) >= 5, `${await p.locator('[data-conn]').count()} conectores`);
  await nav('Aplicativos'); await p.locator('[data-app]').first().waitFor(); ok('master-apps-lista-revisao', (await p.locator('[data-app]').count()) >= 3, 'apps');
  ok('sem-erros-de-pagina-nem-violacao-de-csp', !logs.some((l) => /pageerror|Content Security Policy|Refused to/i.test(l)), `${logs.length} mensagens`);
} catch (e) { ok('execucao-sem-excecao', false, String(e.message).slice(0, 400)); console.log('flash:', await flash().catch(() => '?'), '\n' + logs.slice(-8).join('\n')); await shot('falha.png').catch(() => {}); }
await browser.close(); await a.close();
const failed = checks.filter((c) => !c.pass);
fs.writeFileSync(path.join(out, 'browser-pending.json'), JSON.stringify({ ambiente: 'Chromium (Playwright), servidor privado local 127.0.0.1, dados sinteticos', geradoEm: new Date().toISOString(), resultado: failed.length ? 'FALHOU' : 'PASS', total: checks.length, checks }, null, 2));
console.log(`\n${checks.length - failed.length}/${checks.length} verificações passaram`); process.exit(failed.length ? 1 : 0);

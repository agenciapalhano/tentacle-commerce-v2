// Verificacao em Chromium REAL (fechamento funcional): estoque avancado, armazenamento, temas/apps, vitrines, widgets, conectores, e no Master parametros comerciais,
// demonstracoes e revisao do marketplace. Dados sinteticos, servidor privado local.
// Uso: NODE_PATH=$(npm root -g) node scripts/browser-ext5-check.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';
import { createUser } from '../test/identity-shim.js';
import { registerOperatorOrg } from '../src/master.js';
import { totpAt } from '../src/totp.js';
import { seedPlan } from '../test/seed-plan.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/commerce-v01/evidencias/bloco7');
fs.mkdirSync(out, { recursive: true });
const checks = []; const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };
const PW = 'Senha!Forte123';
const a = await bootApi();
registerOperatorOrg(a.db, { id: 'op', name: 'Operadora' });
a.users.master = { ...createUser(a.db, { id: 'master', orgId: 'op', kind: 'human', roles: ['owner'], projects: '*', password: PW, synthetic: true }) };
const apiLogin = async (u, p = PW) => (await a.call('POST', '/api/login', { body: { userId: u, password: p } })).json?.token;
const M = await apiLogin('master'); await a.mfa(M, 'master');
const mkOrg = await a.call('POST', '/api/master/orgs', { token: M, body: { id: 'org-p', name: 'Org P', ownerId: 'dono-p' } });
const owner = mkOrg.json.owner; a.users['dono-p'] = { totpSecret: owner.totpSecret };
const O = await apiLogin('dono-p', owner.temporaryPassword); await a.mfa(O, 'dono-p');
const sid = (await a.call('POST', '/api/stores', { token: O, body: { name: 'Loja Planos', environment: 'sandbox' } })).json.id;
seedPlan(a.db, sid, 'business'); await a.call('POST', `/api/stores/${sid}/products`, { token: O, body: { sku: 'P1', title: 'Produto 1', priceCents: 1000, variants: [{ sku: 'P1-A', option: 'A', priceCents: 1000, stock: 5 }] } });
const browser = await chromium.launch(); const logs = [];
const newPage = async () => { const c = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 }); const p = await c.newPage();
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`); }); p.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`)); return p; };
const mfaUi = async (p, secret) => { try { await p.locator('#mfa:not([hidden])').waitFor({ timeout: 1500 }); a.clock.t += 31_000; await p.fill('#mfa-code', totpAt(secret, a.clock.t)); await p.click('#mfa-ok'); } catch { /* MFA ainda valido */ } };
const login = async (p, u, pw) => { await p.goto(`${a.base}/loja`); await p.fill('#u', u); await p.fill('#p', pw); await p.click('#login-btn'); };
try {
  const p = await newPage(); await login(p, 'dono-p', owner.temporaryPassword); await p.locator('h1', { hasText: 'Dashboard' }).waitFor(); await p.selectOption('#store-select', sid);
  const open = async (pg, label, h1) => { await pg.locator('.mi', { hasText: label }).first().click(); await pg.locator('h1', { hasText: h1 }).waitFor({ timeout: 8000 }); };
  await open(p, 'Estoque avançado', 'Estoque avançado'); await p.fill('#sp-code', 'LOJA2'); await p.fill('#sp-name', 'Loja fisica'); await p.click('#sp-add'); await mfaUi(p, owner.totpSecret); await p.locator('#flash', { hasText: 'Local criado' }).waitFor({ timeout: 8000 });
  ok('estoque-cria-local-e-lista-saldos', /loja2/i.test(await p.locator('#view').innerText()) && /P1-A/.test(await p.locator('#view').innerText()), (await p.locator('#view').innerText()).replace(/\n/g, ' ').slice(0, 300));
  await open(p, 'Armazenamento', 'Armazenamento'); ok('armazenamento-mostra-uso-e-limite', /25600/.test(await p.locator('#st-card').innerText()), (await p.locator('#st-card').innerText()).replace(/\n/g, ' '));
  const mkL = await a.call('POST', '/api/master/market/listings', { token: M, body: { kind: 'theme', slug: 'tema-demo', name: 'Tema da casa', pricing: 'free', manifest: { family: (await import('../src/themes-lib/index.js')).catalog()[0].id, preset: (await import('../src/themes-lib/index.js')).catalog()[0].presets[0].id } } }); ok('master-cria-item-proprio-aprovado', mkL.status === 201 && mkL.json.status === 'approved', `status ${mkL.status}`);
  await open(p, 'Temas e aplicativos', 'Temas e aplicativos'); await p.locator('[data-acquire]').first().click(); await p.locator('#flash', { hasText: 'Licença registrada' }).waitFor({ timeout: 8000 }); ok('lojista-adquire-tema-gratuito', a.db.prepare('SELECT COUNT(*) n FROM market_licenses WHERE store_id=?').get(sid).n === 1, 'licenca concedida');
  await open(p, 'Vídeos e stories', 'Vídeos'); ok('vitrines-bloqueadas-ate-decisao-do-proprietario', await p.locator('#sh-blocked').count() === 1, 'default deny');
  for (const f of ['loj.showcases', 'loj.widgets']) { const d = (await a.call('POST', '/api/master/commercial/params', { token: M, body: { source: 'features', kind: 'feature_min_plan', variant: f, value: 3 } })).json; await a.call('POST', `/api/master/commercial/params/${d.id}/approve`, { token: M, body: { ownerDecisionRef: 'decisao do proprietario (teste Chromium)' } }); }
  await open(p, 'Vídeos e stories', 'Vídeos'); await p.fill('#sh-title', 'Video da colecao'); await p.fill('#sh-url', 'https://www.youtube.com/watch?v=abc123'); await p.click('#sh-add'); await mfaUi(p, owner.totpSecret); await p.locator('#flash', { hasText: 'Vídeo criado' }).waitFor({ timeout: 8000 });
  ok('vitrine-video-criada-apos-liberacao', a.db.prepare('SELECT COUNT(*) n FROM showcases WHERE store_id=?').get(sid).n === 1, 'video salvo');
  await p.fill('#sh-url', 'javascript:alert(1)'); await p.fill('#sh-title', 'Invalido'); await p.click('#sh-add'); await p.locator('#flash.err').waitFor({ timeout: 6000 }); ok('vitrine-rejeita-url-insegura', a.db.prepare('SELECT COUNT(*) n FROM showcases WHERE store_id=?').get(sid).n === 1, 'url javascript: recusada');
  await open(p, 'Widgets', 'Biblioteca de widgets'); await p.fill('#wd-text', 'Frete gratis acima de R$ 199'); await p.click('#wd-add'); await mfaUi(p, owner.totpSecret); await p.locator('#flash', { hasText: 'Widget criado' }).waitFor({ timeout: 8000 }); ok('widget-barra-de-aviso-criado', a.db.prepare('SELECT COUNT(*) n FROM store_widgets WHERE store_id=?').get(sid).n === 1, 'widget salvo');
  await open(p, 'Prontidão de conectores', 'Prontidão'); const rows = await p.locator('#view tbody tr').count(); ok('conectores-98-provedores-bloqueados-ate-credencial', rows === 98 && /implementado/.test(await p.locator('#view').innerText()), `${rows} provedores`);
  await p.screenshot({ path: path.join(out, 'ext5-lojista.png') });
  const pm = await newPage(); await login(pm, 'master', PW); await pm.locator('h1', { hasText: 'Visão geral da operadora' }).waitFor();
  await open(pm, 'Parâmetros comerciais', 'Parâmetros comerciais'); ok('master-ve-17-fontes-de-receita', await pm.locator('#view table').first().locator('tbody tr').count() === 17, '17 fontes (a 17a a definir pelo proprietario)');
  await open(pm, 'Demonstrações', 'Demonstrações'); await pm.fill('#dm-name', 'Demo Chromium'); await pm.click('#dm-create'); await mfaUi(pm, a.users.master.totpSecret); await pm.locator('[data-access]').first().waitFor({ timeout: 8000 }); await pm.locator('[data-access]').first().click(); await mfaUi(pm, a.users.master.totpSecret);
  await pm.locator('#dm-token', { hasText: 'dmo_' }).waitFor({ timeout: 8000 }); const tk = /dmo_[0-9a-f]{48}/.exec(await pm.locator('#dm-token').innerText())?.[0]; const dv = await a.call('GET', '/api/public/demo/view', { headers: { authorization: `Bearer ${tk}` } }); ok('demo-autenticada-somente-leitura', dv.status === 200 && dv.json.readOnly === true && /DEMONSTRACAO/.test(dv.json.banner), `view ${dv.status}`);
  await open(pm, 'Revisão do marketplace', 'Revisão do marketplace'); ok('master-ve-fila-de-revisao', /Nenhum item|Aprovar/.test(await pm.locator('#view').innerText()), 'fila exibida');
  await pm.screenshot({ path: path.join(out, 'ext5-master.png') });
  ok('sem-erros-de-pagina-nem-violacao-de-csp', !logs.some((l) => /pageerror|Content Security Policy|Refused to/i.test(l)), `${logs.length} mensagens`);
} catch (e) { ok('execucao-sem-excecao', false, String(e.message).slice(0, 400)); console.log(logs.slice(-6).join('\n')); }
await browser.close(); await a.close();
const failed = checks.filter((c) => !c.pass);
fs.writeFileSync(path.join(out, 'browser-ext5.json'), JSON.stringify({ ambiente: 'Chromium (Playwright), servidor privado local 127.0.0.1, dados sinteticos', geradoEm: new Date().toISOString(), resultado: failed.length ? 'FALHOU' : 'PASS', total: checks.length, passaram: checks.length - failed.length, checks }, null, 2));
console.log(`\n${checks.length - failed.length}/${checks.length} verificações passaram`); process.exit(failed.length ? 1 : 0);

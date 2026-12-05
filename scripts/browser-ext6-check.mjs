// Verificacao em Chromium REAL (expansão autorizada): Central Fiscal, B2B, Internacionalização, PDV e Marketplace próprio, mais o portal de parceiros. Dados sintéticos, servidor privado local.
// demonstracoes e revisao do marketplace. Dados sinteticos, servidor privado local.
// Uso: NODE_PATH=$(npm root -g) node scripts/browser-ext6-check.mjs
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
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/commerce-v01/evidencias/bloco8');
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
const sid = (await a.call('POST', '/api/stores', { token: O, body: { name: 'Loja Expansao', environment: 'sandbox' } })).json.id;
seedPlan(a.db, sid, "corporate"); await a.call('POST', `/api/stores/${sid}/products`, { token: O, body: { sku: 'P1', title: 'Produto 1', priceCents: 1000, variants: [{ sku: 'P1-A', option: 'A', priceCents: 1000, stock: 5 }] } });
const browser = await chromium.launch(); const logs = [];
const newPage = async () => { const c = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 }); const p = await c.newPage();
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`); }); p.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`)); return p; };
const mfaUi = async (p, secret) => { try { await p.locator('#mfa:not([hidden])').waitFor({ timeout: 1500 }); a.clock.t += 31_000; await p.fill('#mfa-code', totpAt(secret, a.clock.t)); await p.click('#mfa-ok'); } catch { /* MFA ainda valido */ } };
const login = async (p, u, pw) => { await p.goto(`${a.base}/loja`); await p.fill('#u', u); await p.fill('#p', pw); await p.click('#login-btn'); };
try {
  const p = await newPage(); await login(p, 'dono-p', owner.temporaryPassword); await p.locator('h1', { hasText: 'Dashboard' }).waitFor(); await p.selectOption('#store-select', sid);
  const open = async (pg, label, h1) => { await pg.locator('.mi', { hasText: label }).first().click(); await pg.locator('h1', { hasText: h1 }).waitFor({ timeout: 8000 }); };
  const card = (pg, title) => pg.locator('.card', { has: pg.locator('h3', { hasText: title }) }).first(); const F = (pg, title, label, val) => card(pg, title).locator(`input[aria-label="${label}"]`).fill(val); const B = (pg, title, btn) => card(pg, title).locator('button', { hasText: btn }).click();
  const txt = async (pg) => (await pg.locator('#view').innerText()).replace(/\n/g, ' ');
  await open(p, 'Central Fiscal', 'Central Fiscal'); ok('fiscal-exibe-bloqueios-reais-e-simulacao', /certificado digital/i.test(await txt(p)) && /valor legal/i.test(await txt(p)), 'bloqueios visíveis');
  await F(p, 'Novo estabelecimento', 'CNPJ', '11222333000181'); await F(p, 'Novo estabelecimento', 'Razão social', 'Empresa Chromium'); await F(p, 'Novo estabelecimento', 'IE', '123'); await F(p, 'Novo estabelecimento', 'Regime (simples|presumido|real)', 'presumido'); await B(p, 'Novo estabelecimento', 'Cadastrar'); await mfaUi(p, owner.totpSecret);
  await p.locator('#flash', { hasText: 'Estabelecimento salvo' }).waitFor({ timeout: 8000 }); ok('fiscal-cadastra-estabelecimento', /Empresa Chromium/.test(await txt(p)), 'estabelecimento listado');
  await open(p, 'B2B e Atacado', 'B2B e Atacado'); await F(p, 'Nova conta', 'Nome', 'Cliente Corp'); await F(p, 'Nova conta', 'CNPJ/CPF', '45723174000110'); await F(p, 'Nova conta', 'E-mail', 'c@corp.test'); await B(p, 'Nova conta', 'Cadastrar'); await mfaUi(p, owner.totpSecret);
  await p.locator('#flash', { hasText: 'Conta cadastrada' }).waitFor({ timeout: 8000 }); await p.locator('#view td', { hasText: 'Cliente Corp' }).first().waitFor({ timeout: 8000 }); ok('b2b-cadastra-conta-pendente', /Cliente Corp/.test(await txt(p)), (await txt(p)).slice(0, 700));
  const accId = a.db.prepare("SELECT id FROM b2b_accounts WHERE store_id=?").get(sid).id; await F(p, 'Aprovar conta', 'ID da conta', accId); await B(p, 'Aprovar conta', 'Aprovar e gerar token'); await mfaUi(p, owner.totpSecret);
  await p.locator('#b2b-token', { hasText: 'tb_' }).waitFor({ timeout: 8000 }); const btok = /tb_[A-Za-z0-9_.-]+/.exec(await p.locator('#b2b-token').innerText())[0]; ok('b2b-token-do-portal-exibido-uma-vez', btok.length > 20, 'token emitido');
  await open(p, 'Internacionalização', 'Internacionalização'); ok('intl-mostra-brl-e-liquidacao', /BRL/.test(await txt(p)) && /sem cobran/i.test(await txt(p)), 'BRL e aviso sem cobrança internacional');
  await open(p, 'PDV e Omnichannel', 'PDV e Omnichannel'); await F(p, 'Novo terminal', 'Nome', 'Caixa 1'); await B(p, 'Novo terminal', 'Criar'); await mfaUi(p, owner.totpSecret); await p.locator('#flash', { hasText: 'Terminal criado' }).waitFor({ timeout: 8000 });
  await F(p, 'Abrir caixa', 'Fundo de troco (R$)', '100'); await B(p, 'Abrir caixa', 'Abrir'); await p.locator('#flash', { hasText: 'Caixa aberto' }).waitFor({ timeout: 8000 });
  await F(p, 'Registrar venda', 'Itens (SKU ou GTIN:qtd, ...)', 'P1-A:2'); await F(p, 'Registrar venda', 'Valor recebido (R$)', '30'); await B(p, 'Registrar venda', 'Vender'); await p.locator('#pos-sell', { hasText: 'troco' }).waitFor({ timeout: 8000 }); ok('pdv-venda-com-troco-pela-interface', /troco/.test(await p.locator('#pos-sell').innerText()), (await p.locator('#pos-sell').innerText()).slice(0, 100));
  await open(p, 'Marketplace próprio', 'Marketplace próprio'); await F(p, 'Cadastrar vendedor', 'Nome', 'Vendedor Alfa'); await F(p, 'Cadastrar vendedor', 'E-mail', 'alfa@x.test'); await F(p, 'Cadastrar vendedor', 'CPF/CNPJ', '11222333000181'); await B(p, 'Cadastrar vendedor', 'Cadastrar'); await mfaUi(p, owner.totpSecret); await p.locator('#flash', { hasText: 'Vendedor cadastrado' }).waitFor({ timeout: 8000 });
  const slId = a.db.prepare('SELECT id FROM mkp_sellers WHERE store_id=?').get(sid).id; await F(p, 'Homologar / suspender', 'ID do vendedor', slId); await B(p, 'Homologar / suspender', 'Decidir'); await mfaUi(p, owner.totpSecret);
  await p.locator('#mkp-token', { hasText: 'ts_' }).waitFor({ timeout: 8000 }); const stok = /ts_[A-Za-z0-9_.-]+/.exec(await p.locator('#mkp-token').innerText())[0]; ok('marketplace-homologa-vendedor-e-emite-token', stok.length > 20, 'token do vendedor');
  await p.screenshot({ path: path.join(out, 'ext6-lojista.png') });
  const pp = await newPage(); await pp.goto(`${a.base}/parceiros.html`); await pp.selectOption('#kind', 'seller'); await pp.fill('#tok', stok); await pp.click('#enter'); await pp.locator('h2', { hasText: 'Vendedor Alfa' }).waitFor({ timeout: 8000 });
  const PF = (l, v) => pp.locator('.card', { has: pp.locator('h3', { hasText: 'Novo anúncio' }) }).locator(`input[aria-label="${l}"]`).fill(v); await PF('Título', 'Camisa Chromium'); await PF('Preço (R$)', '59,90'); await PF('Estoque', '4'); await pp.locator('.card', { has: pp.locator('h3', { hasText: 'Novo anúncio' }) }).locator('button').click(); await pp.locator('#msg', { hasText: 'Anúncio criado' }).waitFor({ timeout: 8000 });
  ok('portal-vendedor-cria-anuncio-com-token-proprio', /Camisa Chromium/.test(await pp.locator('#view').innerText()) && /R\$\s*59,90/.test(await pp.locator('#view').innerText()), 'anúncio em rascunho'); await pp.screenshot({ path: path.join(out, 'ext6-portal-vendedor.png') });
  const pb = await newPage(); await pb.goto(`${a.base}/parceiros.html`); await pb.fill('#tok', btok); await pb.click('#enter'); await pb.locator('h2', { hasText: 'Cliente Corp' }).waitFor({ timeout: 8000 }); ok('portal-b2b-abre-com-token', /Catálogo com seus preços/.test(await pb.locator('#view').innerText()), 'catálogo do comprador');
  const pm = await newPage(); await login(pm, 'master', PW); await pm.locator('h1', { hasText: 'Visão geral da operadora' }).waitFor(); await open(pm, 'Países autorizados', 'Países autorizados'); ok('master-ve-paises-autorizados', /BR/.test(await txt(pm)), 'Brasil padrão');
  ok('sem-erros-de-pagina-nem-violacao-de-csp', !logs.some((l) => /pageerror|Content Security Policy|Refused to/i.test(l)), logs.join(' | ').slice(0, 400));
} catch (e) { ok('execucao-sem-excecao', false, String(e.message).slice(0, 400)); console.log(logs.slice(-6).join('\n')); }
await browser.close(); await a.close();
const failed = checks.filter((c) => !c.pass);
fs.writeFileSync(path.join(out, 'browser-ext6.json'), JSON.stringify({ ambiente: 'Chromium (Playwright), servidor privado local 127.0.0.1, dados sinteticos', geradoEm: new Date().toISOString(), resultados: checks }, null, 2));
console.log(`\n${checks.length - failed.length}/${checks.length} verificações passaram`); process.exit(failed.length ? 1 : 0);

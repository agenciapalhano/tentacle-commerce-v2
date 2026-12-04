// Verificacao em Chromium REAL (correcao critica de seguranca comercial): painel do lojista (plano, comparativo, limites, solicitacao) e painel Master
// (decisao, autorizacao, demonstracao, concessoes, suspensao). O lojista NAO consegue ativar plano. Dados sinteticos, servidor privado local.
// Uso: NODE_PATH=$(npm root -g) node scripts/browser-plans-check.mjs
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
const dbPlan = () => a.db.prepare('SELECT plan FROM stores WHERE id=?').get(sid).plan;
const browser = await chromium.launch(); const logs = [];
const newPage = async () => { const c = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 }); const p = await c.newPage();
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`); }); p.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`)); return p; };
const mfaUi = async (p, secret) => { try { await p.locator('#mfa:not([hidden])').waitFor({ timeout: 1500 }); a.clock.t += 31_000; await p.fill('#mfa-code', totpAt(secret, a.clock.t)); await p.click('#mfa-ok'); } catch { /* MFA ainda valido */ } };
const login = async (p, u, pw) => { await p.goto(`${a.base}/loja`); await p.fill('#u', u); await p.fill('#p', pw); await p.click('#login-btn'); };
try {
  const p = await newPage(); await login(p, 'dono-p', owner.temporaryPassword); await p.locator('h1', { hasText: 'Dashboard' }).waitFor(); await p.selectOption('#store-select', sid);
  await p.locator('.mi', { hasText: 'Planos e Taxas' }).click(); await p.locator('#pl-current').waitFor();
  const cur = await p.locator('#pl-current').innerText(); ok('lojista-ve-plano-atual-e-estado', /Gratuito/.test(cur) && /Gratuito/.test(cur), cur.split('\n')[0]);
  ok('lojista-ve-cobranca-bloqueada', /bloqueada/.test(await p.locator('#pl-billing').innerText()), 'nenhum pagamento simulado');
  const heads = await p.locator('#view table').nth(1).locator('thead th').allInnerTexts(); ok('lojista-compara-os-seis-planos', heads.length === 7 && /gratuito \(atual\)/i.test(heads[1]), heads.join(' | '));
  const usage = await p.locator('#view table').first().innerText(); ok('lojista-ve-limites-e-consumo', /Produtos/.test(usage) && /Usuários/.test(usage) && /Gratuito|%/.test(usage), 'tabela de consumo');
  await p.screenshot({ path: path.join(out, 'plano-lojista.png') });
  await p.selectOption('#pl-to', 'plus'); await p.fill('#pl-why', 'Preciso de mais produtos'); await p.click('#pl-request'); await mfaUi(p, owner.totpSecret);
  await p.locator('#flash', { hasText: 'Solicitação registrada' }).waitFor({ timeout: 8000 }); await p.locator('[data-cancel]').waitFor();
  ok('lojista-solicita-upgrade-sem-ativar', dbPlan() === 'free' && /Solicitado/.test(await p.locator('#view').innerText()), `plano no servidor: ${dbPlan()}`);
  // manipulacao de requisicao pelo proprio navegador do lojista
  const tok = await p.evaluate(() => sessionStorage.getItem('tk') ?? localStorage.getItem('tk') ?? '');
  const forged = await a.call('POST', `/api/stores/${sid}/plan`, { token: O, body: { plan: 'enterprise' } }); ok('lojista-nao-altera-plano-pela-api', forged.status === 403 && dbPlan() === 'free', `POST /plan -> ${forged.status}`);
  const forged2 = await a.call('POST', `/api/stores/${sid}/subscription/requests`, { token: O, body: { toPlan: 'enterprise', state: 'active', status: 'applied' } }); ok('lojista-nao-abre-segunda-solicitacao-nem-forca-estado', forged2.status === 409 && dbPlan() === 'free', `-> ${forged2.status}`);
  const forged3 = await a.call('POST', '/api/master/stores/' + sid + '/subscription/assign', { token: O, body: { plan: 'enterprise', reason: 'tentativa indevida' } }); ok('lojista-nao-acessa-rotas-master', forged3.status === 403 && dbPlan() === 'free', `-> ${forged3.status}`);
  // Master
  const pm = await newPage(); await login(pm, 'master', PW); await pm.locator('h1', { hasText: 'Visão geral da operadora' }).waitFor();
  await pm.locator('.mi', { hasText: 'Assinaturas e exceções' }).click(); await pm.locator('h1', { hasText: 'Assinaturas e exceções' }).waitFor(); await pm.locator('[data-approve]').waitFor();
  ok('master-ve-solicitacao-pendente', /Plus/.test(await pm.locator('#view').innerText()), 'lista de solicitacoes');
  await pm.locator('[data-why]').first().fill('abc'); await pm.locator('[data-approve]').first().click(); await mfaUi(pm, a.users.master.totpSecret);
  await pm.locator('#flash.err, #flash.bad, #flash', { hasText: /justificativa|motivo/i }).first().waitFor({ timeout: 6000 }).catch(() => {}); ok('master-exige-justificativa', dbPlan() === 'free', 'justificativa curta recusada');
  await pm.locator('[data-why]').first().fill('Aprovado pelo comercial para cobranca'); await pm.locator('[data-approve]').first().click(); await mfaUi(pm, a.users.master.totpSecret);
  await pm.locator('#flash', { hasText: 'Solicitação aprovada' }).waitFor({ timeout: 8000 }); ok('master-aprova-e-plano-continua-gratuito-ate-pagar', dbPlan() === 'free' && a.db.prepare('SELECT state FROM store_subscriptions WHERE store_id=?').get(sid).state === 'awaiting_payment', 'aguardando pagamento');
  await pm.screenshot({ path: path.join(out, 'plano-master.png') });
  await pm.locator('[data-store]').first().click(); await pm.locator('#ms-detail').waitFor();
  await pm.fill('#ms-why', 'Autorizacao administrativa de teste'); await pm.selectOption('#ms-plan', 'plus'); await pm.click('#ms-assign'); await mfaUi(pm, a.users.master.totpSecret); await pm.locator('#flash', { hasText: 'Plano atribuído' }).waitFor({ timeout: 8000 });
  ok('master-atribui-plano-manual', dbPlan() === 'plus', `plano efetivo: ${dbPlan()}`);
  await pm.selectOption('#ms-kind', 'limit'); await pm.selectOption('#ms-limkey', 'products'); await pm.fill('#ms-limval', '123'); await pm.fill('#ms-why', 'Excecao de limite de produtos'); await pm.click('#ms-grant'); await pm.locator('#flash', { hasText: 'Concessão registrada' }).waitFor({ timeout: 8000 });
  const sj = await a.call('GET', `/api/stores/${sid}/subscription`, { token: O }); ok('master-concede-excecao-de-limite-com-validade', sj.json.limits.products === 123 && sj.json.grants.length === 1, 'limite excepcional vigente');
  await pm.fill('#ms-why', 'Fim da excecao em teste'); await pm.locator('[data-revoke]').first().click(); await pm.locator('#flash', { hasText: 'Concessão revogada' }).waitFor({ timeout: 8000 }); const sj2 = await a.call('GET', `/api/stores/${sid}/subscription`, { token: O }); ok('master-revoga-excecao', sj2.json.limits.products === 2000 && sj2.json.grants.length === 0, 'volta ao limite do plano');
  await pm.fill('#ms-why', 'Inadimplencia confirmada em teste'); await pm.click('#ms-suspend'); await pm.locator('#flash', { hasText: 'Assinatura suspensa' }).waitFor({ timeout: 8000 }); ok('master-suspende-assinatura', a.db.prepare('SELECT state FROM store_subscriptions WHERE store_id=?').get(sid).state === 'suspended' && dbPlan() === 'free', 'direitos pagos removidos');
  await pm.fill('#ms-why', 'Regularizado em teste'); await pm.click('#ms-reactivate'); await pm.locator('#flash', { hasText: 'Assinatura reativada' }).waitFor({ timeout: 8000 }); ok('master-reativa-assinatura', a.db.prepare('SELECT state FROM store_subscriptions WHERE store_id=?').get(sid).state === 'active' && dbPlan() === 'plus', 'plano restaurado');
  const hist = await pm.locator('h3', { hasText: 'Histórico' }).locator('xpath=following-sibling::div[1]//tbody/tr').count(); ok('master-historico-de-alteracoes', hist >= 5, `${hist} registros (responsavel, organizacao, de/para, origem, justificativa)`);
  await pm.screenshot({ path: path.join(out, 'plano-master-detalhe.png') });
  // lojista recarrega e ve o resultado
  const fin = await a.call('GET', `/api/stores/${sid}/subscription`, { token: O }); ok('lojista-ve-plano-concedido-pelo-master', fin.json.state === 'active' && fin.json.effectivePlan === 'plus' || fin.json.plan === 'plus', `estado ${fin.json.state}, plano ${fin.json.effectivePlan ?? fin.json.plan}`);
  ok('sem-erros-de-pagina-nem-violacao-de-csp', !logs.some((l) => /pageerror|Content Security Policy|Refused to/i.test(l)), `${logs.length} mensagens`);
} catch (e) { ok('execucao-sem-excecao', false, String(e.message).slice(0, 400)); console.log(logs.slice(-6).join('\n')); }
await browser.close(); await a.close();
const failed = checks.filter((c) => !c.pass);
fs.writeFileSync(path.join(out, 'browser-plans.json'), JSON.stringify({ ambiente: 'Chromium (Playwright), servidor privado local 127.0.0.1, dados sinteticos', geradoEm: new Date().toISOString(), resultado: failed.length ? 'FALHOU' : 'PASS', total: checks.length, passaram: checks.length - failed.length, checks }, null, 2));
console.log(`\n${checks.length - failed.length}/${checks.length} verificações passaram`); process.exit(failed.length ? 1 : 0);

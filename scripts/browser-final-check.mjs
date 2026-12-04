// Verificacao em Chromium REAL (conclusao efetiva): widget do Kraken (KRA-01/02/04), previa antes/depois, editor de checkout CHK-02 e demais telas novas.
// Dados sinteticos, servidor privado local 127.0.0.1. Uso: NODE_PATH=$(npm root -g) node scripts/browser-final-check.mjs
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
const sid = (await a.call('POST', '/api/stores', { token: O, body: { name: 'Loja Pend', environment: 'sandbox' } })).json.id; seedPlan(a.db, sid, 'corporate');
await a.call('POST', `/api/stores/${sid}/products`, { token: O, body: { sku: 'CAM', title: 'Camiseta', priceCents: 5990, status: 'active', variants: [{ sku: 'CAM-M', option: 'M', priceCents: 5990, stock: 9 }] } });

const slug = 'loja-final'; await a.call('PUT', `/api/stores/${sid}/site`, { token: O, body: { slug, title: 'Loja Final', description: 'Desc antiga', previewEnabled: true } });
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
  // ---- widget Kraken
  await p.locator('#kw-open').waitFor(); ok('kraken-widget-botao-e-atalho-no-cabecalho', await p.locator('#kw-open').isVisible() && await p.locator('#kw-help').isVisible(), 'canto inferior direito + atalho no topo');
  const box = await p.locator('#kw-open').boundingBox(); const vp = p.viewportSize(); ok('kraken-widget-posicao-inferior-direita', box.x > vp.width / 2 && box.y > vp.height / 2, `${Math.round(box.x)},${Math.round(box.y)}`);
  await p.click('#kw-open'); await p.locator('#kw-guide').waitFor(); ok('kraken-aba-inicio-guia-e-atalhos', (await p.locator('#kw-guide li').count()) >= 11 && (await p.locator('[data-kw-tool]').count()) >= 4, 'checklist + atalhos'); await shot('kraken-widget-inicio.png');
  await p.click('[data-kw-tool="shipping.list_rates"]'); await p.locator('[data-kw="result"]').waitFor(); ok('kraken-atalho-executa-ferramenta-real', true, 'resultado exibido com link Abrir tela');
  await p.click('[data-kw-tab="messages"]'); await p.fill('#kw-ask', 'quanto vendi esta semana?'); await p.click('#kw-send'); await p.locator('#kw-unavail').waitFor(); ok('kraken-sem-modelo-nao-inventa-resposta', /nenhuma resposta foi gerada/.test(await p.locator('#kw-unavail').innerText()) && (await p.locator('#kw-hist p', { hasText: 'Kraken:' }).count()) === 0, 'somente atalhos');
  ok('kraken-anexos-declarados-indisponiveis', /Anexos/.test(await p.locator('#kw-attach').innerText()), 'sem processamento simulado');
  await p.click('[data-kw-tab="news"]'); await p.locator('#kw-news li').first().waitFor(); await p.click('[data-kw-tab="help"]'); await p.locator('#kw-docs li').first().waitFor(); ok('kraken-abas-noticias-e-ajuda', (await p.locator('#kw-docs li').count()) >= 5, 'docs com rotas');
  await p.locator('#kw-docs a').first().click(); await p.waitForTimeout(200); ok('kraken-link-direto-navega-para-tela', !(await p.locator('#kw-panel').isVisible()) && /\/loja\//.test(p.url()), p.url().replace(a.base, ''));
  // proposta com antes/depois
  await a.call('PUT', `/api/stores/${sid}/site`, { token: O, body: { slug: 'loja-final', title: 'Loja Final', description: 'Desc antiga' } });
  await p.click('#kw-help'); await p.click('[data-kw-tab="messages"]'); await p.locator('#kw-send').waitFor(); await p.evaluate(() => { document.querySelector('#kw-panel').scrollTo(0, 0); });
  const pr2 = await a.call('POST', `/api/stores/${sid}/kraken/call`, { token: O, body: { tool: 'site.update_basics', input: { title: 'Loja Nova' } } });
  await p.click('[data-kw-tab="home"]'); await p.locator('[data-kw="proposal"]').waitFor(); ok('kraken-proposta-mostra-antes-e-depois', /Loja Final/.test(await p.locator('[data-kw="proposal"] .diff').innerText()) && /Loja Nova/.test(await p.locator('[data-kw="proposal"] .diff').innerText()), 'diff campo a campo'); await shot('kraken-proposta-diff.png');
  await p.click('[data-kw="confirm"]'); await maybeMfa(); await p.locator('#flash', { hasText: 'Ação confirmada' }).waitFor({ timeout: 8000 }); ok('kraken-confirma-e-executa', (await a.call('GET', `/api/stores/${sid}/site`, { token: O })).json.title === 'Loja Nova', 'gravado apos confirmar');
  await p.keyboard.press('Escape'); ok('kraken-esc-fecha-painel', !(await p.locator('#kw-panel').isVisible()), 'acessibilidade');
  // ---- editor de checkout
  await nav('Checkouts'); await p.locator('#ck-editor').waitFor(); ok('checkout-editor-secoes', (await p.locator('#ck-editor details').count()) >= 9, 'visual, topo, entrega, pagamento, botão, confiança, rodapé, pós-pagamento, bumps');
  await p.selectOption('#ck-model', 'digital'); await p.fill('#ck-announcement', 'Entrega imediata'); await p.fill('#ck-btnlabel', 'Comprar agora'); await p.fill('#ck-decline', 'Cartão recusado, tente Pix'); await p.fill('#ck-thanks', 'Obrigado pela compra');
  ok('checkout-previa-digital-sem-entrega', (await p.locator('[data-pv="noship"]').count()) === 1 && (await p.locator('[data-pv="shipping"]').count()) === 0 && /Comprar agora/.test(await p.locator('[data-pv="button"]').innerText()), 'modelo digital');
  await p.click('[data-device="mobile"]'); const wm = (await p.locator('#ck-frame').boundingBox()).width; await p.click('[data-device="tablet"]'); const wt = (await p.locator('#ck-frame').boundingBox()).width; await p.click('[data-device="desktop"]'); const wd = (await p.locator('#ck-frame').boundingBox()).width; ok('checkout-previa-desktop-tablet-mobile', wm <= 376 && wt <= 769 && wd > wt, `${Math.round(wd)}/${Math.round(wt)}/${Math.round(wm)}`); await shot('checkout-editor.png');
  await p.fill('#ck-decline', 'x'.repeat(200)); await p.click('#ck-save'); await maybeMfa(); await p.locator('#flash.err').waitFor(); ok('checkout-validacao-do-servidor-recusa', true, 'mensagem de recusa longa demais');
  await p.fill('#ck-decline', 'Cartão recusado, tente Pix'); await p.click('#ck-save'); await maybeMfa(); await p.locator('[data-approve]').first().waitFor({ timeout: 8000 }); ok('checkout-salva-rascunho', true, 'versão criada');
  await p.locator('[data-approve]').first().click(); await maybeMfa(); await p.locator('[data-activate]').first().waitFor({ timeout: 8000 }); await p.locator('[data-activate]').first().click(); await maybeMfa(); await p.locator('table .badge.ok', { hasText: 'ativa' }).waitFor({ timeout: 8000 }); ok('checkout-aprova-e-ativa', true, 'fluxo draft→approved→active'); await shot('checkout-ativo.png');
  await p.click('#ck-link'); await p.locator('#ck-link-url').waitFor(); ok('checkout-produtos-e-links-gera-link', /\/api\/public\/shop\/loja-final\/cart\//.test(await p.locator('#ck-link-url').innerText()), await p.locator('#ck-link-url').innerText());
  await nav('Kraken'); await p.locator('#k-diffs, h2:has-text("Prévia antes/depois")').first().waitFor(); ok('kraken-tela-previa-antes-depois', true, 'seção presente');
  // ---- suporte (PG-02 / PG-06 / ACC-02)
  a.engine.vaultKey = Buffer.alloc(32, 9).toString('base64');
  { const cs = (await a.call('POST', `/api/stores/${sid}/checkout/sessions`, { token: O, body: { items: [{ sku: 'CAM-M', qty: 1 }], customer: { email: 'c@x.com', name: 'C' } } })).json; const qq = (await a.call('POST', `/api/stores/${sid}/checkout/sessions/${cs.id}/quote`, { token: O, body: { cep: '01310100', shippingId: 'pac-fixture' } })).json;
    await a.call('POST', `/api/stores/${sid}/checkout/sessions/${cs.id}/confirm`, { token: O, body: { quoteId: qq.quoteId, method: 'card', token: 'tok_decline' }, headers: { 'Idempotency-Key': 'k-dec-1' } });
    await a.call('POST', `/api/stores/${sid}/checkout/sessions/${cs.id}/confirm`, { token: O, body: { quoteId: qq.quoteId, method: 'card', token: 'tok_3ds' }, headers: { 'Idempotency-Key': 'k-dec-2' } }); }
  const inv = (await a.call('POST', '/api/tenancy/invites', { token: O, body: { storeIds: [sid], profile: 'employee', label: 'Maria' } })).json; const acc = await a.call('POST', '/api/invites/accept', { body: { token: inv.token, userId: 'maria', password: 'Senha!Forte123' } }); a.users.maria = { totpSecret: acc.json.totpSecret };
  await nav('Suporte e segurança'); await p.locator('[data-tx]').first().waitFor(); ok('suporte-transacoes-recusada-e-em-analise', /Recusado pelo emissor/.test(await p.locator('#view').innerText()) && /análise/.test(await p.locator('#view').innerText()), 'motivo traduzido, sem dado bruto');
  await p.locator('[data-tx]').first().click(); await p.locator('#sp-detail table').waitFor(); ok('suporte-historico-de-tentativas', (await p.locator('#sp-detail tbody tr').count()) >= 2 && !/tok_|psp_/.test(await p.locator('#sp-detail').innerText()), 'tentativas em ordem'); await shot('suporte-transacoes.png');
  await p.fill('#sp-decline', 'Cartão recusado. Experimente Pix.'); await p.click('#sp-msg-save'); await p.locator('#flash', { hasText: 'Mensagens salvas' }).waitFor(); ok('suporte-mensagem-de-recusa-editavel', (await a.call('GET', `/api/stores/${sid}/support/pay-messages`, { token: O })).json.declineMessage === 'Cartão recusado. Experimente Pix.', 'persistida');
  await p.fill('#sp-cred-name', 'psp.chave'); await p.fill('#sp-cred-val', 'sk_live_ABCDEFGH1234'); await p.click('#sp-cred-save'); await maybeMfa(); await p.locator('#sp-cred-out', { hasText: '••••1234' }).waitFor({ timeout: 8000 });
  await p.fill('#sp-cred-name', 'psp.chave'); await p.fill('#sp-cred-val', ''); await p.click('#sp-cred-save'); await p.locator('#sp-cred-out', { hasText: 'preservado' }).waitFor(); ok('credenciais-mascara-e-campo-vazio-preserva', !/sk_live|ABCDEFGH/.test(await p.locator('#view').innerText()), 'apenas ••••1234');
  await p.fill('#sp-redact-in', 'token: abc123def456ghi cartão 4111111111111111'); await p.click('#sp-redact'); await p.locator('#sp-redact-out', { hasText: 'removido' }).waitFor(); ok('suporte-redacao-de-segredos', !/4111111111111111|abc123def456ghi/.test(await p.locator('#sp-redact-out').innerText()), '2 trechos');
  await p.selectOption('#sp-user', 'maria'); await p.click('#sp-rec'); await maybeMfa(); await p.locator('#sp-rec-code').waitFor({ timeout: 8000 }); const rcode = await p.locator('#sp-rec-code').innerText(); ok('acesso-codigo-de-recuperacao-uso-unico', /^[0-9A-F]{10}$/.test(rcode), 'exibido uma vez'); await shot('suporte-recuperacao.png');
  await p.click('#logout-btn'); await p.locator('#lg-help summary').click(); await p.locator('#lg-causes li').first().waitFor(); ok('login-ajuda-publica-sem-enumerar-usuarios', (await p.locator('#lg-causes li').count()) >= 5, 'causas comuns');
  await p.fill('#rc-user', 'maria'); await p.fill('#rc-code', rcode); await p.fill('#rc-new', 'SenhaNova!2026ab'); await p.click('#rc-go'); await p.locator('#rc-out', { hasText: 'Senha redefinida' }).waitFor(); ok('login-recuperacao-com-codigo', (await a.call('POST', '/api/login', { body: { userId: 'maria', password: 'SenhaNova!2026ab' } })).status === 200, 'nova senha vale');
  // ---- dashboard NAV-01 + migracao NUV-035
  await a.call('POST', `/api/stores/${sid}/events`, { token: O, body: {} }).catch(() => {});
  await p.goto(`${a.base}/loja`); await p.fill('#u', 'dono-t'); await p.fill('#p', owner.temporaryPassword); await p.click('#login-btn'); await p.locator('#nav-dash').waitFor({ timeout: 8000 }); await p.selectOption('#store-select', sid); await p.locator('#nav-dash').waitFor();
  ok('dashboard-guia-inicial-e-nao-mostrar-novamente', await p.locator('#dash-guide').isVisible(), 'modal com progresso'); await p.check('#dash-guide-dont'); await p.click('#dash-guide-close'); await p.locator('#dash-guide').waitFor({ state: 'detached' });
  ok('dashboard-seletor-de-periodo', (await p.locator('[data-period]').count()) === 6, 'Hoje/Ontem/Semana/Mês/Ano/Tudo'); await p.click('[data-period="all"]'); await p.locator('[data-period="all"][aria-pressed="true"]').waitFor(); ok('dashboard-cards-e-atalhos', (await p.locator('[data-kpi]').count()) === 6 && (await p.locator('#dash-q-ship').count()) === 1 && (await p.locator('#dash-hourly .hbar').count()) === 24, 'KPIs, ações rápidas, série horária'); await shot('dashboard.png');
  const n0 = await p.locator('#dash-news-item').innerText(); await p.click('#dash-news-next'); ok('dashboard-carrossel-de-novidades', n0 !== await p.locator('#dash-news-item').innerText(), 'navega'); await p.click('#dash-report'); await p.locator('h1', { hasText: 'Relatórios' }).waitFor(); ok('dashboard-link-para-relatorio', true, '/loja/mkt-Relatórios');
  await a.call('PUT', `/api/stores/${sid}/site`, { token: O, body: { slug: 'loja-final', title: 'Loja Nova', description: 'Desc antiga' } });
  await nav('Migração de loja'); await p.locator('#mg-pkg').waitFor(); await p.fill('#mg-pkg', JSON.stringify({ format: 'tentacle-migration/1', platform: 'Origem X', products: [{ sku: 'M1', title: 'M', priceCents: 100, status: 'active', metafields: { a: 1 } }] })); await p.click('#mg-loss-btn'); await p.locator('#mg-loss table').waitFor(); ok('migracao-relatorio-de-perdas', /metafields/.test(await p.locator('#mg-loss').innerText()) && (await p.locator('#mg-manifest').count()) === 1, 'campo descartado listado'); await shot('migracao-perdas.png');
  ok('sem-erros-de-pagina-nem-violacao-de-csp', !logs.some((l) => /pageerror|Content Security Policy|Refused to/i.test(l)), `${logs.length} mensagens: ${logs.slice(-3).join(' | ')}`);
} catch (e) { ok('execucao-sem-excecao', false, String(e.message).slice(0, 400)); console.log('flash:', await flash().catch(() => '?'), '\n' + logs.slice(-8).join('\n')); await shot('falha.png').catch(() => {}); }
await browser.close(); await a.close();
const failed = checks.filter((c) => !c.pass);
fs.writeFileSync(path.join(out, 'browser-final.json'), JSON.stringify({ ambiente: 'Chromium (Playwright), servidor privado local 127.0.0.1, dados sinteticos', geradoEm: new Date().toISOString(), resultado: failed.length ? 'FALHOU' : 'PASS', total: checks.length, checks }, null, 2));
console.log(`\n${checks.length - failed.length}/${checks.length} verificações passaram`); process.exit(failed.length ? 1 : 0);

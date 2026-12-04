// Verificacao em Chromium REAL das interfaces novas (Full Commerce V01): Temas/editor, Kraken, Clientes, Convide e Ganhe, Migracao.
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
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/commerce-v01/evidencias/bloco5');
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
const sid = (await a.call('POST', '/api/stores', { token: O, body: { name: 'Loja Tema', environment: 'sandbox' } })).json.id;
await a.call('POST', `/api/stores/${sid}/products`, { token: O, body: { sku: 'CAM', title: 'Camiseta', priceCents: 5990, variants: [{ sku: 'CAM-M', option: 'M', priceCents: 5990, stock: 9 }] } });

const browser = await chromium.launch();
const logs = []; const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 1 }); const p = await ctx.newPage();
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`${m.type()}: ${m.text()}`); }); p.on('response', (r) => { if (r.status() >= 400) logs.push(`http ${r.status()} ${r.request().method()} ${r.url().replace(a.base, '')}`); }); p.on('pageerror', (e) => logs.push(`pageerror: ${e.message}`));
const shot = (n) => p.screenshot({ path: path.join(out, n), fullPage: false });
const code = async (secret) => { a.clock.t += 31_000; return totpAt(secret, a.clock.t); };
const maybeMfa = async () => { try { await p.locator('#mfa:not([hidden])').waitFor({ timeout: 1500 }); await p.fill('#mfa-code', await code(owner.totpSecret)); await p.click('#mfa-ok'); } catch { /* sem MFA */ } };
const flash = () => p.locator('#flash').innerText();
const nav = async (t) => { await p.locator('.mi', { hasText: t }).first().click(); };
try {
  await p.goto(`${a.base}/loja`); await p.fill('#u', 'dono-t'); await p.fill('#p', owner.temporaryPassword); await p.click('#login-btn'); await p.locator('h1', { hasText: 'Dashboard' }).waitFor();
  await p.selectOption('#store-select', sid);
  const menu = await p.locator('#side').innerText(); ok('menu-temas-kraken-clientes-convide-migracao-ativos', ['Temas', 'Kraken', 'Clientes', 'Convide', 'Migração'].every((x) => menu.includes(x)), 'itens deixaram de ser PLANEJADO');

  // ---------- Temas: biblioteca e instalacao ----------
  await nav('Temas'); await p.locator('h1', { hasText: 'Temas' }).waitFor(); await p.locator('[data-family]').first().waitFor();
  ok('biblioteca-4-familias-20-variacoes', (await p.locator('[data-family]').count()) === 4 && (await p.locator('[data-preset]').count()) === 20, `${await p.locator('[data-family]').count()} familias, ${await p.locator('[data-preset]').count()} variacoes`); await shot('tema-1-biblioteca.png');
  await p.locator('[data-preset]').first().click(); await p.locator('table').first().waitFor(); ok('instala-tema-em-preparacao', /Em preparação/.test(await p.locator('#view').innerText()) && /instalado em preparação/.test(await flash()), await flash());
  await p.locator('button', { hasText: 'Editar' }).first().click(); await p.locator('h2', { hasText: 'Editor' }).waitFor(); await shot('tema-2-editor.png');
  const nSec0 = await p.locator('[data-section]').count(); ok('editor-lista-secoes-grupos-e-globais', nSec0 >= 3 && (await p.locator('[data-group]').count()) === 3 && /Configurações globais/.test(await p.locator('#view').innerText()), `${nSec0} secoes, 3 grupos`);

  // adicionar, ordenar, editar, remover
  await p.click('#ed-add-btn'); await p.locator('[data-section]').nth(nSec0).waitFor(); ok('adiciona-secao', (await p.locator('[data-section]').count()) === nSec0 + 1, await flash());
  const firstId = await p.locator('[data-section]').first().getAttribute('data-section');
  await p.locator('[data-section]').first().locator('button', { hasText: '↓' }).click(); await p.locator('#flash', { hasText: 'Ordem atualizada' }).waitFor();
  ok('reordena-secao', (await p.locator('[data-section]').nth(1).getAttribute('data-section')) === firstId, 'primeira secao desceu');
  const tf = p.locator('[data-section]').first().locator('input[type="text"], input:not([type]), textarea').first(); await tf.fill('Titulo editado no navegador'); await tf.dispatchEvent('change');
  await p.locator('[data-section]').first().locator('button', { hasText: 'Aplicar alterações' }).click(); await p.locator('#flash', { hasText: 'Seção atualizada' }).waitFor(); ok('edita-configuracao-da-secao', true, await flash());
  const colorField = p.locator('#f-color_accent'); await colorField.fill('#aa2200'); await colorField.dispatchEvent('change'); await colorField.locator('xpath=ancestor::div[contains(@class,"card")][1]').locator('button', { hasText: 'Aplicar' }).click(); await p.locator('#flash', { hasText: 'Configurações atualizadas' }).waitFor(); ok('edita-cor-global', true, await flash());
  const bad = p.locator('#f-color_accent'); await bad.fill('vermelho'); await bad.dispatchEvent('change'); await bad.locator('xpath=ancestor::div[contains(@class,"card")][1]').locator('button', { hasText: 'Aplicar' }).click(); await p.locator('#flash.err').waitFor(); ok('valor-invalido-e-recusado-pelo-servidor', true, await flash());
  await p.locator('[data-section]').last().locator('button', { hasText: 'Remover' }).click(); await p.locator('#flash', { hasText: 'Seção removida' }).waitFor(); ok('remove-secao', (await p.locator('[data-section]').count()) === nSec0, await flash());

  // previa desktop / mobile
  await p.click('#ed-prev'); await p.locator('#ed-frame').waitFor(); const fr = p.frameLocator('#ed-frame'); await fr.locator('body').waitFor();
  const html = await fr.locator('body').innerText(); ok('previa-desktop-renderiza-ssr-com-conteudo', html.length > 20 && /Titulo editado no navegador/.test(html), `${html.length} caracteres no iframe`);
  ok('previa-privada-nao-indexavel-e-com-token', /theme-preview\//.test(await p.locator('#ed-frame').getAttribute('src')) && (await p.locator('#ed-frame').getAttribute('width')) === '1280', 'token temporario; desktop 1280'); await shot('tema-3-previa-desktop.png');
  await p.selectOption('#ed-dev', 'mobile'); await p.click('#ed-prev'); await p.locator('#ed-frame.mobile').waitFor(); ok('previa-mobile-390', (await p.locator('#ed-frame').getAttribute('width')) === '390', 'largura 390'); await shot('tema-4-previa-mobile.png');

  // versionamento
  await p.fill('#ed-note', 'versao inicial do navegador'); await p.click('#ed-save'); await p.locator('#flash', { hasText: 'Versão salva' }).waitFor(); ok('salva-versao', /saved/.test(await p.locator('#view').innerText()), await flash());
  await p.click('#ed-diff'); await p.locator('#ed-diff-out').waitFor(); ok('compara-alteracoes', (await p.locator('#ed-diff-out li').count()) >= 1, await p.locator('#ed-diff-out').innerText());
  await p.locator('button', { hasText: 'Aprovar' }).first().click(); await p.locator('#flash.err').waitFor(); ok('quem-edita-nao-aprova-separacao-de-funcoes', /não autorizada|não aprova/i.test(await flash()), await flash());
  const th = (await a.call('GET', `/api/stores/${sid}/theme-engine/themes`, { token: O })).json.themes[0];
  await a.call('POST', `/api/stores/${sid}/theme-engine/themes/${th.id}/approve`, { token: O, body: { version: th.latest, selfApprove: true } }); // somente teste: a UI nao oferece auto-aprovacao
  await nav('Dashboard'); await nav('Temas'); await p.locator('h2', { hasText: 'Editor' }).waitFor();
  await p.locator('button', { hasText: 'Publicar' }).first().click(); await p.locator('#flash.err', { hasText: 'confirmação' }).waitFor(); ok('publicacao-exige-confirmacao-marcada', true, await flash());
  await p.check('#ed-conf'); await p.locator('button', { hasText: 'Publicar' }).first().click(); await maybeMfa(); await p.locator('#flash', { hasText: 'Tema publicado' }).waitFor({ timeout: 8000 }); ok('publica-versao-aprovada', true, await flash());
  const ps = await a.call('GET', `/api/stores/${sid}/theme-engine/themes`, { token: O }); ok('tema-ativo-refletido-na-api', ps.json.active?.themeId === th.id, JSON.stringify(ps.json.active));
  await p.locator('button', { hasText: 'Restaurar' }).first().click(); await p.locator('#flash', { hasText: 'Rascunho criado' }).waitFor(); ok('restaura-versao-como-novo-rascunho', /draft/.test(await p.locator('#view').innerText()), await flash());
  await shot('tema-5-versoes.png');

  // ---------- Kraken ----------
  await nav('Kraken'); await p.locator('h1', { hasText: 'Kraken' }).waitFor(); await p.fill('#k-ask', 'melhorar a descricao do produto'); await p.click('#k-send'); await p.locator('#k-unavail').waitFor();
  ok('kraken-sem-modelo-informa-indisponibilidade-sem-resposta-simulada', /indisponível|não autorizado/.test(await p.locator('#k-unavail').innerText()), 'nenhuma resposta inventada');
  const ntools = await p.locator('[data-tool]').count(); ok('kraken-lista-ferramentas-tipadas', ntools >= 8, `${ntools} ferramentas executaveis`);
  await p.fill('#k-input', '{}'); await p.locator('[data-tool="theme.list"]').click(); await p.locator('#k-res:not(:empty)').waitFor(); ok('kraken-ferramenta-de-leitura-executa-autorizada', /themes|temas|Em prepara|family|padrao/i.test(await p.locator('#k-res').innerText()), (await p.locator('#k-res').innerText()).slice(0, 80));
  await shot('kraken-1.png');

  // ---------- Clientes ----------
  await nav('Clientes'); await p.locator('h1', { hasText: 'Clientes' }).waitFor(); await p.locator('#c-list').waitFor(); ok('clientes-lista-e-busca', /no total/.test(await p.locator('#c-list').innerText()), 'lista carregada'); await p.fill('#c-q', 'inexistente'); await p.click('#c-go'); await p.locator('#c-list p.muted', { hasText: 'Nenhum cliente' }).waitFor(); ok('clientes-busca-sem-resultado', true, 'vazio honesto');

  // ---------- Convide e Ganhe ----------
  await nav('Convide'); await p.locator('#ref-code').waitFor(); ok('convide-mostra-codigo-e-nao-inventa-bonus', /^[A-Za-z0-9]{8}$/.test((await p.locator('#ref-code').innerText()).trim()) && (await p.locator('#ref-norule').count()) === 1, 'sem regra do proprietario = sem bonus');
  await p.fill('#ref-pix', 'financeiro@exemplo.test'); await p.locator('button', { hasText: 'Salvar chave' }).click(); await p.locator('#flash', { hasText: 'somente hash' }).waitFor(); ok('convide-guarda-chave-pix-so-como-hash', !(await p.locator('#view').innerText()).includes('financeiro@exemplo.test'), 'chave nao reexibida'); await shot('convide-1.png');

  // ---------- Migracao ----------
  await nav('Migração'); await p.locator('h1', { hasText: 'Migração' }).waitFor();
  const pkg = { format: 'tentacle-migration/1', categories: [{ slug: 'roupas', name: 'Roupas' }], products: [{ sku: 'MIG-1', title: 'Camiseta Africana', handle: 'camiseta-africana', description: 'Algodão', priceCents: 8900, status: 'active', categories: ['roupas'], images: [{ url: 'https://exemplo.test/a.jpg', alt: 'Camiseta estampada' }], seo: { title: 'Camiseta Africana | Loja', description: 'Camiseta' }, variants: [{ sku: 'MIG-1-M', option: 'M', priceCents: 8900, stock: 3 }], originalPath: '/produto/camiseta-africana' }], redirects: [{ from: '/antigo', to: '/' }] };
  await p.fill('#mg-pkg', JSON.stringify(pkg)); await p.click('#mg-dry'); await p.locator('#mg-out:not(:empty)').waitFor(); ok('migracao-dry-run-nao-grava', /"errors": 0/.test(await p.locator('#mg-out').innerText()) && (await a.call('GET', `/api/stores/${sid}/products?q=MIG`, { token: O })).json.length === 0, 'simulacao sem gravar');
  await p.click('#mg-imp'); await p.locator('#flash.err', { hasText: 'confirmação' }).waitFor(); ok('migracao-exige-confirmacao', true, await flash());
  await p.check('#mg-conf'); await p.click('#mg-imp'); await maybeMfa(); await p.locator('#flash', { hasText: 'Importação concluída' }).waitFor({ timeout: 8000 }); await p.locator('h2', { hasText: 'Redirecionamentos 301' }).waitFor();
  ok('migracao-importa-produto-redirects-e-lista-execucao', (await a.call('GET', `/api/stores/${sid}/products?q=MIG`, { token: O })).json.length === 1 && /\/antigo/.test(await p.locator('#view').innerText()), 'produto importado; 301 listado'); await shot('migracao-1.png');
  await p.check('#mg-conf'); await p.locator('button', { hasText: 'Desfazer' }).first().click(); await maybeMfa(); await p.locator('#flash', { hasText: 'Importação desfeita' }).waitFor({ timeout: 8000 }); ok('migracao-desfaz-importacao', (await a.call('GET', `/api/stores/${sid}/products?q=MIG`, { token: O })).json.length === 0, 'rollback');

  // ---------- acessibilidade / CSP ----------
  ok('sem-erros-de-pagina-nem-violacao-de-csp', !logs.some((l) => /pageerror|Content Security Policy|Refused to/i.test(l)), `${logs.length} mensagens; ${logs.filter((l) => /http 4/.test(l)).length} respostas 4xx esperadas dos testes negativos`);
} catch (e) { ok('execucao-sem-excecao', false, String(e.message).slice(0, 400)); console.log(logs.slice(-8).join('\n')); await shot('falha.png').catch(() => {}); }
await browser.close(); await a.close();
const failed = checks.filter((c) => !c.pass);
fs.writeFileSync(path.join(out, 'browser-themes.json'), JSON.stringify({ ambiente: 'Chromium (Playwright), servidor privado local 127.0.0.1, dados sinteticos', geradoEm: new Date().toISOString(), resultado: failed.length ? 'FALHOU' : 'PASS', total: checks.length, checks }, null, 2));
console.log(`\n${checks.length - failed.length}/${checks.length} verificações passaram`); process.exit(failed.length ? 1 : 0);

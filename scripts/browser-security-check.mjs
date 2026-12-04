// Verificacao em Chromium real (dados sinteticos, ambiente privado local). Evidencia: docs/evidencias/browser-security.json
// Cobre seguranca (rascunho, troca de conta, revogacao, MFA, erro 500) E a jornada funcional do Painel Geral.
// Uso: NODE_PATH=$(npm root -g) node scripts/browser-security-check.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';
import { seedPlan } from '../test/seed-plan.js';
import { SYNTHETIC_BRIEFING } from '../test/helpers.js';
import { totpAt } from '../src/totp.js';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/evidencias');
import httpMod from 'node:http';
const checks = [];
const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };

const a = await bootApi({ serverOpts: { background: true }, envOpts: { limits: { maxTokensPerCall: 30000, maxTokensPerSession: 400000 } } });
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: 1360, height: 900 }, deviceScaleFactor: 2, colorScheme: 'dark' });
const page = await ctx.newPage();
const consoleMsgs = []; const pageErrors = [];
page.on('console', (m) => consoleMsgs.push(`${m.type()}: ${m.text()}`));
page.on('pageerror', (e) => pageErrors.push(e.message));
page.on('dialog', (d) => d.accept()); // guarda de trabalho nao salvo (roteador): aqui a jornada confirma a saida; o comportamento da guarda e provado em browser-nav-check.mjs

const login = async (user) => { await page.fill('#user', user); await page.fill('#password', a.pw); await page.click('#login-btn'); await page.waitForSelector('#workspace:not([hidden])'); };
// Dentro de um ambiente (rota /tdc/ambientes/*), o menu proprio do ambiente substitui o global: o item "Matriz de testes" chama-se "Casos e matriz".
const NAV_ALIAS = { 'Matriz de testes': ['Matriz de testes', 'Casos e matriz'] };
const nav = async (label) => { for (const l of NAV_ALIAS[label] ?? [label]) { const it = page.locator('.menu .mi.sub', { hasText: l }).first(); if (await it.count()) { await it.click(); return; } } const back = page.locator('.menu .mi.sub', { hasText: 'Voltar ao Painel Geral' }); if (await back.count()) { await back.first().click(); await page.waitForURL('**/tdc/painel'); } await page.locator('.menu .mi.sub', { hasText: label }).first().click(); };
const draft = () => page.evaluate(() => sessionStorage.getItem('tdc.draft'));
const text = () => page.locator('body').innerText();
const shot = (name, full = false) => page.screenshot({ path: path.join(out, name), fullPage: full });
const flashText = () => page.locator('#flash').innerText();

try {
  const resp = await page.goto(`${a.base}/`); const h = resp.headers();
  ok('cabecalhos-no-navegador', h['content-security-policy']?.includes("frame-ancestors 'none'") && h['x-content-type-options'] === 'nosniff' && h['referrer-policy'] === 'no-referrer' && h['cache-control'] === 'no-store', 'CSP, nosniff, referrer e no-store na resposta real');
  await shot('painel-1-login.png');
  // teclado: Tab sai da senha para o botao Entrar
  await page.focus('#password'); await page.keyboard.press('Tab');
  ok('teclado-foco-em-entrar', (await page.evaluate(() => document.activeElement.id)) === 'login-btn', 'a ordem de foco segue o formulario');

  // --- seguranca: rascunho e troca de conta na MESMA aba
  await login('member-a');
  await nav('Novo trabalho');
  await page.fill('#briefing', 'RASCUNHO-SINTETICO-DA-CONTA-A');
  ok('rascunho-salvo-com-expiracao', (await draft())?.includes('RASCUNHO-SINTETICO-DA-CONTA-A'), 'rascunho existe enquanto a conta A usa a aba');
  await page.click('#logout'); await page.waitForSelector('#login:not([hidden])');
  ok('logout-limpa-rascunho-e-tela', (await draft()) === null && !(await page.content()).includes('RASCUNHO-SINTETICO'), 'sessionStorage vazio e DOM sem o texto da conta A');
  await login('member-b'); await nav('Novo trabalho');
  ok('troca-de-conta-sem-vazamento', (await page.inputValue('#briefing')) === '' && !(await text()).includes('RASCUNHO') && !(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).includes('RASCUNHO'), 'conta B (outra organizacao) nao herda rascunho');
  await page.click('#logout'); await page.waitForSelector('#login:not([hidden])');

  // --- jornada funcional como proprietario
  await login('owner-a');
  ok('painel-geral-abre-com-indicadores', (await text()).includes('Painel Geral') && (await page.locator('.gauge').count()) === 7 && (await page.locator('.rack').count()) === 3, '7 indicadores calculados e 3 racks (Sandbox, Testing, Staging)');
  await page.waitForFunction(() => document.getElementById('health')?.classList.contains('led-ok'));
  ok('estado-do-servidor-visivel', true, 'LED de saude do servidor acende a partir de /healthz');
  await shot('painel-2-visao-geral-escuro.png', true);

  await nav('Registro');
  await page.fill('#pj-name', 'Loja de teste'); await page.selectOption('#pj-kind', 'module'); await page.click('text=Registrar');
  await page.waitForSelector('.row:has-text("Loja de teste")');
  ok('registro-cria-item-com-tipo-distinto', (await text()).includes('Módulo'), 'item registrado como Módulo (tipo distinto de Projeto)');
  await page.fill('#pj-name', 'Dados do cliente'); await page.check('#pj-real'); await page.click('text=Registrar'); await page.waitForSelector('.row:has-text("Dados do cliente")');

  await nav('Ambientes');
  await page.waitForSelector('#pm-project');
  await page.selectOption('#pm-project', { label: 'Loja de teste (Módulo)' }); await page.selectOption('#pm-env', 'sandbox'); await page.getByRole('button', { name: 'Promover', exact: true }).click();
  await page.waitForSelector('.rack:has-text("Sandbox") .slot:has-text("Loja de teste")');
  const racks = async () => page.evaluate(() => [...document.querySelectorAll('.rack')].map((r) => r.querySelectorAll('.slot:not(.empty)').length));
  ok('promocao-acende-so-o-rack-escolhido', JSON.stringify(await racks()) === '[1,0,0]', `racks (sandbox, testing, staging) = ${JSON.stringify(await racks())}`);
  await page.getByRole('button', { name: 'Promover', exact: true }).click(); await page.waitForFunction(() => document.getElementById('flash').textContent.includes('Já estava'));
  ok('promocao-repetida-nao-duplica', JSON.stringify(await racks()) === '[1,0,0]', await flashText());
  await page.selectOption('#pm-project', { label: 'Dados do cliente (Projeto)' }); await page.getByRole('button', { name: 'Promover', exact: true }).click();
  await page.waitForFunction(() => document.getElementById('flash').textContent.length > 0);
  ok('dados-reais-bloqueados-na-promocao', /bloqueados até a homologação/.test(await flashText()) && JSON.stringify(await racks()) === '[1,0,0]', await flashText());
  await page.selectOption('#pm-project', { label: 'Loja de teste (Módulo)' }); await page.selectOption('#pm-env', 'staging'); await page.getByRole('button', { name: 'Promover', exact: true }).click();
  await page.waitForSelector('#mfa:not([hidden])', { timeout: 5000 });
  await shot('painel-3-mfa-exigido-para-staging.png');
  a.clock.t += 31_000; await page.fill('#mfa-code', '000000'); await page.click('#mfa-ok');
  await page.waitForFunction(() => document.querySelector('#mfa-error')?.textContent.length > 0);
  ok('mfa-codigo-invalido-recusado', true, 'codigo errado nao libera a promocao a Staging');
  await page.fill('#mfa-code', totpAt(a.users['owner-a'].totpSecret, a.clock.t)); await page.click('#mfa-ok');
  await page.waitForSelector('.rack:has-text("Staging") .slot:has-text("Loja de teste")');
  ok('mfa-libera-promocao-a-staging', JSON.stringify(await racks()) === '[1,0,1]', `racks = ${JSON.stringify(await racks())} (Testing seguiu vazio)`);
  await shot('painel-4-ambientes-racks.png', true);

  // trabalho da equipe de 8 agentes
  await nav('Novo trabalho');
  await page.fill('#title', 'Encaminhar projeto sintetico'); await page.fill('#briefing', SYNTHETIC_BRIEFING); await page.selectOption('#env', 'testing');
  await page.click('text=Enviar briefing');
  await page.waitForSelector('.steps .step', { timeout: 10000 });
  await page.waitForFunction(() => [...document.querySelectorAll('.row')].some((r) => r.textContent.includes('Aprovação do proprietário') && r.textContent.includes('Aguardando você')), null, { timeout: 40000 });
  ok('equipe-percorre-ate-o-gate-humano', (await page.locator('.steps .step').count()) === 11, '11 tarefas na cadeia; a promocao espera uma pessoa');
  await shot('painel-5-work-center-gate.png', true);
  await nav('Fila de decisões');
  await page.waitForSelector('h1:has-text("Aprovações")'); await page.waitForSelector('.row:has-text("Aguardando você")');
  ok('fila-de-aprovacoes-lista-o-gate', (await text()).includes('Pede confirmação em duas etapas'), 'o gate critico aparece com o aviso de MFA');
  await page.getByRole('button', { name: 'Aprovar' }).first().click();
  await page.waitForFunction(() => !document.body.innerText.includes('Aguardando você'), null, { timeout: 15000 });
  await nav('Trabalhos'); await page.locator('text=Abrir').first().click();
  await page.waitForFunction(() => document.querySelectorAll('.row .led-ok').length >= 11, null, { timeout: 40000 });
  ok('aprovacao-humana-conclui-a-entrega', true, '11/11 tarefas concluidas apos a aprovacao por pessoa');

  await nav('Profissionais');
  await page.waitForSelector('.trail .node');
  await page.locator('.trail .node', { hasText: 'Desenvolvedor Backend' }).click();
  await page.waitForSelector('.panel h2:has-text("Backend")');
  const teamText = await text();
  ok('equipe-mostra-estado-honesto', /AG-05-01/.test(teamText) && /SIMULADO/.test(teamText) && !/executado com modelo real/.test(teamText), 'Backend aparece como executado com modelo SIMULADO, nunca como real');
  await shot('painel-6-equipe.png', true);
  await page.click('text=Suspender este profissional'); await page.waitForSelector('text=Retomar este profissional');
  ok('suspensao-de-agente-pelo-painel', (await text()).includes('Suspenso pelo operador'), 'a suspensao aparece no estado do profissional');
  await page.click('text=Retomar este profissional'); await page.waitForSelector('text=Suspender este profissional');
  await nav('Auditoria e alertas'); await page.waitForSelector('.row:has-text("project.promote")');
  ok('auditoria-mostra-promocoes-e-negacoes', /negado/.test(await text()) && /permitido/.test(await text()), 'eventos permitidos e negados aparecem com LED e texto');

  // tema claro e responsividade
  await nav('Visão geral'); await page.click('#theme'); await page.waitForSelector('.rack');
  await shot('painel-7-visao-geral-claro.png', true);
  await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(300);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const culprits = overflow > 1 ? await page.evaluate(() => [...document.querySelectorAll('body *')].filter((e) => e.getBoundingClientRect().right > innerWidth + 1 && e.offsetParent !== null).slice(0, 4).map((e) => `${e.tagName}.${e.className || e.id}`).join(',')) : '';
  ok('celular-sem-rolagem-horizontal', overflow <= 1, `excesso horizontal: ${overflow}px em 390px ${culprits}`);
  await shot('painel-8-celular.png', true);
  await page.setViewportSize({ width: 1360, height: 900 });
  const unnamed = await page.evaluate(() => [...document.querySelectorAll('button, input, select, textarea')].filter((el) => !el.hidden && el.offsetParent !== null).filter((el) => !(el.innerText?.trim() || el.getAttribute('aria-label') || (el.id && document.querySelector(`label[for="${el.id}"]`)) || el.closest('label'))).length);
  ok('controles-visiveis-tem-nome-acessivel', unnamed === 0, `${unnamed} controle(s) sem nome acessivel`);

  // --- cofre, repositorios, integracoes e organizacao (comportamento real, valor do segredo nunca na tela)
  a.engine.vaultKey = (await import('node:crypto')).randomBytes(32).toString('base64');
  const SEGREDO = ['SEGREDO', 'SINTETICO', 'DO', 'NAVEGADOR', '0001'].join('-');
  const mfaIfAsked = async () => { await page.waitForTimeout(400); if (await page.locator('#mfa:not([hidden])').count()) { a.clock.t += 31_000; await page.fill('#mfa-code', totpAt(a.users['owner-a'].totpSecret, a.clock.t)); await page.click('#mfa-ok'); } };
  await nav('Cofre de credenciais');
  await page.fill('#cr-name', 'openrouter.key'); await page.fill('#cr-value', SEGREDO); await page.getByRole('button', { name: 'Guardar no cofre' }).click(); await mfaIfAsked();
  await page.locator('.row', { hasText: 'openrouter.key' }).waitFor();
  ok('cofre-guarda-e-nao-exibe-o-valor', !(await page.content()).includes(SEGREDO) && (await text()).includes('openrouter.key') && (await page.inputValue('#cr-value')) === '', 'valor limpo do campo e ausente da pagina; lista mostra so metadados');
  await shot('painel-9-cofre.png');
  await nav('Repositórios privados');
  await page.fill('#rp-url', 'https://github.com/agenciapalhano/tentacle-digital.git'); await page.getByRole('button', { name: 'Registrar repositório privado' }).click();
  await page.locator('.row', { hasText: 'agenciapalhano/tentacle-digital' }).waitFor();
  await page.fill('#rp-url', 'http://evil.example/x/y'); await page.getByRole('button', { name: 'Registrar repositório privado' }).click(); await page.waitForTimeout(500);
  ok('repositorio-privado-registrado-e-url-invalida-recusada', (await text()).includes('agenciapalhano/tentacle-digital') && a.db.prepare('SELECT COUNT(*) c FROM repositories').get().c === 1, 'so a URL valida entrou');
  await nav('Conexões');
  await page.fill('#in-name', 'openrouter'); await page.fill('#in-scopes', 'chat, models:read'); await page.fill('#in-cred', 'openrouter.key'); await page.getByRole('button', { name: 'Cadastrar' }).click();
  await page.locator('.row', { hasText: 'Pendente' }).waitFor();
  await page.getByRole('button', { name: 'Ativar' }).click(); await mfaIfAsked(); await page.locator('.row', { hasText: 'openrouter' }).getByText('Ativa', { exact: true }).waitFor();
  ok('integracao-ativada-com-credencial-pronta', a.db.prepare("SELECT status FROM integrations WHERE name='openrouter'").get().status === 'active', 'pendente -> ativa apos MFA e credencial no cofre');
  await shot('painel-10-integracoes.png');
  await nav('Dados da organização'); await page.locator('h1', { hasText: 'Organização' }).waitFor(); ok('organizacao-mostra-contagens-reais', (await text()).includes('org-a') && (await text()).includes('Repositórios'), 'dados da propria organizacao');

  // --- Testing Center: caso, resultado com evidencia, e resultado fica DESATUALIZADO quando o ambiente recebe versao nova
  a.clock.t += 31_000; const ownTok = await a.login('owner-a'); await a.mfa(ownTok, 'owner-a');
  const tproj = (await a.call('POST', '/api/projects', { token: ownTok, body: { name: 'Alvo dos testes', kind: 'project' } })).json.id;
  await nav('Matriz de testes'); await page.locator('h1', { hasText: 'Testing Center' }).waitFor();
  await page.selectOption('#ts-proj', tproj); await page.locator('h1', { hasText: 'Testing Center' }).waitFor();
  await page.fill('#ts-key', 'CT-01'); await page.fill('#ts-title', 'Promover projeto ao Sandbox'); await page.fill('#ts-area', 'Ambientes'); await page.fill('#ts-action', 'Promover');
  await page.getByRole('button', { name: 'Definir caso' }).click(); await page.locator('.row', { hasText: 'CT-01' }).waitFor();
  await page.selectOption('#rs-res', 'pass'); await page.fill('#rs-ver', 'v1'); await page.getByRole('button', { name: 'Registrar', exact: true }).click(); await page.waitForTimeout(500);
  ok('testing-pass-sem-evidencia-e-recusado', a.db.prepare('SELECT COUNT(*) c FROM test_runs').get().c === 0, 'a interface exibiu o erro do servidor e nada foi gravado');
  await page.fill('#rs-ev', 'captura da promocao conferida'); await page.getByRole('button', { name: 'Registrar', exact: true }).click();
  await page.locator('.row', { hasText: 'CT-01' }).getByText('Sandbox: Aprovado v1').waitFor();
  const pr = await a.call('POST', `/api/projects/${tproj}/promote`, { token: ownTok, headers: { 'Idempotency-Key': 'tst-ui-1' }, body: { environment: 'sandbox', version: 'v2' } }); if (pr.status >= 300) console.log('DEBUG promote', pr.status, JSON.stringify(pr.json));
  await nav('Matriz de testes'); await page.locator('.row', { hasText: 'CT-01' }).getByText('Sandbox: Desatualizado v1').waitFor();
  ok('testing-resultado-desatualizado-apos-nova-versao', true, 'pass de v1 aparece como desatualizado quando o Sandbox recebe v2');
  await shot('painel-11-testing-center.png');

  // --- Execucao dos ambientes: release real, promocao, iniciar, o app responde, parar
  a.engine.runtimeHome = (await import('node:fs')).mkdtempSync(path.join((await import('node:os')).tmpdir(), 'tdc-rt-ui-'));
  const rtApp = "import http from 'node:http'; http.createServer((q, r) => r.end(q.url === '/healthz' ? 'ok' : 'ola do ambiente')).listen(Number(process.env.PORT), '127.0.0.1');";
  await nav('Execução dos ambientes'); await page.locator('h1', { hasText: 'Execução dos ambientes' }).waitFor();
  await page.selectOption('#rt-proj', tproj); await page.locator('h1', { hasText: 'Execução dos ambientes' }).waitFor();
  await page.fill('#rl-ver', 'v2'); await page.fill('#rl-code', rtApp); await page.getByRole('button', { name: 'Criar release' }).click();
  await page.locator('.row', { hasText: 'v2' }).first().waitFor();
  ok('release-criada-pela-interface', a.db.prepare("SELECT COUNT(*) c FROM releases WHERE version='v2'").get().c === 1, 'release imutavel gravada');
  await page.locator('section.rack', { hasText: 'Sandbox' }).getByRole('button', { name: 'Iniciar' }).click(); await page.locator('section.rack', { hasText: 'Sandbox' }).getByText('Rodando').waitFor({ timeout: 20000 });
  const rtPort = a.db.prepare("SELECT port FROM runtimes WHERE environment='sandbox' AND status='running'").get().port;
  const rtBody = await new Promise((res, rej) => httpMod.get({ host: '127.0.0.1', port: rtPort, path: '/' }, (x) => { let b = ''; x.on('data', (c) => (b += c)); x.on('end', () => res(b)); }).on('error', rej));
  ok('ambiente-executa-de-verdade', rtBody === 'ola do ambiente', 'o app promovido respondeu na porta local do Sandbox');
  await shot('painel-12-execucao.png');
  await page.locator('section.rack', { hasText: 'Sandbox' }).getByRole('button', { name: 'Parar' }).click(); await page.locator('section.rack', { hasText: 'Sandbox' }).getByText('Parado').waitFor();
  ok('ambiente-para-pela-interface', a.db.prepare("SELECT status FROM runtimes WHERE environment='sandbox'").get().status === 'stopped', 'status parado e processo encerrado');

  // --- Commerce Studio: loja, produto, pedido de teste, pagamento simulado baixa estoque uma vez, tema com MFA
  await nav('Operação da loja'); await page.locator('h1', { hasText: 'Commerce Studio' }).waitFor();
  await page.fill('#st-name', 'Loja do navegador'); await page.getByRole('button', { name: 'Criar loja' }).click(); await page.locator('#st-sel').waitFor();
  await page.getByRole('button', { name: 'Produtos', exact: true }).click();
  await page.fill('#pd-sku', 'NAV-1'); await page.fill('#pd-title', 'Caneca de teste'); await page.fill('#pd-price', '39,90'); await page.fill('#pd-stock', '5');
  await page.getByRole('button', { name: 'Cadastrar produto' }).click(); await page.locator('.row', { hasText: 'Caneca de teste' }).waitFor();
  ok('commerce-produto-cadastrado', a.db.prepare("SELECT price_cents p FROM products WHERE sku='NAV-1'").get().p === 3990, 'preco em centavos: 39,90 -> 3990');
  await page.getByRole('button', { name: 'Pedidos', exact: true }).click(); await page.locator('#od-sku').waitFor();
  await page.getByRole('button', { name: 'Criar pedido de teste' }).click(); await page.locator('.row', { hasText: 'Aguardando pagamento' }).waitFor();
  await page.getByRole('button', { name: 'Simular aprovado' }).click(); await page.locator('.row', { hasText: 'Pago' }).waitFor();
  ok('commerce-pagamento-simulado-baixa-estoque-uma-vez', a.db.prepare("SELECT stock s FROM variants WHERE sku='NAV-1'").get().s === 4 && a.db.prepare("SELECT COUNT(*) c FROM payment_events").get().c === 1, 'estoque 5 -> 4 e um unico evento');
  await page.getByRole('button', { name: 'Loja virtual e tema' }).click(); await page.locator('#th-name').waitFor();
  await page.fill('#th-name', 'Tema inicial'); await page.getByRole('button', { name: 'Salvar versão' }).click(); await page.locator('.row', { hasText: 'Tema inicial' }).waitFor();
  await page.getByRole('button', { name: 'Ativar', exact: true }).click(); await mfaIfAsked(); await page.locator('.row', { hasText: 'Tema inicial' }).getByText('Ativa', { exact: true }).waitFor();
  ok('commerce-tema-ativado-com-mfa', a.db.prepare('SELECT version v FROM theme_active').get().v === 1, 'versao 1 ativa apos confirmacao em duas etapas');
  await shot('painel-13-commerce.png');

  // --- Commerce Studio construtor: abertura, projetos, biblioteca de temas, editor GrapesJS isolado, integracoes
  await nav('Início'); await page.locator('h1', { hasText: 'O que você vai desenvolver hoje?' }).waitFor();
  ok('studio-abertura-estilo-conversa', (await page.locator('#cs-ask').count()) === 1 && (await page.locator('.cs-card.off').count()) >= 2, 'campo de conversa e estudios ainda nao implementados marcados como tal');
  await page.fill('#cs-ask', 'quero um tema novo para moda'); await page.keyboard.press('Enter'); await page.locator('h1', { hasText: 'Biblioteca de temas' }).waitFor();
  await page.fill('#cs-t-name', 'Tema do navegador'); await page.getByRole('button', { name: 'Criar tema do esqueleto técnico' }).click(); await page.locator('h2', { hasText: 'Tema do navegador' }).waitFor();
  const pv = page.frameLocator('iframe.frame').frameLocator('iframe'); await pv.getByText('Produto sintético 1').first().waitFor({ timeout: 8000 });
  ok('tema-previa-isolada-renderiza', true, 'previa em iframe sandbox sem scripts mostra a home com produtos sinteticos');
  await page.locator('#cs-route').selectOption('/produto'); await pv.getByRole('button', { name: 'Adicionar ao carrinho' }).waitFor({ timeout: 8000 });
  await page.selectOption('#cs-target', 'shopify'); await page.getByRole('button', { name: 'Gerar relatório' }).click(); await page.locator('#cs-report', { hasText: 'Nenhum arquivo gerado' }).waitFor();
  ok('conversao-externa-nao-finge', a.db.prepare("SELECT exportable e FROM conversion_jobs WHERE target='shopify'").get().e === 0, 'destino Shopify gerou relatorio e nenhum arquivo');
  await shot('painel-14-temas.png');
  await page.getByRole('button', { name: 'Referências por plataforma' }).click(); await page.locator('h2', { hasText: 'Referências (75)' }).waitFor();
  await page.selectOption('#cs-plat', 'nuvemshop'); await page.locator('.row', { hasText: 'Zenit Flex' }).waitFor();
  ok('biblioteca-referencias-por-plataforma', !(await text()).includes('Atelier Âmbar —') && (await text()).includes('Reprovados pelo proprietário'), 'referencias filtradas por plataforma; reprovados so aparecem como reprovados');
  await nav('Catálogo'); await page.locator('h1', { hasText: 'Biblioteca de integrações' }).waitFor();
  await page.locator('.cs-card', { hasText: 'Nuvemshop' }).first().waitFor();
  ok('catalogo-integracoes-honesto', (await text()).includes('Conector: não implementado') && !(await text()).includes('Estado: conectado'), 'nenhum item aparece como conectado');
  await nav('Editor visual'); await page.fill('#cs-b-name', 'Página do navegador'); await page.getByRole('button', { name: 'Criar', exact: true }).click();
  const ed = page.frameLocator('iframe.editor'); await ed.locator('.gjs-block').first().waitFor({ timeout: 15000 });
  await page.waitForTimeout(500);
  const blk = await ed.locator('.gjs-block', { hasText: 'Destaque principal' }).boundingBox(); const cv = await ed.locator('.gjs-frame-wrapper').boundingBox();
  await page.mouse.move(blk.x + blk.width / 2, blk.y + blk.height / 2); await page.mouse.down(); await page.mouse.move(blk.x + blk.width / 2 + 12, blk.y + blk.height / 2 + 12); await page.waitForTimeout(150);
  for (const [dx, dy] of [[60, 40], [140, 80], [220, 120], [230, 130]]) { await page.mouse.move(cv.x + dx, cv.y + dy, { steps: 6 }); await page.waitForTimeout(120); }
  await page.mouse.up(); await page.waitForTimeout(600);
  await ed.locator('#seo-toggle').click(); await ed.locator('#seo-title').fill('Página de teste'); await ed.locator('#seo-desc').fill('Descrição de teste');
  await ed.locator('#save').click(); await page.locator('#flash', { hasText: 'Versão 1 salva' }).waitFor({ timeout: 8000 });
  const bv = a.db.prepare('SELECT data FROM build_versions WHERE version=1').get(); const bd = JSON.parse(bv.data);
  ok('editor-arrastar-bloco-e-salvar-versao', /Título principal da página/.test(bd.html) && bd.seo.title === 'Página de teste' && !/<script/.test(bd.html), 'bloco arrastado no GrapesJS, salvo como versao higienizada com SEO');
  await shot('painel-15-editor.png');
  await page.getByRole('button', { name: 'Ativar', exact: true }).click(); await mfaIfAsked(); await page.locator('.row', { hasText: 'Versão 1' }).getByText('Ativa', { exact: true }).waitFor();
  ok('editor-ativacao-com-mfa', a.db.prepare('SELECT version v FROM build_active').get().v === 1, 'versao 1 ativa apos confirmacao em duas etapas');

  // --- Checkout Studio, App Store e Design Studio: jornadas reais no navegador
  const mkStore = await a.call('POST', '/api/stores', { token: ownTok, body: { name: 'Loja checkout UI', environment: 'sandbox' } }); const csid = mkStore.json.id; seedPlan(a.db, csid, 'plus');
  await a.call('POST', `/api/stores/${csid}/products`, { token: ownTok, body: { sku: 'UI-1', title: 'Produto UI', priceCents: 5000, status: 'active', variants: [{ sku: 'UI-1-V', option: '', priceCents: 5000, stock: 5 }] } });
  await nav('Checkout Studio'); await page.locator('h1', { hasText: 'Checkout Studio' }).waitFor(); await page.selectOption('#s2-store', { label: 'Loja checkout UI (plus)' }); await page.locator('#ck-save').waitFor();
  await page.fill('#ck-primary', '#112233'); await page.fill('#ck-trust', 'Compra segura'); await page.click('#ck-save'); await page.locator('#flash', { hasText: 'Versão 1 salva' }).waitFor({ timeout: 8000 });
  await page.getByRole('button', { name: 'Aprovar', exact: true }).click(); await mfaIfAsked(); await page.getByRole('button', { name: 'Ativar', exact: true }).waitFor(); await page.getByRole('button', { name: 'Ativar', exact: true }).click(); await mfaIfAsked(); await page.locator('.row', { hasText: 'v1 (ativa)' }).waitFor({ timeout: 8000 });
  const lay = JSON.parse(a.db.prepare('SELECT data FROM checkout_layouts WHERE store_id=? AND version=1').get(csid).data);
  ok('checkout-layout-aprovado-e-ativado-com-mfa', a.db.prepare('SELECT version v FROM checkout_layout_active WHERE store_id=?').get(csid)?.v === 1 && lay.brand.primary === '#112233' && lay.trust[0] === 'Compra segura', 'layout v1 com cor e selo digitados, aprovado e ativado; so versao aprovada vai ao ar');
  await page.locator('.row', { hasText: 'v1 (ativa)' }).getByRole('button', { name: 'pending' }).click(); await page.locator('#ck-preview', { hasText: 'Aguardando confirmação do banco' }).waitFor();
  await page.getByRole('button', { name: 'Fluxo de teste' }).click(); await page.locator('#ck-quote').waitFor(); await page.click('#ck-quote'); await page.locator('#ck-total').waitFor({ timeout: 8000 });
  const total = await page.locator('#ck-total').innerText(); await page.click('#ck-pay'); await page.locator('#ck-out', { hasText: 'Pagamento: captured' }).waitFor({ timeout: 8000 });
  const ord = a.db.prepare("SELECT status, total_cents t FROM orders WHERE store_id=?").get(csid); const stk = a.db.prepare("SELECT stock FROM variants WHERE store_id=? AND sku='UI-1-V'").get(csid).stock;
  ok('checkout-compra-de-teste-pela-interface', ord?.status === 'paid' && stk === 4 && total === `R$ ${(ord.t / 100).toFixed(2).replace('.', ',')}` && (await text()).includes('fixture'), `pedido pago de ${total}, estoque 5 -> 4, provedor identificado como fixture`);
  await shot('painel-16-checkout.png');
  await nav('App Store'); await page.locator('h1', { hasText: 'Commerce App Store' }).waitFor(); await page.selectOption('#s2-store', { label: 'Loja checkout UI (plus)' }); await page.locator('#app-avaliacoes').waitFor();
  ok('app-store-15-apps-com-bloqueio-por-plano', (await page.locator('.cs-card.app').count()) === 15 && (await page.locator('#app-compre-junto button', { hasText: 'Instalar' }).isDisabled()), '15 cartoes; app sem plano mapeado (Q37) aparece indisponivel e com botao desabilitado');
  await page.locator('#app-avaliacoes').getByRole('button', { name: 'Instalar' }).click(); await page.locator('#app-avaliacoes', { hasText: 'ativo' }).waitFor({ timeout: 8000 });
  ok('app-store-instalacao-pela-interface', a.db.prepare("SELECT status FROM app_installs WHERE store_id=? AND app_id='avaliacoes'").get(csid)?.status === 'enabled', 'app Avaliacoes instalado no servidor (plano Plus)');
  await page.locator('#app-avaliacoes').getByRole('button', { name: 'Desativar' }).click(); await page.locator('#app-avaliacoes', { hasText: 'desativado' }).waitFor({ timeout: 8000 });
  await shot('painel-17-apps.png');
  await nav('Documentos e ambientes'); await page.locator('h1', { hasText: 'Design Studio' }).waitFor(); await page.selectOption('#ds-env', 'DS-03'); await page.fill('#ds-title', 'Cartaz do navegador'); await page.click('#ds-create'); await page.locator('#ds-canvas').waitFor({ timeout: 8000 });
  await page.click('#ds-tool-rect'); await page.locator('#ds-tool-rect.primary').waitFor(); await page.waitForTimeout(500); const box = await page.locator('#ds-canvas').boundingBox(); await page.mouse.move(box.x + 100, box.y + 80); await page.mouse.down(); await page.mouse.move(box.x + 260, box.y + 200, { steps: 6 }); await page.mouse.up();
  await page.locator('#ds-props').waitFor({ timeout: 8000 }); const dv = () => a.db.prepare("SELECT d.cursor c, d.head h, v.data FROM design_docs d JOIN design_versions v ON v.doc_id=d.id AND v.version=d.cursor WHERE d.title='Cartaz do navegador'").get();
  ok('design-desenhar-retangulo-versiona-no-servidor', dv().c === 2 && JSON.parse(dv().data).items.length === 1 && JSON.parse(dv().data).items[0].type === 'rect', 'arraste no canvas criou um item e uma versao no servidor');
  await page.click('#ds-undo'); await page.locator('#ds-redo:not([disabled])').waitFor({ timeout: 8000 }); const afterUndo = dv(); await page.click('#ds-redo'); await page.locator('#ds-undo:not([disabled])').waitFor({ timeout: 8000 });
  ok('design-desfazer-e-refazer', JSON.parse(afterUndo.data).items.length === 0 && dv().c === 2, 'desfazer volta ao documento vazio; refazer restaura o retangulo');
  await page.getByRole('button', { name: 'svg', exact: true }).click(); await page.locator('#flash', { hasText: 'sha256' }).waitFor({ timeout: 8000 });
  await shot('painel-18-design.png');
  await page.click('#ds-back'); await page.selectOption('#ds-env', 'DS-10'); await page.fill('#ds-title', 'Audio do navegador'); await page.click('#ds-create'); await page.locator('#ds-preview svg').waitFor({ timeout: 8000 });
  ok('design-audio-forma-de-onda-no-navegador', (await page.locator('#ds-preview svg rect').count()) === 32, 'documento de audio abre com forma de onda calculada no servidor (32 colunas)');
  await page.click('#ds-back'); await page.selectOption('#ds-env', 'DS-09'); await page.fill('#ds-title', 'Cena 3D do navegador'); await page.click('#ds-create'); await page.locator('#ds-3d-canvas[data-ready="1"]').waitFor({ timeout: 20000 });
  const nObj = Number(await page.locator('#ds-3d-canvas').getAttribute('data-objects')); await page.waitForTimeout(600); const lit = await page.evaluate(() => document.getElementById('ds-3d').__viewer.pixels());
  ok('design-3d-viewport-renderiza-glb-exportado', nObj >= 1 && lit > 200 && (await page.locator('#ds-3d-canvas').getAttribute('data-error')) === null, `viewport WebGL carregou o GLB do servidor (${nObj} objeto(s)) e desenhou ${lit} amostras fora do fundo`);
  const firstId = JSON.parse(a.db.prepare("SELECT v.data FROM design_docs d JOIN design_versions v ON v.doc_id=d.id AND v.version=d.cursor WHERE d.title='Cena 3D do navegador'").get().data).objects[0].id;
  const pos = await page.evaluate((id) => document.getElementById('ds-3d').__viewer.screenOf(id), firstId); await page.mouse.click(pos.x, pos.y); await page.waitForTimeout(400);
  ok('design-3d-selecao-por-clique', (await page.locator('#ds-3d-canvas').getAttribute('data-selected')) === firstId, `clique no objeto ${firstId} selecionou pelo raycast`);
  await page.locator('#ds-3d-canvas').focus(); await page.keyboard.press('e'); ok('design-3d-modo-girar-por-teclado', (await page.locator('#ds-3d-canvas').getAttribute('data-mode')) === 'rotate', 'tecla E ativa o modo girar');
  const before3 = JSON.parse(a.db.prepare("SELECT v.data FROM design_docs d JOIN design_versions v ON v.doc_id=d.id AND v.version=d.cursor WHERE d.title='Cena 3D do navegador'").get().data).objects[0].position[0];
  await page.evaluate((id) => document.getElementById('ds-3d').__viewer.nudge(id, 'x', 1.5), firstId); await page.waitForTimeout(1200);
  const after3 = JSON.parse(a.db.prepare("SELECT v.data FROM design_docs d JOIN design_versions v ON v.doc_id=d.id AND v.version=d.cursor WHERE d.title='Cena 3D do navegador'").get().data).objects[0].position[0];
  ok('design-3d-manipulacao-persistida-no-servidor', Math.abs(after3 - before3 - 1.5) < 1e-6, `mover no viewport virou comando versionado (x ${before3} -> ${after3})`);
  await page.click('#ds-back');

  // revogacao pelo servidor com a interface aberta
  await nav('Novo trabalho'); await page.fill('#briefing', 'RASCUNHO-ANTES-DA-REVOGACAO');
  a.db.prepare("UPDATE auth_sessions SET revoked_at=? WHERE user_id='owner-a'").run(Date.now());
  await nav('Trabalhos').catch(() => {});
  await page.waitForSelector('#login:not([hidden])', { timeout: 8000 });
  ok('sessao-revogada-limpa-a-interface', (await draft()) === null && !(await page.content()).includes('RASCUNHO-ANTES'), 'a proxima chamada recebeu 401 e a interface limpou os dados de trabalho');

  // falha interna: console e tela sem vazamento
  await login('member-a'); a.engine.getSession = () => { throw new Error('SEGREDO-INTERNO /srv/tdc/src/engine.js:77 token=abc'); };
  await nav('Trabalhos'); await page.waitForTimeout(800);
  const leaked = [...consoleMsgs, ...pageErrors, await text()].filter((m) => /SEGREDO-INTERNO|\/srv\/|engine\.js|token=|stack/i.test(m));
  ok('erro-500-sem-vazamento-no-console-e-tela', leaked.length === 0, `${consoleMsgs.length} mensagens de console inspecionadas`);
  ok('sem-violacao-de-csp-nem-erro-de-pagina', !consoleMsgs.some((m) => /Content Security Policy|Refused to/i.test(m)) && pageErrors.length === 0, 'console sem violacao de CSP; sem pageerror');
} catch (e) { ok('execucao-sem-excecao', false, e.message.slice(0, 240)); try { console.log('FLASH:', await flashText(), '| CONSOLE:', consoleMsgs.slice(-4).join(' || ').slice(0, 600)); } catch {} }
await browser.close(); await a.close();
fs.writeFileSync(path.join(out, 'browser-security.json'), JSON.stringify({ ambiente: 'Chromium (Playwright), servidor privado local 127.0.0.1, dados sinteticos', provider: 'simulado', geradoEm: new Date().toISOString(), checks }, null, 2));
process.exit(checks.every((c) => c.pass) ? 0 : 1);

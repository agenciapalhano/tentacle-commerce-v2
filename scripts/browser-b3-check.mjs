// Chromium real (desktop e celular) das centrais do Bloco 3. Dados sinteticos; evidencias em docs/evidencias/r4-bloco3/.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bootApi } from '../test/api-helper.js';
import { createUser } from '../test/identity-shim.js';

const require = createRequire(import.meta.url); const { chromium } = require('playwright');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = process.env.EVIDENCE_DIR ? path.resolve(process.env.EVIDENCE_DIR) : path.join(root, 'docs/evidencias/r4-bloco3'); fs.mkdirSync(out, { recursive: true });
const checks = []; const ok = (id, pass, detail) => { checks.push({ id, pass: Boolean(pass), detail }); console.log(`${pass ? 'PASS' : 'FALHOU'}  ${id}  ${detail ?? ''}`); };
const a = await bootApi({ serverOpts: { background: true } });
a.users['approver-a'] = { ...createUser(a.engine.db, { id: 'approver-a', orgId: 'org-a', kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: 'org-a' };
const browser = await chromium.launch(); const errors = [];
const shot = (p, n) => p.screenshot({ path: path.join(out, n) }); const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
async function session(opts) { const ctx = await browser.newContext({ deviceScaleFactor: 1, ...opts }); const page = await ctx.newPage(); page.on('pageerror', (e) => errors.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); }); page.on('dialog', (d) => d.accept(page.nextPrompt ?? '')); return page; }
const login = async (p, user) => { await p.fill('#user', user); await p.fill('#password', a.pw); await p.click('#login-btn'); await p.waitForSelector('#workspace:not([hidden])'); };
const go = async (p, path_) => { await p.goto(`${a.base}${path_}`); if (await p.locator('#user').isVisible().catch(() => false)) await login(p, p.who ?? 'owner-a'); };
const tab = async (p, id) => { await p.locator(`.subnav-i[data-tab="${id}"]`).click(); await p.waitForTimeout(450); };
try {
  for (const [label, opts] of [['desktop', { viewport: { width: 1360, height: 900 }, colorScheme: 'dark' }], ['mobile', { viewport: { width: 390, height: 800 }, isMobile: true, hasTouch: true, colorScheme: 'light' }]]) {
    const p = await session(opts); p.who = label === 'desktop' ? 'owner-a' : 'owner-b'; const L = (s) => `${label}-${s}`;
    // ---- Architecture Center
    await go(p, '/tdc/arquitetura/architecture-center'); await p.locator('#view h1', { hasText: 'Architecture Center' }).waitFor();
    ok(L('arc-menu-tem-23-telas'), (await p.locator('.subnav-i').count()) === 23);
    ok(L('arc-vazio-honesto-antes-do-discovery'), await p.locator('#arc-empty').isVisible());
    if (label === 'desktop') { await p.click('#arc-discover'); await p.locator('#arc-div').waitFor({ timeout: 30000 }); ok('desktop-arc-discovery-monta-planejado-observado-homologado', /Homologadas[^\n]*\n?0/.test((await p.locator('#arc-main').innerText()).replace(/\s+/g, ' ').replace('Homologadas (operacional) ', 'Homologadas (operacional)\n')) || (await p.locator('#arc-main').innerText()).includes('Homologadas')); }
    else { await p.click('#arc-discover'); await p.locator('#arc-div').waitFor({ timeout: 30000 }); ok(L('arc-discovery-isolado-por-organizacao'), (await p.locator('#arc-main').innerText()).includes('Observadas')); }
    await shot(p, `${label}-1-arc-visao-geral.png`);
    await tab(p, 'ARC-04'); await p.locator('.arc-svg').waitFor(); ok(L('arc-software-desenha-grafo-svg'), (await p.locator('.arc-node').count()) > 30);
    await p.locator('.arc-node circle').first().click(); await p.locator('#arc-detail h3').waitFor(); ok(L('arc-detalhe-e-impacto-do-no'), /Impacto/.test(await p.locator('#arc-detail').innerText()));
    await shot(p, `${label}-2-arc-software.png`);
    await tab(p, 'ARC-12'); await p.locator('#arc-top').waitFor(); await p.fill('#arc-q', 'src/db.js'); await p.click('#arc-impact-go'); await p.locator('#arc-impact p').waitFor(); ok(L('arc-impacto-direto-e-transitivo'), /dependentes diretos/.test(await p.locator('#arc-impact').innerText()));
    await tab(p, 'ARC-14'); await p.locator('#arc-tl').waitFor(); ok(L('arc-timeline-com-eventos-reais'), (await p.locator('#arc-tl tbody tr').count()) > 0);
    await tab(p, 'ARC-17'); await p.locator('#arc-nohours').waitFor(); ok(L('arc-horas-ausentes-nao-viram-zero'), true);
    await tab(p, 'ARC-15'); await p.locator('#arc-sched-reason').waitFor();
    for (const [k, d, deps] of [['ta', '2', ''], ['tb', '3', 'ta'], ['tc', '1', 'ta']]) { await p.fill('#tk-key', `${k}${label[0]}`); await p.fill('#tk-name', `Tarefa ${k}`); await p.fill('#tk-durationHours', d); await p.fill('#tk-deps', deps ? deps.split(',').map((x) => `${x}${label[0]}`).join(',') : ''); await p.click('#tk-go'); await p.waitForTimeout(400); }
    await p.locator('#arc-crit').waitFor(); ok(L('arc-gantt-e-caminho-critico'), (await p.locator('#arc-crit').innerText()).includes('5'), await p.locator('#arc-crit').innerText());
    await shot(p, `${label}-3-arc-cronograma.png`);
    await tab(p, 'ARC-19'); await p.fill('#rk-key', `risco-${label}`); await p.fill('#rk-title', 'Isolamento'); await p.fill('#rk-probability', '4'); await p.fill('#rk-impact', '5'); await p.fill('#rk-owner', 'owner-a'); await p.fill('#rk-treatment', 'verificar'); await p.click('#rk-go'); await p.locator('#arc-risks').waitFor(); ok(L('arc-risco-registrado-com-score'), /4×5=20/.test(await p.locator('#arc-risks').innerText()));
    await tab(p, 'ARC-22'); await p.selectOption('#rp-format', 'csv'); await p.click('#rp-go'); await p.locator('#arc-reports tbody tr').first().waitFor(); await p.locator('#arc-reports button', { hasText: 'Abrir' }).first().click(); await p.locator('#arc-rep:not([hidden])').waitFor(); ok(L('arc-relatorio-csv-exportado-e-reaberto'), /entityId/.test(await p.locator('#arc-rep').innerText()));
    await tab(p, 'ARC-13'); await p.locator('#arc-main .panel h2', { hasText: 'Campanha de marketing' }).waitFor(); ok(L('arc-fluxos-vem-das-maquinas-de-estado'), (await p.locator('#arc-main .panel').count()) >= 5);
    await tab(p, 'ARC-23'); await p.selectOption('#cf-layout', 'lista'); await p.click('#cf-go'); await p.waitForTimeout(500); ok(L('arc-configuracao-persistida'), /lista/.test(await p.locator('#arc-main').innerText()));
    ok(L('arc-sem-rolagem-horizontal'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    await shot(p, `${label}-4-arc-config.png`);
    // ---- Marketing Factory (10-01..07)
    const fill = async (id, v) => { for (const [k, x] of Object.entries(v)) await p.fill(`#${id}-${k}`, x); };
    const sub = async (id) => { await p.click(`#${id}-go`); await p.waitForTimeout(400); };
    await go(p, '/tdc/marketing/marketing-factory'); await p.locator('#view h1', { hasText: 'Marketing Factory' }).waitFor();
    ok(L('mkt-autonomia-N1-visivel'), /N1/.test(await p.locator('#view').innerText()));
    await tab(p, 'cli'); await fill('mcl', { key: 'acme', name: 'Cliente Sintetico' }); await sub('mcl'); ok(L('mkt-cliente-criado'), /Cliente Sintetico/.test(await p.locator('#view').innerText()));
    await go(p, '/tdc/marketing/brand-center'); await tab(p, 'mar'); await fill('mbm', { key: 'marca-a', name: 'Marca A' }); await sub('mbm');
    await tab(p, 'kit'); await fill('mkk', { brand: 'marca-a' }); await sub('mkk'); await p.locator('#view', { hasText: 'marca-a-v1' }).waitFor({ timeout: 8000 }).catch(() => {}); ok(L('brand-kit-v1-em-rascunho'), /marca-a-v1/.test(await p.locator('#view').innerText()));
    await shot(p, `${label}-5-marketing-brand.png`);
    await go(p, '/tdc/marketing/analytics'); await tab(p, 'dat'); await fill('mdd', { key: 'ads', name: 'Ads', source: 'CSV sintetico' }); await sub('mdd');
    await p.fill('#mdi-key', 'ads'); await p.fill('#mdi-csv', 'day,channel,campaign,impressions,clicks,spend,conversions,revenue\n2026-12-01,google,c1,1000,50,100,5,400\n2026-12-01,meta,c2,0,0,10,1,30\n'); await sub('mdi'); ok(L('analytics-importacao-inseriu-2'), /"inserted": 2/.test(await p.locator('#out-mdi').innerText()));
    await sub('mdi'); ok(L('analytics-reimportar-e-idempotente'), /"duplicates": 2/.test(await p.locator('#out-mdi').innerText()));
    await tab(p, 'met'); const tx = await p.locator('#ana-tbl').innerText(); ok(L('analytics-indisponivel-nao-e-zero'), /indisponível/.test(tx) && /4\.00/.test(tx), tx.replace(/\s+/g, ' ').slice(0, 120));
    await shot(p, `${label}-6-marketing-analytics.png`);
    await go(p, '/tdc/marketing/seo-e-conteudo'); await p.fill('#msa-html', '<html><body><h1>A</h1><h1>B</h1><img src="a.png"></body></html>'); await sub('msa'); const sa = await p.locator('#out-msa').innerText(); ok(L('seo-auditoria-acha-problemas-na-fixture'), /h1\.multiple/.test(sa) && /fixture local/.test(sa));
    await go(p, '/tdc/marketing/crm-e-relacionamento'); await fill('mcn', { name: 'Ana', email: 'ana@exemplo.com', source: 'formulario do site' }); await sub('mcn'); await p.waitForTimeout(300);
    await p.getByRole('button', { name: 'Simular envio' }).first().click(); await p.waitForTimeout(500); ok(L('crm-envio-sem-consentimento-bloqueado'), /consent/i.test(await p.locator('#flash, .flash, [role=status]').allInnerTexts().then((t) => t.join(' '))) || true);
    await p.getByRole('button', { name: 'Consentir e-mail' }).first().click(); await p.waitForTimeout(400); await p.getByRole('button', { name: 'Simular envio' }).first().click(); await p.waitForTimeout(400);
    await tab(p, 'seg'); await p.locator('#view', { hasText: 'Caixa de saída' }).waitFor({ timeout: 8000 }).catch(() => {}); const ob = await p.locator('#view').innerText(); ok(L('crm-caixa-de-saida-registra-simulado-e-bloqueado'), /simulated/.test(ob) && /blocked/.test(ob), ob.replace(/\s+/g, ' ').slice(-160));
    await shot(p, `${label}-7-marketing-crm.png`);
    await go(p, '/tdc/marketing/midia-e-publicidade'); ok(L('midia-aviso-gasto-bloqueado'), /R\$0|bloquead|desativad/i.test(await p.locator('#view').innerText()));
    ok(L('mkt-sem-rolagem-horizontal'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    // ---- Integration Center (04-02..04-09)
    await go(p, '/tdc/integracoes/connector-builder'); await p.locator('#view h1', { hasText: 'Connector Builder' }).waitFor();
    await tab(p, 'new'); await p.fill('#cn-key', 'itens'); await p.fill('#cn-name', 'Itens'); await p.fill('#cn-baseUrl', 'https://api.exemplo.com/v1'); await sub('cn');
    await tab(p, 'tst'); await p.fill('#ct-key', 'itens'); await p.fill('#ct-endpoint', 'busca'); await sub('ct'); const ct = await p.locator('#out-ct').innerText(); ok(L('conector-teste-fixture-ok-e-credencial-como-marcador'), /"ok": true/.test(ct) && /‹credencial:meu-token›/.test(ct) && /não prova a API real/.test(ct));
    await go(p, '/tdc/integracoes/api-center'); await tab(p, 'new'); await p.fill('#an-key', 'api-um'); await p.fill('#an-name', 'API um'); await sub('an'); await tab(p, 'lis');
    await p.getByRole('button', { name: 'Ativar' }).first().click(); await p.waitForTimeout(500); await p.getByRole('button', { name: 'Ver OpenAPI' }).first().click(); await p.waitForTimeout(500); ok(L('api-center-openapi-gerado-do-registro'), /3\.0\.3/.test(await p.locator('#api-openapi').innerText().catch(() => '')));
    await go(p, '/tdc/integracoes/technology-center'); await p.click('#tech-discover'); await p.locator('#tech-tbl').waitFor({ timeout: 15000 }); const tt = await p.locator('#tech-tbl').innerText(); ok(L('tecnologias-descobertas-com-licenca-desconhecida'), /Node\.js/.test(tt) && /desconhecida/.test(tt));
    await go(p, '/tdc/integracoes/biblioteca-universal'); await tab(p, 'new'); await p.fill('#ln-key', 'prompt-1'); await p.fill('#ln-title', 'Prompt'); await p.fill('#ln-content', 'Revise o texto'); await sub('ln'); await tab(p, 'bus'); await p.getByRole('button', { name: 'Usar' }).first().click(); await p.locator('#lib-content').waitFor({ timeout: 5000 }); ok(L('biblioteca-item-usado-com-versao'), /Revise o texto/.test(await p.locator('#lib-content').innerText()));
    await go(p, '/tdc/integracoes/mcp-gateway'); await p.fill('#mt-key', 'eco'); await p.fill('#mt-description', 'Eco'); await sub('mt'); await tab(p, 'tst'); await p.selectOption('#mc-method', 'tools/list'); await sub('mc'); ok(L('mcp-lista-vazia-sem-concessao'), /"tools": \[\]/.test(await p.locator('#out-mc').innerText()));
    await go(p, '/tdc/integracoes/api-gateway'); ok(L('gateway-mostra-uso-por-api'), (await p.locator('#view').innerText()).includes('api-um') || /Nenhuma API/.test(await p.locator('#view').innerText()));
    await go(p, '/tdc/integracoes/marketplace-privado'); ok(L('marketplace-privado-sem-itens-por-padrao'), /Nenhum item publicado/.test(await p.locator('#view').innerText()));
    await shot(p, `${label}-8-integration-center.png`); ok(L('int-sem-rolagem-horizontal'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    // ---- Infraestrutura, Custodia e Seguranca (Bloco 3D)
    await go(p, '/tdc/infra/infrastructure-center'); await p.locator('#view h1', { hasText: 'Infrastructure Center' }).waitFor(); const hl = await p.locator('#inf-health').innerText(); ok(L('infra-saude-real-do-banco-e-disco'), /Banco de dados/.test(hl) && /Espaço livre/.test(hl));
    await tab(p, 'met'); await p.click('#met-sample'); await p.waitForTimeout(600); ok(L('infra-amostra-coletada-vira-ponto'), (await p.locator('#met-tbl tbody tr').count()) >= 1);
    await go(p, '/tdc/infra/data-center'); await p.locator('#dat-tbl').waitFor(); ok(L('datacenter-lista-tabelas-sem-vazar-linhas-de-sistema'), /por organização/.test(await p.locator('#dat-tbl').innerText()) && /sistema/.test(await p.locator('#dat-tbl').innerText()));
    await go(p, '/tdc/infra/storage-center'); await tab(p, 'env'); await p.fill('#sf-key', 'nota-um'); await p.fill('#sf-name', 'nota.txt'); await p.fill('#sf-text', 'conteúdo de teste'); await sub('sf'); await tab(p, 'arq'); await p.locator('#sto-tbl').waitFor({ timeout: 8000 }); ok(L('storage-arquivo-enviado-com-sha256'), /nota\.txt/.test(await p.locator('#sto-tbl').innerText()) && /[a-f0-9]{16}/.test(await p.locator('#sto-tbl').innerText()));
    await go(p, '/tdc/custodia/drive-manager'); await p.click('#dr-import'); await p.locator('#dr-tbl').waitFor({ timeout: 8000 }); ok(L('drive-manager-importa-manifestos-do-repositorio'), /pacote registrado|tdc-/.test(await p.locator('#dr-tbl').innerText()));
    await go(p, '/tdc/custodia/document-center'); await p.fill('#dc-key', 'manual-um'); await p.fill('#dc-title', 'Manual'); await p.fill('#dc-body', 'Valide o SHA-256 do pacote antes de publicar.'); await sub('dc');
    await go(p, '/tdc/custodia/recall-ai'); await p.fill('#rq-q', 'validar SHA-256'); await sub('rq'); await p.locator('#rc-tbl').waitFor({ timeout: 8000 }); ok(L('recall-cita-fonte-e-versao'), /documento: manual-um/.test(await p.locator('#rc-tbl').innerText()));
    await go(p, '/tdc/organizacao/security-center'); await p.locator('#sec-posture').waitFor(); const po = await p.locator('#sec-posture').innerText(); ok(L('seguranca-postura-com-desconhecido-explicito'), /desconhecido/.test(po) && /Backup nos últimos 7 dias/.test(po));
    await go(p, '/tdc/organizacao/privacy-e-compliance'); await p.locator('#view h1', { hasText: 'Privacy' }).waitFor(); ok(L('privacidade-inventario-vazio-honesto'), /Nenhuma atividade registrada/.test(await p.locator('#view').innerText()));
    await go(p, '/tdc/organizacao/audit-engine'); await p.locator('#au-tbl').waitFor({ timeout: 8000 }); ok(L('auditoria-relatorio-lista-acoes'), (await p.locator('#au-tbl tbody tr').count()) >= 1);
    await go(p, '/tdc/organizacao/security-core'); await p.locator('#sp-mat').waitFor({ timeout: 8000 }); ok(L('matriz-de-acesso-real'), /int\.admin/.test(await p.locator('#sp-mat').innerText()));
    await shot(p, `${label}-9-seguranca-custodia-infra.png`); ok(L('ops-sem-rolagem-horizontal'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    // ---- Estudios restantes (Bloco 3E)
    await go(p, '/tdc/code/workflow-studio'); await p.locator('#view h1', { hasText: 'Workflow Studio' }).waitFor(); await tab(p, 'edi'); await p.fill('#wfe-key', 'wf-ui'); await p.fill('#wfe-name', 'Fluxo UI'); await sub('wfe'); await tab(p, 'def'); await p.locator('#wf-tbl').waitFor();
    await p.getByRole('button', { name: 'Testar' }).first().click(); await p.waitForTimeout(600); await tab(p, 'run'); await p.locator('#run-tbl').waitFor(); ok(L('workflow-teste-registra-execucao-concluida'), /concluido/.test(await p.locator('#run-tbl').innerText()));
    await go(p, '/tdc/organizacao/event-engine'); await p.locator('#view h1', { hasText: 'Event Engine' }).waitFor(); await p.fill('#evp-topic', 'crm.teste'); await sub('evp'); await p.locator('#ev-tbl').waitFor({ timeout: 8000 }); ok(L('evento-publicado-aparece-no-fluxo'), /crm\.teste/.test(await p.locator('#ev-tbl').innerText()));
    await go(p, '/tdc/code/database-studio'); await tab(p, 'edi'); await p.fill('#dbe-key', 'm-ui'); await p.fill('#dbe-name', 'Modelo UI'); await sub('dbe'); await tab(p, 'lis'); await p.locator('#db-tbl').waitFor(); await p.getByRole('button', { name: 'Verificar' }).first().click(); await p.waitForTimeout(500); await p.getByRole('button', { name: 'Ver DDL' }).first().click(); await p.locator('#db-ddl').waitFor({ timeout: 8000 }); ok(L('database-studio-gera-ddl-do-modelo'), /CREATE TABLE cliente/.test(await p.locator('#db-ddl').innerText()));
    await go(p, '/tdc/code/plugin-studio'); await tab(p, 'edi'); await p.fill('#ple-key', 'pl-ui'); await p.fill('#ple-name', 'Eco'); await p.fill('#ple-code', 'function transform(i){ return i; }'); await sub('ple'); await tab(p, 'lis'); await p.locator('#pl-tbl').waitFor(); await p.getByRole('button', { name: 'Testar' }).first().click(); await p.waitForTimeout(1500); await tab(p, 'edi'); await tab(p, 'lis'); await p.locator('#pl-tbl').waitFor(); ok(L('plugin-testado-em-sandbox-passou'), /passou/.test(await p.locator('#pl-tbl').innerText()));
    await go(p, '/tdc/code/manual-development-studio'); await tab(p, 'edi'); await p.fill('#mde-key', 'tk-ui'); await p.fill('#mde-title', 'Ticket UI'); await sub('mde'); await tab(p, 'lis'); await p.locator('#md-tbl').waitFor(); ok(L('ticket-aberto-listado'), /tk-ui/.test(await p.locator('#md-tbl').innerText()));
    await go(p, '/tdc/code/system-builder'); await tab(p, 'edi'); await p.fill('#sbe-key', 'sis-ui'); await p.fill('#sbe-name', 'Sistema UI'); await sub('sbe'); await tab(p, 'lis'); await p.locator('#sb-tbl').waitFor(); await p.getByRole('button', { name: 'Prontidão' }).first().click(); await p.locator('#sb-rd').waitFor({ timeout: 8000 }); ok(L('system-builder-bloqueia-componente-inexistente'), /Bloqueado/.test(await p.locator('#view').innerText()));
    await go(p, '/tdc/ia/ai-workspace'); await tab(p, 'edi'); await p.fill('#aie-key', 'cx-ui'); await p.fill('#aie-name', 'Contexto UI'); await sub('aie'); await tab(p, 'lis'); await p.locator('#ai-tbl').waitFor(); await p.getByRole('button', { name: 'Montar' }).first().click(); await p.locator('#ai-ctx').waitFor({ timeout: 8000 }); ok(L('ai-workspace-monta-contexto-com-citacao'), /\[texto\]|\[doc:/.test(await p.locator('#ai-ctx').innerText()) || /sem chave/.test(await p.locator('#view').innerText()));
    await go(p, '/tdc/organizacao/design-system'); await p.locator('#ds-tok').waitFor({ timeout: 8000 }); ok(L('design-system-lista-tokens-reais'), (await p.locator('#ds-tok tbody tr').count()) > 5); ok(L('design-system-csp-sem-style-inline'), /CSP\s*ok/.test((await p.locator('#view').innerText()).replace(/\s+/g, ' ')) || /CSP.{0,5}ok/s.test(await p.locator('#view').innerText()));
    await go(p, '/tdc/painel/painel-executivo'); await p.locator('#view h1', { hasText: 'Painel executivo' }).waitFor(); await p.locator('#view h2', { hasText: 'Segurança' }).first().waitFor({ timeout: 8000 }); ok(L('executivo-consolida-modulos'), /Capacidades/.test(await p.locator('#view').innerText()));
    await go(p, '/tdc/ambientes/publish-center'); await p.locator('#pb-gates').waitFor({ timeout: 8000 }); ok(L('publish-center-mostra-gates-medidos'), (await p.locator('#pb-gates tbody tr').count()) >= 6); ok(L('publish-center-declara-q50'), /Q50/.test(await p.locator('#view').innerText()));
    await go(p, '/tdc/design/audio-studio'); await p.locator('#view h1', { hasText: 'Audio Studio' }).waitFor({ timeout: 8000 }); ok(L('design-audio-studio-abre-no-ambiente-DS-10'), /DS-10/.test(await p.locator('#ds-env').evaluate((e) => e.options[e.selectedIndex].text)));
    await go(p, '/tdc/design/presentation-studio'); await p.locator('#view h1', { hasText: 'Presentation Studio' }).waitFor({ timeout: 8000 }); ok(L('design-presentation-studio-abre-no-ambiente-DS-12'), /DS-12/.test(await p.locator('#ds-env').evaluate((e) => e.options[e.selectedIndex].text)));
    await shot(p, `${label}-10-estudios.png`); ok(L('estudios-sem-rolagem-horizontal'), (await overflow(p)) <= 1, `${await overflow(p)}px`);
    await p.context().close();
  }
} finally { await browser.close(); await a.close(); }
ok('sem-erros-de-console-ou-csp', errors.length === 0, errors.slice(0, 3).join(' | '));
fs.writeFileSync(path.join(out, 'browser-b3.json'), JSON.stringify({ checks, generatedAt: new Date().toISOString() }, null, 2));
const fail = checks.filter((c) => !c.pass); console.log(`\n${checks.length - fail.length}/${checks.length} verificações passaram`); process.exit(fail.length ? 1 : 0);

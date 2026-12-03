import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { bootApi } from './api-helper.js';
import { registry, resolvePath } from '../src/navigation.js';

const REG = registry();
const caps = JSON.parse(fs.readFileSync(new URL('../backlog/capabilities.json', import.meta.url), 'utf8'));

test('[NAV-01] registro canonico: 94 capacidades, 404 entradas, 832 controles, caminhos unicos e seguros', () => {
  assert.equal(REG.coverage.capabilities, 94); assert.equal(REG.coverage.entries, 404); assert.equal(REG.coverage.controls, 832);
  for (const c of caps) assert.ok(REG.routes.some((r) => r.routeKey === `cap.${c.id.slice(8)}`), `capacidade sem rota: ${c.id}`);
  const paths = REG.routes.map((r) => r.path); assert.equal(new Set(paths).size, paths.length, 'caminhos duplicados');
  for (const p of paths) assert.match(p, /^\/tdc(\/[a-z0-9][a-z0-9._-]*)*$/, p);
  const keys = new Set(REG.routes.map((r) => r.routeKey)); assert.equal(keys.size, REG.routes.length);
  for (const e of REG.entries) { assert.ok(keys.has(e.routeKey), e.navId); assert.match(e.navId, /^NAV-\d\d-\d\d-\d\d$/); if (e.destRouteKey) assert.ok(keys.has(e.destRouteKey), `${e.navId} destino`); }
  const navIds = new Set(REG.entries.map((e) => e.navId)); assert.equal(navIds.size, 404);
  for (const k of REG.controls) assert.ok(navIds.has(k.parent), `controle ${k.id} sem pai`);
  assert.equal(new Set(REG.controls.map((k) => k.id)).size, 832);
});

test('[NAV-02] honestidade dos estados: nenhuma rota nem entrada nasce PASS ou homologada', () => {
  for (const r of REG.routes.filter((x) => x.test !== undefined)) { assert.equal(r.test, 'NOT_TESTED'); assert.equal(r.homologation, 'nao_homologada'); }
  for (const e of REG.entries) assert.equal(e.status, 'NOT_TESTED'); for (const k of REG.controls) assert.equal(k.status, 'NOT_TESTED');
  const caps = REG.routes.filter((r) => r.routeKey.startsWith('cap.') && !r.routeKey.endsWith('.spec'));
  for (const r of caps) assert.ok(['existente', 'api_sem_tela', 'ausente'].includes(r.ui), 'estado de interface honesto');
  for (const r of caps.filter((x) => x.ui === 'existente')) assert.ok((r.legacyViews ?? []).length > 0, 'tela declarada precisa de visão real (sem tela falsa)');
});

test('[NAV-03] o registro versionado e igual ao gerado a partir do anexo, do DET e das rotas reais do codigo', () => {
  const out = path.join(os.tmpdir(), `reg-${process.pid}.json`);
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/nav/build-registry.mjs', out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(fs.readFileSync(out, 'utf8'), fs.readFileSync('backlog/route-registry.json', 'utf8'), 'rode node scripts/nav/build-registry.mjs');
  fs.rmSync(out);
});

test('[NAV-04] aliases das visoes legadas: toda visao do painel tem caminho canonico registrado', () => {
  const app = fs.readFileSync('src/web/app.js', 'utf8');
  const block = app.slice(app.indexOf('const MENU = ['), app.indexOf('function h('));
  const menuViews = [...block.matchAll(/\['([a-z-]+)', '[^']+'\]/g)].map((m) => m[1]);
  assert.ok(menuViews.length >= 20);
  for (const v of menuViews) { const p = REG.aliases[v]; assert.ok(p, `visao ${v} sem alias`); assert.ok(resolvePath(p), `alias ${v} -> ${p} nao resolve`); }
  assert.equal(REG.aliases.overview, '/tdc/painel'); assert.equal(REG.aliases.envs, '/tdc/ambientes');
});

test('[NAV-05] ambientes independentes: Sandbox, Testing e Staging tem caminho, menu e paginas proprias', () => {
  for (const env of ['sandbox', 'testing', 'staging']) {
    for (const pg of ['', 'visao-geral', 'projetos', 'execucao', 'historico']) { const r = resolvePath(`/tdc/ambientes/${env}${pg ? `/${pg}` : ''}`); assert.ok(r, `${env}/${pg}`); assert.equal(r.route.env, env); assert.equal(r.route.component, 'env-shell'); }
  }
  assert.equal(resolvePath('/tdc/ambientes/testing/tests').route.legacyView, 'tests');
  assert.equal(resolvePath('/tdc/ambientes/producao'), null, 'nao existe ambiente publico (Q50 NO-GO)');
});

test('[NAV-06] resolucao: rotas de detalhe usam o prefixo registrado; traversal e esquemas sao recusados', () => {
  const d = resolvePath('/tdc/commerce/commerce-studio/lojas-abc'); assert.equal(d.route.routeKey, 'cap.09-02'); assert.deepEqual(d.rest, ['lojas-abc']);
  for (const bad of ['/tdc/../etc/passwd', '/tdc/%2e%2e/x', '/tdc/a b', 'http://x/tdc', '/api/me', '//tdc', '/tdc/painel/../ambientes', '']) assert.equal(resolvePath(bad), null, bad);
  assert.equal(resolvePath('/tdc/painel?x=1#y').route.routeKey, 'cap.07-01', 'query e hash nao fazem parte do caminho');
});

test('[NAV-07] API de navegacao exige sessao, filtra por servidor, recusa id malformado e nao vaza entre organizacoes', async () => {
  const a = await bootApi();
  try {
    assert.equal((await a.call('GET', '/api/navigation')).status, 401);
    const owner = await a.login('owner-a'); const other = await a.login('owner-b'); const viewer = await a.login('viewer-a');
    const nav = await a.call('GET', '/api/navigation', { token: owner });
    assert.equal(nav.status, 200); assert.equal(nav.json.coverage.entries, 404); assert.ok(nav.json.routes.every((r) => typeof r.allowed === 'boolean'));
    assert.equal(nav.json.routes.find((r) => r.routeKey === 'cap.07-01').allowed, true);
    assert.equal((await a.call('GET', '/api/navigation', { token: viewer })).status, 200);
    const c = await a.call('GET', '/api/navigation/capabilities/TDC-CAP-07-04', { token: owner }); assert.equal(c.status, 200); assert.equal(c.json.entries.length, 9);
    assert.equal((await a.call('GET', '/api/navigation/capabilities/TDC-CAP-99-99', { token: owner })).status, 404);
    assert.equal((await a.call('GET', '/api/navigation/capabilities/..%2F..%2Fetc', { token: owner })).status, 404);
    const rs = await a.call('GET', '/api/navigation/resolve?path=/tdc/ambientes/sandbox/projetos', { token: other }); assert.equal(rs.status, 200); assert.equal(rs.json.routeKey, 'env.sandbox.projetos');
    assert.equal((await a.call('GET', '/api/navigation/resolve?path=/tdc/nao-existe', { token: owner })).status, 404);
    assert.equal((await a.call('GET', '/api/navigation/resolve?path=/tdc/../etc', { token: owner })).status, 404);
  } finally { await a.close(); }
});

test('[NAV-08] link direto /tdc/...: serve a mesma pagina sem dados; o acesso real e decidido pela API com sessao', async () => {
  const a = await bootApi();
  try {
    const idx = await a.call('GET', '/'); 
    for (const p of ['/tdc', '/tdc/painel', '/tdc/ambientes/staging/execucao', '/tdc/commerce/commerce-studio/lojas-xyz']) {
      const r = await a.call('GET', p); assert.equal(r.status, 200, p); assert.equal(r.text, idx.text, 'mesma pagina'); assert.match(r.headers.get('content-security-policy') ?? '', /default-src/);
    }
    for (const p of ['/tdc/..%2fpackage.json', '/tdc/.env', '/tdc//x/../..', '/tdc/%00']) { const r = await a.call('GET', p); assert.notEqual(r.text.includes('tdc-sala-pilot'), true, p); }
    assert.equal((await a.call('GET', '/api/navigation/resolve?path=/tdc/painel')).status, 401, 'sem sessao a resolucao e negada');
  } finally { await a.close(); }
});

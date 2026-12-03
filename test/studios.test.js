import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bootApi } from './api-helper.js';
import { contrast, diffApi } from '../src/studios.js';

async function setup() { const a = await bootApi(); a.engine.runtimeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-st-')); return { a, m: await a.login('member-a'), v: await a.login('viewer-a'), x: await a.login('owner-b') }; }
const mk = async (a, t) => (await a.call('POST', '/api/projects', { token: t, body: { name: 'App', kind: 'project' } })).json.id;
const S = (id, k, rest = '') => `/api/projects/${id}/studio/${k}${rest}`;
const save = (a, t, id, k, aid, doc) => a.call('POST', S(id, k, `/${aid}`), { token: t, body: { doc } });
const API = (extra = {}) => ({ openapi: '3.1.0', info: { title: 'Pedidos', version: '1.0.0' }, components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } }, schemas: { Pedido: { type: 'object', properties: { id: { type: 'integer' }, total: { type: 'number' }, cliente: { type: 'string', format: 'email' } } } } }, security: [{ bearer: [] }],
  paths: { '/pedidos': { get: { operationId: 'listarPedidos', responses: { 200: { description: 'ok', content: { 'application/json': { schema: { type: 'array', items: { $ref: '#/components/schemas/Pedido' } } } } } } }, post: { operationId: 'criarPedido', requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Pedido' } } } }, responses: { 201: { description: 'criado' } } } }, '/pedidos/{id}': { get: { operationId: 'obterPedido', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer' } }], responses: { 200: { description: 'ok', content: { 'application/json': { schema: { $ref: '#/components/schemas/Pedido' } } } }, 404: { description: 'nao' } } } } }, ...extra });

test('[STU-01] API Studio: valida OpenAPI, bloqueia invalido, gera mock e casos de contrato, detecta mudancas incompativeis', async () => {
  const { a, m, v, x } = await setup();
  try {
    const id = await mk(a, m);
    const bad = API(); bad.paths['/pedidos'].post.operationId = 'listarPedidos'; bad.paths['/pedidos/{id}'].get.parameters = []; bad.paths['/x'] = { get: { operationId: 'x', responses: { 200: { $ref: '#/components/responses/Nada' } } } }; bad.security = [{ oauth: [] }];
    const r = await save(a, m, id, 'api', 'pedidos', bad); assert.equal(r.status, 422); const msgs = r.json.error.detail.findings.map((f) => f.message).join('|');
    assert.match(msgs, /operationId duplicado/); assert.match(msgs, /\{id\} não declarado/); assert.match(msgs, /\$ref sem destino/); assert.match(msgs, /oauth/);
    const ok = await save(a, m, id, 'api', 'pedidos', API()); assert.equal(ok.status, 201, ok.text); assert.equal(ok.json.commit.length > 10, true);
    assert.equal((await save(a, v, id, 'api', 'pedidos', API())).status, 403); assert.equal((await a.call('GET', S(id, 'api', '/pedidos'), { token: x })).status, 404);
    const mock = (await a.call('GET', S(id, 'api', '/pedidos/tools?operationId=listarPedidos'), { token: m })).json.mock; assert.equal(mock.status, 200); assert.deepEqual(mock.body, [{ id: 0, total: 0, cliente: 'usuario@example.com' }]);
    const cases = (await a.call('GET', S(id, 'api', '/pedidos/tools'), { token: m })).json.cases; assert.equal(cases.length, 3); assert.equal(cases.find((c) => c.operationId === 'obterPedido').path, '/pedidos/0'); assert.deepEqual(cases[0].negative[0].expectStatus, [401, 403]);
    const c1 = (await a.call('GET', S(id, 'api', '/pedidos'), { token: m })).json.commit; const v2 = API(); delete v2.paths['/pedidos/{id}']; v2.paths['/pedidos'].get.responses[200].content['application/json'].schema = { type: 'object', properties: { total: { type: 'string' } } };
    const sv = await save(a, m, id, 'api', 'pedidos', v2); const cmp = (await a.call('GET', S(id, 'api', `/pedidos/compare?from=${c1}&to=${sv.json.commit}`), { token: m })).json;
    assert.equal(cmp.safe, false); assert.ok(cmp.breaking.some((b) => /operação removida/.test(b.change))); assert.equal(diffApi(API(), API()).safe, true);
  } finally { await a.close(); }
});

test('[STU-02] Module Studio + Panel Studio: referencias cruzadas, ciclos, bindings e previa de painel escapada', async () => {
  const { a, m } = await setup();
  try {
    const id = await mk(a, m); await save(a, m, id, 'api', 'pedidos', API());
    const mod = (mid, extra = {}) => ({ id: mid, name: mid, version: '1.0.0', permissions: ['pedidos.read'], routes: [{ path: '/pedidos', method: 'GET', permission: 'pedidos.read', operationId: 'listarPedidos' }], apis: ['pedidos'], ...extra });
    assert.equal((await save(a, m, id, 'module', 'vendas', mod('vendas'))).status, 201);
    assert.equal((await save(a, m, id, 'module', 'vendas', mod('outro'))).status, 400, 'id do arquivo = id do documento');
    const e1 = await save(a, m, id, 'module', 'estoque', mod('estoque', { dependsOn: ['fantasma'], apis: ['nada'], routes: [{ path: '/x', permission: 'nao.declarada', operationId: 'inexistente' }] })); assert.equal(e1.status, 422);
    const msgs = e1.json.error.detail.findings.map((f) => f.message).join('|'); assert.match(msgs, /módulo fantasma não existe/); assert.match(msgs, /API nada não existe/); assert.match(msgs, /não declarada/); assert.match(msgs, /inexistente não existe/);
    assert.equal((await save(a, m, id, 'module', 'estoque', mod('estoque', { dependsOn: ['vendas'] }))).status, 201);
    assert.equal((await save(a, m, id, 'module', 'vendas', mod('vendas', { dependsOn: ['estoque'] }))).status, 201, 'ciclo so aparece na checagem do projeto');
    const chk = (await a.call('GET', `/api/projects/${id}/studio-check`, { token: m })).json; assert.ok(chk.report.some((r) => /ciclo de dependência/.test(r.message))); assert.ok(chk.errors >= 1); assert.equal(chk.counts.module, 2);
    await save(a, m, id, 'module', 'vendas', mod('vendas'));
    assert.equal((await a.call('POST', S(id, 'module', '/vendas/delete'), { token: m, body: {} })).status, 409, 'dependencia protegida');
    assert.equal((await a.call('POST', S(id, 'api', '/pedidos/delete'), { token: m, body: {} })).status, 409, 'API em uso');
    const panel = { id: 'resumo', title: 'Resumo <b>x</b>', layout: { columns: 2 }, widgets: [{ id: 'lista', type: 'table', title: 'Pedidos', span: 2, source: { api: 'pedidos', operationId: 'listarPedidos' } }, { id: 'novo', type: 'form', span: 1, source: { api: 'pedidos', operationId: 'criarPedido' } }, { id: 'nota', type: 'text', span: 1, text: '<script>alert(1)</script>' }] };
    assert.equal((await save(a, m, id, 'panel', 'resumo', panel)).status, 201);
    const wrong = structuredClone(panel); wrong.widgets[0].source.operationId = 'criarPedido'; wrong.widgets[1].span = 5; const w = await save(a, m, id, 'panel', 'resumo', wrong); assert.equal(w.status, 422); assert.match(w.json.error.detail.findings.map((f) => f.message).join('|'), /exige GET/);
    const pv = (await a.call('GET', S(id, 'panel', '/resumo/preview'), { token: m })).json; assert.match(pv.html, /<th>total<\/th>/); assert.doesNotMatch(pv.html, /<script>alert/); assert.match(pv.html, /&lt;script&gt;/); assert.match(pv.html, /Resumo &lt;b&gt;x/);
    const list = (await a.call('GET', S(id, 'module'), { token: m })).json; assert.deepEqual(list.items.map((i) => i.id), ['estoque', 'vendas']);
    assert.equal((await a.call('GET', `/api/projects/${id}/ws/files`, { token: m })).json.files.some((f) => f.path === 'studio/panels/resumo.panel.json'), true, 'artefato e arquivo versionado do workspace');
  } finally { await a.close(); }
});

test('[STU-03] UI/UX Studio: contraste WCAG real, estados de tela, exportacao de tokens em CSS', async () => {
  const { a, m } = await setup();
  try {
    assert.equal(contrast('#000000', '#ffffff'), 21); assert.equal(contrast('#777', '#fff'), 4.48);
    const id = await mk(a, m);
    const ux = (over = {}) => ({ id: 'marca', tokens: { color: { texto: '#1a1a1a', fundo: '#ffffff', cinza: '#999999', destaque: '#0b5fff' }, space: { s: '4px' }, radius: { m: '8px' } }, pairs: [{ fg: 'texto', bg: 'fundo', usage: 'text' }, { fg: 'destaque', bg: 'fundo', usage: 'ui' }], screens: [{ id: 'home', states: ['default', 'loading'], a11y: { title: 'Início' } }], ...over });
    const ok = await save(a, m, id, 'ux', 'marca', ux()); assert.equal(ok.status, 201, ok.text); assert.ok(ok.json.findings.some((f) => /estados ausentes: empty, error/.test(f.message)), 'aviso de estados');
    const low = await save(a, m, id, 'ux', 'marca', ux({ pairs: [{ fg: 'cinza', bg: 'fundo', usage: 'text' }] })); assert.equal(low.status, 422); assert.match(low.json.error.detail.findings[0].message, /contraste 2\.85:1 abaixo de 4\.5:1/);
    assert.equal((await save(a, m, id, 'ux', 'marca', ux({ tokens: { color: { texto: 'azul' } } }))).status, 422);
    const ex = (await a.call('GET', S(id, 'ux', '/marca/export'), { token: m })).json; assert.match(ex.css, /--color-destaque: #0b5fff;/); assert.match(ex.css, /--radius-m: 8px;/); assert.equal(ex.pairs[0].ratio >= 4.5, true);
  } finally { await a.close(); }
});

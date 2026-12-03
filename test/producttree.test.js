import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';

async function setup() { const a = await bootApi(); return { a, o: await a.login('owner-a'), m: await a.login('member-a'), v: await a.login('viewer-a'), x: await a.login('owner-b') }; }
const mk = (a, token, body) => a.call('POST', '/api/product-tree/nodes', { token, body });
const flat = (t) => t.nodes;

test('[TREE-01] hierarquia valida: empresa > familia > produto > projeto > modulo; regras invalidas recusadas', async () => {
  const { a, m } = await setup();
  try {
    const co = (await mk(a, m, { kind: 'company', name: 'Tentacle' })).json;
    const fam = (await mk(a, m, { parentId: co.id, kind: 'family', name: 'Commerce' })).json;
    const prod = (await mk(a, m, { parentId: fam.id, kind: 'product', name: 'Tentacle Pay' })).json;
    const rp = (await a.call('POST', '/api/projects', { token: m, body: { name: 'Pay API', kind: 'project' } })).json;
    const rm = (await a.call('POST', '/api/projects', { token: m, body: { name: 'Webhooks', kind: 'module' } })).json;
    assert.equal((await mk(a, m, { parentId: prod.id, kind: 'project', name: 'Pay API' })).status, 404, 'projeto da arvore exige registro real');
    const proj = (await mk(a, m, { parentId: prod.id, kind: 'project', name: 'Pay API', projectId: rp.id })).json; assert.ok(proj.id);
    assert.equal((await mk(a, m, { parentId: proj.id, kind: 'module', name: 'Fake', projectId: rp.id })).status, 400, 'tipo project nao e modulo');
    const mod = (await mk(a, m, { parentId: proj.id, kind: 'module', name: 'Webhooks', projectId: rm.id })).json; assert.ok(mod.id);
    assert.equal((await mk(a, m, { kind: 'module', name: 'solto' })).status, 400, 'modulo na raiz');
    assert.equal((await mk(a, m, { parentId: mod.id, kind: 'project', name: 'x', projectId: rp.id })).status, 400, 'projeto sob modulo');
    assert.equal((await mk(a, m, { parentId: co.id, kind: 'bogus', name: 'x' })).status, 400);
    assert.equal((await mk(a, m, { parentId: prod.id, kind: 'project', name: 'Pay API', projectId: rp.id })).status, 409, 'nome repetido no nivel');
    assert.equal((await mk(a, m, { parentId: co.id, kind: 'family', name: '   ' })).status, 400);
    const t = (await a.call('GET', '/api/product-tree', { token: m })).json; assert.equal(flat(t).length, 5); assert.equal(t.unclassified.length, 0);
  } finally { await a.close(); }
});

test('[TREE-02] mover: sem ciclo, sem violar hierarquia; renomear; excluir exige no vazio', async () => {
  const { a, m } = await setup();
  try {
    const co = (await mk(a, m, { kind: 'company', name: 'Co' })).json;
    const f1 = (await mk(a, m, { parentId: co.id, kind: 'family', name: 'F1' })).json;
    const f2 = (await mk(a, m, { parentId: co.id, kind: 'family', name: 'F2' })).json;
    const p = (await mk(a, m, { parentId: f1.id, kind: 'product', name: 'P' })).json;
    const mv = (id, body) => a.call('POST', `/api/product-tree/nodes/${id}/move`, { token: m, body });
    assert.equal((await mv(co.id, { parentId: p.id })).status, 400, 'ciclo / hierarquia');
    assert.equal((await mv(f1.id, { parentId: f1.id })).status, 400, 'para si mesmo');
    assert.equal((await mv(p.id, { parentId: f2.id })).status, 200);
    assert.equal((await a.call('POST', `/api/product-tree/nodes/${p.id}/rename`, { token: m, body: { name: 'P2' } })).status, 200);
    assert.equal((await a.call('POST', `/api/product-tree/nodes/${f2.id}/delete`, { token: m })).status, 409, 'tem filhos');
    assert.equal((await a.call('POST', `/api/product-tree/nodes/${p.id}/delete`, { token: m })).status, 200);
    assert.equal((await a.call('POST', `/api/product-tree/nodes/${f2.id}/delete`, { token: m })).status, 200);
  } finally { await a.close(); }
});

test('[TREE-03] permissoes e isolamento entre organizacoes', async () => {
  const { a, m, v, x } = await setup();
  try {
    const co = (await mk(a, m, { kind: 'company', name: 'Co' })).json;
    assert.equal((await mk(a, v, { kind: 'company', name: 'V' })).status, 403, 'viewer nao escreve');
    assert.equal((await a.call('GET', '/api/product-tree', { token: v })).status, 200, 'viewer le');
    assert.equal((await a.call('GET', '/api/product-tree')).status, 401);
    assert.equal(flat((await a.call('GET', '/api/product-tree', { token: x })).json).length, 0);
    for (const op of ['rename', 'move', 'delete']) assert.equal((await a.call('POST', `/api/product-tree/nodes/${co.id}/${op}`, { token: x, body: { name: 'h', parentId: null } })).status, 404, op);
    assert.equal((await mk(a, x, { parentId: co.id, kind: 'family', name: 'invasor' })).status, 404, 'pai de outra org');
  } finally { await a.close(); }
});

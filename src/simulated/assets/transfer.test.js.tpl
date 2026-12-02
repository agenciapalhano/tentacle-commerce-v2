import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openStore } from '../src/store.js';
import { addProject, placementsOf } from '../src/painel.js';
import { transferProject, TransferError } from '../src/transfer.js';

function fresh() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-transfer-'));
  const file = path.join(dir, 'store.json');
  const store = openStore(file);
  addProject(store, { id: 'PRJ-1', orgId: 'org-a', synthetic: true });
  addProject(store, { id: 'PRJ-B', orgId: 'org-b', synthetic: true });
  addProject(store, { id: 'PRJ-REAL', orgId: 'org-a', synthetic: false });
  return { store, file };
}
const base = { orgId: 'org-a', projectId: 'PRJ-1', actor: 'tester' };

test('AC-1: encaminha o projeto sintetico apenas ao ambiente escolhido', () => {
  const { store } = fresh();
  const r = transferProject(store, { ...base, environment: 'staging', operationId: 'op-1' });
  assert.equal(r.environment, 'staging');
  assert.equal(r.replayed, false);
  assert.deepEqual(placementsOf(store, 'PRJ-1'), ['staging']);
});

test('AC-2: repetir a mesma acao nao duplica trabalho nem altera outro ambiente', () => {
  const { store } = fresh();
  const first = transferProject(store, { ...base, environment: 'testing', operationId: 'op-2' });
  const again = transferProject(store, { ...base, environment: 'testing', operationId: 'op-2' });
  const otherOp = transferProject(store, { ...base, environment: 'testing', operationId: 'op-2b' });
  assert.equal(again.replayed, true);
  assert.equal(otherOp.replayed, true);
  assert.equal(Object.keys(store.data.ledger).length, 1);
  assert.equal(store.data.placements['PRJ-1'].testing.at, first.at);
  assert.deepEqual(placementsOf(store, 'PRJ-1'), ['testing']);
  assert.throws(() => transferProject(store, { ...base, environment: 'sandbox', operationId: 'op-2' }), (e) => e.code === 'OPERATION_CONFLICT');
});

test('AC-3: rejeita ambiente invalido, operacao sem id e projeto de outra organizacao', () => {
  const { store } = fresh();
  const code = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };
  assert.equal(code(() => transferProject(store, { ...base, environment: 'production', operationId: 'x' })), 'ENVIRONMENT_UNKNOWN');
  assert.equal(code(() => transferProject(store, { ...base, environment: 'sandbox', operationId: '' })), 'OPERATION_ID_REQUIRED');
  assert.equal(code(() => transferProject(store, { ...base, projectId: 'PRJ-B', environment: 'sandbox', operationId: 'y' })), 'PROJECT_NOT_FOUND');
  assert.equal(code(() => transferProject(store, { ...base, projectId: 'NAO-EXISTE', environment: 'sandbox', operationId: 'z' })), 'PROJECT_NOT_FOUND');
  assert.deepEqual(Object.keys(store.data.ledger), []);
});

test('AC-4: o destino fica persistido com evidencia e sobrevive a reabertura', () => {
  const { store, file } = fresh();
  transferProject(store, { ...base, environment: 'sandbox', operationId: 'op-4' });
  const reopened = openStore(file);
  const entry = reopened.data.ledger['op-4'];
  assert.equal(entry.environment, 'sandbox');
  assert.equal(entry.projectId, 'PRJ-1');
  assert.ok(entry.at && entry.evidence.destination === 'sandbox');
  assert.deepEqual(placementsOf(reopened, 'PRJ-1'), ['sandbox']);
});

test('AC-5: somente projetos sinteticos; sandbox, testing e staging permanecem distintos', () => {
  const { store } = fresh();
  assert.throws(() => transferProject(store, { ...base, projectId: 'PRJ-REAL', environment: 'sandbox', operationId: 'r' }), (e) => e instanceof TransferError && e.code === 'NOT_SYNTHETIC');
  const a = transferProject(store, { ...base, environment: 'sandbox', operationId: 'op-5a' });
  transferProject(store, { ...base, environment: 'testing', operationId: 'op-5b' });
  assert.equal(store.data.placements['PRJ-1'].sandbox.at, a.at);
  assert.deepEqual(placementsOf(store, 'PRJ-1'), ['sandbox', 'testing']);
  assert.equal(store.data.placements['PRJ-1'].staging, undefined);
});

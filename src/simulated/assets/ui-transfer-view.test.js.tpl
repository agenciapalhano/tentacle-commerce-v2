import test from 'node:test';
import assert from 'node:assert/strict';
import { describeTransfer, describeError, emptyState, MESSAGES } from '../src/ui/transfer-view.js';

test('AC-4: a vista mostra ambiente e evidencia do destino', () => {
  const v = describeTransfer({ environment: 'staging', projectId: 'PRJ-1', operationId: 'op-1', at: '2026-12-02T00:00:00Z', replayed: false });
  assert.equal(v.state, 'pronto');
  assert.equal(v.environment, 'staging');
  assert.equal(v.evidence.length, 3);
  assert.equal(describeTransfer({ environment: 'staging', projectId: 'P', operationId: 'o', at: 'x', replayed: true }).state, 'repetido');
});

test('AC-3: o erro de projeto de outra organizacao nao revela se ele existe', () => {
  const msg = describeError('PROJECT_NOT_FOUND').message;
  assert.doesNotMatch(msg, /organiza|existe|outro/i);
  assert.equal(describeError('CODIGO_DESCONHECIDO').state, 'falha');
  assert.ok(Object.keys(MESSAGES).length >= 5);
  assert.equal(emptyState().state, 'vazio');
});

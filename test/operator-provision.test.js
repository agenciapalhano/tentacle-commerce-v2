import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { provisionOperator } from '../src/master.js';

test('[TEN-06] provisionamento seguro da organizacao operadora: segredo unico, recusa duplicidade, auditoria e MFA obrigatorio', async () => {
  const a = await bootApi();
  try {
    const r = provisionOperator(a.db, { id: 'opx', name: 'Operadora X', ownerId: 'dono-op' });
    assert.ok(r.temporaryPassword && r.totpSecret, 'segredos devolvidos uma unica vez');
    assert.throws(() => provisionOperator(a.db, { id: 'opy', name: 'Outra', ownerId: 'dono-2' }), /operad|exist|allow/i, 'segunda operadora recusada sem confirmacao explicita');
    assert.ok(provisionOperator(a.db, { id: 'opy', name: 'Outra', ownerId: 'dono-2', allowAdditional: true }).totpSecret);
    const row = a.db.prepare('SELECT * FROM users WHERE id=?').get('dono-op'); assert.ok(!JSON.stringify(row).includes(r.temporaryPassword), 'senha nao armazenada em claro');
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='master.operator.provision'").get(), 'auditado');
  } finally { await a.close(); }
});

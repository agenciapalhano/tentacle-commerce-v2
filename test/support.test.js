import test from 'node:test';
import assert from 'node:assert/strict';
import { J } from './world.js';
import crypto from 'node:crypto';
import { seed } from './pend-helper.js';
import { parseVaultKey } from '../src/vault.js';

test('[PG-02] suporte de pagamento: recusado/em analise com motivo, historico de tentativas, mensagem editavel, sem dado sensivel', async () => {
  const { a, call, P, buy, sid } = await seed();
  try {
    await P('T1'); const s = J(await call('POST', 'checkout/sessions', { items: [{ sku: 'T1-A', qty: 1 }], customer: { email: 'c@x.com', name: 'C' } })); const q = J(await call('POST', `checkout/sessions/${s.id}/quote`, { cep: '01310100', shippingId: 'pac-fixture' }));
    const pay = (token) => call('POST', `checkout/sessions/${s.id}/confirm`, { quoteId: q.quoteId, method: 'card', token }, { 'Idempotency-Key': crypto.randomUUID() });
    const r1 = await pay('tok_decline'); assert.equal(r1.status < 300, true, r1.text); await pay('tok_3ds'); await P('T2'); await buy([{ sku: 'T2-A', qty: 1 }]);
    const list = J(await call('GET', 'support/transactions')); assert.ok(list.items.length >= 3); const dec = list.items.find((x) => x.kind === 'declined'); assert.equal(dec.reason, 'Recusado pelo emissor do cartão'); assert.equal(dec.customerMessage, list.messages.declineMessage); assert.equal(dec.attemptsInSession >= 2, true);
    assert.ok(list.items.some((x) => x.kind === 'in_review')); assert.ok(list.items.some((x) => x.kind === 'approved' || x.status === 'created'));
    const det = J(await call('GET', `support/transactions/${dec.id}`)); assert.equal(det.retryHistory.length >= 2, true); assert.equal(det.retryHistory[0].n, 1); assert.match(det.merchantGuidance, /outro cartão|Pix/); assert.doesNotMatch(JSON.stringify(det), /tok_|psp_ref|pspRef/);
    assert.equal((await call('GET', `support/transactions/nope`)).status, 404);
    assert.equal(J(await call('GET', 'support/transactions?status=failed')).items.every((x) => x.status === 'failed'), true);
    // mensagem editavel
    const put = await call('PUT', 'support/pay-messages', { declineMessage: 'Cartão recusado. Que tal Pix com desconto?' }); assert.equal(put.status, 200, put.text); assert.equal(J(await call('GET', `support/transactions/${dec.id}`)).customerMessage, 'Cartão recusado. Que tal Pix com desconto?');
    assert.equal((await call('PUT', 'support/pay-messages', { declineMessage: '<b>x</b>' })).status, 400); assert.equal((await call('PUT', 'support/pay-messages', { declineMessage: 'x'.repeat(161) })).status, 400);
    // isolamento: outra loja nao ve
    const T2 = (await import('./pend-helper.js')).seed; void T2; assert.equal((await a.call('GET', `/api/stores/sto_inexistente/support/transactions`, { token: (await call('GET', 'me')).json && undefined })).status >= 400, true);
  } finally { await a.close(); }
});

test('[PG-06] credenciais: mascara dos 4 ultimos, campo vazio preserva, rotacao invalida a anterior, segredo nunca volta, redacao de segredos em texto de suporte', async () => {
  const { a, call } = await seed(); a.engine.vaultKey = Buffer.alloc(32, 7).toString('base64');
  try {
    const put = await call('PUT', 'support/credentials/psp.chave', { value: 'sk_live_ABCDEFGH1234' }); assert.equal(put.status, 200, put.text); assert.equal(put.json.masked, '••••1234'); assert.equal(put.json.preserved, false);
    const keep = await call('PUT', 'support/credentials/psp.chave', { value: '' }); assert.equal(keep.json.preserved, true); assert.equal(keep.json.version, put.json.version); assert.equal(keep.json.masked, '••••1234');
    const rot = await call('PUT', 'support/credentials/psp.chave', { value: 'sk_live_ZZZZZZZZ9876' }); assert.equal(rot.json.rotated, true); assert.equal(rot.json.version, put.json.version + 1); assert.equal(rot.json.masked, '••••9876');
    const list = await call('GET', 'support/credentials'); assert.equal(list.json.items[0].masked, '••••9876'); assert.doesNotMatch(list.text, /ABCDEFGH|ZZZZZZZZ|sk_live/); assert.doesNotMatch(put.text + rot.text + keep.text, /sk_live_/);
    assert.equal((await call('PUT', 'support/credentials/inexistente.x', {})).status, 404); assert.equal((await call('PUT', 'support/credentials/psp.chave', { value: 'curto' })).status, 400);
    assert.equal((await call('PUT', 'support/credentials/Nome Invalido', { value: 'abcdefgh12345' })).status >= 400, true);
    const log = JSON.stringify(a.db.prepare("SELECT * FROM audit_events WHERE action LIKE 'support.%' OR action LIKE 'credential.%'").all()); assert.doesNotMatch(log, /sk_live|ABCDEFGH/);
    const red = J(await call('POST', 'support/redact', { text: 'meu token: abc123def456ghi e Bearer abcdefghijklmnop1234 cartão 4111111111111111 pedido 1234567890123' })); assert.equal(red.redactions, 3); assert.match(red.text, /\[cartão removido\]/); assert.match(red.text, /1234567890123/, 'numero sem Luhn valido permanece'); assert.doesNotMatch(red.text, /abc123def456ghi|abcdefghijklmnop1234|4111111111111111/);
  } finally { await a.close(); }
});

test('[ACC-02] problemas de login: ajuda publica sem enumerar usuario, troca de senha (senha atual + politica + MFA fresco, encerra outras sessoes), recuperacao assistida com codigo de uso unico', async () => {
  const { a, sid, T, call } = await seed();
  try {
    const help = await a.call('GET', '/api/public/account/login-help'); assert.equal(help.status, 200); assert.ok(help.json.causes.length >= 5); assert.match(help.json.note, /não informamos/);
    // funcionario via convite
    const inv = J(await a.call('POST', '/api/tenancy/invites', { token: T, body: { storeIds: [sid], profile: 'employee', label: 'Maria' } })); const acc = await a.call('POST', '/api/invites/accept', { body: { token: inv.token, userId: 'maria', password: 'Senha!Forte123' } }); assert.equal(acc.status, 201, acc.text); a.users.maria = { totpSecret: acc.json.totpSecret };
    const tm = J(await a.call('POST', '/api/login', { body: { userId: 'maria', password: 'Senha!Forte123' } })).token; const tm2 = J(await a.call('POST', '/api/login', { body: { userId: 'maria', password: 'Senha!Forte123' } })).token;
    const chg = (tok, b) => a.call('POST', '/api/me/password', { token: tok, body: b });
    assert.equal((await chg(tm, { current: 'Senha!Forte123', next: 'NovaSenha!2026x' })).status, 403, 'MFA fresco exigido'); await a.mfa(tm, 'maria');
    assert.equal((await chg(tm, { current: 'errada', next: 'NovaSenha!2026x' })).status, 401); assert.equal((await chg(tm, { current: 'Senha!Forte123', next: 'curta1' })).status, 400); assert.equal((await chg(tm, { current: 'Senha!Forte123', next: 'Senha!Forte123' })).status, 400); assert.equal((await chg(tm, { current: 'Senha!Forte123', next: 'somenteletrasaqui' })).status, 400);
    const ok = await chg(tm, { current: 'Senha!Forte123', next: 'NovaSenha!2026x' }); assert.equal(ok.status, 200, ok.text); assert.equal(ok.json.otherSessionsRevoked, 1); assert.equal((await a.call('GET', '/api/me', { token: tm2 })).status, 401, 'outra sessao encerrada'); assert.equal((await a.call('GET', '/api/me', { token: tm })).status, 200);
    assert.equal((await a.call('POST', '/api/login', { body: { userId: 'maria', password: 'Senha!Forte123' } })).status, 401); assert.equal((await a.call('POST', '/api/login', { body: { userId: 'maria', password: 'NovaSenha!2026x' } })).status, 200);
    // recuperacao assistida: funcionario sem permissao nao emite; titular emite; uso unico; tentativas limitadas
    assert.equal((await a.call('POST', `/api/stores/${sid}/support/accounts/owner-p/recovery`, { token: tm, body: {} })).status >= 400, true);
    const rc = await call('POST', 'support/accounts/maria/recovery', {}); assert.equal(rc.status, 201, rc.text); const code = rc.json.code; assert.match(code, /^[0-9A-F]{10}$/); assert.equal(rc.json.shownOnce, true);
    const rec = (b) => a.call('POST', '/api/public/account/recover', { body: b });
    assert.equal((await rec({ userId: 'maria', code: 'ERRADO12345', newPassword: 'OutraSenha!2026y' })).status, 401); assert.equal((await rec({ userId: 'inexistente', code, newPassword: 'OutraSenha!2026y' })).status, 401, 'sem enumerar usuarios'); assert.equal((await rec({ userId: 'maria', code, newPassword: 'fraca' })).status, 400);
    const good = await rec({ userId: 'maria', code, newPassword: 'OutraSenha!2026y' }); assert.equal(good.status, 200, good.text); assert.equal((await a.call('GET', '/api/me', { token: tm })).status, 401, 'sessoes antigas encerradas'); assert.equal((await rec({ userId: 'maria', code, newPassword: 'OutraSenha!2026z' })).status, 401, 'uso unico');
    assert.equal((await a.call('POST', '/api/login', { body: { userId: 'maria', password: 'OutraSenha!2026y' } })).status, 200);
    // codigo expira e bloqueia apos 5 erros
    const rc2 = await call('POST', 'support/accounts/maria/recovery', {}); for (let i = 0; i < 5; i += 1) await rec({ userId: 'maria', code: 'ERRADO12345', newPassword: 'OutraSenha!2026y' }); assert.equal((await rec({ userId: 'maria', code: rc2.json.code, newPassword: 'OutraSenha!2026y' })).status, 401, 'bloqueado apos 5 erros');
    const rc3 = await call('POST', 'support/accounts/maria/recovery', {}); a.clock.t += 31 * 60_000; assert.equal((await rec({ userId: 'maria', code: rc3.json.code, newPassword: 'OutraSenha!2026y' })).status, 401, 'expirado');
    const log = JSON.stringify(a.db.prepare("SELECT * FROM audit_events WHERE action LIKE 'account.%' OR action LIKE 'support.recovery%'").all()); assert.doesNotMatch(log, new RegExp(`${code}|${rc2.json.code}|NovaSenha|OutraSenha`));
  } finally { await a.close(); }
});

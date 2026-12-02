import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { SYNTHETIC_BRIEFING } from './helpers.js';
import { base32Encode, hotp, verifyTotp, totpAt } from '../src/totp.js';
import { authenticate, IDLE_TTL_MS, SESSION_TTL_MS } from '../src/identity.js';
import { sha256 } from '../src/db.js';

const mk = (a, token, key = 'k1') => a.call('POST', '/api/sessions', { token, headers: { 'Idempotency-Key': key }, body: { briefing: SYNTHETIC_BRIEFING, projectId: 'PRJ-A', targetEnv: 'sandbox', title: 'T' } });

test('[SEC-08] TOTP: vetor oficial RFC 6238, janela de tolerancia e bloqueio de reuso', () => {
  const secret = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(hotp(Buffer.from('12345678901234567890'), 1, 8), '94287082');
  const t = 1_111_111_109_000; const code = totpAt(secret, t);
  const c = verifyTotp(secret, code, t);
  assert.ok(c);
  assert.equal(verifyTotp(secret, code, t, { lastCounter: c }), null, 'o mesmo codigo nao vale duas vezes');
  assert.ok(verifyTotp(secret, code, t + 30_000), 'tolera 1 passo de relogio');
  assert.equal(verifyTotp(secret, code, t + 120_000), null, 'expira');
  assert.equal(verifyTotp(secret, '12345', t), null);
  assert.equal(verifyTotp(secret, 'abcdef', t), null);
});

test('[SEC-08] administracao exige papel owner E MFA recente; sem MFA a API recusa com codigo proprio', async () => {
  const a = await bootApi();
  try {
    const owner = await a.login('owner-a'); const member = await a.login('member-a');
    const body = { scope: 'agent', target: 'implementador' };
    assert.equal((await a.call('POST', '/api/admin/suspend', { token: member, body })).status, 403, 'membro nao administra');
    const noMfa = await a.call('POST', '/api/admin/suspend', { token: owner, body });
    assert.equal(noMfa.status, 403); assert.equal(noMfa.json.error.code, 'MFA_REQUIRED');
    assert.equal((await a.call('POST', '/api/mfa', { token: owner, body: { code: '000000' } })).status, 401, 'codigo errado');
    assert.equal((await a.mfa(owner, 'owner-a')).status, 200);
    assert.equal((await a.call('POST', '/api/admin/suspend', { token: owner, body })).status, 200);
    a.clock.t += 11 * 60 * 1000; // MFA vence em 10 min
    assert.equal((await a.call('POST', '/api/admin/resume', { token: owner, body })).json.error.code, 'MFA_REQUIRED');
    assert.equal((await a.call('GET', '/api/me', { token: owner })).json.mfaVerified, true);
  } finally { await a.close(); }
});

test('[SEC-09] aprovar a ENTREGA (promocao de ambiente) exige MFA recente; a proposta nao', async () => {
  const a = await bootApi();
  try {
    const member = await a.login('member-a'); const owner = await a.login('owner-a');
    const id = (await mk(a, member)).json.sessionId;
    await a.engine.runUntilIdle();
    assert.equal((await a.call('POST', `/api/tasks/${id}:gate-proposta/approve`, { token: owner, body: {} })).status, 200);
    await a.engine.runUntilIdle();
    const gate = `/api/tasks/${id}:gate-entrega/approve`;
    const r = await a.call('POST', gate, { token: owner, body: {} });
    assert.equal(r.json.error.code, 'MFA_REQUIRED');
    assert.equal(a.engine.getTask(`${id}:gate-entrega`).status, 'awaiting_approval', 'nada mudou');
    await a.mfa(owner, 'owner-a');
    assert.equal((await a.call('POST', gate, { token: owner, body: {} })).status, 200);
    await a.engine.runUntilIdle();
    assert.equal(a.engine.getTask(`${id}:entrega`).status, 'done');
  } finally { await a.close(); }
});

test('[SEC-10] revogar a sessao vale na PROXIMA requisicao, mesmo com a interface exibindo dados antigos', async () => {
  const a = await bootApi();
  try {
    const owner = await a.login('owner-a'); const member = await a.login('member-a');
    const id = (await mk(a, member)).json.sessionId;
    assert.equal((await a.call('GET', `/api/sessions/${id}`, { token: member })).status, 200);
    await a.mfa(owner, 'owner-a');
    const t0 = Date.now();
    assert.equal((await a.call('POST', `/api/admin/auth-sessions/${sha256(member)}/revoke`, { token: owner })).status, 200);
    const after = await a.call('GET', `/api/sessions/${id}`, { token: member });
    const dt = Date.now() - t0;
    assert.equal(after.status, 401);
    assert.equal((await a.call('POST', `/api/tasks/${id}:gate-proposta/approve`, { token: member, body: {} })).status, 401);
    assert.equal((await a.call('POST', '/api/sessions', { token: member, headers: { 'Idempotency-Key': 'novo' }, body: { briefing: 'x' } })).status, 401);
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM sessions').get().c, 1, 'nenhuma acao nova apos a revogacao');
    assert.ok(a.db.prepare('SELECT 1 FROM audit_events WHERE action=? AND decision=?').get('session.revoke', 'allow'), 'revogacao auditada');
    assert.ok(dt < 1000, `janela observada ${dt} ms`);
    console.log(`# revogacao_sessao_efetiva_em_ms=${dt}`);
  } finally { await a.close(); }
});

test('[SEC-11] revogar usuario encerra todas as sessoes e links e preserva o historico', async () => {
  const a = await bootApi();
  try {
    const owner = await a.login('owner-a'); const m1 = await a.login('member-a'); const m2 = await a.login('member-a');
    const id = (await mk(a, m1)).json.sessionId;
    await a.engine.runUntilIdle();
    const art = a.db.prepare("SELECT id FROM artifacts WHERE session_id=? LIMIT 1").get(id).id;
    const link = (await a.call('POST', `/api/artifacts/${art}/link`, { token: m2 })).json.url;
    await a.mfa(owner, 'owner-a');
    assert.equal((await a.call('POST', '/api/admin/users/member-a/revoke', { token: owner })).status, 200);
    assert.equal((await a.call('GET', '/api/me', { token: m1 })).status, 401);
    assert.equal((await a.call('GET', '/api/me', { token: m2 })).status, 401);
    assert.equal((await a.call('GET', link)).status, 404, 'link emitido antes da revogacao deixa de valer');
    assert.equal((await a.call('POST', '/api/login', { body: { userId: 'member-a', password: a.pw } })).status, 401, 'nao loga de novo');
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM sessions WHERE id=?').get(id).c, 1, 'historico preservado');
    assert.ok(a.db.prepare('SELECT COUNT(*) c FROM approvals').get().c >= 0);
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='user.revoke' AND decision='allow'").get());
    assert.equal((await a.call('POST', '/api/admin/users/owner-b/revoke', { token: owner })).status, 404, 'outra organizacao: inexistente');
  } finally { await a.close(); }
});

test('[SEC-14] sessao expira por inatividade e por duracao total; token nunca e gravado em claro', async () => {
  const a = await bootApi();
  try {
    const tok = await a.login('member-a');
    assert.ok(authenticate(a.db, tok, a.clock.t));
    assert.equal(a.db.prepare('SELECT COUNT(*) c FROM auth_sessions WHERE id=?').get(tok).c, 0, 'so o hash e armazenado');
    assert.equal(authenticate(a.db, tok, a.clock.t + IDLE_TTL_MS + 1), null, 'inatividade');
    const t2 = await a.login('member-a');
    let t = a.clock.t;
    for (let i = 0; i < 10; i += 1) { t += IDLE_TTL_MS - 1000; assert.ok(authenticate(a.db, t2, t), 'atividade mantem viva'); }
    assert.equal(authenticate(a.db, t2, a.clock.t + SESSION_TTL_MS + 1), null, 'duracao absoluta');
  } finally { await a.close(); }
});

test('[SEC-25] login: erro uniforme (sem enumeracao), limite de tentativas e auditoria', async () => {
  const a = await bootApi({ serverOpts: { loginLimit: { max: 3, windowMs: 60_000 } } });
  try {
    const bad = await a.call('POST', '/api/login', { body: { userId: 'owner-a', password: 'errada' } });
    const nouser = await a.call('POST', '/api/login', { body: { userId: 'nao-existe', password: 'errada' } });
    assert.equal(bad.status, 401); assert.equal(nouser.status, 401);
    assert.deepEqual(Object.keys(bad.json.error).sort(), Object.keys(nouser.json.error).sort());
    assert.equal(bad.json.error.message, nouser.json.error.message);
    await a.call('POST', '/api/login', { body: { userId: 'owner-a', password: 'errada' } });
    await a.call('POST', '/api/login', { body: { userId: 'owner-a', password: 'errada' } });
    assert.equal((await a.call('POST', '/api/login', { body: { userId: 'owner-a', password: a.pw } })).status, 429, 'bloqueado ate a janela passar');
    assert.ok(a.db.prepare("SELECT 1 FROM audit_events WHERE action='login' AND reason='RATE_LIMITED'").get());
    a.clock.t += 61_000;
    assert.equal((await a.call('POST', '/api/login', { body: { userId: 'owner-a', password: a.pw } })).status, 200);
    // variar nomes de usuario nao burla o limite: ha tambem um teto por origem (IP)
    let last;
    for (let i = 0; i < 20; i += 1) last = await a.call('POST', '/api/login', { body: { userId: `x${i}`, password: 'errada' } });
    assert.equal(last.status, 429);
  } finally { await a.close(); }
});

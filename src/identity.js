// Identidade LOCAL do piloto: usuarios, sessoes revogaveis e MFA (TOTP).
// Papeis e escopo vem SEMPRE do banco a cada requisicao (nunca do token nem do cliente), entao
// revogar/desativar vale na proxima chamada mesmo que a interface mostre dados antigos.
// FRONTEIRA: no TDC oficial isto e substituido pelo Identity Core; manter o contrato de principal.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { nowIso, sha256 } from './db.js';
import { audit } from './audit.js';
import { newSecret, verifyTotp, counterAt } from './totp.js';

export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
export const IDLE_TTL_MS = 30 * 60 * 1000;
export const MFA_FRESH_MS = 10 * 60 * 1000;

const scrypt = (pw, salt) => crypto.scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 });

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${scrypt(pw, salt).toString('hex')}`;
}
export function checkPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const got = scrypt(pw, Buffer.from(saltHex, 'hex')); const want = Buffer.from(hashHex, 'hex');
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}
const DUMMY = hashPassword('dummy-password-for-timing');

// ---- ledger de revogacoes (append-only, FORA do banco) ----
export function setLedger(db, file) { db.ledgerFile = file; }
export function ledgerAppend(db, entry) {
  if (!db.ledgerFile) return;
  fs.appendFileSync(db.ledgerFile, `${JSON.stringify({ at: Date.now(), ...entry })}\n`, { mode: 0o600 });
}
// Reaplica revogacoes feitas DEPOIS do backup. Retorna quantas entradas foram aplicadas.
export function applyLedger(db, file) {
  if (!fs.existsSync(file)) return 0;
  let n = 0;
  for (const line of fs.readFileSync(file, 'utf8').split('\n').filter(Boolean)) {
    const e = JSON.parse(line);
    if (e.type === 'user_revoked') { db.prepare('UPDATE users SET disabled=1 WHERE id=?').run(e.id); n += 1; }
    if (e.type === 'session_revoked') { db.prepare('UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,?), revoked_by=COALESCE(revoked_by,?) WHERE id=?').run(e.at, e.by ?? 'ledger', e.id); n += 1; }
    if (e.type === 'suspension') { db.prepare('INSERT INTO suspensions(scope,target,org_id,by,at_ms) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM suspensions WHERE scope=? AND target=? AND org_id=? AND lifted_at_ms IS NULL)').run(e.scope, e.target, e.orgId, e.by, e.at, e.scope, e.target, e.orgId); n += 1; }
  }
  return n;
}

export function createUser(db, { id, orgId, kind = 'human', roles, projects, password, synthetic = false, withTotp = true }) {
  const secret = withTotp && kind === 'human' ? newSecret() : null;
  db.prepare('INSERT INTO users(id,org_id,kind,roles,projects,pw_hash,totp_secret,synthetic,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id, orgId, kind, JSON.stringify(roles), JSON.stringify(projects), hashPassword(password), secret, synthetic ? 1 : 0, nowIso());
  return { id, totpSecret: secret }; // o segredo e mostrado UMA vez ao operador
}

const principalOf = (u, s) => ({
  id: u.id, kind: u.kind, orgId: u.org_id, roles: JSON.parse(u.roles), projects: JSON.parse(u.projects),
  synthetic: Boolean(u.synthetic), sessionId: s?.id ?? null, mfaAt: s?.mfa_at ?? null,
});

export function login(db, { userId, password, now = Date.now() }) {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(String(userId));
  const ok = checkPassword(String(password ?? ''), u?.pw_hash ?? DUMMY) && u && !u.disabled && u.kind === 'human';
  if (!ok) { audit(db, { actor: String(userId).slice(0, 80), orgId: u?.org_id, action: 'login', decision: 'deny', reason: 'INVALID_CREDENTIALS', now }); return null; }
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO auth_sessions(id,user_id,created_at,last_seen,expires_at,idle_ttl) VALUES (?,?,?,?,?,?)').run(sha256(token), u.id, now, now, now + SESSION_TTL_MS, IDLE_TTL_MS);
  audit(db, { actor: u.id, orgId: u.org_id, action: 'login', decision: 'allow', now });
  return { token, expiresAt: now + SESSION_TTL_MS };
}

export function authenticate(db, token, now = Date.now()) {
  if (typeof token !== 'string' || token.length < 32) return null;
  const s = db.prepare('SELECT * FROM auth_sessions WHERE id=?').get(sha256(token));
  if (!s || s.revoked_at || now >= s.expires_at || now - s.last_seen >= s.idle_ttl) return null;
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(s.user_id);
  if (!u || u.disabled) return null;
  db.prepare('UPDATE auth_sessions SET last_seen=? WHERE id=?').run(now, s.id);
  return principalOf(u, s);
}

export function verifyMfa(db, principal, code, now = Date.now()) {
  const u = db.prepare('SELECT * FROM users WHERE id=?').get(principal.id);
  const c = u?.totp_secret ? verifyTotp(u.totp_secret, code, now, { lastCounter: u.totp_last }) : null;
  if (c == null) { audit(db, { actor: principal.id, orgId: principal.orgId, action: 'mfa.verify', decision: 'deny', reason: 'INVALID_OR_REUSED_CODE', now }); return false; }
  db.prepare('UPDATE users SET totp_last=? WHERE id=?').run(c, u.id);
  db.prepare('UPDATE auth_sessions SET mfa_at=? WHERE id=?').run(now, principal.sessionId);
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'mfa.verify', decision: 'allow', now });
  return true;
}
export const hasFreshMfa = (principal, now = Date.now()) => principal?.mfaAt != null && now - principal.mfaAt <= MFA_FRESH_MS;
export { counterAt };

export function revokeSession(db, sessionId, by, now = Date.now()) {
  const r = db.prepare('UPDATE auth_sessions SET revoked_at=?, revoked_by=? WHERE id=? AND revoked_at IS NULL').run(now, by, sessionId);
  if (r.changes) {
    db.prepare('UPDATE links SET revoked_at=? WHERE auth_session=? AND revoked_at IS NULL').run(now, sessionId);
    ledgerAppend(db, { type: 'session_revoked', id: sessionId, by });
  }
  return r.changes === 1;
}

// Desativa o usuario e revoga todas as sessoes e links dele. O historico (aprovacoes, auditoria) e preservado.
export function revokeUser(db, userId, by, now = Date.now()) {
  db.prepare('UPDATE users SET disabled=1 WHERE id=?').run(userId);
  ledgerAppend(db, { type: 'user_revoked', id: userId, by });
  for (const s of db.prepare('SELECT id FROM auth_sessions WHERE user_id=? AND revoked_at IS NULL').all(userId)) revokeSession(db, s.id, by, now);
  db.prepare('UPDATE links SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').run(now, userId);
}

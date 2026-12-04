// Suporte (PG-02, PG-06, ACC-02): transacoes recusadas/em analise com historico de tentativas e mensagem editavel; credenciais com mascara (ultimos 4) e rotacao
// que preserva o valor quando o campo vem vazio; redacao de segredos em texto de suporte; troca de senha e recuperacao assistida de acesso (codigo de uso unico).
// Nada aqui devolve segredo, numero de cartao ou dado bruto do PSP. Entrega de e-mail real continua bloqueada (recuperacao e assistida pelo titular).
import crypto from 'node:crypto';
import { register, registerPublic } from './router.js';
import { S, rec, bad, txt, newId, nowIso, tx, paging } from './kit.js';
import { putCredential, listCredentials } from '../vault.js';
import { checkPassword, hashPassword, hasFreshMfa, revokeSession } from '../identity.js';
import { audit } from '../audit.js';
import { requireStorePerm } from '../tenancy.js';

const ok200 = (body) => ({ __status: 200, body });
const sha = (x) => crypto.createHash('sha256').update(String(x)).digest('hex');
const REASONS = {
  CARD_DECLINED: { kind: 'declined', label: 'Recusado pelo emissor do cartão', detail: 'O emissor não divulga o motivo detalhado; a loja não deve pedir dados do cartão pelo suporte.', merchant: 'Oriente o cliente a tentar outro cartão, Pix ou procurar o banco emissor.' },
  requires_action: { kind: 'in_review', label: 'Em análise ou autenticação adicional (3DS)', detail: 'O pagamento aguarda confirmação do titular ou análise antifraude.', merchant: 'Aguarde a confirmação; não envie o pedido antes da aprovação.' },
  unknown: { kind: 'in_review', label: 'Resultado desconhecido (aguardando conciliação)', detail: 'A resposta do provedor não chegou; a conciliação resolve sem cobrança duplicada.', merchant: 'Não refaça a cobrança manualmente; aguarde a conciliação.' },
  pending: { kind: 'pending', label: 'Aguardando pagamento', detail: 'Pix ou boleto ainda dentro do prazo.', merchant: 'Aguarde a confirmação ou o vencimento.' },
  expired: { kind: 'expired', label: 'Expirado', detail: 'O prazo para pagar terminou.', merchant: 'O cliente pode gerar nova tentativa.' },
  captured: { kind: 'approved', label: 'Aprovado', detail: 'Pagamento confirmado.', merchant: '' },
};
const reasonOf = (a) => REASONS[a.error] ?? REASONS[a.status] ?? { kind: a.status, label: a.status, detail: '', merchant: '' };
const DEFAULT_DECLINE = 'Pagamento recusado. Tente outro cartão ou escolha Pix.';
const DEFAULT_REVIEW = 'Pagamento em análise. Você será avisado quando for confirmado.';
const messages = (db, s) => { const m = db.prepare('SELECT decline_message d, review_message r FROM store_pay_messages WHERE store_id=?').get(s.id); return { declineMessage: m?.d || DEFAULT_DECLINE, reviewMessage: m?.r || DEFAULT_REVIEW, customized: Boolean(m?.d || m?.r) }; };
const luhn = (d) => { let s = 0; let alt = false; for (let i = d.length - 1; i >= 0; i -= 1) { let n = Number(d[i]); if (alt) { n *= 2; if (n > 9) n -= 9; } s += n; alt = !alt; } return s % 10 === 0; };
export function redact(text) {
  let n = 0; const sub = (re, f) => { text = text.replace(re, (...a) => { const r = f(...a); if (r !== a[0]) n += 1; return r; }); };
  sub(/\b(sk|pk|rk)[-_][A-Za-z0-9_-]{12,}\b/g, () => '[segredo removido]');
  sub(/\bBearer\s+[A-Za-z0-9._~+/=-]{12,}/gi, () => 'Bearer [segredo removido]');
  sub(/\b(api[_-]?key|token|secret|senha|password|segredo)\s*[:=]\s*\S{6,}/gi, (_, k) => `${k}: [segredo removido]`);
  sub(/\b[0-9a-f]{32,}\b/gi, () => '[segredo removido]');
  sub(/\b\d{13,19}\b/g, (m) => (luhn(m) ? '[cartão removido]' : m));
  return { text, redactions: n };
}
const pw = (v) => { if (typeof v !== 'string' || v.length < 12 || v.length > 200 || !/[A-Za-z]/.test(v) || !/\d/.test(v)) throw bad('BAD_REQUEST', 'senha: minimo 12 caracteres com letras e numeros'); return v; };
const mfaGate = (c) => { const u = c.engine.db.prepare('SELECT totp_secret FROM users WHERE id=?').get(c.principal.id); if (u?.totp_secret && !hasFreshMfa(c.principal, c.engine.now())) throw Object.assign(new Error('MFA_REQUIRED'), { code: 'MFA_REQUIRED' }); };

register([
  // ---- PG-02
  ['GET', '/api/stores/:sid/support/transactions', (c) => { const s = S(c, 'commerce.read', 'payments'); const { limit, offset } = paging(c.q); const st = c.q.status; const db = c.engine.db;
    const rows = db.prepare(`SELECT a.id, a.session_id sessionId, a.method, a.status, a.amount_cents amountCents, a.error, a.created_at createdAt FROM payment_attempts a WHERE a.store_id=? ${st ? 'AND a.status=?' : ''} ORDER BY a.created_at DESC LIMIT ? OFFSET ?`).all(...[s.id, ...(st ? [st] : []), limit, offset]);
    const counts = Object.fromEntries(db.prepare('SELECT session_id k, COUNT(*) n FROM payment_attempts WHERE store_id=? GROUP BY session_id').all(s.id).map((r) => [r.k, r.n])); const m = messages(db, s);
    return { items: rows.map((a) => { const r = reasonOf(a); return { ...a, createdAt: new Date(a.createdAt).toISOString(), kind: r.kind, reason: r.label, attemptsInSession: counts[a.sessionId] ?? 1, customerMessage: r.kind === 'declined' ? m.declineMessage : r.kind === 'in_review' ? m.reviewMessage : '' }; }), messages: m }; }],
  ['GET', '/api/stores/:sid/support/transactions/:id', (c) => { const s = S(c, 'commerce.read', 'payments'); const db = c.engine.db; const a = db.prepare('SELECT * FROM payment_attempts WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!a) throw bad('NOT_FOUND');
    const hist = db.prepare('SELECT id, method, status, amount_cents amountCents, error, created_at createdAt FROM payment_attempts WHERE store_id=? AND session_id=? ORDER BY created_at ASC, rowid ASC').all(s.id, a.session_id).map((x, i) => ({ n: i + 1, ...x, createdAt: new Date(x.createdAt).toISOString(), reason: reasonOf(x).label, kind: reasonOf(x).kind }));
    const r = reasonOf(a); const m = messages(db, s); return { id: a.id, sessionId: a.session_id, status: a.status, method: a.method, amountCents: a.amount_cents, kind: r.kind, reason: r.label, explanation: r.detail, merchantGuidance: r.merchant, customerMessage: r.kind === 'declined' ? m.declineMessage : r.kind === 'in_review' ? m.reviewMessage : '', retryHistory: hist,
      privacy: 'sem número de cartão, token ou resposta bruta do provedor; motivo detalhado do emissor não é divulgado' }; }],
  ['GET', '/api/stores/:sid/support/pay-messages', (c) => messages(c.engine.db, S(c, 'commerce.read', 'payments'))],
  ['PUT', '/api/stores/:sid/support/pay-messages', (c) => { const s = S(c, 'commerce.write', 'payments'); const b = c.body ?? {}; const cur = messages(c.engine.db, s); const pick = (v, old, f) => (v === undefined ? old : txt(v, 160, f, { empty: true }));
    const d = pick(b.declineMessage, cur.declineMessage, 'declineMessage'); const r = pick(b.reviewMessage, cur.reviewMessage, 'reviewMessage'); if ([d, r].some((x) => /[<>]/.test(x))) throw bad('BAD_REQUEST', 'texto puro');
    c.engine.db.prepare('INSERT INTO store_pay_messages(store_id,decline_message,review_message,updated_by,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(store_id) DO UPDATE SET decline_message=excluded.decline_message, review_message=excluded.review_message, updated_by=excluded.updated_by, updated_at=excluded.updated_at').run(s.id, d, r, c.principal.id, nowIso());
    rec(c, s, 'support.pay_messages.update', s.id); return ok200(messages(c.engine.db, s)); }],
  // ---- PG-06
  ['GET', '/api/stores/:sid/support/credentials', (c) => { S(c, 'commerce.read', 'settings'); const db = c.engine.db; const hints = new Map(db.prepare('SELECT name, version, last4 FROM credential_hints WHERE org_id=?').all(c.principal.orgId).map((h) => [`${h.name}@${h.version}`, h.last4]));
    return { items: listCredentials(c.engine, c.principal).map((x) => ({ ...x, masked: hints.has(`${x.name}@${x.version}`) ? `••••${hints.get(`${x.name}@${x.version}`)}` : '••••' })), note: 'O valor nunca é exibido nem enviado ao suporte; apenas os 4 últimos caracteres mascarados.' }; }],
  ['PUT', '/api/stores/:sid/support/credentials/:name', (c) => { const s = S(c, 'commerce.write', 'settings'); const db = c.engine.db; const name = c.params.name; const v = c.body?.value;
    const cur = listCredentials(c.engine, c.principal).find((x) => x.name === name);
    if (v === undefined || v === null || v === '') { if (!cur) throw bad('NOT_FOUND'); const h = db.prepare('SELECT last4 FROM credential_hints WHERE org_id=? AND name=? AND version=?').get(c.principal.orgId, name, cur.version); return ok200({ name, preserved: true, version: cur.version, masked: h ? `••••${h.last4}` : '••••' }); }
    mfaGate(c); const out = putCredential(c.engine, c.principal, { name, value: v }); db.prepare('INSERT OR REPLACE INTO credential_hints(org_id,name,version,last4) VALUES (?,?,?,?)').run(c.principal.orgId, name, out.version, String(v).slice(-4));
    rec(c, s, 'support.credential.rotate', `${name}@v${out.version}`); return ok200({ name, version: out.version, rotated: out.rotated, masked: `••••${String(v).slice(-4)}`, preserved: false }); }],
  ['POST', '/api/stores/:sid/support/redact', (c) => { S(c, 'commerce.read', 'settings'); if (typeof c.body?.text !== 'string' || c.body.text.length > 5000) throw bad('BAD_REQUEST', 'text'); return ok200(redact(c.body.text)); }],
  // ---- ACC-02
  ['POST', '/api/me/password', (c) => { const db = c.engine.db; const u = db.prepare('SELECT * FROM users WHERE id=?').get(c.principal.id); const b = c.body ?? {}; mfaGate(c);
    if (typeof b.current !== 'string' || !checkPassword(b.current, u.pw_hash)) { audit(db, { actor: u.id, orgId: u.org_id, action: 'account.password.change', decision: 'deny', reason: 'WRONG_CURRENT', now: c.engine.now() }); throw Object.assign(new Error('senha atual'), { code: 'UNAUTHENTICATED' }); }
    const next = pw(b.next); if (next === b.current) throw bad('BAD_REQUEST', 'a nova senha deve ser diferente');
    db.prepare('UPDATE users SET pw_hash=? WHERE id=?').run(hashPassword(next), u.id); let revoked = 0; for (const x of db.prepare('SELECT id FROM auth_sessions WHERE user_id=? AND revoked_at IS NULL AND id<>?').all(u.id, c.principal.sessionId)) { revokeSession(db, x.id, u.id, c.engine.now()); revoked += 1; }
    audit(db, { actor: u.id, orgId: u.org_id, action: 'account.password.change', decision: 'allow', now: c.engine.now() }); return ok200({ changed: true, otherSessionsRevoked: revoked }); }],
  ['POST', '/api/stores/:sid/support/accounts/:userId/recovery', (c) => { const s = S(c, 'commerce.write', 'settings'); const db = c.engine.db; requireStorePerm(c.engine, c.principal, s.id, 'staff.manage'); c.engine._assert(c.principal, 'user.revoke', { orgId: c.principal.orgId, critical: true });
    const u = db.prepare('SELECT u.id FROM users u JOIN store_members m ON m.user_id=u.id WHERE m.store_id=? AND u.id=? AND u.org_id=?').get(s.id, c.params.userId, c.principal.orgId); if (!u) throw bad('NOT_FOUND'); if (u.id === c.principal.id) throw bad('CONFLICT', 'use a troca de senha');
    const code = crypto.randomBytes(5).toString('hex').toUpperCase(); const id = newId('rcv'); const now = c.engine.now();
    tx(db, () => { db.prepare('UPDATE account_recovery SET used_at=? WHERE user_id=? AND used_at IS NULL').run(now, u.id); db.prepare('INSERT INTO account_recovery(id,user_id,issued_by,code_hash,expires_at,created_at) VALUES (?,?,?,?,?,?)').run(id, u.id, c.principal.id, sha(code), now + 30 * 60_000, now); });
    rec(c, s, 'support.recovery.issue', u.id); return { id, userId: u.id, code, expiresInMinutes: 30, shownOnce: true, delivery: 'entregue pelo titular (e-mail real bloqueado nesta versão)' }; }],
]);
registerPublic([
  ['GET', '/api/public/account/login-help', () => ({ causes: [
    { id: 'password', title: 'Senha incorreta', action: 'Confira maiúsculas e minúsculas. Após várias tentativas há bloqueio temporário.' },
    { id: 'mfa', title: 'Código de verificação recusado', action: 'Confira o relógio do celular; cada código vale uma vez.' },
    { id: 'locked', title: 'Muitas tentativas', action: 'Aguarde alguns minutos e tente de novo.' },
    { id: 'disabled', title: 'Acesso desativado', action: 'Peça ao titular da loja para reativar seu acesso.' },
    { id: 'forgot', title: 'Esqueci a senha', action: 'Peça ao titular da loja um código de recuperação de uso único e use-o em Recuperar acesso.' }], note: 'Por segurança, não informamos se um usuário existe.' })],
  ['POST', '/api/public/account/recover', (c) => { const db = c.db; const b = c.body ?? {}; const now = c.engine.now(); const generic = () => { throw Object.assign(new Error('codigo'), { code: 'UNAUTHENTICATED' }); };
    const next = pw(b.newPassword); const userId = String(b.userId ?? '').slice(0, 80); const r = db.prepare('SELECT * FROM account_recovery WHERE user_id=? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1').get(userId);
    if (!r || r.expires_at <= now || r.attempts >= 5) { if (r && r.attempts >= 5) db.prepare('UPDATE account_recovery SET used_at=? WHERE id=?').run(now, r.id); audit(db, { actor: userId, action: 'account.recover', decision: 'deny', reason: 'NO_VALID_CODE', now }); return generic(); }
    if (sha(String(b.code ?? '').toUpperCase()) !== r.code_hash) { db.prepare('UPDATE account_recovery SET attempts=attempts+1 WHERE id=?').run(r.id); audit(db, { actor: userId, action: 'account.recover', decision: 'deny', reason: 'WRONG_CODE', now }); return generic(); }
    tx(db, () => { db.prepare('UPDATE account_recovery SET used_at=? WHERE id=?').run(now, r.id); db.prepare('UPDATE users SET pw_hash=? WHERE id=?').run(hashPassword(next), userId); for (const x of db.prepare('SELECT id FROM auth_sessions WHERE user_id=? AND revoked_at IS NULL').all(userId)) revokeSession(db, x.id, 'recovery', now); });
    audit(db, { actor: userId, action: 'account.recover', decision: 'allow', now }); return ok200({ recovered: true, note: 'Todas as sessões anteriores foram encerradas. O segundo fator (MFA) não foi alterado.' }); }],
]);

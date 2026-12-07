// Multiloja, RBAC por loja, convites de funcionarios, onboarding e configuracoes por loja (R01 bloco 02).
// Regras: negar por padrao; tenant e loja SEMPRE conferidos no servidor; "NOT_FOUND" para o que pertence a outra organizacao
// (nao revela existencia); funcionario ("staff") so acessa lojas onde ha vinculo ATIVO e somente as permissoes do perfil.
// Orgs "strict" (criadas pelo Master) exigem vinculo explicito tambem para member/viewer/approver; o titular (owner) acessa
// todas as lojas da propria organizacao. Orgs legadas (sem perfil) preservam o comportamento anterior.
import crypto from 'node:crypto';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { createUser, revokeUser, revokeSession } from './identity.js';
import { FAMILIES } from './families.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const forbid = (reason) => Object.assign(new Error(`forbidden:${reason}`), { code: 'FORBIDDEN', reason });
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');

export const PERMS = Object.freeze(['store.read', 'store.configure', 'catalog.read', 'catalog.write', 'stock.write', 'orders.read', 'orders.write', 'orders.refund', 'abandoned.read', 'customers.read', 'customers.write', 'customers.export', 'checkout.read', 'checkout.write', 'payments.read', 'payments.write', 'shipping.read', 'shipping.write', 'themes.read', 'themes.write', 'marketing.write', 'apps.manage', 'staff.manage', 'finance.read']);
const NOT_FOR_MANAGER = new Set(['staff.manage', 'finance.read', 'payments.write', 'orders.refund', 'customers.write']);
export const BUILTIN_PROFILES = Object.freeze({
  admin: { name: 'Administrador da loja', permissions: [...PERMS] },
  manager: { name: 'Gerente', permissions: PERMS.filter((p) => !NOT_FOR_MANAGER.has(p)) },
  catalog: { name: 'Catalogo e estoque', permissions: ['store.read', 'catalog.read', 'catalog.write', 'stock.write'] },
  support: { name: 'Atendimento', permissions: ['store.read', 'orders.read', 'orders.write', 'abandoned.read', 'customers.read'] },
  employee: { name: 'Colaborador restrito (consulta de pedidos e abandonos)', permissions: ['orders.read', 'abandoned.read'] },
});
export const ORG_ROLE_PSEUDO = { read: 'viewer', write: 'member', refund: 'approver' };

export const orgProfile = (db, orgId) => db.prepare('SELECT * FROM org_profile WHERE org_id=?').get(orgId) ?? { org_id: orgId, kind: 'merchant', status: 'active', strict: 0, store_limit: 10 };
export const isOperator = (db, orgId) => orgProfile(db, orgId).kind === 'operator';
export function orgGate(db, orgId) { const p = orgProfile(db, orgId); return p.status === 'suspended' && p.kind !== 'operator' ? 'ORG_SUSPENDED' : null; }

// area + acao legada -> permissao de loja
export function permFor(area, action) {
  if (action === 'commerce.refund') return 'orders.refund';
  const read = action.endsWith('.read');
  if (area === 'settings') return read ? 'store.read' : 'store.configure';
  if (area === 'apps') return read ? 'store.read' : 'apps.manage';
  if (area === 'stock') return read ? 'catalog.read' : 'stock.write';
  // A capacidade de marketing existente cobre leitura e escrita; sem conceder a outros perfis.
  if (area === 'marketing') return 'marketing.write';
  if (area === 'staff') return 'staff.manage';
  return `${area}.${read ? 'read' : 'write'}`;
}
export function profilePerms(db, orgId, profileId) {
  if (BUILTIN_PROFILES[profileId]) return BUILTIN_PROFILES[profileId].permissions;
  const r = db.prepare('SELECT permissions FROM store_profiles WHERE org_id=? AND id=?').get(orgId, profileId);
  return r ? JSON.parse(r.permissions) : [];
}
export const needsMembership = (db, principal) => principal.roles.includes('staff') || (orgProfile(db, principal.orgId).strict === 1 && !principal.roles.includes('owner'));

// Ponto UNICO de resolucao de loja por papel + vinculo + permissao. Substitui os helpers locais de cada modulo.
export function loadStore(engine, principal, storeId, action, area = 'catalog') {
  const db = engine.db; let s = db.prepare('SELECT * FROM stores WHERE id=?').get(String(storeId));
  if (!s || s.org_id !== principal.orgId) throw bad('NOT_FOUND');
  s = reconcileStore(engine, s); // expira demonstracao/promocao/autorizacao vencidas e materializa o plano efetivo antes de qualquer decisao de cota/capacidade
  const gate = orgGate(db, s.org_id); if (gate) throw forbid(gate);
  if (db.prepare("SELECT 1 FROM store_state WHERE store_id=? AND status='blocked'").get(s.id)) throw forbid('STORE_BLOCKED');
  if (principal.apiKey) { // chave de API: presa a UMA loja e a escopos explicitos; nunca satisfaz MFA/aprovacao critica
    if (principal.apiKey.storeId !== s.id) throw bad('NOT_FOUND');
    const need = permFor(area, action);
    if (!principal.apiKey.scopes.includes(need)) { audit(db, { actor: principal.id, orgId: s.org_id, action: `perm.${need}`, resource: s.id, decision: 'deny', reason: 'SCOPE_MISSING', now: engine.now() }); throw forbid(`SCOPE_MISSING:${need}`); }
    engine._assert({ ...principal, roles: [action === 'commerce.refund' ? ORG_ROLE_PSEUDO.refund : action.endsWith('.read') ? ORG_ROLE_PSEUDO.read : ORG_ROLE_PSEUDO.write] }, action, { orgId: s.org_id });
    return s;
  }
  if (needsMembership(db, principal)) {
    const m = db.prepare('SELECT * FROM store_members WHERE store_id=? AND user_id=?').get(s.id, principal.id);
    if (!m || m.status === 'revoked') throw bad('NOT_FOUND');
    if (m.status !== 'active') throw forbid('MEMBER_SUSPENDED');
    const need = permFor(area, action);
    if (!profilePerms(db, s.org_id, m.profile).includes(need)) { audit(db, { actor: principal.id, orgId: s.org_id, action: `perm.${need}`, resource: s.id, decision: 'deny', reason: 'PERMISSION_MISSING', now: engine.now() }); throw forbid(`PERMISSION_MISSING:${need}`); }
    const pseudo = action === 'commerce.refund' ? ORG_ROLE_PSEUDO.refund : action.endsWith('.read') ? ORG_ROLE_PSEUDO.read : ORG_ROLE_PSEUDO.write;
    engine._assert({ ...principal, roles: [pseudo] }, action, { orgId: s.org_id });
    return s;
  }
  engine._assert(principal, action, { orgId: s.org_id });
  return s;
}
// Verifica uma permissao de loja sem acao legada (gestao de equipe/configuracao): owner da org ou vinculo ativo com a permissao.
export function requireStorePerm(engine, principal, storeId, perm) {
  const db = engine.db; let s = db.prepare('SELECT * FROM stores WHERE id=?').get(String(storeId));
  if (!s || s.org_id !== principal.orgId) throw bad('NOT_FOUND');
  s = reconcileStore(engine, s); // expira demonstracao/promocao/autorizacao vencidas e materializa o plano efetivo antes de qualquer decisao de cota/capacidade
  const gate = orgGate(db, s.org_id); if (gate) throw forbid(gate);
  if (principal.roles.includes('owner')) { engine._assert(principal, 'org.update', { orgId: s.org_id }); return s; }
  const m = db.prepare("SELECT * FROM store_members WHERE store_id=? AND user_id=? AND status='active'").get(s.id, principal.id);
  if (!m) throw bad('NOT_FOUND');
  if (!profilePerms(db, s.org_id, m.profile).includes(perm)) throw forbid(`PERMISSION_MISSING:${perm}`);
  return s;
}
export function myStoreIds(db, principal) {
  const all = db.prepare('SELECT id FROM stores WHERE org_id=?').all(principal.orgId).map((r) => r.id);
  if (!needsMembership(db, principal)) return all;
  const mine = new Set(db.prepare("SELECT store_id FROM store_members WHERE user_id=? AND status='active'").all(principal.id).map((r) => r.store_id));
  return all.filter((id) => mine.has(id));
}
export function myPermissions(engine, principal, storeId) {
  const db = engine.db; let s = db.prepare('SELECT * FROM stores WHERE id=?').get(String(storeId));
  if (!s || s.org_id !== principal.orgId) throw bad('NOT_FOUND');
  s = reconcileStore(engine, s); // expira demonstracao/promocao/autorizacao vencidas e materializa o plano efetivo antes de qualquer decisao de cota/capacidade
  const gate = orgGate(db, s.org_id); if (gate) throw forbid(gate);
  if (db.prepare("SELECT 1 FROM store_state WHERE store_id=? AND status='blocked'").get(s.id)) throw forbid('STORE_BLOCKED');
  if (!needsMembership(db, principal)) return { storeId: s.id, profile: principal.roles.includes('owner') ? 'owner' : 'org-role', permissions: [...PERMS] };
  const m = db.prepare("SELECT profile FROM store_members WHERE store_id=? AND user_id=? AND status='active'").get(s.id, principal.id);
  if (!m) throw bad('NOT_FOUND');
  return { storeId: s.id, profile: m.profile, permissions: profilePerms(db, s.org_id, m.profile) }; // o frontend so ESCONDE o que o servidor ja negaria
}

// ---------------- perfis customizados ----------------
export function listProfiles(engine, principal) {
  engine._assert(principal, 'org.read', { orgId: principal.orgId });
  const custom = engine.db.prepare('SELECT id,name,permissions FROM store_profiles WHERE org_id=? ORDER BY id').all(principal.orgId).map((r) => ({ id: r.id, name: r.name, permissions: JSON.parse(r.permissions), builtin: false }));
  return [...Object.entries(BUILTIN_PROFILES).map(([id, p]) => ({ id, name: p.name, permissions: p.permissions, builtin: true })), ...custom];
}
export function saveProfile(engine, principal, { id, name, permissions }) {
  engine._assert(principal, 'org.update', { orgId: principal.orgId, critical: true });
  if (typeof id !== 'string' || !/^[a-z][a-z0-9_-]{1,29}$/.test(id) || BUILTIN_PROFILES[id]) throw bad('BAD_REQUEST', 'id do perfil');
  if (typeof name !== 'string' || !name.trim() || name.length > 60) throw bad('BAD_REQUEST', 'name');
  if (!Array.isArray(permissions) || !permissions.length || permissions.some((p) => !PERMS.includes(p))) throw bad('BAD_REQUEST', 'permissions');
  engine.db.prepare('INSERT INTO store_profiles(org_id,id,name,permissions) VALUES (?,?,?,?) ON CONFLICT(org_id,id) DO UPDATE SET name=excluded.name, permissions=excluded.permissions').run(principal.orgId, id, name.trim(), JSON.stringify([...new Set(permissions)]));
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'tenancy.profile.save', resource: id, decision: 'allow', now: engine.now() });
  return { id, name: name.trim(), permissions: [...new Set(permissions)], builtin: false };
}

// ---------------- convites (uso unico, 10 min) ----------------
export const INVITE_TTL_MS = 10 * 60 * 1000;
const PW = (pw) => typeof pw === 'string' && pw.length >= 10 && pw.length <= 128 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /\d/.test(pw) && /[^A-Za-z0-9]/.test(pw);
export function createInvite(engine, principal, { storeIds, profile = 'employee', label = '' }) {
  const db = engine.db;
  if (!Array.isArray(storeIds) || !storeIds.length || storeIds.length > 10) throw bad('BAD_REQUEST', 'storeIds');
  if (!BUILTIN_PROFILES[profile] && !db.prepare('SELECT 1 FROM store_profiles WHERE org_id=? AND id=?').get(principal.orgId, profile)) throw bad('BAD_REQUEST', 'perfil');
  for (const id of storeIds) requireStorePerm(engine, principal, id, 'staff.manage');
  if (profile === 'admin' && !principal.roles.includes('owner')) throw forbid('ONLY_OWNER_INVITES_ADMIN');
  if (typeof label !== 'string' || label.length > 60) throw bad('BAD_REQUEST', 'label');
  const now = engine.now();
  if (db.prepare("SELECT COUNT(*) c FROM staff_invites WHERE org_id=? AND status='pending' AND expires_ms>?").get(principal.orgId, now).c >= 20) throw bad('LIMIT_EXCEEDED', 'convites pendentes');
  const token = crypto.randomBytes(24).toString('hex'); const id = newId('inv');
  db.prepare('INSERT INTO staff_invites(id,org_id,store_ids,profile,label,token_hash,status,expires_ms,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, JSON.stringify([...new Set(storeIds)]), profile, label.trim(), sha(token), 'pending', now + INVITE_TTL_MS, principal.id, nowIso());
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'tenancy.invite.create', resource: id, decision: 'allow', reason: profile, now });
  return { id, token, expiresAt: new Date(now + INVITE_TTL_MS).toISOString(), profile, storeIds: [...new Set(storeIds)] }; // token so aparece AQUI
}
const inviteView = (i, now) => ({ id: i.id, label: i.label, profile: i.profile, storeIds: JSON.parse(i.store_ids), status: i.status === 'pending' && i.expires_ms <= now ? 'expired' : i.status, expiresAt: new Date(i.expires_ms).toISOString(), createdBy: i.created_by, acceptedBy: i.accepted_by });
export function listInvites(engine, principal) {
  engine._assert(principal, 'org.read', { orgId: principal.orgId });
  if (!principal.roles.includes('owner')) throw forbid('OWNER_ONLY');
  const now = engine.now(); return engine.db.prepare('SELECT * FROM staff_invites WHERE org_id=? ORDER BY created_at DESC, rowid DESC LIMIT 200').all(principal.orgId).map((i) => inviteView(i, now));
}
export function revokeInvite(engine, principal, inviteId) {
  const db = engine.db; const i = db.prepare('SELECT * FROM staff_invites WHERE id=? AND org_id=?').get(String(inviteId), principal.orgId); if (!i) throw bad('NOT_FOUND');
  for (const sid of JSON.parse(i.store_ids)) requireStorePerm(engine, principal, sid, 'staff.manage');
  if (i.status !== 'pending') throw bad('CONFLICT', `convite ${i.status}`);
  db.prepare("UPDATE staff_invites SET status='revoked' WHERE id=?").run(i.id);
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'tenancy.invite.revoke', resource: i.id, decision: 'allow', now: engine.now() });
  return inviteView({ ...i, status: 'revoked' }, engine.now());
}
// Aceite PUBLICO (sem sessao): o token e a prova. Uso unico; cria a identidade propria do colaborador (papel staff).
import { reconcileStore } from './subscription-core.js';
import { limitOf } from './entitlements.js';
// Q31: limite de usuarios por plano INCLUINDO o titular; assentos adicionais so por concessao da operadora (sem preco: Q12/Q28 pendentes).
export const seatsUsed = (db, storeId) => db.prepare("SELECT COUNT(*) c FROM store_members WHERE store_id=? AND status='active'").get(storeId).c + 1;
export function seatLimit(db, s) { const l = limitOf(s, 'users'); if (l === Infinity) return l; return l + (db.prepare('SELECT extra FROM store_seat_grants WHERE store_id=?').get(s.id)?.extra ?? 0); }
function assertSeat(engine, storeId, principalId = 'convite') {
  const db = engine.db; const s = db.prepare('SELECT * FROM stores WHERE id=?').get(storeId); if (!s) return; const lim = seatLimit(db, s); const used = seatsUsed(db, s.id);
  if (used + 1 > lim) { audit(db, { actor: principalId, orgId: s.org_id, action: 'quota.users', resource: s.id, decision: 'deny', reason: `limite ${lim}`, now: engine.now() }); throw Object.assign(new Error('QUOTA_EXCEEDED'), { code: 'QUOTA_EXCEEDED', detail: { quota: 'users', limit: lim, used, plan: s.plan } }); }
}
export function acceptInvite(engine, { token, userId, password }) {
  const db = engine.db; const now = engine.now();
  if (typeof token !== 'string' || token.length < 32 || token.length > 100) throw bad('NOT_FOUND');
  if (typeof userId !== 'string' || !/^[a-z0-9][a-z0-9._-]{2,39}$/.test(userId)) throw bad('BAD_REQUEST', 'usuario');
  if (!PW(password)) throw bad('BAD_REQUEST', 'senha: minimo 10 caracteres com maiuscula, minuscula, numero e simbolo');
  let out;
  db.exec('BEGIN IMMEDIATE');
  try {
    const i = db.prepare('SELECT * FROM staff_invites WHERE token_hash=?').get(sha(token));
    if (!i || i.status !== 'pending' || i.expires_ms <= now) { db.exec('ROLLBACK'); throw bad('NOT_FOUND', 'convite invalido, usado ou expirado'); }
    if (db.prepare('SELECT 1 FROM users WHERE id=?').get(userId)) { db.exec('ROLLBACK'); throw bad('CONFLICT', 'usuario ja existe'); }
    try { for (const sid of JSON.parse(i.store_ids)) assertSeat(engine, sid); } catch (e) { db.exec('ROLLBACK'); throw e; }
    const u = createUser(db, { id: userId, orgId: i.org_id, kind: 'human', roles: ['staff'], projects: [], password });
    for (const sid of JSON.parse(i.store_ids)) db.prepare("INSERT OR REPLACE INTO store_members(store_id,user_id,profile,status,added_by,at) VALUES (?,?,?,'active',?,?)").run(sid, userId, i.profile, i.created_by, nowIso());
    db.prepare("UPDATE staff_invites SET status='accepted', accepted_by=?, accepted_ms=? WHERE id=?").run(userId, now, i.id);
    db.exec('COMMIT'); out = { userId, orgId: i.org_id, totpSecret: u.totpSecret, storeIds: JSON.parse(i.store_ids), profile: i.profile };
    audit(db, { actor: userId, orgId: i.org_id, action: 'tenancy.invite.accept', resource: i.id, decision: 'allow', now });
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* ja encerrada */ } throw e; }
  return out;
}

// ---------------- membros: listar, mudar perfil, suspender, reativar, revogar ----------------
export function listMembers(engine, principal, storeId) {
  const s = requireStorePerm(engine, principal, storeId, 'staff.manage');
  return engine.db.prepare('SELECT m.user_id userId, m.profile, m.status, m.at, u.disabled FROM store_members m JOIN users u ON u.id=m.user_id WHERE m.store_id=? ORDER BY m.at').all(s.id).map((r) => ({ ...r, userDisabled: Boolean(r.disabled), disabled: undefined }));
}
export function setMember(engine, principal, storeId, userId, { status, profile }) {
  const s = requireStorePerm(engine, principal, storeId, 'staff.manage'); const db = engine.db;
  const m = db.prepare('SELECT * FROM store_members WHERE store_id=? AND user_id=?').get(s.id, String(userId)); if (!m) throw bad('NOT_FOUND');
  if (m.user_id === principal.id) throw forbid('SELF_CHANGE');
  if (status !== undefined && !['active', 'suspended', 'revoked'].includes(status)) throw bad('BAD_REQUEST', 'status');
  if (m.status === 'revoked') throw bad('CONFLICT', 'vinculo revogado: envie novo convite');
  if (status === 'active' && m.status !== 'active') assertSeat(engine, s.id, principal.id);
  if (profile !== undefined) { if (!BUILTIN_PROFILES[profile] && !db.prepare('SELECT 1 FROM store_profiles WHERE org_id=? AND id=?').get(s.org_id, profile)) throw bad('BAD_REQUEST', 'perfil'); if (profile === 'admin' && !principal.roles.includes('owner')) throw forbid('ONLY_OWNER_INVITES_ADMIN'); }
  db.prepare('UPDATE store_members SET status=COALESCE(?,status), profile=COALESCE(?,profile) WHERE store_id=? AND user_id=?').run(status ?? null, profile ?? null, s.id, m.user_id);
  if (status === 'revoked' && !db.prepare("SELECT 1 FROM store_members WHERE user_id=? AND status!='revoked'").get(m.user_id)) { const sess = db.prepare('SELECT id FROM auth_sessions WHERE user_id=? AND revoked_at IS NULL').all(m.user_id); for (const x of sess) revokeSession(db, x.id, principal.id, engine.now()); }
  audit(db, { actor: principal.id, orgId: s.org_id, action: `tenancy.member.${status ?? 'profile'}`, resource: `${s.id}/${m.user_id}`, decision: 'allow', reason: profile ?? null, now: engine.now() });
  return db.prepare('SELECT user_id userId, profile, status FROM store_members WHERE store_id=? AND user_id=?').get(s.id, m.user_id);
}
// Desativa/reativa a IDENTIDADE (todas as lojas). Reversivel; remocao definitiva = revokeUser (ledger).
export function setUserAccess(engine, principal, userId, { action }) {
  engine._assert(principal, 'user.revoke', { orgId: principal.orgId });
  const db = engine.db; const u = db.prepare('SELECT * FROM users WHERE id=? AND org_id=?').get(String(userId), principal.orgId); if (!u || !u.roles.includes('staff')) throw bad('NOT_FOUND');
  if (!['suspend', 'reactivate', 'remove'].includes(action)) throw bad('BAD_REQUEST', 'action');
  if (action === 'remove') { revokeUser(db, u.id, principal.id, engine.now()); db.prepare("UPDATE store_members SET status='revoked' WHERE user_id=?").run(u.id); }
  else if (action === 'suspend') { db.prepare('UPDATE users SET disabled=1 WHERE id=?').run(u.id); for (const x of db.prepare('SELECT id FROM auth_sessions WHERE user_id=? AND revoked_at IS NULL').all(u.id)) revokeSession(db, x.id, principal.id, engine.now()); }
  else { if (db.prepare('SELECT 1 FROM store_members WHERE user_id=?').get(u.id) && !db.prepare("SELECT 1 FROM store_members WHERE user_id=? AND status!='revoked'").get(u.id)) throw bad('CONFLICT', 'sem vinculo ativo'); db.prepare('UPDATE users SET disabled=0 WHERE id=?').run(u.id); }
  audit(db, { actor: principal.id, orgId: principal.orgId, action: `tenancy.user.${action}`, resource: u.id, decision: 'allow', now: engine.now() });
  return { userId: u.id, action };
}
export function listOrgUsers(engine, principal) {
  engine._assert(principal, 'org.update', { orgId: principal.orgId });
  const db = engine.db;
  return db.prepare('SELECT id,kind,roles,disabled,created_at FROM users WHERE org_id=? ORDER BY created_at').all(principal.orgId).map((u) => ({ id: u.id, kind: u.kind, roles: JSON.parse(u.roles), disabled: Boolean(u.disabled), createdAt: u.created_at, stores: db.prepare("SELECT store_id storeId, profile, status FROM store_members WHERE user_id=?").all(u.id) }));
}

// ---------------- loja: edicao, configuracao independente, onboarding ----------------
export const DOC = (d) => { const v = String(d).replace(/\D/g, ''); if (v.length === 11) { if (/^(\d)\1+$/.test(v)) return false; const c = (n) => { let s = 0; for (let i = 0; i < n; i += 1) s += Number(v[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; }; return c(9) === Number(v[9]) && c(10) === Number(v[10]); } if (v.length === 14) { if (/^(\d)\1+$/.test(v)) return false; const c = (n) => { let s = 0; let w = n - 7; for (let i = 0; i < n; i += 1) { s += Number(v[i]) * w; w = w === 2 ? 9 : w - 1; } const r = s % 11; return r < 2 ? 0 : 11 - r; }; return c(12) === Number(v[12]) && c(13) === Number(v[13]); } return false; };
const str = (v, max, f, { opt = false } = {}) => { if (v === undefined || v === '' || v === null) { if (opt) return ''; throw bad('BAD_REQUEST', f); } if (typeof v !== 'string' || v.length > max) throw bad('BAD_REQUEST', f); return v.trim(); };
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;
const HEX = /^#[0-9a-fA-F]{6}$/;
const url = (v, f) => { const s = str(v, 200, f, { opt: true }); if (s && !/^https:\/\/[^\s]+$/.test(s)) throw bad('BAD_REQUEST', f); return s; };

export function updateStore(engine, principal, storeId, { name }) {
  const s = requireStorePerm(engine, principal, storeId, 'store.configure'); const nm = str(name, 80, 'name');
  try { engine.db.prepare('UPDATE stores SET name=? WHERE id=?').run(nm, s.id); } catch { throw bad('CONFLICT', 'nome ja usado na organizacao'); }
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'tenancy.store.rename', resource: s.id, decision: 'allow', now: engine.now() });
  return { id: s.id, name: nm };
}
export function getSettings(engine, principal, storeId) {
  const s = loadStore(engine, principal, storeId, 'commerce.read', 'settings');
  const r = engine.db.prepare('SELECT * FROM store_settings WHERE store_id=?').get(s.id);
  return { storeId: s.id, version: r?.version ?? 0, data: r ? JSON.parse(r.data) : {}, updatedAt: r?.updated_at ?? null };
}
export function putSettings(engine, principal, storeId, { data, ifVersion }) {
  const s = loadStore(engine, principal, storeId, 'commerce.write', 'settings'); const db = engine.db;
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw bad('BAD_REQUEST', 'data');
  const d = {};
  if ('legalName' in data) d.legalName = str(data.legalName, 120, 'legalName', { opt: true });
  if ('document' in data) { const x = str(data.document, 20, 'document', { opt: true }); if (x && !DOC(x)) throw bad('BAD_REQUEST', 'CPF/CNPJ invalido'); d.document = x.replace(/\D/g, ''); }
  if ('email' in data) { d.email = str(data.email, 254, 'email', { opt: true }); if (d.email && !EMAIL.test(d.email)) throw bad('BAD_REQUEST', 'email'); }
  if ('phone' in data) { d.phone = str(data.phone, 20, 'phone', { opt: true }); if (d.phone && !/^[+\d\s()-]{8,20}$/.test(d.phone)) throw bad('BAD_REQUEST', 'phone'); }
  if ('timezone' in data) { d.timezone = str(data.timezone, 40, 'timezone'); if (!/^[A-Za-z_]+\/[A-Za-z_]+$/.test(d.timezone)) throw bad('BAD_REQUEST', 'timezone'); }
  if ('locale' in data) { d.locale = str(data.locale, 10, 'locale'); if (!/^[a-z]{2}-[A-Z]{2}$/.test(d.locale)) throw bad('BAD_REQUEST', 'locale'); }
  if ('slogan' in data) d.slogan = str(data.slogan, 120, 'slogan', { opt: true });
  if ('primaryColor' in data) { d.primaryColor = str(data.primaryColor, 7, 'primaryColor'); if (!HEX.test(d.primaryColor)) throw bad('BAD_REQUEST', 'primaryColor'); }
  for (const k of ['website', 'instagram']) if (k in data) d[k] = url(data[k], k);
  if ('address' in data) { const a = data.address ?? {}; d.address = { street: str(a.street, 120, 'street', { opt: true }), number: str(a.number, 10, 'number', { opt: true }), city: str(a.city, 80, 'city', { opt: true }), state: str(a.state, 2, 'state', { opt: true }).toUpperCase(), zip: str(a.zip, 9, 'zip', { opt: true }) }; if (d.address.zip && !/^\d{5}-?\d{3}$/.test(d.address.zip)) throw bad('BAD_REQUEST', 'zip'); }
  if (!Object.keys(d).length) throw bad('BAD_REQUEST', 'nenhum campo valido');
  db.exec('BEGIN IMMEDIATE');
  try {
    const cur = db.prepare('SELECT * FROM store_settings WHERE store_id=?').get(s.id); const ver = cur?.version ?? 0;
    if (ifVersion !== undefined && ifVersion !== ver) { db.exec('ROLLBACK'); throw bad('CONFLICT', `versao desatualizada (atual ${ver})`); }
    const merged = { ...(cur ? JSON.parse(cur.data) : {}), ...d };
    db.prepare('INSERT INTO store_settings(store_id,data,version,updated_at,updated_by) VALUES (?,?,?,?,?) ON CONFLICT(store_id) DO UPDATE SET data=excluded.data, version=excluded.version, updated_at=excluded.updated_at, updated_by=excluded.updated_by').run(s.id, JSON.stringify(merged), ver + 1, nowIso(), principal.id);
    db.exec('COMMIT');
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* ja encerrada */ } throw e; }
  audit(db, { actor: principal.id, orgId: s.org_id, action: 'tenancy.settings.put', resource: s.id, decision: 'allow', reason: Object.keys(d).join(','), now: engine.now() });
  return getSettings(engine, principal, s.id);
}

export const ONBOARDING_STEPS = ['profile', 'presence', 'billing', 'business', 'identity', 'theme', 'confirm']; // 1-5 conforme manual; 6-7 PROPOSTA propria (nao verificados na candidata)
const REVENUE = ['0-5k', '5k-20k', '20k-100k', '100k-500k', '500k+']; const BTYPE = ['physical', 'digital', 'dropshipping', 'services', 'mixed'];
const stepSchema = {
  profile: (b) => { const o = { fullName: str(b.fullName, 120, 'fullName'), email: str(b.email, 254, 'email'), phone: str(b.phone, 20, 'phone') }; if (!EMAIL.test(o.email)) throw bad('BAD_REQUEST', 'email'); if (!/^[+\d\s()-]{8,20}$/.test(o.phone)) throw bad('BAD_REQUEST', 'phone'); const d = str(b.document, 20, 'document', { opt: true }); if (d) { if (!DOC(d)) throw bad('BAD_REQUEST', 'CPF/CNPJ invalido'); o.document = d.replace(/\D/g, ''); } return o; },
  presence: (b) => ({ website: url(b.website, 'website'), instagram: url(b.instagram, 'instagram'), sellsOnline: Boolean(b.sellsOnline) }),
  billing: (b) => { if (!REVENUE.includes(b.monthlyRevenue)) throw bad('BAD_REQUEST', 'monthlyRevenue'); return { monthlyRevenue: b.monthlyRevenue }; },
  business: (b) => { if (!BTYPE.includes(b.type)) throw bad('BAD_REQUEST', 'type'); return { type: b.type, category: str(b.category, 60, 'category') }; },
  identity: (b) => { const o = { storeName: str(b.storeName, 80, 'storeName'), primaryColor: str(b.primaryColor ?? '#2f6fed', 7, 'primaryColor'), slogan: str(b.slogan, 120, 'slogan', { opt: true }) }; if (!HEX.test(o.primaryColor)) throw bad('BAD_REQUEST', 'primaryColor'); return o; },
  theme: (b) => { if (typeof b.family !== 'string' || !(b.family in FAMILIES)) throw bad('BAD_REQUEST', 'family (use uma familia da biblioteca)'); if (!['light', 'dark', 'auto'].includes(b.mode ?? 'auto')) throw bad('BAD_REQUEST', 'mode'); return { family: b.family, mode: b.mode ?? 'auto' }; },
  confirm: (b) => { if (b.confirm !== true) throw bad('BAD_REQUEST', 'confirm'); return { confirm: true }; },
};
export function getOnboarding(engine, principal, storeId) {
  const s = loadStore(engine, principal, storeId, 'commerce.read', 'settings'); const r = engine.db.prepare('SELECT * FROM store_onboarding WHERE store_id=?').get(s.id);
  const data = r ? JSON.parse(r.data) : {}; const done = ONBOARDING_STEPS.filter((k) => k in data);
  return { storeId: s.id, steps: ONBOARDING_STEPS, done, next: ONBOARDING_STEPS.find((k) => !(k in data)) ?? null, status: r?.status ?? 'in_progress', published: false, data };
}
export function saveOnboardingStep(engine, principal, storeId, step, body) {
  const s = loadStore(engine, principal, storeId, 'commerce.write', 'settings'); const db = engine.db;
  const idx = ONBOARDING_STEPS.indexOf(step); if (idx < 0) throw bad('BAD_REQUEST', 'etapa');
  const cur = db.prepare('SELECT * FROM store_onboarding WHERE store_id=?').get(s.id); const data = cur ? JSON.parse(cur.data) : {};
  if (cur?.status === 'provisioned') throw bad('CONFLICT', 'onboarding ja concluido');
  for (const prev of ONBOARDING_STEPS.slice(0, idx)) if (!(prev in data)) throw bad('CONFLICT', `conclua antes a etapa ${prev}`);
  const val = stepSchema[step](body ?? {});
  if (step !== 'confirm') data[step] = val;
  else { // confirmacao: provisionamento PRIVADO (nao publica, nao ativa integracao, nao cobra)
    if (data.identity && data.identity.storeName !== s.name) { try { db.prepare('UPDATE stores SET name=? WHERE id=?').run(data.identity.storeName, s.id); } catch { throw bad('CONFLICT', 'nome da loja ja usado na organizacao'); } }
    data.confirm = { confirmedAt: nowIso(), by: principal.id };
    const cs = db.prepare('SELECT * FROM store_settings WHERE store_id=?').get(s.id); const merged = { ...(cs ? JSON.parse(cs.data) : {}), email: data.profile.email, phone: data.profile.phone, ...(data.profile.document ? { document: data.profile.document } : {}), primaryColor: data.identity.primaryColor, slogan: data.identity.slogan, website: data.presence.website, instagram: data.presence.instagram, timezone: 'America/Sao_Paulo', locale: 'pt-BR' };
    db.prepare('INSERT INTO store_settings(store_id,data,version,updated_at,updated_by) VALUES (?,?,?,?,?) ON CONFLICT(store_id) DO UPDATE SET data=excluded.data, version=store_settings.version+1, updated_at=excluded.updated_at, updated_by=excluded.updated_by').run(s.id, JSON.stringify(merged), 1, nowIso(), principal.id);
  }
  db.prepare("INSERT INTO store_onboarding(store_id,data,status,updated_at) VALUES (?,?,?,?) ON CONFLICT(store_id) DO UPDATE SET data=excluded.data, status=excluded.status, updated_at=excluded.updated_at").run(s.id, JSON.stringify(data), step === 'confirm' ? 'provisioned' : 'in_progress', nowIso());
  audit(db, { actor: principal.id, orgId: s.org_id, action: `tenancy.onboarding.${step}`, resource: s.id, decision: 'allow', now: engine.now() });
  return getOnboarding(engine, principal, s.id);
}

// Administracao Master da operadora (ADM-01..17) — ESTRUTURA INICIAL do bloco 02.
// Especificacao propria (o Master original nao foi observado). Somente organizacao do tipo "operator" acessa; lojista nunca.
// Nunca expõe senha, token ou chave. Mutacoes: motivo obrigatorio, MFA (critical) e auditoria.
import crypto from 'node:crypto';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { createUser, revokeSession } from './identity.js';
import { isOperator, orgProfile } from './tenancy.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const forbid = (reason) => Object.assign(new Error(`forbidden:${reason}`), { code: 'FORBIDDEN', reason });

// Registro das 17 centrais: estado HONESTO por central (nada marcado como pronto sem implementacao).
export const ADM_SECTIONS = Object.freeze([
  ['ADM-01', 'Dashboard Master', 'PARCIAL', 'indicadores de contas e lojas por situacao (sem GMV/receita/inadimplencia: dependem do ledger da operadora)'],
  ['ADM-02', 'Lojistas', 'PARCIAL', 'lista, ficha, criacao, bloqueio/reativacao com motivo e auditoria; sem encerramento'],
  ['ADM-03', 'Multiloja', 'PARCIAL', 'catalogo global de lojas, limite por organizacao, bloqueio/desbloqueio; sem transferencia/encerramento'],
  ['ADM-04', 'Usuarios e permissoes', 'PARCIAL', 'equipe de lojistas por organizacao e equipe interna; papeis Master basicos (owner/member/viewer)'],
  ['ADM-05', 'Planos e limites', 'IMPLEMENTADO', 'catalogo de planos, precos versionados so apos decisao do proprietario, simulacao e troca de plano com motivo (nao homologado)'],
  ['ADM-06', 'Financeiro da operadora', 'IMPLEMENTADO', 'faturas/MRR/GMV SIMULADOS; sem cobranca real; comissoes pendentes de decisao (nao homologado)'],
  ['ADM-07', 'Inadimplencia e ciclo de vida', 'IMPLEMENTADO', 'dunning idempotente, carencia, suspensao e reativacao preservando dados (nao homologado)'],
  ['ADM-08', 'Biblioteca de temas', 'PARCIAL', 'familias e versoes existem no Commerce Studio; administracao global pendente'],
  ['ADM-09', 'Biblioteca de checkout', 'IMPLEMENTADO', 'biblioteca versionada publicada pelo Master; lojista aplica como rascunho conforme plano (nao homologado)'],
  ['ADM-10', 'Integracoes e gateways', 'PARCIAL', 'Integration Center existe (catalogo, nada conectado); visao Master pendente'],
  ['ADM-11', 'Aplicativos', 'PARCIAL', '15 apps com ciclo de vida por loja; revisao de seguranca global pendente'],
  ['ADM-12', 'Suporte', 'IMPLEMENTADO', 'fila de chamados com notas internas; acesso excepcional a loja e SLA pendentes (nao homologado)'],
  ['ADM-13', 'Comunicacao', 'IMPLEMENTADO', 'avisos da operadora registrados como queued_simulated; nenhum envio real (nao homologado)'],
  ['ADM-14', 'IA', 'IMPLEMENTADO', 'chave geral, ferramentas desligaveis e teto de creditos; inferencia real BLOQUEADA (BLK-01)'],
  ['ADM-15', 'Infraestrutura', 'PARCIAL', 'dominios/DNS/SSL SIMULADOS e visao de recursos; infraestrutura real bloqueada'],
  ['ADM-16', 'Seguranca e auditoria', 'PARCIAL', 'pesquisa de auditoria por ator/alvo/acao/resultado/data; exportacao restrita pendente'],
  ['ADM-17', 'Privacidade e configuracoes', 'IMPLEMENTADO', 'solicitacoes de exportacao/apagamento de titulares e configuracoes (nao homologado)'],
].map(([id, name, status, note]) => ({ id, name, status, note })));

function gate(engine, principal, action, { critical = false } = {}) {
  if (!isOperator(engine.db, principal.orgId)) { audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: `master.${action}`, decision: 'deny', reason: 'NOT_OPERATOR', now: engine.now() }); throw forbid('NOT_OPERATOR'); }
  engine._assert(principal, action, { orgId: principal.orgId, critical });
}
const reasonOf = (r) => { if (typeof r !== 'string' || r.trim().length < 5 || r.length > 300) throw bad('BAD_REQUEST', 'motivo obrigatorio (5 a 300 caracteres)'); return r.trim(); };

export function registerOperatorOrg(db, { id, name, createdBy = 'cli' }) {
  if (typeof id !== 'string' || !/^[\w-]{2,40}$/.test(id)) throw bad('BAD_REQUEST', 'id');
  db.prepare('INSERT OR IGNORE INTO orgs(id,name,created_by,created_at) VALUES (?,?,?,?)').run(id, String(name).slice(0, 80), createdBy, nowIso());
  db.prepare("INSERT INTO org_profile(org_id,kind,status,strict,store_limit,updated_at,updated_by) VALUES (?,?,?,?,?,?,?) ON CONFLICT(org_id) DO UPDATE SET kind='operator'").run(id, 'operator', 'active', 1, 1000, nowIso(), createdBy);
}
// Provisionamento SEGURO da organizacao operadora (so via CLI local no host): cria org operadora + titular com senha temporaria e TOTP
// exibidos uma unica vez (nunca gravados em log/auditoria). Recusa se ja existir operadora com titular, salvo `allowAdditional`.
export function provisionOperator(db, { id, name, ownerId, allowAdditional = false }) {
  if (!/^[a-z0-9][a-z0-9-]{1,38}$/.test(String(id))) throw bad('BAD_REQUEST', 'id');
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(String(ownerId))) throw bad('BAD_REQUEST', 'ownerId');
  if (!allowAdditional && db.prepare("SELECT 1 FROM org_profile p JOIN users u ON u.org_id=p.org_id WHERE p.kind='operator' LIMIT 1").get()) throw bad('CONFLICT', 'ja existe organizacao operadora com titular');
  if (db.prepare('SELECT 1 FROM users WHERE id=?').get(ownerId)) throw bad('CONFLICT', 'usuario ja existe');
  const password = `Op!${crypto.randomBytes(10).toString('base64url')}7z`;
  db.exec('BEGIN IMMEDIATE');
  try {
    registerOperatorOrg(db, { id, name: name ?? id, createdBy: 'cli-provision' });
    const u = createUser(db, { id: ownerId, orgId: id, kind: 'human', roles: ['owner'], projects: '*', password });
    db.exec('COMMIT');
    audit(db, { actor: 'cli-provision', orgId: id, action: 'master.operator.provision', resource: id, decision: 'allow', now: Date.now() });
    return { orgId: id, ownerId, temporaryPassword: password, totpSecret: u.totpSecret };
  } catch (e) { try { db.exec('ROLLBACK'); } catch { /* ok */ } throw e; }
}
export const sections = (engine, principal) => { gate(engine, principal, 'master.read'); return ADM_SECTIONS; };

export function overview(engine, principal) {
  gate(engine, principal, 'master.read'); const db = engine.db; const n = (q, ...a) => db.prepare(q).get(...a).c;
  return {
    orgs: { total: n("SELECT COUNT(*) c FROM org_profile WHERE kind='merchant'"), suspended: n("SELECT COUNT(*) c FROM org_profile WHERE kind='merchant' AND status='suspended'") },
    stores: { total: n('SELECT COUNT(*) c FROM stores s JOIN org_profile o ON o.org_id=s.org_id WHERE o.kind=\'merchant\''), blocked: n("SELECT COUNT(*) c FROM store_state WHERE status='blocked'"), provisioned: n("SELECT COUNT(*) c FROM store_onboarding WHERE status='provisioned'") },
    staff: { total: n("SELECT COUNT(*) c FROM users WHERE roles LIKE '%staff%'"), pendingInvites: n("SELECT COUNT(*) c FROM staff_invites WHERE status='pending' AND expires_ms>?", engine.now()) },
    // GMV e receita da operadora sao dominios SEPARADOS (nao calculados aqui; ADM-06 pendente). Sem dados pessoais.
    financial: { gmvCents: null, operatorRevenueCents: null, note: 'ADM-06 pendente: dominios financeiros separados' },
    at: nowIso(),
  };
}
export function listOrgs(engine, principal, { q = '' } = {}) {
  gate(engine, principal, 'master.read'); const db = engine.db; const needle = String(q).toLowerCase().slice(0, 60);
  return db.prepare("SELECT o.id, o.name, p.status, p.strict, p.store_limit, p.reason FROM orgs o JOIN org_profile p ON p.org_id=o.id WHERE p.kind='merchant' ORDER BY o.created_at").all()
    .filter((o) => !needle || o.id.toLowerCase().includes(needle) || o.name.toLowerCase().includes(needle))
    .map((o) => ({ id: o.id, name: o.name, status: o.status, strict: Boolean(o.strict), storeLimit: o.store_limit, reason: o.reason, stores: db.prepare('SELECT COUNT(*) c FROM stores WHERE org_id=?').get(o.id).c, users: db.prepare('SELECT COUNT(*) c FROM users WHERE org_id=?').get(o.id).c }));
}
// Cria organizacao de lojista + titular. A senha provisoria e o segredo TOTP aparecem UMA vez na resposta.
export function createOrg(engine, principal, { id, name, ownerId, storeLimit = 10 }) {
  gate(engine, principal, 'master.admin', { critical: true }); const db = engine.db;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,38}$/.test(id)) throw bad('BAD_REQUEST', 'id');
  if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('BAD_REQUEST', 'name');
  if (typeof ownerId !== 'string' || !/^[a-z0-9][a-z0-9._-]{2,39}$/.test(ownerId)) throw bad('BAD_REQUEST', 'ownerId');
  if (!Number.isInteger(storeLimit) || storeLimit < 1 || storeLimit > 1000) throw bad('BAD_REQUEST', 'storeLimit');
  if (db.prepare('SELECT 1 FROM orgs WHERE id=?').get(id) || db.prepare('SELECT 1 FROM users WHERE id=?').get(ownerId)) throw bad('CONFLICT', 'organizacao ou usuario ja existe');
  const password = `Tc!${crypto.randomBytes(9).toString('base64url')}9a`; let u;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('INSERT INTO orgs(id,name,created_by,created_at) VALUES (?,?,?,?)').run(id, name.trim(), principal.id, nowIso());
    db.prepare("INSERT INTO org_profile(org_id,kind,status,strict,store_limit,updated_at,updated_by) VALUES (?,'merchant','active',1,?,?,?)").run(id, storeLimit, nowIso(), principal.id);
    u = createUser(db, { id: ownerId, orgId: id, kind: 'human', roles: ['owner'], projects: '*', password });
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'master.org.create', resource: id, decision: 'allow', now: engine.now() });
  return { id, name: name.trim(), storeLimit, owner: { id: ownerId, temporaryPassword: password, totpSecret: u.totpSecret } };
}
export function setOrgStatus(engine, principal, orgId, { status, reason }) {
  gate(engine, principal, 'master.admin', { critical: true }); const db = engine.db;
  if (!['active', 'suspended'].includes(status)) throw bad('BAD_REQUEST', 'status'); const why = reasonOf(reason);
  const p = db.prepare("SELECT * FROM org_profile WHERE org_id=? AND kind='merchant'").get(String(orgId)); if (!p) throw bad('NOT_FOUND');
  db.prepare('UPDATE org_profile SET status=?, reason=?, updated_at=?, updated_by=? WHERE org_id=?').run(status, why, nowIso(), principal.id, p.org_id);
  if (status === 'suspended') for (const x of db.prepare('SELECT s.id FROM auth_sessions s JOIN users u ON u.id=s.user_id WHERE u.org_id=? AND s.revoked_at IS NULL').all(p.org_id)) revokeSession(db, x.id, principal.id, engine.now());
  audit(db, { actor: principal.id, orgId: principal.orgId, action: `master.org.${status}`, resource: p.org_id, decision: 'allow', reason: why, now: engine.now() });
  return { id: p.org_id, status, reason: why };
}
export function setOrgLimit(engine, principal, orgId, { storeLimit }) {
  gate(engine, principal, 'master.admin', { critical: true });
  if (!Number.isInteger(storeLimit) || storeLimit < 1 || storeLimit > 1000) throw bad('BAD_REQUEST', 'storeLimit');
  const r = engine.db.prepare("UPDATE org_profile SET store_limit=?, updated_at=?, updated_by=? WHERE org_id=? AND kind='merchant'").run(storeLimit, nowIso(), principal.id, String(orgId)); if (!r.changes) throw bad('NOT_FOUND');
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'master.org.limit', resource: String(orgId), decision: 'allow', reason: String(storeLimit), now: engine.now() });
  return { id: orgId, storeLimit };
}
export function listAllStores(engine, principal, { orgId = '', status = '' } = {}) {
  gate(engine, principal, 'master.read'); const db = engine.db;
  return db.prepare("SELECT s.id, s.org_id, s.name, s.environment, s.plan, s.created_at, COALESCE(t.status,'active') state, t.reason, COALESCE(o.status,'provisioning') onboarding FROM stores s JOIN org_profile p ON p.org_id=s.org_id AND p.kind='merchant' LEFT JOIN store_state t ON t.store_id=s.id LEFT JOIN store_onboarding o ON o.store_id=s.id ORDER BY s.created_at DESC").all()
    .filter((s) => (!orgId || s.org_id === orgId) && (!status || s.state === status))
    .map((s) => ({ id: s.id, orgId: s.org_id, name: s.name, environment: s.environment, plan: s.plan, state: s.state, reason: s.reason ?? '', onboarding: s.onboarding === 'provisioning' ? 'in_progress' : s.onboarding, createdAt: s.created_at }));
}
export function setStoreState(engine, principal, storeId, { status, reason }) {
  gate(engine, principal, 'master.admin', { critical: true }); const db = engine.db;
  if (!['active', 'blocked'].includes(status)) throw bad('BAD_REQUEST', 'status'); const why = reasonOf(reason);
  const s = db.prepare("SELECT s.* FROM stores s JOIN org_profile p ON p.org_id=s.org_id AND p.kind='merchant' WHERE s.id=?").get(String(storeId)); if (!s) throw bad('NOT_FOUND');
  db.prepare('INSERT INTO store_state(store_id,status,reason,by,at) VALUES (?,?,?,?,?) ON CONFLICT(store_id) DO UPDATE SET status=excluded.status, reason=excluded.reason, by=excluded.by, at=excluded.at').run(s.id, status, why, principal.id, nowIso());
  audit(db, { actor: principal.id, orgId: principal.orgId, action: `master.store.${status}`, resource: s.id, decision: 'allow', reason: why, now: engine.now() }); // bloqueio de UMA loja nao toca as demais nem apaga dados
  return { id: s.id, status, reason: why };
}
export function listStaffGlobal(engine, principal) {
  gate(engine, principal, 'master.read'); const db = engine.db;
  return db.prepare("SELECT id, org_id, roles, disabled FROM users WHERE roles LIKE '%staff%' ORDER BY org_id, id").all().map((u) => ({ id: u.id, orgId: u.org_id, disabled: Boolean(u.disabled), memberships: db.prepare('SELECT store_id storeId, profile, status FROM store_members WHERE user_id=?').all(u.id) })); // sem hash/segredo
}
// ADM-16: busca por ator, alvo, acao, resultado e data; sem segredos (a auditoria nunca grava valores sensiveis).
export function searchAudit(engine, principal, { orgId = '', actor = '', action = '', decision = '', from = '', to = '', limit = 100 } = {}) {
  gate(engine, principal, 'master.read');
  const rows = engine.db.prepare('SELECT * FROM audit_events ORDER BY rowid DESC LIMIT 5000').all();
  const lim = Math.min(Math.max(parseInt(limit, 10) || 100, 1), 500);
  return rows.filter((r) => (!orgId || r.org_id === orgId) && (!actor || r.actor === actor) && (!action || String(r.action).startsWith(action)) && (!decision || r.decision === decision) && (!from || r.at >= from) && (!to || r.at <= to)).slice(0, lim);
}

// Credential Engine (TDC-CAP-04-05): cofre de credenciais por organizacao.
// - Valor SOMENTE cifrado (AES-256-GCM, IV aleatorio, AAD = org:nome:versao). Chave-mestra so em memoria (TDC_VAULT_KEY, base64 de 32 bytes).
// - Nenhuma rota devolve o valor; a API mostra metadados. O valor sai apenas por useCredential(), chamada interna do servidor.
// - Sem chave-mestra configurada o cofre recusa gravar (nao gera chave sozinho, nao grava em claro).
import crypto from 'node:crypto';
import { nowIso } from './db.js';
import { audit } from './audit.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const NAME = /^[a-z][a-z0-9_.-]{1,59}$/;

export function parseVaultKey(b64) {
  const k = typeof b64 === 'string' ? Buffer.from(b64, 'base64') : null;
  if (!k || k.length !== 32) throw bad('VAULT_NOT_CONFIGURED', 'chave-mestra do cofre ausente ou invalida (32 bytes em base64)');
  return k;
}
const keyOf = (engine) => parseVaultKey(engine.vaultKey);
export const vaultConfigured = (engine) => { try { keyOf(engine); return true; } catch { return false; } };

function seal(key, aad, plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv); c.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), ct: ct.toString('base64') };
}
function open(key, aad, row) {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(row.iv, 'base64')); d.setAAD(Buffer.from(aad)); d.setAuthTag(Buffer.from(row.tag, 'base64'));
  return Buffer.concat([d.update(Buffer.from(row.ct, 'base64')), d.final()]).toString('utf8');
}
const aadOf = (orgId, name, version) => `${orgId}:${name}:${version}`;

export function putCredential(engine, principal, { name, value }) {
  engine._assert(principal, 'credential.write', { orgId: principal.orgId });
  if (typeof name !== 'string' || !NAME.test(name)) throw bad('BAD_REQUEST', 'name');
  if (typeof value !== 'string' || value.length < 8 || value.length > 4096) throw bad('BAD_REQUEST', 'value');
  const key = keyOf(engine); const db = engine.db;
  const last = db.prepare('SELECT MAX(version) v FROM credentials WHERE org_id=? AND name=?').get(principal.orgId, name).v ?? 0;
  const version = last + 1; const at = nowIso();
  const s = seal(key, aadOf(principal.orgId, name, version), value);
  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('UPDATE credentials SET revoked_at=? WHERE org_id=? AND name=? AND revoked_at IS NULL').run(at, principal.orgId, name); // rotacao: a anterior deixa de valer
    db.prepare('INSERT INTO credentials(org_id,name,version,iv,tag,ct,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(principal.orgId, name, version, s.iv, s.tag, s.ct, principal.id, at);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'credential.write', resource: `${name}@v${version}`, decision: 'allow', now: engine.now() }); // nunca o valor
  return { name, version, rotated: last > 0, createdAt: at };
}

export function listCredentials(engine, principal) {
  engine._assert(principal, 'credential.read', { orgId: principal.orgId });
  return engine.db.prepare('SELECT name, MAX(version) version, MAX(created_at) updated_at, SUM(revoked_at IS NULL) active FROM credentials WHERE org_id=? GROUP BY name ORDER BY name').all(principal.orgId)
    .map((r) => ({ name: r.name, version: r.version, updatedAt: r.updated_at, active: r.active > 0 }));
}

export function revokeCredential(engine, principal, name) {
  engine._assert(principal, 'credential.write', { orgId: principal.orgId });
  const r = engine.db.prepare('UPDATE credentials SET revoked_at=? WHERE org_id=? AND name=? AND revoked_at IS NULL').run(nowIso(), principal.orgId, String(name));
  if (!r.changes) throw bad('NOT_FOUND');
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'credential.revoke', resource: String(name), decision: 'allow', now: engine.now() });
  return { name, revoked: true };
}

// Uso INTERNO (servidor/worker). O valor nao volta por HTTP. Toda leitura e auditada.
export function useCredential(engine, orgId, name, purpose) {
  const row = engine.db.prepare('SELECT * FROM credentials WHERE org_id=? AND name=? AND revoked_at IS NULL ORDER BY version DESC LIMIT 1').get(orgId, name);
  if (!row) throw bad('CREDENTIAL_UNAVAILABLE', 'credencial ausente ou revogada');
  let value;
  try { value = open(keyOf(engine), aadOf(orgId, name, row.version), row); } catch (e) { if (e.code === 'VAULT_NOT_CONFIGURED') throw e; throw bad('CREDENTIAL_UNREADABLE', 'falha de integridade'); }
  audit(engine.db, { actor: 'system', orgId, action: 'credential.use', resource: `${name}@v${row.version}`, decision: 'allow', reason: String(purpose ?? '').slice(0, 60), now: engine.now() });
  return value;
}

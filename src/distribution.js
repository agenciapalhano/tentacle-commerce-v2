// Distribuicao PRIVADA para ambientes de teste (sandbox/testing/staging): empacota um commit do workspace num ZIP assinado, entregue por um link
// privado de uso limitado. Nao ha publicacao externa, loja, CDN nem URL publica: o download exige o token da distribuicao (mostrado UMA vez,
// guardado so como hash), expira, tem limite de downloads e pode ser revogado. O manifesto traz o hash de cada arquivo e uma assinatura HMAC.
// Exigencias de promocao: sandbox/testing -> commit candidato; staging -> commit homologado + MFA recente. Distribuir NAO promove ambiente.
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { ENVIRONMENTS } from './config.js';
import * as WS from './workspace.js';

const bad = (code, m, detail) => Object.assign(new Error(m ?? code), { code, detail: detail ?? { reason: m ?? code } });
export const DIST_LIMITS = Object.freeze({ maxTtlHours: 168, defaultTtlHours: 72, maxDownloads: 20, defaultDownloads: 5, files: 1500 });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const keyOf = (engine) => crypto.createHmac('sha256', String(engine.vaultKey ?? 'tdc-dist-local-key')).update('dist-sign-v1').digest();
export const sign = (engine, manifestJson) => crypto.createHmac('sha256', keyOf(engine)).update(manifestJson).digest('hex');
export function verifyManifest(engine, manifestJson, signature) { const a = Buffer.from(sign(engine, manifestJson), 'hex'); let b; try { b = Buffer.from(String(signature), 'hex'); } catch { return false; } return a.length === b.length && crypto.timingSafeEqual(a, b); }
const proj = (engine, principal, id) => { const p = engine.db.prepare('SELECT id,org_id,name FROM projects WHERE id=?').get(id); if (!p || p.org_id !== principal.orgId) throw bad('NOT_FOUND'); return p; };
const shape = (r) => ({ id: r.id, projectId: r.project_id, commit: r.commit_id, targetEnv: r.target_env, label: r.label, files: JSON.parse(r.manifest).files.length, expiresAt: r.expires_at, maxDownloads: r.max_downloads, downloads: r.downloads, revokedAt: r.revoked_at, createdBy: r.created_by, createdAt: r.created_at, state: r.revoked_at ? 'revoked' : new Date(r.expires_at) < new Date() ? 'expired' : r.downloads >= r.max_downloads ? 'exhausted' : 'active' });

export function createDistribution(engine, principal, projectId, { commit, targetEnv, label, ttlHours = DIST_LIMITS.defaultTtlHours, maxDownloads = DIST_LIMITS.defaultDownloads }) {
  const p = proj(engine, principal, projectId); const db = engine.db;
  if (!ENVIRONMENTS.includes(targetEnv)) throw bad('BAD_REQUEST', `ambiente de teste: ${ENVIRONMENTS.join(', ')}`);
  engine._assert(principal, 'dist.create', { orgId: p.org_id, critical: targetEnv === 'staging' });
  if (!Number.isInteger(ttlHours) || ttlHours < 1 || ttlHours > DIST_LIMITS.maxTtlHours) throw bad('BAD_REQUEST', `validade de 1 a ${DIST_LIMITS.maxTtlHours} horas`);
  if (!Number.isInteger(maxDownloads) || maxDownloads < 1 || maxDownloads > DIST_LIMITS.maxDownloads) throw bad('BAD_REQUEST', `downloads de 1 a ${DIST_LIMITS.maxDownloads}`);
  if (label !== undefined && (typeof label !== 'string' || !/^[\w.\- ]{1,40}$/.test(label))) throw bad('BAD_REQUEST', 'rótulo inválido');
  const c = WS.getCommit(engine, principal, p.id, commit); const v = WS.verifyCommit(engine, principal, p.id, c.id); if (!v.ok) throw bad('INTEGRITY', 'commit não passou na verificação de integridade');
  const need = targetEnv === 'staging' ? 'homologated' : 'candidate'; const rank = { candidate: 0, homologated: 1, official: 2 };
  const have = db.prepare('SELECT channel FROM version_labels WHERE project_id=? AND commit_id=?').all(p.id, c.id).map((x) => rank[x.channel]);
  if (!have.some((r) => r >= rank[need])) throw bad('VERSION_NOT_ELIGIBLE', `o commit precisa estar ${need === 'candidate' ? 'marcado como candidata' : 'homologado'} no Version Center para ser distribuído a ${targetEnv}`, { reason: `exige canal ${need}` });
  const snap = WS.listFiles(engine, principal, p.id, { commit: c.id }); if (snap.files.length > DIST_LIMITS.files) throw bad('LIMIT_EXCEEDED', 'arquivos demais');
  const manifest = JSON.stringify({ format: 'tdc-distribution/1', projectId: p.id, project: p.name, commit: c.id, treeHash: v.treeHash, targetEnv, label: label ?? c.id.slice(0, 12), createdAt: nowIso(), files: snap.files.map((f) => ({ path: f.path, sha256: f.sha256, size: f.size })) });
  const token = `tdcd_${crypto.randomBytes(24).toString('base64url')}`; const id = newId('dst');
  db.prepare('INSERT INTO distributions(id,org_id,project_id,commit_id,target_env,label,manifest,signature,token_hash,expires_at,max_downloads,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, p.org_id, p.id, c.id, targetEnv, label ?? c.id.slice(0, 12), manifest, sign(engine, manifest), sha(token), new Date(Date.now() + ttlHours * 3600_000).toISOString(), maxDownloads, principal.id, nowIso());
  audit(db, { actor: principal.id, orgId: p.org_id, action: 'dist.create', resource: `${p.id}@${c.id}->${targetEnv}`, decision: 'allow', now: engine.now() });
  return { ...shape(db.prepare('SELECT * FROM distributions WHERE id=?').get(id)), token, tokenNote: 'Guarde agora: o token não é mostrado novamente. Use no cabeçalho Authorization: Bearer.', downloadPath: `/api/dist/${id}/download` };
}
export function listDistributions(engine, principal, projectId) { engine._assert(principal, 'dist.read', { orgId: principal.orgId }); const p = proj(engine, principal, projectId); return engine.db.prepare('SELECT * FROM distributions WHERE project_id=? ORDER BY created_at DESC, rowid DESC').all(p.id).map(shape); }
export function events(engine, principal, id) { engine._assert(principal, 'dist.read', { orgId: principal.orgId }); const d = engine.db.prepare('SELECT * FROM distributions WHERE id=? AND org_id=?').get(id, principal.orgId); if (!d) throw bad('NOT_FOUND'); return engine.db.prepare('SELECT kind,ok,detail,at FROM distribution_events WHERE distribution_id=? ORDER BY at DESC, rowid DESC LIMIT 50').all(id); }
export function revoke(engine, principal, id) {
  engine._assert(principal, 'dist.create', { orgId: principal.orgId }); const d = engine.db.prepare('SELECT * FROM distributions WHERE id=? AND org_id=?').get(id, principal.orgId); if (!d) throw bad('NOT_FOUND');
  if (!d.revoked_at) { engine.db.prepare('UPDATE distributions SET revoked_at=? WHERE id=?').run(nowIso(), id); engine.db.prepare('INSERT INTO distribution_events(id,distribution_id,kind,ok,detail,at) VALUES (?,?,?,?,?,?)').run(newId('dev'), id, 'revoke', 1, principal.id, nowIso()); audit(engine.db, { actor: principal.id, orgId: d.org_id, action: 'dist.revoke', resource: id, decision: 'allow', now: engine.now() }); }
  return shape(engine.db.prepare('SELECT * FROM distributions WHERE id=?').get(id));
}

function crc(buf) { return zlib.crc32 ? zlib.crc32(buf) >>> 0 : (() => { let c, crcv = 0xffffffff; for (const b of buf) { c = (crcv ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcv = (crcv >>> 8) ^ c; } return (crcv ^ 0xffffffff) >>> 0; })(); }
export function zipStore(entries) { // entries: [{name, data:Buffer}] -> ZIP sem compressao (determinista)
  const parts = []; const central = []; let off = 0; const dt = { time: 0, date: (1 << 5) | 1 };
  for (const { name, data } of entries) {
    const nm = Buffer.from(name); const c = crc(data); const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8); lh.writeUInt16LE(dt.time, 10); lh.writeUInt16LE(dt.date, 12); lh.writeUInt32LE(c, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(nm.length, 26);
    parts.push(lh, nm, data); const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(0x031e, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8); ch.writeUInt16LE(0, 10); ch.writeUInt16LE(dt.time, 12); ch.writeUInt16LE(dt.date, 14); ch.writeUInt32LE(c, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(0o100644 << 16 >>> 0, 38); ch.writeUInt32LE(off, 42);
    central.push(ch, nm); off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central); const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(off, 16);
  return Buffer.concat([...parts, cd, end]);
}
// Download PRIVADO: autentica pelo token da distribuicao (nao pela sessao). Cada tentativa e registrada.
export function download(engine, id, token) {
  const db = engine.db; const d = typeof id === 'string' && /^dst_[0-9a-f]+$/.test(id) ? db.prepare('SELECT * FROM distributions WHERE id=?').get(id) : null; const ev = (ok, detail) => { if (d) db.prepare('INSERT INTO distribution_events(id,distribution_id,kind,ok,detail,at) VALUES (?,?,?,?,?,?)').run(newId('dev'), d.id, 'download', ok ? 1 : 0, detail, nowIso()); };
  if (!d || typeof token !== 'string') throw bad('NOT_FOUND');
  const a = Buffer.from(sha(token), 'hex'); const b = Buffer.from(d.token_hash, 'hex'); if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) { ev(false, 'token inválido'); throw bad('NOT_FOUND'); }
  if (d.revoked_at) { ev(false, 'revogada'); throw bad('GONE', 'distribuição revogada'); } if (new Date(d.expires_at) < new Date()) { ev(false, 'expirada'); throw bad('GONE', 'distribuição expirada'); }
  const claimed = db.prepare('UPDATE distributions SET downloads=downloads+1 WHERE id=? AND downloads<max_downloads RETURNING downloads').get(d.id); if (!claimed) { ev(false, 'limite de downloads'); throw bad('GONE', 'limite de downloads atingido'); }
  const man = JSON.parse(d.manifest); const entries = [];
  for (const f of man.files) { const r = db.prepare('SELECT content FROM ws_blobs WHERE sha256=?').get(f.sha256); if (!r || sha(Buffer.from(r.content)) !== f.sha256) { ev(false, 'integridade'); throw bad('INTEGRITY', 'arquivo corrompido no armazenamento'); } entries.push({ name: `files/${f.path}`, data: Buffer.from(r.content) }); }
  entries.push({ name: 'TDC-DISTRIBUTION.json', data: Buffer.from(JSON.stringify({ manifest: d.manifest, signature: d.signature, signatureAlg: 'HMAC-SHA256' })) });
  ev(true, `${man.files.length} arquivos`); audit(db, { actor: 'dist-token', orgId: d.org_id, action: 'dist.download', resource: d.id, decision: 'allow', now: engine.now() });
  return { filename: `${man.project.replace(/[^\w.-]+/g, '_')}-${man.commit.slice(0, 12)}.zip`, buffer: zipStore(entries), downloads: claimed.downloads };
}

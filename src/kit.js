// Utilidades compartilhadas do Bloco 3: erros tipados, ids, auditoria e o registro versionado (rec) por organizacao.
import { newId, nowIso, tx } from './db.js';
import { audit } from './audit.js';
import { redact } from './terminal.js';

export const bad = (code, m, detail) => Object.assign(new Error(m ?? code), { code, detail: detail ?? { reason: m ?? code } });
export const j = (x) => JSON.stringify(x); export const parse = (s, d = null) => { try { return JSON.parse(s); } catch { return d; } };
export const uniq = (a) => [...new Set(a)];
export const aud = (engine, principal, action, resource, decision = 'allow', reason = null) => audit(engine.db, { actor: principal.id, orgId: principal.orgId, action, resource, decision, reason, now: engine.now() });
export const KEY = /^[a-z][a-z0-9-]{1,47}$/;
export const need = (cond, code, msg, detail) => { if (!cond) throw bad(code, msg, detail); };
export const str = (v, name, { min = 1, max = 200 } = {}) => { need(typeof v === 'string' && v.trim().length >= min && v.length <= max, 'BAD_REQUEST', `${name} inválido`); return v.trim(); };
export const num = (v, name, { min = -Infinity, max = Infinity, int = false } = {}) => { need(typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max && (!int || Number.isInteger(v)), 'BAD_REQUEST', `${name} inválido`); return v; };
export const oneOf = (v, list, name) => { need(list.includes(v), 'BAD_REQUEST', `${name} deve ser um de: ${list.join(', ')}`); return v; };
export const safe = (v) => { try { return JSON.parse(redact(JSON.stringify(v))); } catch { return null; } }; // segredo em qualquer valor sai redigido

const shape = (r) => (r ? { id: r.id, kind: r.kind, key: r.key, status: r.status, ver: r.ver, ...parse(r.data, {}), createdBy: r.created_by, createdAt: r.created_at, updatedBy: r.updated_by, updatedAt: r.updated_at } : null);
const row = (engine, principal, kind, key) => engine.db.prepare('SELECT * FROM rec WHERE org_id=? AND kind=? AND key=?').get(principal.orgId, kind, key);
export const recGet = (engine, principal, kind, key) => shape(row(engine, principal, kind, key));
export const recMust = (engine, principal, kind, key) => { const r = recGet(engine, principal, kind, key); if (!r) throw bad('NOT_FOUND', `${kind} não encontrado`); return r; };
export function recList(engine, principal, kind, { status, limit = 500 } = {}) {
  const q = status ? engine.db.prepare('SELECT * FROM rec WHERE org_id=? AND kind=? AND status=? ORDER BY updated_at DESC LIMIT ?').all(principal.orgId, kind, status, limit) : engine.db.prepare('SELECT * FROM rec WHERE org_id=? AND kind=? ORDER BY updated_at DESC LIMIT ?').all(principal.orgId, kind, limit);
  return q.map(shape);
}
// Grava (cria ou nova versao). `data` vai redigido; o historico guarda cada versao. `expectVer` evita sobrescrita as cegas.
export function recPut(engine, principal, kind, key, data, { status, note = '', expectVer, auditAction } = {}) {
  const at = nowIso(); const clean = safe(data) ?? {};
  return tx(engine.db, () => {
    const cur = row(engine, principal, kind, key);
    if (cur && expectVer !== undefined && cur.ver !== expectVer) throw bad('REVISION_CONFLICT', 'A versão mudou; recarregue.', { reason: 'REVISION_CONFLICT', current: cur.ver });
    const st = status ?? cur?.status ?? 'active';
    if (cur) { const ver = cur.ver + 1; engine.db.prepare('UPDATE rec SET data=?, status=?, ver=?, updated_by=?, updated_at=? WHERE id=?').run(j(clean), st, ver, principal.id, at, cur.id); engine.db.prepare('INSERT INTO rec_ver(rec_id,ver,data,status,by,at,note) VALUES (?,?,?,?,?,?,?)').run(cur.id, ver, j(clean), st, principal.id, at, note); }
    else { const id = newId('rec'); engine.db.prepare('INSERT INTO rec(id,org_id,kind,key,data,status,ver,created_by,created_at,updated_by,updated_at) VALUES (?,?,?,?,?,?,1,?,?,?,?)').run(id, principal.orgId, kind, key, j(clean), st, principal.id, at, principal.id, at); engine.db.prepare('INSERT INTO rec_ver(rec_id,ver,data,status,by,at,note) VALUES (?,?,?,?,?,?,?)').run(id, 1, j(clean), st, principal.id, at, note); }
    aud(engine, principal, auditAction ?? `${kind}.${cur ? 'update' : 'create'}`, `${kind}:${key}`);
    return recGet(engine, principal, kind, key);
  });
}
export const recHistory = (engine, principal, kind, key) => { const r = row(engine, principal, kind, key); if (!r) throw bad('NOT_FOUND', `${kind} não encontrado`); return engine.db.prepare('SELECT ver,status,by,at,note,data FROM rec_ver WHERE rec_id=? ORDER BY ver DESC').all(r.id).map((v) => ({ ...v, data: parse(v.data, {}) })); };
export const recDelete = (engine, principal, kind, key) => { const r = row(engine, principal, kind, key); if (!r) throw bad('NOT_FOUND', `${kind} não encontrado`); engine.db.prepare('DELETE FROM rec WHERE id=?').run(r.id); aud(engine, principal, `${kind}.delete`, `${kind}:${key}`); return { deleted: true }; };
export const uidKey = (prefix) => `${prefix}-${newId('k').slice(2, 10)}`;

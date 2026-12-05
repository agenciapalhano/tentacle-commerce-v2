// Credenciais de portal de parceiros (comprador B2B / vendedor do marketplace): token opaco `<prefixo>_<id>.<segredo>`; so o hash (sha256) fica no banco, mostrado UMA vez ao emitir.
// Reemitir revoga o anterior. Comparacao em tempo constante. Nenhum segredo e registrado em auditoria ou log.
import crypto from 'node:crypto';
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
export function issueToken(db, table, prefix, id, nowIso) {
  const secret = crypto.randomBytes(24).toString('base64url'); const token = `${prefix}_${id}.${secret}`;
  db.prepare(`UPDATE ${table} SET token_hash=? ${table === 'mkp_sellers' ? ', token_at=?' : ''} WHERE id=?`).run(...(table === 'mkp_sellers' ? [sha(secret), nowIso, id] : [sha(secret), id])); return token;
}
export function verifyToken(db, table, prefix, header) {
  const m = /^Bearer\s+(\w+?)_([\w]+)\.([\w-]{20,80})$/.exec(String(header ?? '')); if (!m || m[1] !== prefix) return null;
  const r = db.prepare(`SELECT * FROM ${table} WHERE id=?`).get(m[2]); if (!r?.token_hash) return null;
  const a = Buffer.from(sha(m[3])); const b = Buffer.from(r.token_hash); return a.length === b.length && crypto.timingSafeEqual(a, b) ? r : null;
}

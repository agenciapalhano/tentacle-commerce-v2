// Q34 - arquivos enviados pela loja (imagens e documentos) com medicao e cota. Conteudo em base64, tipo conferido por assinatura binaria (sem SVG/HTML/executaveis),
// limite por arquivo e limite do plano. A leitura devolve base64 (sem servir HTML a partir da plataforma).
import crypto from 'node:crypto';
import { register } from './router.js';
import { S, rec, bad, txt, newId, nowIso, paging } from './kit.js';
import { assertStorageRoom, storageReport } from '../storage-core.js';
import { newId as _n } from '../db.js';

export const MAX_ASSET_BYTES = 2 * 1024 * 1024;
const SIG = { 'image/png': (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), 'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff, 'image/gif': (b) => /^GIF8[79]a/.test(b.subarray(0, 6).toString('latin1')), 'image/webp': (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP', 'application/pdf': (b) => b.subarray(0, 5).toString('latin1') === '%PDF-',
  'text/plain': (b) => !b.includes(0), 'text/csv': (b) => !b.includes(0) };
void _n;
register([
  ['GET', '/api/stores/:sid/storage', (c) => storageReport(c.engine.db, S(c, 'commerce.read', 'settings'))],
  ['POST', '/api/stores/:sid/assets', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const b = c.body ?? {}; const name = txt(b.name, 120, 'name'); if (!/^[\w][\w .()-]*\.[A-Za-z0-9]{2,5}$/.test(name) || name.includes('..')) throw bad('BAD_REQUEST', 'name (nome simples com extensao)');
    const mime = txt(b.mime, 40, 'mime'); if (!SIG[mime]) throw bad('BAD_REQUEST', `mime nao permitido (permitidos: ${Object.keys(SIG).join(', ')})`); if (typeof b.dataBase64 !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.dataBase64) || b.dataBase64.length > Math.ceil(MAX_ASSET_BYTES * 4 / 3) + 8) throw bad('BAD_REQUEST', 'dataBase64 invalido ou acima do limite por arquivo (2 MiB)');
    const buf = Buffer.from(b.dataBase64, 'base64'); if (!buf.length || buf.length > MAX_ASSET_BYTES) throw bad('BAD_REQUEST', 'tamanho do arquivo (1 byte a 2 MiB)'); if (!SIG[mime](buf)) throw bad('BAD_REQUEST', 'conteudo nao confere com o tipo declarado');
    if (db.prepare('SELECT 1 FROM store_assets WHERE store_id=? AND name=?').get(s.id, name)) throw bad('CONFLICT', 'ja existe um arquivo com este nome');
    assertStorageRoom(c.engine, c.principal, s, buf.length); const id = newId('ast'); db.prepare('INSERT INTO store_assets(id,store_id,name,mime,size,sha256,data,alt,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, s.id, name, mime, buf.length, crypto.createHash('sha256').update(buf).digest('hex'), buf, String(b.alt ?? '').slice(0, 200), c.principal.id, nowIso());
    rec(c, s, 'asset.upload', id, { size: buf.length }); return { id, name, mime, size: buf.length, storage: storageReport(db, s) }; }, { max: 3_200_000 }],
  ['GET', '/api/stores/:sid/assets', (c) => { const s = S(c, 'commerce.read', 'catalog'); const { limit, offset } = paging(c.q); return { items: c.engine.db.prepare('SELECT id, name, mime, size, sha256, alt, created_at createdAt FROM store_assets WHERE store_id=? ORDER BY created_at DESC, id LIMIT ? OFFSET ?').all(s.id, limit, offset), limit, offset }; }],
  ['GET', '/api/stores/:sid/assets/:id', (c) => { const s = S(c, 'commerce.read', 'catalog'); const r = c.engine.db.prepare('SELECT * FROM store_assets WHERE store_id=? AND id=?').get(s.id, String(c.params.id)); if (!r) throw bad('NOT_FOUND'); return { id: r.id, name: r.name, mime: r.mime, size: r.size, sha256: r.sha256, dataBase64: Buffer.from(r.data).toString('base64') }; }],
  ['DELETE', '/api/stores/:sid/assets/:id', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const r = db.prepare('SELECT id, size FROM store_assets WHERE store_id=? AND id=?').get(s.id, String(c.params.id)); if (!r) throw bad('NOT_FOUND'); if(db.prepare("SELECT 1 FROM product_media WHERE store_id=? AND url=? LIMIT 1").get(s.id,'asset:'+r.id))throw bad('CONFLICT','arquivo associado a produto');db.prepare('DELETE FROM store_assets WHERE store_id=? AND id=?').run(s.id,r.id); rec(c, s, 'asset.delete', r.id); return { __status: 200, body: { deleted: r.id, storage: storageReport(db, s) } }; }],
]);

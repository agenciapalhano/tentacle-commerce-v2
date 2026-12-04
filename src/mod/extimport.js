// NUV-003 - extensao propria (Chrome/Edge MV3, pasta /extension) para IMPORTACAO AUTORIZADA pelo proprietario da loja de origem.
// Garantias de desenho: so le a pagina aberta quando o usuario clica; sem rastreio/paginacao automatica; sem host_permissions amplas; so dados estruturados da propria pagina (JSON-LD Product);
// pareamento com consentimento registrado e token temporario exibido uma unica vez; o servidor valida tudo, grava em STAGING e o lojista revisa antes de criar produtos (rascunho, estoque 0).
import crypto from 'node:crypto';
import { register, registerPublic } from './router.js';
import { S, rec, bad, txt, int, newId, nowIso, json, paging } from './kit.js';
import { requireFeature } from '../featuregate.js';
import { createProduct } from '../commerce.js';

const sha = (v) => crypto.createHash('sha256').update(v).digest('hex'); const DAY_MS = 86_400_000;
const G = (c, s) => requireFeature(c.engine, c.principal, s, 'nuv.import_ext');
const plain = (v, max, f, o) => { const t = txt(v, max, f, o); return t.replace(/<[^>]*>/g, '').trim(); };
const cents = (v) => { if (Number.isInteger(v) && v >= 0 && v <= 100_000_000) return v; if (typeof v === 'string' && /^\d{1,7}([.,]\d{1,2})?$/.test(v.trim())) return Math.round(Number(v.trim().replace(',', '.')) * 100); throw bad('BAD_REQUEST', 'preco'); };
const https = (v, f) => { const u = txt(v, 500, f); if (!/^https:\/\/[^\s/]+\.[^\s/]+(\/[^\s]*)?$/.test(u)) throw bad('BAD_REQUEST', f); return u; };
const skuOf = (p) => { const base = String(p.sku ?? '').replace(/[^A-Za-z0-9._-]/g, '').slice(0, 30); return /^[A-Za-z0-9]/.test(base) ? base : `IMP-${sha(p.sourceUrl).slice(0, 10).toUpperCase()}`; };
export function cleanItem(raw) {
  if (!raw || typeof raw !== 'object') throw bad('BAD_REQUEST', 'item');
  const item = { sourceUrl: https(raw.sourceUrl, 'sourceUrl'), title: plain(raw.title, 160, 'title'), description: plain(raw.description ?? '', 4000, 'description', { empty: true }), priceCents: cents(raw.price ?? raw.priceCents), currency: /^[A-Z]{3}$/.test(raw.currency ?? 'BRL') ? (raw.currency ?? 'BRL') : (() => { throw bad('BAD_REQUEST', 'currency'); })(), sku: raw.sku == null ? '' : String(raw.sku), images: (Array.isArray(raw.images) ? raw.images.slice(0, 8) : []).map((u) => https(u, 'images')) };
  item.sku = skuOf(item); return item;
}
register([
  ['POST', '/api/stores/:sid/import/extension/pairings', (c) => { const s = S(c, 'commerce.write', 'catalog'); G(c, s); const b = c.body ?? {};
    if (b.ownerAuthorized !== true || b.termsAccepted !== true) throw bad('BAD_REQUEST', 'consentimento: confirme que voce e o titular/autorizado da loja de origem e que respeita os termos da plataforma de origem');
    const ttl = int(b.ttlMinutes ?? 60, 'ttlMinutes', { min: 5, max: 1440 }); const token = `ext_${crypto.randomBytes(24).toString('hex')}`; const id = newId('xpr'); const exp = c.engine.now() + ttl * 60_000;
    c.engine.db.prepare('INSERT INTO ext_pairings(id,store_id,token_hash,source_label,expires_ms,consent_by,consent_at) VALUES (?,?,?,?,?,?,?)').run(id, s.id, sha(token), plain(b.sourceLabel ?? 'loja de origem', 80, 'sourceLabel'), exp, c.principal.id, nowIso()); rec(c, s, 'import.ext.pair', id);
    return { id, token, expiresAt: new Date(exp).toISOString(), notice: 'Token exibido uma unica vez. A extensao so envia a pagina que voce abrir e exportar manualmente.' }; }],
  ['POST', '/api/stores/:sid/import/extension/pairings/:id/revoke', (c) => { const s = S(c, 'commerce.write', 'catalog'); const r = c.engine.db.prepare('UPDATE ext_pairings SET revoked=1 WHERE id=? AND store_id=?').run(c.params.id, s.id); if (!r.changes) throw bad('NOT_FOUND'); rec(c, s, 'import.ext.revoke', c.params.id); return { revoked: true }; }],
  ['GET', '/api/stores/:sid/import/extension/staging', (c) => { const s = S(c, 'commerce.read', 'catalog'); G(c, s); const { limit, offset } = paging(c.q); return { items: c.engine.db.prepare('SELECT * FROM ext_staging WHERE store_id=? ORDER BY at DESC LIMIT ? OFFSET ?').all(s.id, limit, offset).map((r) => ({ id: r.id, sourceUrl: r.source_url, state: r.state, note: r.note, product: json(r.product, {}), at: r.at })) }; }],
  ['POST', '/api/stores/:sid/import/extension/commit', (c) => { const s = S(c, 'commerce.write', 'catalog'); G(c, s); const db = c.engine.db; const ids = Array.isArray(c.body?.ids) ? c.body.ids.map(String).slice(0, 100) : null; const rows = db.prepare("SELECT * FROM ext_staging WHERE store_id=? AND state='staged'").all(s.id).filter((r) => !ids || ids.includes(r.id)); const out = { imported: 0, duplicate: 0, rejected: 0 };
    for (const r of rows) { const p = json(r.product, {}); if (db.prepare('SELECT 1 FROM products WHERE store_id=? AND sku=?').get(s.id, p.sku)) { db.prepare("UPDATE ext_staging SET state='duplicate', note='SKU ja existe' WHERE id=?").run(r.id); out.duplicate++; continue; }
      try { createProduct(c.engine, c.principal, s.id, { sku: p.sku, title: p.title, description: `${p.description}\n\nOrigem informada: ${p.sourceUrl}`.slice(0, 4000), priceCents: p.priceCents, stock: 0, status: 'draft' }); db.prepare("UPDATE ext_staging SET state='imported' WHERE id=?").run(r.id); out.imported++; } catch (e) { db.prepare("UPDATE ext_staging SET state='rejected', note=? WHERE id=?").run(String(e.message).slice(0, 120), r.id); out.rejected++; } }
    rec(c, s, 'import.ext.commit', s.id, JSON.stringify(out)); return out; }],
]);
registerPublic([
  ['POST', '/api/public/import/extension/submit', (c) => { const nf = { __notFound: true }; const t = /^Bearer (ext_[0-9a-f]{48})$/.exec(String(c.headers.authorization ?? ''))?.[1]; if (!t) return nf; const db = c.db; const p = db.prepare('SELECT * FROM ext_pairings WHERE token_hash=?').get(sha(t)); if (!p || p.revoked || p.expires_ms <= c.engine.now()) return nf;
    const b = c.body ?? {}; if (b.schemaVersion !== 1 || b.consent?.ownerAuthorized !== true) throw bad('BAD_REQUEST', 'schemaVersion=1 e consent.ownerAuthorized=true'); const items = Array.isArray(b.items) ? b.items : []; if (!items.length || items.length > 20) throw bad('BAD_REQUEST', 'items (1 a 20 por envio)');
    if (p.uses + items.length > 500) throw bad('CONFLICT', 'limite do pareamento (500 itens)'); const clean = items.map(cleanItem); const at = nowIso(); const ids = [];
    for (const it of clean) { const id = newId('xst'); db.prepare('INSERT INTO ext_staging(id,store_id,pairing_id,source_url,product,at) VALUES (?,?,?,?,?,?)').run(id, p.store_id, p.id, it.sourceUrl, JSON.stringify(it), at); ids.push(id); }
    db.prepare('UPDATE ext_pairings SET uses=uses+? WHERE id=?').run(clean.length, p.id); return { __status: 202, body: { staged: ids.length, ids, next: 'revise no painel e confirme a importacao' } }; }],
], {});

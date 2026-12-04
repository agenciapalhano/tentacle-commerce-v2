// Importacao de avaliacoes LEGITIMAS (PRO-05): somente avaliacoes reais da propria loja, com identificador de origem, atestado do lojista, simulacao previa
// e reversao. NUNCA gera avaliacoes: nao ha texto/nota sintetica. Importadas entram como "pendente" (moderacao) salvo decisao expressa do lojista e
// aparecem como "importada"; so recebem "compra verificada" quando o e-mail confere com pedido pago da loja contendo o SKU.
import crypto from 'node:crypto';
import { register } from './router.js';
import { S, rec, bad, newId, nowIso, json, norm, tx, EMAIL } from './kit.js';

const MAX = 2000;
export function analyzeReviews(db, s, pkg) {
  if (!pkg || !Array.isArray(pkg.reviews) || !pkg.reviews.length) throw bad('BAD_REQUEST', 'pacote sem avaliacoes');
  if (pkg.reviews.length > MAX) throw bad('BAD_REQUEST', `maximo de ${MAX} avaliacoes por importacao`);
  if (typeof pkg.origin !== 'string' || pkg.origin.trim().length < 2 || pkg.origin.length > 80) throw bad('BAD_REQUEST', 'origin (plataforma/canal de origem das avaliacoes)');
  const issues = []; const seen = new Set(); const bodies = new Map(); const rows = [];
  for (const [i, r] of pkg.reviews.entries()) {
    const err = (code) => issues.push({ index: i, code });
    const ref = typeof r?.originRef === 'string' ? r.originRef.trim() : ''; if (!ref || ref.length > 80) { err('ORIGIN_REF_REQUIRED'); continue; }
    if (seen.has(ref)) { err('DUPLICATE_IN_PACKAGE'); continue; } seen.add(ref);
    if (db.prepare('SELECT 1 FROM review_meta WHERE store_id=? AND origin_ref=?').get(s.id, `${pkg.origin}:${ref}`)) { err('ALREADY_IMPORTED'); continue; }
    if (!db.prepare('SELECT 1 FROM variants WHERE store_id=? AND sku=?').get(s.id, String(r.sku))) { err('SKU_UNKNOWN'); continue; }
    if (!Number.isInteger(r.rating) || r.rating < 1 || r.rating > 5) { err('RATING_INVALID'); continue; }
    if (typeof r.body !== 'string' || r.body.trim().length < 5 || r.body.length > 2000) { err('BODY_INVALID'); continue; }
    if (typeof r.author !== 'string' || r.author.trim().length < 2 || r.author.length > 80) { err('AUTHOR_INVALID'); continue; }
    if (r.reviewedAt != null && Number.isNaN(Date.parse(r.reviewedAt))) { err('DATE_INVALID'); continue; }
    if (r.email != null && !EMAIL.test(String(r.email))) { err('EMAIL_INVALID'); continue; }
    const key = r.body.trim().toLowerCase(); bodies.set(key, (bodies.get(key) ?? 0) + 1);
    rows.push({ index: i, ref, sku: String(r.sku), rating: r.rating, body: r.body.trim(), author: r.author.trim(), title: String(r.title ?? '').slice(0, 120), reviewedAt: r.reviewedAt ?? null, email: r.email ? norm(r.email) : '' });
  }
  for (const [k, n] of bodies) if (n > 3) for (const row of rows.filter((x) => x.body.toLowerCase() === k)) issues.push({ index: row.index, code: 'REPETITIVE_TEXT' }); // sinal de avaliacao fabricada
  const bad_ = new Set(issues.map((x) => x.index)); const ok = rows.filter((r) => !bad_.has(r.index));
  for (const r of ok) { r.verified = r.email ? Boolean(db.prepare("SELECT 1 FROM orders o JOIN checkout_sessions cs ON cs.order_id=o.id AND cs.store_id=o.store_id WHERE o.store_id=? AND o.status IN ('paid','refunded') AND lower(json_extract(cs.customer,'$.email'))=? AND o.items LIKE ?").get(s.id, r.email, `%"${r.sku}"%`)) : false; }
  return { total: pkg.reviews.length, valid: ok.length, errors: issues.length, issues: issues.slice(0, 50), verifiedMatches: ok.filter((r) => r.verified).length, rows: ok, origin: pkg.origin.trim() };
}
const hashOf = (pkg) => crypto.createHash('sha256').update(JSON.stringify(pkg)).digest('hex');
register([
  ['POST', '/api/stores/:sid/review-imports/dry-run', (c) => { const s = S(c, 'commerce.write', 'catalog'); const { rows, ...rep } = analyzeReviews(c.engine.db, s, c.body.package); return rep; }],
  ['POST', '/api/stores/:sid/review-imports', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const pkg = c.body.package; { const h0 = hashOf(pkg); const p0 = db.prepare("SELECT * FROM review_imports WHERE store_id=? AND hash=? AND status='imported'").get(s.id, h0); if (p0) return { __status: 200, body: { runId: p0.id, replayed: true, result: json(p0.summary, {}) } }; }
    const rep = analyzeReviews(db, s, pkg);
    if (c.body.confirm !== true) throw bad('BAD_REQUEST', 'confirmacao explicita obrigatoria (confirm:true)');
    if (c.body.attestation !== true) throw bad('BAD_REQUEST', 'atestado obrigatorio: as avaliacoes sao reais, pertencem a esta loja e nao foram geradas ou compradas');
    if (rep.errors) throw bad('BAD_REQUEST', 'pacote com erros: execute a simulacao', { issues: rep.issues.slice(0, 20) });
    const hash = hashOf(pkg); const prev = db.prepare("SELECT * FROM review_imports WHERE store_id=? AND hash=? AND status='imported'").get(s.id, hash); if (prev) return { __status: 200, body: { runId: prev.id, replayed: true, result: json(prev.summary, {}) } };
    const runId = newId('rvi'); const status = c.body.publish === true ? 'approved' : 'pending'; let verified = 0;
    tx(db, () => { for (const r of rep.rows) { const id = newId('rev'); db.prepare('INSERT INTO reviews(id,store_id,order_id,sku,rating,body,author,status,at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, s.id, `import:${runId}:${r.ref}`.slice(0, 120), r.sku, r.rating, r.body, r.author, status, r.reviewedAt ?? nowIso());
        db.prepare('INSERT INTO review_meta(review_id,store_id,source,origin,origin_ref,run_id,verified,title,reviewed_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, s.id, 'import', rep.origin, `${rep.origin}:${r.ref}`, runId, r.verified ? 1 : 0, r.title, r.reviewedAt); verified += r.verified ? 1 : 0; }
      db.prepare("INSERT INTO review_imports(id,store_id,hash,summary,status,created_by,created_at) VALUES (?,?,?,?, 'imported',?,?)").run(runId, s.id, hash, JSON.stringify({ imported: rep.rows.length, verified, status }), c.principal.id, nowIso()); });
    rec(c, s, 'reviews.import', runId, { n: rep.rows.length, origin: rep.origin }); return { runId, result: { imported: rep.rows.length, verified, status }, note: 'avaliacoes importadas aparecem como "importada"; "compra verificada" so quando o e-mail confere com pedido pago' }; }],
  ['GET', '/api/stores/:sid/review-imports', (c) => { const s = S(c, 'commerce.read', 'catalog'); return c.engine.db.prepare('SELECT id,status,summary,created_at createdAt FROM review_imports WHERE store_id=? ORDER BY created_at DESC').all(s.id).map((r) => ({ ...r, summary: json(r.summary, {}) })); }],
  ['POST', '/api/stores/:sid/review-imports/:id/rollback', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const r = db.prepare('SELECT * FROM review_imports WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!r) throw bad('NOT_FOUND'); if (r.status !== 'imported') throw bad('CONFLICT', r.status); if (c.body.confirm !== true) throw bad('BAD_REQUEST', 'confirmacao explicita obrigatoria');
    let n = 0; tx(db, () => { for (const m of db.prepare('SELECT review_id FROM review_meta WHERE store_id=? AND run_id=?').all(s.id, r.id)) { n += db.prepare('DELETE FROM reviews WHERE id=? AND store_id=?').run(m.review_id, s.id).changes; db.prepare('DELETE FROM review_meta WHERE review_id=?').run(m.review_id); } db.prepare("UPDATE review_imports SET status='rolled_back' WHERE id=?").run(r.id); });
    rec(c, s, 'reviews.import.rollback', r.id, { removed: n }); return { runId: r.id, removed: n }; }],
  ['GET', '/api/stores/:sid/review-summary', (c) => { const s = S(c, 'commerce.read', 'catalog'); const sku = c.q.sku ? String(c.q.sku) : null; const rows = c.engine.db.prepare("SELECT rating, COUNT(*) n FROM reviews WHERE store_id=? AND status='approved' AND (? IS NULL OR sku=?) GROUP BY rating").all(s.id, sku, sku); const total = rows.reduce((a, r) => a + r.n, 0);
    return { sku, count: total, average: total ? Math.round((rows.reduce((a, r) => a + r.rating * r.n, 0) / total) * 10) / 10 : null, distribution: Object.fromEntries([5, 4, 3, 2, 1].map((k) => [k, rows.find((r) => r.rating === k)?.n ?? 0])) }; }],
]);

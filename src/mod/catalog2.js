// Catalogo completo (PRO-01..07): categorias em arvore, colecoes (manual/regra), midia (metadados https), SEO, tags, exportacao/importacao CSV,
// edicao em massa com previa e idempotencia, produtos digitais (download com link temporario, chaves de licenca) e personalizacao.
// HONESTIDADE: nao ha armazenamento binario de arquivos/imagens; guardamos URL https (midia) e hash/tamanho declarados (digital).
import crypto from 'node:crypto';
import { register, registerPublic } from './router.js';
import { S, rec, bad, txt, int, oneOf, newId, nowIso, slug, json, tx, toCsv, parseCsv, csvOut } from './kit.js';
import { importProducts, adjustStock } from '../commerce.js';
import { assertStorageRoom } from '../storage-core.js';

const prod = (db, s, id) => { const p = db.prepare('SELECT * FROM products WHERE store_id=? AND (id=? OR sku=?)').get(s.id, String(id), String(id)); if (!p) throw bad('NOT_FOUND', 'produto'); return p; };
const httpsUrl = (u) => { if (typeof u !== 'string' || !/^https:\/\/[^\s]{4,500}$/.test(u)) throw bad('BAD_REQUEST', 'url https'); return u; };
function treeOk(db, s, id, parentId) { // sem ciclo
  for (let cur = parentId, n = 0; cur; n++) { if (cur === id || n > 20) throw bad('CONFLICT', 'ciclo na arvore de categorias'); cur = db.prepare('SELECT parent_id p FROM categories WHERE store_id=? AND id=?').get(s.id, cur)?.p; }
}
export function collectionProducts(db, s, col) {
  if (col.kind === 'manual') return db.prepare('SELECT p.* FROM collection_products cp JOIN products p ON p.id=cp.product_id WHERE cp.collection_id=? ORDER BY cp.position, p.title').all(col.id);
  const r = json(col.rule, {}); let rows = db.prepare("SELECT * FROM products WHERE store_id=? AND status='active' ORDER BY title").all(s.id);
  if (r.categoryId) { const ids = new Set(db.prepare('SELECT product_id FROM product_categories WHERE store_id=? AND category_id=?').all(s.id, r.categoryId).map((x) => x.product_id)); rows = rows.filter((p) => ids.has(p.id)); }
  if (r.tag) { const ids = new Set(db.prepare('SELECT product_id FROM product_tags WHERE store_id=? AND tag=?').all(s.id, r.tag).map((x) => x.product_id)); rows = rows.filter((p) => ids.has(p.id)); }
  if (r.minPriceCents != null) rows = rows.filter((p) => p.price_cents >= r.minPriceCents);
  if (r.maxPriceCents != null) rows = rows.filter((p) => p.price_cents <= r.maxPriceCents);
  if (r.inStock) rows = rows.filter((p) => db.prepare('SELECT COALESCE(SUM(stock),0) n FROM variants WHERE product_id=?').get(p.id).n > 0);
  if (r.titleContains) rows = rows.filter((p) => p.title.toLowerCase().includes(String(r.titleContains).toLowerCase()));
  return rows;
}
export function validatePersonalization(db, s, productId, values = {}) { // retorna {ok, extraCents, errors}
  const fields = db.prepare('SELECT * FROM product_fields WHERE store_id=? AND product_id=?').all(s.id, productId); const errors = []; let extra = 0;
  for (const f of fields) { const v = values[f.fkey]; const empty = v == null || v === '';
    if (empty) { if (f.required) errors.push({ field: f.fkey, error: 'obrigatorio' }); continue; }
    if (f.ftype === 'number' ? !Number.isFinite(Number(v)) : typeof v !== 'string') { errors.push({ field: f.fkey, error: 'tipo' }); continue; }
    if (f.ftype !== 'number' && String(v).length > f.max_len) { errors.push({ field: f.fkey, error: 'tamanho' }); continue; }
    if (f.ftype === 'choice' && !json(f.options, []).includes(v)) { errors.push({ field: f.fkey, error: 'opcao' }); continue; }
    extra += f.price_delta_cents; }
  for (const k of Object.keys(values)) if (!fields.find((f) => f.fkey === k)) errors.push({ field: k, error: 'campo desconhecido' });
  return { ok: !errors.length, extraCents: extra, errors };
}
const EXPORT_COLS = ['sku', 'title', 'description', 'seoTitle', 'category', 'priceCents', 'status', 'variants'];
function exportRows(db, s) {
  return db.prepare('SELECT * FROM products WHERE store_id=? ORDER BY sku').all(s.id).map((p) => ({ sku: p.sku, title: p.title, description: p.description, seoTitle: p.seo_title, category: p.category, priceCents: p.price_cents, status: p.status, variants: db.prepare('SELECT sku, option, price_cents, stock FROM variants WHERE product_id=? ORDER BY id').all(p.id).map((v) => `${v.sku}:${v.option}:${v.price_cents}:${v.stock}`).join('|') }));
}
function applyOp(db, p, op) {
  const fmt = (x) => x; const vs = db.prepare('SELECT id,sku,price_cents,stock FROM variants WHERE product_id=?').all(p.id);
  switch (op.type) {
    case 'price_pct': { const f = (v) => Math.max(0, Math.round(v * (10_000 + op.bps) / 10_000)); return { change: { priceCents: [p.price_cents, f(p.price_cents)] }, run: () => { db.prepare('UPDATE products SET price_cents=?, updated_at=? WHERE id=?').run(f(p.price_cents), nowIso(), p.id); for (const v of vs) db.prepare('UPDATE variants SET price_cents=? WHERE id=?').run(f(v.price_cents), v.id); } }; }
    case 'price_set': return { change: { priceCents: [p.price_cents, op.cents] }, run: () => { db.prepare('UPDATE products SET price_cents=?, updated_at=? WHERE id=?').run(op.cents, nowIso(), p.id); db.prepare('UPDATE variants SET price_cents=? WHERE product_id=?').run(op.cents, p.id); } };
    case 'status': return { change: { status: [p.status, op.status] }, run: () => {db.prepare('UPDATE products SET status=?, updated_at=? WHERE id=?').run(op.status, nowIso(), p.id);db.prepare('UPDATE product_editor_details SET visibility=? WHERE store_id=? AND product_id=?').run(op.status==='active'?'visible':'hidden',p.store_id,p.id);} };
    case 'category': return { change: { category: [p.category, op.category] }, run: () => db.prepare('UPDATE products SET category=?, updated_at=? WHERE id=?').run(op.category, nowIso(), p.id) };
    case 'add_tag': return { change: { addTag: op.tag }, run: () => db.prepare('INSERT OR IGNORE INTO product_tags(store_id,product_id,tag) VALUES (?,?,?)').run(p.store_id, p.id, op.tag) };
    case 'remove_tag': return { change: { removeTag: op.tag }, run: () => db.prepare('DELETE FROM product_tags WHERE store_id=? AND product_id=? AND tag=?').run(p.store_id, p.id, op.tag) };
    default: return fmt(null);
  }
}
function validOp(o) {
  const op = { type: oneOf(o?.type, ['price_pct', 'price_set', 'status', 'category', 'add_tag', 'remove_tag', 'stock_delta'], 'op.type') };
  if (op.type === 'price_pct') op.bps = int(o.bps + 10_000, 'bps', { min: 0, max: 110_000 }) - 10_000; // -100% .. +100%
  if (op.type === 'price_set') op.cents = int(o.cents, 'cents'); if (op.type === 'status') op.status = oneOf(o.status, ['draft', 'active'], 'status');
  if (op.type === 'category') op.category = txt(o.category, 60, 'category', { empty: true }); if (op.type === 'add_tag' || op.type === 'remove_tag') op.tag = txt(o.tag, 30, 'tag');
  if (op.type === 'stock_delta') op.delta = int(o.delta + 1_000_000, 'delta', { min: 0, max: 2_000_000 }) - 1_000_000; return op;
}

register([
  // categorias
  ['POST', '/api/stores/:sid/categories', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const b = c.body; const id = newId('cat'); const name = txt(b.name, 60, 'name');
    if (b.parentId && !db.prepare('SELECT 1 FROM categories WHERE store_id=? AND id=?').get(s.id, String(b.parentId))) throw bad('NOT_FOUND', 'categoria pai');
    try { db.prepare('INSERT INTO categories(id,store_id,name,slug,parent_id,position) VALUES (?,?,?,?,?,?)').run(id, s.id, name, slug(b.slug ?? name), b.parentId ?? null, int(b.position ?? 0, 'position', { max: 10000 })); } catch (e) { if (/UNIQUE/.test(e.message)) throw bad('CONFLICT', 'slug ja existe'); throw e; } rec(c, s, 'catalog.category.create', id); return { id, slug: slug(b.slug ?? name) }; }],
  ['GET', '/api/stores/:sid/categories', (c) => { const s = S(c, 'commerce.read', 'catalog'); const rows = c.engine.db.prepare('SELECT * FROM categories WHERE store_id=? ORDER BY position, name').all(s.id); const by = new Map(rows.map((r) => [r.id, { id: r.id, name: r.name, slug: r.slug, children: [] }])); const roots = [];
    for (const r of rows) (r.parent_id && by.get(r.parent_id) ? by.get(r.parent_id).children : roots).push(by.get(r.id)); return roots; }],
  ['PUT', '/api/stores/:sid/categories/:id', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const r = db.prepare('SELECT * FROM categories WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!r) throw bad('NOT_FOUND');
    const parent = c.body.parentId === undefined ? r.parent_id : c.body.parentId; if (parent && !db.prepare('SELECT 1 FROM categories WHERE store_id=? AND id=?').get(s.id, parent)) throw bad('NOT_FOUND', 'categoria pai'); treeOk(db, s, r.id, parent);
    db.prepare('UPDATE categories SET name=?, parent_id=?, position=? WHERE id=?').run(c.body.name ? txt(c.body.name, 60, 'name') : r.name, parent, c.body.position ?? r.position, r.id); return { id: r.id }; }],
  ['POST', '/api/stores/:sid/products/:pid/categories', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const p = prod(db, s, c.params.pid); const ids = Array.isArray(c.body.categoryIds) ? c.body.categoryIds : [];
    for (const id of ids) if (!db.prepare('SELECT 1 FROM categories WHERE store_id=? AND id=?').get(s.id, String(id))) throw bad('NOT_FOUND', 'categoria'); tx(db, () => { db.prepare('DELETE FROM product_categories WHERE store_id=? AND product_id=?').run(s.id, p.id); for (const id of ids) db.prepare('INSERT INTO product_categories(store_id,product_id,category_id) VALUES (?,?,?)').run(s.id, p.id, id); }); return { productId: p.id, categoryIds: ids }; }],
  // colecoes
  ['POST', '/api/stores/:sid/collections', (c) => { const s = S(c, 'commerce.write', 'catalog'); const b = c.body; const kind = oneOf(b.kind ?? 'manual', ['manual', 'rule'], 'kind'); const id = newId('col'); const rule = kind === 'rule' ? (typeof b.rule === 'object' && b.rule ? b.rule : (() => { throw bad('BAD_REQUEST', 'rule'); })()) : {};
    try { c.engine.db.prepare('INSERT INTO collections(id,store_id,name,slug,kind,rule,published) VALUES (?,?,?,?,?,?,?)').run(id, s.id, txt(b.name, 80, 'name'), slug(b.slug ?? b.name), kind, JSON.stringify(rule), b.published ? 1 : 0); } catch (e) { if (/UNIQUE/.test(e.message)) throw bad('CONFLICT', 'slug ja existe'); throw e; } rec(c, s, 'catalog.collection.create', id); return { id, kind }; }],
  ['GET', '/api/stores/:sid/collections', (c) => { const s = S(c, 'commerce.read', 'catalog'); return c.engine.db.prepare('SELECT * FROM collections WHERE store_id=? ORDER BY name').all(s.id).map((r) => ({ id: r.id, name: r.name, slug: r.slug, kind: r.kind, rule: json(r.rule, {}), published: Boolean(r.published), count: collectionProducts(c.engine.db, s, r).length })); }],
  ['GET', '/api/stores/:sid/collections/:id', (c) => { const s = S(c, 'commerce.read', 'catalog'); const r = c.engine.db.prepare('SELECT * FROM collections WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!r) throw bad('NOT_FOUND'); return { id: r.id, name: r.name, kind: r.kind, products: collectionProducts(c.engine.db, s, r).map((p) => ({ id: p.id, sku: p.sku, title: p.title })) }; }],
  ['POST', '/api/stores/:sid/collections/:id/products', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const r = db.prepare('SELECT * FROM collections WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!r) throw bad('NOT_FOUND'); if (r.kind !== 'manual') throw bad('CONFLICT', 'colecao por regra');
    const skus = Array.isArray(c.body.products) ? c.body.products : []; tx(db, () => { db.prepare('DELETE FROM collection_products WHERE collection_id=?').run(r.id); skus.forEach((x, i) => { const p = prod(db, s, x); db.prepare('INSERT OR IGNORE INTO collection_products(store_id,collection_id,product_id,position) VALUES (?,?,?,?)').run(s.id, r.id, p.id, i); }); }); return { id: r.id, count: skus.length }; }],
  // midia, seo, tags
  ['POST', '/api/stores/:sid/products/:pid/media', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const p = prod(db, s, c.params.pid); if (db.prepare('SELECT COUNT(*) n FROM product_media WHERE product_id=?').get(p.id).n >= 20) throw bad('QUOTA_EXCEEDED', 'ate 20 midias');
    const id = newId('med'); db.prepare('INSERT INTO product_media(id,store_id,product_id,kind,url,alt,position,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, s.id, p.id, oneOf(c.body.kind ?? 'image', ['image', 'video'], 'kind'), httpsUrl(c.body.url), txt(c.body.alt ?? '', 160, 'alt', { empty: true }), int(c.body.position ?? 0, 'position', { max: 100 }), nowIso()); return { id, accessibility: c.body.alt ? 'ok' : 'alt-ausente' }; }],
  ['GET', '/api/stores/:sid/products/:pid/media', (c) => { const s = S(c, 'commerce.read', 'catalog'); const p = prod(c.engine.db, s, c.params.pid); return c.engine.db.prepare('SELECT id,kind,url,alt,position FROM product_media WHERE product_id=? ORDER BY position, created_at').all(p.id); }],
  ['PUT', '/api/stores/:sid/products/:pid/seo', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const p = prod(db, s, c.params.pid); const b = c.body; const sl = slug(b.slug ?? p.title); if (!sl) throw bad('BAD_REQUEST', 'slug');
    try { db.prepare('INSERT INTO product_seo(store_id,product_id,slug,meta_title,meta_description,canonical,noindex) VALUES (?,?,?,?,?,?,?) ON CONFLICT(store_id,product_id) DO UPDATE SET slug=excluded.slug,meta_title=excluded.meta_title,meta_description=excluded.meta_description,canonical=excluded.canonical,noindex=excluded.noindex').run(s.id, p.id, sl, txt(b.metaTitle ?? '', 70, 'metaTitle', { empty: true }), txt(b.metaDescription ?? '', 160, 'metaDescription', { empty: true }), b.canonical ? httpsUrl(b.canonical) : '', b.noindex ? 1 : 0); } catch (e) { if (/UNIQUE/.test(e.message)) throw bad('CONFLICT', 'slug ja usado'); throw e; }
    return { slug: sl, warnings: [...(!b.metaDescription ? ['meta description ausente'] : []), ...((b.metaTitle ?? '').length > 60 ? ['meta title longo (>60)'] : [])] }; }],
  ['GET', '/api/stores/:sid/products/:pid/seo', (c) => { const s = S(c, 'commerce.read', 'catalog'); const p = prod(c.engine.db, s, c.params.pid); return c.engine.db.prepare('SELECT slug, meta_title metaTitle, meta_description metaDescription, canonical, noindex FROM product_seo WHERE store_id=? AND product_id=?').get(s.id, p.id) ?? null; }],
  ['PUT', '/api/stores/:sid/products/:pid/tags', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const p = prod(db, s, c.params.pid); const tags = [...new Set((Array.isArray(c.body.tags) ? c.body.tags : []).map((t) => txt(t, 30, 'tag').toLowerCase()))].slice(0, 20);
    tx(db, () => { db.prepare('DELETE FROM product_tags WHERE store_id=? AND product_id=?').run(s.id, p.id); for (const t of tags) db.prepare('INSERT INTO product_tags(store_id,product_id,tag) VALUES (?,?,?)').run(s.id, p.id, t); }); return { tags }; }],
  // exportacao / importacao CSV
  ['GET', '/api/stores/:sid/catalog/export.csv', (c) => { const s = S(c, 'commerce.read', 'catalog'); rec(c, s, 'catalog.export', s.id); return csvOut(`catalogo-${s.id}.csv`, toCsv(exportRows(c.engine.db, s), EXPORT_COLS)); }],
  ['GET', '/api/stores/:sid/catalog/export.json', (c) => { const s = S(c, 'commerce.read', 'catalog'); rec(c, s, 'catalog.export', s.id); return { exportedAt: nowIso(), products: exportRows(c.engine.db, s) }; }],
  ['POST', '/api/stores/:sid/catalog/import-csv', (c) => { S(c, 'commerce.write', 'catalog'); const rows = parseCsv(c.body.csv ?? '', { max: 500 }).map((r) => { const vs = String(r.variants ?? '').split('|').filter(Boolean).map((x) => { const [sku, option, price, stock] = x.split(':'); return { sku, option: option ?? '', priceCents: Number(price), stock: Number(stock) }; });
    return { sku: r.sku, title: r.title, description: r.description, seoTitle: r.seoTitle, category: r.category, priceCents: Number(r.priceCents), status: r.status, ...(vs.length ? { variants: vs } : {}) }; }); return importProducts(c.engine, c.principal, c.params.sid, rows); }, { max: 2_000_000 }],
  // V14 R02: edição de preço normal sem sobrescrever variantes diferenciadas ou estoque.
  ['PUT', '/api/stores/:sid/products/:pid/prices', (c) => {
    const s = S(c, 'commerce.write', 'catalog'), db = c.engine.db, b = c.body;
    const next = int(b.priceCents, 'priceCents'), expected = int(b.expectedPriceCents, 'expectedPriceCents');
    let result;
    tx(db, () => {
      const p = prod(db, s, c.params.pid);
      const vs = db.prepare('SELECT sku,price_cents priceCents FROM variants WHERE store_id=? AND product_id=? ORDER BY sku').all(s.id,p.id);
      if (p.price_cents !== expected || !Array.isArray(b.variants) || b.variants.length !== vs.length) throw bad('CONFLICT','preços ou variantes mudaram; recarregue');
      const changes = new Map();
      for (const v of b.variants) {
        if (typeof v.sku !== 'string' || changes.has(v.sku)) throw bad('BAD_REQUEST','SKU de variante');
        changes.set(v.sku,{expected:int(v.expectedPriceCents,'expectedPriceCents'),next:int(v.priceCents,'priceCents')});
      }
      for (const v of vs) if (!changes.has(v.sku) || changes.get(v.sku).expected !== v.priceCents) throw bad('CONFLICT','preço de variante mudou; recarregue');
      for(const v of vs){const promo=db.prepare('SELECT promotional_price_cents AS price FROM variant_editor_details WHERE store_id=? AND sku=?').get(s.id,v.sku)?.price;if(promo!=null&&promo>=changes.get(v.sku).next)throw bad('BAD_REQUEST','ajuste ou remova o preço promocional antes de reduzir o preço normal');}
      db.prepare('UPDATE products SET price_cents=?,updated_at=? WHERE store_id=? AND id=?').run(next,nowIso(),s.id,p.id);
      for (const v of vs) db.prepare('UPDATE variants SET price_cents=? WHERE store_id=? AND product_id=? AND sku=?').run(changes.get(v.sku).next,s.id,p.id,v.sku);
      result={id:p.id,priceCents:next,variants:vs.map(v=>({sku:v.sku,priceCents:changes.get(v.sku).next}))};
    });
    rec(c,s,'catalog.product.prices',result.id,{previous:expected,next,variants:result.variants.length});
    return {__status:200,body:result};
  }],
  // R03 — edição de mídia e categorias em loja autenticada.
  ['GET', '/api/stores/:sid/products/:pid/editor-data', (c) => { const s=S(c,'commerce.read','catalog'),db=c.engine.db,p=prod(db,s,c.params.pid);return {tags:db.prepare('SELECT tag FROM product_tags WHERE store_id=? AND product_id=? ORDER BY tag').all(s.id,p.id).map(x=>x.tag),categoryIds:db.prepare('SELECT category_id FROM product_categories WHERE store_id=? AND product_id=?').all(s.id,p.id).map(x=>x.category_id)};}],
  ['PUT', '/api/stores/:sid/products/:pid/media/order', (c) => { const s=S(c,'commerce.write','catalog'),db=c.engine.db,p=prod(db,s,c.params.pid),ids=c.body.ids;tx(db,()=>{const old=db.prepare('SELECT id FROM product_media WHERE store_id=? AND product_id=?').all(s.id,p.id).map(x=>x.id);if(!Array.isArray(ids)||ids.length!==old.length||new Set(ids).size!==old.length||ids.some(x=>!old.includes(x)))throw bad('CONFLICT','lista de mídia mudou');ids.forEach((id,i)=>db.prepare('UPDATE product_media SET position=? WHERE store_id=? AND product_id=? AND id=?').run(i,s.id,p.id,id));});rec(c,s,'catalog.media.order',p.id);return {__status:200,body:{ids}};}],
  ['PUT', '/api/stores/:sid/products/:pid/media/:mid/alt', (c) => { const s=S(c,'commerce.write','catalog'),db=c.engine.db,p=prod(db,s,c.params.pid),alt=txt(c.body.alt??' ',160,'alt',{empty:true});const r=db.prepare('UPDATE product_media SET alt=? WHERE store_id=? AND product_id=? AND id=?').run(alt,s.id,p.id,c.params.mid);if(!r.changes)throw bad('NOT_FOUND','mídia');rec(c,s,'catalog.media.alt',c.params.mid);return {__status:200,body:{alt}};}],
  ['POST', '/api/stores/:sid/products/:pid/media/upload', (c) => {const s=S(c,'commerce.write','catalog'),db=c.engine.db,p=prod(db,s,c.params.pid),b=c.body??{},mime=b.mime,enc=b.dataBase64;
    const ext={'image/png':'png','image/jpeg':'jpg','image/gif':'gif','image/webp':'webp'}[mime];if(!ext||typeof enc!=='string'||enc.length>2796212||!/^[A-Za-z0-9+/]+={0,2}$/.test(enc))throw bad('BAD_REQUEST','arquivo inválido ou acima de 2 MiB');
    const buf=Buffer.from(enc,'base64');if(!buf.length||buf.length>2097152)throw bad('BAD_REQUEST','tamanho');const sig=mime==='image/png'?buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):mime==='image/jpeg'?buf.subarray(0,3).equals(Buffer.from([255,216,255])):mime==='image/gif'?/^GIF8[79]a/.test(buf.subarray(0,6).toString('latin1')):buf.subarray(0,4).toString('latin1')==='RIFF'&&buf.subarray(8,12).toString('latin1')==='WEBP';if(!sig)throw bad('BAD_REQUEST','assinatura de imagem inválida');
    const aid=newId('ast'),mid=newId('med'),name=aid+'.'+ext,alt=txt(b.alt??'',160,'alt',{empty:true});tx(db,()=>{const n=db.prepare('SELECT COUNT(*) n,COALESCE(MAX(position),-1) last FROM product_media WHERE store_id=? AND product_id=?').get(s.id,p.id);if(n.n>=20)throw bad('QUOTA_EXCEEDED','limite técnico de 20 mídias');assertStorageRoom(c.engine,c.principal,s,buf.length);db.prepare('INSERT INTO store_assets(id,store_id,name,mime,size,sha256,data,alt,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(aid,s.id,name,mime,buf.length,crypto.createHash('sha256').update(buf).digest('hex'),buf,alt,c.principal.id,nowIso());db.prepare('INSERT INTO product_media(id,store_id,product_id,kind,url,alt,position,created_at) VALUES (?,?,?,?,?,?,?,?)').run(mid,s.id,p.id,'image','asset:'+aid,alt,n.last+1,nowIso());});rec(c,s,'catalog.media.upload',mid,{bytes:buf.length});return {id:mid,assetId:aid};},{max:3200000}],
  // edicao em massa
  ['POST', '/api/stores/:sid/catalog/bulk-edit', (c) => {
    const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const b = c.body; const op = validOp(b.op); if (op.type === 'stock_delta') S(c, 'commerce.write', 'stock');
    const f = b.filter ?? {}; let rows = db.prepare('SELECT * FROM products WHERE store_id=? ORDER BY sku').all(s.id);
    if (Array.isArray(f.skus)) rows = rows.filter((p) => f.skus.includes(p.sku)); if (f.category != null) rows = rows.filter((p) => p.category === f.category); if (f.status) rows = rows.filter((p) => p.status === f.status);
    if (!Array.isArray(f.skus) && f.category == null && !f.status && b.all !== true) throw bad('BAD_REQUEST', 'filtro vazio: envie skus/category/status ou all:true');
    if (rows.length > 500) throw bad('BAD_REQUEST', 'maximo 500 produtos por operacao');
    const preview = rows.map((p) => ({ sku: p.sku, ...(op.type === 'stock_delta' ? { change: { stockDelta: op.delta } } : applyOp(db, p, op).change) }));
    if (b.dryRun !== false) return { __status: 200, body: { dryRun: true, count: rows.length, preview } };
    const key = String(c.headers['idempotency-key'] ?? ''); if (!key) throw bad('BAD_REQUEST', 'Idempotency-Key obrigatorio para aplicar'); const jobId = `job_${crypto.createHash('sha256').update(s.id + key).digest('hex').slice(0, 16)}`;
    const prev = db.prepare('SELECT * FROM bulk_jobs WHERE id=? AND store_id=?').get(jobId, s.id); if (prev) return { __status: 200, body: { jobId, replayed: true, count: prev.total, ok: prev.ok } };
    if (op.type === 'stock_delta') { let ok = 0; const rep = []; for (const p of rows) for (const v of db.prepare('SELECT sku FROM variants WHERE product_id=?').all(p.id)) { try { adjustStock(c.engine, c.principal, s.id, { sku: v.sku, delta: op.delta, eventId: `${jobId}:${v.sku}`, reason: 'edicao em massa' }); ok++; } catch (e) { rep.push({ sku: v.sku, error: e.message }); } }
      db.prepare("INSERT INTO bulk_jobs(id,store_id,kind,status,total,ok,failed,report,created_by,created_at) VALUES (?,?,'bulk-edit','done',?,?,?,?,?,?)").run(jobId, s.id, rows.length, ok, rep.length, JSON.stringify(rep), c.principal.id, nowIso()); rec(c, s, 'catalog.bulk', jobId, { op: op.type, n: rows.length }); return { __status: 201, body: { jobId, count: rows.length, ok, failed: rep.length, report: rep } }; }
    tx(db, () => { for (const p of rows) applyOp(db, p, op).run(); db.prepare("INSERT INTO bulk_jobs(id,store_id,kind,status,total,ok,failed,report,created_by,created_at) VALUES (?,?,'bulk-edit','done',?,?,0,?,?,?)").run(jobId, s.id, rows.length, rows.length, JSON.stringify(preview), c.principal.id, nowIso()); });
    rec(c, s, 'catalog.bulk', jobId, { op: op.type, n: rows.length }); return { __status: 201, body: { jobId, count: rows.length, ok: rows.length, failed: 0 } };
  }],
  // digitais
  ['PUT', '/api/stores/:sid/digital/:sku', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const b = c.body; if (!db.prepare('SELECT 1 FROM variants WHERE store_id=? AND sku=?').get(s.id, c.params.sku)) throw bad('NOT_FOUND', 'sku');
    const kind = oneOf(b.kind, ['download', 'license', 'service'], 'kind'); if (kind === 'download' && !/^[a-f0-9]{64}$/.test(String(b.fileSha256 ?? ''))) throw bad('BAD_REQUEST', 'fileSha256 (hash do arquivo) obrigatorio');
    db.prepare('INSERT INTO digital_products(store_id,sku,kind,file_name,file_sha256,file_size,max_downloads,link_ttl_min) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(store_id,sku) DO UPDATE SET kind=excluded.kind,file_name=excluded.file_name,file_sha256=excluded.file_sha256,file_size=excluded.file_size,max_downloads=excluded.max_downloads,link_ttl_min=excluded.link_ttl_min').run(s.id, c.params.sku, kind, txt(b.fileName ?? '', 120, 'fileName', { empty: true }), b.fileSha256 ?? '', int(b.fileSize ?? 0, 'fileSize', { max: 5_000_000_000 }), int(b.maxDownloads ?? 3, 'maxDownloads', { min: 1, max: 50 }), int(b.linkTtlMin ?? 60, 'linkTtlMin', { min: 1, max: 10080 })); return { sku: c.params.sku, kind, storage: 'metadados apenas (sem armazenamento de arquivo nesta fase)' }; }],
  ['POST', '/api/stores/:sid/digital/:sku/licenses', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const d = db.prepare("SELECT * FROM digital_products WHERE store_id=? AND sku=? AND kind='license'").get(s.id, c.params.sku); if (!d) throw bad('NOT_FOUND', 'produto de licenca'); let added = 0;
    for (const k of (Array.isArray(c.body.keys) ? c.body.keys : []).slice(0, 1000)) { if (typeof k === 'string' && k.length >= 6 && k.length <= 100) added += db.prepare('INSERT OR IGNORE INTO license_keys(id,store_id,sku,key_value) VALUES (?,?,?,?)').run(newId('lic'), s.id, c.params.sku, k).changes; } return { added, available: db.prepare('SELECT COUNT(*) n FROM license_keys WHERE store_id=? AND sku=? AND order_id IS NULL').get(s.id, c.params.sku).n }; }],
  ['POST', '/api/stores/:sid/orders/:oid/digital-grant', (c) => { // entrega: so pedido PAGO; idempotente por (pedido, sku)
    const s = S(c, 'commerce.write', 'orders'); const db = c.engine.db; const o = db.prepare('SELECT * FROM orders WHERE store_id=? AND id=?').get(s.id, c.params.oid); if (!o) throw bad('NOT_FOUND', 'pedido'); if (o.status !== 'paid') throw bad('CONFLICT', 'pedido nao pago: nenhuma entrega digital');
    const out = []; for (const it of json(o.items, [])) { const d = db.prepare('SELECT * FROM digital_products WHERE store_id=? AND sku=?').get(s.id, it.sku); if (!d) continue;
      if (d.kind === 'license') { let l = db.prepare('SELECT * FROM license_keys WHERE store_id=? AND order_id=? AND sku=?').get(s.id, o.id, it.sku); if (!l) { l = db.prepare('SELECT * FROM license_keys WHERE store_id=? AND sku=? AND order_id IS NULL LIMIT 1').get(s.id, it.sku); if (!l) { out.push({ sku: it.sku, kind: 'license', error: 'sem chaves disponiveis' }); continue; } db.prepare('UPDATE license_keys SET order_id=?, assigned_at=? WHERE id=? AND order_id IS NULL').run(o.id, nowIso(), l.id); } out.push({ sku: it.sku, kind: 'license', licenseKey: l.key_value }); }
      else if (d.kind === 'download') { const exists = db.prepare('SELECT 1 FROM download_grants WHERE store_id=? AND order_id=? AND sku=? AND revoked=0').get(s.id, o.id, it.sku); if (exists && !c.body.reissue) { out.push({ sku: it.sku, kind: 'download', status: 'ja emitido (use reissue para novo link; o anterior e revogado)' }); continue; }
        if (exists) db.prepare('UPDATE download_grants SET revoked=1 WHERE store_id=? AND order_id=? AND sku=?').run(s.id, o.id, it.sku); const token = crypto.randomBytes(24).toString('base64url'); db.prepare('INSERT INTO download_grants(token_hash,store_id,order_id,sku,expires_ms,remaining,created_at) VALUES (?,?,?,?,?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'), s.id, o.id, it.sku, c.engine.now() + d.link_ttl_min * 60_000, d.max_downloads, nowIso()); out.push({ sku: it.sku, kind: 'download', token, expiresInMin: d.link_ttl_min, maxDownloads: d.max_downloads }); }
      else out.push({ sku: it.sku, kind: 'service', status: 'agendamento manual' }); }
    rec(c, s, 'digital.grant', o.id, { n: out.length }); return { orderId: o.id, grants: out }; }],
  // personalizacao
  ['PUT', '/api/stores/:sid/products/:pid/fields', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; const p = prod(db, s, c.params.pid); const list = Array.isArray(c.body.fields) ? c.body.fields.slice(0, 10) : [];
    tx(db, () => { db.prepare('DELETE FROM product_fields WHERE store_id=? AND product_id=?').run(s.id, p.id); for (const f of list) db.prepare('INSERT INTO product_fields(id,store_id,product_id,fkey,label,ftype,required,max_len,options,price_delta_cents) VALUES (?,?,?,?,?,?,?,?,?,?)').run(newId('fld'), s.id, p.id, txt(f.key, 30, 'key'), txt(f.label, 60, 'label'), oneOf(f.type, ['text', 'choice', 'number'], 'type'), f.required ? 1 : 0, int(f.maxLen ?? 60, 'maxLen', { min: 1, max: 500 }), JSON.stringify(Array.isArray(f.options) ? f.options.slice(0, 30).map(String) : []), int(f.priceDeltaCents ?? 0, 'priceDeltaCents')); }); return { count: list.length }; }],
  ['POST', '/api/stores/:sid/products/:pid/personalization/validate', (c) => { const s = S(c, 'commerce.read', 'catalog'); return validatePersonalization(c.engine.db, s, prod(c.engine.db, s, c.params.pid).id, c.body.values ?? {}); }],
]);
// resgate PUBLICO do link temporario (sem sessao): token de uso limitado, expira, revogavel
export function redeemDownload(db, token, nowMs) {
  const h = crypto.createHash('sha256').update(String(token)).digest('hex'); const g = db.prepare('SELECT * FROM download_grants WHERE token_hash=?').get(h);
  if (!g || g.revoked || g.expires_ms <= nowMs || g.remaining <= 0) return null;
  db.prepare('UPDATE download_grants SET remaining=remaining-1 WHERE token_hash=? AND remaining>0').run(h); const d = db.prepare('SELECT file_name,file_sha256,file_size FROM digital_products WHERE store_id=? AND sku=?').get(g.store_id, g.sku);
  const fu = db.prepare('SELECT url FROM digital_file_urls WHERE store_id=? AND sku=?').get(g.store_id, g.sku); return { sku: g.sku, fileName: d.file_name, sha256: d.file_sha256, size: d.file_size, remaining: g.remaining - 1, ...(fu ? { url: fu.url, verify: 'confira o SHA-256 do arquivo baixado' } : {}), note: fu ? 'arquivo hospedado pelo lojista (a plataforma nao armazena o binario)' : 'resgate registrado; sem URL de arquivo configurada pelo lojista' };
}
registerPublic([['GET', '/api/public/downloads/:token', (c) => redeemDownload(c.db, c.params.token, c.engine.now()) ?? { __notFound: true }]]);

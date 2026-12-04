// Publicidade patrocinada INTERNA (Q08, fonte 16/17): anunciantes (lojas) promovem seus proprios itens aprovados do marketplace dentro da propria plataforma.
// Revisao do Master; impressao/clique deduplicados por dia e por loja espectadora; cliques do proprio anunciante nao contam; limite de cliques da campanha.
// Cobranca: parametro `advertising/unit_price` (centavos por clique) INATIVO ate aprovacao; lancamento apenas SIMULADO. Nenhum anuncio externo, nenhuma midia paga de terceiros.
import { register } from './router.js';
import { S, rec, bad, int, oneOf, txt, newId, nowIso, paging } from './kit.js';
import { OP, A } from './opkit.js';
import { approved } from './commercial.js';

const day = (ms) => new Date(ms).toISOString().slice(0, 10);
const view = (r) => ({ id: r.id, listingId: r.listing_id, surface: r.surface, maxClicks: r.max_clicks, status: r.status, impressions: r.impressions, clicks: r.clicks, reviewNote: r.review_note, createdAt: r.created_at });
export function sponsoredFor(engine, viewer, kind) {
  const db = engine.db; const out = []; const d = day(engine.now());
  for (const c of db.prepare("SELECT c.* FROM ad_campaigns c JOIN market_listings l ON l.id=c.listing_id AND l.status='approved' WHERE c.status='active' AND c.store_id<>? ORDER BY c.created_at").all(viewer.id)) {
    if (kind && db.prepare('SELECT kind FROM market_listings WHERE id=?').get(c.listing_id).kind !== kind) continue;
    const r = db.prepare("INSERT OR IGNORE INTO ad_events(id,campaign_id,viewer_store_id,kind,day,at) VALUES (?,?,?,'impression',?,?)").run(newId('ade'), c.id, viewer.id, d, nowIso()); if (r.changes) db.prepare('UPDATE ad_campaigns SET impressions=impressions+1 WHERE id=?').run(c.id);
    out.push(c.listing_id);
  }
  return out;
}
register([
  ['POST', '/api/stores/:sid/ads/campaigns', (c) => { const s = S(c, 'commerce.write', 'apps'); const db = c.engine.db; const b = c.body ?? {}; const l = db.prepare("SELECT * FROM market_listings WHERE id=? AND owner_store_id=? AND status='approved'").get(String(b.listingId ?? ''), s.id); if (!l) throw bad('BAD_REQUEST', 'listingId: so itens aprovados da propria loja');
    const max = int(b.maxClicks, 'maxClicks', { min: 1, max: 100000 }); if (db.prepare("SELECT COUNT(*) n FROM ad_campaigns WHERE store_id=? AND status IN ('submitted','active')").get(s.id).n >= 5) throw bad('CONFLICT', 'limite de 5 campanhas em aberto');
    const id = newId('adc'); db.prepare("INSERT INTO ad_campaigns(id,store_id,listing_id,surface,max_clicks,status,created_by,created_at) VALUES (?,?,?,'market_catalog',?,'submitted',?,?)").run(id, s.id, l.id, max, c.principal.id, nowIso()); rec(c, s, 'ads.campaign.create', id); return view(db.prepare('SELECT * FROM ad_campaigns WHERE id=?').get(id)); }],
  ['GET', '/api/stores/:sid/ads/campaigns', (c) => { const s = S(c, 'commerce.read', 'apps'); return { items: c.engine.db.prepare('SELECT * FROM ad_campaigns WHERE store_id=? ORDER BY created_at DESC').all(s.id).map(view), billing: 'simulada; parametro advertising/unit_price inativo ate aprovacao do proprietario' }; }],
  ['POST', '/api/stores/:sid/ads/campaigns/:id/pause', (c) => { const s = S(c, 'commerce.write', 'apps'); const r = c.engine.db.prepare("UPDATE ad_campaigns SET status='paused' WHERE id=? AND store_id=? AND status='active'").run(c.params.id, s.id); if (!r.changes) throw bad('NOT_FOUND'); rec(c, s, 'ads.campaign.pause', c.params.id); return { status: 'paused' }; }],
  ['POST', '/api/stores/:sid/market/listings/:id/click', (c) => { const s = S(c, 'commerce.read', 'apps'); const db = c.engine.db; const camp = db.prepare("SELECT * FROM ad_campaigns WHERE listing_id=? AND status='active' AND store_id<>?").get(c.params.id, s.id); if (!camp) return { counted: false };
    const d = day(c.engine.now()); const r = db.prepare("INSERT OR IGNORE INTO ad_events(id,campaign_id,viewer_store_id,kind,day,at) VALUES (?,?,?,'click',?,?)").run(newId('ade'), camp.id, s.id, d, nowIso()); if (!r.changes) return { counted: false, reason: 'DUPLICATE_TODAY' };
    db.prepare('UPDATE ad_campaigns SET clicks=clicks+1 WHERE id=?').run(camp.id); const up = approved(db, 'advertising', 'unit_price', {}); let sim = null;
    if (up) { db.prepare('INSERT OR IGNORE INTO revenue_entries(id,store_id,source,ref,basis_cents,amount_cents,param_id,detail,at) VALUES (?,?,?,?,?,?,?,?,?)').run(newId('rev'), camp.store_id, 'advertising', `click:${camp.id}:${s.id}:${d}`, up.value, up.value, up.id, '{}', nowIso()); sim = up.value; }
    if (camp.clicks + 1 >= camp.max_clicks) db.prepare("UPDATE ad_campaigns SET status='exhausted' WHERE id=?").run(camp.id); return { counted: true, simulatedCents: sim }; }],
  ['GET', '/api/master/ads/campaigns', (c) => { OP(c); const st = c.q.status ? String(c.q.status) : null; const { limit, offset } = paging(c.q); return { items: c.engine.db.prepare(`SELECT * FROM ad_campaigns ${st ? 'WHERE status=?' : ''} ORDER BY created_at DESC LIMIT ? OFFSET ?`).all(...(st ? [st, limit, offset] : [limit, offset])).map((r) => ({ ...view(r), storeId: r.store_id })) }; }],
  ['POST', '/api/master/ads/campaigns/:id/review', (c) => { OP(c, true); const db = c.engine.db; const r = db.prepare('SELECT * FROM ad_campaigns WHERE id=?').get(c.params.id); if (!r) throw bad('NOT_FOUND'); const d = oneOf(c.body?.decision, ['approve', 'reject'], 'decision'); if (r.status !== 'submitted') throw bad('CONFLICT', 'somente campanhas enviadas');
    const note = txt(c.body?.note ?? '', 300, 'note', { empty: d === 'approve' }); db.prepare('UPDATE ad_campaigns SET status=?, review_note=? WHERE id=?').run(d === 'approve' ? 'active' : 'rejected', note, r.id); A(c, `master.ads.${d}`, r.id, note); return { id: r.id, status: d === 'approve' ? 'active' : 'rejected' }; }],
]);

// Q26 (biblioteca de temas + venda avulsa) e Q28 (App Store: proprios e de terceiros). Marketplace declarativo: NENHUM codigo de terceiro e executado.
// Fluxo: autor cria (rascunho) -> envia -> Master aprova/rejeita/suspende -> lojista adquire (licenca) -> aplica/instala.
// Preco/comissao: nada ativo ate o proprietario aprovar parametros (commercial_params). Pago sem gateway real: licenca `pending_payment`, sem cobranca (Q50 NO-GO).
import { register } from './router.js';
import { S, rec, bad, txt, int, oneOf, newId, nowIso, json, paging, tx } from './kit.js';
import { OP, A } from './opkit.js';
import { requireFeature } from '../featuregate.js';
import { PLANS, planOf } from '../entitlements.js';
import { approved, quoteCommission } from './commercial.js';
import { enqueueMarketEvent } from '../market-core.js';
import { sponsoredFor } from './ads.js';
import { catalog as themeCatalog } from '../themes-lib/index.js';

export const APP_SCOPES = Object.freeze(['products.read', 'orders.read', 'customers.read', 'storefront.banner', 'events.order_paid', 'events.order_refunded']);
const EVENTS = { 'events.order_paid': 'order.paid', 'events.order_refunded': 'order.refunded' };
const SLUG = /^[a-z0-9][a-z0-9-]{2,39}$/; const VER = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;
const CFG = { int: (v, d, f) => { if (!Number.isInteger(v) || v < (d.min ?? 0) || v > (d.max ?? 1_000_000)) throw bad('BAD_REQUEST', f); return v; }, bool: (v, d, f) => { if (typeof v !== 'boolean') throw bad('BAD_REQUEST', f); return v; }, text: (v, d, f) => { if (typeof v !== 'string' || !v.trim() || v.length > (d.max ?? 120) || /[<>]/.test(v)) throw bad('BAD_REQUEST', f); return v.trim(); } };
const https = (v, f) => { const u = txt(v, 300, f); if (!/^https:\/\/[^\s/]+\.[^\s/]+(\/[^\s]*)?$/.test(u) || /^https:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(u)) throw bad('BAD_REQUEST', f); return u; };
const G = (c, s, id) => requireFeature(c.engine, c.principal, s, id);

export function validateManifest(kind, m) {
  if (!m || typeof m !== 'object' || Array.isArray(m)) throw bad('BAD_REQUEST', 'manifest');
  if (kind === 'theme' || kind === 'template') {
    const f = themeCatalog().find((x) => x.id === m.family); const p = f?.presets.find((x) => x.id === m.preset); if (!p) throw bad('BAD_REQUEST', 'manifest: familia/variacao inexistente na biblioteca');
    return { family: f.id, preset: p.id, minPlan: m.minPlan == null ? null : oneOf(m.minPlan, PLANS, 'manifest.minPlan'), previewUrl: m.previewUrl == null ? null : https(m.previewUrl, 'previewUrl') };
  }
  const scopes = Array.isArray(m.scopes) ? [...new Set(m.scopes)] : []; if (!scopes.length || scopes.some((x) => !APP_SCOPES.includes(x))) throw bad('BAD_REQUEST', 'manifest.scopes');
  const config = {}; for (const [k, d] of Object.entries(m.config ?? {})) { if (!/^[a-zA-Z][a-zA-Z0-9]{0,29}$/.test(k) || !CFG[d?.type] || Object.keys(config).length >= 20) throw bad('BAD_REQUEST', `manifest.config.${k}`); config[k] = { type: d.type, ...(d.min != null ? { min: d.min } : {}), ...(d.max != null ? { max: d.max } : {}), ...(d.default !== undefined ? { default: CFG[d.type](d.default, d, `default.${k}`) } : {}), required: Boolean(d.required) }; }
  const minPlan = m.minPlan == null ? null : oneOf(m.minPlan, PLANS, 'manifest.minPlan');
  return { scopes, minPlan, config, endpointUrl: m.endpointUrl == null ? null : https(m.endpointUrl, 'endpointUrl'), privacyUrl: https(m.privacyUrl, 'privacyUrl') };
}
const pub = (l, db) => ({ id: l.id, kind: l.kind, slug: l.slug, name: l.name, summary: l.summary, version: l.version, firstParty: Boolean(l.first_party), pricing: l.pricing, authorPriceCents: l.pricing === 'paid' ? l.author_price_cents : 0, status: l.status, manifest: json(l.manifest, {}), acquirable: l.status === 'approved' && (l.pricing === 'free' || Boolean(priceSource(l) && approved(db, priceSource(l), 'unit_price') || approved(db, commSource(l), 'commission'))) });
const priceSource = (l) => (l.kind === 'theme' ? 'themes' : l.kind === 'template' ? 'templates' : l.first_party ? 'apps_own' : null);
const commSource = (l) => (l.kind === 'app' ? 'apps_third_party' : 'themes');
const nf = (x) => { if (!x) throw bad('NOT_FOUND'); return x; };

function create(c, { ownerOrg, ownerStore, firstParty, store = null }) {
  const b = c.body ?? {}; if (store && !firstParty && b.pricing === 'paid' && b.kind !== 'app') requireFeature(c.engine, c.principal, store, 'q26.standalone_sale'); const kind = oneOf(b.kind, ['theme', 'template', 'app'], 'kind'); const slug = String(b.slug ?? ''); if (!SLUG.test(slug)) throw bad('BAD_REQUEST', 'slug'); const version = String(b.version ?? '1.0.0'); if (!VER.test(version)) throw bad('BAD_REQUEST', 'version');
  const pricing = oneOf(b.pricing ?? 'free', ['free', 'paid'], 'pricing'); const price = pricing === 'paid' ? int(b.authorPriceCents, 'authorPriceCents', { min: 1, max: 100_000_00 }) : 0; const manifest = validateManifest(kind, b.manifest); const id = newId('mkt'); const now = nowIso();
  try { c.engine.db.prepare('INSERT INTO market_listings(id,kind,slug,owner_org_id,owner_store_id,first_party,name,summary,version,pricing,author_price_cents,manifest,status,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, kind, slug, ownerOrg, ownerStore, firstParty ? 1 : 0, txt(b.name, 80, 'name'), txt(b.summary ?? '', 300, 'summary', { empty: true }), version, pricing, price, JSON.stringify(manifest), firstParty ? 'approved' : 'draft', c.principal.id, now, now); } catch (e) { if (/UNIQUE/.test(String(e.message))) throw bad('CONFLICT', 'slug ja usado'); throw e; }
  return pub(c.engine.db.prepare('SELECT * FROM market_listings WHERE id=?').get(id), c.engine.db);
}
const mine = (c, s, id) => nf(c.engine.db.prepare('SELECT * FROM market_listings WHERE id=? AND owner_store_id=?').get(id, s.id));
register([
  // --- autoria (lojista/desenvolvedor) ---
  ['POST', '/api/stores/:sid/market/listings', (c) => { const s = S(c, 'commerce.write', 'apps'); G(c, s, c.body?.kind === 'app' ? 'q28.app_publish' : 'q26.theme_store'); const r = create(c, { ownerOrg: s.org_id, ownerStore: s.id, firstParty: false, store: s }); rec(c, s, 'market.listing.create', r.id); return r; }],
  ['GET', '/api/stores/:sid/market/listings', (c) => { const s = S(c, 'commerce.read', 'apps'); return { items: c.engine.db.prepare('SELECT * FROM market_listings WHERE owner_store_id=? ORDER BY created_at DESC').all(s.id).map((l) => pub(l, c.engine.db)) }; }],
  ['PUT', '/api/stores/:sid/market/listings/:id', (c) => { const s = S(c, 'commerce.write', 'apps'); const l = mine(c, s, c.params.id); if (!['draft', 'rejected'].includes(l.status)) throw bad('CONFLICT', 'so rascunho ou rejeitado pode ser editado'); const b = c.body ?? {};
    const manifest = b.manifest === undefined ? json(l.manifest, {}) : validateManifest(l.kind, b.manifest); const ver = b.version === undefined ? l.version : String(b.version); if (!VER.test(ver)) throw bad('BAD_REQUEST', 'version');
    c.engine.db.prepare("UPDATE market_listings SET name=?, summary=?, version=?, manifest=?, status='draft', updated_at=? WHERE id=?").run(b.name === undefined ? l.name : txt(b.name, 80, 'name'), b.summary === undefined ? l.summary : txt(b.summary, 300, 'summary', { empty: true }), ver, JSON.stringify(manifest), nowIso(), l.id); rec(c, s, 'market.listing.update', l.id); return pub(c.engine.db.prepare('SELECT * FROM market_listings WHERE id=?').get(l.id), c.engine.db); }],
  ['POST', '/api/stores/:sid/market/listings/:id/submit', (c) => { const s = S(c, 'commerce.write', 'apps'); const l = mine(c, s, c.params.id); G(c, s, l.kind === 'app' ? 'q28.app_publish' : 'q26.theme_store'); if (!['draft', 'rejected'].includes(l.status)) throw bad('CONFLICT', 'estado invalido'); c.engine.db.prepare("UPDATE market_listings SET status='submitted', updated_at=? WHERE id=?").run(nowIso(), l.id); rec(c, s, 'market.listing.submit', l.id); return { id: l.id, status: 'submitted' }; }],
  // --- Master: revisao e itens proprios ---
  ['GET', '/api/master/market/listings', (c) => { OP(c); const st = c.q.status ? String(c.q.status) : null; const { limit, offset } = paging(c.q); return { items: c.engine.db.prepare(`SELECT * FROM market_listings ${st ? 'WHERE status=?' : ''} ORDER BY updated_at DESC LIMIT ? OFFSET ?`).all(...(st ? [st, limit, offset] : [limit, offset])).map((l) => pub(l, c.engine.db)) }; }],
  ['POST', '/api/master/market/listings', (c) => { OP(c, true); const r = create(c, { ownerOrg: c.principal.orgId, ownerStore: null, firstParty: true }); A(c, 'master.market.create', r.id); return r; }],
  ['POST', '/api/master/market/listings/:id/review', (c) => { OP(c, true); const db = c.engine.db; const l = nf(db.prepare('SELECT * FROM market_listings WHERE id=?').get(c.params.id)); const d = oneOf(c.body?.decision, ['approve', 'reject', 'suspend'], 'decision'); const note = txt(c.body?.note ?? '', 300, 'note', { empty: d === 'approve' });
    if (d === 'approve' && l.status !== 'submitted' && l.status !== 'suspended') throw bad('CONFLICT', 'somente itens enviados/suspensos'); if (d === 'reject' && l.status !== 'submitted') throw bad('CONFLICT', 'somente itens enviados');
    db.prepare('UPDATE market_listings SET status=?, review_note=?, updated_at=? WHERE id=?').run({ approve: 'approved', reject: 'rejected', suspend: 'suspended' }[d], note, nowIso(), l.id); A(c, `master.market.${d}`, l.id, note); return { id: l.id, status: { approve: 'approved', reject: 'rejected', suspend: 'suspended' }[d] }; }],
  // --- lojista: vitrine, licenca, instalar/aplicar ---
  ['GET', '/api/stores/:sid/market/catalog', (c) => { const s = S(c, 'commerce.read', 'apps'); const k = c.q.kind ? oneOf(String(c.q.kind), ['theme', 'template', 'app'], 'kind') : null; const db = c.engine.db;
    const spons = new Set(sponsoredFor(c.engine, s, k)); const rows = db.prepare(`SELECT * FROM market_listings WHERE status='approved' ${k ? 'AND kind=?' : ''} ORDER BY first_party DESC, name`).all(...(k ? [k] : []));
    rows.sort((a, b) => Number(spons.has(b.id)) - Number(spons.has(a.id)));
    return { items: rows.map((l) => ({ ...pub(l, db), sponsored: spons.has(l.id), licensed: db.prepare("SELECT state FROM market_licenses WHERE store_id=? AND listing_id=?").get(s.id, l.id)?.state ?? null })) }; }],
  ['POST', '/api/stores/:sid/market/listings/:id/acquire', (c) => { const s = S(c, 'commerce.write', 'apps'); const db = c.engine.db; const l = nf(db.prepare("SELECT * FROM market_listings WHERE id=? AND status='approved'").get(c.params.id)); if (db.prepare('SELECT 1 FROM market_licenses WHERE store_id=? AND listing_id=?').get(s.id, l.id)) throw bad('CONFLICT', 'ja adquirido');
    if (l.owner_store_id === s.id) throw bad('CONFLICT', 'item proprio');
    const mp = json(l.manifest, {}).minPlan; if (mp && !s.master && PLANS.indexOf(planOf(s)) < PLANS.indexOf(mp)) throw bad('PLAN_LIMIT', 'exclusividade por plano (Q28)', { minPlan: mp });
    let state = 'granted'; let price = 0; let sim = null;
    if (l.pricing === 'paid') { const src = priceSource(l) ?? commSource(l); const priced = approved(db, src, 'unit_price') || approved(db, commSource(l), 'commission'); if (!priced) throw bad('CONFLICT', 'PRICE_PENDING_OWNER: parametros comerciais ainda nao aprovados pelo proprietario', { reason: 'PRICE_PENDING_OWNER' }); state = 'pending_payment'; price = l.author_price_cents;
      const q = quoteCommission(db, commSource(l), price, {}); if (q.active) { db.prepare('INSERT OR IGNORE INTO revenue_entries(id,store_id,source,ref,basis_cents,amount_cents,param_id,detail,at) VALUES (?,?,?,?,?,?,?,?,?)').run(newId('rev'), s.id, commSource(l), `lic:${l.id}`, q.basisCents, q.amountCents, q.param, '{}', nowIso()); sim = q.amountCents; } }
    const id = newId('mlc'); db.prepare('INSERT INTO market_licenses(id,store_id,listing_id,state,price_cents,scopes,created_at) VALUES (?,?,?,?,?,?,?)').run(id, s.id, l.id, state, price, '[]', nowIso()); rec(c, s, 'market.acquire', l.id, state);
    return { id, listingId: l.id, state, priceCents: price, simulatedPlatformCents: sim, note: state === 'pending_payment' ? 'Sem cobranca real (Q50 NO-GO): a licenca so e liberada quando houver pagamento autenticado.' : 'Licenca concedida.' }; }],
  ['POST', '/api/stores/:sid/market/listings/:id/apply-theme', (c) => { const s = S(c, 'commerce.write', 'themes'); const db = c.engine.db; const l = nf(db.prepare("SELECT * FROM market_listings WHERE id=? AND status='approved' AND kind IN ('theme','template')").get(c.params.id)); const lic = db.prepare("SELECT state FROM market_licenses WHERE store_id=? AND listing_id=?").get(s.id, l.id);
    if (lic?.state === 'pending_payment') throw bad('CONFLICT', 'LICENSE_PENDING_PAYMENT'); if (!lic && !(l.first_party && l.pricing === 'free')) throw bad('CONFLICT', 'LICENSE_REQUIRED'); const m = json(l.manifest, {}); const id = newId('thm');
    db.prepare('INSERT INTO store_themes(id,store_id,name,family,preset,created_by,created_at) VALUES (?,?,?,?,?,?,?)').run(id, s.id, `${l.name}`.slice(0, 80), m.family, m.preset, c.principal.id, nowIso()); rec(c, s, 'market.theme.apply', l.id); return { themeId: id, family: m.family, preset: m.preset }; }],
  ['POST', '/api/stores/:sid/market/listings/:id/install', (c) => { const s = S(c, 'commerce.write', 'apps'); const db = c.engine.db; const l = nf(db.prepare("SELECT * FROM market_listings WHERE id=? AND status='approved' AND kind='app'").get(c.params.id)); const lic = db.prepare('SELECT state FROM market_licenses WHERE store_id=? AND listing_id=?').get(s.id, l.id);
    if (!lic && !(l.first_party && l.pricing === 'free')) throw bad('CONFLICT', 'LICENSE_REQUIRED'); if (lic?.state !== undefined && lic.state !== 'granted') throw bad('CONFLICT', 'LICENSE_NOT_ACTIVE'); const m = json(l.manifest, {}); const consent = Array.isArray(c.body?.consentScopes) ? [...c.body.consentScopes].sort() : [];
    if (JSON.stringify(consent) !== JSON.stringify([...m.scopes].sort())) throw bad('BAD_REQUEST', 'o lojista deve consentir exatamente nos escopos declarados', { scopes: m.scopes });
    const cfg = c.body?.config ?? {}; if (typeof cfg !== 'object' || Array.isArray(cfg)) throw bad('BAD_REQUEST', 'config'); const out = {}; for (const k of Object.keys(cfg)) if (!(k in m.config)) throw bad('BAD_REQUEST', `config.${k} desconhecido`);
    for (const [k, d] of Object.entries(m.config)) { const v = cfg[k] === undefined ? d.default : cfg[k]; if (v === undefined) { if (d.required) throw bad('BAD_REQUEST', `config.${k} obrigatorio`); continue; } out[k] = CFG[d.type](v, d, `config.${k}`); }
    db.prepare('INSERT INTO market_app_installs(store_id,listing_id,config,enabled,installed_at) VALUES (?,?,?,1,?) ON CONFLICT(store_id,listing_id) DO UPDATE SET config=excluded.config, enabled=1').run(s.id, l.id, JSON.stringify(out), nowIso()); db.prepare("UPDATE market_licenses SET scopes=? WHERE store_id=? AND listing_id=?").run(JSON.stringify(consent), s.id, l.id); rec(c, s, 'market.app.install', l.id); return { listingId: l.id, config: out, scopes: consent, delivery: 'queued-only: nenhum evento e enviado a terceiros ate autorizacao' }; }],
  ['POST', '/api/stores/:sid/market/listings/:id/uninstall', (c) => { const s = S(c, 'commerce.write', 'apps'); const r = c.engine.db.prepare('DELETE FROM market_app_installs WHERE store_id=? AND listing_id=?').run(s.id, c.params.id); if (!r.changes) throw bad('NOT_FOUND'); rec(c, s, 'market.app.uninstall', c.params.id); return { removed: true }; }],
  ['GET', '/api/stores/:sid/market/installed', (c) => { const s = S(c, 'commerce.read', 'apps'); const db = c.engine.db; return { items: db.prepare('SELECT i.*, l.name, l.version, l.status FROM market_app_installs i JOIN market_listings l ON l.id=i.listing_id WHERE i.store_id=?').all(s.id).map((r) => ({ listingId: r.listing_id, name: r.name, version: r.version, listingStatus: r.status, config: json(r.config, {}), enabled: Boolean(r.enabled) })), licenses: db.prepare('SELECT id, listing_id listingId, state, price_cents priceCents FROM market_licenses WHERE store_id=?').all(s.id) }; }],
  ['GET', '/api/stores/:sid/market/outbox', (c) => { const s = S(c, 'commerce.read', 'apps'); return { items: c.engine.db.prepare('SELECT id, listing_id listingId, event, state, at FROM market_app_outbox WHERE store_id=? ORDER BY id DESC LIMIT 100').all(s.id) }; }],
]);
export { enqueueMarketEvent };

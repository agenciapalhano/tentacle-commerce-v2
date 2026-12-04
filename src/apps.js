// Commerce App Store (R01 secao 8): 15 apps com manifesto, esquema de configuracao validado, escopos, versoes, ciclo de vida
// (instalar/configurar/atualizar/desativar/remover/revogar/rollback), logs e regras executadas no BACKEND.
// HONESTIDADE: os apps rodam no motor local. Nenhuma mensagem (e-mail/SMS/WhatsApp) e enviada: ficam na fila "queued" ate haver canal homologado.
import { loadStore } from './tenancy.js';
import fs from 'node:fs';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { requireCap, entitled } from './entitlements.js';
import { enqueueMarketEvent } from './market-core.js';

const CATALOG = JSON.parse(fs.readFileSync(new URL('../catalog/apps.json', import.meta.url), 'utf8')).apps;
const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const byId = (id) => CATALOG.find((a) => a.id === id);
const SKU = /^[A-Za-z0-9][A-Za-z0-9._\-]{0,39}$/;
const store = (engine, principal, id, action) => loadStore(engine, principal, id, action, 'apps');
const cmpVer = (a, b) => { const x = a.split('.').map(Number); const y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
const latest = (m) => m.versions.map((v) => v.version).sort(cmpVer).at(-1);

// ---------------- validacao de configuracao por tipo ----------------
const int = (v, lo, hi, f) => { if (!Number.isInteger(v) || v < lo || v > hi) throw bad('BAD_REQUEST', f); return v; };
const text = (v, max, f) => { if (typeof v !== 'string' || !v.trim() || v.length > max || /[<>]/.test(v)) throw bad('BAD_REQUEST', f); return v.trim(); };
const sku = (v, f) => { if (typeof v !== 'string' || !SKU.test(v)) throw bad('BAD_REQUEST', f); return v; };
const TYPES = {
  int: (v, d, f) => int(v, d.min ?? 0, d.max ?? 1_000_000, f), bps: (v, d, f) => int(v, d.min ?? 0, d.max ?? 10_000, f), cents: (v, d, f) => int(v, d.min ?? 0, d.max ?? 100_000_000, f),
  bool: (v, d, f) => { if (typeof v !== 'boolean') throw bad('BAD_REQUEST', f); return v; }, text: (v, d, f) => text(v, 120, f), sku: (v, d, f) => sku(v, f),
  tiers: (v, d, f) => { if (!Array.isArray(v) || !v.length || v.length > 10) throw bad('BAD_REQUEST', f); const out = v.map((t) => ({ minCents: int(t?.minCents, 1, 100_000_000, f), discountBps: int(t?.discountBps, 1, 10_000, f) })); if (new Set(out.map((t) => t.minCents)).size !== out.length) throw bad('BAD_REQUEST', `${f} duplicado`); return out.sort((a, b) => a.minCents - b.minCents); },
  bundles: (v, d, f) => { if (!Array.isArray(v) || !v.length || v.length > 10) throw bad('BAD_REQUEST', f); return v.map((b) => { if (!Array.isArray(b?.skus) || b.skus.length < 2 || b.skus.length > 5) throw bad('BAD_REQUEST', f); return { skus: b.skus.map((x) => sku(x, f)), discountBps: int(b.discountBps, 1, 10_000, f) }; }); },
  suggestions: (v, d, f) => { if (!Array.isArray(v) || !v.length || v.length > 12) throw bad('BAD_REQUEST', f); return v.map((x) => ({ sku: sku(x?.sku, f), label: text(x?.label, 80, f) })); },
  banners: (v, d, f) => { if (!Array.isArray(v) || !v.length || v.length > 5) throw bad('BAD_REQUEST', f); return v.map((x) => ({ text: text(x?.text, 140, f), href: x?.href == null ? null : (/^\/[\w\-/]{0,100}$/.test(x.href) ? x.href : (() => { throw bad('BAD_REQUEST', `${f}.href`); })()) })); },
  bumps: (v, d, f) => { if (!Array.isArray(v) || !v.length || v.length > 3) throw bad('BAD_REQUEST', f); return v.map((b) => ({ id: text(b?.id, 30, f), sku: sku(b?.sku, f), label: text(b?.label, 80, f), discountBps: int(b?.discountBps ?? 0, 0, 10_000, f) })); },
};
function validateConfig(m, config, versionDefaults = {}) {
  if (config == null || typeof config !== 'object' || Array.isArray(config)) throw bad('BAD_REQUEST', 'config');
  const known = Object.keys(m.config); for (const k of Object.keys(config)) if (!known.includes(k)) throw bad('BAD_REQUEST', `config.${k} desconhecido`);
  const out = {};
  for (const [k, d] of Object.entries(m.config)) {
    let v = config[k]; if (v === undefined) v = k in versionDefaults ? versionDefaults[k] : d.default;
    if (v === undefined) { if (d.required) throw bad('BAD_REQUEST', `config.${k} obrigatorio`); continue; }
    out[k] = TYPES[d.type](v, d, `config.${k}`);
  }
  return out;
}
const defaultsUpTo = (m, ver) => Object.assign({}, ...m.versions.filter((v) => cmpVer(v.version, ver) <= 0).map((v) => v.adds ?? {}));
const log = (engine, s, appId, event, detail = null) => engine.db.prepare('INSERT INTO app_logs(store_id,app_id,event,detail,at) VALUES (?,?,?,?,?)').run(s.id, appId, event, detail, nowIso());
const shape = (r, m) => ({ appId: r.app_id, name: m.name, version: r.version, status: r.status, config: JSON.parse(r.config), scopes: JSON.parse(r.scopes), slot: m.slot, previousVersion: r.prev_version, installedAt: r.installed_at, updatedAt: r.updated_at });
const row = (engine, s, appId) => engine.db.prepare('SELECT * FROM app_installs WHERE store_id=? AND app_id=?').get(s.id, appId);

export function catalog(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read');
  const inst = new Map(engine.db.prepare('SELECT * FROM app_installs WHERE store_id=?').all(s.id).map((r) => [r.app_id, r]));
  return CATALOG.map((m) => {
    const e = entitled(s, m.cap);
    return { id: m.id, name: m.name, slot: m.slot, scopes: m.scopes, latestVersion: latest(m), available: e.allowed, unavailableReason: e.allowed ? null : e.reason, installed: inst.has(m.id) ? { version: inst.get(m.id).version, status: inst.get(m.id).status } : null, config: Object.fromEntries(Object.entries(m.config).map(([k, d]) => [k, { type: d.type, required: Boolean(d.required) }])) };
  });
}
export function listInstalled(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read');
  return engine.db.prepare('SELECT * FROM app_installs WHERE store_id=? ORDER BY installed_at').all(s.id).map((r) => shape(r, byId(r.app_id)));
}
export function install(engine, principal, storeId, appId, config = {}) {
  const s = store(engine, principal, storeId, 'commerce.write'); const m = byId(appId); if (!m) throw bad('NOT_FOUND', 'app');
  if (engine.db.prepare("SELECT 1 FROM master_app_review WHERE app_id=? AND status='suspended'").get(appId)) throw bad('CONFLICT', 'APP_SUSPENDED_BY_OPERATOR');
  requireCap(engine, principal, s, m.cap);
  const cur = row(engine, s, appId);
  if (cur && cur.status !== 'removed') { if (cur.status === 'revoked') throw bad('CONFLICT', 'APP_REVOKED_REINSTALL_AFTER_UNINSTALL'); throw bad('CONFLICT', 'APP_ALREADY_INSTALLED'); }
  const v = latest(m); const cfg = validateConfig(m, config, defaultsUpTo(m, v));
  engine.db.prepare("INSERT INTO app_installs(store_id,app_id,version,prev_version,prev_config,status,config,scopes,installed_at,updated_at) VALUES (?,?,?,NULL,NULL,'enabled',?,?,?,?) ON CONFLICT(store_id,app_id) DO UPDATE SET version=excluded.version, prev_version=NULL, prev_config=NULL, status='enabled', config=excluded.config, scopes=excluded.scopes, installed_at=excluded.installed_at, updated_at=excluded.updated_at")
    .run(s.id, appId, v, JSON.stringify(cfg), JSON.stringify(m.scopes), nowIso(), nowIso());
  log(engine, s, appId, 'install', `v${v}`); audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'app.install', resource: `${s.id}:${appId}`, decision: 'allow', now: engine.now() });
  return shape(row(engine, s, appId), m);
}
const need = (engine, s, appId, ok = ['enabled', 'disabled']) => { const r = row(engine, s, appId); if (!r || !ok.includes(r.status)) throw bad(r ? 'CONFLICT' : 'NOT_FOUND', r ? `app ${r.status}` : 'app nao instalado'); return r; };
export function configure(engine, principal, storeId, appId, config) {
  const s = store(engine, principal, storeId, 'commerce.write'); const m = byId(appId); if (!m) throw bad('NOT_FOUND'); const r = need(engine, s, appId); requireCap(engine, principal, s, m.cap);
  const cfg = validateConfig(m, config, defaultsUpTo(m, r.version));
  engine.db.prepare('UPDATE app_installs SET config=?, updated_at=? WHERE store_id=? AND app_id=?').run(JSON.stringify(cfg), nowIso(), s.id, appId); log(engine, s, appId, 'configure');
  return shape(row(engine, s, appId), m);
}
export function setEnabled(engine, principal, storeId, appId, enabled) {
  const s = store(engine, principal, storeId, 'commerce.write'); const m = byId(appId); if (!m) throw bad('NOT_FOUND'); need(engine, s, appId); if (enabled) requireCap(engine, principal, s, m.cap);
  engine.db.prepare('UPDATE app_installs SET status=?, updated_at=? WHERE store_id=? AND app_id=?').run(enabled ? 'enabled' : 'disabled', nowIso(), s.id, appId); log(engine, s, appId, enabled ? 'enable' : 'disable');
  return shape(row(engine, s, appId), m);
}
export function upgrade(engine, principal, storeId, appId) {
  const s = store(engine, principal, storeId, 'commerce.write'); const m = byId(appId); if (!m) throw bad('NOT_FOUND'); const r = need(engine, s, appId); requireCap(engine, principal, s, m.cap);
  const to = latest(m); if (cmpVer(to, r.version) <= 0) throw bad('CONFLICT', 'ALREADY_LATEST');
  const cfg = validateConfig(m, { ...JSON.parse(r.config) }, defaultsUpTo(m, to)); // migra: acrescenta defaults da versao nova e revalida
  engine.db.prepare('UPDATE app_installs SET version=?, prev_version=?, prev_config=?, config=?, updated_at=? WHERE store_id=? AND app_id=?').run(to, r.version, r.config, JSON.stringify(cfg), nowIso(), s.id, appId);
  log(engine, s, appId, 'upgrade', `${r.version}->${to}`); audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'app.upgrade', resource: `${s.id}:${appId}`, decision: 'allow', now: engine.now() });
  return shape(row(engine, s, appId), m);
}
export function rollbackApp(engine, principal, storeId, appId) {
  const s = store(engine, principal, storeId, 'commerce.write'); const m = byId(appId); if (!m) throw bad('NOT_FOUND'); const r = need(engine, s, appId);
  if (!r.prev_version) throw bad('NOTHING_TO_ROLLBACK', 'sem versao anterior');
  engine.db.prepare('UPDATE app_installs SET version=?, config=?, prev_version=NULL, prev_config=NULL, updated_at=? WHERE store_id=? AND app_id=?').run(r.prev_version, r.prev_config, nowIso(), s.id, appId);
  log(engine, s, appId, 'rollback', `${r.version}->${r.prev_version}`); return shape(row(engine, s, appId), m);
}
export function uninstall(engine, principal, storeId, appId) {
  const s = store(engine, principal, storeId, 'commerce.write'); const m = byId(appId); if (!m) throw bad('NOT_FOUND'); need(engine, s, appId, ['enabled', 'disabled', 'revoked']);
  engine.db.prepare('DELETE FROM app_installs WHERE store_id=? AND app_id=?').run(s.id, appId); log(engine, s, appId, 'uninstall', 'config removida; historico (ledger, avaliacoes) preservado');
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'app.uninstall', resource: `${s.id}:${appId}`, decision: 'allow', now: engine.now() });
  return { appId, removed: true };
}
// Revogacao: acao critica (MFA). O app perde os escopos e deixa de executar imediatamente; so volta apos remover e reinstalar.
export function revoke(engine, principal, storeId, appId) {
  const s = store(engine, principal, storeId, 'commerce.read'); engine._assert(principal, 'commerce.publish', { orgId: s.org_id, critical: true }); const m = byId(appId); if (!m) throw bad('NOT_FOUND'); need(engine, s, appId, ['enabled', 'disabled']);
  engine.db.prepare("UPDATE app_installs SET status='revoked', scopes='[]', updated_at=? WHERE store_id=? AND app_id=?").run(nowIso(), s.id, appId); log(engine, s, appId, 'revoke', 'escopos removidos');
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'app.revoke', resource: `${s.id}:${appId}`, decision: 'allow', now: engine.now() });
  return shape(row(engine, s, appId), m);
}
export function appLogs(engine, principal, storeId, appId) {
  const s = store(engine, principal, storeId, 'commerce.read');
  return appId
    ? engine.db.prepare('SELECT app_id appId, event, detail, at FROM app_logs WHERE store_id=? AND app_id=? ORDER BY rowid DESC LIMIT 200').all(s.id, appId)
    : engine.db.prepare('SELECT app_id appId, event, detail, at FROM app_logs WHERE store_id=? ORDER BY rowid DESC LIMIT 200').all(s.id);
}

// ---------------- execucao das regras (usado pelo checkout; so apps habilitados, nunca revogados) ----------------
export const appConfig = (engine, s, appId) => { const r = row(engine, s, appId); return r && r.status === 'enabled' ? JSON.parse(r.config) : null; };
// lines: [{sku, qty, unitCents}] ja com preco do catalogo. Retorna descontos por app, frete gratis e mensagens de progresso.
export function evaluate(engine, s, lines, subtotal) {
  const out = { discounts: [], freeShipping: false, messages: [], suggestions: [], banners: [] };
  const bySku = new Map(); for (const l of lines) bySku.set(l.sku, (bySku.get(l.sku) ?? 0) + l.qty);
  const dp = appConfig(engine, s, 'desconto-progressivo');
  if (dp) {
    const hit = [...dp.tiers].reverse().find((t) => subtotal >= t.minCents); const next = dp.tiers.find((t) => subtotal < t.minCents);
    if (hit) out.discounts.push({ app: 'desconto-progressivo', label: `${hit.discountBps / 100}% de desconto progressivo`, cents: Math.floor((subtotal * hit.discountBps) / 10_000), exclusive: dp.stackWithCoupon === false });
    if (next) out.messages.push({ app: 'desconto-progressivo', missingCents: next.minCents - subtotal, text: `Faltam ${next.minCents - subtotal} centavos para ${next.discountBps / 100}% de desconto` });
  }
  const cj = appConfig(engine, s, 'compre-junto');
  if (cj) for (const b of cj.bundles) {
    const sets = Math.min(...b.skus.map((k) => bySku.get(k) ?? 0)); if (sets < 1) continue;
    const base = b.skus.reduce((a, k) => a + (lines.find((l) => l.sku === k)?.unitCents ?? 0), 0) * sets;
    out.discounts.push({ app: 'compre-junto', label: `Compre junto: ${b.skus.join(' + ')}`, cents: Math.floor((base * b.discountBps) / 10_000), exclusive: false });
  }
  const bg = appConfig(engine, s, 'compre-e-ganhe');
  if (bg) { const qty = bySku.get(bg.sku) ?? 0; const free = Math.floor(qty / (bg.buy + bg.get)) * bg.get + Math.max(0, (qty % (bg.buy + bg.get)) - bg.buy); const u = lines.find((l) => l.sku === bg.sku)?.unitCents ?? 0; if (free > 0) out.discounts.push({ app: 'compre-e-ganhe', label: `Compre ${bg.buy} e ganhe ${bg.get}`, cents: free * u, exclusive: false }); }
  const fg = appConfig(engine, s, 'frete-gratis-progressivo');
  if (fg) { if (subtotal >= fg.thresholdCents) { out.freeShipping = true; out.messages.push({ app: 'frete-gratis-progressivo', missingCents: 0, text: 'Frete gratis liberado' }); } else out.messages.push({ app: 'frete-gratis-progressivo', missingCents: fg.thresholdCents - subtotal, text: `Faltam ${fg.thresholdCents - subtotal} centavos para frete gratis` }); }
  for (const id of ['sugestoes', 'cross-sell']) { const c = appConfig(engine, s, id); if (c) out.suggestions.push(...c.items.filter((i) => !bySku.has(i.sku)).map((i) => ({ ...i, app: id }))); }
  const bn = appConfig(engine, s, 'banners'); if (bn) out.banners.push(...bn.banners);
  return out;
}

// ---------------- cashback / fidelidade (ledger por cliente; recompensa so apos pedido pago; estornada no reembolso) ----------------
export function onOrderPaid(engine, s, { orderId, totalCents, customerEmail }) {
  try { enqueueMarketEvent(engine, s, 'order.paid', { orderId, totalCents }); } catch { /* fila de apps de terceiros nunca bloqueia a venda */ }
  if (!customerEmail) return [];
  const who = customerEmail.toLowerCase(); const made = []; const at = nowIso();
  const cb = appConfig(engine, s, 'cashback'); const fl = appConfig(engine, s, 'fidelidade');
  const ins = (program, amount) => { if (amount > 0) { engine.db.prepare("INSERT INTO rewards_ledger(id,store_id,customer,program,kind,amount,order_id,at) VALUES (?,?,?,?, 'earn',?,?,?)").run(newId('rwd'), s.id, who, program, amount, orderId, at); made.push({ program, amount }); } };
  if (cb) ins('cashback', Math.floor((totalCents * cb.bps) / 10_000));
  if (fl) ins('points', Math.floor(totalCents / 100) * fl.pointsPerReal);
  return made;
}
export function onRefund(engine, s, { orderId, refundCents, totalCents }) {
  for (const e of engine.db.prepare("SELECT * FROM rewards_ledger WHERE store_id=? AND order_id=? AND kind='earn'").all(s.id, orderId)) {
    const done = engine.db.prepare("SELECT COALESCE(SUM(amount),0) t FROM rewards_ledger WHERE order_id=? AND program=? AND kind='reverse'").get(orderId, e.program).t;
    const target = Math.min(e.amount, Math.ceil((e.amount * (refundCents + 0)) / totalCents)); // proporcional ao valor devolvido, arredondado para cima (nunca paga a mais)
    const give = Math.min(target, e.amount - done); if (give > 0) engine.db.prepare("INSERT INTO rewards_ledger(id,store_id,customer,program,kind,amount,order_id,at) VALUES (?,?,?,?, 'reverse',?,?,?)").run(newId('rwd'), s.id, e.customer, e.program, give, orderId, nowIso());
  }
}
export function walletOf(engine, principal, storeId, customer) {
  const s = store(engine, principal, storeId, 'commerce.read'); const who = String(customer ?? '').toLowerCase(); if (!who) throw bad('BAD_REQUEST', 'customer');
  const bal = (program) => engine.db.prepare("SELECT COALESCE(SUM(CASE kind WHEN 'earn' THEN amount ELSE -amount END),0) b FROM rewards_ledger WHERE store_id=? AND customer=? AND program=?").get(s.id, who, program).b;
  return { customer: who, cashbackCents: bal('cashback'), points: bal('points') };
}

// ---------------- avaliacoes (so compra verificada; moderacao antes de publicar) ----------------
export function submitReview(engine, principal, storeId, { orderId, sku: sk, rating, body, author }) {
  const s = store(engine, principal, storeId, 'commerce.write'); const c = appConfig(engine, s, 'avaliacoes'); if (!c) throw bad('CONFLICT', 'APP_NOT_ENABLED');
  const o = engine.db.prepare("SELECT * FROM orders WHERE id=? AND store_id=? AND status IN ('paid')").get(orderId, s.id); if (!o) throw bad('BAD_REQUEST', 'REVIEW_REQUIRES_PAID_ORDER');
  if (!JSON.parse(o.items).some((i) => i.sku === sk)) throw bad('BAD_REQUEST', 'REVIEW_SKU_NOT_IN_ORDER');
  int(rating, 1, 5, 'rating'); const t = text(body, 1000, 'body'); const a = text(author ?? 'Cliente', 60, 'author');
  if (engine.db.prepare('SELECT 1 FROM reviews WHERE store_id=? AND order_id=? AND sku=?').get(s.id, o.id, sk)) throw bad('CONFLICT', 'REVIEW_ALREADY_SUBMITTED');
  const id = newId('rev'); engine.db.prepare("INSERT INTO reviews(id,store_id,order_id,sku,rating,body,author,status,at) VALUES (?,?,?,?,?,?,?,'pending',?)").run(id, s.id, o.id, sk, rating, t, a, nowIso());
  return { id, status: 'pending', verifiedPurchase: true };
}
export function moderateReview(engine, principal, storeId, id, decision) {
  const s = store(engine, principal, storeId, 'commerce.write'); if (!['approved', 'rejected'].includes(decision)) throw bad('BAD_REQUEST', 'decision');
  const r = engine.db.prepare('SELECT * FROM reviews WHERE id=? AND store_id=?').get(id, s.id); if (!r) throw bad('NOT_FOUND');
  engine.db.prepare('UPDATE reviews SET status=? WHERE id=?').run(decision, id); return { id, status: decision };
}
export function listReviews(engine, principal, storeId, { sku: sk, status = 'approved' } = {}) {
  const s = store(engine, principal, storeId, 'commerce.read'); if (!['approved', 'pending', 'rejected'].includes(status)) throw bad('BAD_REQUEST', 'status');
  const items = engine.db.prepare("SELECT r.id, r.sku, r.rating, r.body, r.author, r.status, r.at, CASE WHEN r.order_id LIKE 'import:%' THEN COALESCE(m.verified,0) ELSE 1 END verified, CASE WHEN r.order_id LIKE 'import:%' THEN 'importada' ELSE 'compra' END origin FROM reviews r LEFT JOIN review_meta m ON m.review_id=r.id WHERE r.store_id=? AND r.status=? AND (? IS NULL OR r.sku=?) ORDER BY r.at DESC").all(s.id, status, sk ?? null, sk ?? null);
  const avg = items.length ? Math.round((items.reduce((a, r) => a + r.rating, 0) / items.length) * 10) / 10 : null; return { items, average: avg, count: items.length };
}

// ---------------- avise-me (inscricao com consentimento; fila queued ao repor estoque) ----------------
export function subscribeRestock(engine, principal, storeId, { sku: sk, email, consent }) {
  const s = store(engine, principal, storeId, 'commerce.write'); if (!appConfig(engine, s, 'avise-me')) throw bad('CONFLICT', 'APP_NOT_ENABLED');
  if (consent !== true) throw bad('BAD_REQUEST', 'CONSENT_REQUIRED'); if (typeof email !== 'string' || !/^[^@\s]{1,64}@[^@\s]{1,120}$/.test(email)) throw bad('BAD_REQUEST', 'email');
  const v = engine.db.prepare('SELECT stock FROM variants WHERE store_id=? AND sku=?').get(s.id, sk); if (!v) throw bad('NOT_FOUND', 'sku'); if (v.stock > 0) throw bad('CONFLICT', 'IN_STOCK');
  engine.db.prepare("INSERT OR IGNORE INTO restock_subs(store_id,sku,email,status,at) VALUES (?,?,?, 'waiting',?)").run(s.id, sk, email.toLowerCase(), nowIso()); return { sku: sk, status: 'waiting' };
}
export function onRestock(engine, s, sk) {
  const subs = engine.db.prepare("SELECT email FROM restock_subs WHERE store_id=? AND sku=? AND status='waiting'").all(s.id, sk);
  for (const r of subs) { engine.db.prepare("INSERT INTO notify_outbox(id,store_id,kind,target,payload,status,at) VALUES (?,?,'restock',?,?, 'queued',?)").run(newId('ntf'), s.id, r.email, JSON.stringify({ sku: sk }), nowIso()); }
  if (subs.length) engine.db.prepare("UPDATE restock_subs SET status='queued' WHERE store_id=? AND sku=? AND status='waiting'").run(s.id, sk);
  return subs.length;
}
// ---------------- recuperacao de carrinho (so com consentimento; mensagens ficam na fila, nao enviadas) ----------------
export function runCartRecovery(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.write'); const c = appConfig(engine, s, 'carrinho-recuperacao'); if (!c) throw bad('CONFLICT', 'APP_NOT_ENABLED');
  const cutoff = Number(engine.now()) - c.delayMinutes * 60_000; let queued = 0; let skippedNoConsent = 0;
  for (const r of engine.db.prepare("SELECT * FROM checkout_sessions WHERE store_id=? AND state IN ('draft','quoted','confirmation_required','expired') AND created_at<=? AND order_id IS NULL").all(s.id, cutoff)) {
    const cust = JSON.parse(r.customer); if (!cust.email) continue; if (cust.consent !== true) { skippedNoConsent++; continue; }
    if (engine.db.prepare("SELECT 1 FROM notify_outbox WHERE store_id=? AND kind='cart_recovery' AND target=? AND payload LIKE ?").get(s.id, cust.email, `%${r.id}%`)) continue; // uma vez por carrinho
    engine.db.prepare("INSERT INTO notify_outbox(id,store_id,kind,target,payload,status,at) VALUES (?,?,'cart_recovery',?,?, 'queued',?)").run(newId('ntf'), s.id, cust.email, JSON.stringify({ sessionId: r.id }), nowIso()); queued++;
  }
  return { queued, skippedNoConsent, delivery: 'nao enviado: fila local ate haver canal homologado' };
}
export function outbox(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read');
  return engine.db.prepare('SELECT kind, target, status, at FROM notify_outbox WHERE store_id=? ORDER BY rowid DESC LIMIT 200').all(s.id);
}

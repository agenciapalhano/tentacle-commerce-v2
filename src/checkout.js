// Checkout Studio - motor de checkout (R01 CHECK-04..12). Dinheiro SEMPRE em centavos inteiros, calculado no servidor.
// HONESTIDADE: o PSP aqui e um FIXTURE LOCAL identificado ("psp-fixture"), com webhook assinado por HMAC. Nao ha cobranca real nem chamada a
// Mercado Pago/Stripe/etc. Conector real depende de conta de teste do proprietario (estado: requires_permission no Integration Center).
// Navegador nunca prova pagamento: so o webhook assinado (ou a reconciliacao) muda a tentativa para "captured".
import { loadStore } from './tenancy.js';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { requireCap, requireQuota } from './entitlements.js';
import { optionsOf, installmentFor, enforceCart, digitalOnly, prepareDigital } from './payopts.js';
import { evaluate as evalApps, appConfig, onOrderPaid, onRefund } from './apps.js';

import { evaluatePromotions, recordPromoUses } from './mod/promos.js';
import { variantCommerce,isPurchasable,allFreeShipping } from './product-editor-details.js';
import { shippingQuoteStore } from './mod/shipping.js';
import {assertFixtureAllowed,assertPaymentReplay,assertShippingUnchanged} from './release-contract.js';
const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const QUOTE_TTL_MS = 15 * 60_000; const RESERVATION_TTL_MS = 15 * 60_000; const PIX_TTL_MS = 30 * 60_000; const BOLETO_TTL_MS = 3 * 24 * 3600_000;
export const SESSION_STATES = ['draft', 'quoted', 'confirmation_required', 'payment_pending', 'completed', 'expired', 'canceled'];
export const ATTEMPT_STATES = ['created', 'requires_action', 'pending', 'authorized', 'captured', 'failed', 'canceled', 'expired', 'unknown', 'late_captured'];
export const METHODS = ['card', 'pix', 'boleto'];
const FORBIDDEN_CARD_KEYS = /^(pan|cardnumber|card_number|number|cvv|cvc|securitycode|security_code)$/i;

const store = (engine, principal, id, action) => loadStore(engine, principal, id, action, 'checkout');
const iso = (ms) => new Date(ms).toISOString();
const ts = (engine) => Number(engine.now());

// ---------------- dinheiro (centavos inteiros, arredondamento explicito, alocacao deterministica) ----------------
// Desconto percentual em basis points (1% = 100 bps), arredondado para BAIXO (floor): regra unica e documentada.
export const pctOf = (amountCents, bps) => Math.floor((amountCents * bps) / 10_000);
// Distribui `total` em partes proporcionais aos pesos (maior resto; empate pelo menor indice). A soma das partes == total, sempre.
export function allocate(total, weights) {
  if (!Number.isInteger(total) || total < 0) throw bad('BAD_REQUEST', 'total');
  const sum = weights.reduce((a, b) => a + b, 0); if (!sum) return weights.map(() => 0);
  const base = weights.map((w) => Math.floor((total * w) / sum)); let rest = total - base.reduce((a, b) => a + b, 0);
  const order = weights.map((w, i) => ({ i, r: (total * w) % sum })).sort((a, b) => b.r - a.r || a.i - b.i);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) base[order[k].i]++;
  return base;
}

// ---------------- cupons ----------------
export function createCoupon(engine, principal, storeId, { code, kind, value, minCents = 0, maxUses = null, expiresAt = null }) {
  const s = store(engine, principal, storeId, 'commerce.write');
  if (typeof code !== 'string' || !/^[A-Z0-9_-]{3,30}$/.test(code)) throw bad('BAD_REQUEST', 'code');
  if (!['percent', 'fixed'].includes(kind)) throw bad('BAD_REQUEST', 'kind');
  if (!Number.isInteger(value) || value < 1 || (kind === 'percent' && value > 10_000)) throw bad('BAD_REQUEST', 'value'); // percent em bps
  if (!Number.isInteger(minCents) || minCents < 0) throw bad('BAD_REQUEST', 'minCents');
  if (maxUses != null && (!Number.isInteger(maxUses) || maxUses < 1)) throw bad('BAD_REQUEST', 'maxUses');
  if (expiresAt != null && Number.isNaN(Date.parse(expiresAt))) throw bad('BAD_REQUEST', 'expiresAt');
  try { engine.db.prepare('INSERT INTO coupons(store_id,code,kind,value,min_cents,max_uses,used,expires_at,active) VALUES (?,?,?,?,?,?,0,?,1)').run(s.id, code, kind, value, minCents, maxUses, expiresAt); }
  catch (e) { if (String(e.message).includes('UNIQUE')) throw bad('CONFLICT', 'cupom ja existe'); throw e; }
  return { code, kind, value, minCents, maxUses, expiresAt };
}
function applyCoupon(engine, s, code, subtotal) {
  if (!code) return { discount: 0, coupon: null };
  const c = engine.db.prepare('SELECT * FROM coupons WHERE store_id=? AND code=?').get(s.id, String(code).toUpperCase());
  if (!c || !c.active) throw bad('BAD_REQUEST', 'COUPON_INVALID');
  if (c.expires_at && Date.parse(c.expires_at) <= ts(engine)) throw bad('BAD_REQUEST', 'COUPON_EXPIRED');
  if (c.max_uses != null && c.used >= c.max_uses) throw bad('BAD_REQUEST', 'COUPON_EXHAUSTED');
  if (subtotal < c.min_cents) throw bad('BAD_REQUEST', 'COUPON_MIN_NOT_MET');
  const raw = c.kind === 'percent' ? pctOf(subtotal, c.value) : c.value;
  return { discount: Math.min(raw, subtotal), coupon: c.code };
}

// ---------------- frete (fixture determinista; NAO e transportadora real) ----------------
const SHIPPING = [
  { id: 'pac-fixture', name: 'Entrega economica (fixture)', baseCents: 1890, perItemCents: 250, days: 7 },
  { id: 'express-fixture', name: 'Entrega expressa (fixture)', baseCents: 3290, perItemCents: 400, days: 2 },
  { id: 'pickup-fixture', name: 'Retirada na loja (fixture)', baseCents: 0, perItemCents: 0, days: 1 },
];
export function shippingQuote(cep, qtyItems) {
  if (typeof cep !== 'string' || !/^\d{8}$/.test(cep)) throw bad('BAD_REQUEST', 'cep');
  const far = ['6', '7', '8', '9'].includes(cep[0]) ? 800 : 0; // regiao distante: acrescimo fixo e declarado
  return { source: 'fixture', options: SHIPPING.map((o) => ({ id: o.id, name: o.name, days: o.days, cents: o.id === 'pickup-fixture' ? 0 : o.baseCents + o.perItemCents * Math.max(0, qtyItems - 1) + far })) };
}

// ---------------- sessao e cotacao ----------------
const cartHash = (lines) => createHash('sha256').update(JSON.stringify(lines.map((l) => [l.sku, l.qty, l.unitCents, l.bump ?? null,...(l.stockUnlimited?[true]:[])]))).digest('hex');
function availability(engine, s, sku, excludeSession = null) {
  const v = variantCommerce(engine.db,s.id,sku); if (!v) throw bad('NOT_FOUND', `sku ${sku}`);if(v.stockUnlimited)return Number.MAX_SAFE_INTEGER;
  const held = engine.db.prepare("SELECT COALESCE(SUM(qty),0) q FROM inventory_reservations WHERE store_id=? AND sku=? AND status='active' AND expires_at>? AND session_id IS NOT ?").get(s.id, sku, ts(engine), excludeSession).q;
  return v.stock - held;
}
const sessionOf = (engine, s, id) => { const r = engine.db.prepare('SELECT * FROM checkout_sessions WHERE id=? AND store_id=?').get(id, s.id); if (!r) throw bad('NOT_FOUND'); return r; };
const shapeSession = (r) => ({ id: r.id, state: r.state, cartHash: r.cart_hash, lines: JSON.parse(r.lines), customer: JSON.parse(r.customer), quoteId: r.quote_id, orderId: r.order_id, expiresAt: iso(r.expires_at) });
// expira sessoes/reservas vencidas (chamado a cada operacao; sem timers)
function sweep(engine, s) {
  const now = ts(engine);
  engine.db.prepare("UPDATE inventory_reservations SET status='released' WHERE store_id=? AND status='active' AND expires_at<=?").run(s.id, now);
  engine.db.prepare("UPDATE checkout_sessions SET state='expired' WHERE store_id=? AND state IN ('draft','quoted','confirmation_required') AND expires_at<=?").run(s.id, now);
  const dead = engine.db.prepare("SELECT id, session_id FROM payment_attempts WHERE store_id=? AND status IN ('pending','requires_action') AND expires_at IS NOT NULL AND expires_at<=?").all(s.id, now);
  for (const d of dead) { engine.db.prepare("UPDATE payment_attempts SET status='expired' WHERE id=?").run(d.id); engine.db.prepare("UPDATE inventory_reservations SET status='released' WHERE session_id=? AND status='active'").run(d.session_id); engine.db.prepare("UPDATE checkout_sessions SET state='expired' WHERE id=? AND state='payment_pending'").run(d.session_id); }
}

export function startSession(engine, principal, storeId, { items, customer = {} }) {
  const s = store(engine, principal, storeId, 'commerce.write'); sweep(engine, s); if (s.realm === 'demo') throw bad('CONFLICT', 'loja de demonstracao nao aceita checkout');
  if (!Array.isArray(items) || !items.length || items.length > 50) throw bad('BAD_REQUEST', 'items');
  // O cliente NUNCA envia preco: so sku e quantidade. Qualquer campo de preco/total e ignorado e rejeitado se presente.
  const lines = items.map((it) => {
    if (it && ('priceCents' in it || 'unitCents' in it || 'price' in it || 'total' in it)) throw bad('BAD_REQUEST', 'PRICE_FROM_CLIENT_REJECTED');
    if (!Number.isInteger(it?.qty) || it.qty < 1 || it.qty > 1000) throw bad('BAD_REQUEST', 'qty');
    const v = variantCommerce(engine.db,s.id,it.sku);
    if (!v) throw bad('NOT_FOUND', `sku ${it.sku}`); if (v.status !== 'active'||!isPurchasable(v)) throw bad('CONFLICT', 'PRODUCT_NOT_ACTIVE');
    return { sku: v.sku, qty: it.qty, unitCents: v.price_cents };
  });
  const cust = {}; for (const k of ['email', 'name', 'document', 'phone']) if (customer[k] != null) { if (typeof customer[k] !== 'string' || customer[k].length > 120) throw bad('BAD_REQUEST', k); cust[k] = customer[k]; }
  if (customer.consent === true) cust.consent = true; // consentimento explicito para contato de recuperacao
  const id = newId('cks'); const now = ts(engine);
  engine.db.prepare("INSERT INTO checkout_sessions(id,store_id,state,lines,customer,cart_hash,quote_id,order_id,created_by,created_at,expires_at) VALUES (?,?,'draft',?,?,?,NULL,NULL,?,?,?)").run(id, s.id, JSON.stringify(lines), JSON.stringify(cust), cartHash(lines), principal.id, now, now + 60 * 60_000);
  return shapeSession(sessionOf(engine, s, id));
}
export function getSession(engine, principal, storeId, id) { const s = store(engine, principal, storeId, 'commerce.read'); sweep(engine, s); return shapeSession(sessionOf(engine, s, id)); }

// Cotacao: recalcula tudo a partir do catalogo; congela como versao imutavel; reserva estoque com TTL.
function chosenShipping(engine,s,cep,lines,subtotalCents,shippingId){
  const configured=engine.db.prepare('SELECT 1 FROM ship_rates WHERE store_id=? AND active=1 LIMIT 1').get(s.id);
  if(configured){const r=shippingQuoteStore(engine.db,s,{cep,items:lines.filter(l=>!l.gift).map(l=>({sku:l.sku,qty:l.qty})),subtotalCents});return r.options.map(o=>({id:o.rateId,name:`${o.carrier} - ${o.name}`,days:o.daysMax,cents:o.cents,source:o.source})).find(o=>o.id===shippingId)??null;}
  if(s.realm==='production')return null;
  return shippingQuote(cep,lines.reduce((a,l)=>a+l.qty,0)).options.map(o=>({...o,source:'fixture'})).find(o=>o.id===shippingId)??null;
}
export function quote(engine, principal, storeId, sessionId, { cep, shippingId, coupon = null, bumps = [], method = null } = {}) {
  const s = store(engine, principal, storeId, 'commerce.write'); sweep(engine, s);
  const sess = sessionOf(engine, s, sessionId);
  if (!['draft', 'quoted', 'confirmation_required'].includes(sess.state)) throw bad('CONFLICT', `sessao ${sess.state}`);
  const base = JSON.parse(sess.lines);
  // preco recalculado SEMPRE do catalogo (cliente nao decide)
  const lines = base.map((l) => { const v = variantCommerce(engine.db,s.id,l.sku); if (!v) throw bad('NOT_FOUND', `sku ${l.sku}`);if(v.status!=='active'||!isPurchasable(v))throw bad('CONFLICT','PRODUCT_NOT_FOR_SALE'); return { sku: l.sku, qty: l.qty, unitCents: v.price_cents, ...(v.stockUnlimited?{stockUnlimited:true}:{}) }; });
  const cust0 = JSON.parse(sess.customer);
  if (cust0.offer) for (const l of lines) { l.unitCents -= pctOf(l.unitCents, cust0.offer.bps); l.bump = `offer:${cust0.offer.kind}`; } // oferta pos-compra aceita com consentimento
  // Order Bump: opt-in explicito, ofertas definidas no layout ativo, exige o plano (Q38 Plus)
  const layout = activeLayout(engine, s);
  for (const id of bumps) {
    requireCap(engine, principal, s, 'checkout.orderbump');
    const b = [...(layout?.data?.orderBumps ?? []), ...(appConfig(engine, s, 'order-bump')?.bumps ?? [])].find((x) => x.id === id); if (!b) throw bad('BAD_REQUEST', 'BUMP_UNKNOWN');
    const v = variantCommerce(engine.db,s.id,b.sku); if (!v) throw bad('NOT_FOUND', `sku ${b.sku}`);if(v.status!=='active'||!isPurchasable(v))throw bad('CONFLICT','PRODUCT_NOT_FOR_SALE');
    lines.push({ sku: b.sku, qty: 1, unitCents: v.price_cents - pctOf(v.price_cents, b.discountBps ?? 0), bump: id, ...(v.stockUnlimited?{stockUnlimited:true}:{}) });
  }
  const demand=new Map();for(const l of lines)demand.set(l.sku,(demand.get(l.sku)??0)+l.qty);for(const [sku,qty] of demand)if(availability(engine,s,sku,sess.id)<qty)throw bad('CONFLICT',`INSUFFICIENT_STOCK ${sku}`);
  const subtotal = lines.reduce((a, l) => a + l.unitCents * l.qty, 0);
  const isPromoCode = coupon && !engine.db.prepare('SELECT 1 FROM coupons WHERE store_id=? AND code=?').get(s.id, String(coupon).toUpperCase()) && engine.db.prepare('SELECT 1 FROM store_promos WHERE store_id=? AND code=?').get(s.id, String(coupon).toUpperCase());
  const { discount: couponDiscount, coupon: appliedCoupon } = applyCoupon(engine, s, isPromoCode ? null : coupon, subtotal);
  const ufOf = cep != null && /^\d{8}$/.test(String(cep)) ? shippingQuoteStore(engine.db, s, { cep, items: [], subtotalCents: 0 }).uf : null;
  const promo = evaluatePromotions(engine.db, s, { lines, subtotal, coupon, method: method ?? null, uf: ufOf, customerEmail: cust0.email ?? '', nowMs: ts(engine) });
  if (coupon && isPromoCode && !promo.applied.length && !promo.freeShipping && !promo.gifts.length) throw bad('BAD_REQUEST', 'COUPON_INVALID');
  for (const g of promo.gifts) { if (isPurchasable(variantCommerce(engine.db,s.id,g.sku)) && availability(engine, s, g.sku, sess.id) >= g.qty+lines.filter(l=>l.sku===g.sku).reduce((n,l)=>n+l.qty,0)) lines.push({ sku: g.sku, qty: g.qty, unitCents: 0, gift: g.promoId, ...(variantCommerce(engine.db,s.id,g.sku)?.stockUnlimited?{stockUnlimited:true}:{}) }); }
  const apps = evalApps(engine, s, lines, subtotal);
  // descontos de apps: "exclusive" (desconto progressivo sem empilhar) nao soma com cupom; total nunca passa do subtotal
  let appDiscount = apps.discounts.filter((d) => !(d.exclusive && couponDiscount > 0)).reduce((a, d) => a + d.cents, 0);
  const discount = Math.min(subtotal, couponDiscount + appDiscount + promo.discountCents); appDiscount = Math.min(subtotal, couponDiscount + appDiscount) - couponDiscount;
  let shipping = 0; let shippingOpt = null; const isDigitalOnly = digitalOnly(engine.db, s.id, lines);
  if (cep != null && !isDigitalOnly) {
    shippingOpt=chosenShipping(engine,s,cep,lines,subtotal-discount,shippingId);
    if (!shippingOpt) throw bad('BAD_REQUEST', 'SHIPPING_OPTION_INVALID'); shipping = (apps.freeShipping || promo.freeShipping || allFreeShipping(engine.db,s.id,lines.filter(l=>!l.gift))) && shippingOpt.id !== 'pickup-fixture' ? 0 : shippingOpt.cents;
  }
  enforceCart(engine.db, s.id, lines, subtotal - discount);
  const pixBps = method === 'pix' ? optionsOf(engine.db, s.id).pix_discount_bps : 0; const pixDiscountCents = pctOf(subtotal - discount, pixBps);
  const total = subtotal - discount + shipping - pixDiscountCents;
  const alloc = allocate(discount, lines.map((l) => l.unitCents * l.qty)); // desconto rateado por linha, deterministico
  const priorVer = engine.db.prepare('SELECT COALESCE(MAX(version),0) v FROM checkout_quotes WHERE session_id=?').get(sess.id).v;
  const qid = newId('qte'); const now = ts(engine);
  const body = { lines: lines.map((l, i) => ({ ...l, discountCents: alloc[i], lineTotalCents: l.unitCents * l.qty - alloc[i] })), subtotalCents: subtotal, discountCents: discount, shippingCents: shipping, pixDiscountCents, requiresShipping: !isDigitalOnly, totalCents: total, coupon: appliedCoupon, promotions: promo.applied, appDiscounts: apps.discounts.filter((d) => !(d.exclusive && couponDiscount > 0)).map((d) => ({ app: d.app, label: d.label, cents: d.cents })), couponDiscountCents: couponDiscount, messages: apps.messages, suggestions: apps.suggestions, shipping: shippingOpt ? { id: shippingOpt.id, name: shippingOpt.name, days: shippingOpt.days, source: shippingOpt.source, quotedCents: shippingOpt.cents } : null, cep: cep ?? null, currency: s.currency };
  const hash = cartHash(lines);
  engine.db.exec('BEGIN IMMEDIATE'); try {
    engine.db.prepare("UPDATE inventory_reservations SET status='released' WHERE session_id=? AND status='active'").run(sess.id);
    for (const l of lines) engine.db.prepare("INSERT INTO inventory_reservations(id,store_id,session_id,sku,qty,expires_at,status) VALUES (?,?,?,?,?,?, 'active')").run(newId('rsv'), s.id, sess.id, l.sku, l.qty, now + RESERVATION_TTL_MS);
    engine.db.prepare('INSERT INTO checkout_quotes(id,session_id,version,cart_hash,body,expires_at,created_at) VALUES (?,?,?,?,?,?,?)').run(qid, sess.id, priorVer + 1, hash, JSON.stringify(body), now + QUOTE_TTL_MS, now);
    engine.db.prepare("UPDATE checkout_sessions SET state='quoted', quote_id=?, cart_hash=? WHERE id=?").run(qid, hash, sess.id);
    engine.db.exec('COMMIT');
  } catch (e) { engine.db.exec('ROLLBACK'); throw e; }
  return { quoteId: qid, version: priorVer + 1, cartHash: hash, expiresAt: iso(now + QUOTE_TTL_MS), ...body };
}
const installFor = (engine, storeId, total, n) => { try { return installmentFor(engine.db, storeId, total, n); } catch { throw bad('CONFLICT', 'INSTALLMENTS_NOT_ALLOWED'); } };
const quoteOf = (engine, id) => { const q = engine.db.prepare('SELECT * FROM checkout_quotes WHERE id=?').get(id); return q ? { ...q, body: JSON.parse(q.body) } : null; };

// ---------------- PSP fixture ----------------
// Cartao so entra como TOKEN do PSP (nunca PAN/CVV). Tokens do fixture escolhem o resultado deterministicamente.
const FIXTURE_TOKENS = {
  tok_ok: 'captured', tok_decline: 'failed', tok_3ds: 'requires_action',
  tok_tmo_cap: 'timeout_captured', tok_tmo_lost: 'timeout_lost',
};
export const pspSecret = (engine, storeId) => createHmac('sha256', String(engine.pspFixtureSeed ?? 'tdc-psp-fixture-local')).update(storeId).digest('hex'); // fixture: segredo derivado, so teste local
export const signWebhook = (secret, rawBody) => createHmac('sha256', secret).update(rawBody).digest('hex');
const sigOk = (secret, rawBody, signature) => { try { const a = Buffer.from(signWebhook(secret, rawBody), 'hex'); const b = Buffer.from(String(signature ?? ''), 'hex'); return a.length === b.length && timingSafeEqual(a, b); } catch { return false; } };
const pspRef = () => `fx_${newId('pi')}`;

const shapeAttempt = (a) => ({ id: a.id, sessionId: a.session_id, quoteId: a.quote_id, method: a.method, status: a.status, amountCents: a.amount_cents, pspRef: a.psp_ref, expiresAt: a.expires_at ? iso(a.expires_at) : null, providerSource: 'psp-fixture' });

// Confirma a cotacao: cria PaymentAttempt IDEMPOTENTE (mesma Idempotency-Key => mesma tentativa, sem nova cobranca).
export function confirm(engine, principal, storeId, sessionId, { quoteId, method, token = null, card = null, installments = 1 }, idemKey) {
  const s = store(engine, principal, storeId, 'commerce.write'); assertFixtureAllowed(s); sweep(engine, s); if (s.realm === 'demo') throw bad('CONFLICT', 'loja de demonstracao nao confirma pagamentos');
  if (typeof idemKey !== 'string' || !idemKey || idemKey.length > 120) throw bad('BAD_REQUEST', 'Idempotency-Key');
  const prior = engine.db.prepare('SELECT * FROM payment_attempts WHERE store_id=? AND idem_key=?').get(s.id, idemKey);
  if (prior) { const meta=engine.db.prepare('SELECT installments FROM attempt_meta WHERE store_id=? AND attempt_id=?').get(s.id,prior.id);assertPaymentReplay(prior,{sessionId,quoteId,method,installments},meta?.installments??1); return { ...shapeAttempt(prior), replayed: true }; }
  if (!METHODS.includes(method)) throw bad('BAD_REQUEST', 'method');
  if (card && Object.keys(card).some((k) => FORBIDDEN_CARD_KEYS.test(k))) throw bad('BAD_REQUEST', 'CARD_DATA_REJECTED'); // nunca PAN/CVV
  const sess = sessionOf(engine, s, sessionId);
  if (sess.state === 'expired') throw bad('CONFLICT', 'SESSION_EXPIRED');
  if (!['quoted', 'confirmation_required'].includes(sess.state)) throw bad('CONFLICT', `sessao ${sess.state}`);
  if (engine.db.prepare("SELECT 1 FROM payment_attempts WHERE session_id=? AND status='unknown'").get(sess.id)) throw bad('CONFLICT', 'RECONCILE_REQUIRED'); // timeout: reconciliar antes de nova tentativa
  const q = quoteOf(engine, quoteId); if (!q || q.session_id !== sess.id) throw bad('NOT_FOUND', 'quote');
  if (q.id !== sess.quote_id) throw bad('CONFLICT', 'QUOTE_SUPERSEDED');
  if (q.expires_at <= ts(engine)) { engine.db.prepare("UPDATE checkout_sessions SET state='confirmation_required' WHERE id=?").run(sess.id); throw bad('CONFLICT', 'QUOTE_EXPIRED'); }
  // reconfere preco/estoque/frete na confirmacao: se mudou, exige nova confirmacao do cliente (nunca cobra valor diferente do mostrado)
  for (const l of q.body.lines) {
    const v = variantCommerce(engine.db,s.id,l.sku);
    const expected = l.bump||l.gift ? null : l.unitCents; if (!v || v.status!=='active' || !isPurchasable(v) || (!!v.stockUnlimited!==!!l.stockUnlimited) || (expected != null && v.price_cents !== expected)) { engine.db.prepare("UPDATE checkout_sessions SET state='confirmation_required' WHERE id=?").run(sess.id); throw bad('CONFLICT', 'PRICE_CHANGED'); }
    const held = engine.db.prepare("SELECT COALESCE(SUM(qty),0) q FROM inventory_reservations WHERE session_id=? AND sku=? AND status='active' AND expires_at>?").get(sess.id, l.sku, ts(engine)).q;
    if (held < l.qty) { engine.db.prepare("UPDATE checkout_sessions SET state='confirmation_required' WHERE id=?").run(sess.id); throw bad('CONFLICT', 'RESERVATION_LOST'); }
  }
  if(q.body.shipping){try{assertShippingUnchanged(q.body.shipping,chosenShipping(engine,s,q.body.cep,q.body.lines,q.body.subtotalCents-q.body.discountCents,q.body.shipping.id));}catch(e){engine.db.prepare("UPDATE checkout_sessions SET state='confirmation_required' WHERE id=?").run(sess.id);throw e;}}
  if (optionsOf(engine.db, s.id).pix_discount_bps > 0 && Boolean(q.body.pixDiscountCents) !== (method === 'pix')) throw bad('CONFLICT', 'QUOTE_METHOD_MISMATCH'); // desconto Pix so vale para Pix: gere nova cotacao com o metodo
  if (!Number.isInteger(installments) || installments < 1 || (installments > 1 && method !== 'card')) throw bad('BAD_REQUEST', 'installments');
  requireQuota(engine, principal, s, 'ordersPerMonth', engine.db.prepare("SELECT COUNT(*) c FROM orders WHERE store_id=? AND substr(created_at,1,7)=substr(?,1,7)").get(s.id, nowIso()).c); // Q33: excedente negado ANTES de cobrar; replay idempotente ja retornou acima
  const inst = installments > 1 ? installFor(engine, s.id, q.body.totalCents, installments) : null;
  if (method === 'card') { if (typeof token !== 'string' || !/^tok_[a-z0-9_]{1,40}$/.test(token)) throw bad('BAD_REQUEST', 'token'); if (!(token in FIXTURE_TOKENS)) throw bad('BAD_REQUEST', 'TOKEN_UNKNOWN'); }
  const id = newId('pay'); const now = ts(engine); const ref = pspRef(); const amount = q.body.totalCents;
  let status; let expires = null; let error = null; let ghost = null; // ghost: efeito no PSP quando a resposta se perde
  if (method === 'pix') { status = 'pending'; expires = now + PIX_TTL_MS; }
  else if (method === 'boleto') { status = 'pending'; expires = now + BOLETO_TTL_MS; }
  else {
    const o = FIXTURE_TOKENS[token];
    if (o === 'captured') status = 'captured'; else if (o === 'failed') { status = 'failed'; error = 'CARD_DECLINED'; } else if (o === 'requires_action') status = 'requires_action';
    else { status = 'unknown'; ghost = o === 'timeout_captured' ? 'captured' : 'none'; } // timeout: resultado desconhecido ate reconciliar
  }
  engine.db.exec('BEGIN IMMEDIATE'); try {
    engine.db.prepare('INSERT INTO payment_attempts(id,store_id,session_id,quote_id,idem_key,method,status,amount_cents,psp_ref,expires_at,error,ghost,last_seq,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,?)').run(id, s.id, sess.id, q.id, idemKey, method, status === 'captured' ? 'created' : status, amount, ref, expires, error, ghost, now);
    engine.db.prepare("UPDATE checkout_sessions SET state=? WHERE id=?").run(status === 'failed' ? 'quoted' : 'payment_pending', sess.id);
    if (inst) engine.db.prepare('INSERT INTO attempt_meta(attempt_id,store_id,installments,installment_cents,financed_total_cents,interest_cents) VALUES (?,?,?,?,?,?)').run(id, s.id, inst.installments, inst.installmentCents, inst.financedTotalCents, inst.interestCents);
    engine.db.exec('COMMIT');
  } catch (e) { engine.db.exec('ROLLBACK'); throw e; }
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'checkout.attempt', resource: id, decision: 'allow', reason: `${method}:${status}`, now: engine.now() });
  // cartao aprovado de imediato: o PSP "responde" captura sincronamente -> tratado pelo MESMO caminho do webhook (um unico aplicador)
  if (status === 'captured') applyPaymentEvent(engine, s, { eventId: `sync_${id}`, attemptId: id, kind: 'payment.captured', seq: 1, source: 'sync' });
  return { ...shapeAttempt(engine.db.prepare('SELECT * FROM payment_attempts WHERE id=?').get(id)), replayed: false, error };
}

// Aplicador unico de eventos de pagamento (webhook assinado, resposta sincrona e reconciliacao passam por aqui).
function applyPaymentEvent(engine, s, { eventId, attemptId, kind, seq = 0, source }) {
  assertFixtureAllowed(s);
  const db = engine.db;
  if (db.prepare('SELECT 1 FROM webhook_inbox WHERE store_id=? AND event_id=?').get(s.id, eventId)) return { applied: false, note: 'DUPLICATE' };
  const a = db.prepare('SELECT * FROM payment_attempts WHERE id=? AND store_id=?').get(attemptId, s.id);
  const rec = (applied, note) => db.prepare('INSERT INTO webhook_inbox(store_id,event_id,attempt_id,kind,seq,source,applied,note,at) VALUES (?,?,?,?,?,?,?,?,?)').run(s.id, eventId, attemptId ?? null, kind, seq, source, applied ? 1 : 0, note ?? null, nowIso());
  if (!a) { rec(false, 'ATTEMPT_UNKNOWN'); return { applied: false, note: 'ATTEMPT_UNKNOWN' }; }
  if (seq && seq <= a.last_seq) { rec(false, 'OUT_OF_ORDER'); return { applied: false, note: 'OUT_OF_ORDER' }; } // evento antigo nao desfaz estado novo
  const sess = db.prepare('SELECT * FROM checkout_sessions WHERE id=?').get(a.session_id);
  const terminal = ['captured', 'failed', 'canceled', 'expired', 'late_captured'];
  db.exec('BEGIN IMMEDIATE'); try {
    let note = null; let applied = true;
    if (kind === 'payment.captured') {
      const lateSession = sess.state === 'expired' || a.status === 'expired' || Boolean(a.expires_at && a.expires_at <= ts(engine));
      if (a.status === 'captured') { applied = false; note = 'ALREADY_CAPTURED'; }
      else if (lateSession) { db.prepare("UPDATE payment_attempts SET status='late_captured', last_seq=? WHERE id=?").run(Math.max(seq, a.last_seq), a.id); applied = false; note = 'LATE_PAYMENT_REVIEW'; } // pagamento tardio: exige revisao/reembolso, nao cria pedido sozinho
      else {
        const q = quoteOf(engine, a.quote_id); const items = q.body.lines;
        for (const l of items) { // consome reserva e baixa estoque (reserva garante disponibilidade)
          if(l.stockUnlimited)continue;
          const r = db.prepare('UPDATE variants SET stock=stock-? WHERE store_id=? AND sku=? AND stock>=?').run(l.qty, s.id, l.sku, l.qty); if (!r.changes) throw bad('CONFLICT', `INSUFFICIENT_STOCK ${l.sku}`);
          db.prepare("INSERT OR IGNORE INTO stock_events(store_id,event_id,sku,delta,reason,at) VALUES (?,?,?,?,?,?)").run(s.id, `ck_${a.id}`, l.sku, -l.qty, 'checkout', nowIso());
        }
        db.prepare("UPDATE inventory_reservations SET status='consumed' WHERE session_id=? AND status='active'").run(sess.id);
        const oid = newId('ord'); const at = nowIso();
        db.prepare("INSERT INTO orders(id,store_id,idem_key,status,total_cents,items,provider,created_by,created_at,updated_at) VALUES (?,?,?,'paid',?,?,'psp-fixture',?,?,?)").run(oid, s.id, `checkout:${sess.id}`, q.body.totalCents, JSON.stringify(items.map((l) => ({ sku: l.sku, qty: l.qty, unitCents: l.unitCents, ...(l.stockUnlimited?{stockUnlimited:true}:{}) }))), sess.created_by, at, at);
        db.prepare("INSERT INTO ledger(id,store_id,order_id,kind,amount_cents,ref,at) VALUES (?,?,?,'capture',?,?,?)").run(newId('led'), s.id, oid, q.body.totalCents, a.psp_ref, at);
        prepareDigital(db, s.id, oid, items, at, newId);
        onOrderPaid(engine, s, { orderId: oid, totalCents: q.body.totalCents, customerEmail: JSON.parse(sess.customer).email });
        if (q.body.coupon) db.prepare('UPDATE coupons SET used=used+1 WHERE store_id=? AND code=?').run(s.id, q.body.coupon);
        recordPromoUses(db, s.id, sess.id, q.body.promotions, JSON.parse(sess.customer).email);
        db.prepare("UPDATE payment_attempts SET status='captured', last_seq=? WHERE id=?").run(Math.max(seq, a.last_seq), a.id);
        db.prepare("UPDATE checkout_sessions SET state='completed', order_id=? WHERE id=?").run(oid, sess.id);
        note = oid;
      }
    } else if (kind === 'payment.failed' || kind === 'payment.expired' || kind === 'payment.canceled') {
      const to = kind === 'payment.failed' ? 'failed' : kind === 'payment.expired' ? 'expired' : 'canceled';
      if (terminal.includes(a.status)) { applied = false; note = 'TERMINAL_STATE'; }
      else {
        db.prepare('UPDATE payment_attempts SET status=?, last_seq=? WHERE id=?').run(to, Math.max(seq, a.last_seq), a.id);
        db.prepare("UPDATE inventory_reservations SET status='released' WHERE session_id=? AND status='active'").run(sess.id);
        db.prepare("UPDATE checkout_sessions SET state=? WHERE id=?").run(to === 'failed' || to === 'canceled' ? 'quoted' : 'expired', sess.id);
      }
    } else { applied = false; note = 'KIND_UNSUPPORTED'; }
    rec(applied, note); db.exec('COMMIT'); return { applied, note };
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Webhook assinado: exige assinatura valida sobre o corpo CRU; invalido e rejeitado sem alterar estado.
export function receiveWebhook(engine, storeId, rawBody, signature) {
  const s = engine.db.prepare('SELECT * FROM stores WHERE id=?').get(storeId); if (!s) throw bad('NOT_FOUND');assertFixtureAllowed(s);
  if (!sigOk(pspSecret(engine, s.id), rawBody, signature)) { audit(engine.db, { actor: 'webhook', orgId: s.org_id, action: 'checkout.webhook', resource: s.id, decision: 'deny', reason: 'BAD_SIGNATURE', now: engine.now() }); throw bad('FORBIDDEN', 'BAD_SIGNATURE'); }
  let ev; try { ev = JSON.parse(rawBody); } catch { throw bad('BAD_REQUEST', 'json'); }
  if (typeof ev?.id !== 'string' || typeof ev?.attemptId !== 'string' || typeof ev?.type !== 'string') throw bad('BAD_REQUEST', 'evento');
  sweep(engine, s);
  return applyPaymentEvent(engine, s, { eventId: ev.id, attemptId: ev.attemptId, kind: ev.type, seq: Number.isInteger(ev.seq) ? ev.seq : 0, source: 'webhook' });
}
// Simula a entrega de um evento do PSP fixture (ASSINADO): ferramenta de teste/demo local, identificada como simulacao.
export function fixtureDeliver(engine, principal, storeId, { attemptId, type, seq, eventId }) {
  const s = store(engine, principal, storeId, 'commerce.write');
  const body = JSON.stringify({ id: eventId ?? newId('evt'), attemptId, type, seq: seq ?? 0, source: 'psp-fixture-simulation' });
  return { ...receiveWebhook(engine, s.id, body, signWebhook(pspSecret(engine, s.id), body)), simulated: true };
}

// Reconciliacao: consulta o "PSP" (fixture) para tentativas em estado desconhecido, antes de qualquer nova tentativa.
export function reconcile(engine, principal, storeId, attemptId) {
  const s = store(engine, principal, storeId, 'commerce.write');assertFixtureAllowed(s);
  const a = engine.db.prepare('SELECT * FROM payment_attempts WHERE id=? AND store_id=?').get(attemptId, s.id); if (!a) throw bad('NOT_FOUND');
  if (a.status !== 'unknown') return { ...shapeAttempt(a), reconciled: false };
  engine.db.prepare("UPDATE payment_attempts SET status='pending' WHERE id=?").run(a.id); // sai de 'unknown' para o aplicador unico decidir
  applyPaymentEvent(engine, s, { eventId: `recon_${a.id}`, attemptId: a.id, kind: a.ghost === 'captured' ? 'payment.captured' : 'payment.failed', seq: 1, source: 'reconcile' });
  return { ...shapeAttempt(engine.db.prepare('SELECT * FROM payment_attempts WHERE id=?').get(a.id)), reconciled: true };
}
export function listAttempts(engine, principal, storeId, sessionId) {
  const s = store(engine, principal, storeId, 'commerce.read');
  return engine.db.prepare('SELECT * FROM payment_attempts WHERE store_id=? AND session_id=? ORDER BY created_at, rowid').all(s.id, sessionId).map(shapeAttempt);
}
export function webhookInbox(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read');
  return engine.db.prepare('SELECT event_id eventId, attempt_id attemptId, kind, seq, source, applied, note, at FROM webhook_inbox WHERE store_id=? ORDER BY rowid DESC LIMIT 200').all(s.id);
}

// ---------------- reembolso (parcial/total) e ledger ----------------
export function refundOrder(engine, principal, storeId, orderId, { amountCents }, idemKey) {
  const s = store(engine, principal, storeId, 'commerce.refund');assertFixtureAllowed(s); engine._assert(principal, 'commerce.refund', { orgId: s.org_id, critical: true });
  if (typeof idemKey !== 'string' || !idemKey) throw bad('BAD_REQUEST', 'Idempotency-Key');
  const prior = engine.db.prepare("SELECT * FROM ledger WHERE store_id=? AND kind='refund' AND ref=?").get(s.id, `idem:${idemKey}`);
  if (prior) {if(prior.order_id!==orderId)throw bad('CONFLICT','IDEMPOTENCY_KEY_REUSED');return { ...orderLedger(engine, s, orderId), replayed: true };}
  const o = engine.db.prepare('SELECT * FROM orders WHERE id=? AND store_id=?').get(orderId, s.id); if (!o) throw bad('NOT_FOUND');
  if (!['paid'].includes(o.status)) throw bad('CONFLICT', `pedido ${o.status}`);
  if (!Number.isInteger(amountCents) || amountCents < 1) throw bad('BAD_REQUEST', 'amountCents');
  const refunded = engine.db.prepare("SELECT COALESCE(SUM(amount_cents),0) t FROM ledger WHERE order_id=? AND kind='refund'").get(o.id).t;
  if (refunded + amountCents > o.total_cents) throw bad('CONFLICT', 'REFUND_EXCEEDS_PAID');
  engine.db.exec('BEGIN IMMEDIATE'); try {
    engine.db.prepare("INSERT INTO ledger(id,store_id,order_id,kind,amount_cents,ref,at) VALUES (?,?,?,'refund',?,?,?)").run(newId('led'), s.id, o.id, amountCents, `idem:${idemKey}`, nowIso());
    onRefund(engine, s, { orderId: o.id, refundCents: amountCents, totalCents: o.total_cents });
    if (refunded + amountCents === o.total_cents) engine.db.prepare("UPDATE orders SET status='refunded', updated_at=? WHERE id=?").run(nowIso(), o.id);
    engine.db.exec('COMMIT');
  } catch (e) { engine.db.exec('ROLLBACK'); throw e; }
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'checkout.refund', resource: o.id, decision: 'allow', reason: String(amountCents), now: engine.now() });
  return { ...orderLedger(engine, s, o.id), replayed: false };
}
export function orderLedger(engine, s, orderId) {
  const o = engine.db.prepare('SELECT * FROM orders WHERE id=? AND store_id=?').get(orderId, s.id); if (!o) throw bad('NOT_FOUND');
  const entries = engine.db.prepare('SELECT kind, amount_cents amountCents, at FROM ledger WHERE order_id=? ORDER BY rowid').all(o.id);
  const net = entries.reduce((a, e) => a + (e.kind === 'capture' ? e.amountCents : -e.amountCents), 0);
  return { orderId: o.id, status: o.status, totalCents: o.total_cents, netCents: net, entries };
}
export function getLedger(engine, principal, storeId, orderId) { const s = store(engine, principal, storeId, 'commerce.read'); return orderLedger(engine, s, orderId); }

// ---------------- experimentos A/B estaveis ----------------
export function assignExperiment(engine, principal, storeId, { experiment, subject }) {
  const s = store(engine, principal, storeId, 'commerce.read'); requireCap(engine, principal, s, 'checkout.ab');
  if (typeof experiment !== 'string' || !/^[\w-]{1,40}$/.test(experiment) || typeof subject !== 'string' || !subject || subject.length > 120) throw bad('BAD_REQUEST', 'experimento');
  const have = engine.db.prepare('SELECT variant FROM experiment_assignments WHERE store_id=? AND experiment=? AND subject=?').get(s.id, experiment, subject);
  if (have) return { experiment, subject, variant: have.variant, stable: true };
  const variant = createHash('sha256').update(`${s.id}:${experiment}:${subject}`).digest()[0] % 2 === 0 ? 'A' : 'B'; // determinista e estavel por sujeito
  engine.db.prepare('INSERT INTO experiment_assignments(store_id,experiment,subject,variant,at) VALUES (?,?,?,?,?)').run(s.id, experiment, subject, variant, nowIso());
  return { experiment, subject, variant, stable: false };
}

// ---------------- layouts do checkout (CHECK-01..03) ----------------
export const MODELS = ['onestep', 'onepage', 'multistep', 'digital', 'express', 'minimal', 'custom']; // 3 modelos fisicos (onestep/onepage/multistep) + 1 digital (sem endereco/frete)
export const PAY_METHODS = ['pix', 'card', 'boleto'];
const NO_SHIPPING_OK = ['cep', 'address']; // modelo digital pode omitir entrega
export const REQUIRED_FIELDS = ['email', 'name', 'cep', 'address', 'payment']; // nao podem ser removidos de nenhum layout
export const OPTIONAL_FIELDS = ['phone', 'document', 'company', 'complement', 'notes'];
export const SLOTS = ['header', 'summary', 'trust', 'footer'];
const FORBIDDEN_KEYS = /^(price|priceCents|total|totalCents|amount|amountCents|secret|token|apiKey|password|credential|script|html)$/i;
const COLOR = /^#[0-9a-fA-F]{6}$/;
function scanForbidden(o, path = '') { if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) { if (FORBIDDEN_KEYS.test(k)) throw bad('BAD_REQUEST', `LAYOUT_FORBIDDEN_KEY ${path}${k}`); scanForbidden(v, `${path}${k}.`); } }

export function validateLayout(engine, principal, s, layout) {
  if (!layout || typeof layout !== 'object') throw bad('BAD_REQUEST', 'layout');
  scanForbidden(layout);
  const model = layout.model ?? 'onestep'; if (!MODELS.includes(model)) throw bad('BAD_REQUEST', 'model');
  if (!['onestep', 'onepage', 'digital'].includes(model)) requireCap(engine, principal, s, 'checkout.models'); // modelos adicionais: Corporate+
  const fields = layout.fields ?? [...REQUIRED_FIELDS];
  if (!Array.isArray(fields) || fields.some((f) => ![...REQUIRED_FIELDS, ...OPTIONAL_FIELDS].includes(f))) throw bad('BAD_REQUEST', 'FIELD_UNKNOWN');
  for (const r of REQUIRED_FIELDS) if (!fields.includes(r) && !(model === 'digital' && NO_SHIPPING_OK.includes(r))) throw bad('BAD_REQUEST', `REQUIRED_FIELD_REMOVED ${r}`);
  const customFields = fields.some((f) => OPTIONAL_FIELDS.includes(f)) || (layout.fieldOrder != null);
  if (customFields) requireCap(engine, principal, s, 'checkout.fields');
  const brand = layout.brand ?? {};
  if (Object.keys(brand).length) {
    requireCap(engine, principal, s, 'checkout.brand');
    for (const [k, v] of Object.entries(brand)) {
      if (k === 'logoUrl') { if (typeof v !== 'string' || !/^https:\/\/[^\s"'<>]+$/.test(v) || v.length > 300) throw bad('BAD_REQUEST', 'logoUrl'); }
      else if (['primary', 'background', 'text'].includes(k)) { if (!COLOR.test(v)) throw bad('BAD_REQUEST', `cor ${k}`); }
      else if (k === 'font') { if (!['system', 'serif', 'mono', 'humanist'].includes(v)) throw bad('BAD_REQUEST', 'font'); }
      else throw bad('BAD_REQUEST', `brand.${k}`);
    }
  }
  const trust = layout.trust ?? [];
  if (!Array.isArray(trust) || trust.length > 6 || trust.some((t) => typeof t !== 'string' || t.length > 80)) throw bad('BAD_REQUEST', 'trust');
  if (trust.length) requireCap(engine, principal, s, 'checkout.trust');
  const bumps = layout.orderBumps ?? [];
  if (!Array.isArray(bumps) || bumps.length > 3) throw bad('BAD_REQUEST', 'orderBumps');
  if (bumps.length) requireCap(engine, principal, s, 'checkout.orderbump');
  for (const b of bumps) {
    if (b.defaultChecked === true) throw bad('BAD_REQUEST', 'BUMP_DEFAULT_CHECKED_FORBIDDEN'); // opt-in: nunca pre-marcado
    if (typeof b.id !== 'string' || !/^[\w-]{1,30}$/.test(b.id) || typeof b.sku !== 'string' || typeof b.label !== 'string' || b.label.length > 80) throw bad('BAD_REQUEST', 'orderBump');
    if (b.discountBps != null && (!Number.isInteger(b.discountBps) || b.discountBps < 0 || b.discountBps > 10_000)) throw bad('BAD_REQUEST', 'discountBps');
  }
  const offers = layout.postPurchase ?? [];
  if (!Array.isArray(offers) || offers.length > 3) throw bad('BAD_REQUEST', 'postPurchase');
  if (offers.length) requireCap(engine, principal, s, 'checkout.upsell');
  for (const o of offers) {
    if (!['upsell', 'downsell'].includes(o.kind)) throw bad('BAD_REQUEST', 'offer.kind'); if (o.kind === 'downsell') requireCap(engine, principal, s, 'checkout.downsell');
    if (typeof o.sku !== 'string' || typeof o.label !== 'string') throw bad('BAD_REQUEST', 'offer');
  }
  const slots = layout.slots ?? {}; for (const k of Object.keys(slots)) if (!SLOTS.includes(k)) throw bad('BAD_REQUEST', `slot ${k}`);
  for (const v of Object.values(slots)) if (typeof v !== 'string' || v.length > 200 || /[<>]/.test(v)) throw bad('BAD_REQUEST', 'slot texto puro'); // slot = texto puro, sem HTML/script
  const plain = (v, max, k) => { if (v == null || v === '') return ''; if (typeof v !== 'string' || v.length > max || /[<>]/.test(v)) throw bad('BAD_REQUEST', `${k} texto puro ate ${max}`); return v; };
  const button = layout.button ?? {}; if (typeof button !== 'object' || Array.isArray(button)) throw bad('BAD_REQUEST', 'button');
  for (const k of Object.keys(button)) if (!['label', 'color'].includes(k)) throw bad('BAD_REQUEST', `button.${k}`);
  if (button.color != null && !COLOR.test(button.color)) throw bad('BAD_REQUEST', 'button.color');
  const announcement = plain(layout.announcement, 120, 'announcement');
  const sh = layout.shippingSection ?? {}; for (const k of Object.keys(sh)) if (!['title', 'note', 'showEstimate'].includes(k)) throw bad('BAD_REQUEST', `shippingSection.${k}`);
  if (model === 'digital' && Object.keys(sh).length) throw bad('BAD_REQUEST', 'modelo digital nao tem secao de entrega');
  if (sh.showEstimate != null && typeof sh.showEstimate !== 'boolean') throw bad('BAD_REQUEST', 'showEstimate');
  const pay = layout.paymentSection ?? {}; for (const k of Object.keys(pay)) if (!['methodsOrder', 'declineMessage', 'showInstallments', 'pixNote'].includes(k)) throw bad('BAD_REQUEST', `paymentSection.${k}`);
  if (pay.methodsOrder != null && (!Array.isArray(pay.methodsOrder) || !pay.methodsOrder.length || new Set(pay.methodsOrder).size !== pay.methodsOrder.length || pay.methodsOrder.some((m) => !PAY_METHODS.includes(m)))) throw bad('BAD_REQUEST', 'methodsOrder');
  if (pay.showInstallments != null && typeof pay.showInstallments !== 'boolean') throw bad('BAD_REQUEST', 'showInstallments');
  const post = layout.postPayment ?? {}; for (const k of Object.keys(post)) if (!['thankYou', 'nextSteps'].includes(k)) throw bad('BAD_REQUEST', `postPayment.${k}`);
  const sections = { button: { label: plain(button.label, 30, 'button.label'), color: button.color ?? null }, announcement,
    shippingSection: { title: plain(sh.title, 60, 'shippingSection.title'), note: plain(sh.note, 160, 'shippingSection.note'), showEstimate: sh.showEstimate ?? true },
    paymentSection: { methodsOrder: pay.methodsOrder ?? [...PAY_METHODS], declineMessage: plain(pay.declineMessage, 160, 'declineMessage'), showInstallments: pay.showInstallments ?? true, pixNote: plain(pay.pixNote, 80, 'pixNote') },
    postPayment: { thankYou: plain(post.thankYou, 160, 'thankYou'), nextSteps: plain(post.nextSteps, 160, 'nextSteps') } };
  return { model, fields, fieldOrder: layout.fieldOrder ?? null, ...sections, brand, trust, orderBumps: bumps.map((b) => ({ id: b.id, sku: b.sku, label: b.label, discountBps: b.discountBps ?? 0, defaultChecked: false })), postPurchase: offers, slots };
}

function activeLayout(engine, s) {
  const a = engine.db.prepare('SELECT version FROM checkout_layout_active WHERE store_id=?').get(s.id); if (!a) return null;
  const r = engine.db.prepare('SELECT * FROM checkout_layouts WHERE store_id=? AND version=?').get(s.id, a.version); return { version: r.version, data: JSON.parse(r.data) };
}
export function saveLayout(engine, principal, storeId, layout) {
  const s = store(engine, principal, storeId, 'commerce.write');
  const data = validateLayout(engine, principal, s, layout);
  const v = engine.db.prepare('SELECT COALESCE(MAX(version),0)+1 v FROM checkout_layouts WHERE store_id=?').get(s.id).v;
  engine.db.prepare("INSERT INTO checkout_layouts(store_id,version,data,status,created_by,created_at) VALUES (?,?,?,'draft',?,?)").run(s.id, v, JSON.stringify(data), principal.id, nowIso());
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'checkout.layout.save', resource: `${s.id}@v${v}`, decision: 'allow', now: engine.now() });
  return { version: v, status: 'draft', layout: data };
}
export function layoutState(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read'); const a = engine.db.prepare('SELECT * FROM checkout_layout_active WHERE store_id=?').get(s.id);
  return { active: a?.version ?? null, previous: a?.previous ?? null, models: MODELS, requiredFields: REQUIRED_FIELDS, optionalFields: OPTIONAL_FIELDS, slots: SLOTS,
    payMethods: PAY_METHODS, versions: engine.db.prepare('SELECT version,status,created_by createdBy,created_at createdAt,data FROM checkout_layouts WHERE store_id=? ORDER BY version DESC').all(s.id).map((r) => ({ ...r, data: JSON.parse(r.data) })) };
}
export function approveLayout(engine, principal, storeId, version) {
  const s = store(engine, principal, storeId, 'commerce.read'); engine._assert(principal, 'commerce.publish', { orgId: s.org_id, critical: true });
  const r = engine.db.prepare('SELECT * FROM checkout_layouts WHERE store_id=? AND version=?').get(s.id, Number(version)); if (!r) throw bad('NOT_FOUND', 'versao');
  engine.db.prepare("UPDATE checkout_layouts SET status='approved' WHERE store_id=? AND version=? AND status='draft'").run(s.id, r.version);
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'checkout.layout.approve', resource: `${s.id}@v${r.version}`, decision: 'allow', now: engine.now() });
  return layoutState(engine, principal, storeId);
}
export function activateLayout(engine, principal, storeId, version) {
  const s = store(engine, principal, storeId, 'commerce.read'); engine._assert(principal, 'commerce.publish', { orgId: s.org_id, critical: true });
  const r = engine.db.prepare('SELECT * FROM checkout_layouts WHERE store_id=? AND version=?').get(s.id, Number(version)); if (!r) throw bad('NOT_FOUND', 'versao');
  if (r.status !== 'approved') throw bad('CONFLICT', 'LAYOUT_NOT_APPROVED'); // so versoes aprovadas vao ao ar
  const a = engine.db.prepare('SELECT * FROM checkout_layout_active WHERE store_id=?').get(s.id);
  engine.db.prepare('INSERT INTO checkout_layout_active(store_id,version,previous,changed_at) VALUES (?,?,?,?) ON CONFLICT(store_id) DO UPDATE SET version=excluded.version, previous=excluded.previous, changed_at=excluded.changed_at').run(s.id, r.version, a?.version ?? null, nowIso());
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'checkout.layout.activate', resource: `${s.id}@v${r.version}`, decision: 'allow', now: engine.now() });
  return layoutState(engine, principal, storeId);
}
export function rollbackLayout(engine, principal, storeId) {
  const s = store(engine, principal, storeId, 'commerce.read'); engine._assert(principal, 'commerce.publish', { orgId: s.org_id, critical: true });
  const a = engine.db.prepare('SELECT * FROM checkout_layout_active WHERE store_id=?').get(s.id); if (!a?.previous) throw bad('NOTHING_TO_ROLLBACK', 'sem versao anterior');
  engine.db.prepare('UPDATE checkout_layout_active SET version=?, previous=NULL, changed_at=? WHERE store_id=?').run(a.previous, nowIso(), s.id);
  audit(engine.db, { actor: principal.id, orgId: s.org_id, action: 'checkout.layout.rollback', resource: `${s.id}@v${a.version}->v${a.previous}`, decision: 'allow', now: engine.now() });
  return layoutState(engine, principal, storeId);
}
// Preview: renderiza os estados loading/error/pending/success a partir do layout (HTML so com texto escapado; valores = amostra, nunca dados reais).
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const PREVIEW_STATES = ['loading', 'error', 'pending', 'success'];
export function previewLayout(engine, principal, storeId, version, state = 'success') {
  const s = store(engine, principal, storeId, 'commerce.read'); if (!PREVIEW_STATES.includes(state)) throw bad('BAD_REQUEST', 'state');
  const r = engine.db.prepare('SELECT * FROM checkout_layouts WHERE store_id=? AND version=?').get(s.id, Number(version)); if (!r) throw bad('NOT_FOUND', 'versao');
  const d = JSON.parse(r.data); const b = d.brand ?? {};
  const msg = { loading: 'Calculando seu pedido...', error: 'Nao foi possivel concluir o pagamento. Revise os dados e tente de novo.', pending: 'Pagamento pendente. Aguardando confirmacao do banco.', success: 'Pedido confirmado (amostra de pre-visualizacao).' }[state];
  const fields = d.fields.map((f) => `<label>${esc(f)}<input disabled aria-label="${esc(f)}"></label>`).join('');
  const bumps = d.orderBumps.map((x) => `<label><input type="checkbox" disabled> ${esc(x.label)}</label>`).join('');
  const trust = d.trust.map((t) => `<li>${esc(t)}</li>`).join('');
  const ship = d.model === 'digital' ? '' : `<fieldset data-section="shipping"><legend>${esc(d.shippingSection?.title || 'Entrega')}</legend><p>${esc(d.shippingSection?.note ?? '')}</p></fieldset>`;
  const pay = `<fieldset data-section="payment"><legend>Pagamento</legend><ol>${(d.paymentSection?.methodsOrder ?? PAY_METHODS).map((m) => `<li>${esc(m)}</li>`).join('')}</ol>${state === 'error' ? `<p role="alert">${esc(d.paymentSection?.declineMessage || 'Pagamento recusado.')}</p>` : ''}</fieldset>`;
  const html = `<section data-model="${esc(d.model)}" data-state="${esc(state)}"><header>${esc(d.slots?.header ?? '')}</header>${d.announcement ? `<p data-section="announcement">${esc(d.announcement)}</p>` : ''}<p role="status">${esc(state === 'success' && d.postPayment?.thankYou ? d.postPayment.thankYou : msg)}</p><form>${fields}${ship}${pay}${bumps}<button type="button" disabled>${esc(d.button?.label || 'Finalizar compra')}</button></form><ul>${trust}</ul><footer>${esc(d.slots?.footer ?? '')}</footer></section>`;
  return { version: r.version, state, html, css: { '--ck-primary': b.primary ?? '#0b6e4f', '--ck-bg': b.background ?? '#ffffff', '--ck-text': b.text ?? '#1a1a1a' }, sample: true };
}

// ---------------- matriz de compatibilidade por destino (CHECK-09) ----------------
export const COMPAT_STATES = ['documentado', 'local_tested', 'sandbox_tested', 'requires_permission', 'requires_paid_plan', 'unsupported', 'unknown', 'blocked_license'];
export function compatibilityMatrix() {
  const row = (target, state, note) => ({ target, state, note });
  return { items: [
    row('tentacle (checkout proprio)', 'local_tested', 'Motor local testado com PSP fixture; sem cobranca real.'),
    row('psp real (Mercado Pago/Stripe/outro)', 'requires_permission', 'Depende de conta de teste e credencial protegida do proprietario.'),
    row('shopify checkout', 'requires_paid_plan', 'Checkout customizado do Shopify exige plano que o permita; nao validado sem conta de teste.'),
    row('nuvemshop checkout', 'unknown', 'Sem conta de teste; nenhuma homologacao reivindicada.'),
    row('checkout externo homologado', 'requires_permission', 'Exige homologacao por fornecedor e plano Plus+.'),
  ] };
}

// ---------------- upsell/downsell pos-compra (consentimento explicito; downsell so depois de recusar o upsell) ----------------
export function respondOffer(engine, principal, storeId, orderId, { kind, decision, consent }) {
  const s = store(engine, principal, storeId, 'commerce.write');
  if (!['upsell', 'downsell'].includes(kind) || !['accepted', 'declined'].includes(decision)) throw bad('BAD_REQUEST', 'oferta');
  requireCap(engine, principal, s, kind === 'upsell' ? 'checkout.upsell' : 'checkout.downsell');
  const app = appConfig(engine, s, kind); if (!app) throw bad('CONFLICT', 'APP_NOT_ENABLED');
  const o = engine.db.prepare("SELECT * FROM orders WHERE id=? AND store_id=? AND status='paid'").get(orderId, s.id); if (!o) throw bad('NOT_FOUND', 'pedido pago');
  if (engine.db.prepare('SELECT 1 FROM offer_events WHERE store_id=? AND order_id=? AND kind=?').get(s.id, o.id, kind)) throw bad('CONFLICT', 'OFFER_ALREADY_ANSWERED');
  if (kind === 'downsell') { const up = engine.db.prepare("SELECT decision FROM offer_events WHERE store_id=? AND order_id=? AND kind='upsell'").get(s.id, o.id); if (up?.decision !== 'declined') throw bad('CONFLICT', 'DOWNSELL_REQUIRES_UPSELL_DECLINED'); }
  if (decision === 'accepted' && consent !== true) throw bad('BAD_REQUEST', 'CONSENT_REQUIRED'); // nunca aceita por padrao
  engine.db.prepare('INSERT INTO offer_events(store_id,order_id,kind,decision,at) VALUES (?,?,?,?,?)').run(s.id, o.id, kind, decision, nowIso());
  if (decision === 'declined') return { kind, decision };
  const sess = startSession(engine, principal, storeId, { items: [{ sku: app.sku, qty: 1 }] });
  engine.db.prepare('UPDATE checkout_sessions SET customer=? WHERE id=?').run(JSON.stringify({ offer: { kind, bps: app.discountBps ?? 0 } }), sess.id);
  return { kind, decision, sessionId: sess.id, offer: { sku: app.sku, label: app.label, discountBps: app.discountBps ?? 0 } };
}

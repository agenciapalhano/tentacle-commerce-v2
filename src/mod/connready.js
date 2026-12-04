// Prontidao dos conectores de terceiros (98 provedores do catalogo). Para cada provedor: contrato canonico por capacidade, slots de credencial (cofre existente,
// nome `conn.<provedor>.<slot>`; o valor nunca passa por aqui), construtor de requisicao + validador em DRY-RUN com dados reais da loja e historico auditavel.
// HONESTIDADE: nenhum cliente HTTP de provedor e executado; o payload e canonico (nao e o formato proprietario de cada API, que exige a documentacao/credencial do provedor).
// Chamada real = 423 EXTERNAL_BLOCKED (sem credencial, ou com credencial mas sem autorizacao do proprietario). Estado maximo: `configurado`; nunca `operacional`.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { register } from './router.js';
import { S, rec, bad, txt, oneOf, newId, nowIso, json, EMAIL, paging } from './kit.js';
import { OP } from './opkit.js';

const CAT = JSON.parse(fs.readFileSync(new URL('../../catalog/integrations.json', import.meta.url), 'utf8'));
const SLOTS = { pagamentos: ['api_key', 'webhook_secret'], logistica: ['api_key'], marketplaces: ['client_id', 'client_secret', 'refresh_token'], 'erp-fiscal': ['api_key'], marketing: ['access_token'], atendimento: ['api_key'], email: ['api_key'], busca: ['api_key'], conteudo: ['api_key'], infra: ['api_token'], identidade: ['client_id', 'client_secret'], ia: ['api_key'], plataformas: ['access_token'] };
const CAPS = { pagamentos: ['payment.charge', 'orders.export'], logistica: ['shipping.quote'], marketplaces: ['products.export', 'orders.export'], 'erp-fiscal': ['orders.export', 'products.export'], marketing: ['products.export', 'analytics.event'], atendimento: ['message.send', 'orders.export'], email: ['message.send'], busca: ['products.export'], conteudo: ['products.export'], infra: [], identidade: ['auth.oidc'], ia: ['ai.inference'], plataformas: ['products.export', 'orders.export'] };
const PROV = CAT.providers.map((p) => ({ id: p.id, name: p.name, category: p.category, route: p.category === 'marketplaces' ? 'via_hub' : 'direct', slots: SLOTS[p.category] ?? ['api_key'], capabilities: CAPS[p.category] ?? [] }));
export const providers = () => PROV;
const prov = (id) => { const p = PROV.find((x) => x.id === String(id)); if (!p) throw bad('NOT_FOUND'); return p; };
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const credName = (p, slot) => `conn.${p.id}.${slot}`;
const present = (db, orgId, p) => p.slots.filter((sl) => db.prepare('SELECT 1 FROM credentials WHERE org_id=? AND name=? AND revoked_at IS NULL').get(orgId, credName(p, sl)));
const stateOf = (db, orgId, p) => { const have = present(db, orgId, p); const miss = p.slots.filter((x) => !have.includes(x)); return { state: miss.length ? 'implementado' : 'configurado', blocked: miss.length ? 'blocked_no_credentials' : 'blocked_pending_owner_authorization', missingCredentials: miss.map((x) => credName(p, x)), liveCall: 'bloqueada (423)' }; };

// ---- mapeadores canonicos (dados reais da loja) ----
const catalogOf = (db, s) => db.prepare("SELECT p.sku, p.title, p.description, p.status, v.sku vsku, v.price_cents, v.stock FROM products p JOIN variants v ON v.product_id=p.id WHERE p.store_id=? ORDER BY v.sku LIMIT 500").all(s.id).map((r) => ({ id: r.vsku, groupId: r.sku, title: r.title, description: r.description, price: { amountCents: r.price_cents, currency: s.currency }, availability: r.status !== 'active' ? 'draft' : (r.stock > 0 ? 'in_stock' : 'out_of_stock'), quantity: r.stock }));
const orderOf = (db, s, id) => { const o = db.prepare('SELECT * FROM orders WHERE store_id=? AND id=?').get(s.id, String(id ?? '')); if (!o) throw bad('BAD_REQUEST', 'orderId inexistente nesta loja'); return o; };
const MAP = {
  'products.export': (c, s) => { const items = catalogOf(c.engine.db, s); return { items, count: items.length }; },
  'orders.export': (c, s, b) => { const o = orderOf(c.engine.db, s, b.orderId); return { externalId: o.id, status: o.status, totalCents: o.total_cents, currency: s.currency, items: json(o.items, []).map((i) => ({ sku: i.sku, qty: i.qty })), createdAt: o.created_at }; },
  'payment.charge': (c, s, b) => { const o = orderOf(c.engine.db, s, b.orderId); const method = oneOf(b.method ?? 'pix', ['pix', 'card', 'boleto'], 'method'); return { reference: `${o.id}:${method}`, amountCents: o.total_cents, currency: s.currency, method, idempotencyKey: sha(`${s.id}:${o.id}:${method}`).slice(0, 32) }; },
  'shipping.quote': (c, s, b) => { const zip = String(b.destinationZip ?? '').replace(/\D/g, ''); if (zip.length !== 8) throw bad('BAD_REQUEST', 'destinationZip'); const items = Array.isArray(b.items) ? b.items : []; if (!items.length || items.length > 50) throw bad('BAD_REQUEST', 'items'); return { destinationZip: zip, items: items.map((i) => { const v = c.engine.db.prepare('SELECT sku FROM variants WHERE store_id=? AND sku=?').get(s.id, String(i.sku)); if (!v || !Number.isInteger(i.qty) || i.qty < 1) throw bad('BAD_REQUEST', `item ${i.sku}`); return { sku: v.sku, qty: i.qty }; }) }; },
  'analytics.event': (c, s, b) => { const o = orderOf(c.engine.db, s, b.orderId); return { name: 'purchase', transactionId: o.id, valueCents: o.total_cents, currency: s.currency, items: json(o.items, []).map((i) => ({ item_id: i.sku, quantity: i.qty })) }; },
  'message.send': (c, s, b) => { const to = String(b.to ?? '').trim().toLowerCase(); if (!EMAIL.test(to)) throw bad('BAD_REQUEST', 'to'); return { to, subject: txt(b.subject ?? '', 120, 'subject'), body: txt(b.body ?? '', 2000, 'body'), delivery: 'enqueue-only' }; },
  'auth.oidc': (c, s) => ({ issuerPlaceholder: 'https://<idp>', redirectUri: `https://<painel>/auth/sso/callback`, scopes: ['openid', 'email', 'profile'], pkce: true, orgBound: true, storeId: s.id }),
  'ai.inference': () => { throw bad('CONFLICT', 'inferencia real bloqueada: sem modelo autorizado (fixtures nao sao IA)', { reason: 'AI_UNAVAILABLE' }); },
};
register([
  ['GET', '/api/stores/:sid/integrations/readiness', (c) => { const s = S(c, 'commerce.read', 'settings'); const cat = c.q.category ? String(c.q.category) : null; const db = c.engine.db;
    return { items: PROV.filter((p) => !cat || p.category === cat).map((p) => ({ id: p.id, name: p.name, category: p.category, route: p.route, capabilities: p.capabilities, ...stateOf(db, s.org_id, p) })), note: 'Dry-run com dados reais da loja; nenhuma chamada externa. Credenciais ficam no cofre (nome conn.<provedor>.<slot>).' }; }],
  ['GET', '/api/stores/:sid/integrations/:provider', (c) => { const s = S(c, 'commerce.read', 'settings'); const p = prov(c.params.provider); return { ...p, ...stateOf(c.engine.db, s.org_id, p), runs: c.engine.db.prepare('SELECT id, capability, ok, at FROM integration_runs WHERE store_id=? AND provider=? ORDER BY at DESC LIMIT 20').all(s.id, p.id) }; }],
  ['POST', '/api/stores/:sid/integrations/:provider/dry-run', (c) => { const s = S(c, 'commerce.write', 'settings'); const p = prov(c.params.provider); const b = c.body ?? {}; const cap = oneOf(b.capability, p.capabilities, 'capability'); const errors = []; let payload = null;
    try { payload = MAP[cap](c, s, b); } catch (e) { if (e.code === 'BAD_REQUEST' || e.code === 'CONFLICT') errors.push(e.message); else throw e; }
    const id = newId('irn'); c.engine.db.prepare('INSERT INTO integration_runs(id,store_id,provider,capability,ok,errors,payload_sha,by_user,at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, s.id, p.id, cap, errors.length ? 0 : 1, JSON.stringify(errors), sha(JSON.stringify(payload ?? {})), c.principal.id, nowIso()); rec(c, s, 'integration.dryrun', `${p.id}/${cap}`, errors.length ? 'invalid' : 'ok');
    return { __status: errors.length ? 422 : 200, body: { runId: id, provider: p.id, capability: cap, ok: !errors.length, errors, request: errors.length ? null : { method: 'POST', target: `<base do provedor ${p.id}>/<recurso>`, authHeader: `Authorization (cofre: ${credName(p, p.slots[0])})`, body: payload }, simulated: true, networkCall: false } }; }],
  ['POST', '/api/stores/:sid/integrations/:provider/live', (c) => { const s = S(c, 'commerce.write', 'settings'); const p = prov(c.params.provider); const st = stateOf(c.engine.db, s.org_id, p); rec(c, s, 'integration.live.denied', p.id, st.blocked); return { __status: 423, body: { error: { code: 'EXTERNAL_BLOCKED', message: 'Operacao externa bloqueada.', detail: { reason: st.blocked, missing: st.missingCredentials } } } }; }],
  ['GET', '/api/master/integrations/readiness', (c) => { OP(c); const db = c.engine.db; const by = {}; for (const p of PROV) { const k = by[p.category] ??= { total: 0, withCapabilities: 0 }; k.total++; if (p.capabilities.length) k.withCapabilities++; } return { total: PROV.length, byCategory: by, states: { implementado: PROV.length, configurado: 0 }, note: 'Estado por loja em /api/stores/:sid/integrations/readiness.', credentialsInDb: db.prepare("SELECT COUNT(*) n FROM credentials WHERE name LIKE 'conn.%' AND revoked_at IS NULL").get().n }; }],
]);

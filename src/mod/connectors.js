// Conectores ERP/apps (contrato + fixture local). Nenhum conector fala com servico externo: os reais ficam blocked_no_credentials/blocked_no_contract.
// O conector 'erp_fixture' valida o CONTRATO canonico (payload de pedido/estoque) e registra a execucao como simulated; nunca ha chamada de rede.
// Segredos: apenas referencia (secret_ref); o valor nunca e aceito/armazenado aqui (cofre existente).
import crypto from 'node:crypto';
import { register } from './router.js';
import { S, rec, bad, txt, oneOf, newId, nowIso, json } from './kit.js';
import { entitled } from '../entitlements.js';

export const CONNECTORS = {
  erp_fixture: { name: 'ERP (fixture local)', kind: 'erp', live: false, capabilities: ['orders.export', 'stock.import', 'products.export'], permissions: ['orders.read', 'catalog.read'], status: 'fixture_available' },
  erp_bling: { name: 'ERP Bling', kind: 'erp', live: true, capabilities: ['orders.export', 'stock.import'], permissions: ['orders.read', 'catalog.read'], status: 'blocked_no_credentials' },
  erp_tiny: { name: 'ERP Tiny', kind: 'erp', live: true, capabilities: ['orders.export'], permissions: ['orders.read'], status: 'blocked_no_credentials' },
  invoice_nfe: { name: 'Emissor de NF-e', kind: 'fiscal', live: true, capabilities: ['invoice.issue'], permissions: ['orders.read'], status: 'blocked_no_contract' },
  carrier_live: { name: 'Transportadora (API real)', kind: 'logistics', live: true, capabilities: ['label.issue', 'tracking.sync'], permissions: ['shipping.write'], status: 'blocked_no_credentials' },
};
const adminOf = (c) => S(c, 'commerce.write', 'settings');
const inst = (db, s, id) => { const r = db.prepare('SELECT * FROM connector_instances WHERE store_id=? AND id=?').get(s.id, String(id)); if (!r) throw bad('NOT_FOUND'); return r; };
// Niveis de maturidade (ordem do proprietario). Classificacao HONESTA: so sobe de nivel com evidencia registrada.
export const LEVELS = ['programado', 'testado_com_fixture', 'testado_em_sandbox', 'homologado', 'operacional_em_producao'];
const maturityOf = (id, k) => k.live
  ? { level: null, label: 'catalogado (sem cliente programado)', evidence: 'entrada de contrato; sem credenciais ou contrato do provedor, nada foi programado contra a API real', blocker: k.status }
  : { level: 'testado_com_fixture', label: 'testado com fixture', evidence: 'test/operator.test.js e test/drop.test.js (contrato, idempotencia, logs, erros); sem chamada de rede', blocker: 'sandbox/homologacao dependem de credenciais do provedor' };
const orderPayload = (db, s, o) => ({ externalId: o.id, status: o.status, totalCents: o.total_cents, currency: 'BRL', items: json(o.items, []).map((i) => ({ sku: i.sku, qty: i.qty })), createdAt: o.created_at, store: s.id });
const validOrder = (p) => { const e = []; if (!p.externalId) e.push('externalId'); if (!Number.isInteger(p.totalCents)) e.push('totalCents'); if (!Array.isArray(p.items) || !p.items.length) e.push('items'); for (const i of p.items ?? []) if (!i.sku || !Number.isInteger(i.qty) || i.qty < 1) e.push(`item:${i.sku ?? '?'}`); return e; };

register([
  ['GET', '/api/stores/:sid/connectors/catalog', (c) => { S(c, 'commerce.read', 'settings'); return Object.entries(CONNECTORS).map(([id, k]) => ({ id, ...k, maturity: maturityOf(id, k), levels: LEVELS, network: k.live ? 'bloqueado: sem credenciais/contrato nesta fase' : 'nenhuma chamada de rede (fixture)' })); }],
  ['POST', '/api/stores/:sid/connectors', (c) => { const s = adminOf(c); const k = CONNECTORS[String(c.body.connector)]; if (!k) throw bad('NOT_FOUND', 'conector'); const e = entitled(s, 'api.own'); if (!e.allowed) throw Object.assign(new Error(e.reason), { code: 'PLAN_LIMIT' });
    const scopes = Array.isArray(c.body.scopes) ? c.body.scopes.map(String) : []; if (scopes.some((x) => !k.capabilities.includes(x))) throw bad('BAD_REQUEST', 'escopo fora das capacidades do conector'); const ref = c.body.secretRef == null ? null : txt(c.body.secretRef, 80, 'secretRef'); if (c.body.secret !== undefined || c.body.apiKey !== undefined || c.body.token !== undefined) throw bad('BAD_REQUEST', 'segredo nao e aceito aqui: use referencia ao cofre');
    if (c.engine.db.prepare('SELECT 1 FROM connector_instances WHERE store_id=? AND connector=?').get(s.id, c.body.connector)) throw bad('CONFLICT', 'ja configurado'); const id = newId('cni'); c.engine.db.prepare('INSERT INTO connector_instances(id,store_id,connector,status,scopes,secret_ref,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, s.id, c.body.connector, k.status, JSON.stringify(scopes), ref, c.principal.id, nowIso()); rec(c, s, 'connector.create', id, { connector: c.body.connector }); return { id, connector: c.body.connector, status: k.status, scopes }; }],
  ['GET', '/api/stores/:sid/connectors', (c) => { const s = S(c, 'commerce.read', 'settings'); return c.engine.db.prepare('SELECT id,connector,status,scopes,secret_ref secretRef,created_at createdAt FROM connector_instances WHERE store_id=?').all(s.id).map((r) => ({ ...r, scopes: json(r.scopes, []) })); }],
  ['POST', '/api/stores/:sid/connectors/:id/test', (c) => { const s = adminOf(c); const db = c.engine.db; const i = inst(db, s, c.params.id); const k = CONNECTORS[i.connector]; if (k.live) throw bad('CONFLICT', `bloqueado: ${k.status}`);
    const o = db.prepare("SELECT * FROM orders WHERE store_id=? ORDER BY created_at DESC LIMIT 1").get(s.id); const checks = [{ name: 'capacidades declaradas', ok: k.capabilities.length > 0 }, { name: 'escopos dentro das capacidades', ok: json(i.scopes, []).every((x) => k.capabilities.includes(x)) }, { name: 'sem segredo armazenado', ok: true }];
    if (o) { const err = validOrder(orderPayload(db, s, o)); checks.push({ name: 'payload canonico de pedido', ok: err.length === 0, detail: err }); } else checks.push({ name: 'payload canonico de pedido', ok: null, detail: 'sem pedidos para validar' }); return { connector: i.connector, simulated: true, checks, passed: checks.every((x) => x.ok !== false) }; }],
  ['POST', '/api/stores/:sid/connectors/:id/export-orders', (c) => { const s = adminOf(c); const db = c.engine.db; const i = inst(db, s, c.params.id); const k = CONNECTORS[i.connector]; if (k.live) throw bad('CONFLICT', `bloqueado: ${k.status}`); if (!json(i.scopes, []).includes('orders.export')) throw Object.assign(new Error('SCOPE_MISSING:orders.export'), { code: 'FORBIDDEN' });
    const ev = txt(c.headers['idempotency-key'] ?? c.body.eventId, 80, 'eventId'); const old = db.prepare('SELECT * FROM connector_runs WHERE instance_id=? AND event_id=?').get(i.id, ev); if (old) return { __status: 200, body: { runId: old.id, status: old.status, replayed: true, report: json(old.report, {}) } };
    const rows = db.prepare("SELECT * FROM orders WHERE store_id=? AND status='paid' ORDER BY created_at LIMIT 200").all(s.id); const out = []; for (const o of rows) { const p = orderPayload(db, s, o); const err = validOrder(p); out.push({ orderId: o.id, valid: err.length === 0, errors: err }); }
    const hash = crypto.createHash('sha256').update(JSON.stringify(out)).digest('hex'); const report = { orders: out.length, invalid: out.filter((x) => !x.valid).length, transport: 'nenhum (simulado): nada foi enviado ao ERP' }; const id = newId('cnr'); db.prepare("INSERT INTO connector_runs(id,store_id,instance_id,kind,event_id,status,payload_hash,report,at) VALUES (?,?,?,'orders.export',?,'simulated',?,?,?)").run(id, s.id, i.id, ev, hash, JSON.stringify(report), nowIso()); rec(c, s, 'connector.export', id, { orders: out.length }); return { runId: id, status: 'simulated', report }; }],
  ['GET', '/api/stores/:sid/connectors/:id/runs', (c) => { const s = S(c, 'commerce.read', 'settings'); const i = inst(c.engine.db, s, c.params.id); return c.engine.db.prepare('SELECT id,kind,event_id eventId,status,report,at FROM connector_runs WHERE instance_id=? ORDER BY at DESC LIMIT 50').all(i.id).map((r) => ({ ...r, report: json(r.report, {}) })); }],
  ['DELETE', '/api/stores/:sid/connectors/:id', (c) => { const s = adminOf(c); const i = inst(c.engine.db, s, c.params.id); c.engine.db.prepare('DELETE FROM connector_instances WHERE id=?').run(i.id); rec(c, s, 'connector.delete', i.id); return { deleted: i.id }; }],
]);
void oneOf;

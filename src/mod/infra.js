// Dominios, subdominio, DNS e SSL (ADM-15) como CONTRATO + infraestrutura SIMULADA. Nenhum DNS produtivo e alterado, nenhum certificado real e emitido,
// nenhum provedor e contatado. A verificacao usa um resolvedor injetavel (engine.dnsResolver, fixture); sem ele, permanece pendente.
import crypto from 'node:crypto';
import { register } from './router.js';
import { S, rec, bad, txt, newId, nowIso, oneOf } from './kit.js';
import { audit } from '../audit.js';
import { isOperator } from '../tenancy.js';

const HOST = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;
const RESERVED = ['tentacle.digital', 'tentacle.local', 'localhost'];
const SIM_SUFFIX = 'preview.tentacle.invalid'; // TLD .invalid: nunca resolve; subdominios de previa sao apenas identificadores
const view = (d) => ({ id: d.id, hostname: d.hostname, kind: d.kind, status: d.status, ssl: d.ssl_status, dns: d.kind === 'custom' ? { records: [{ type: 'CNAME', name: d.hostname, value: `${d.store_id}.${SIM_SUFFIX}` }, { type: 'TXT', name: `_tentacle-verify.${d.hostname}`, value: d.token }], note: 'registros ESPERADOS (contrato); nada foi publicado no DNS' } : null });

register([
  ['POST', '/api/stores/:sid/domains', (c) => { const s = S(c, 'commerce.write', 'settings'); const db = c.engine.db; const kind = oneOf(c.body.kind ?? 'custom', ['subdomain', 'custom'], 'kind'); let host;
    if (kind === 'subdomain') { const label = String(c.body.label ?? ''); if (!/^[a-z0-9][a-z0-9-]{2,30}$/.test(label)) throw bad('BAD_REQUEST', 'label'); host = `${label}.${SIM_SUFFIX}`; }
    else { host = String(c.body.hostname ?? '').toLowerCase(); if (!HOST.test(host) || RESERVED.some((r) => host === r || host.endsWith(`.${r}`)) || host.endsWith('.invalid')) throw bad('BAD_REQUEST', 'hostname invalido ou reservado'); }
    if (db.prepare('SELECT 1 FROM store_domains WHERE hostname=?').get(host)) throw bad('CONFLICT', 'hostname ja em uso'); if (db.prepare('SELECT COUNT(*) n FROM store_domains WHERE store_id=?').get(s.id).n >= 5) throw bad('CONFLICT', 'limite de dominios por loja');
    const id = newId('dom'); const token = `tentacle-verify-${crypto.randomBytes(12).toString('hex')}`; db.prepare('INSERT INTO store_domains(id,store_id,hostname,kind,status,token,ssl_status,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, s.id, host, kind, kind === 'subdomain' ? 'verified' : 'pending_dns', token, kind === 'subdomain' ? 'issued_simulated' : 'none', nowIso()); rec(c, s, 'domain.create', id, { host }); return view(db.prepare('SELECT * FROM store_domains WHERE id=?').get(id)); }],
  ['GET', '/api/stores/:sid/domains', (c) => { const s = S(c, 'commerce.read', 'settings'); return c.engine.db.prepare('SELECT * FROM store_domains WHERE store_id=? ORDER BY created_at').all(s.id).map(view); }],
  ['POST', '/api/stores/:sid/domains/:id/verify', async (c) => { const s = S(c, 'commerce.write', 'settings'); const db = c.engine.db; const d = db.prepare('SELECT * FROM store_domains WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!d) throw bad('NOT_FOUND'); if (d.status === 'verified') return { __status: 200, body: { ...view(d), replayed: true } };
    const r = c.engine.dnsResolver; if (typeof r !== 'function') return { ...view(d), verified: false, reason: 'resolvedor DNS nao configurado (simulado): nenhuma consulta real foi feita' };
    let res; try { res = await r(d.hostname); } catch { return { ...view(d), verified: false, reason: 'falha no resolvedor' }; }
    const ok = Array.isArray(res?.txt) && res.txt.includes(d.token) && String(res?.cname ?? '').toLowerCase() === `${d.store_id}.${SIM_SUFFIX}`; db.prepare('UPDATE store_domains SET status=? WHERE id=?').run(ok ? 'verified' : 'failed', d.id); rec(c, s, 'domain.verify', d.id, { ok }); return { ...view(db.prepare('SELECT * FROM store_domains WHERE id=?').get(d.id)), verified: ok }; }],
  ['POST', '/api/stores/:sid/domains/:id/ssl', (c) => { const s = S(c, 'commerce.write', 'settings'); const db = c.engine.db; const d = db.prepare('SELECT * FROM store_domains WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!d) throw bad('NOT_FOUND'); if (d.status !== 'verified') throw bad('CONFLICT', 'dominio nao verificado'); db.prepare("UPDATE store_domains SET ssl_status='issued_simulated' WHERE id=?").run(d.id); rec(c, s, 'domain.ssl', d.id); return { ...view({ ...d, ssl_status: 'issued_simulated' }), note: 'certificado SIMULADO: nenhuma autoridade certificadora foi contatada' }; }],
  ['DELETE', '/api/stores/:sid/domains/:id', (c) => { const s = S(c, 'commerce.write', 'settings'); const r = c.engine.db.prepare('DELETE FROM store_domains WHERE store_id=? AND id=?').run(s.id, c.params.id); if (!r.changes) throw bad('NOT_FOUND'); rec(c, s, 'domain.delete', c.params.id); return { deleted: c.params.id }; }],
  ['GET', '/api/master/infra', (c) => { const { engine, principal } = c; if (!isOperator(engine.db, principal.orgId)) { audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'master.infra', decision: 'deny', reason: 'NOT_OPERATOR', now: engine.now() }); throw Object.assign(new Error('NOT_OPERATOR'), { code: 'FORBIDDEN' }); } engine._assert(principal, 'master.read', { orgId: principal.orgId });
    const db = engine.db; return { mode: 'simulado', domains: db.prepare('SELECT status, ssl_status ssl, COUNT(*) n FROM store_domains GROUP BY status, ssl_status').all(), stores: db.prepare('SELECT COUNT(*) n FROM stores').get().n, resources: [{ name: 'banco de dados', state: 'sqlite local' }, { name: 'DNS produtivo', state: 'nao alterado (bloqueado por regra)' }, { name: 'CDN/hospedagem', state: 'nao contratada' }, { name: 'certificados', state: 'simulados' }], blocked: ['provedor DNS/SSL real', 'hospedagem de producao'] }; }],
]);
void txt;

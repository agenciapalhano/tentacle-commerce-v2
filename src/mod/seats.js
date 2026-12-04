// Q31: concessao de assentos adicionais de usuarios por loja, SOMENTE pela operadora (MFA fresco, motivo obrigatorio, auditado). Sem preco: valores dependem de Q12/Q28.
import { register } from './router.js';
import { S, bad, int, nowIso } from './kit.js';
import { audit } from '../audit.js';
import { isOperator, seatLimit, seatsUsed } from '../tenancy.js';
import { limitOf } from '../entitlements.js';

const OPR = (c) => { const { engine, principal } = c; if (!isOperator(engine.db, principal.orgId)) throw Object.assign(new Error('NOT_OPERATOR'), { code: 'FORBIDDEN' }); engine._assert(principal, 'master.admin', { orgId: principal.orgId, critical: true }); };
const rep = (db, s) => ({ plan: s.plan, used: seatsUsed(db, s.id), limit: seatLimit(db, s) === Infinity ? 'ilimitado' : seatLimit(db, s), extraGranted: db.prepare('SELECT extra, note, granted_by grantedBy, at FROM store_seat_grants WHERE store_id=?').get(s.id) ?? null, includesOwner: true });
register([
  ['GET', '/api/stores/:sid/seats', (c) => rep(c.engine.db, S(c, 'commerce.read', 'settings'))],
  ['POST', '/api/master/stores/:sid/seats', (c) => { OPR(c); const db = c.engine.db; const s = db.prepare('SELECT * FROM stores WHERE id=?').get(c.params.sid); if (!s) throw bad('NOT_FOUND'); const extra = int(c.body.extra, 'extra', { min: 0, max: 1000 }); const note = c.body.note; if (typeof note !== 'string' || note.trim().length < 5 || note.length > 300) throw bad('BAD_REQUEST', 'motivo obrigatorio (5 a 300 caracteres)');
    const base = limitOf(s, 'users'); if (base !== Infinity && seatsUsed(db, s.id) > base + extra) throw bad('CONFLICT', 'ha usuarios ativos alem do novo limite');
    db.prepare('INSERT INTO store_seat_grants(store_id,extra,note,granted_by,at) VALUES (?,?,?,?,?) ON CONFLICT(store_id) DO UPDATE SET extra=excluded.extra, note=excluded.note, granted_by=excluded.granted_by, at=excluded.at').run(s.id, extra, note.trim(), c.principal.id, nowIso());
    audit(db, { actor: c.principal.id, orgId: c.principal.orgId, action: 'master.seats.grant', resource: s.id, decision: 'allow', reason: `extra=${extra}`, now: c.engine.now() }); return { __status: 200, body: rep(db, s) }; }],
]);

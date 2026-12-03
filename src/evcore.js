// Nucleo do barramento de eventos (01-08): grava o evento e cria entregas para as assinaturas ativas que casam com o topico.
// Sem dependencia do kit (para poder ser chamado de audit.js). Nunca lanca: falha de evento nao pode quebrar quem o originou.
import { newId } from './db.js';

export const TOPIC = /^[a-z][a-z0-9._-]{1,80}$/;
let depth = 0;
export const withDepth = (n, fn) => { const prev = depth; depth = n; try { return fn(); } finally { depth = prev; } };
export const currentDepth = () => depth;
export const topicRegex = (pattern) => new RegExp(`^${String(pattern).split('*').map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);
const MAX_DEPTH = 3;

export function emit(db, orgId, topic, payload = {}, { idem = null, source = 'api', now = Date.now() } = {}) {
  try {
    if (!orgId || !TOPIC.test(topic)) return null;
    const subs = db.prepare("SELECT key, data FROM rec WHERE org_id=? AND kind='evsub' AND status='active'").all(orgId).map((r) => ({ key: r.key, ...JSON.parse(r.data) })).filter((s) => topicRegex(s.pattern).test(topic));
    if (source === 'audit' && subs.length === 0) return null; // eventos derivados de auditoria so existem se alguem os consome
    const id = newId('ev'); const body = JSON.stringify(payload ?? {}).slice(0, 4000);
    if (idem) { const ex = db.prepare('SELECT id FROM ev_events WHERE org_id=? AND idem_key=?').get(orgId, idem); if (ex) return { id: ex.id, duplicate: true, deliveries: 0 }; }
    db.prepare('INSERT INTO ev_events(id,org_id,topic,payload,idem_key,depth,source,at_ms) VALUES (?,?,?,?,?,?,?,?)').run(id, orgId, topic, body, idem, depth, source, now);
    let n = 0; if (depth < MAX_DEPTH) for (const s of subs) { db.prepare("INSERT INTO ev_deliveries(id,org_id,event_id,sub_key,status,attempts,next_at_ms,updated_ms) VALUES (?,?,?,?, 'pending',0,?,?)").run(newId('dl'), orgId, id, s.key, now, now); n += 1; }
    return { id, duplicate: false, deliveries: n, loopGuard: depth >= MAX_DEPTH && subs.length > 0 };
  } catch { return null; }
}

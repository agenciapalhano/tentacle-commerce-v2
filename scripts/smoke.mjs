import { makeEnv, startSession, drive, OWNER_A } from '../test/helpers.js';
import { boardProjection } from '../src/state.js';

const { engine, db } = makeEnv();
engine.grantPilot(OWNER_A, { orgId: 'org-a', projects: ['PRJ-A'] });
const { sessionId } = startSession(engine);
await drive(engine, sessionId);
const b = boardProjection(db, sessionId);
for (const t of b.tasks) console.log(t.key.padEnd(15), t.status.padEnd(18), t.attempt, t.error ? `${t.error.code}: ${t.error.message}` : '');
const diag = db.prepare('SELECT incident_id,detail FROM restricted_log').all();
for (const d of diag) console.log('RESTRICTED', d.incident_id, d.detail.slice(0, 600));

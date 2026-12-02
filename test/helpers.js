import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { Engine } from '../src/engine.js';
import { handlers } from '../src/pipeline.js';
import { SimulatedProvider } from '../src/provider.js';
import { SCRIPTS, SYNTHETIC_BRIEFING } from '../src/simulated/scripts.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SKELETON = path.join(root, 'fixtures/target-skeleton');
export const HARNESS = path.join(root, 'scripts/acceptance-harness.mjs');
export { SYNTHETIC_BRIEFING };

// Principals SINTETICOS (marcados): jamais representam consentimento real do proprietario.
export const OWNER_A = { id: 'human:owner-a (teste sintetico)', kind: 'human', orgId: 'org-a', roles: ['owner'], projects: '*', synthetic: true, mfaAt: Date.now() };
export const MEMBER_A = { id: 'human:member-a (teste sintetico)', kind: 'human', orgId: 'org-a', roles: ['member'], projects: ['PRJ-A'], synthetic: true };
export const OWNER_B = { id: 'human:owner-b (teste sintetico)', kind: 'human', orgId: 'org-b', roles: ['owner'], projects: '*', synthetic: true, mfaAt: Date.now() };
export const AGENT_PRINCIPAL = { id: 'agent:backend-engineer@0.1.0-pilot', kind: 'agent', orgId: 'org-a', roles: ['owner'], projects: '*' };

export function makeEnv({ dbFile = ':memory:', workRoot, limits, hooks, provider, now } = {}) {
  const wr = workRoot ?? fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-pilot-'));
  const db = openDb(dbFile);
  const prov = provider ?? new SimulatedProvider({ scripts: SCRIPTS });
  const engine = new Engine({ db, provider: prov, handlers, workRoot: wr, skeletonDir: SKELETON, harnessPath: HARNESS, limits, hooks, now });
  return { db, engine, provider: prov, workRoot: wr };
}

export function startSession(engine, { scenario = {}, briefing = SYNTHETIC_BRIEFING, targetEnv = 'staging', key = 'idem-1', principal = MEMBER_A, projectId = 'PRJ-A' } = {}) {
  return engine.createSession({ principal, projectId, title: 'Piloto', briefing, targetEnv, idempotencyKey: key, scenario });
}

export const taskStatus = (engine, sessionId, key) => engine.getTask(`${sessionId}:${key}`).status;

export async function drive(engine, sessionId, { approveProposal = true, approveDelivery = true } = {}) {
  await engine.runUntilIdle();
  if (approveProposal && taskStatus(engine, sessionId, 'gate-proposta') === 'awaiting_approval') engine.approve(OWNER_A, `${sessionId}:gate-proposta`, { note: 'teste sintetico' });
  await engine.runUntilIdle();
  if (approveDelivery && taskStatus(engine, sessionId, 'gate-entrega') === 'awaiting_approval') engine.approve(OWNER_A, `${sessionId}:gate-entrega`, { note: 'teste sintetico' });
  await engine.runUntilIdle();
}

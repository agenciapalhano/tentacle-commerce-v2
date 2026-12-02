import { makeEnv, OWNER_A, OWNER_B } from './helpers.js';
import { createUser, setLedger } from './identity-shim.js';
import { createServer } from '../src/server.js';
import { totpAt } from '../src/totp.js';

// Cria duas organizacoes SINTETICAS com papeis distintos e um servidor HTTP real em porta efemera.
export async function bootApi({ serverOpts = {}, envOpts = {}, ledgerFile } = {}) {
  const clock = { t: Date.now() };
  const env = makeEnv({ ...envOpts, now: () => clock.t });
  if (ledgerFile) setLedger(env.db, ledgerFile);
  const pw = 'senha-sintetica-1'; // teste: sem dados reais
  const users = {};
  for (const [id, orgId, roles, projects] of [
    ['owner-a', 'org-a', ['owner'], '*'], ['member-a', 'org-a', ['member'], ['PRJ-A']], ['viewer-a', 'org-a', ['viewer'], ['PRJ-A']],
    ['owner-b', 'org-b', ['owner'], '*'], ['member-b', 'org-b', ['member'], ['PRJ-B']],
  ]) users[id] = { ...createUser(env.db, { id, orgId, kind: 'human', roles, projects, password: pw, synthetic: true }), orgId };
  env.engine.grantPilot({ ...OWNER_A, mfaAt: clock.t }, { orgId: 'org-a', projects: ['PRJ-A'] });
  env.engine.grantPilot({ ...OWNER_B, mfaAt: clock.t }, { orgId: 'org-b', projects: ['PRJ-B'] });

  const server = createServer({ engine: env.engine, background: false, ...serverOpts });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { token, body, headers } = {}) => {
    const res = await fetch(base + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch { /* estatico */ }
    return { status: res.status, headers: res.headers, text, json };
  };
  const login = async (id) => { const r = await call('POST', '/api/login', { body: { userId: id, password: pw } }); return r.json?.token; };
  const mfa = async (token, id) => { clock.t += 31_000; return call('POST', '/api/mfa', { token, body: { code: totpAt(users[id].totpSecret, clock.t) } }); };
  return { ...env, clock, users, server, base, call, login, mfa, pw, close: () => new Promise((r) => server.close(r)) };
}

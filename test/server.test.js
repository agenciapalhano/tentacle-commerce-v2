import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { makeEnv, OWNER_A, MEMBER_A, OWNER_B, SYNTHETIC_BRIEFING } from './helpers.js';
import { createServer, SECURITY_HEADERS } from '../src/server.js';
import { createDraftStore } from '../src/web/draft.js';

async function boot() {
  const env = makeEnv();
  env.engine.grantPilot(OWNER_A, { orgId: 'org-a', projects: ['PRJ-A'] });
  env.engine.grantPilot(OWNER_B, { orgId: 'org-b', projects: ['PRJ-B'] });
  const tokens = new Map([['tok-owner-a', OWNER_A], ['tok-member-a', MEMBER_A], ['tok-owner-b', OWNER_B]]);
  const server = createServer({ engine: env.engine, tokens, background: false });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path, { token, body, headers } = {}) => {
    const res = await fetch(base + path, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* html/css/js */ }
    return { status: res.status, headers: res.headers, text, json };
  };
  return { ...env, server, call, close: () => new Promise((r) => server.close(r)) };
}
const create = (s, token, key, extra = {}) => s.call('POST', '/api/sessions', { token, headers: { 'Idempotency-Key': key }, body: { briefing: SYNTHETIC_BRIEFING, projectId: 'PRJ-A', targetEnv: 'sandbox', title: 'T', ...extra } });

test('API: autenticacao obrigatoria, isolamento por organizacao sem enumeracao, idempotencia e papeis', async () => {
  const s = await boot();
  try {
    assert.equal((await s.call('GET', '/api/sessions')).status, 401);
    assert.equal((await s.call('GET', '/api/sessions', { token: 'invalido' })).status, 401);

    const noKey = await s.call('POST', '/api/sessions', { token: 'tok-member-a', body: { briefing: 'x', projectId: 'PRJ-A', targetEnv: 'sandbox' } });
    assert.equal(noKey.status, 400);
    const c1 = await create(s, 'tok-member-a', 'k1', { scenario: { inject_tool_request: true } });
    const c2 = await create(s, 'tok-member-a', 'k1');
    assert.equal(c1.status, 201); assert.equal(c2.status, 200);
    assert.equal(c1.json.sessionId, c2.json.sessionId);
    assert.equal(s.db.prepare('SELECT scenario FROM sessions').get().scenario, '{}', 'o cliente nao controla o cenario de simulacao');

    const id = c1.json.sessionId;
    assert.equal((await s.call('GET', `/api/sessions/${id}`, { token: 'tok-owner-b' })).status, 404, 'outra organizacao: inexistente');
    assert.equal((await s.call('POST', `/api/sessions/${id}/cancel`, { token: 'tok-owner-b' })).status, 404);
    assert.deepEqual((await s.call('GET', '/api/sessions', { token: 'tok-owner-b' })).json, []);
    assert.equal((await create(s, 'tok-member-a', 'k2', { projectId: 'PRJ-X' })).status, 403);

    await s.engine.runUntilIdle();
    const board = (await s.call('GET', `/api/sessions/${id}`, { token: 'tok-member-a' })).json;
    assert.equal(board.columns.awaiting_approval[0], 'gate-proposta');
    const gate = `${id}:gate-proposta`;
    assert.equal((await s.call('POST', `/api/tasks/${gate}/approve`, { token: 'tok-member-a', body: {} })).status, 403, 'membro nao aprova');
    assert.equal((await s.call('POST', `/api/tasks/${gate}/approve`, { token: 'tok-owner-b', body: {} })).status, 404);
    const ok = await s.call('POST', `/api/tasks/${gate}/approve`, { token: 'tok-owner-a', body: { note: 'teste sintetico' } });
    assert.equal(ok.status, 200);
    assert.equal((await s.call('POST', `/api/tasks/${gate}/approve`, { token: 'tok-owner-a', body: {} })).status, 409);
    await s.engine.runUntilIdle();
    const after = (await s.call('GET', `/api/sessions/${id}`, { token: 'tok-owner-a' })).json;
    assert.equal(after.tasks.find((t) => t.key === 'revisao').status, 'done');
    assert.equal(after.tasks.find((t) => t.key === 'gate-entrega').status, 'awaiting_approval');
    assert.ok(after.tasks.find((t) => t.key === 'revisao').evidence.length > 0);
  } finally { await s.close(); }
});

test('API: cabecalhos de seguranca e cache em paginas e respostas; erros sem diagnostico interno', async () => {
  const s = await boot();
  try {
    for (const p of ['/', '/app.js', '/style.css', '/draft.js', '/api/me']) {
      const r = await s.call('GET', p, { token: 'tok-owner-a' });
      assert.equal(r.status, 200, p);
      for (const [k, v] of Object.entries(SECURITY_HEADERS)) assert.equal(r.headers.get(k), v, `${p} ${k}`);
    }
    const csp = SECURITY_HEADERS['Content-Security-Policy'];
    assert.match(csp, /default-src 'none'/); assert.match(csp, /frame-ancestors 'none'/); assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval/);
    assert.match(SECURITY_HEADERS['Cache-Control'], /no-store/);
    assert.equal((await s.call('GET', '/api/inexistente', { token: 'tok-owner-a' })).json.error.code, 'NOT_FOUND');

    // falha interna forcada: resposta generica + incidente; detalhe so no log restrito
    s.engine.getSession = () => { throw new Error('conexao com banco falhou: senha=hunter2 /srv/db'); };
    const r = await s.call('GET', '/api/sessions/ses_x', { token: 'tok-owner-a' });
    assert.equal(r.status, 500);
    assert.equal(r.json.error.code, 'INTERNAL');
    assert.match(r.json.error.incident_id, /^inc_/);
    assert.doesNotMatch(r.text, /hunter2|\/srv|Error:|stack|at /);
    assert.match(s.db.prepare('SELECT detail FROM restricted_log WHERE incident_id=?').get(r.json.error.incident_id).detail, /hunter2/);

    const big = await s.call('POST', '/api/sessions', { token: 'tok-member-a', headers: { 'Idempotency-Key': 'big' }, body: { briefing: 'x'.repeat(70000) } }).catch((e) => ({ status: 'reset', e }));
    assert.ok([400, 'reset'].includes(big.status));
  } finally { await s.close(); }
});

test('painel: renderizacao sem innerHTML, sem scripts/handlers inline (compativel com a CSP)', () => {
  const app = fs.readFileSync(new URL('../src/web/app.js', import.meta.url), 'utf8');
  const html = fs.readFileSync(new URL('../src/web/index.html', import.meta.url), 'utf8');
  assert.doesNotMatch(app, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(|new Function/);
  assert.doesNotMatch(html, /\son\w+=|<script(?![^>]*\bsrc=)/i);
  assert.doesNotMatch(app, /localStorage/, 'nada persistente alem do rascunho minimo em sessionStorage');
  assert.match(app, /drafts\.clear\(\);\s*\/\/ limpeza na saida/);
});

test('rascunho no navegador: minimo, expira, nao vaza entre contas e e limpo na saida', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
  let now = 1_000;
  const d = createDraftStore(storage, { ttlMs: 60_000, maxChars: 20, clock: () => now });
  d.save('ana', 'texto sintetico muito longo para o limite');
  assert.equal(d.load('ana').length, 20, 'minimizado');
  assert.equal(d.load('bia'), '', 'outra conta nao recebe o rascunho');
  assert.equal(mem.size, 0, 'a leitura por outra conta descarta o rascunho');
  d.save('ana', 'abc'); now += 61_000;
  assert.equal(d.load('ana'), '', 'expira');
  d.save('ana', 'abc'); d.clear();
  assert.equal(d.load('ana'), '', 'limpo na saida');
  const quebrado = createDraftStore({ getItem() { throw new Error('bloqueado'); }, setItem() { throw new Error('bloqueado'); }, removeItem() { throw new Error('bloqueado'); } });
  assert.doesNotThrow(() => { quebrado.save('a', 'x'); quebrado.load('a'); quebrado.clear(); });
});

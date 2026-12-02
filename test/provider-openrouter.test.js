import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { OpenRouterProvider } from '../src/providers/openrouter.js';
import { BudgetBlocked, ProviderError, BudgetGuard } from '../src/provider.js';
import { makeEnv, startSession, OWNER_A } from './helpers.js';

// DUBLE DE TESTE do OpenRouter (nao e o servico real): permite provar o contrato sem rede nem custo.
async function fake({ chat } = {}) {
  const seen = { chatBodies: [], auth: [], models: 0 };
  const srv = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => { body += c; });
    req.on('end', () => {
      if (req.url === '/api/v1/models') {
        seen.models += 1;
        res.setHeader('content-type', 'application/json');
        return res.end(JSON.stringify({ data: [
          { id: 'x/free-model:free', pricing: { prompt: '0', completion: '0' }, supported_parameters: ['response_format'] },
          { id: 'x/paid-model', pricing: { prompt: '0.000001', completion: '0.000002' }, supported_parameters: [] },
        ] }));
      }
      seen.auth.push(req.headers.authorization); seen.chatBodies.push(JSON.parse(body));
      const dflt = { status: 200, json: { choices: [{ message: { content: '{"ok":true}' } }], usage: { prompt_tokens: 7, completion_tokens: 3 } } };
      Promise.resolve(chat ? chat(seen.chatBodies.length) : dflt).then((out) => { res.writeHead(out.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(out.json ?? {})); });
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  return { seen, base: `http://127.0.0.1:${srv.address().port}/api/v1`, close: () => new Promise((r) => srv.close(r)) };
}
const FAKE_KEY = ['CHAVE', 'SINTETICA', 'DE', 'TESTE'].join('-'); // montada em runtime: nenhum valor secreto literal no codigo
const prov = (base, o = {}) => new OpenRouterProvider({ baseUrl: base, apiKey: FAKE_KEY, defaultModel: 'x/free-model:free', ...o });
const req = { role: 'qa', system: 'sistema', user: 'usuario' };

test('[SEC-26] OpenRouter: chamada so a modelo gratuito verificado; sem lista de fallback; tokens mapeados; JSON em cerca normalizado', async () => {
  const f = await fake({ chat: () => ({ status: 200, json: { choices: [{ message: { content: '```json\n{"ok":true}\n```' } }], usage: { prompt_tokens: 7, completion_tokens: 3 } } }) });
  try {
    const r = await prov(f.base).complete(req);
    assert.equal(r.text, '{"ok":true}'); assert.deepEqual(r.usage, { in: 7, out: 3 });
    const b = f.seen.chatBodies[0];
    assert.equal(b.model, 'x/free-model:free');
    assert.equal(b.models, undefined, 'nunca envia lista de modelos alternativos');
    assert.equal(b.route, undefined); assert.deepEqual(b.provider, { allow_fallbacks: false });
    assert.deepEqual(b.response_format, { type: 'json_object' });
    assert.equal(f.seen.auth[0], `Bearer ${FAKE_KEY}`);
  } finally { await f.close(); }
});

test('[SEC-26] sem fallback pago: modelo pago/ausente do catalogo e recusado ANTES da chamada de chat', async () => {
  const f = await fake();
  try {
    await assert.rejects(() => prov(f.base, { defaultModel: 'x/paid-model' }).complete(req), (e) => e instanceof BudgetBlocked && e.reason === 'MODEL_NOT_FREE');
    await assert.rejects(() => prov(f.base, { defaultModel: 'x/inexistente' }).complete(req), (e) => e.reason === 'MODEL_NOT_IN_CATALOG');
    assert.equal(f.seen.chatBodies.length, 0, 'nenhuma requisicao de chat foi enviada');
    // modelo por papel: cada papel so usa o seu
    const p = prov(f.base, { models: { qa: 'x/free-model:free', backend: 'x/paid-model' }, defaultModel: undefined });
    await p.complete({ ...req, role: 'qa' });
    await assert.rejects(() => p.complete({ ...req, role: 'backend' }), (e) => e.reason === 'MODEL_NOT_FREE');
    assert.equal(f.seen.chatBodies.length, 1);
  } finally { await f.close(); }
});

test('[SEC-26] erros do provedor: 402 bloqueia sem retry, 429/5xx sao falha do provedor, custo reportado trava o adaptador, chave nunca vaza', async () => {
  const mk = async (status, json) => { const f = await fake({ chat: () => ({ status, json }) }); const p = prov(f.base); try { return await p.complete(req).then(() => null, (e) => e); } finally { await f.close(); } };
  assert.ok((await mk(402, {})) instanceof BudgetBlocked);
  const e429 = await mk(429, {}); assert.ok(e429 instanceof ProviderError); assert.equal(e429.code, 'PROVIDER_RATE_LIMITED');
  assert.equal((await mk(500, {})).code, 'PROVIDER_HTTP');
  assert.equal((await mk(401, {})).code, 'PROVIDER_AUTH');
  assert.equal((await mk(200, { error: { code: 'x' } })).code, 'PROVIDER_ERROR_BODY');
  const f = await fake({ chat: () => ({ status: 200, json: { choices: [{ message: { content: '{}' } }], usage: { cost: 0.01, prompt_tokens: 1, completion_tokens: 1 } } }) });
  try {
    const p = prov(f.base);
    await assert.rejects(() => p.complete(req), (e) => e.reason === 'UNEXPECTED_COST');
    await assert.rejects(() => p.complete(req), (e) => e.reason === 'PROVIDER_COST_TRIPPED', 'apos custo inesperado o provedor fica travado');
    for (const err of [e429, await mk(401, {})]) assert.ok(!JSON.stringify(err, Object.getOwnPropertyNames(err)).includes(FAKE_KEY));
    assert.ok(!JSON.stringify(p).includes(FAKE_KEY), 'a chave nao e serializavel');
  } finally { await f.close(); }
});

test('[SEC-26] abort e tempo limite interrompem a chamada em andamento', async () => {
  const f = await fake({ chat: () => new Promise(() => {}) }); // nunca responde
  try {
    const ac = new AbortController(); const p = prov(f.base);
    const run = p.complete(req, { signal: ac.signal });
    setTimeout(() => ac.abort(), 50);
    await assert.rejects(() => run, (e) => e.code === 'ABORTED');
    await assert.rejects(() => prov(f.base, { timeoutMs: 60 }).complete(req), (e) => e.code === 'PROVIDER_NETWORK');
  } finally { await f.close(); }
});

test('[SEC-26] integracao com o motor: provedor real exige autorizacao explicita do operador; autorizado, o fluxo usa o adaptador e contabiliza', async () => {
  const f = await fake({ chat: () => ({ status: 200, json: { choices: [{ message: { content: '{"invalido":true}' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } } }) });
  try {
    const sem = makeEnv({ provider: prov(f.base) }); sem.engine.grantPilot(OWNER_A, { orgId: 'org-a', projects: ['PRJ-A'] });
    const a = startSession(sem.engine); await sem.engine.runUntilIdle();
    assert.equal(sem.engine.getTask(`${a.sessionId}:requisitos`).error_code, 'BUDGET_BLOCKED', 'sem autorizacao do operador: bloqueado');
    assert.equal(f.seen.chatBodies.length, 0);

    const com = makeEnv({ provider: prov(f.base) }); com.engine.guard = new BudgetGuard({ realProviderAuthorized: true, maxTokensPerCall: 4000, maxTokensPerSession: 40000 });
    com.engine.grantPilot(OWNER_A, { orgId: 'org-a', projects: ['PRJ-A'] });
    const b = startSession(com.engine); await com.engine.runUntilIdle();
    assert.ok(f.seen.chatBodies.length >= 1, 'o adaptador foi chamado');
    assert.equal(com.engine.getTask(`${b.sessionId}:requisitos`).error_code, 'SCHEMA_REJECTED', 'saida fora do schema continua rejeitada fora do modelo');
    assert.ok(com.db.prepare("SELECT 1 FROM provider_calls WHERE provider_kind='real' AND provider='openrouter'").get(), 'chamada marcada como REAL no historico');
    assert.ok(com.db.prepare("SELECT COUNT(*) c FROM usage_ledger WHERE status IN ('confirmed','released')").get().c >= 1);
  } finally { await f.close(); }
});

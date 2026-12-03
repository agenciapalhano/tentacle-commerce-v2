import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { bootApi } from './api-helper.js';
import { createUser } from './identity-shim.js';
import { reconcileMissions } from '../src/missions.js';

const B = '/api/b4'; const X = '/api/studio3'; const I = '/api/integration';
async function fakeOllama() {
  const st = { replies: [], down: false, reqs: [], models: ['llama3.2:3b', 'qwen2.5-coder:7b'] };
  const srv = http.createServer((q, r) => {
    let body = ''; q.on('data', (c) => { body += c; }); q.on('end', () => {
      st.reqs.push({ url: q.url, body });
      if (st.down) { r.writeHead(500); return r.end('x'); }
      if (q.url === '/api/tags') { r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ models: st.models.map((name) => ({ name, size: 1 })) })); }
      if (q.url === '/api/chat') { const next = st.replies.shift(); if (next === undefined) { r.writeHead(500); return r.end('sem resposta'); } r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ message: { role: 'assistant', content: typeof next === 'string' ? next : JSON.stringify(next) }, prompt_eval_count: 20, eval_count: 10 })); }
      r.writeHead(404); r.end();
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); st.url = `http://127.0.0.1:${srv.address().port}`; st.close = () => new Promise((r) => srv.close(r)); return st;
}
async function setup() {
  const a = await bootApi(); const ol = await fakeOllama(); const seen = [];
  a.engine.fetchImpl = (u, o) => { seen.push(String(u)); return fetch(u, o); };
  a.users['approver-a'] = { ...createUser(a.engine.db, { id: 'approver-a', orgId: 'org-a', kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: 'org-a' };
  const T = { o: await a.login('owner-a'), m: await a.login('member-a'), v: await a.login('viewer-a'), x: await a.login('owner-b'), ap: await a.login('approver-a') };
  await a.mfa(T.o, 'owner-a');
  const call = (t, m, p, body) => a.call(m, p, { token: T[t], body });
  return { a, ol, seen, g: (t, p) => call(t, 'GET', p), p: (t, p, body = {}) => call(t, 'POST', p, body), close: async () => { await ol.close(); await a.close(); } };
}
const cfgOl = (ol, extra = {}) => ({ ollama: { url: ol.url, defaultModel: 'llama3.2:3b', models: { plan: 'qwen2.5-coder:7b' }, ...extra } });

test('[B4-04] Roteador de IA: Ollama local, URL só privada, sonda real, modelos instalados, só custo zero e failover sem provedor pago', async () => {
  const { a, ol, seen, g, p, close } = await setup();
  try {
    const s0 = (await g('m', `${B}/ai/router`)).json; assert.equal(s0.ollama.reachable, false, 'nada configurado e nada em 11434'); assert.match(s0.costPolicy, /custo zero/); assert.equal(s0.openrouter.keyConfigured, false);
    assert.equal((await p('m', `${B}/ai/router/config`, cfgOl(ol))).status, 403, 'membro não configura IA');
    for (const url of ['http://example.com:11434', 'https://api.openai.com', 'http://user:pw@127.0.0.1:1', 'ftp://127.0.0.1', 'http://8.8.8.8']) assert.equal((await p('o', `${B}/ai/router/config`, { ollama: { url } })).status, 400, `recusa ${url}`);
    assert.equal((await p('o', `${B}/ai/router/config`, { order: ['paid'] })).status, 400, 'não existe provedor pago no roteador'); assert.equal((await p('o', `${B}/ai/router/config`, { order: ['ollama', 'ollama'] })).status, 400);
    assert.equal((await p('o', `${B}/ai/router/config`, cfgOl(ol))).status, 201);
    const s1 = (await g('m', `${B}/ai/router`)).json; assert.equal(s1.ollama.reachable, true); assert.deepEqual(s1.ollama.installedModels.sort(), ['llama3.2:3b', 'qwen2.5-coder:7b']); assert.deepEqual(s1.ollama.missingModels, []);
    await p('o', `${B}/ai/router/config`, { ollama: { models: { code: 'modelo-que-nao-existe' } } }); assert.deepEqual((await g('m', `${B}/ai/router`)).json.ollama.missingModels, ['code=modelo-que-nao-existe'], 'avisa modelo não instalado');
    await p('o', `${B}/ai/router/config`, { ollama: { models: { plan: 'qwen2.5-coder:7b' } } });
    // uma chamada real passa pelo Ollama e é registrada (provedor, modelo, tokens), sem chave e sem rede externa
    seen.length = 0; ol.replies.push('olá do modelo local'); const cv = (await p('m', '/api/conversations', { title: 't' })).json; assert.ok(cv.id, JSON.stringify(cv));
    const msg = await p('m', `/api/conversations/${cv.id}/messages`, { message: 'oi', task: 'chat' }); assert.equal(msg.status, 201, msg.text);
    const row = a.engine.db.prepare("SELECT provider,provider_kind,model,ok,tokens_in,tokens_out FROM ai_calls ORDER BY rowid DESC LIMIT 1").get(); assert.equal(row.provider, 'ollama'); assert.equal(row.model, 'llama3.2:3b'); assert.equal(row.ok, 1); assert.equal(row.tokens_out, 10);
    assert.ok(seen.every((u) => u.startsWith(ol.url)), `nenhuma chamada fora do Ollama local: ${seen.filter((u) => !u.startsWith(ol.url)).join(',')}`);
    ol.down = true; assert.equal((await p('m', `/api/conversations/${cv.id}/messages`, { message: 'oi', task: 'chat' })).status, 503, 'Ollama fora e sem OpenRouter: indisponível, sem pagar'); ol.down = false;
    // ordem: com OpenRouter sem chave, o Ollama segue sendo usado; remover o Ollama da ordem desliga a IA local
    await p('o', `${B}/ai/router/config`, { order: ['openrouter'] }); assert.equal((await p('m', `/api/conversations/${cv.id}/messages`, { message: 'oi', task: 'chat' })).status, 503, 'só OpenRouter e sem chave');
  } finally { await close(); }
});

const act = (o) => JSON.stringify(o);
async function ready(S) {
  const { a, ol, g, p } = S; await p('o', `${B}/ai/router/config`, cfgOl(ol)); assert.equal((await p('m', `${X}/agent-tools/seed`)).status, 201);
  for (const k of ['security-posture', 'infra-health', 'events-stats']) assert.equal((await p('o', `${I}/mcp/tools/${k}/grant`, { principalId: 'member-a' })).status, 201, k);
  void a; void g;
}
test('[B4-05] Missões de agente: ferramentas MCP concedidas, memória, checkpoint, aprovação humana, delegação, laço e retomada', async () => {
  const S = await setup(); const { a, ol, g, p, close } = S;
  try {
    await ready(S);
    assert.equal((await p('v', `${B}/missions/m-x`, { goal: 'g', tools: [] })).status, 403); assert.equal((await p('m', `${B}/missions/m-x`, { goal: 'g', tools: ['custody-recall'] })).status, 403, 'ferramenta não concedida a quem cria');
    // 1) caminho feliz com ferramenta de leitura, memória e protocolo inválido ignorado
    assert.equal((await p('m', `${B}/missions/m-um`, { goal: 'Avaliar a postura de segurança', tools: ['security-posture', 'events-stats'], saveMemory: true, agent: 'sec' })).status, 201);
    assert.equal((await p('m', `${B}/missions/m-um`, { goal: 'repetida', tools: [] })).status, 409, 'missão é imutável por chave');
    ol.replies.push('isto não é JSON', { action: 'tool', tool: 'security-posture', args: {} }, { action: 'remember', key: 'achado', value: 'postura ok' }, { action: 'tool', tool: 'custody-recall', args: { q: 'x' } }, { action: 'final', answer: 'Postura avaliada.' });
    const r1 = await p('m', `${B}/missions/m-um/run`, {}); assert.equal(r1.status, 201, r1.text); assert.equal(r1.json.status, 'completed'); assert.equal(r1.json.answer, 'Postura avaliada.');
    assert.deepEqual(r1.json.steps.map((s) => s.kind), ['blocked', 'tool', 'remember', 'blocked', 'final'], 'protocolo inválido e ferramenta fora do escopo ficam bloqueados e registrados'); assert.equal(r1.json.steps[1].ok, true); assert.equal(r1.json.memory.achado, 'postura ok');
    assert.ok((await g('m', `${B}/missions/m-um/history`)).json.length >= 6, 'um checkpoint (versão) por passo');
    assert.equal((await g('m', `${B}/agent-memory`)).json.length, 1, 'fato salvo na memória do agente'); assert.equal((await p('m', `${B}/missions/m-um/run`, {})).status, 409, 'concluída não reexecuta');
    assert.match(ol.reqs.filter((q) => q.url === '/api/chat').at(-1).body, /security-posture/, 'o modelo recebeu o catálogo de ferramentas');
    assert.equal((await g('x', `${B}/missions`)).json.length, 0, 'isolada por organização');
    // 2) laço detectado
    await p('m', `${B}/missions/m-laco`, { goal: 'laço', tools: ['events-stats'] }); for (let i = 0; i < 3; i++) ol.replies.push({ action: 'tool', tool: 'events-stats', args: {} });
    const r2 = (await p('m', `${B}/missions/m-laco/run`, {})).json; assert.equal(r2.status, 'failed'); assert.equal(r2.error, 'LACO_DETECTADO');
    // 3) aprovação humana: separação de funções e execução única
    await p('m', `${B}/missions/m-apr`, { goal: 'Checar saúde', tools: ['infra-health'], requireApproval: ['infra-health'] }); ol.replies.push({ action: 'tool', tool: 'infra-health', args: {} });
    const w = (await p('m', `${B}/missions/m-apr/run`, {})).json; assert.equal(w.status, 'waiting_approval'); assert.equal(w.pending.tool, 'infra-health'); assert.equal(w.steps.length, 0, 'não executou antes da aprovação');
    assert.equal((await p('m', `${B}/missions/m-apr/decide`, { approve: true })).status, 403, 'membro não decide'); assert.equal((await p('v', `${B}/missions/m-apr/decide`, { approve: true })).status, 403); assert.equal((await p('x', `${B}/missions/m-apr/decide`, { approve: true })).status, 404);
    await p('m', `${B}/missions/m-apr2`, { goal: 'x', tools: ['infra-health'] }); // criada pelo owner para provar separação
    const own = (await p('o', `${I}/mcp/tools/infra-health/grant`, { principalId: 'owner-a' })).status; void own;
    const d = await p('ap', `${B}/missions/m-apr/decide`, { approve: true }); assert.equal(d.status, 201, d.text); assert.equal(d.json.status, 'running'); assert.equal(d.json.steps[0].approvedBy, 'approver-a'); assert.equal(d.json.steps[0].ok, true); assert.equal(d.json.pending, null);
    ol.replies.push({ action: 'final', answer: 'Saúde verificada.' }); assert.equal((await p('m', `${B}/missions/m-apr/run`, {})).json.status, 'completed');
    assert.equal((await p('ap', `${B}/missions/m-apr/decide`, { approve: true })).status, 409, 'sem pendência');
    // reprovação
    await p('m', `${B}/missions/m-rej`, { goal: 'Checar', tools: ['infra-health'], requireApproval: ['infra-health'] }); ol.replies.push({ action: 'tool', tool: 'infra-health', args: {} }, { action: 'final', answer: 'Sem a ferramenta.' });
    await p('m', `${B}/missions/m-rej/run`, {}); const rj = (await p('ap', `${B}/missions/m-rej/decide`, { approve: false, note: 'não agora' })).json; assert.equal(rj.steps[0].kind, 'blocked'); assert.equal((await p('m', `${B}/missions/m-rej/run`, {})).json.status, 'completed');
    // 4) delegação com subconjunto de ferramentas
    await p('m', `${B}/missions/m-del`, { goal: 'Delegar', tools: ['security-posture', 'events-stats'] });
    ol.replies.push({ action: 'delegate', goal: 'ver eventos', tools: ['events-stats', 'infra-health'] }, { action: 'tool', tool: 'events-stats', args: {} }, { action: 'final', answer: 'eventos ok' }, { action: 'final', answer: 'tudo ok' });
    const rd = (await p('m', `${B}/missions/m-del/run`, {})).json; assert.equal(rd.status, 'completed'); assert.deepEqual(rd.steps.map((s) => s.kind), ['delegate', 'delegate-result', 'final']); assert.match(rd.steps[1].summary, /eventos ok/);
    const child = (await g('m', `${B}/missions/m-del-d1`)).json; assert.equal(child.parent, 'm-del'); assert.deepEqual(child.tools, ['events-stats'], 'sub-missão só herda o que o pai tem'); assert.equal(child.depth, 1);
    // 5) provedor fora: missão preservada; retomada continua do checkpoint; reinício marca interrompida
    await p('m', `${B}/missions/m-ret`, { goal: 'Retomar', tools: ['events-stats'] }); ol.replies.push({ action: 'tool', tool: 'events-stats', args: {} }); ol.down = false;
    const part = (await p('m', `${B}/missions/m-ret/run`, { maxTurns: 1 })).json; assert.equal(part.status, 'interrupted'); assert.equal(part.steps.length, 1);
    ol.down = true; const wp = (await p('m', `${B}/missions/m-ret/run`, {})).json; assert.equal(wp.status, 'waiting_provider'); assert.equal(wp.steps.length, 1, 'nada perdido');
    a.engine.db.prepare("UPDATE rec SET status='running' WHERE kind='mission' AND key='m-ret'").run(); assert.equal(reconcileMissions(a.engine), 1); assert.equal((await g('m', `${B}/missions/m-ret`)).json.status, 'interrupted');
    ol.down = false; ol.replies.push({ action: 'final', answer: 'retomada ok' }); const fin = (await p('m', `${B}/missions/m-ret/run`, {})).json; assert.equal(fin.status, 'completed'); assert.equal(fin.steps.length, 2, 'continuou do checkpoint');
    // 6) suspensão e aborto
    await p('m', `${B}/missions/m-sus`, { goal: 'Suspender', tools: [] }); assert.equal((await p('m', `${B}/missions/m-sus/state`, { to: 'suspended' })).json.status, 'suspended'); assert.equal((await p('m', `${B}/missions/m-sus/run`, {})).status, 409, 'suspensa não executa');
    assert.equal((await p('m', `${B}/missions/m-sus/resume`, {})).json.status, 'interrupted'); assert.equal((await p('m', `${B}/missions/m-sus/state`, { to: 'aborted' })).json.status, 'aborted'); assert.equal((await p('m', `${B}/missions/m-sus/run`, {})).status, 409);
    // 7) limite de passos
    await p('m', `${B}/missions/m-lim`, { goal: 'limite', tools: ['events-stats'], maxSteps: 2 }); ol.replies.push({ action: 'remember', key: 'a', value: '1' }, { action: 'remember', key: 'b', value: '2' }, { action: 'final', answer: 'x' });
    const lm = (await p('m', `${B}/missions/m-lim/run`, {})).json; assert.equal(lm.status, 'failed'); assert.equal(lm.error, 'LIMITE_DE_PASSOS');
    assert.ok(a.engine.db.prepare("SELECT COUNT(*) c FROM audit_events WHERE action='mission.tool.blocked'").get().c >= 1, 'bloqueios auditados');
  } finally { await close(); }
});

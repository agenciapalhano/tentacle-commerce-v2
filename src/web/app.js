// Painel da Sala de Trabalho. Renderizacao SOMENTE por nos de texto (sem interpolar HTML):
// briefing, saidas de modelo e erros sao dados nao confiaveis.
import { createDraftStore } from '/draft.js';

const $ = (id) => document.getElementById(id);
const drafts = createDraftStore(sessionStorage);
let token = null; let me = null; let current = null; let timer = null; let submitKey = null;

const LABEL = { pending: 'Aguardando dependência', ready: 'Pronta', running: 'Em execução', awaiting_approval: 'Aguardando pessoa', done: 'Concluída', failed: 'Falhou', blocked: 'Bloqueada', cancelled: 'Cancelada' };
const KIND = { fact: 'Fatos', requirement: 'Requisitos', constraint: 'Restrições', decision: 'Decisões', pending: 'Pendências', criterion: 'Critérios verificáveis' };
const DECISION_LABEL = { proposed: 'proposta', approved: 'aprovada por pessoa', declared_in_briefing: 'declarada no briefing', open: 'em aberto', registered: 'registrado', verified: 'verificado' };

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) { if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v); }
  for (const kid of kids.flat()) if (kid != null) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}

async function api(method, url, body, headers = {}, retried = false) {
  const res = await fetch(url, { method, headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) { logout(); throw Object.assign(new Error('Sessão encerrada.'), { status: 401 }); } // expirada/revogada: limpa tudo
  if (res.status === 403 && data?.error?.code === 'MFA_REQUIRED' && !retried) { await askMfa(); return api(method, url, body, headers, true); }
  if (!res.ok) throw Object.assign(new Error(data?.error?.message ?? 'Falha'), { status: res.status, info: data?.error });
  return data;
}

function askMfa() {
  return new Promise((resolve, reject) => {
    const box = $('mfa'); const input = $('mfa-code'); box.hidden = false; $('workspace').hidden = true; input.value = ''; input.focus();
    const done = (ok, err) => { box.hidden = true; $('workspace').hidden = false; $('mfa-ok').onclick = null; $('mfa-cancel').onclick = null; ok ? resolve() : reject(err); };
    $('mfa-cancel').onclick = () => done(false, new Error('Verificação cancelada.'));
    $('mfa-ok').onclick = async () => {
      const r = await fetch('/api/mfa', { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ code: input.value.trim() }) });
      if (r.ok) done(true); else $('mfa-error').textContent = 'Código inválido ou já utilizado.';
    };
  });
}

function showError(msg) { const e = $('flash'); if (e) { e.textContent = msg; } }
window.addEventListener('unhandledrejection', (ev) => { ev.preventDefault(); showError('Não foi possível concluir a ação.'); });

async function login() {
  const userId = $('user').value.trim(); const password = $('password').value; $('password').value = '';
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId, password }) });
    if (!r.ok) throw new Error('login');
    token = (await r.json()).token;
    me = await api('GET', '/api/me');
    drafts.clear(); // troca de conta nunca herda rascunho
    $('login').hidden = true; $('workspace').hidden = false; $('logout').hidden = false;
    $('who').textContent = me.id; $('login-error').textContent = ''; $('user').value = '';
    await refreshList(); render();
  } catch { token = null; $('login-error').textContent = 'Usuário ou senha inválidos.'; }
}

function logout() {
  if (token) fetch('/api/logout', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
  clearInterval(timer); token = null; me = null; current = null; submitKey = null;
  drafts.clear(); // limpeza na saida
  $('view').replaceChildren(); $('session-list').replaceChildren();
  $('workspace').hidden = true; $('login').hidden = false; $('logout').hidden = true; $('who').textContent = '';
}

async function refreshList() {
  const list = await api('GET', '/api/sessions');
  $('session-list').replaceChildren(...list.map((s) => h('button', { class: `menu-item sub${current === s.id ? ' active' : ''}`, onclick: () => open(s.id) }, s.title, h('small', { class: 'muted' }, ` · ${s.target_env}`))));
}

async function open(id) { current = id; clearInterval(timer); await refreshBoard(); timer = setInterval(refreshBoard, 2000); await refreshList(); }

async function refreshBoard() {
  if (!current) return;
  try { const board = await api('GET', `/api/sessions/${current}`); render(board); } catch (e) { if (e.status === 401) logout(); }
}

function taskCard(t) {
  const actions = [];
  if (t.kind === 'gate' && t.status === 'awaiting_approval') {
    actions.push(h('button', { class: 'btn primary', onclick: () => act(`/api/tasks/${t.id}/approve`) }, 'Aprovar'));
    actions.push(h('button', { class: 'btn', onclick: () => act(`/api/tasks/${t.id}/reject`) }, 'Rejeitar'));
  }
  if (['failed', 'blocked', 'cancelled'].includes(t.status) || (t.status === 'done' && t.kind === 'agent')) actions.push(h('button', { class: 'btn', onclick: () => act(`/api/tasks/${t.id}/reopen`) }, 'Reabrir'));
  return h('article', { class: `task st-${t.status}` },
    h('div', { class: 'task-head' }, h('h3', {}, t.title), h('span', { class: `chip st-${t.status}` }, LABEL[t.status] ?? t.status)),
    h('p', { class: 'muted' }, `Responsável: ${t.owner}`, t.agent ? ` · ${t.agent.registry} v${t.agent.version} (candidato, não homologado)` : '', ` · tentativa ${t.attempt}/${t.maxAttempts}`),
    t.deps.length ? h('p', { class: 'muted' }, `Depende de: ${t.deps.join(', ')}`) : null,
    t.error ? h('p', { class: 'error', role: 'alert' }, `${t.error.code}: ${t.error.message}`, t.error.incidentId ? ` (incidente ${t.error.incidentId})` : '') : null,
    t.evidence.length ? h('details', {}, h('summary', {}, `Evidências (${t.evidence.length})`), h('ul', {}, t.evidence.map((a) => h('li', {}, `${a.kind} · ${a.name} · sha256 ${a.sha256.slice(0, 12)}`)))) : null,
    t.approvals.length ? h('ul', { class: 'approvals' }, t.approvals.map((a) => h('li', {}, `${a.decision === 'approve' ? 'Aprovado' : 'Rejeitado'} por ${a.actor}${a.synthetic ? ' [ator sintético de teste]' : ''}`))) : null,
    actions.length ? h('div', { class: 'actions' }, actions) : null);
}

function statePanel(state) {
  const groups = [['fact', state.facts], ['requirement', state.requirements], ['constraint', state.constraints], ['decision', state.decisions], ['pending', state.pendencies], ['criterion', state.criteria]];
  return h('aside', { class: 'state', 'aria-label': 'Estado da sessão' }, h('h2', {}, 'Estado da sessão'),
    groups.map(([k, items]) => h('section', {}, h('h3', {}, KIND[k]), items.length ? h('ul', {}, items.map((i) => h('li', {}, i.text, h('small', { class: 'muted' }, ` — ${DECISION_LABEL[i.status] ?? i.status}`)))) : h('p', { class: 'muted' }, 'Nada registrado.'))));
}

function composer() {
  const ta = h('textarea', { id: 'briefing', rows: 5, 'aria-label': 'Briefing', placeholder: 'O que vamos desenvolver hoje? Descreva o briefing (Fato:, Requisito:, Restrição:, Decisão:, Pendência:).' });
  ta.value = drafts.load(me.id);
  ta.addEventListener('input', () => { submitKey ??= crypto.randomUUID(); drafts.save(me.id, ta.value); });
  const project = h('input', { id: 'project', value: 'PRJ-A', 'aria-label': 'Projeto' });
  const env = h('select', { id: 'env', 'aria-label': 'Ambiente de destino' }, ['sandbox', 'testing', 'staging'].map((e) => h('option', { value: e }, e)));
  const send = h('button', { class: 'btn primary', onclick: async () => {
    try {
      const key = (submitKey ??= crypto.randomUUID());
      const out = await api('POST', '/api/sessions', { briefing: ta.value, projectId: project.value, targetEnv: env.value, title: ta.value.split('\n')[0].slice(0, 60) }, { 'Idempotency-Key': key });
      drafts.clear(); submitKey = null; ta.value = ''; await refreshList(); await open(out.sessionId);
    } catch (e) { showError(e.message); }
  } }, 'Enviar briefing');
  return h('footer', { class: 'composer' }, ta, h('div', { class: 'row' }, h('label', {}, 'Projeto ', project), h('label', {}, 'Destino ', env), h('span', { class: 'spacer' }), send));
}

async function act(url) { try { await api('POST', url, {}); await refreshBoard(); } catch (e) { showError(e.message); } }

function render(board) {
  const view = $('view');
  const parts = [h('p', { id: 'flash', class: 'error', role: 'alert' })];
  if (!board) parts.push(h('h1', {}, 'O que vamos desenvolver hoje?'), h('p', { class: 'muted' }, 'Envie um briefing abaixo ou escolha uma sessão no menu.'));
  else {
    const s = board.session;
    parts.push(h('div', { class: 'page-head' }, h('h1', {}, s.title),
      h('p', { class: 'muted' }, `Projeto ${s.project_id} · destino ${s.target_env} · adaptador de IA: ${s.provider_kind === 'simulated' ? 'simulado (determinístico)' : s.provider_kind}`),
      h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => act(`/api/sessions/${s.id}/cancel`) }, 'Cancelar sessão'), h('button', { class: 'btn', onclick: () => act(`/api/sessions/${s.id}/run`) }, 'Retomar execução'))),
      h('div', { class: 'grid' }, h('section', { class: 'tasks', 'aria-label': 'Tarefas' }, board.tasks.map(taskCard)), statePanel(board.state)));
  }
  parts.push(composer());
  const flash = $('flash')?.textContent; const ta = $('briefing'); const keep = ta?.value; const focused = document.activeElement === ta;
  view.replaceChildren(...parts);
  if (keep) { $('briefing').value = keep; if (focused) $('briefing').focus(); }
  if (flash) $('flash').textContent = flash;
}

$('login-btn').addEventListener('click', login);
$('password').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
$('logout').addEventListener('click', logout);
$('toggle-menu').addEventListener('click', () => { const m = $('menu'); const hidden = m.classList.toggle('collapsed'); $('toggle-menu').setAttribute('aria-expanded', String(!hidden)); });
document.querySelectorAll('.menu-item[data-view]').forEach((b) => b.addEventListener('click', () => { current = null; clearInterval(timer); render(); }));
window.addEventListener('pagehide', () => { /* nada a persistir alem do rascunho minimo */ });

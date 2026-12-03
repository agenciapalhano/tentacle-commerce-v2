// Painel do Tentacle Development Center. Renderizacao SOMENTE por nos de texto (sem interpolar HTML):
// briefing, saidas de modelo, nomes e erros sao dados nao confiaveis. Toda decisao sensivel e validada no servidor.
import { createDraftStore } from '/draft.js';
import { createStudio } from '/studio.js';
import { createStudio2 } from '/studio2.js';
import { createRouter } from '/router.js';
import { createNavViews } from '/nav-views.js';
import { createTreeViews } from '/tree-views.js';
import { createProjectViews } from '/project-views.js';
import { createB3Views } from '/b3-views.js';
import { createB2Views } from '/b2-views.js';

const $ = (id) => document.getElementById(id);
const drafts = createDraftStore(sessionStorage);
const S = { token: null, me: null, path: null, route: null, rest: [], dirty: null, view: 'overview', sessionId: null, agent: null, timer: null, submitKey: null };

const TASK = {
  done: ['ok', 'Concluída'], running: ['run', 'Em execução'], awaiting_approval: ['warn', 'Aguardando você'], failed: ['bad', 'Falhou'],
  blocked: ['bad', 'Bloqueada'], cancelled: ['idle', 'Cancelada'], ready: ['idle', 'Pronta'], pending: ['idle', 'Aguardando etapa anterior'],
};
const KINDS = { project: 'Projeto', module: 'Módulo', tool: 'Ferramenta', plugin: 'Plugin', integration: 'Integração', own_technology: 'Tecnologia própria' };
const ENVS = { sandbox: 'Sandbox', testing: 'Testing', staging: 'Staging' };
const KIND_STATE = { fact: 'Fatos', requirement: 'Requisitos', constraint: 'Restrições', decision: 'Decisões', pending: 'Pendências', criterion: 'Critérios verificáveis' };
const DEC = { proposed: 'proposta', approved: 'aprovada por pessoa', declared_in_briefing: 'declarada no briefing', open: 'em aberto', registered: 'registrado', verified: 'verificado' };

const MENU = [
  { g: 'Gestão', items: [
    { t: 'Painel Geral', cap: 'TDC-CAP-07-01', subs: [['overview', 'Visão geral'], ['import', 'Importação'], ['envs', 'Ambientes'], ['runtime', 'Execução dos ambientes']] },
    { t: 'Aprovações', subs: [['approvals', 'Fila de decisões']] },
    { t: 'Segurança', cap: 'TDC-CAP-07-04', subs: [['security', 'Auditoria e alertas']] },
    { t: 'Organização', cap: 'TDC-CAP-01-04', subs: [['org', 'Dados da organização']] }] },
  { g: 'Integrações e custódia', items: [
    { t: 'Integration Center', cap: 'TDC-CAP-04-01', subs: [['cs-integrations', 'Catálogo'], ['integrations', 'Conexões']] },
    { t: 'Credential Engine', cap: 'TDC-CAP-04-05', subs: [['vault', 'Cofre de credenciais']] },
    { t: 'Repository Center', cap: 'TDC-CAP-06-02', subs: [['repos', 'Repositórios privados']] }] },
  { g: 'Desenvolvimento', items: [
    { t: 'Projetos e módulos', cap: 'TDC-CAP-01-05', subs: [['projects', 'Registro']] },
    { t: 'Product Tree', cap: 'TDC-CAP-01-06', subs: [['ptree', 'Árvore de produtos']] },
    { t: 'Code Workspace', cap: 'TDC-CAP-02-02', subs: [['workspace', 'Estação de código']] },
    { t: 'Project Factory', cap: 'TDC-CAP-02-04', subs: [['factory', 'Novo projeto']] },
    { t: 'Work Center', cap: 'TDC-CAP-03-07', subs: [['work', 'Trabalhos'], ['new', 'Novo trabalho']] },
    { t: 'Testing Center', cap: 'TDC-CAP-07-07', subs: [['tests', 'Matriz de testes']] }] },
  { g: 'Estúdios', items: [
    { t: 'Commerce Studio', cap: 'TDC-CAP-09-02', subs: [['cs-home', 'Início'], ['cs-projects', 'Projetos de loja'], ['cs-editor', 'Editor visual'], ['cs-themes', 'Biblioteca de temas'], ['cs-integrations', 'Integrações'], ['cs-checkout', 'Checkout Studio'], ['cs-apps', 'App Store'], ['commerce', 'Operação da loja (teste)']] },
    { t: 'Design Studio', cap: 'TDC-CAP-08-01', subs: [['ds-home', 'Documentos e ambientes']] }] },
  { g: 'Profissionais', items: [
    { t: 'Equipe de agentes', cap: 'TDC-CAP-03-01', subs: [['team', 'Profissionais'], ['skills', 'Skills e ferramentas']] }] },
];

function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  return el;
}
const led = (kind, label) => h('span', { class: 'state' }, h('span', { class: `led led-${kind}`, 'aria-hidden': 'true' }), label);
const time = (iso) => { try { return new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }); } catch { return ''; } };
const taskState = (s) => led(...(TASK[s] ?? ['idle', s]));
const flash = (msg) => { const e = $('flash'); if (e) e.textContent = msg ?? ''; };

async function api(method, url, body, headers = {}, retried = false) {
  const res = await fetch(url, { method, headers: { ...(S.token ? { Authorization: `Bearer ${S.token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && S.token) { logout(); throw Object.assign(new Error('Sessão encerrada.'), { status: 401 }); } // expirada/revogada: limpa tudo
  if (res.status === 403 && data?.error?.code === 'MFA_REQUIRED' && !retried) { await askMfa(); return api(method, url, body, headers, true); }
  if (!res.ok) throw Object.assign(new Error(data?.error?.message ?? 'Falha'), { status: res.status, info: data?.error });
  return data;
}
function askMfa() {
  return new Promise((resolve, reject) => {
    const box = $('mfa'); const input = $('mfa-code'); box.hidden = false; $('workspace').hidden = true; input.value = ''; input.focus();
    const done = (ok, err) => { box.hidden = true; $('workspace').hidden = false; $('mfa-ok').onclick = null; $('mfa-cancel').onclick = null; if (ok) resolve(); else reject(err); };
    $('mfa-cancel').onclick = () => done(false, new Error('Verificação cancelada.'));
    $('mfa-ok').onclick = async () => {
      const r = await fetch('/api/mfa', { method: 'POST', headers: { Authorization: `Bearer ${S.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ code: input.value.trim() }) });
      if (r.ok) done(true); else $('mfa-error').textContent = 'Código inválido ou já utilizado.';
    };
  });
}
const act = async (fn) => { try { flash(''); await fn(); await refresh(); } catch (e) { flash(e.message); } };

// ---------- sessao ----------
async function login() {
  const userId = $('user').value.trim(); const password = $('password').value; $('password').value = '';
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId, password }) });
    if (!r.ok) throw new Error('login');
    S.token = (await r.json()).token; S.me = await api('GET', '/api/me');
    drafts.clear(); // troca de conta
    $('login').hidden = true; $('logout').hidden = false; $('menu').hidden = false;
    $('who').textContent = S.me.id; $('login-error').textContent = ''; $('user').value = '';
    if (matchMedia('(max-width: 960px)').matches) { $('menu').classList.add('collapsed'); $('toggle-menu').setAttribute('aria-expanded', 'false'); } // celular: menu recolhido
    await R.init(); const want = location.pathname.startsWith('/tdc') && R.match(location.pathname) ? location.pathname : '/tdc/painel'; TREEV?.watch(); R.navigate(want, { replace: true, force: true }); await S.rendering; $('workspace').hidden = false; // a pagina aparece ja com dados
  } catch { S.token = null; $('login-error').textContent = 'Usuário ou senha inválidos.'; }
}
function logout() {
  if (S.token) fetch('/api/logout', { method: 'POST', headers: { Authorization: `Bearer ${S.token}` } }).catch(() => {});
  TREEV?.hide(); clearInterval(S.timer); Object.assign(S, { token: null, me: null, sessionId: null, agent: null, submitKey: null });
  drafts.clear(); // limpeza na saida
  R.clearCtx(); S.path = null; S.route = null; history.replaceState(null, '', '/'); // sessao encerrada: navegacao e contexto limpos
  $('view').replaceChildren(); $('menu').replaceChildren(); $('menu').hidden = true;
  $('nav-back').hidden = true; $('nav-home').hidden = true; $('workspace').hidden = true; $('mfa').hidden = true; $('login').hidden = false; $('logout').hidden = true; $('who').textContent = ''; flash('');
}

// ---------- navegacao ----------
// go(view): compatibilidade com as visoes legadas. Cada visao tem caminho canonico no registro; a navegacao e feita pelo roteador (historico real).
function go(view, extra = {}) {
  Object.assign(S, extra);
  const p = R.ready() ? R.pathOf(view) : null;
  if (p) { R.navigate(p, { ctx: extra }); return; }
  S.view = view; render();
}
const ICON = { painel: 'M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z', ambientes: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5', escudo: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z', codigo: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16', chat: 'M4 4h16v12H9l-5 4z', equipe: 'M9 11a3 3 0 100-6 3 3 0 000 6zM3 20c0-4 3-6 6-6s6 2 6 6M17 11a2.5 2.5 0 100-5M17 14c3 0 4 2 4 5', plug: 'M9 3v5M15 3v5M6 8h12v4a6 6 0 01-12 0zM12 18v3', servidor: 'M3 4h18v6H3zM3 14h18v6H3zM7 7h.01M7 17h.01', cofre: 'M4 5h16v14H4zM12 12m-3 0a3 3 0 106 0 3 3 0 10-6 0M20 9v6', mapa: 'M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14', paleta: 'M12 3a9 9 0 100 18c1.5 0 2-1 1.5-2s0-2 1.5-2h2a3 3 0 003-3c0-5-4-11-8-11z', site: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18', loja: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 016 0v2', megafone: 'M4 10v4h3l8 4V6L7 10zM18 9v6' };
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', '16'); svg.setAttribute('height', '16'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'ico');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', ICON[name] ?? ICON.painel); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'currentColor'); p.setAttribute('stroke-width', '1.8'); p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); svg.append(p); return svg;
}
function drawMenu() {
  if (S.route?.env && NAVV) { NAVV.envMenu($('menu')); return; } // ambiente independente: menu vertical proprio
  const open = S.route?.central ?? null; const inView = (id) => S.view === id;
  const central = (c) => { const p = c.key === 'painel' ? '/tdc/painel' : c.key === 'ambientes' ? '/tdc/ambientes' : `/tdc/${c.key}`; return h('button', { class: `mi sub${open === c.key && !S.route.env ? ' on' : ''}`, title: `${c.caps.length} capacidade(s)`, 'aria-label': c.name, onclick: () => R.navigate(p) }, icon(c.icon), ' ', c.name); };
  $('menu').replaceChildren(
    h('div', { class: 'group' }, h('div', { class: 'gname' }, 'Ambientes independentes'), ...Object.entries(ENVS).map(([k, l]) => h('button', { class: 'mi sub', 'aria-label': `Ambiente ${l}`, onclick: () => R.navigate(`/tdc/ambientes/${k}`) }, icon('ambientes'), ' ', l))),
    ...MENU.map((g) => h('div', { class: 'group' }, h('div', { class: 'gname' }, g.g),
      g.items.map((it) => [h('div', { class: 'mi', 'aria-hidden': 'true' }, it.t), it.subs.map(([id, label]) => h('button', { class: `mi sub${inView(id) ? ' on' : ''}`, title: it.cap ?? '', onclick: () => go(id, { sessionId: id === 'work' ? null : S.sessionId }) }, label))]))),
    h('div', { class: 'group' }, h('div', { class: 'gname' }, 'Todas as centrais'), ...(R.nav?.centrals ?? []).filter((c) => !['ambientes'].includes(c.key)).map(central), h('button', { class: 'mi sub', onclick: () => R.navigate('/tdc') }, 'Mapa das centrais')));
}
const R = createRouter({ S, api, onChange: () => render(), confirmLeave: () => confirm('Há texto não enviado nesta página. Sair mesmo assim?') });
function render() { clearInterval(S.timer); S.timer = null; drawMenu(); $('nav-back').hidden = $('nav-home').hidden = !S.token || !S.route; const here = S.path === R.entry(); $('nav-home').hidden = $('nav-home').hidden || here; S.rendering = refresh(true); if (['overview', 'envs', 'approvals', 'work', 'team'].includes(S.view)) S.timer = setInterval(refresh, 3000); }
let NAVV = null;

// ---------- visoes ----------
function wall(envs) {
  return h('div', { class: 'wall' }, envs.map((e) => h('section', { class: 'rack', 'aria-label': `Ambiente ${ENVS[e.environment]}` },
    h('header', {}, h('h3', {}, ENVS[e.environment]), h('span', { class: 'muted' }, `${e.items.length} em operação`)),
    h('ul', {}, [...e.items.map((i) => h('li', { class: 'slot' }, h('span', { class: 'led led-ok', 'aria-hidden': 'true' }), h('span', { class: 'name' }, i.name), h('span', { class: 'mono' }, i.version))),
      ...Array.from({ length: Math.max(0, 4 - e.items.length) }, () => h('li', { class: 'slot empty', 'aria-label': 'compartimento livre' }))]))));
}
const gauge = (n, label, extra = '') => h('div', { class: `gauge ${extra}` }, h('b', {}, String(n)), h('span', {}, label));

async function vOverview() {
  const [ov, hz] = await Promise.all([api('GET', '/api/overview'), fetch('/healthz').then((r) => r.ok).catch(() => false)]);
  $('health').className = `led ${hz ? 'led-ok' : 'led-bad'}`; $('health').setAttribute('aria-label', hz ? 'Servidor saudável' : 'Servidor sem resposta');
  const i = ov.indicators;
  return [
    h('h1', {}, 'Painel Geral'),
    h('p', { class: 'lead' }, i.awaitingApproval ? `${i.awaitingApproval} decisão(ões) esperam por você.` : 'Nenhuma decisão pendente.'),
    h('div', { class: 'strip' }, gauge(i.projects, 'itens no registro'), gauge(i.tasksActive, 'tarefas em andamento'),
      gauge(i.awaitingApproval, 'aguardando aprovação', i.awaitingApproval ? 'alert' : ''), gauge(i.failedOrBlocked, 'com falha ou bloqueio', i.failedOrBlocked ? 'alert' : ''),
      gauge(i.tokensUsed, 'tokens contabilizados'), gauge(i.simulatedCalls, 'chamadas de modelo simulado'), gauge(i.realModelCalls, 'chamadas de modelo real')),
    h('h2', {}, 'Ambientes'), wall(ov.environments),
    h('h2', {}, 'Atividade recente'),
    ov.recent.length ? h('div', { class: 'rows' }, ov.recent.map((r) => h('div', { class: 'row' }, h('span', { class: 'mono' }, time(r.at)), taskState(r.to_status), h('span', { class: 'grow' }, r.key, h('small', {}, r.note ?? '')), h('span', { class: 'muted' }, r.actor))))
      : h('p', { class: 'muted' }, 'Ainda não há atividade. Crie um trabalho em Work Center para começar.'),
    ov.errorsByCode.length ? [h('h2', {}, 'Falhas por tipo'), h('div', { class: 'rows' }, ov.errorsByCode.map((e) => h('div', { class: 'row' }, led('bad', e.code), h('span', { class: 'muted' }, `${e.c} ocorrência(s)`))))] : null,
  ];
}

async function promoteForm(projects) {
  S.pm ??= {}; // as escolhas sobrevivem as atualizacoes automaticas da tela
  const keep = (el, k) => { el.addEventListener('change', () => { S.pm[k] = el.value; }); if (S.pm[k] && [...el.options ?? []].some((o) => o.value === S.pm[k])) el.value = S.pm[k]; return el; };
  const proj = keep(h('select', { id: 'pm-project', 'aria-label': 'Projeto' }, projects.map((p) => h('option', { value: p.id }, `${p.name} (${KINDS[p.kind]})`))), 'project');
  const env = keep(h('select', { id: 'pm-env', 'aria-label': 'Ambiente de destino' }, Object.entries(ENVS).map(([v, l]) => h('option', { value: v }, l))), 'env');
  const ver = h('input', { id: 'pm-version', type: 'text', value: S.pm.version ?? 'v1', 'aria-label': 'Versão' }); ver.addEventListener('input', () => { S.pm.version = ver.value; });
  return h('div', { class: 'inline' }, h('label', {}, 'Projeto', proj), h('label', {}, 'Ambiente', env), h('label', {}, 'Versão', ver),
    h('button', { class: 'btn primary', onclick: () => act(async () => { const r = await api('POST', `/api/projects/${proj.value}/promote`, { environment: env.value, version: ver.value }, { 'Idempotency-Key': crypto.randomUUID() }); flash(r.replayed ? 'Já estava neste ambiente: nada foi alterado.' : `Promovido para ${ENVS[env.value]}.`); }) }, 'Promover'));
}
async function promoteFormFor(projects, env, pid) {
  const proj = h('select', { id: 'pm-project', 'aria-label': 'Projeto' }, projects.map((p) => h('option', { value: p.id, ...(p.id === pid ? { selected: true } : {}) }, `${p.name} (${KINDS[p.kind]})`)));
  const ver = h('input', { id: 'pm-version', type: 'text', value: S.pm?.version ?? 'v1', 'aria-label': 'Versão' }); ver.addEventListener('input', () => { (S.pm ??= {}).version = ver.value; });
  const to2 = h('select', { id: 'pm-env', 'aria-label': 'Ambiente de destino' }, Object.entries(ENVS).map(([v, l]) => h('option', { value: v, ...(v === env ? { selected: true } : {}) }, l)));
  return h('div', { class: 'inline' }, h('label', {}, 'Projeto', proj), h('label', {}, 'Destino', to2), h('label', {}, 'Versão', ver),
    h('button', { class: 'btn primary', onclick: () => act(async () => { const r = await api('POST', `/api/projects/${proj.value}/promote`, { environment: to2.value, version: ver.value }, { 'Idempotency-Key': crypto.randomUUID() }); flash(r.replayed ? 'Já estava promovido.' : 'Promovido.'); }) }, 'Promover'));
}
async function vEnvs() {
  const [envs, projects] = await Promise.all([api('GET', '/api/environments'), api('GET', '/api/projects')]);
  return [h('h1', {}, 'Ambientes'), h('p', { class: 'lead' }, 'Sandbox, Testing e Staging são independentes: promover para um não altera os outros. Staging pede confirmação em duas etapas.'), wall(envs),
    projects.length ? [h('h2', {}, 'Promover um projeto'), await promoteForm(projects)] : h('p', { class: 'muted' }, 'Cadastre um projeto em Projetos e módulos para poder promovê-lo.')];
}

async function vProjects() {
  const projects = await api('GET', '/api/projects');
  const name = h('input', { id: 'pj-name', type: 'text', maxlength: '80', 'aria-label': 'Nome' });
  const kind = h('select', { id: 'pj-kind', 'aria-label': 'Tipo' }, Object.entries(KINDS).map(([v, l]) => h('option', { value: v }, l)));
  const real = h('input', { id: 'pj-real', type: 'checkbox' });
  return [h('h1', {}, 'Projetos e módulos'), h('p', { class: 'lead' }, 'Projetos, módulos, ferramentas, plugins, integrações e tecnologias próprias são registros distintos.'), h('div', { class: 'inline' }, h('button', { class: 'btn primary', id: 'new-project', onclick: () => R.navigate(R.nav.aliases.factory) }, 'Novo projeto (Project Factory)'), h('button', { class: 'btn', onclick: () => R.navigate(R.nav.aliases.import) }, 'Importar projeto')),
    h('div', { class: 'inline' }, h('label', {}, 'Nome', name), h('label', {}, 'Tipo', kind), h('label', { class: 'check' }, real, 'Contém dados reais (promoção fica bloqueada até a homologação)'),
      h('button', { class: 'btn primary', onclick: () => act(async () => { await api('POST', '/api/projects', { name: name.value, kind: kind.value, synthetic: !real.checked }); name.value = ''; flash('Registrado.'); }) }, 'Registrar')),
    h('h2', {}, 'Registro'),
    projects.length ? h('div', { class: 'rows' }, projects.map((p) => h('div', { class: 'row', 'data-project': p.id }, h('span', { class: 'grow' }, p.name, h('small', {}, `${KINDS[p.kind]}${p.synthetic ? '' : ' com dados reais'}`)), h('button', { class: 'btn open-project', onclick: () => R.navigate(`${R.nav.aliases.projects}/${p.id}`) }, 'Abrir'),
      Object.entries(ENVS).map(([e, l]) => h('span', { class: 'state' }, h('span', { class: `led ${p.placements[e] ? 'led-ok' : 'led-idle'}`, 'aria-hidden': 'true' }), p.placements[e] ? `${l} ${p.placements[e].version}` : `${l} vazio`))))) : h('p', { class: 'muted' }, 'Nenhum item registrado ainda.')];
}


// ---------- organizacao, cofre, repositorios, integracoes ----------
const WHEN = (iso) => { try { return new Date(iso).toLocaleString('pt-BR'); } catch { return ''; } };
async function vOrg() {
  const o = await api('GET', '/api/org'); const name = h('input', { id: 'org-name', type: 'text', maxlength: '80', value: o.name, 'aria-label': 'Nome da organização' });
  return [h('h1', {}, 'Organização'), h('p', { class: 'lead' }, 'Você enxerga apenas a sua organização. Cada organização tem usuários, projetos, repositórios e integrações separados.'),
    h('dl', { class: 'kv panel' }, h('dt', {}, 'Identificador'), h('dd', {}, o.id), h('dt', {}, 'Usuários'), h('dd', {}, o.counts.users), h('dt', {}, 'Projetos'), h('dd', {}, o.counts.projects), h('dt', {}, 'Repositórios'), h('dd', {}, o.counts.repositories), h('dt', {}, 'Integrações'), h('dd', {}, o.counts.integrations)),
    h('div', { class: 'inline' }, h('label', {}, 'Nome de exibição', name), h('button', { class: 'btn primary', onclick: () => act(async () => { await api('PATCH', '/api/org', { name: name.value }); flash('Nome atualizado.'); }) }, 'Salvar nome'))];
}
async function vVault() {
  const v = await api('GET', '/api/credentials'); const nm = h('input', { id: 'cr-name', type: 'text', maxlength: '60', placeholder: 'openrouter.key', 'aria-label': 'Nome da credencial' });
  const val = h('input', { id: 'cr-value', type: 'password', autocomplete: 'off', 'aria-label': 'Valor da credencial' });
  return [h('h1', {}, 'Cofre de credenciais'), h('p', { class: 'lead' }, 'O valor é cifrado no servidor e nunca é exibido de volta. Cadastrar de novo o mesmo nome faz a rotação: a versão anterior deixa de valer.'),
    v.vaultConfigured ? null : h('p', { class: 'error' }, 'O cofre não está configurado neste ambiente: defina a chave-mestra TDC_VAULT_KEY (gere com "node src/cli.js vault:key") e reinicie.'),
    h('div', { class: 'inline' }, h('label', {}, 'Nome', nm), h('label', {}, 'Valor', val),
      h('button', { class: 'btn primary', disabled: !v.vaultConfigured, onclick: () => act(async () => { const value = val.value; val.value = ''; await api('PUT', '/api/credentials', { name: nm.value, value }); nm.value = ''; flash('Credencial guardada no cofre.'); }) }, 'Guardar no cofre')),
    h('h2', {}, 'Credenciais cadastradas'),
    v.items.length ? h('div', { class: 'rows' }, v.items.map((c) => h('div', { class: 'row' }, h('span', { class: 'grow' }, c.name, h('small', {}, `versão ${c.version}, atualizada em ${WHEN(c.updatedAt)}`)), led(c.active ? 'ok' : 'idle', c.active ? 'Ativa' : 'Revogada'),
      c.active ? h('button', { class: 'btn small', onclick: () => act(async () => { await api('DELETE', `/api/credentials/${encodeURIComponent(c.name)}`); flash('Credencial revogada.'); }) }, 'Revogar') : null))) : h('p', { class: 'muted' }, 'Nenhuma credencial cadastrada.')];
}
async function vRepos() {
  const [list, projects] = await Promise.all([api('GET', '/api/repositories'), api('GET', '/api/projects')]);
  const url = h('input', { id: 'rp-url', type: 'text', placeholder: 'https://github.com/organizacao/repositorio', 'aria-label': 'Endereço do repositório' });
  const proj = h('select', { id: 'rp-proj', 'aria-label': 'Projeto vinculado' }, h('option', { value: '' }, 'Sem projeto'), projects.map((p) => h('option', { value: p.id }, p.name)));
  return [h('h1', {}, 'Repositórios privados'), h('p', { class: 'lead' }, 'Só repositórios privados do GitHub ou GitLab. O painel registra e vincula; não clona nem publica nada.'),
    h('div', { class: 'inline' }, h('label', {}, 'Endereço', url), h('label', {}, 'Projeto', proj),
      h('button', { class: 'btn primary', onclick: () => act(async () => { await api('POST', '/api/repositories', { url: url.value, visibility: 'private', projectId: proj.value || undefined }); url.value = ''; flash('Repositório registrado.'); }) }, 'Registrar repositório privado')),
    h('h2', {}, 'Registrados'), list.length ? h('div', { class: 'rows' }, list.map((r) => h('div', { class: 'row' }, h('span', { class: 'grow' }, r.name, h('small', {}, r.url)), led('ok', 'Privado')))) : h('p', { class: 'muted' }, 'Nenhum repositório registrado.')];
}
const INT_KIND = { ai_provider: 'Provedor de IA', repository: 'Repositório', storage: 'Armazenamento', notification: 'Notificação', custom: 'Personalizada' };
async function vIntegrations() {
  const r = await api('GET', '/api/integrations');
  const nm = h('input', { id: 'in-name', type: 'text', maxlength: '60', placeholder: 'openrouter', 'aria-label': 'Nome da integração' });
  const kind = h('select', { id: 'in-kind', 'aria-label': 'Tipo' }, r.kinds.map((k) => h('option', { value: k }, INT_KIND[k] ?? k)));
  const scopes = h('input', { id: 'in-scopes', type: 'text', placeholder: 'chat, models:read', 'aria-label': 'Escopos' });
  const cred = h('input', { id: 'in-cred', type: 'text', placeholder: 'openrouter.key', 'aria-label': 'Nome da credencial no cofre' });
  const st = (i) => (i.status === 'active' ? ['ok', 'Ativa'] : i.status === 'disabled' ? ['idle', 'Desativada'] : ['warn', 'Pendente']);
  return [h('h1', {}, 'Integration Center'), h('p', { class: 'lead' }, 'Ativar uma conexão exige credencial pronta no cofre e confirmação em duas etapas. Nada é chamado enquanto estiver pendente ou desativada.'),
    h('div', { class: 'inline' }, h('label', {}, 'Nome', nm), h('label', {}, 'Tipo', kind), h('label', {}, 'Escopos', scopes), h('label', {}, 'Credencial', cred),
      h('button', { class: 'btn primary', onclick: () => act(async () => { await api('POST', '/api/integrations', { name: nm.value, kind: kind.value, scopes: scopes.value.split(',').map((x) => x.trim()).filter(Boolean), credential: cred.value.trim() || null }); nm.value = ''; flash('Integração cadastrada como pendente.'); }) }, 'Cadastrar')),
    h('h2', {}, 'Conexões'),
    r.items.length ? h('div', { class: 'rows' }, r.items.map((i) => h('div', { class: 'row' }, h('span', { class: 'grow' }, i.name, h('small', {}, `${INT_KIND[i.kind] ?? i.kind}${i.scopes.length ? `, escopos: ${i.scopes.join(', ')}` : ''}${i.credential ? `, credencial ${i.credential} ${i.credentialReady ? 'pronta' : 'ausente'}` : ''}`)), led(...st(i)),
      i.status === 'active' ? h('button', { class: 'btn small', onclick: () => act(() => api('POST', `/api/integrations/${i.id}/disable`, {})) }, 'Desativar') : h('button', { class: 'btn primary small', onclick: () => act(async () => { await api('POST', `/api/integrations/${i.id}/activate`, {}); flash('Integração ativada.'); }) }, 'Ativar')))) : h('p', { class: 'muted' }, 'Nenhuma integração cadastrada.')];
}

// ---------- Testing Center ----------
const CELL = { pass: ['ok', 'Aprovado'], fail: ['bad', 'Falhou'], blocked: ['warn', 'Bloqueado'], stale: ['warn', 'Desatualizado'], not_run: ['idle', 'Não executado'] };
async function vTests() {
  const projects = await api('GET', '/api/projects');
  if (!projects.length) return [h('h1', {}, 'Testing Center'), h('p', { class: 'muted' }, 'Cadastre um projeto em Projetos e módulos para definir testes.')];
  const pid = S.testProject && projects.some((p) => p.id === S.testProject) ? S.testProject : projects[0].id; S.testProject = pid;
  const m = await api('GET', `/api/projects/${pid}/tests/matrix`);
  const sel = h('select', { id: 'ts-proj', 'aria-label': 'Projeto', onchange: (e) => { S.testProject = e.target.value; refresh(); } }, projects.map((p) => h('option', { value: p.id, ...(p.id === pid ? { selected: true } : {}) }, p.name)));
  const f = { key: h('input', { id: 'ts-key', type: 'text', maxlength: '40', placeholder: 'CT-01', 'aria-label': 'Código do caso' }), title: h('input', { id: 'ts-title', type: 'text', maxlength: '160', 'aria-label': 'Título do caso' }),
    area: h('input', { id: 'ts-area', type: 'text', maxlength: '60', placeholder: 'Tela ou módulo', 'aria-label': 'Tela ou módulo' }), action: h('input', { id: 'ts-action', type: 'text', maxlength: '80', placeholder: 'Ação testada', 'aria-label': 'Ação testada' }) };
  const rs = { key: h('select', { id: 'rs-key', 'aria-label': 'Caso' }, m.rows.map((r) => h('option', { value: r.key }, `${r.key}: ${r.title}`))),
    env: h('select', { id: 'rs-env', 'aria-label': 'Ambiente' }, Object.entries(ENVS).map(([v, l]) => h('option', { value: v }, l))),
    res: h('select', { id: 'rs-res', 'aria-label': 'Resultado' }, [['pass', 'Aprovado'], ['fail', 'Falhou'], ['blocked', 'Bloqueado']].map(([v, l]) => h('option', { value: v }, l))),
    ver: h('input', { id: 'rs-ver', type: 'text', maxlength: '40', placeholder: 'v1', 'aria-label': 'Versão testada' }), ev: h('input', { id: 'rs-ev', type: 'text', maxlength: '400', placeholder: 'O que foi conferido', 'aria-label': 'Evidência' }) };
  return [h('h1', {}, 'Testing Center'), h('p', { class: 'lead' }, 'Cada resultado vale só para a versão testada. Se o ambiente recebe uma versão nova, o resultado antigo aparece como desatualizado. O painel não executa testes: registra o que foi executado, com evidência.'),
    h('div', { class: 'inline' }, h('label', {}, 'Projeto', sel)),
    h('div', { class: 'strip' }, Object.entries(ENVS).map(([e, l]) => { const s = m.summary[e]; return h('div', { class: `gauge${s.fail ? ' alert' : ''}` }, h('b', {}, `${s.pass}/${m.rows.length}`), h('span', {}, `${l} aprovados${s.deployedVersion ? `, versão ${s.deployedVersion}` : ', nada implantado'}${s.stale ? `, ${s.stale} desatualizado(s)` : ''}${s.fail ? `, ${s.fail} falha(s)` : ''}`)); })),
    m.rows.length ? h('div', { class: 'rows' }, m.rows.map((r) => h('div', { class: 'row' }, h('span', { class: 'grow' }, `${r.key}: ${r.title}`, h('small', {}, `${r.area}, ${r.action}`)),
      Object.entries(ENVS).map(([e, l]) => { const c = r.cells[e]; return h('span', { class: 'state', title: c.evidence ?? '' }, led(...CELL[c.state]).childNodes[0], `${l}: ${CELL[c.state][1]}${c.version ? ` ${c.version}` : ''}${c.executorKind === 'automated' ? ' (automático)' : ''}`); })))) : h('p', { class: 'muted' }, 'Nenhum caso definido para este projeto.'),
    h('h2', {}, 'Definir caso'), h('div', { class: 'inline' }, h('label', {}, 'Código', f.key), h('label', {}, 'Título', f.title), h('label', {}, 'Tela ou módulo', f.area), h('label', {}, 'Ação', f.action),
      h('button', { class: 'btn primary', onclick: () => act(async () => { await api('POST', `/api/projects/${pid}/tests`, { key: f.key.value, title: f.title.value, area: f.area.value, action: f.action.value }); f.key.value = f.title.value = f.area.value = f.action.value = ''; flash('Caso definido.'); }) }, 'Definir caso')),
    m.rows.length ? [h('h2', {}, 'Registrar resultado'), h('div', { class: 'inline' }, h('label', {}, 'Caso', rs.key), h('label', {}, 'Ambiente', rs.env), h('label', {}, 'Resultado', rs.res), h('label', {}, 'Versão', rs.ver), h('label', {}, 'Evidência', rs.ev),
      h('button', { class: 'btn primary', onclick: () => act(async () => { await api('POST', `/api/projects/${pid}/tests/${encodeURIComponent(rs.key.value)}/runs`, { environment: rs.env.value, result: rs.res.value, version: rs.ver.value.trim(), evidence: rs.ev.value }, { 'Idempotency-Key': `ui-${Date.now()}-${Math.random().toString(36).slice(2)}` }); rs.ev.value = ''; flash('Resultado registrado.'); }) }, 'Registrar'))] : null];
}

// ---------- Execucao dos ambientes (Sandbox/Testing/Staging executaveis) ----------
const RT = { running: ['ok', 'Rodando'], stopped: ['idle', 'Parado'], failed: ['bad', 'Falhou'] };
async function vRuntime() {
  const projects = await api('GET', '/api/projects');
  if (!projects.length) return [h('h1', {}, 'Execução dos ambientes'), h('p', { class: 'muted' }, 'Cadastre um projeto em Projetos e módulos.')];
  const pid = S.rtProject && projects.some((p) => p.id === S.rtProject) ? S.rtProject : projects[0].id; S.rtProject = pid;
  const [st, rels] = await Promise.all([api('GET', `/api/projects/${pid}/runtime`), api('GET', `/api/projects/${pid}/releases`)]);
  const sel = h('select', { id: 'rt-proj', 'aria-label': 'Projeto', onchange: (e) => { S.rtProject = e.target.value; S.rtLogs = null; refresh(); } }, projects.map((p) => h('option', { value: p.id, ...(p.id === pid ? { selected: true } : {}) }, p.name)));
  const ver = h('input', { id: 'rl-ver', type: 'text', maxlength: '40', placeholder: 'v1', 'aria-label': 'Versão da release' }); const entry = h('input', { id: 'rl-entry', type: 'text', value: 'server.mjs', 'aria-label': 'Arquivo de entrada' });
  const code = h('textarea', { id: 'rl-code', rows: '8', spellcheck: 'false', 'aria-label': 'Código do arquivo de entrada', placeholder: 'Servidor Node que escute a porta indicada na variável PORT (em 127.0.0.1) e responda 200 em /healthz' });
  const ctl = (env, action) => act(async () => { const r = await api('POST', `/api/projects/${pid}/runtime/${env}/${action}`, {}, action === 'rollback' ? { 'Idempotency-Key': `ui-${Date.now()}` } : {}); flash(action === 'start' ? 'Ambiente iniciado.' : action === 'stop' ? 'Ambiente parado.' : `Revertido de ${r.rolledBackFrom} para ${r.rolledBackTo}.`); });
  const logsBlock = S.rtLogs ? [h('h2', {}, `Logs de ${ENVS[S.rtLogs.env]}`), h('pre', { class: 'panel mono', id: 'rt-logs' }, S.rtLogs.lines.join('\n') || '(sem saída ainda)')] : null;
  return [h('h1', {}, 'Execução dos ambientes'), h('p', { class: 'lead' }, 'Cada ambiente roda a release da versão promovida, isolada: lê só a própria pasta, grava só nos próprios dados e não cria processos. Iniciar exige o aplicativo responder 200 em /healthz.'),
    h('div', { class: 'inline' }, h('label', {}, 'Projeto', sel)),
    h('div', { class: 'wall' }, st.map((e) => h('section', { class: 'rack', 'aria-label': `Ambiente ${ENVS[e.environment]}` },
      h('header', {}, h('h3', {}, ENVS[e.environment]), led(...RT[e.status])),
      h('dl', { class: 'kv' }, h('dt', {}, 'Versão promovida'), h('dd', {}, e.placedVersion ?? 'nenhuma'), h('dt', {}, 'Em execução'), h('dd', {}, e.status === 'running' ? `${e.version}, porta local ${e.port}${e.outdated ? ' (desatualizada)' : ''}` : '-'), h('dt', {}, 'Observação'), h('dd', {}, e.error ?? '-')),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary small', disabled: !e.placedVersion, onclick: () => ctl(e.environment, 'start') }, e.status === 'running' ? 'Reiniciar' : 'Iniciar'),
        h('button', { class: 'btn small', disabled: e.status !== 'running', onclick: () => ctl(e.environment, 'stop') }, 'Parar'),
        h('button', { class: 'btn small', onclick: () => ctl(e.environment, 'rollback') }, 'Reverter'),
        h('button', { class: 'btn small quiet', onclick: async () => { try { const r = await api('GET', `/api/projects/${pid}/runtime/${e.environment}/logs`); S.rtLogs = { env: e.environment, lines: r.lines }; refresh(); } catch (er) { flash(er.message); } } }, 'Ver logs'))))),
    logsBlock,
    h('h2', {}, 'Nova release'), h('p', { class: 'muted' }, 'Uma release é imutável: a mesma versão não pode ser publicada duas vezes. Depois de criar, promova a versão em Ambientes e inicie aqui.'),
    h('div', { class: 'form' }, h('div', { class: 'inline' }, h('label', {}, 'Versão', ver), h('label', {}, 'Arquivo de entrada (.js ou .mjs)', entry)), h('label', {}, 'Código', code),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => act(async () => { await api('POST', `/api/projects/${pid}/releases`, { version: ver.value.trim(), entry: entry.value.trim(), files: { [entry.value.trim()]: code.value } }); ver.value = ''; flash('Release criada.'); }) }, 'Criar release'))),
    h('h2', {}, 'Releases'), rels.length ? h('div', { class: 'rows' }, rels.map((r) => h('div', { class: 'row' }, h('span', { class: 'grow' }, r.version, h('small', {}, `${r.files} arquivo(s), ${r.bytes} bytes, entrada ${r.entry}`)), h('span', { class: 'mono' }, r.sha256.slice(0, 12))))) : h('p', { class: 'muted' }, 'Nenhuma release criada.')];
}

// ---------- Commerce Studio ----------
const BRL = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const ORD = { pending: ['warn', 'Aguardando pagamento'], paid: ['ok', 'Pago'], payment_failed: ['bad', 'Pagamento recusado'], blocked_stock: ['bad', 'Sem estoque'], refunded: ['idle', 'Reembolsado'], cancelled: ['idle', 'Cancelado'] };
const idem = () => ({ 'Idempotency-Key': `ui-${Date.now()}-${Math.random().toString(36).slice(2)}` });
async function vCommerce() {
  const stores = await api('GET', '/api/stores');
  const nm = h('input', { id: 'st-name', type: 'text', maxlength: '80', 'aria-label': 'Nome da loja' }); const env = h('select', { id: 'st-env', 'aria-label': 'Ambiente' }, Object.entries(ENVS).map(([v, l]) => h('option', { value: v }, l)));
  const head = [h('h1', {}, 'Commerce Studio'), h('p', { class: 'lead' }, 'Lojas, catálogo, estoque, pedidos e tema. O pagamento é um simulador interno rotulado como tal: nenhuma cobrança real e nenhuma chamada a Mercado Pago, Nuvemshop ou Shopify.'),
    h('div', { class: 'inline' }, h('label', {}, 'Nova loja', nm), h('label', {}, 'Ambiente', env), h('button', { class: 'btn primary', onclick: () => act(async () => { const r = await api('POST', '/api/stores', { name: nm.value, environment: env.value }); S.store = r.id; nm.value = ''; flash('Loja criada.'); }) }, 'Criar loja'))];
  if (!stores.length) return [...head, h('p', { class: 'muted' }, 'Nenhuma loja ainda.')];
  const sid = S.store && stores.some((x) => x.id === S.store) ? S.store : stores[0].id; S.store = sid; const tab = S.cTab ?? 'overview'; const st = stores.find((x) => x.id === sid);
  const sel = h('select', { id: 'st-sel', 'aria-label': 'Loja', onchange: (e) => { S.store = e.target.value; refresh(); } }, stores.map((x) => h('option', { value: x.id, ...(x.id === sid ? { selected: true } : {}) }, `${x.name} (${ENVS[x.environment]})`)));
  const tabs = h('div', { class: 'actions' }, [['overview', 'Visão geral'], ['products', 'Produtos'], ['orders', 'Pedidos'], ['theme', 'Loja virtual e tema']].map(([id, l]) => h('button', { class: `btn small${tab === id ? ' primary' : ''}`, onclick: () => { S.cTab = id; refresh(); } }, l)));
  let body;
  if (tab === 'overview') body = h('div', { class: 'strip' }, [[st.products, 'produtos'], [st.orders, 'pedidos'], [BRL(st.paidCents), 'faturado (pagos)'], [st.lowStock, 'variantes com estoque baixo']].map(([v, l]) => h('div', { class: 'gauge' }, h('b', {}, v), h('span', {}, l))));
  if (tab === 'products') {
    const prods = await api('GET', `/api/stores/${sid}/products`);
    const f = { sku: h('input', { id: 'pd-sku', type: 'text', maxlength: '40', 'aria-label': 'SKU' }), title: h('input', { id: 'pd-title', type: 'text', maxlength: '160', 'aria-label': 'Título' }), price: h('input', { id: 'pd-price', type: 'text', inputmode: 'decimal', placeholder: '59,90', 'aria-label': 'Preço' }), stock: h('input', { id: 'pd-stock', type: 'text', inputmode: 'numeric', value: '0', 'aria-label': 'Estoque inicial' }) };
    const csv = h('textarea', { id: 'pd-csv', rows: '4', spellcheck: 'false', 'aria-label': 'Linhas para importar', placeholder: 'sku;título;preço;estoque (uma linha por produto)' });
    const toCents = (v) => Math.round(Number(String(v).replace(/\./g, '').replace(',', '.')) * 100);
    body = [h('div', { class: 'inline' }, h('label', {}, 'SKU', f.sku), h('label', {}, 'Título', f.title), h('label', {}, 'Preço (R$)', f.price), h('label', {}, 'Estoque', f.stock),
      h('button', { class: 'btn primary', onclick: () => act(async () => { await api('POST', `/api/stores/${sid}/products`, { sku: f.sku.value.trim(), title: f.title.value, priceCents: toCents(f.price.value), variants: [{ sku: f.sku.value.trim(), option: '', priceCents: toCents(f.price.value), stock: Number(f.stock.value) }] }); f.sku.value = f.title.value = f.price.value = ''; flash('Produto cadastrado.'); }) }, 'Cadastrar produto')),
      h('details', {}, h('summary', {}, 'Importar vários produtos'), h('div', { class: 'form' }, csv, h('div', { class: 'actions' }, h('button', { class: 'btn small', onclick: () => act(async () => {
        const rows = csv.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [sku, title, price, stock] = l.split(';').map((x) => x.trim()); return { sku, title, priceCents: toCents(price), stock: Number(stock || 0) }; });
        const r = await api('POST', `/api/stores/${sid}/products/import`, { rows }); flash(`Importação: ${r.tally.created} criados, ${r.tally.updated} atualizados, ${r.tally.unchanged} iguais, ${r.tally.error} com erro${r.tally.error ? ` (linhas ${r.rows.filter((x) => x.result === 'error').map((x) => x.line).join(', ')})` : ''}.`); }) }, 'Importar')))),
      prods.length ? h('div', { class: 'rows' }, prods.map((p) => h('div', { class: 'row' }, h('span', { class: 'grow' }, p.title, h('small', {}, `${p.sku}, ${BRL(p.priceCents)}${p.category ? `, ${p.category}` : ''}`)),
        p.variants.map((v) => h('span', { class: 'state' }, led(v.stock <= 2 ? 'warn' : 'ok', '').childNodes[0], `${v.option || v.sku}: ${v.stock}`)),
        h('button', { class: 'btn small', onclick: () => act(async () => { await api('POST', `/api/stores/${sid}/stock`, { sku: p.variants[0].sku, delta: 1, reason: 'entrada manual' }, idem()); flash('Estoque ajustado em +1.'); }) }, '+1 no estoque')))) : h('p', { class: 'muted' }, 'Nenhum produto cadastrado.')];
  }
  if (tab === 'orders') {
    const [prods, orders] = await Promise.all([api('GET', `/api/stores/${sid}/products`), api('GET', `/api/stores/${sid}/orders`)]);
    const skus = prods.flatMap((p) => p.variants.map((v) => [v.sku, `${p.title} ${v.option}`.trim()])); const sk = h('select', { id: 'od-sku', 'aria-label': 'Item' }, skus.map(([v, l]) => h('option', { value: v }, l))); const qty = h('input', { id: 'od-qty', type: 'text', value: '1', inputmode: 'numeric', 'aria-label': 'Quantidade' });
    const ev = (o, kind, label, primary) => h('button', { class: `btn small${primary ? ' primary' : ''}`, onclick: () => act(async () => { const r = await api('POST', `/api/stores/${sid}/orders/${o.id}/payment-events`, { kind }, idem()); flash(r.note || `Pedido: ${ORD[r.status][1]}.`); }) }, label);
    body = [h('p', { class: 'muted' }, 'Pedido de teste: crie e simule o evento do pagamento. Cada evento só tem efeito uma vez.'),
      h('div', { class: 'inline' }, h('label', {}, 'Item', sk), h('label', {}, 'Quantidade', qty), h('button', { class: 'btn primary', disabled: !skus.length, onclick: () => act(async () => { await api('POST', `/api/stores/${sid}/orders`, { items: [{ sku: sk.value, qty: Number(qty.value) }] }, idem()); flash('Pedido criado.'); }) }, 'Criar pedido de teste')),
      orders.length ? h('div', { class: 'rows' }, orders.map((o) => h('div', { class: 'row' }, h('span', { class: 'grow' }, `${BRL(o.totalCents)}, ${o.items.map((i) => `${i.qty}x ${i.sku}`).join(', ')}`, h('small', {}, `${o.provider}, ${time(o.createdAt)}`)), led(...ORD[o.status]),
        o.status === 'pending' || o.status === 'payment_failed' ? [ev(o, 'approved', 'Simular aprovado', true), ev(o, 'failed', 'Simular recusado')] : null, o.status === 'paid' ? ev(o, 'refunded', 'Reembolsar') : null))) : h('p', { class: 'muted' }, 'Nenhum pedido ainda.')];
  }
  if (tab === 'theme') {
    const t = await api('GET', `/api/stores/${sid}/theme`); const tn = h('input', { id: 'th-name', type: 'text', maxlength: '80', 'aria-label': 'Nome da versão do tema' }); const ts = h('input', { id: 'th-sections', type: 'text', value: 'header, hero, grade-produtos, footer', 'aria-label': 'Seções separadas por vírgula' });
    body = [h('p', { class: 'muted' }, 'Cada versão do tema é guardada. Ativar pede confirmação em duas etapas e dá para reverter à versão anterior. O tema não duplica catálogo nem pedidos.'),
      h('div', { class: 'inline' }, h('label', {}, 'Nome', tn), h('label', {}, 'Seções', ts), h('button', { class: 'btn primary', onclick: () => act(async () => { await api('POST', `/api/stores/${sid}/theme`, { name: tn.value, sections: ts.value.split(',').map((x) => ({ type: x.trim() })).filter((x) => x.type) }); tn.value = ''; flash('Versão salva.'); }) }, 'Salvar versão')),
      h('div', { class: 'actions' }, h('button', { class: 'btn small', disabled: !t.previous, onclick: () => act(async () => { const r = await api('POST', `/api/stores/${sid}/theme/rollback`, {}); flash(`Revertido da versão ${r.rolledBackFrom} para ${r.active}.`); }) }, 'Reverter à versão anterior')),
      t.versions.length ? h('div', { class: 'rows' }, t.versions.map((v) => h('div', { class: 'row' }, h('span', { class: 'grow' }, `Versão ${v.version}: ${v.name}`, h('small', {}, time(v.createdAt))), led(v.version === t.active ? 'ok' : 'idle', v.version === t.active ? 'Ativa' : 'Rascunho'),
        v.version === t.active ? null : h('button', { class: 'btn primary small', onclick: () => act(async () => { await api('POST', `/api/stores/${sid}/theme/${v.version}/activate`, {}); flash('Tema ativado.'); }) }, 'Ativar')))) : h('p', { class: 'muted' }, 'Nenhuma versão de tema salva.')];
  }
  return [...head, h('div', { class: 'inline' }, h('label', {}, 'Loja', sel)), tabs, body];
}

async function vWorkList() {
  const list = await api('GET', '/api/sessions');
  return [h('h1', {}, 'Work Center'), h('p', { class: 'lead' }, 'Cada trabalho percorre a equipe, com evidências e decisões visíveis.'),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => go('new') }, 'Novo trabalho')),
    list.length ? h('div', { class: 'rows' }, list.map((s) => h('div', { class: 'row' }, h('span', { class: 'grow' }, s.title, h('small', {}, `${s.project_id}, destino ${ENVS[s.target_env] ?? s.target_env}`)), h('button', { class: 'btn small', onclick: () => go('work', { sessionId: s.id }) }, 'Abrir'))))
      : h('p', { class: 'muted' }, 'Nenhum trabalho ainda. Envie um briefing em Novo trabalho.')];
}

function taskRow(t) {
  const acts = [];
  if (t.kind === 'gate' && t.status === 'awaiting_approval') acts.push(h('button', { class: 'btn primary small', onclick: () => act(() => api('POST', `/api/tasks/${t.id}/approve`, {})) }, 'Aprovar'), h('button', { class: 'btn small', onclick: () => act(() => api('POST', `/api/tasks/${t.id}/reject`, {})) }, 'Rejeitar'));
  if (['failed', 'blocked', 'cancelled'].includes(t.status) || (t.status === 'done' && t.kind === 'agent')) acts.push(h('button', { class: 'btn small', onclick: () => act(() => api('POST', `/api/tasks/${t.id}/reopen`, {})) }, 'Reabrir'));
  return h('div', { class: 'row' }, taskState(t.status),
    h('span', { class: 'grow' }, t.title, h('small', {}, `${t.owner}${t.agent ? `, ${t.agent.registry} v${t.agent.version}` : ''}, tentativa ${t.attempt} de ${t.maxAttempts}`),
      t.error ? h('small', { class: 'error', role: 'alert' }, `${t.error.code}: ${t.error.message}${t.error.incidentId ? ` (incidente ${t.error.incidentId})` : ''}`) : null,
      t.evidence.length ? h('details', {}, h('summary', {}, `Evidências (${t.evidence.length})`), h('ul', {}, t.evidence.map((a) => h('li', {}, `${a.kind}: ${a.name} `, h('span', { class: 'mono' }, a.sha256.slice(0, 12)))))) : null,
      t.approvals.map((a) => h('small', {}, `${a.decision === 'approve' ? 'Aprovado' : 'Rejeitado'} por ${a.actor}${a.synthetic ? ' (ator sintético de teste)' : ''}`))),
    acts);
}
async function vWorkDetail() {
  const b = await api('GET', `/api/sessions/${S.sessionId}`); const s = b.session;
  const state = b.state;
  return [h('button', { class: 'btn quiet', onclick: () => go('work') }, 'Voltar aos trabalhos'), h('h1', {}, s.title),
    h('p', { class: 'lead' }, `Projeto ${s.project_id}, destino ${ENVS[s.target_env]}. Provedor de IA: ${s.provider_kind === 'simulated' ? 'simulado (determinístico, não é um modelo real)' : s.provider_kind}.`),
    h('div', { class: 'steps', 'aria-label': 'Etapas do trabalho' }, b.tasks.map((t) => h('span', { class: 'step', title: t.title }, led(...(TASK[t.status] ?? ['idle', ''])), t.key.replace(/^t-/, '')))),
    h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => act(() => api('POST', `/api/sessions/${s.id}/cancel`, {})) }, 'Cancelar trabalho'), h('button', { class: 'btn', onclick: () => act(() => api('POST', `/api/sessions/${s.id}/run`, {})) }, 'Retomar execução')),
    h('div', { class: 'cols' }, h('section', {}, h('h2', {}, 'Tarefas'), h('div', { class: 'rows' }, b.tasks.map(taskRow))),
      h('aside', { 'aria-label': 'Estado do trabalho' }, h('h2', {}, 'Estado do trabalho'), Object.entries({ facts: 'fact', requirements: 'requirement', constraints: 'constraint', decisions: 'decision', pendencies: 'pending', criteria: 'criterion' }).map(([k, kind]) =>
        h('div', { class: 'panel' }, h('h3', {}, KIND_STATE[kind]), state[k].length ? h('ul', {}, state[k].map((i) => h('li', {}, i.text, h('small', { class: 'muted' }, ` (${DEC[i.status] ?? i.status})`)))) : h('p', { class: 'muted' }, 'Nada registrado.')))))];
}
async function vNew() {
  const ta = h('textarea', { id: 'briefing', rows: '7', 'aria-label': 'Briefing', placeholder: 'Descreva o trabalho. Use linhas como Fato:, Requisito:, Restrição:, Decisão: e Pendência:.' });
  ta.value = drafts.load(S.me.id);
  ta.addEventListener('input', () => { S.submitKey ??= crypto.randomUUID(); drafts.save(S.me.id, ta.value); });
  S.dirty = () => document.body.contains(ta) && ta.value.trim().length > 0;
  const flow = h('select', { id: 'flow', 'aria-label': 'Fluxo' }, h('option', { value: 'team' }, 'Equipe de 8 agentes'), h('option', { value: 'pilot' }, 'Piloto de 4 papéis'));
  const project = h('input', { id: 'project', type: 'text', value: 'PRJ-A', 'aria-label': 'Projeto' });
  const env = h('select', { id: 'env', 'aria-label': 'Ambiente de destino' }, Object.entries(ENVS).map(([v, l]) => h('option', { value: v }, l)));
  const title = h('input', { id: 'title', type: 'text', maxlength: '120', 'aria-label': 'Título do item', placeholder: 'Título do item de backlog' });
  return [h('h1', {}, 'Novo trabalho'), h('p', { class: 'lead' }, 'O briefing é enviado uma vez. A equipe lê o que já está documentado e só chama você nas decisões críticas.'),
    h('div', { class: 'form' }, h('label', {}, 'Título do item', title), ta, h('div', { class: 'inline' }, h('label', {}, 'Fluxo', flow), h('label', {}, 'Projeto', project), h('label', {}, 'Ambiente de destino', env),
      h('button', { class: 'btn primary', onclick: () => act(async () => {
        const key = (S.submitKey ??= crypto.randomUUID());
        const text = ta.value;
        const body = { briefing: text, projectId: project.value, targetEnv: env.value, title: title.value || text.split('\n')[0].slice(0, 60), flow: flow.value, backlogItem: { id: 'BL-USR', title: title.value || 'Item', briefing: text, as_is: 'nao_verificado' } };
        const out = await api('POST', '/api/sessions', body, { 'Idempotency-Key': key });
        drafts.clear(); S.submitKey = null; ta.value = ''; go('work', { sessionId: out.sessionId });
      }) }, 'Enviar briefing')))];
}

async function vTeam() {
  const team = await api('GET', '/api/team'); S.agent ??= team[0].role; const a = team.find((x) => x.role === S.agent) ?? team[0];
  const isOwner = S.me.roles.includes('owner');
  return [h('h1', {}, 'Equipe de agentes'), h('p', { class: 'lead' }, 'Oito profissionais configurados. “Configurado” só vira “executado” com evidência registrada, e modelo simulado nunca é contado como modelo real.'),
    h('div', { class: 'cols2' }, h('ol', { class: 'trail', 'aria-label': 'Ordem de passagem da equipe' }, team.map((t) => h('li', {}, h('button', { class: `node${t.role === a.role ? ' on' : ''}`, onclick: () => { S.agent = t.role; refresh(); } }, h('span', { class: `led led-${t.suspended ? 'warn' : t.evidence.realCalls ? 'ok' : t.evidence.tasksDone ? 'run' : 'idle'}`, 'aria-hidden': 'true' }), t.label)))),
        h('div', { class: 'panel' }, h('h2', {}, a.label),
      h('dl', { class: 'kv' }, h('dt', {}, 'Registro'), h('dd', {}, `${a.registry}, versão ${a.version}`), h('dt', {}, 'Estado'), h('dd', {}, a.suspended ? 'Suspenso pelo operador' : a.status),
        h('dt', {}, 'Evidência'), h('dd', {}, `${a.evidence.tasksDone} tarefa(s) concluída(s), ${a.evidence.simulatedCalls} chamada(s) simulada(s), ${a.evidence.realCalls} chamada(s) real(is)`),
        h('dt', {}, 'Formação'), h('dd', {}, a.formationSource), h('dt', {}, 'Ferramentas'), h('dd', {}, a.tools.join(', ')), h('dt', {}, 'Escreve arquivos'), h('dd', {}, a.writable ? 'Sim, só nos caminhos do papel' : 'Não'),
        h('dt', {}, 'Skills'), h('dd', {}, a.skills.length ? a.skills.map((s) => `${s.name} (${s.state})`).join(', ') : 'Nenhuma selecionada')),
      isOwner ? h('div', { class: 'actions' }, a.suspended ? h('button', { class: 'btn', onclick: () => act(() => api('POST', '/api/admin/resume', { scope: 'agent', target: a.role })) }, 'Retomar este profissional')
        : h('button', { class: 'btn', onclick: () => act(() => api('POST', '/api/admin/suspend', { scope: 'agent', target: a.role })) }, 'Suspender este profissional')) : null))];
}
async function vSkills() {
  const team = await api('GET', '/api/team'); const map = new Map();
  for (const t of team) for (const s of t.skills) { const e = map.get(s.name) ?? { ...s, roles: [] }; e.roles.push(t.label); map.set(s.name, e); }
  return [h('h1', {}, 'Skills e ferramentas'), h('p', { class: 'lead' }, 'Catalogada, verificada, instalada, carregada e comprovada são estados diferentes. Só “comprovada” foi usada numa entrega.'),
    h('div', { class: 'rows' }, [...map.values()].map((s) => h('div', { class: 'row' }, led(s.state === 'comprovada' ? 'ok' : s.state === 'carregada' ? 'run' : 'idle', s.state), h('span', { class: 'grow' }, s.name, h('small', {}, s.roles.join(', '))))))];
}

async function vApprovals() {
  const list = await api('GET', '/api/approvals');
  return [h('h1', {}, 'Aprovações'), h('p', { class: 'lead' }, 'Somente pessoas decidem. Agentes não aprovam o próprio trabalho.'),
    list.length ? h('div', { class: 'rows' }, list.map((a) => h('div', { class: 'row' }, led('warn', 'Aguardando você'), h('span', { class: 'grow' }, a.title, h('small', {}, `${a.session}, projeto ${a.project}, destino ${ENVS[a.targetEnv]}${a.critical ? '. Pede confirmação em duas etapas.' : ''}`)),
      h('button', { class: 'btn small', onclick: () => go('work', { sessionId: a.sessionId }) }, 'Ver evidências'),
      h('button', { class: 'btn primary small', onclick: () => act(() => api('POST', `/api/tasks/${a.taskId}/approve`, {})) }, 'Aprovar'),
      h('button', { class: 'btn small', onclick: () => act(() => api('POST', `/api/tasks/${a.taskId}/reject`, {})) }, 'Rejeitar')))) : h('p', { class: 'muted' }, 'Nada esperando por você agora.')];
}
async function vSecurity() {
  if (!S.me.roles.includes('owner')) return [h('h1', {}, 'Segurança'), h('p', { class: 'muted' }, 'A auditoria e os alertas são visíveis só para o proprietário da organização.')];
  const [log, alerts] = await Promise.all([api('GET', '/api/audit'), api('GET', '/api/alerts')]);
  return [h('h1', {}, 'Auditoria e alertas'), h('h2', {}, 'Alertas'),
    alerts.length ? h('div', { class: 'rows' }, alerts.map((a) => h('div', { class: 'row' }, led('warn', a.rule), h('span', { class: 'muted' }, a.actor ?? a.project ?? '')))) : h('p', { class: 'muted' }, 'Nenhum alerta nos últimos minutos.'),
    h('h2', {}, 'Eventos'), h('div', { class: 'rows' }, log.map((e) => h('div', { class: 'row' }, h('span', { class: 'mono' }, time(e.at)), led(e.decision === 'allow' ? 'ok' : e.decision === 'deny' ? 'bad' : 'idle', e.decision === 'allow' ? 'permitido' : e.decision === 'deny' ? 'negado' : 'registro'), h('span', { class: 'grow' }, e.action, h('small', {}, `${e.actor}${e.reason ? `, ${e.reason}` : ''}`)))))];
}

let STUDIO = null; let STUDIO2 = null; let TREEV = null; let PV = null; let B2V = null; let B3V = null;
const VIEWS = { overview: vOverview, envs: vEnvs, projects: vProjects, work: () => (S.sessionId ? vWorkDetail() : vWorkList()), new: vNew, team: vTeam, skills: vSkills, approvals: vApprovals, security: vSecurity, org: vOrg, vault: vVault, repos: vRepos, integrations: vIntegrations, tests: vTests, runtime: vRuntime, commerce: vCommerce };
for (const k of ['cs-home', 'cs-projects', 'cs-editor', 'cs-themes', 'cs-integrations']) VIEWS[k] = () => (STUDIO ??= createStudio({ h, api, S, act, flash, go, led, time }))[k]();
for (const k of ['cs-checkout', 'cs-apps', 'ds-home', ...['02', '03', '05', '06', '07', '08', '09', '10', '11', '12', '13', '14', '15'].map((n) => `ds-ds-${n}`)]) VIEWS[k] = () => (STUDIO2 ??= createStudio2({ h, api, S, act, flash, go, led, time }))[k]();
PV = createProjectViews({ h, api, S, flash, led, R }); Object.assign(VIEWS, { factory: PV.factory, workspace: () => PV.workspace(S.rest[0]) }); const projectsList = VIEWS.projects; VIEWS.projects = () => (S.rest[0] ? PV.detail(S.rest[0], S.rest[1]) : projectsList());
B2V = createB2Views({ h, api, S, flash, led, R, refresh }); Object.assign(VIEWS, { 'st-module': () => B2V.studio('module'), 'st-api': () => B2V.studio('api'), 'st-panel': () => B2V.studio('panel'), 'st-ux': () => B2V.studio('ux'), versions: B2V.versions, termc: B2V.termc, aiorch: B2V.aiorch, chat: B2V.chat, agentf: B2V.agentf, skillc: B2V.skillc, train: B2V.train, assign: B2V.assign, superv: B2V.superv, evalc: B2V.evalc });
B3V = createB3Views({ h, api, S, flash, led, refresh }); Object.assign(VIEWS, B3V);
TREEV = createTreeViews({ h, api, S, act, flash, led, go }); Object.assign(VIEWS, { ptree: TREEV.ptree, import: TREEV.import });
NAVV = createNavViews({ h, api, S, act, flash, led, time, R, ENVS, promoteFormFor }); Object.assign(VIEWS, { cap: NAVV.cap, central: NAVV.central, centrals: NAVV.centrals, blocked: NAVV.blocked, notfound: NAVV.notfound, env: NAVV.env });
async function refresh(fresh = false) {
  if (!S.token) return;
  try {
    if (fresh) $('view').replaceChildren(h('p', { class: 'muted', role: 'status' }, 'Carregando…')); // estado de carregamento ao trocar de pagina
    const busy = document.activeElement && ['TEXTAREA', 'INPUT', 'SELECT'].includes(document.activeElement.tagName) && $('view').contains(document.activeElement);
    if (busy && S.timer) return; // nao interrompe quem esta digitando
    if (!VIEWS[S.view]) throw new Error('Página sem tela.');
    const nodes = await VIEWS[S.view]();
    if (nodes === 'KEEP') return; // estacao com estado proprio (editor): nao remonta
    $('view').replaceChildren(...[nodes].flat(Infinity).filter(Boolean));
  } catch (e) { if (e.status !== 401) flash(e.message); }
}

window.addEventListener('unhandledrejection', (ev) => { ev.preventDefault(); flash('Não foi possível concluir a ação.'); });
R.listen();
$('nav-back').addEventListener('click', () => R.back()); $('nav-home').addEventListener('click', () => R.navigate(R.entry())); document.querySelector('.brand').addEventListener('click', () => { if (S.token) R.home(); });
$('login-btn').addEventListener('click', login);
$('password').addEventListener('keydown', (e) => { if (e.key === 'Enter') login(); });
$('logout').addEventListener('click', logout);
$('toggle-menu').addEventListener('click', () => { const m = $('menu'); const off = m.classList.toggle('collapsed'); $('toggle-menu').setAttribute('aria-expanded', String(!off)); });
$('theme').addEventListener('click', () => {
  const cur = document.documentElement.dataset.theme ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  const next = cur === 'light' ? 'dark' : 'light'; document.documentElement.dataset.theme = next; try { sessionStorage.setItem('tdc.theme', next); } catch { /* sem armazenamento */ }
});
try { const t = sessionStorage.getItem('tdc.theme'); if (t) document.documentElement.dataset.theme = t; } catch { /* sem armazenamento */ }

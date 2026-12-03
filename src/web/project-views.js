// Detalhe do projeto, Project Factory e Code Workspace. Renderizacao somente por nos de texto (h()); conteudo de arquivos nunca vira HTML.
// O editor (Monaco) roda em iframe de mesma origem (/editor.html) e conversa por postMessage validado.
export function createProjectViews({ h, api, S, flash, led, R }) {
  const base = () => R.nav.aliases.projects; const wsBase = () => R.nav.aliases.workspace; const facBase = () => R.nav.aliases.factory; const impBase = () => R.nav.aliases.import;
  const KIND = { project: 'Projeto', module: 'Módulo', tool: 'Ferramenta', plugin: 'Plugin', integration: 'Integração', own_technology: 'Tecnologia própria' };
  const canW = () => (S.me?.roles ?? []).some((r) => r === 'owner' || r === 'member'); const isOwner = () => (S.me?.roles ?? []).includes('owner');
  const WHEN = (iso) => { try { return new Date(iso).toLocaleString('pt-BR'); } catch { return ''; } };
  const fmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} KB` : `${n} B`);
  const run = async (fn, ok) => { try { flash(''); const r = await fn(); if (ok) flash(ok); return r; } catch (e) { flash(e.info?.detail?.reason ? `${e.message} ${e.info.detail.reason}` : e.message); return undefined; } };
  const go = (path) => R.navigate(path);
  const ENVN = { sandbox: 'Sandbox', testing: 'Testing', staging: 'Staging' };

  // ======================= detalhe do projeto =======================
  async function detail(id, tab = 'overview') {
    let d; try { d = await api('GET', `/api/projects/${id}/detail`); } catch (e) { return [h('h1', {}, 'Projeto'), h('p', { class: 'callout bad', role: 'alert' }, e.status === 404 ? 'Projeto não encontrado nesta organização.' : e.message), h('button', { class: 'btn', onclick: () => R.back() }, 'Voltar')]; }
    const root = `${base()}/${id}`; const p = d.project;
    const crumbs = h('nav', { class: 'crumbs', 'aria-label': 'Posição na Product Tree' }, h('a', { href: base(), onclick: (e) => { e.preventDefault(); go(base()); } }, 'Project Registry'), d.tree.path.map((n) => [' › ', h('span', {}, n.name)]));
    const tabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Seções do projeto' }, d.tabs.map(([k, label]) => h('button', { class: `tab${k === tab ? ' on' : ''}`, role: 'tab', 'aria-selected': String(k === tab), 'data-tab': k, onclick: () => go(`${root}/${k}`) }, label)));
    const head = h('header', { class: 'phead' }, crumbs, h('h1', {}, p.name), h('p', { class: 'muted' }, `${KIND[p.kind] ?? p.kind} · ${p.origin} · criado em ${WHEN(p.createdAt)}`),
      d.archived ? h('p', { class: 'callout', role: 'status' }, `Arquivado em ${WHEN(d.archivedAt)}. Somente leitura; histórico, arquivos e auditoria preservados.`) : null,
      h('div', { class: 'inline' }, h('button', { class: 'btn primary', id: 'open-ws', onclick: () => go(`${wsBase()}/${id}`) }, 'Abrir no Code Workspace'), h('button', { class: 'btn', onclick: () => R.back() }, 'Voltar')));
    const body = { overview: () => tOverview(d), files: () => tFiles(d, id), versions: () => tVersions(d, id), links: () => tLinks(d, id), envs: () => tEnvs(d, id), repos: () => tRepos(d), history: () => tHistory(d), settings: () => tSettings(d, id) }[tab] ?? (() => tOverview(d));
    return [head, tabs, h('section', { class: 'tabpanel', role: 'tabpanel' }, await body())];
  }
  function tOverview(d) {
    const m = d.meta; const ws = d.workspace;
    return [h('dl', { class: 'kv panel' }, h('dt', {}, 'Objetivo'), h('dd', {}, m.objective || '—'), h('dt', {}, 'Workspace'), h('dd', {}, `${ws.files} arquivo(s) · ${ws.commits} commit(s) · ${ws.branches} branch(es)`), h('dt', {}, 'Último commit'), h('dd', {}, ws.lastCommitAt ? WHEN(ws.lastCommitAt) : '—'),
      h('dt', {}, 'Ambientes'), h('dd', {}, d.environments.map((e) => `${ENVN[e.environment]}: ${e.placement ? e.placement.version : 'vazio'}`).join(' · ')), h('dt', {}, 'Vínculos'), h('dd', {}, String(d.links.length))),
      m.briefing ? h('section', { class: 'panel' }, h('h2', {}, 'Briefing'), h('p', { class: 'pre' }, m.briefing)) : null,
      m.requirements?.length ? h('section', { class: 'panel' }, h('h2', {}, 'Requisitos e critérios de aceite'), h('ol', {}, m.requirements.map((r) => h('li', {}, r.text, r.accept ? h('small', {}, ` — aceite: ${r.accept}`) : null)))) : null,
      m.scope ? h('section', { class: 'panel' }, h('h2', {}, 'Escopo'), h('p', {}, 'Dentro: ', (m.scope.in ?? []).join('; ') || '—'), h('p', {}, 'Fora: ', (m.scope.out ?? []).join('; ') || '—')) : null,
      m.plan ? h('section', { class: 'panel', id: 'plan' }, h('h2', {}, 'Etapas da Project Factory'), h('ul', { class: 'plan' }, m.plan.map((s) => h('li', { 'data-state': s.state }, led(s.state === 'feito' ? 'ok' : 'idle', s.state === 'feito' ? 'Feito' : 'Pendente'), ' ', s.label)))) : null,
      d.runs.length ? h('section', { class: 'panel' }, h('h2', {}, 'Execuções recentes no terminal'), h('ul', {}, d.runs.map((r) => h('li', {}, `${r.command} — ${r.status} (${WHEN(r.createdAt)})`)))) : null,
      d.imports.length ? h('section', { class: 'panel' }, h('h2', {}, 'Importações que originaram este projeto'), h('ul', {}, d.imports.map((i) => h('li', {}, `${i.label} · ${i.source} · ${WHEN(i.createdAt)}`)))) : null];
  }
  async function tFiles(d, id) {
    const f = await api('GET', `/api/projects/${id}/ws/files`);
    return [h('p', { class: 'muted' }, `Branch main · commit ${f.commit.slice(0, 12)} · ${f.files.length} arquivo(s)`), f.files.length ? h('div', { class: 'rows' }, f.files.map((x) => h('div', { class: 'row' }, h('span', { class: 'grow' }, x.path, h('small', {}, `${fmt(x.size)} · ${x.sha256.slice(0, 10)}`)), h('button', { class: 'btn', onclick: () => { S.wsOpen = x.path; go(`${wsBase()}/${id}`); } }, 'Abrir no editor')))) : h('p', { class: 'muted' }, 'Nenhum arquivo ainda. Abra o Code Workspace para criar ou importe um projeto.')];
  }
  async function tVersions(d, id) {
    const [log, br] = await Promise.all([api('GET', `/api/projects/${id}/ws/log?limit=50`), api('GET', `/api/projects/${id}/ws/branches`)]); const out = h('pre', { class: 'diff', id: 'diff-out', 'aria-live': 'polite' }, 'Selecione dois commits para comparar.'); const sel = [];
    const cmp = async () => { if (sel.length < 2) return; await run(async () => { const r = await api('GET', `/api/projects/${id}/ws/diff?from=${sel[1]}&to=${sel[0]}`); out.replaceChildren(...diffNodes(r)); }); };
    return [h('h2', {}, 'Branches'), h('div', { class: 'rows' }, br.map((b) => h('div', { class: 'row' }, h('span', { class: 'grow' }, b.name, h('small', {}, b.head.slice(0, 12))), canW() && b.name !== 'main' && !d.archived ? h('button', { class: 'btn', onclick: () => run(async () => { await api('POST', `/api/projects/${id}/ws/merge`, { from: b.name, into: 'main' }); R.navigate(`${base()}/${id}/versions`, { force: true }); }, 'Mesclado em main.') }, 'Mesclar em main') : null))),
      h('h2', {}, 'Histórico de commits'), h('div', { class: 'rows' }, log.map((c) => h('div', { class: 'row', 'data-commit': c.id }, h('label', { class: 'check' }, h('input', { type: 'checkbox', 'aria-label': `Comparar ${c.id.slice(0, 8)}`, onchange: (e) => { if (e.target.checked) sel.unshift(c.id); else sel.splice(sel.indexOf(c.id), 1); sel.length = Math.min(sel.length, 2); cmp(); } })), h('span', { class: 'grow' }, c.message, h('small', {}, `${c.id.slice(0, 12)} · ${c.kind} · ${c.author} · ${WHEN(c.createdAt)} · ${c.files} arquivo(s)`)),
        h('button', { class: 'btn', onclick: () => run(async () => { const v = await api('GET', `/api/projects/${id}/ws/verify?commit=${c.id}`); flash(v.ok ? `Íntegro: ${v.files} arquivo(s), hash da árvore ${v.treeHash.slice(0, 12)}.` : `Divergência em ${v.problems.length} item(ns).`); }) }, 'Verificar integridade'),
        canW() && !d.archived ? h('button', { class: 'btn', onclick: () => { if (confirm('Restaurar cria um novo commit com o estado desta versão; o histórico é mantido. Continuar?')) run(async () => { await api('POST', `/api/projects/${id}/ws/restore`, { commit: c.id }); R.navigate(`${base()}/${id}/versions`, { force: true }); }, 'Versão restaurada em um novo commit.'); } }, 'Restaurar') : null))), out];
  }
  function diffNodes(r) {
    const out = [h('div', {}, `${r.summary.added} adicionado(s) · ${r.summary.modified} modificado(s) · ${r.summary.deleted} removido(s)`)];
    for (const f of r.files) { out.push(h('div', { class: 'dfile' }, `${f.status === 'added' ? '+' : f.status === 'deleted' ? '−' : '~'} ${f.path}`)); if (f.binary) out.push(h('div', { class: 'muted' }, '(binário)')); else if (f.tooLarge) out.push(h('div', { class: 'muted' }, '(grande demais para exibir linha a linha)')); else for (const l of f.lines) out.push(h('div', { class: `dl dl-${l.t === '+' ? 'add' : l.t === '-' ? 'del' : 'ctx'}` }, `${l.t} ${l.text}`)); }
    return out;
  }
  async function tLinks(d, id) {
    const ROUTE = { repository: R.nav.aliases.repos, module: R.nav.aliases.ptree, integration: R.nav.aliases.integrations };
    const kinds = { repository: 'Repositório', module: 'Módulo / ferramenta / plugin', integration: 'Integração', file: 'Arquivo do workspace', store: 'Loja (ID)', design_doc: 'Documento de design (ID)' };
    const kind = h('select', { id: 'lk-kind', 'aria-label': 'Tipo de vínculo' }, Object.entries(kinds).map(([k, l]) => h('option', { value: k }, l))); const ref = h('select', { id: 'lk-ref', 'aria-label': 'Recurso' }); const txt = h('input', { type: 'text', id: 'lk-txt', 'aria-label': 'ID do recurso', maxlength: '120' });
    const load = async () => {
      txt.hidden = true; ref.hidden = false; ref.replaceChildren(); const k = kind.value; let opts = [];
      try {
        if (k === 'repository') opts = (await api('GET', '/api/repositories')).map((r) => [r.id, r.name ?? r.url]);
        else if (k === 'module') opts = (await api('GET', '/api/projects')).filter((x) => x.kind !== 'project' && x.id !== id).map((x) => [x.id, `${x.name} (${x.kind})`]);
        else if (k === 'integration') opts = ((await api('GET', '/api/integrations')).items ?? []).map((x) => [x.id, x.name]);
        else if (k === 'file') opts = (await api('GET', `/api/projects/${id}/ws/files`)).files.map((x) => [x.path, x.path]);
        else { ref.hidden = true; txt.hidden = false; }
      } catch { /* lista indisponivel: o campo fica vazio */ }
      ref.append(...opts.map(([v, l]) => h('option', { value: v }, l)));
    };
    kind.addEventListener('change', load); load();
    const groups = {}; for (const l of d.links) (groups[l.kind] ??= []).push(l);
    return [Object.keys(groups).length ? Object.entries(groups).map(([k, ls]) => h('section', { class: 'panel', 'data-kind': k }, h('h3', {}, kinds[k] ?? k), h('div', { class: 'rows' }, ls.map((l) => h('div', { class: 'row' }, h('span', { class: 'grow' }, l.label, h('small', {}, l.ref)), ROUTE[k] ? h('button', { class: 'btn', onclick: () => go(ROUTE[k]) }, 'Abrir central') : l.kind === 'file' ? h('button', { class: 'btn', onclick: () => { S.wsOpen = l.ref; go(`${wsBase()}/${id}`); } }, 'Abrir no editor') : null,
      canW() && !d.archived ? h('button', { class: 'btn danger', onclick: () => run(async () => { await api('POST', `/api/projects/${id}/links/${l.id}/delete`); R.navigate(`${base()}/${id}/links`, { force: true }); }, 'Vínculo removido.') }, 'Remover') : null))))) : h('p', { class: 'muted' }, 'Nenhum recurso vinculado ainda.'),
      canW() && !d.archived ? h('section', { class: 'panel' }, h('h3', {}, 'Vincular recurso'), h('div', { class: 'inline' }, h('label', {}, 'Tipo', kind), h('label', {}, 'Recurso', ref, txt), h('button', { class: 'btn primary', id: 'lk-add', onclick: () => run(async () => { await api('POST', `/api/projects/${id}/links`, { kind: kind.value, ref: ref.hidden ? txt.value : ref.value }); R.navigate(`${base()}/${id}/links`, { force: true }); }, 'Vínculo criado.') }, 'Vincular')),
        h('p', { class: 'muted' }, `Ainda sem central própria (recusados pelo servidor): ${Object.entries(d.unsupportedLinks).map(([k, v]) => `${k} — ${v}`).join(' · ')}`)) : null];
  }
  async function tEnvs(d, id) {
    const ver = h('input', { type: 'text', id: 'rel-ver', value: `v${d.releases.length + 1}`, maxlength: '40', 'aria-label': 'Versão da release' }); const ent = h('input', { type: 'text', id: 'rel-entry', value: 'src/index.js', maxlength: '120', 'aria-label': 'Arquivo de entrada' });
    return [h('p', { class: 'muted' }, 'Cada ambiente é independente (contexto, navegação, permissões e histórico). Congelar uma release não promove nada: a promoção é outra decisão, com as regras de cada ambiente.'),
      h('div', { class: 'cards' }, d.environments.map((e) => h('div', { class: 'panel', 'data-env': e.environment }, h('h3', {}, ENVN[e.environment]), h('p', {}, led(e.placement ? 'ok' : 'idle', e.placement ? `versão ${e.placement.version}` : 'vazio')), e.runtime ? h('p', { class: 'muted' }, `Execução: ${e.runtime.status}`) : null, h('button', { class: 'btn', onclick: () => go(`/tdc/ambientes/${e.environment}/projetos`) }, `Abrir ${ENVN[e.environment]}`)))),
      h('h2', {}, 'Releases congeladas'), d.releases.length ? h('div', { class: 'rows' }, d.releases.map((r) => h('div', { class: 'row' }, h('span', { class: 'grow' }, r.version, h('small', {}, `${r.files} arquivo(s) · ${fmt(r.bytes)} · ${r.sha256.slice(0, 10)} · ${WHEN(r.createdAt)}`))))) : h('p', { class: 'muted' }, 'Nenhuma release.'),
      canW() && !d.archived ? h('section', { class: 'panel' }, h('h3', {}, 'Distribuir: congelar o commit atual de main como release'), h('div', { class: 'inline' }, h('label', {}, 'Versão', ver), h('label', {}, 'Entrada', ent), h('button', { class: 'btn primary', id: 'rel-go', onclick: () => run(async () => { await api('POST', `/api/projects/${id}/ws/release`, { version: ver.value, entry: ent.value }); R.navigate(`${base()}/${id}/envs`, { force: true }); }, 'Release criada (não promovida).') }, 'Criar release'))) : null];
  }
  function tRepos(d) { return d.repositories.length ? [h('div', { class: 'rows' }, d.repositories.map((r) => h('div', { class: 'row' }, h('span', { class: 'grow' }, r.name, h('small', {}, r.url)), h('button', { class: 'btn', onclick: () => go(R.nav.aliases.repos) }, 'Abrir Repository Center')))), h('p', { class: 'muted' }, 'Repositórios são registros privados; clone e push reais dependem de credencial no Credential Engine e de homologação.')] : [h('p', { class: 'muted' }, 'Nenhum repositório vinculado. Use a aba Recursos vinculados.'), h('button', { class: 'btn', onclick: () => go(R.nav.aliases.repos) }, 'Abrir Repository Center')]; }
  function tHistory(d) { return d.history.length ? h('div', { class: 'rows' }, d.history.map((x) => h('div', { class: 'row' }, h('span', { class: 'grow' }, x.action, h('small', {}, `${x.actor} · ${WHEN(x.at)}`)), led(x.decision === 'allow' ? 'ok' : 'bad', x.decision === 'allow' ? 'permitido' : 'negado')))) : h('p', { class: 'muted' }, 'Sem eventos.'); }
  async function tSettings(d, id) {
    const obj = h('input', { type: 'text', id: 'st-obj', value: d.meta.objective ?? '', maxlength: '600', 'aria-label': 'Objetivo' }); const brief = h('textarea', { id: 'st-brief', rows: '5', maxlength: '4000', 'aria-label': 'Briefing' }); brief.value = d.meta.briefing ?? '';
    const impact = isOwner() && !d.archived ? await api('GET', `/api/projects/${id}/archive-impact`) : null; const ack = h('input', { type: 'checkbox', id: 'ar-ack' });
    return [canW() && !d.archived ? h('section', { class: 'panel' }, h('h2', {}, 'Dados do projeto'), h('div', { class: 'inline' }, h('label', {}, 'Objetivo', obj)), h('label', {}, 'Briefing', brief), h('button', { class: 'btn primary', id: 'st-save', onclick: () => run(async () => { await api('POST', `/api/projects/${id}/meta`, { objective: obj.value, briefing: brief.value }); R.navigate(`${base()}/${id}/settings`, { force: true }); }, 'Dados salvos.') }, 'Salvar')) : null,
      h('section', { class: 'panel' }, h('h2', {}, 'Arquivamento'),
        d.archived ? [h('p', {}, 'Este projeto está arquivado.'), isOwner() ? h('button', { class: 'btn', id: 'ar-undo', onclick: () => run(async () => { await api('POST', `/api/projects/${id}/unarchive`, {}); R.navigate(`${base()}/${id}/settings`, { force: true }); }, 'Projeto reaberto.') }, 'Desarquivar') : null]
        : impact ? [h('p', {}, impact.note), h('ul', {}, h('li', {}, `Ambientes com o projeto: ${impact.placements.map((x) => `${x.environment} ${x.version}`).join(', ') || 'nenhum'}`), h('li', {}, `Vínculos: ${impact.links}`), h('li', {}, `Usado como módulo em: ${impact.usedAsLinkIn.length} projeto(s)`), h('li', {}, `Posições na Product Tree: ${impact.treeNodes}`)), h('label', { class: 'check' }, ack, 'Revisei o impacto'), h('button', { class: 'btn danger', id: 'ar-go', onclick: () => run(async () => { await api('POST', `/api/projects/${id}/archive`, { acknowledge: ack.checked }); R.navigate(`${base()}/${id}/settings`, { force: true }); }, 'Projeto arquivado.') }, 'Arquivar')]
        : h('p', { class: 'muted' }, 'Somente o proprietário arquiva projetos.'))];
  }

  // ======================= Project Factory =======================
  async function factory() {
    const [tpls, tree, repos] = await Promise.all([api('GET', '/api/factory/templates'), api('GET', '/api/product-tree'), api('GET', '/api/repositories')]);
    const pre = S.facPre ?? {}; S.facPre = null;
    if (!canW()) return [h('h1', {}, 'Project Factory'), h('p', { class: 'muted' }, 'Seu perfil só consulta projetos. Peça a um membro ou proprietário para criar.')];
    const f = { name: h('input', { id: 'fc-name', type: 'text', maxlength: '80', 'aria-label': 'Nome do projeto' }), kind: h('select', { id: 'fc-kind', 'aria-label': 'Tipo' }, Object.entries(KIND).map(([k, l]) => h('option', { value: k, ...(k === (pre.kind ?? 'project') ? { selected: '' } : {}) }, l))), tpl: h('select', { id: 'fc-tpl', 'aria-label': 'Modelo' }),
      obj: h('input', { id: 'fc-obj', type: 'text', maxlength: '600', 'aria-label': 'Objetivo' }), brief: h('textarea', { id: 'fc-brief', rows: '4', maxlength: '4000', 'aria-label': 'Briefing' }), sin: h('textarea', { id: 'fc-in', rows: '3', 'aria-label': 'Escopo: dentro (uma linha por item)' }), sout: h('textarea', { id: 'fc-out', rows: '3', 'aria-label': 'Escopo: fora (uma linha por item)' }),
      parent: h('select', { id: 'fc-parent', 'aria-label': 'Posição na Product Tree' }, h('option', { value: '' }, 'Sem posição (aparece como não classificado)'), tree.nodes.filter((n) => ['company', 'family', 'product', 'project'].includes(n.kind)).map((n) => h('option', { value: n.id }, `${n.kind}: ${n.name}`))), repo: h('select', { id: 'fc-repo', 'aria-label': 'Repositório' }, h('option', { value: '' }, 'Nenhum'), repos.map((r) => h('option', { value: r.id }, r.name ?? r.url))) };
    const reqs = h('div', { id: 'fc-reqs' }); const addReq = () => reqs.append(h('div', { class: 'inline req' }, h('label', {}, 'Requisito', h('input', { type: 'text', class: 'rq-t', maxlength: '600' })), h('label', {}, 'Critério de aceite', h('input', { type: 'text', class: 'rq-a', maxlength: '600' })))); addReq();
    const syncTpl = () => { f.tpl.replaceChildren(...tpls.filter((t) => t.kind.includes(f.kind.value)).map((t) => h('option', { value: t.id, ...(t.id === (pre.template ?? 'blank') ? { selected: '' } : {}) }, `${t.name} — ${t.about}`))); }; f.kind.addEventListener('change', syncTpl); syncTpl();
    const lines = (el) => el.value.split('\n').map((x) => x.trim()).filter(Boolean);
    const submit = async () => { await run(async () => {
      const requirements = [...reqs.querySelectorAll('.req')].map((r) => ({ text: r.querySelector('.rq-t').value.trim(), accept: r.querySelector('.rq-a').value.trim() })).filter((r) => r.text);
      const r = await api('POST', '/api/factory/projects', { name: f.name.value, kind: f.kind.value, template: f.tpl.value, objective: f.obj.value, briefing: f.brief.value, requirements, scope: { in: lines(f.sin), out: lines(f.sout) }, nodeParentId: f.parent.value || null, repositoryId: f.repo.value || null });
      flash(`Projeto criado: ${r.files} arquivo(s) no commit inicial.`); go(`${base()}/${r.projectId}`);
    }); };
    return [h('h1', {}, 'Project Factory'), h('p', { class: 'lead' }, 'Cria o projeto no Project Registry, posiciona na Product Tree, registra briefing, requisitos e escopo e semeia o workspace com um modelo versionado, tudo de uma vez ou nada. Os documentos são gerados do que você escreve; não há IA aqui.'),
      h('section', { class: 'panel' }, h('h2', {}, 'Novo projeto'), h('div', { class: 'inline' }, h('label', {}, 'Nome', f.name), h('label', {}, 'Tipo', f.kind), h('label', {}, 'Modelo', f.tpl)), h('label', {}, 'Objetivo', f.obj), h('label', {}, 'Briefing', f.brief), h('h3', {}, 'Requisitos e critérios de aceite'), reqs, h('button', { class: 'btn', id: 'fc-addreq', onclick: addReq }, 'Adicionar requisito'),
        h('div', { class: 'inline' }, h('label', {}, 'Escopo: dentro', f.sin), h('label', {}, 'Escopo: fora', f.sout)), h('div', { class: 'inline' }, h('label', {}, 'Product Tree', f.parent), h('label', {}, 'Repositório', f.repo)),
        h('button', { class: 'btn primary', id: 'fc-go', onclick: submit }, 'Criar projeto')),
      h('p', { class: 'muted' }, 'Etapas que dependem de centrais ainda ausentes (planejamento no Work Center, equipe, arquitetura, infraestrutura, testes, documentação) entram como "pendente" no plano do projeto.')];
  }

  // ======================= Code Workspace =======================
  const LIVE = { root: null, pid: null };
  async function workspace(pid) {
    if (!pid) return wsHome();
    if (LIVE.root?.isConnected && LIVE.pid === pid) return 'KEEP';
    const W = { pid, branch: 'main', files: [], head: null, open: [], active: null, dirty: new Set(), ready: false, queue: [], d: null };
    let d; try { d = await api('GET', `/api/projects/${pid}/detail`); } catch (e) { return [h('h1', {}, 'Code Workspace'), h('p', { class: 'callout bad', role: 'alert' }, e.status === 404 ? 'Projeto não encontrado.' : e.message), h('button', { class: 'btn', onclick: () => R.back() }, 'Voltar')]; }
    W.d = d; const ro = !canW() || d.archived;
    const frame = h('iframe', { id: 'ws-frame', src: '/editor.html', title: 'Editor de código', class: 'ws-frame' });
    const tree = h('div', { id: 'ws-tree', class: 'ws-tree', role: 'tree', 'aria-label': 'Arquivos' }); const tabsEl = h('div', { id: 'ws-tabs', class: 'tabs', role: 'tablist' }); const panel = h('div', { id: 'ws-panel', class: 'ws-panel' }); const ptabs = h('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Painel inferior' });
    const branchSel = h('select', { id: 'ws-branch', 'aria-label': 'Branch' }); const msg = h('input', { id: 'ws-msg', type: 'text', maxlength: '200', placeholder: 'Mensagem do commit', 'aria-label': 'Mensagem do commit' });
    const post = (m) => frame.contentWindow?.postMessage(m, location.origin);
    const send = (m) => (W.ready ? post(m) : W.queue.push(m));
    const onMsg = (ev) => { if (ev.origin !== location.origin || ev.source !== frame.contentWindow) return; const m = ev.data; if (!LIVE.root?.isConnected) return;
      if (m.type === 'ready') { W.ready = true; post({ type: 'theme', dark: (document.documentElement.dataset.theme ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')) === 'dark' }); for (const q of W.queue.splice(0)) post(q); }
      else if (m.type === 'dirty') { if (m.dirty) W.dirty.add(m.path); else W.dirty.delete(m.path); drawTabs(); }
      else if (m.type === 'save') saveAll(); };
    addEventListener('message', onMsg);
    S.dirty = () => LIVE.root?.isConnected && W.dirty.size > 0;
    const loadFiles = async () => { const f = await api('GET', `/api/projects/${pid}/ws/files?branch=${encodeURIComponent(W.branch)}`); W.files = f.files; W.head = f.commit; drawTree(); };
    const loadBranches = async () => { const b = await api('GET', `/api/projects/${pid}/ws/branches`); branchSel.replaceChildren(...b.map((x) => h('option', { value: x.name, ...(x.name === W.branch ? { selected: '' } : {}) }, x.name))); };
    const openFile = async (path) => { await run(async () => { if (!W.open.includes(path)) { const r = await api('GET', `/api/projects/${pid}/ws/file?path=${encodeURIComponent(path)}&branch=${encodeURIComponent(W.branch)}`); if (r.binary) { flash('Arquivo binário: não editável aqui.'); return; } W.open.push(path); send({ type: 'open', path, content: r.content, readOnly: ro }); } else send({ type: 'open', path, content: '', readOnly: ro }); W.active = path; drawTabs(); drawTree(); }); };
    const closeFile = (path) => { if (W.dirty.has(path) && !confirm(`"${path}" tem alterações não salvas. Fechar mesmo assim?`)) return; W.open = W.open.filter((p) => p !== path); W.dirty.delete(path); send({ type: 'close', path }); if (W.active === path) { W.active = W.open.at(-1) ?? null; if (W.active) send({ type: 'open', path: W.active, content: '', readOnly: ro }); } drawTabs(); drawTree(); };
    function drawTabs() { tabsEl.replaceChildren(...W.open.map((p) => h('span', { class: `tab${p === W.active ? ' on' : ''}`, role: 'tab', 'aria-selected': String(p === W.active) }, h('button', { class: 'tabbtn', onclick: () => openFile(p) }, p.split('/').pop(), W.dirty.has(p) ? ' ●' : ''), h('button', { class: 'tabx', 'aria-label': `Fechar ${p}`, onclick: () => closeFile(p) }, '×')))); }
    function drawTree() {
      const dirs = new Map(); for (const f of W.files) { const parts = f.path.split('/'); for (let i = 1; i < parts.length; i++) dirs.set(parts.slice(0, i).join('/'), true); }
      const rows = [...W.files.map((f) => ({ path: f.path, dir: false })), ...[...dirs.keys()].map((p) => ({ path: p, dir: true }))].sort((a, b) => a.path.localeCompare(b.path));
      tree.replaceChildren(...rows.map((r) => { const depth = r.path.split('/').length - 1; const row = h('div', { class: `tn${r.path === W.active ? ' on' : ''}`, role: 'treeitem', tabindex: '0', 'data-path': r.path,
        onclick: () => { if (!r.dir) openFile(r.path); }, onkeydown: (e) => { if (e.key === 'Enter' && !r.dir) openFile(r.path); } }, r.dir ? '▸ ' : '', r.path.split('/').pop()); row.style.paddingLeft = `${8 + depth * 14}px`; return row; })); // CSSOM (a CSP do painel nao aceita atributo style)
      if (!rows.length) tree.append(h('p', { class: 'muted' }, 'Sem arquivos. Crie o primeiro.'));
    }
    const commitOps = async (changes, message, ok) => { await run(async () => { const r = await api('POST', `/api/projects/${pid}/ws/commit`, { branch: W.branch, message, changes, expectedHead: W.head }); await loadFiles(); await drawPanel(); flash(ok ?? `Commit ${r.id.slice(0, 10)} criado.`); return r; }); };
    const saveAll = async () => {
      const dirty = await new Promise((res) => { const id = `d${Date.now()}`; const h2 = (ev) => { if (ev.source === frame.contentWindow && ev.data?.type === 'dirtyList' && ev.data.id === id) { removeEventListener('message', h2); res(ev.data.files); } }; addEventListener('message', h2); post({ type: 'getDirty', id }); });
      if (!dirty.length) { flash('Nada a salvar.'); return; }
      await commitOps(dirty.map((f) => ({ op: 'write', path: f.path, content: f.content })), msg.value.trim() || `alteração em ${dirty.map((f) => f.path.split('/').pop()).join(', ')}`.slice(0, 200)).then(() => { for (const f of dirty) send({ type: 'markSaved', path: f.path, content: f.content }); msg.value = ''; });
    };
    const newFile = async () => { const p = prompt('Caminho do novo arquivo (ex.: src/app.js):'); if (!p) return; await commitOps([{ op: 'write', path: p.trim(), content: '' }], `criar ${p.trim()}`.slice(0, 200), 'Arquivo criado.'); openFile(p.trim()); };
    const renameFile = async () => { if (!W.active) return; const to = prompt('Novo caminho:', W.active); if (!to || to === W.active) return; await commitOps([{ op: 'rename', from: W.active, to: to.trim() }], `renomear ${W.active} → ${to.trim()}`.slice(0, 200), 'Arquivo renomeado.'); closeFile(W.active); openFile(to.trim()); };
    const deleteFile = async () => { if (!W.active || !confirm(`Excluir "${W.active}"? O histórico permite restaurar.`)) return; const p = W.active; W.dirty.delete(p); await commitOps([{ op: 'delete', path: p }], `excluir ${p}`.slice(0, 200), 'Arquivo excluído.'); closeFile(p); };
    const compare = async () => { if (!W.active) return; const r = await api('GET', `/api/projects/${pid}/ws/file?path=${encodeURIComponent(W.active)}&branch=${encodeURIComponent(W.branch)}`).catch(() => null); const dirty = await new Promise((res) => { const id = `c${Date.now()}`; const h2 = (ev) => { if (ev.source === frame.contentWindow && ev.data?.id === id) { removeEventListener('message', h2); res(ev.data.files); } }; addEventListener('message', h2); post({ type: 'getDirty', id }); }); const cur = dirty.find((f) => f.path === W.active); if (!cur) { flash('Sem alterações não salvas neste arquivo.'); return; } post({ type: 'diff', path: W.active, original: r?.content ?? '', modified: cur.content }); flash('Comparando com a versão salva. Abra o arquivo de novo para voltar a editar.'); };
    // painel inferior
    const PANELS = [['term', 'Terminal'], ['tasks', 'Tarefas'], ['hist', 'Versões'], ['links', 'Ambiente e repositórios'], ['chat', 'Conversa']]; let cur = 'term';
    const termOut = h('pre', { id: 'term-out', class: 'term-out', 'aria-live': 'polite', tabindex: '0' }); const termIn = h('input', { id: 'term-in', type: 'text', maxlength: '300', placeholder: 'help', autocomplete: 'off', 'aria-label': 'Comando', ...(ro ? { disabled: '' } : {}) });
    const runCmd = async (cmd) => { if (!cmd.trim()) return; termOut.append(`$ ${cmd}\n`); termOut.scrollTop = termOut.scrollHeight; const r = await run(() => api('POST', `/api/projects/${pid}/ws/term`, { command: cmd, branch: W.branch })); if (r) termOut.append(`${r.output}${r.output.endsWith('\n') ? '' : '\n'}[${r.status} · saída ${r.exitCode} · ${r.durationMs} ms${r.truncated ? ' · truncada' : ''}]\n`); termOut.scrollTop = termOut.scrollHeight; };
    termIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') { const c = termIn.value; termIn.value = ''; runCmd(c); } });
    async function drawPanel() {
      ptabs.replaceChildren(...PANELS.map(([k, l]) => h('button', { class: `tab${k === cur ? ' on' : ''}`, role: 'tab', 'aria-selected': String(k === cur), 'data-ptab': k, onclick: () => { cur = k; drawPanel(); } }, l)));
      if (cur === 'term') { const cmds = await api('GET', `/api/projects/${pid}/ws/commands`).catch(() => []); panel.replaceChildren(h('p', { class: 'muted' }, 'Terminal contido: sem shell, lista fechada de comandos, pasta efêmera somente leitura, Node com permissões restritas, sem segredos no ambiente, tempo e saída limitados. A rede do container é isolada pelo ambiente de deploy.'), h('div', { class: 'inline' }, cmds.map((c) => h('button', { class: 'btn chip', title: c.about, onclick: () => { termIn.value = c.cmd === 'help' || c.cmd === 'ls' || c.cmd === 'tree' || c.cmd === 'test' ? c.cmd : `${c.cmd} `; termIn.focus(); if (['help', 'ls', 'tree', 'test'].includes(c.cmd)) { runCmd(c.cmd); termIn.value = ''; } } }, c.cmd))), termOut, termIn); }
      else if (cur === 'tasks') { const ts = await api('GET', `/api/projects/${pid}/ws/tasks`); const nm = h('input', { id: 'tk-name', type: 'text', maxlength: '40', 'aria-label': 'Nome da tarefa' }); const cm = h('input', { id: 'tk-cmd', type: 'text', maxlength: '300', 'aria-label': 'Comando da tarefa', placeholder: 'node src/index.js' });
        panel.replaceChildren(ts.length ? h('div', { class: 'rows' }, ts.map((t) => h('div', { class: 'row' }, h('span', { class: 'grow' }, t.name, h('small', {}, t.command)), !ro ? h('button', { class: 'btn', onclick: () => { cur = 'term'; drawPanel().then(() => runCmd(`run ${t.name}`)); } }, 'Executar') : null, !ro ? h('button', { class: 'btn danger', onclick: () => run(async () => { await api('POST', `/api/projects/${pid}/ws/tasks/${t.name}/delete`, {}); drawPanel(); }) }, 'Remover') : null))) : h('p', { class: 'muted' }, 'Nenhuma tarefa salva.'),
          !ro ? h('div', { class: 'inline' }, h('label', {}, 'Nome', nm), h('label', {}, 'Comando', cm), h('button', { class: 'btn primary', id: 'tk-save', onclick: () => run(async () => { await api('POST', `/api/projects/${pid}/ws/tasks`, { name: nm.value, command: cm.value }); drawPanel(); }, 'Tarefa salva.') }, 'Salvar tarefa')) : null); }
      else if (cur === 'hist') { const log = await api('GET', `/api/projects/${pid}/ws/log?branch=${encodeURIComponent(W.branch)}&limit=30`); const out = h('pre', { class: 'diff', id: 'ws-diff', 'aria-live': 'polite' }, 'Clique em um commit para ver o que mudou.');
        panel.replaceChildren(h('div', { class: 'rows' }, log.map((c, i) => h('div', { class: 'row', 'data-commit': c.id }, h('button', { class: 'linkbtn grow', onclick: () => run(async () => { if (!c.parent) { out.replaceChildren('Commit inicial.'); return; } out.replaceChildren(...diffNodes(await api('GET', `/api/projects/${pid}/ws/diff?from=${c.parent}&to=${c.id}`))); }) }, c.message, h('small', {}, ` ${c.id.slice(0, 10)} · ${c.kind} · ${WHEN(c.createdAt)}`)), !ro && i > 0 ? h('button', { class: 'btn', onclick: () => { if (confirm('Restaurar cria um novo commit com o estado desta versão. Continuar?')) run(async () => { await api('POST', `/api/projects/${pid}/ws/restore`, { branch: W.branch, commit: c.id }); await loadFiles(); drawPanel(); }, 'Versão restaurada.'); } }, 'Restaurar') : null))), out); }
      else if (cur === 'links') { panel.replaceChildren(h('p', {}, `Ambientes: ${W.d.environments.map((e) => `${ENVN[e.environment]} ${e.placement ? e.placement.version : 'vazio'}`).join(' · ')}`), h('p', {}, `Repositórios vinculados: ${W.d.repositories.map((r) => r.name).join(', ') || 'nenhum'}`), h('div', { class: 'inline' }, h('button', { class: 'btn', onclick: () => go(`${base()}/${pid}/envs`) }, 'Ambientes e releases'), h('button', { class: 'btn', onclick: () => go(`${base()}/${pid}/links`) }, 'Recursos vinculados'), h('button', { class: 'btn', onclick: () => go(`${base()}/${pid}/versions`) }, 'Version Center do projeto'))); }
      else panel.replaceChildren(h('p', { class: 'callout' }, 'Conversas contextuais com a equipe de agentes dependem da camada de IA (OpenRouter pelo backend), que não está ativa neste ambiente. Use o Work Center para abrir um trabalho; nada é simulado aqui.'), h('button', { class: 'btn', onclick: () => go(R.nav.aliases.new ?? R.nav.aliases.work) }, 'Abrir Work Center'));
    }
    const hdr = h('header', { class: 'ws-head' }, h('div', { class: 'ws-title' }, h('strong', {}, d.project.name), h('small', {}, ` ${d.archived ? '· arquivado' : ''}`)), h('label', { class: 'inline' }, 'Branch', branchSel),
      !ro ? h('button', { class: 'btn', id: 'ws-newbranch', onclick: () => { const n = prompt('Nome da nova branch (criada a partir da atual):'); if (n) run(async () => { await api('POST', `/api/projects/${pid}/ws/branches`, { name: n.trim(), from: W.branch }); W.branch = n.trim(); await loadBranches(); await loadFiles(); drawPanel(); }, 'Branch criada.'); } }, 'Nova branch') : null,
      msg, !ro ? h('button', { class: 'btn primary', id: 'ws-save', onclick: saveAll }, 'Salvar (commit)') : null,
      h('button', { class: 'btn', id: 'ws-compare', onclick: compare }, 'Comparar'),
      !ro ? h('button', { class: 'btn', id: 'ws-dist', title: 'Congela o commit como release imutável; não promove', onclick: () => go(`${base()}/${pid}/envs`) }, 'Distribuir') : null,
      h('button', { class: 'btn', id: 'ws-preview', disabled: '', title: 'A prévia em runtime privado exige a release promovida a um ambiente e iniciada pelo proprietário' }, 'Executar prévia'),
      h('button', { class: 'btn', id: 'ws-publish', disabled: '', title: 'Publicação externa não está autorizada neste ambiente' }, 'Publicar'),
      h('button', { class: 'btn', onclick: () => go(`${base()}/${pid}`) }, 'Detalhe do projeto'));
    const fileBar = !ro ? h('div', { class: 'inline' }, h('button', { class: 'btn', id: 'ws-newfile', onclick: newFile }, 'Novo arquivo'), h('button', { class: 'btn', id: 'ws-rename', onclick: renameFile }, 'Renomear'), h('button', { class: 'btn danger', id: 'ws-delete', onclick: deleteFile }, 'Excluir')) : null;
    const root = h('div', { class: 'ws', id: 'ws-root', 'data-project': pid }, hdr, h('div', { class: 'ws-main' }, h('aside', { class: 'ws-side' }, fileBar, tree), h('section', { class: 'ws-center' }, tabsEl, frame)), h('section', { class: 'ws-bottom' }, ptabs, panel));
    branchSel.addEventListener('change', async () => { if (W.dirty.size && !confirm('Há alterações não salvas; trocar de branch fecha os arquivos abertos. Continuar?')) { branchSel.value = W.branch; return; } W.branch = branchSel.value; for (const p of [...W.open]) { send({ type: 'close', path: p }); } W.open = []; W.dirty.clear(); W.active = null; drawTabs(); await loadFiles(); drawPanel(); });
    LIVE.root = root; LIVE.pid = pid; queueMicrotask(async () => { await run(async () => { await loadBranches(); await loadFiles(); await drawPanel(); drawTabs(); if (S.wsOpen) { const p = S.wsOpen; S.wsOpen = null; if (W.files.some((f) => f.path === p)) openFile(p); } }); });
    return root;
  }
  async function wsHome() {
    LIVE.root = null; const projects = (await api('GET', '/api/projects')).filter((x) => x.kind === 'project' || x.kind === 'module');
    const card = (t, about, onclick, state, cause) => h('div', { class: 'panel action', 'data-action': t }, h('h3', {}, t), h('p', { class: 'muted' }, about), state ? h('p', {}, led('bad', 'Indisponível'), ' ', cause) : h('button', { class: 'btn primary', onclick }, 'Abrir'));
    const pick = h('select', { id: 'ws-pick', 'aria-label': 'Projeto' }, projects.map((p) => h('option', { value: p.id }, p.name)));
    return [h('h1', {}, 'Code Workspace'), h('p', { class: 'lead' }, 'Estação de desenvolvimento: arquivos versionados, editor, terminal contido, tarefas e ligação com ambientes e repositórios.'),
      h('div', { class: 'cards' }, card('Criar aplicação', 'Project Factory com modelo versionado.', () => { S.facPre = { template: 'node-api' }; go(facBase()); }), card('Importar projeto', 'Arquivos, pasta, GitHub ou Google Drive, com prévia.', () => go(impBase())),
        card('Criar módulo', 'Registra o módulo (Module Studio ainda não existe como central).', () => { S.facPre = { kind: 'module', template: 'node-lib' }; go(facBase()); }), card('Corrigir código', 'Abre o projeto escolhido abaixo no editor.', () => { if (pick.value) go(`${wsBase()}/${pick.value}`); else flash('Crie ou importe um projeto primeiro.'); }),
        card('Desenvolver API', 'Usa o modelo API Node.js da Project Factory (o API Studio ainda não existe).', () => { S.facPre = { template: 'node-api' }; go(facBase()); }), card('Criar interface', 'Panel Studio e UI/UX Studio', null, true, 'Panel Studio e UI/UX Studio ainda não existem como centrais; o site estático da Project Factory é o ponto de partida.')),
      h('h2', {}, 'Meus projetos'), projects.length ? h('div', { class: 'rows' }, projects.map((p) => h('div', { class: 'row' }, h('span', { class: 'grow' }, p.name, h('small', {}, KIND[p.kind])), h('button', { class: 'btn', onclick: () => go(`${wsBase()}/${p.id}`) }, 'Abrir no workspace'), h('button', { class: 'btn', onclick: () => go(`${base()}/${p.id}`) }, 'Detalhe')))) : h('p', { class: 'muted' }, 'Nenhum projeto ainda.'),
      h('label', { class: 'inline' }, 'Projeto para corrigir código', pick)];
  }
  return { detail, factory, workspace };
}

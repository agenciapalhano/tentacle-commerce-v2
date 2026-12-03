// Telas de navegacao: capacidade (contrato), central, mapa de centrais e ambientes independentes (Sandbox, Testing, Staging).
// Renderizacao somente por nos de texto. Estados de implementacao, interface, teste e homologacao sao SEMPRE exibidos separados.
export function createNavViews({ h, api, S, act, flash, led, time, R, ENVS, promoteFormFor }) {
  const SURF = { ambiente_proprio: 'Ambiente próprio', area_interna: 'Área interna de uma central', editor: 'Editor especializado', motor: 'Motor (opera pela central hospedeira)' };
  const IMPL = { parcial: ['warn', 'Implementação parcial'], ausente: ['bad', 'Implementação ausente'], implementada: ['ok', 'Implementada'] };
  const UI = { existente: ['ok', 'Tela existente (legada, a migrar)'], api_sem_tela: ['warn', 'Só API/motor (sem tela)'], ausente: ['bad', 'Sem tela'] };
  const ENT = (t) => (/backend/i.test(t) ? ['warn', 'só backend'] : /ausente/i.test(t) ? ['bad', 'ausente'] : /pendente/i.test(t) ? ['warn', 'pendente'] : /sem indício/i.test(t) ? ['bad', 'sem indício'] : /visão dentro/i.test(t) ? ['ok', 'visão no painel'] : ['idle', 'não classificado']);
  const to = (path, ctx) => R.navigate(path, ctx ? { ctx } : {});
  const crumbs = (items) => h('nav', { class: 'crumbs', 'aria-label': 'Caminho' }, items.flatMap((it, i) => [i ? h('span', { 'aria-hidden': 'true' }, ' › ') : null,
    it.path ? h('a', { href: it.path, onclick: (e) => { e.preventDefault(); to(it.path); } }, it.label) : h('span', { 'aria-current': 'page' }, it.label)]));
  const topbar = () => null; // Voltar e Inicio contextuais ficam no cabecalho global (app.js), iguais em todas as paginas
  const stateRow = (route) => h('div', { class: 'strip states', 'aria-label': 'Estados separados' },
    h('div', { class: 'gauge' }, h('b', {}, led(...(IMPL[route.implementation] ?? ['idle', route.implementation]))), h('span', {}, 'Implementação (código)')),
    h('div', { class: 'gauge' }, h('b', {}, led(...(UI[route.ui] ?? ['idle', route.ui]))), h('span', {}, 'Cobertura de interface')),
    h('div', { class: 'gauge' }, h('b', {}, led('idle', route.test === 'NOT_TESTED' ? 'Não testado pela navegação' : route.test)), h('span', {}, 'Teste local desta rota')),
    h('div', { class: 'gauge' }, h('b', {}, led('idle', 'Não homologada')), h('span', {}, 'Homologação operacional')));
  const centralOf = (key) => R.nav.centrals.find((c) => c.key === key);

  // ---- capacidade: contrato de navegacao (NAV-ID pai -> controles filhos) ----
  async function cap() {
    const route = S.route; const capId = route.capabilityId; if (!capId) return [h('h1', {}, route.name), topbar(route)];
    const d = await api('GET', `/api/navigation/capabilities/${capId}`); const c = d.route; const central = centralOf(c.central);
    S.capFilter ??= ''; const q = h('input', { id: 'cap-filter', type: 'search', placeholder: 'Filtrar controles', 'aria-label': 'Filtrar entradas', value: S.capFilter });
    q.addEventListener('input', () => { S.capFilter = q.value; R.saveCtx(); draw(); });
    const body = h('div', { id: 'cap-entries' });
    const draw = () => {
      const f = S.capFilter.toLowerCase();
      body.replaceChildren(...d.entries.filter((e) => !f || `${e.label} ${e.acao} ${e.destino}`.toLowerCase().includes(f)).map((e) => {
        const kids = d.controls.filter((k) => k.parent === e.navId); const st = ENT(e.estadoHeuristico);
        const dest = e.destRouteKey ? R.routeByKey(e.destRouteKey) : null;
        return h('article', { class: 'nav-entry', id: e.navId }, h('header', {}, h('h3', {}, e.label), h('span', { class: 'mono' }, e.navId), led(...st)),
          h('dl', { class: 'kv' }, h('dt', {}, 'Ação'), h('dd', {}, e.acao), h('dt', {}, 'Destino especificado'), h('dd', {}, e.destino), h('dt', {}, 'Origem'), h('dd', {}, e.origem)),
          h('p', { class: 'muted' }, `Estado reportado (heurística, não prova): ${e.estadoHeuristico}.`),
          h('div', { class: 'actions' }, dest && dest.allowed ? h('button', { class: 'btn small primary', onclick: () => to(dest.path, { navFrom: e.navId }) }, `Abrir ${dest.name}`) : h('span', { class: 'muted' }, dest ? 'Destino sem permissão para você.' : 'Destino ainda sem tela própria.')),
          kids.length ? h('details', {}, h('summary', {}, `${kids.length} controle(s) detalhado(s)`), h('div', { class: 'rows' }, kids.map((k) => h('div', { class: 'row', id: k.id }, h('span', { class: 'grow' }, `${k.label} → ${k.destino}`, h('small', {}, `${k.efeito}. Retorno: ${k.retorno}.`)), h('span', { class: 'mono' }, k.id), led('idle', 'NOT_TESTED'))))) : null);
      }));
    };
    draw();
    const views = (c.legacyViews ?? []).map((v) => R.pathOf(v)).filter(Boolean);
    return [crumbs([{ label: 'Centrais', path: '/tdc' }, { label: central?.name ?? c.central, path: `/tdc/${c.central}` }, { label: c.name }]), topbar(c),
      h('h1', {}, c.name), h('p', { class: 'lead' }, `${SURF[c.surface] ?? c.surface}. Hospedagem: ${c.host}. ${c.surface === 'motor' ? 'Motor interno: a operação e o monitoramento aparecem na central hospedeira, sem painel redundante.' : ''}`), stateRow(c),
      h('div', { class: 'callout' }, h('b', {}, 'Contrato de navegação, não tela pronta. '), 'Esta página mostra o que foi especificado para a capacidade (entradas e controles do Caderno 18, Anexo R01 e Detalhamento R02) e o estado real. ',
        'Onde a capacidade ainda não tem interface própria, ela aparece como pendência — não como funcionalidade.'),
      views.length ? h('div', { class: 'actions' }, [...new Set(c.legacyViews)].map((v) => h('button', { class: 'btn primary', onclick: () => to(R.pathOf(v)) }, `Abrir tela existente: ${R.routeByKey(`view.${v}`)?.name ?? R.nav.routes.find((r) => r.legacyView === v || r.homeView === v)?.name ?? v}`))) : null,
      c.api.length ? h('details', {}, h('summary', {}, `${c.api.length} rota(s) de API relacionadas (extraídas do código)`), h('pre', { class: 'panel mono' }, c.api.join('\n'))) : h('p', { class: 'muted' }, 'Nenhuma rota de API relacionada no código atual.'),
      h('h2', {}, `Entradas especificadas (${d.entries.length})`), h('div', { class: 'inline' }, h('label', {}, 'Filtro', q)), body];
  }

  // ---- central: lista de capacidades hospedadas ----
  async function central() {
    const route = S.route; const key = route.central; const c = centralOf(key); const caps = R.nav.routes.filter((r) => r.routeKey.startsWith('cap.') && !r.routeKey.endsWith('.spec') && r.central === key);
    return [crumbs([{ label: 'Centrais', path: '/tdc' }, { label: c.name }]), topbar(route), h('h1', {}, c.name), h('p', { class: 'lead' }, `${caps.length} capacidade(s). Cada item abre a própria página; o que ainda não tem tela mostra o contrato especificado e fica marcado como pendência.`),
      h('div', { class: 'cards' }, caps.map((r) => h('a', { class: 'card', href: r.path, onclick: (e) => { e.preventDefault(); to(r.path); } }, h('h3', {}, r.name), h('p', { class: 'muted' }, SURF[r.surface] ?? ''), led(...(UI[r.ui] ?? ['idle', r.ui])), h('span', { class: 'muted small' }, ` ${r.implementation}`))))];
  }
  async function centrals() {
    const cov = R.nav.coverage;
    return [h('h1', {}, 'Mapa das centrais'), topbar(S.route), h('p', { class: 'lead' }, `${cov.capabilities} capacidades, ${cov.entries} entradas canônicas e ${cov.controls} controles detalhados, agrupados em ${R.nav.centrals.length} centrais. Os números não são páginas: são o contrato de navegação.`),
      h('div', { class: 'cards' }, R.nav.centrals.map((c) => { const p = c.key === 'painel' ? '/tdc/painel' : c.key === 'ambientes' ? '/tdc/ambientes' : `/tdc/${c.key}`; return h('a', { class: 'card', href: p, onclick: (e) => { e.preventDefault(); to(p); } }, h('h3', {}, c.name), h('p', { class: 'muted' }, `${c.caps.length} capacidade(s)`)); }))];
  }
  const blocked = () => [h('h1', {}, 'Sem acesso a esta página'), h('p', { class: 'muted' }, 'Seu papel não permite abrir este destino. Nenhuma informação da página foi carregada.'), topbar(S.route)];
  const notfound = () => [h('h1', {}, 'Página não encontrada'), h('p', { class: 'muted' }, `O endereço ${S.path ?? ''} não existe ou foi movido. Você não foi redirecionado para outro projeto.`), h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => R.home() }, 'Ir ao Painel Geral'), h('button', { class: 'btn', onclick: () => to('/tdc') }, 'Ver mapa das centrais'))];

  // ---- ambientes independentes ----
  const RT = { running: ['ok', 'Rodando'], stopped: ['idle', 'Parado'], failed: ['bad', 'Falhou'] };
  const envPage = () => { const k = S.route.routeKey; const m = /^env\.[a-z]+\.([a-z-]+)$/.exec(k); return m ? m[1] : 'visao-geral'; };
  async function pickProject(env) {
    const projects = await api('GET', '/api/projects'); S.envProject = projects.some((p) => p.id === S.envProject) ? S.envProject : projects[0]?.id ?? null;
    const sel = h('select', { id: 'env-proj', 'aria-label': 'Projeto', onchange: (e) => { S.envProject = e.target.value; R.saveCtx(); S.view = 'env'; act(async () => {}); } }, projects.map((p) => h('option', { value: p.id, ...(p.id === S.envProject ? { selected: true } : {}) }, p.name)));
    return { projects, sel, pid: S.envProject };
  }
  async function env() {
    const env = S.route.env; const label = ENVS[env]; const page = envPage(); const base = `/tdc/ambientes/${env}`;
    const head = [crumbs([{ label: 'Ambientes', path: '/tdc/ambientes' }, { label }, ...(page !== 'visao-geral' ? [{ label: S.route.name.split('—')[1]?.trim() ?? page }] : [])]), h('h1', {}, `${label}`), h('p', { class: 'muted' }, `Ambiente ${label}: contexto, menu e histórico próprios.`)];
    const { projects, sel, pid } = await pickProject(env);
    if (!projects.length) return [...head, h('p', { class: 'muted' }, 'Nenhum projeto registrado. Cadastre em Painel Geral › Project Registry para usar este ambiente.'), h('button', { class: 'btn primary', onclick: () => to('/tdc/painel/project-registry') }, 'Abrir Project Registry')];
    const chooser = h('div', { class: 'inline' }, h('label', {}, 'Projeto em foco', sel));
    if (page === 'visao-geral') {
      const envs = await api('GET', '/api/environments'); const mine = envs.find((e) => e.environment === env); const rt = await api('GET', `/api/projects/${pid}/runtime`); const st = rt.find((e) => e.environment === env);
      const extra = env === 'testing' ? await api('GET', `/api/projects/${pid}/tests/matrix`) : null;
      return [...head, chooser, h('div', { class: 'strip' }, h('div', { class: 'gauge' }, h('b', {}, String(mine.items.length)), h('span', {}, 'itens neste ambiente')), h('div', { class: 'gauge' }, h('b', {}, st.placedVersion ?? '—'), h('span', {}, 'versão do projeto em foco')), h('div', { class: 'gauge' }, h('b', {}, led(...RT[st.status])), h('span', {}, 'execução isolada')),
        extra ? h('div', { class: 'gauge' }, h('b', {}, `${extra.summary.testing.pass}/${extra.rows.length}`), h('span', {}, 'casos aprovados nesta versão')) : null),
        h('h2', {}, 'Itens neste ambiente'), mine.items.length ? h('div', { class: 'rows' }, mine.items.map((i) => h('div', { class: 'row' }, h('span', { class: 'grow' }, i.name), h('span', { class: 'mono' }, i.version)))) : h('p', { class: 'muted' }, 'Ambiente vazio. Use Projetos e versões para receber uma versão.'),
        env === 'testing' ? h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => to('/tdc/ambientes/testing/tests') }, 'Casos e matriz de testes')) : null,
        h('p', { class: 'muted' }, env === 'sandbox' ? 'Sandbox: desenvolvimento isolado. Distribuir prepara a promoção a Testing ou Staging, sem alterar o destino até você confirmar.' : env === 'testing' ? 'Testing: cada resultado vale para a versão testada; versão nova torna o resultado desatualizado.' : 'Staging: homologação privada. Promover e reverter exigem confirmação em duas etapas. Isto não é publicação pública (Q50 NO-GO).')];
    }
    if (page === 'projetos') {
      const rels = await api('GET', `/api/projects/${pid}/releases`);
      return [...head, chooser, h('h2', {}, 'Versão do projeto neste ambiente'), h('div', { class: 'rows' }, projects.map((p) => h('div', { class: 'row' }, h('span', { class: 'grow' }, p.name, h('small', {}, p.synthetic ? 'dados sintéticos' : 'dados reais: promoção bloqueada')), h('span', { class: 'state' }, h('span', { class: `led ${p.placements[env] ? 'led-ok' : 'led-idle'}`, 'aria-hidden': 'true' }), p.placements[env] ? p.placements[env].version : 'vazio')))),
        h('h2', {}, env === 'sandbox' ? 'Distribuir' : 'Receber versão'), await promoteFormFor(projects, env, pid), h('h2', {}, 'Releases do projeto em foco'),
        rels.length ? h('div', { class: 'rows' }, rels.map((r) => h('div', { class: 'row' }, h('span', { class: 'grow' }, r.version, h('small', {}, `${r.files} arquivo(s), entrada ${r.entry}`)), h('span', { class: 'mono' }, r.sha256.slice(0, 12))))) : h('p', { class: 'muted' }, 'Sem releases. Crie uma em Execução dos ambientes.'),
        h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => to(R.pathOf('runtime')) }, 'Criar release (Auto Deploy)'))];
    }
    if (page === 'execucao') {
      const rt = (await api('GET', `/api/projects/${pid}/runtime`)).find((e) => e.environment === env);
      const ctl = (a) => act(async () => { await api('POST', `/api/projects/${pid}/runtime/${env}/${a}`, {}, a === 'rollback' ? { 'Idempotency-Key': `ui-${Date.now()}` } : {}); flash(a === 'start' ? 'Ambiente iniciado.' : a === 'stop' ? 'Ambiente parado.' : 'Revertido.'); });
      const logs = S.envLogs?.env === env && S.envLogs.pid === pid ? [h('h2', {}, 'Logs'), h('pre', { class: 'panel mono', id: 'env-logs' }, S.envLogs.lines.join('\n') || '(sem saída ainda)')] : null;
      return [...head, chooser, h('section', { class: 'rack', 'aria-label': `Execução em ${label}` }, h('header', {}, h('h3', {}, 'Runtime'), led(...RT[rt.status])),
        h('dl', { class: 'kv' }, h('dt', {}, 'Versão promovida'), h('dd', {}, rt.placedVersion ?? 'nenhuma'), h('dt', {}, 'Em execução'), h('dd', {}, rt.status === 'running' ? `${rt.version}, porta local ${rt.port}${rt.outdated ? ' (desatualizada)' : ''}` : '—')),
        h('div', { class: 'actions' }, h('button', { class: 'btn primary small', disabled: !rt.placedVersion, onclick: () => ctl('start') }, rt.status === 'running' ? 'Reiniciar' : 'Iniciar'), h('button', { class: 'btn small', disabled: rt.status !== 'running', onclick: () => ctl('stop') }, 'Parar'),
          h('button', { class: 'btn small', onclick: () => ctl('rollback') }, 'Reverter'), h('button', { class: 'btn small quiet', onclick: async () => { try { const r = await api('GET', `/api/projects/${pid}/runtime/${env}/logs`); S.envLogs = { env, pid, lines: r.lines }; S.view = 'env'; act(async () => {}); } catch (e) { flash(e.message); } } }, 'Ver logs'))), logs,
        h('p', { class: 'muted' }, 'Execução local isolada, não hospedagem real. Hospedagem e domínio dependem de servidor e autorização (bloqueados).')];
    }
    // historico: trilha de auditoria filtrada pelo ambiente (somente proprietario)
    if (!S.me.roles.includes('owner')) return [...head, h('p', { class: 'muted' }, 'O histórico de auditoria deste ambiente é visível só ao proprietário da organização.')];
    const log = (await api('GET', '/api/audit')).filter((e) => String(e.resource ?? '').includes(`@${env}`));
    return [...head, h('h2', {}, 'Histórico do ambiente'), log.length ? h('div', { class: 'rows' }, log.map((e) => h('div', { class: 'row' }, h('span', { class: 'mono' }, time(e.at)), led(e.decision === 'allow' ? 'ok' : 'bad', e.action), h('span', { class: 'grow' }, e.resource), h('span', { class: 'muted' }, e.actor)))) : h('p', { class: 'muted' }, 'Nenhum evento registrado neste ambiente.')];
  }

  function envMenu(menuRoot) {
    const e = S.route.env; const base = `/tdc/ambientes/${e}`; const cur = envPage();
    const item = (path, label, on) => h('button', { class: `mi sub${on ? ' on' : ''}`, 'aria-current': on ? 'page' : null, onclick: () => to(path) }, label);
    menuRoot.replaceChildren(h('div', { class: 'group' }, h('div', { class: 'gname' }, `Ambiente ${ENVS[e]}`),
      item(base, 'Visão geral', cur === 'visao-geral' && S.route.path === base), item(`${base}/projetos`, 'Projetos e versões', cur === 'projetos'), item(`${base}/execucao`, 'Execução e logs', cur === 'execucao'), item(`${base}/historico`, 'Histórico', cur === 'historico'),
      item(`${base}/envcfg-${e}`, 'Recursos e configuração', S.route.routeKey === `view.envcfg-${e}`), e === 'testing' ? item('/tdc/ambientes/testing/tests', 'Casos e matriz', S.route.routeKey === 'view.tests') : null),
      h('div', { class: 'group' }, h('div', { class: 'gname' }, 'Outros ambientes'), Object.entries(ENVS).filter(([k]) => k !== e).map(([k, l]) => item(`/tdc/ambientes/${k}`, l, false)),
        h('button', { class: 'mi sub', onclick: () => R.home() }, 'Voltar ao Painel Geral')));
  }
  return { cap, central, centrals, blocked, notfound, env, envMenu };
}

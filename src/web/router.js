// Roteador do painel: rotas reais (History API), links diretos autenticados, voltar contextual, contexto persistido e aliases das visoes legadas.
// O registro vem do servidor (/api/navigation) ja filtrado por permissao; este modulo so resolve e desenha o historico. Nada aqui concede acesso.
export function createRouter({ S, api, onChange, confirmLeave = () => true }) {
  let nav = null; const byPath = new Map(); const byKey = new Map(); let idx = 0;
  const CTX_KEYS = ['testProject', 'rtProject', 'envProject', 'sessionId', 'agent', 'capFilter'];
  const PAGE_KEYS = new Set(['capFilter']); // contexto de uma pagina so: nao vaza para outra pagina
  const ctxStore = {
    read() { try { const d = JSON.parse(sessionStorage.getItem('tdc.ctx') || '{}'); return d.u === S.me?.id ? d.m ?? {} : {}; } catch { return {}; } },
    write(m) { try { sessionStorage.setItem('tdc.ctx', JSON.stringify({ u: S.me?.id, m })); } catch { /* sem armazenamento: o painel segue sem persistir contexto */ } },
    clear() { try { sessionStorage.removeItem('tdc.ctx'); } catch { /* nada */ } },
  };
  const clean = (p) => { const t = String(p ?? '').split(/[?#]/)[0].replace(/\/+$/, ''); return t === '' ? '/' : t; };
  const viewFor = (r, rest) => {
    if (!r) return 'notfound';
    if (!r.allowed) return 'blocked';
    if (rest.length && r.component !== 'env-shell') return r.component.startsWith('legado:') ? r.component.slice(7) : r.component === 'capability-page' ? 'cap' : 'cap';
    const c = r.component;
    if (c.startsWith('legado:')) return c.slice(7);
    return { 'env-shell': 'env', 'capability-page': 'cap', 'central-home': 'central', 'central-index': 'centrals' }[c] ?? 'cap';
  };
  const R = {
    get nav() { return nav; },
    async init() {
      nav = await api('GET', '/api/navigation'); byPath.clear(); byKey.clear();
      for (const r of nav.routes) { byPath.set(r.path, r); byKey.set(r.routeKey, r); }
    },
    ready: () => !!nav,
    match(p) {
      const path = clean(p); const exact = byPath.get(path); if (exact) return { route: exact, rest: [] };
      let best = null; for (const r of nav?.routes ?? []) if (r.detail && path.startsWith(`${r.path}/`) && (!best || r.path.length > best.path.length)) best = r;
      return best ? { route: best, rest: path.slice(best.path.length + 1).split('/') } : null;
    },
    pathOf: (view) => nav?.aliases?.[view] ?? null,
    routeByKey: (k) => byKey.get(k) ?? null,
    capRoute: (capId) => byKey.get(`cap.${String(capId).slice(8)}`) ?? null,
    saveCtx() { if (!S.path) return; const m = ctxStore.read(); m[S.path] = Object.fromEntries(CTX_KEYS.filter((k) => S[k] != null).map((k) => [k, S[k]])); ctxStore.write(m); },
    apply(path, { state = {} } = {}) {
      const m = R.match(path); const p = clean(path);
      S.path = p; S.route = m?.route ?? null; S.rest = m?.rest ?? []; S.view = viewFor(m?.route, m?.rest ?? []);
      for (const k of CTX_KEYS) S[k] = (state.ctx && k in state.ctx) ? state.ctx[k] : (ctxStore.read()[p]?.[k] ?? (PAGE_KEYS.has(k) ? null : S[k] ?? null));
      if (m?.route?.env) S.envKey = m.route.env;
      document.title = `${m?.route?.name ?? 'Tentacle Development Center'} — Tentacle`;
      onChange();
    },
    navigate(path, { replace = false, ctx = {}, from = S.path, force = false } = {}) {
      if (!force && S.dirty?.() && !confirmLeave()) return false;
      R.saveCtx(); Object.assign(S, ctx);
      const p = clean(path);
      const state = { i: replace ? idx : ++idx, from: from ?? null, ctx };
      if (replace) history.replaceState(state, '', p); else if (p !== location.pathname) history.pushState(state, '', p); else history.replaceState(state, '', p);
      R.apply(p, { state }); return true;
    },
    back() { const st = history.state; if (st && st.i > 0 && st.from) { history.back(); return; } R.navigate(S.route?.returnTo ?? '/tdc/painel', { replace: true }); },
    home: () => R.navigate('/tdc/painel'),
    // Inicio contextual: ambiente -> entrada do ambiente; central/estudio -> entrada da central; senao Painel Geral
    entry() { const r = S.route; if (r?.env) return `/tdc/ambientes/${r.env}`; if (r?.central && !['painel', 'ambientes'].includes(r.central)) return `/tdc/${r.central}`; return '/tdc/painel'; },
    listen() {
      addEventListener('popstate', (ev) => { if (!S.token || !nav) return; const st = ev.state ?? {}; idx = st.i ?? 0; R.apply(location.pathname, { state: st }); });
      addEventListener('beforeunload', (ev) => { if (S.token && S.dirty?.()) { ev.preventDefault(); ev.returnValue = ''; } }); // trabalho nao salvo nao some em silencio
    },
    clearCtx: ctxStore.clear,
  };
  return R;
}

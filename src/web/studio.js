// Commerce Studio (construtor de lojas), Biblioteca de temas e catalogo do Integration Center.
// Mesma regra do painel: nada e inserido como HTML; tudo que vem do servidor entra como texto. Previa e editor rodam em paginas isoladas por postMessage.
export function createStudio({ h, api, S, act, flash, go, led, time }) {
  const ST = (S.cs ??= { tab: 'mine', platform: '', q: '', cat: '', themeId: null, buildId: null, route: '/', device: '100%' });
  const PLAT = { tentacle: 'Tentacle Commerce', shopify: 'Shopify', nuvemshop: 'Nuvemshop', 'loja-integrada': 'Loja Integrada', tray: 'Tray', bagy: 'Bagy', woocommerce: 'WooCommerce', magento: 'Magento', prestashop: 'PrestaShop', bigcommerce: 'BigCommerce', cartpanda: 'Cartpanda', vtex: 'VTEX', 'integre-shop': 'Integre Shop', wix: 'Wix Studio', webflow: 'Webflow', framer: 'Framer', 'storefront-next': 'Starter Next.js' };
  const plat = (id) => PLAT[id] ?? id;
  const COMPAT = { compativel: ['ok', 'Compatível'], compativel_mediante_adaptacao: ['run', 'Compatível mediante adaptação'], parcialmente_compativel: ['warn', 'Parcialmente compatível'], dependente_de_autorizacao: ['warn', 'Depende de autorização'], dependente_de_recurso_comercial: ['warn', 'Depende de recurso comercial'], incompativel: ['bad', 'Incompatível'], nao_verificado: ['idle', 'Não verificado'] };
  const compat = (r) => led(...(COMPAT[r] ?? ['idle', r]));
  // devolve o <label>; .value le e grava no <input> interno (o resto do codigo usa o campo como se fosse o proprio input)
  const input = (id, label, attrs = {}) => { const i = h('input', { id, type: 'text', ...attrs }); const l = h('label', {}, label, i); Object.defineProperty(l, 'value', { get: () => i.value, set: (v) => { i.value = v; } }); return l; };
  const tabs = (key, list, after) => h('div', { class: 'actions' }, list.map(([id, l]) => h('button', { class: `btn small${ST[key] === id ? ' primary' : ''}`, onclick: () => { ST[key] = id; after?.(); refresh2(); } }, l)));
  const refresh2 = () => go(S.view);

  // ---- caixa de prévia isolada (iframe de /preview.html, sem scripts) ----
  function previewBox() {
    const f = h('iframe', { class: 'frame', src: '/preview.html', title: 'Prévia da loja' });
    let ready = false; let pending = null;
    const post = (m) => f.contentWindow?.postMessage(m, location.origin);
    const on = (e) => { if (e.source === f.contentWindow && e.origin === location.origin && e.data?.type === 'tdc-preview-ready') { ready = true; if (pending) post(pending); } };
    window.addEventListener('message', on);
    return { el: f, show(msg) { pending = { type: 'tdc-preview', ...msg }; if (ready) post(pending); } };
  }

  // ---- Início: abertura de conversa ----
  const ROUTES = [[/checkout/i, 'cs-checkout'], [/app|compre junto|order bump|cashback|fidelidade/i, 'cs-apps'], [/design|logo|marca|imagem|v[ií]deo|[aá]udio|3d|slide|apresenta|social|prot[oó]tipo|motion/i, 'ds-home'], [/tema|layout|template|modelo/i, 'cs-themes'], [/editor|p[aá]gina|site|visual|banner|se[cç][aã]o/i, 'cs-editor'], [/integra|api|frete|pagamento|erp|marketplace/i, 'cs-integrations'], [/loja|projeto|criar|nova/i, 'cs-projects'], [/produto|pedido|estoque/i, 'commerce']];
  async function csHome() {
    const q = h('input', { id: 'cs-ask', class: 'ask', type: 'text', maxlength: '300', placeholder: 'Descreva o que você vai criar: uma loja de moda, um tema novo, uma página inicial…', 'aria-label': 'O que você vai desenvolver hoje?' });
    const go2 = () => { const hit = ROUTES.find(([re]) => re.test(q.value)); if (!hit) return flash('Não identifiquei o assunto. Escolha uma das opções abaixo.'); if (hit[2]) flash(hit[2]); else go(hit[1]); };
    q.addEventListener('keydown', (e) => { if (e.key === 'Enter') go2(); });
    const card = (view, title, text, ok = true) => h('button', { class: `cs-card${ok ? '' : ' off'}`, disabled: !ok, onclick: () => go(view) }, h('strong', {}, title), h('span', {}, text), ok ? null : h('em', {}, 'Ainda não implementado'));
    return [h('h1', { class: 'cs-title' }, 'O que você vai desenvolver hoje?'),
      h('div', { class: 'cs-ask' }, q, h('button', { class: 'btn primary', onclick: go2 }, 'Começar')),
      h('p', { class: 'muted' }, 'Este campo leva você à ferramenta certa por palavras-chave. A geração por IA depende da chave do provedor, que ainda não foi cadastrada.'),
      h('div', { class: 'cs-cards' },
        card('cs-projects', 'Projetos de loja', 'Criar loja Master ou de cliente, com plano e permissões aplicados no servidor.'),
        card('cs-editor', 'Editor visual', 'Montar páginas arrastando blocos, com versões, SEO, ativação e reversão.'),
        card('cs-themes', 'Biblioteca de temas', 'Temas próprios, referências por plataforma, compatibilidade e conversão com relatório.'),
        card('cs-integrations', 'Biblioteca de integrações', 'Catálogo de plataformas, pagamentos, frete, ERP e marketing, com estado real.'),
        card('commerce', 'Operação da loja (teste)', 'Catálogo, estoque e pedidos com pagamento simulado.'),
        card('cs-checkout', 'Checkout Studio', 'Layouts versionados, cotação em centavos, reserva de estoque, webhook assinado (provedor simulado).'), card('cs-home', 'Product Page Studio', 'Páginas de produto por categoria.', false),
        card('cs-apps', 'Commerce App Store', 'Os 15 aplicativos comerciais com escopos, versões e revogação.'), card('ds-home', 'Design Studio', 'Quinze ambientes de criação sobre um núcleo versionado.'), card('cs-home', 'Mobile Experience Studio', 'Controles específicos do celular.', false))];
  }

  // ---- Projetos de loja ----
  async function csProjects() {
    const stores = await api('GET', '/api/stores');
    const nm = input('cs-st-name', 'Nome do projeto', { maxlength: '80' });
    const kind = h('select', { id: 'cs-st-kind', 'aria-label': 'Tipo' }, h('option', { value: 'master' }, 'Master (sem limite comercial)'), ...['free', 'essential', 'plus', 'business', 'corporate', 'enterprise'].map((p) => h('option', { value: p }, `Loja de lojista, plano ${p[0].toUpperCase()}${p.slice(1)}`)));
    const create = () => act(async () => { const k = kind.value; await api('POST', '/api/stores', k === 'master' ? { name: nm.value, master: true } : { name: nm.value, plan: k }); nm.value = ''; flash('Projeto criado.'); });
    const rows = await Promise.all(stores.map(async (s) => { const e = await api('GET', `/api/stores/${s.id}/entitlements`);
      return h('div', { class: 'row' }, h('span', { class: 'grow' }, s.name, h('small', {}, `${s.master ? 'Master' : `Plano ${s.plan}`}, ${s.products} produtos, limite de produtos: ${e.limits.products}`)),
        h('details', {}, h('summary', {}, 'Permissões'), h('ul', {}, Object.entries(e.capabilities).map(([c, v]) => h('li', {}, `${c}: ${v.allowed ? 'permitido' : `bloqueado (${v.reason === 'PENDING_OWNER_DECISION' ? 'aguarda decisão do proprietário' : 'plano'})`}`)))),
        s.master ? null : h('select', { 'aria-label': `Plano de ${s.name}`, onchange: (ev) => act(async () => { await api('POST', `/api/stores/${s.id}/plan`, { plan: ev.target.value }); flash('Plano alterado.'); }) }, ['free', 'essential', 'plus', 'business', 'corporate', 'enterprise'].map((p) => h('option', { value: p, ...(p === s.plan ? { selected: true } : {}) }, p))),
        h('button', { class: 'btn small', onclick: () => { ST.storeId = s.id; go('cs-editor'); } }, 'Abrir no editor')); }));
    return [h('h1', {}, 'Projetos de loja'), h('p', { class: 'lead' }, 'O Master não é um plano: ele só ignora os limites comerciais. Os planos do lojista são aplicados no servidor, e o que ainda não tem decisão do proprietário fica bloqueado.'),
      h('div', { class: 'inline' }, nm, h('label', {}, 'Tipo', kind), h('button', { class: 'btn primary', onclick: create }, 'Criar projeto')),
      rows.length ? h('div', { class: 'rows' }, rows) : h('p', { class: 'muted' }, 'Nenhum projeto ainda. Crie o primeiro acima.')];
  }

  // ---- Editor visual (GrapesJS isolado) ----
  async function csEditor() {
    const [bl, stores] = await Promise.all([api('GET', '/api/builds'), api('GET', '/api/stores')]);
    const nm = input('cs-b-name', 'Nome da página ou site', { maxlength: '80' });
    const kind = h('select', { id: 'cs-b-kind', 'aria-label': 'Tipo' }, h('option', { value: 'store' }, 'Loja'), h('option', { value: 'site' }, 'Site'));
    const st = h('select', { id: 'cs-b-store', 'aria-label': 'Loja vinculada' }, h('option', { value: '' }, 'Sem loja'), ...stores.map((s) => h('option', { value: s.id, ...(s.id === ST.storeId ? { selected: true } : {}) }, s.name)));
    const mk = () => act(async () => { const r = await api('POST', '/api/builds', { kind: kind.value, name: nm.value, storeId: st.value || null }); ST.buildId = r.id; flash('Projeto de página criado.'); });
    const head = [h('h1', {}, 'Editor visual'), h('div', { class: 'inline' }, nm, h('label', {}, 'Tipo', kind), h('label', {}, 'Loja', st), h('button', { class: 'btn primary', onclick: mk }, 'Criar')),
      bl.items.length ? h('div', { class: 'actions' }, bl.items.map((b) => h('button', { class: `btn small${ST.buildId === b.id ? ' primary' : ''}`, onclick: () => { ST.buildId = b.id; refresh2(); } }, `${b.name} (${b.kind === 'store' ? 'loja' : 'site'})`))) : h('p', { class: 'muted' }, 'Crie o primeiro projeto de página para abrir o editor.')];
    const cur = bl.items.find((b) => b.id === ST.buildId); if (!cur) return head;
    const state = await api('GET', `/api/builds/${cur.id}`);
    const frame = h('iframe', { class: 'frame editor', src: '/builder.html', title: 'Editor visual' });
    const list = h('div', { class: 'rows' });
    const paint = (s) => list.replaceChildren(...(s.versions.length ? s.versions.map((v) => h('div', { class: 'row' }, h('span', { class: 'grow' }, `Versão ${v.version}: ${v.name}`, h('small', {}, time(v.createdAt))), led(v.version === s.active ? 'ok' : 'idle', v.version === s.active ? 'Ativa' : 'Salva'),
      h('button', { class: 'btn small', onclick: () => load(v.version) }, 'Abrir'), v.version === s.active ? null : h('button', { class: 'btn primary small', onclick: () => act2(async () => paint(await api('POST', `/api/builds/${cur.id}/activate`, { version: v.version }))) }, 'Ativar'))) : [h('p', { class: 'muted' }, 'Nenhuma versão salva. Monte a página e clique em Salvar versão.')]));
    const act2 = async (fn) => { try { flash(''); await fn(); } catch (e) { flash(e.message); } };
    let ready = false; let pend = null; const send = (m) => frame.contentWindow?.postMessage(m, location.origin);
    const load = (v) => act2(async () => { const d = await api('GET', `/api/builds/${cur.id}/versions/${v}`); pend = { type: 'tdc-builder-load', title: cur.name, html: d.html, css: d.css, seo: d.seo }; if (ready) send(pend); });
    const mode = h('select', { id: 'cs-mode', 'aria-label': 'Modo de edição' }, h('option', { value: 'visual' }, 'Edição visual'), h('option', { value: 'code' }, 'Edição de código (depende do plano)'));
    const onMsg = (e) => {
      if (e.source !== frame.contentWindow || e.origin !== location.origin) return;
      if (e.data?.type === 'tdc-builder-ready') { ready = true; if (state.active ?? state.versions[0]?.version) load(state.active ?? state.versions[0].version); else send({ type: 'tdc-builder-load', title: cur.name, html: '', css: '', seo: {} }); }
      if (e.data?.type === 'tdc-builder-save') act2(async () => { const r = await api('POST', `/api/builds/${cur.id}/versions`, { name: `Versão ${state.versions.length + 1}`, html: String(e.data.html ?? ''), css: String(e.data.css ?? ''), seo: e.data.seo ?? {}, mode: mode.value }); flash(`Versão ${r.version} salva.${r.sanitized ? ' O servidor removeu conteúdo não permitido.' : ''}${r.seo.ok ? '' : ` SEO: ${r.seo.issues.filter((i) => i.level === 'erro').map((i) => i.msg).join(' ')}`}`); paint(await api('GET', `/api/builds/${cur.id}`)); });
    };
    if (ST.onMsg) window.removeEventListener('message', ST.onMsg); ST.onMsg = onMsg; window.addEventListener('message', onMsg);
    paint(state);
    return [...head, h('div', { class: 'inline' }, h('label', {}, 'Modo', mode), h('button', { class: 'btn small', disabled: !state.previous, onclick: () => act2(async () => paint(await api('POST', `/api/builds/${cur.id}/rollback`, {}))) }, 'Reverter para a versão anterior')),
      h('p', { class: 'muted' }, 'Salvar cria uma versão. Ativar e reverter pedem confirmação em duas etapas. O servidor remove scripts e atributos perigosos de tudo que é salvo.'), frame, h('h2', {}, 'Versões'), list];
  }

  // ---- Biblioteca de temas ----
  async function csThemes() {
    const tb = tabs('tab', [['mine', 'Meus temas'], ['refs', 'Referências por plataforma'], ['adapters', 'Compatibilidade das plataformas']]);
    const head = [h('h1', {}, 'Biblioteca de temas'), h('p', { class: 'lead' }, 'Temas próprios, instâncias por cliente e referências de mercado. Aprovação visual e homologação técnica são decisões separadas.'), tb];
    if (ST.tab === 'refs') {
      const [cat, ad] = await Promise.all([api('GET', `/api/studio/catalog?${new URLSearchParams({ ...(ST.platform ? { platform: ST.platform } : {}), ...(ST.q ? { q: ST.q } : {}) })}`), api('GET', '/api/studio/adapters')]);
      const sel = h('select', { id: 'cs-plat', 'aria-label': 'Plataforma', onchange: (e) => { ST.platform = e.target.value; refresh2(); } }, h('option', { value: '' }, 'Todas as plataformas'), ...ad.adapters.map((a) => h('option', { value: a.platform, ...(ST.platform === a.platform ? { selected: true } : {}) }, plat(a.platform))));
      const q = h('input', { id: 'cs-q', type: 'search', 'aria-label': 'Buscar', value: ST.q, placeholder: 'Buscar por nome' }); q.addEventListener('change', () => { ST.q = q.value; refresh2(); });
      return [...head, h('p', { class: 'muted' }, cat.notice), h('div', { class: 'inline' }, h('label', {}, 'Plataforma', sel), h('label', {}, 'Busca', q)),
        h('h2', {}, `Referências (${cat.references.length})`), h('div', { class: 'rows' }, cat.references.map((r) => h('div', { class: 'row' }, h('span', { class: 'grow' }, r.name, h('small', {}, `${r.platforms.map(plat).join(', ')}. ${r.note}`)), led('idle', 'Só referência'), h('a', { class: 'btn small', href: r.url, target: '_blank', rel: 'noopener noreferrer' }, 'Abrir fonte')))),
        h('h2', {}, `Fontes e starters com licença (${cat.externalThemes.length})`), h('div', { class: 'rows' }, cat.externalThemes.map((t) => h('div', { class: 'row' }, h('span', { class: 'grow' }, `${t.name} (classe ${t.class})`, h('small', {}, `${t.license_spdx_or_terms}. ${t.restrictions}`)), led(t.cross_platform === 'bloqueado' ? 'bad' : 'warn', `Exportação: ${t.cross_platform}`)))),
        h('p', { class: 'muted' }, `Reprovados pelo proprietário e fora da biblioteca ativa: ${cat.rejected.map((r) => r.name).join(', ')}.`)];
    }
    if (ST.tab === 'adapters') {
      const ad = await api('GET', '/api/studio/adapters');
      return [...head, h('p', { class: 'muted' }, 'Estados vêm da documentação oficial, não de teste. Só o Tentacle foi testado localmente; “documentado” não significa “testado”.'),
        ad.adapters.map((a) => h('details', { class: 'ad' }, h('summary', {}, `${plat(a.platform)} — ${a.formats.join(', ')}`), h('p', { class: 'muted' }, a.notes), h('div', { class: 'caps' }, Object.entries(a.capabilities).map(([k, v]) => h('span', { class: `cap cap-${v === 'UNKNOWN' ? 'u' : /LOCAL|SANDBOX_T/.test(v) ? 'ok' : /UNSUPPORTED|BLOCKED/.test(v) ? 'no' : 'doc'}`, title: v }, `${k}: ${v}`)))))];
    }
    const [lst, stores] = await Promise.all([api('GET', '/api/studio/themes'), api('GET', '/api/stores')]);
    const nm = input('cs-t-name', 'Nome do tema', { maxlength: '80' }); const seg = input('cs-t-seg', 'Segmento', { maxlength: '60' });
    const mk = () => act(async () => { const r = await api('POST', '/api/studio/themes', { name: nm.value, segment: seg.value }); ST.themeId = r.id; flash('Tema criado a partir do esqueleto técnico (não é proposta visual).'); });
    const out = [...head, h('div', { class: 'inline' }, nm, seg, h('button', { class: 'btn primary', onclick: mk }, 'Criar tema do esqueleto técnico'))];
    out.push(lst.items.length ? h('div', { class: 'rows' }, lst.items.map((t) => h('div', { class: 'row' }, h('span', { class: 'grow' }, t.name, h('small', {}, `${t.kind === 'instance' ? 'Instância de cliente' : 'Tema próprio'}, ${plat(t.platform)}, versão ${t.version}`)), led(t.visualStatus === 'aprovado' ? 'ok' : t.visualStatus === 'reprovado' ? 'bad' : 'idle', `Visual: ${t.visualStatus}`), led(t.techStatus === 'homologado_local' ? 'ok' : 'idle', `Técnico: ${t.techStatus.replace('_', ' ')}`),
      h('button', { class: `btn small${ST.themeId === t.id ? ' primary' : ''}`, onclick: () => { ST.themeId = t.id; refresh2(); } }, 'Abrir')))) : h('p', { class: 'muted' }, 'Nenhum tema ainda. Crie o primeiro acima.'));
    const cur = lst.items.find((t) => t.id === ST.themeId); if (!cur) return out;
    const t = await api('GET', `/api/studio/themes/${cur.id}`); const pb = previewBox(); const box = h('div', { class: 'row' }, pb.el);
    const show = async () => { const r = await api('POST', `/api/studio/themes/${cur.id}/preview`, { route: ST.route }); pb.show({ html: r.html, css: r.css, width: ST.device }); };
    setTimeout(() => show().catch((e) => flash(e.message)), 300);
    const pages = h('select', { id: 'cs-route', 'aria-label': 'Página', onchange: (e) => { ST.route = e.target.value; show().catch((er) => flash(er.message)); } }, t.theme.pages.map((p) => h('option', { value: p.route, ...(p.route === ST.route ? { selected: true } : {}) }, `${p.type} (${p.route})`)));
    const dev = h('div', { class: 'actions' }, [['100%', 'Computador'], ['768px', 'Tablet'], ['375px', 'Celular']].map(([w, l]) => h('button', { class: `btn small${ST.device === w ? ' primary' : ''}`, onclick: () => { ST.device = w; pb.show({ html: null, css: null, width: w }); } }, l)));
    const st = h('select', { id: 'cs-inst-store', 'aria-label': 'Loja do cliente' }, ...stores.map((s) => h('option', { value: s.id }, s.name)));
    const brandName = input('cs-brand', 'Nome da marca do cliente', { maxlength: '60' }); const accent = input('cs-accent', 'Cor de destaque (#rrggbb)', { maxlength: '7', value: '#1f6feb' });
    const cvt = h('select', { id: 'cs-target', 'aria-label': 'Plataforma de destino' }, ['tentacle', 'shopify', 'nuvemshop', 'loja-integrada', 'woocommerce', 'cartpanda', 'magento', 'prestashop', 'bigcommerce'].map((p) => h('option', { value: p }, plat(p))));
    const rep = h('div', { class: 'rows', id: 'cs-report' });
    const convert = async () => { try { const r = await api('POST', `/api/studio/themes/${cur.id}/convert`, { target: cvt.value });
      rep.replaceChildren(h('div', { class: 'row' }, compat(r.compatibility.overall), h('span', { class: 'grow' }, r.statement, h('small', {}, `Formatos do destino: ${r.adapter.formats.join(', ')}. ${r.adapter.notes}`))),
        ...r.compatibility.pages.map((p) => h('div', { class: 'row' }, compat(p.result), h('span', { class: 'grow' }, `Página ${p.route}`, h('small', {}, p.sections.filter((s) => s.result !== 'compativel').map((s) => `${s.type}: ${COMPAT[s.result]?.[1] ?? s.result}`).join('; ') || 'sem perdas apontadas')))),
        r.files ? h('div', { class: 'row' }, h('span', { class: 'grow' }, `Arquivo gerado: ${Object.keys(r.files).join(', ')}`)) : null); } catch (e) { flash(e.message); } };
    out.push(h('h2', {}, t.name), h('div', { class: 'inline' }, h('label', {}, 'Página', pages), dev), box,
      h('div', { class: 'actions' }, h('button', { class: 'btn small', disabled: t.visualStatus === 'aprovado', onclick: () => act(async () => { await api('POST', `/api/studio/themes/${cur.id}/visual`, { status: 'aprovado' }); flash('Aprovação visual registrada (decisão do proprietário).'); }) }, 'Aprovar visual'), h('button', { class: 'btn small', onclick: () => act(async () => { await api('POST', `/api/studio/themes/${cur.id}/visual`, { status: 'reprovado' }); flash('Tema reprovado e mantido no histórico.'); }) }, 'Reprovar visual')),
      h('h2', {}, 'Criar tema para um cliente'), h('p', { class: 'muted' }, 'Cria uma cópia independente com a marca do cliente. O tema original não é alterado.'), h('div', { class: 'inline' }, h('label', {}, 'Loja', st), brandName, accent,
        h('button', { class: 'btn primary', disabled: !stores.length, onclick: () => act(async () => { const r = await api('POST', `/api/studio/themes/${cur.id}/instantiate`, { storeId: st.value, brand: { name: brandName.value || undefined, colors: { accent: accent.value } } }); ST.themeId = r.id; flash('Instância criada.'); }) }, 'Criar instância')),
      h('h2', {}, 'Converter e verificar compatibilidade'), h('div', { class: 'inline' }, h('label', {}, 'Destino', cvt), h('button', { class: 'btn primary', onclick: convert }, 'Gerar relatório')), rep);
    return out;
  }

  // ---- Catálogo de integrações (Integration Center e Commerce Studio usam a mesma tela) ----
  async function csIntegrations() {
    const cat = await api('GET', `/api/integrations/catalog?${new URLSearchParams({ ...(ST.cat ? { category: ST.cat } : {}), ...(ST.q2 ? { q: ST.q2 } : {}) })}`);
    const chips = h('div', { class: 'actions' }, h('button', { class: `btn small${!ST.cat ? ' primary' : ''}`, onclick: () => { ST.cat = ''; refresh2(); } }, 'Todas'), cat.categories.map((c) => h('button', { class: `btn small${ST.cat === c.id ? ' primary' : ''}`, onclick: () => { ST.cat = c.id; refresh2(); } }, c.name)));
    const q = h('input', { id: 'cs-iq', type: 'search', 'aria-label': 'Buscar integração', value: ST.q2 ?? '', placeholder: 'Buscar' }); q.addEventListener('change', () => { ST.q2 = q.value; refresh2(); });
    return [h('h1', {}, 'Biblioteca de integrações'), h('p', { class: 'lead' }, cat.notice), chips, h('div', { class: 'inline' }, h('label', {}, 'Busca', q)),
      h('div', { class: 'cs-cards' }, cat.items.map((p) => h('div', { class: 'cs-card static' }, h('strong', {}, p.name), h('span', {}, p.categoryName), led(p.state === 'configurado' ? 'run' : 'idle', `Estado: ${p.state}`), h('em', {}, 'Conector: não implementado'), h('small', {}, p.note),
        p.registered ? h('span', { class: 'muted' }, 'Registrado no Integration Center') : h('button', { class: 'btn small', onclick: () => act(async () => { await api('POST', `/api/integrations/catalog/${p.id}/register`, {}); flash(`${p.name} registrado. Cadastre a credencial no Cofre; nada é conectado.`); }) }, 'Registrar'))))];
  }
  return { 'cs-home': csHome, 'cs-projects': csProjects, 'cs-editor': csEditor, 'cs-themes': csThemes, 'cs-integrations': csIntegrations };
}

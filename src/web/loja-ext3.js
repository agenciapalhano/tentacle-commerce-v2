// Extensao funcional 3 do painel (Full Commerce V01, conclusao efetiva): widget do Kraken (KRA-01/02/04), previa antes/depois das
// propostas (NUV-015) e editor de checkout (CHK-02). Somente componentes e estilos existentes; sem innerHTML; autorizacao real no servidor.
// O widget nao tem personalizacao estetica: usa as mesmas classes (btn, card, callout, badge) do painel.
export function installExt3({ S, h, api, act, VIEWS, MENU, table, field, money, go, flash }) {
  const $ = (id) => document.getElementById(id);
  const base = () => `/api/stores/${S.storeId}`;
  const badge = (t, cls = '') => h('span', { class: `badge ${cls}` }, t);
  const toKey = (route) => decodeURIComponent(String(route).replace(/^\/loja\//, ''));
  const on = (k) => { for (const g of MENU) for (const i of g.items ?? [g]) if (i.k === k) i.st = 'ok'; };
  on('checkouts');

  // ---------------------------------------------------------------- previa antes/depois (NUV-015)
  const show = (v) => (v == null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));
  const diffView = (preview) => {
    if (preview?.diff && Object.keys(preview.diff).length) return h('div', { class: 'diff' }, table(['Campo', 'Antes', 'Depois'], Object.entries(preview.diff).map(([k, d]) => ({ cells: [k, show(d.before), h('b', {}, show(d.after))] }))));
    return h('pre', { class: 'mono' }, JSON.stringify(preview?.after ?? preview ?? {}, null, 1));
  };

  // ---------------------------------------------------------------- widget do Kraken
  let W = null; let tab = 'home'; let conv = null; let bundle = null;
  const panelBody = () => $('kw-body');
  const callTool = async (tool, input) => {
    const r = await act(() => api('POST', `${base()}/kraken/call`, { tool, input: input ?? {} })); if (!r) return null;
    return r;
  };
  const renderResult = (r, into) => {
    if (r.status === 'proposal') {
      into.append(h('div', { class: 'callout', 'data-kw': 'proposal' }, h('b', {}, `Proposta: ${r.preview?.action ?? r.tool ?? ''}`), diffView(r.preview), h('div', { class: 'row' },
        h('button', { class: 'btn primary', 'data-kw': 'confirm', onclick: async () => { if (await act(() => api('POST', `${base()}/kraken/proposals/${r.proposalId}/confirm`, {}), 'Ação confirmada e executada.')) draw(); } }, 'Confirmar'),
        h('button', { class: 'btn', 'data-kw': 'reject', onclick: async () => { if (await act(() => api('POST', `${base()}/kraken/proposals/${r.proposalId}/reject`, {}), 'Proposta rejeitada.')) draw(); } }, 'Rejeitar'))));
    } else into.append(h('pre', { class: 'mono', 'data-kw': 'result' }, JSON.stringify(r.data ?? r, null, 1).slice(0, 4000)));
  };
  const tabs = { home: 'Início', messages: 'Mensagens', news: 'Notícias', help: 'Ajuda' };
  async function draw() {
    const body = panelBody(); if (!body) return;
    bundle = await api('GET', `${base()}/kraken/widget`);
    const nav = h('div', { class: 'row', role: 'tablist' }, Object.entries(tabs).map(([k, t]) => h('button', { class: `btn${tab === k ? ' primary' : ''}`, role: 'tab', 'aria-selected': String(tab === k), 'data-kw-tab': k, onclick: () => { tab = k; draw().catch((e) => flash(e.message, true)); } }, t)));
    const out = h('div', { id: 'kw-out' }); const content = h('div', { id: 'kw-content' });
    if (tab === 'home') {
      content.append(h('p', { class: 'muted' }, bundle.model.note));
      const g = await api('GET', `${base()}/kraken/guided-setup`);
      content.append(h('h3', {}, `Configuração guiada (${g.progress.done}/${g.progress.total})`), h('ul', { id: 'kw-guide' }, g.items.map((i) => h('li', {}, badge(i.ok ? 'ok' : i.blocked ? 'bloqueado' : 'pendente', i.ok ? 'ok' : i.blocked ? 'bad' : 'warn'), ' ', h('a', { href: i.route, onclick: (e) => { e.preventDefault(); close(); go(toKey(i.route)); } }, i.title), ' — ', h('span', { class: 'muted' }, i.how),
        i.prepare && !i.ok ? h('button', { class: 'btn', 'data-prepare': i.prepare, onclick: () => { tab = 'messages'; S.kwTool = i.prepare; draw(); } }, 'Preparar') : null))), h('p', { class: 'muted' }, g.note));
      content.append(h('h3', {}, 'Atalhos'), h('div', { class: 'row' }, bundle.tabs.home.suggestions.map((s) => h('button', { class: 'btn', 'data-kw-tool': s.tool, onclick: async () => { out.replaceChildren(); const r = await callTool(s.tool, s.input); if (r) { renderResult(r, out); out.append(h('a', { href: s.link, onclick: (e) => { e.preventDefault(); close(); go(toKey(s.link)); } }, 'Abrir tela')); } } }, s.label))));
    } else if (tab === 'messages') {
      const hist = h('div', { id: 'kw-hist' });
      const loadConv = async (id) => { conv = id; const c = await api('GET', `${base()}/kraken/conversations/${id}`); hist.replaceChildren(...c.messages.map((m) => h('p', {}, h('b', {}, m.role === 'user' ? 'Você: ' : m.role === 'assistant' ? 'Kraken: ' : 'Sistema: '), m.content ?? m.text ?? ''))); };
      content.append(h('div', { class: 'row' }, h('div', { class: 'fill' }, h('label', { for: 'kw-conv' }, 'Conversas'), (() => { const s = h('select', { id: 'kw-conv' }, h('option', { value: '' }, 'Nova conversa'), bundle.tabs.messages.conversations.map((c) => h('option', { value: c.id }, c.title))); s.value = conv ?? ''; s.addEventListener('change', () => { if (s.value) loadConv(s.value); else { conv = null; hist.replaceChildren(); } }); return s; })())), hist);
      const q = h('input', { id: 'kw-ask', placeholder: 'Pergunte ou descreva o que precisa' });
      content.append(h('div', { class: 'row' }, h('div', { class: 'fill' }, h('label', { for: 'kw-ask' }, 'Pergunta'), q), h('button', { class: 'btn primary', id: 'kw-send', onclick: async () => {
        if (!q.value.trim()) return; if (!conv) conv = (await api('POST', `${base()}/kraken/conversations`, { title: q.value.slice(0, 40) })).id;
        const r = await act(() => api('POST', `${base()}/kraken/conversations/${conv}/ask`, { message: q.value })); if (!r) return; out.replaceChildren();
        if (r.answered === false) { out.append(h('div', { class: 'callout', id: 'kw-unavail' }, 'Modelo de IA indisponível ou não autorizado — nenhuma resposta foi gerada. Use um atalho abaixo (roteamento por palavras-chave, não IA).'), h('div', { class: 'row' }, (r.suggestedTools ?? []).map((x) => h('button', { class: 'btn', 'data-kw-tool': x.tool, onclick: async () => { const rr = await callTool(x.tool, {}); if (rr) { const o = h('div'); renderResult(rr, o); out.append(o); } } }, x.tool)))); }
        else out.append(h('p', {}, r.reply ?? JSON.stringify(r)));
        q.value = ''; await loadConv(conv); } }, 'Enviar')));
      content.append(h('p', { class: 'muted', id: 'kw-attach' }, `Anexos: ${bundle.attachments.reason}.`));
      if (S.kwTool) { const t = S.kwTool; S.kwTool = null; content.append(h('div', { class: 'callout' }, `Entrada para ${t} (JSON):`, (() => { const ta = h('textarea', { id: 'kw-tool-input', rows: 3, placeholder: '{"title":"Minha loja","description":"…"}' }); const b = h('button', { class: 'btn primary', id: 'kw-tool-go', onclick: async () => { let inp = {}; try { inp = ta.value.trim() ? JSON.parse(ta.value) : {}; } catch { return flash('Entrada JSON inválida.', true); } out.replaceChildren(); const r = await callTool(t, inp); if (r) renderResult(r, out); } }, 'Preparar proposta'); return h('div', {}, ta, b); })())); }
      if (conv) loadConv(conv).catch(() => {});
    } else if (tab === 'news') content.append(h('ul', { id: 'kw-news' }, bundle.tabs.news.map((n) => h('li', {}, h('b', {}, n.title), ' — ', n.text ?? '', ' ', h('a', { href: n.route, onclick: (e) => { e.preventDefault(); close(); go(toKey(n.route)); } }, 'Abrir')))));
    else content.append(h('h3', {}, 'Ajuda'), h('ul', { id: 'kw-docs' }, bundle.tabs.help.docs.map((d) => h('li', {}, h('a', { href: d.route, onclick: (e) => { e.preventDefault(); close(); go(toKey(d.route)); } }, d.title), ' ', badge(d.status)))), h('p', { class: 'muted' }, bundle.tabs.help.humanSupport));
    // propostas pendentes (com antes/depois)
    const pend = (await api('GET', `${base()}/kraken/proposals`)).filter((p) => p.status === 'pending');
    const pbox = h('div', { id: 'kw-pending' }); if (pend.length) { pbox.append(h('h3', {}, 'Propostas aguardando confirmação')); for (const p of pend) renderResult({ status: 'proposal', proposalId: p.id, preview: p.preview, tool: p.tool }, pbox); }
    body.replaceChildren(nav, content, out, pbox, h('h3', {}, 'Status dos serviços'), h('ul', { id: 'kw-services' }, bundle.services.map((s) => h('li', {}, `${s.name}: ${s.status}`))));
  }
  const panel = () => $('kw-panel');
  function open() { panel().hidden = false; $('kw-open').setAttribute('aria-expanded', 'true'); draw().catch((e) => flash(e.message, true)); panel().querySelector('button')?.focus(); }
  function close() { if (!panel()) return; panel().hidden = true; $('kw-open').setAttribute('aria-expanded', 'false'); }
  function mount() {
    if ($('kw-open')) return;
    W = h('div', { id: 'kw-root' }, h('button', { id: 'kw-open', class: 'btn primary', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'kw-panel', onclick: () => (panel().hidden ? open() : close()) }, 'Ajuda Kraken'),
      h('section', { id: 'kw-panel', role: 'dialog', 'aria-label': 'Kraken — assistente da loja', hidden: true }, h('div', { class: 'row' }, h('b', {}, 'Kraken'), h('span', { class: 'grow' }), h('button', { class: 'btn', id: 'kw-close', 'aria-label': 'Fechar', onclick: close }, 'Fechar')), h('div', { id: 'kw-body' })));
    W.hidden = true; document.body.append(W);
    const hb = h('button', { id: 'kw-help', class: 'btn ghost', 'aria-label': 'Abrir ajuda do Kraken', hidden: true, onclick: open }, 'Ajuda'); $('theme-btn').before(hb);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel() && !panel().hidden) { close(); $('kw-open').focus(); } });
  }
  function sync() { mount(); const ok = Boolean(S.token && S.storeId && !S.me?.operator && (S.me?.operator || S.perm.has('store.read'))); W.hidden = !ok; $('kw-help').hidden = !ok; if (!ok) close(); }
  new MutationObserver(sync).observe($('view'), { attributes: true, childList: true }); new MutationObserver(sync).observe($('gate'), { attributes: true }); sync();

  // proposta: previa antes/depois tambem na tela Kraken (NUV-015)
  const kraken0 = VIEWS.kraken;
  VIEWS.kraken = async function kraken(v, item) {
    await kraken0(v, item);
    const pend = (await api('GET', `${base()}/kraken/proposals`)).filter((p) => p.status === 'pending');
    v.append(h('h2', {}, 'Prévia antes/depois'), pend.length ? h('div', { id: 'k-diffs' }, pend.map((p) => h('div', { class: 'card' }, h('b', {}, p.tool), diffView(p.preview)))) : h('p', { class: 'muted' }, 'Nenhuma proposta pendente.'));
  };

  // ---------------------------------------------------------------- editor de checkout (CHK-02)
  const FONTS = ['system', 'serif', 'mono', 'humanist']; const LABEL_M = { onestep: 'Uma etapa (físico)', onepage: 'Página única (físico)', multistep: 'Várias etapas (físico)', digital: 'Digital (sem entrega)', express: 'Expresso', minimal: 'Mínimo', custom: 'Personalizado' };
  VIEWS.checkouts = async function checkouts(v) {
    const st = await api('GET', `${base()}/checkout/layouts`); const reload = () => go('checkouts', true);
    v.append(h('h1', {}, 'Páginas de checkout'), h('p', { class: 'lead' }, 'Versões do checkout da loja: rascunho → aprovada → ativa. Preço, total e frete são sempre calculados pelo servidor; o layout nunca os define.'));
    v.append(st.versions.length ? table(['Versão', 'Modelo', 'Estado', 'Criada', ''], st.versions.map((r) => ({ cells: [`v${r.version}`, LABEL_M[r.data.model] ?? r.data.model, r.version === st.active ? badge('ativa', 'ok') : badge(r.status, r.status === 'approved' ? 'ok' : 'warn'), new Date(r.createdAt).toLocaleString('pt-BR'),
      h('span', { class: 'row' }, h('button', { class: 'btn', 'data-edit': r.version, onclick: () => { S.ckEdit = r.data; reload(); } }, 'Editar como nova'), r.status === 'draft' ? h('button', { class: 'btn', 'data-approve': r.version, onclick: async () => { if (await act(() => api('POST', `${base()}/checkout/layouts/${r.version}/approve`, {}), 'Versão aprovada.')) reload(); } }, 'Aprovar') : null,
        r.status === 'approved' && r.version !== st.active ? h('button', { class: 'btn primary', 'data-activate': r.version, onclick: async () => { if (await act(() => api('POST', `${base()}/checkout/layouts/${r.version}/activate`, {}), 'Versão ativada.')) reload(); } }, 'Ativar') : null)] }))) : h('p', { class: 'muted' }, 'Nenhuma página salva ainda. Use o editor abaixo (Nova página).'));
    if (st.active) v.append(h('div', { class: 'row' }, h('button', { class: 'btn', id: 'ck-rollback', onclick: async () => { if (await act(() => api('POST', `${base()}/checkout/layouts/rollback`, {}), 'Versão anterior restaurada.')) reload(); } }, 'Reverter para a versão anterior')));
    // ---- editor
    const d0 = S.ckEdit ?? st.versions.find((r) => r.version === st.active)?.data ?? { model: 'onestep' }; S.ckEdit = null;
    const F = {}; const inp = (id, label, val, attrs = {}) => { const el = h('input', { id: `ck-${id}`, value: val ?? '', ...attrs }); F[id] = el; return h('div', { class: 'fill' }, h('label', { for: `ck-${id}` }, label), el); };
    const sel = (id, label, opts, val) => { const el = h('select', { id: `ck-${id}` }, opts.map(([a, b]) => h('option', { value: a }, b))); el.value = val; F[id] = el; return h('div', {}, h('label', { for: `ck-${id}` }, label), el); };
    const chk = (id, label, val) => { const el = h('input', { id: `ck-${id}`, type: 'checkbox' }); el.checked = !!val; F[id] = el; return h('label', {}, el, ' ', label); };
    const area = (id, label, val, rows = 3) => { const el = h('textarea', { id: `ck-${id}`, rows, value: val }); F[id] = el; return h('div', { class: 'fill' }, h('label', { for: `ck-${id}` }, label), el); };
    const b = d0.brand ?? {}; const pay = d0.paymentSection ?? {}; const order = pay.methodsOrder ?? st.payMethods;
    const sec = (title, ...kids) => h('details', { open: true, class: 'card' }, h('summary', {}, h('b', {}, title)), h('div', { class: 'row' }, kids));
    const bumpRows = h('div', { id: 'ck-bumps' }); const offerRows = h('div', { id: 'ck-offers' });
    const addRow = (box, max, kind, vals = {}) => { if (box.children.length >= max) return flash(`Máximo de ${max}.`, true); const r = h('div', { class: 'row', 'data-row': kind }, kind === 'offer' ? sel(`${kind}k${box.children.length}`, 'Tipo', [['upsell', 'Upsell'], ['downsell', 'Downsell']], vals.kind ?? 'upsell') : null, h('div', {}, h('label', {}, 'SKU'), h('input', { 'data-f': 'sku', value: vals.sku ?? '' })), h('div', {}, h('label', {}, 'Texto'), h('input', { 'data-f': 'label', value: vals.label ?? '' })), kind === 'bump' ? h('div', {}, h('label', {}, 'Desconto (%)'), h('input', { 'data-f': 'disc', type: 'number', min: 0, max: 100, value: String((vals.discountBps ?? 0) / 100) })) : null, h('button', { class: 'btn', onclick: () => { r.remove(); renderPreview(); } }, 'Remover')); r.addEventListener('input', renderPreview); box.append(r); };
    for (const x of d0.orderBumps ?? []) addRow(bumpRows, 3, 'bump', x); for (const x of d0.postPurchase ?? []) addRow(offerRows, 3, 'offer', x);
    const modelSel = sel('model', 'Modelo', st.models.filter((m) => ['onestep', 'onepage', 'multistep', 'digital'].includes(m) || m === d0.model).map((m) => [m, LABEL_M[m] ?? m]), d0.model ?? 'onestep');
    const orderBox = h('div', { id: 'ck-methods', class: 'row' }, st.payMethods.map((m) => { const lab = h('label', {}, h('input', { type: 'checkbox', 'data-m': m, checked: order.includes(m) }), ` ${m} `); const pos = h('input', { type: 'number', min: 1, max: 3, 'data-pos': m, value: String(Math.max(order.indexOf(m), 0) + 1), 'aria-label': `Posição de ${m}` }); return h('div', {}, lab, pos); }));
    const editor = h('div', { id: 'ck-editor' }, h('h2', {}, 'Editor'),
      sec('Modelo', modelSel),
      sec('Visual e cores', inp('primary', 'Cor principal', b.primary ?? '#1f6f78', { type: 'color' }), inp('background', 'Fundo', b.background ?? '#ffffff', { type: 'color' }), inp('text', 'Texto', b.text ?? '#14203a', { type: 'color' }), sel('font', 'Fonte', FONTS.map((f) => [f, f]), b.font ?? 'system'), inp('logo', 'Logo (https)', b.logoUrl ?? '', { placeholder: 'https://…' }), chk('usebrand', 'Aplicar identidade visual (exige plano)', Object.keys(b).length)),
      sec('Topo e avisos', inp('announcement', 'Aviso no topo', d0.announcement), inp('header', 'Texto do cabeçalho', d0.slots?.header)),
      sec('Entrega e frete', inp('shiptitle', 'Título da seção', d0.shippingSection?.title), inp('shipnote', 'Observação', d0.shippingSection?.note), chk('shipest', 'Mostrar estimativa de prazo', d0.shippingSection?.showEstimate ?? true), h('p', { class: 'muted' }, 'O valor do frete é sempre calculado pelo servidor. Modelo digital não tem esta seção.')),
      sec('Pagamento', h('div', { class: 'fill' }, h('label', {}, 'Métodos e ordem'), orderBox), inp('decline', 'Mensagem de recusa', pay.declineMessage), inp('pixnote', 'Nota do Pix', pay.pixNote), chk('installments', 'Exibir parcelamento', pay.showInstallments ?? true)),
      sec('Botão', inp('btnlabel', 'Texto do botão', d0.button?.label), inp('btncolor', 'Cor do botão', d0.button?.color ?? '#3556e8', { type: 'color' }), chk('usebtncolor', 'Usar cor própria no botão', d0.button?.color)),
      sec('Confiança', area('trust', 'Selos (um por linha, até 6)', (d0.trust ?? []).join('\n'))),
      sec('Rodapé', inp('footer', 'Texto do rodapé', d0.slots?.footer)),
      sec('Pós-pagamento e pop-ups', inp('thanks', 'Mensagem de agradecimento', d0.postPayment?.thankYou), inp('next', 'Próximos passos', d0.postPayment?.nextSteps), h('div', { class: 'fill' }, h('b', {}, 'Ofertas pós-compra (até 3)'), offerRows, h('button', { class: 'btn', id: 'ck-add-offer', onclick: () => addRow(offerRows, 3, 'offer') }, 'Adicionar oferta'))),
      sec('Order bumps (até 3, nunca pré-marcados)', h('div', { class: 'fill' }, bumpRows, h('button', { class: 'btn', id: 'ck-add-bump', onclick: () => addRow(bumpRows, 3, 'bump') }, 'Adicionar bump'))));
    const collect = () => {
      const o = { model: F.model.value, fields: F.model.value === 'digital' ? ['email', 'name', 'payment'] : (d0.fields ?? ['email', 'name', 'cep', 'address', 'payment']) };
      if (F.usebrand.checked) { o.brand = { primary: F.primary.value, background: F.background.value, text: F.text.value, font: F.font.value }; if (F.logo.value.trim()) o.brand.logoUrl = F.logo.value.trim(); }
      o.announcement = F.announcement.value; o.slots = {}; if (F.header.value) o.slots.header = F.header.value; if (F.footer.value) o.slots.footer = F.footer.value;
      if (o.model !== 'digital') o.shippingSection = { title: F.shiptitle.value, note: F.shipnote.value, showEstimate: F.shipest.checked };
      const ms = [...orderBox.querySelectorAll('input[data-m]')].filter((x) => x.checked).map((x) => [x.dataset.m, Number(orderBox.querySelector(`input[data-pos="${x.dataset.m}"]`).value)]).sort((a, c) => a[1] - c[1]).map((x) => x[0]);
      o.paymentSection = { methodsOrder: ms, declineMessage: F.decline.value, pixNote: F.pixnote.value, showInstallments: F.installments.checked };
      o.button = { label: F.btnlabel.value }; if (F.usebtncolor.checked) o.button.color = F.btncolor.value;
      o.trust = F.trust.value.split('\n').map((x) => x.trim()).filter(Boolean); o.postPayment = { thankYou: F.thanks.value, nextSteps: F.next.value };
      o.orderBumps = [...bumpRows.children].map((r, i) => ({ id: `b${i + 1}`, sku: r.querySelector('[data-f=sku]').value, label: r.querySelector('[data-f=label]').value, discountBps: Math.round(Number(r.querySelector('[data-f=disc]').value || 0) * 100) }));
      o.postPurchase = [...offerRows.children].map((r) => ({ kind: r.querySelector('select').value, sku: r.querySelector('[data-f=sku]').value, label: r.querySelector('[data-f=label]').value }));
      return o;
    };
    // ---- previa (desktop/tablet/mobile) montada a partir dos valores atuais; sem HTML do usuario
    let device = 'desktop'; const WIDTH = { desktop: '100%', tablet: '768px', mobile: '375px' };
    const frame = h('div', { id: 'ck-frame', class: 'ck-frame', 'data-device': 'desktop' });
    function renderPreview() {
      const o = collect(); const br = o.brand ?? {}; frame.style.maxWidth = WIDTH[device]; frame.dataset.device = device; frame.dataset.model = o.model; if (br.background) frame.style.background = br.background; else frame.style.background = ''; frame.style.color = br.text ?? '';
      const money0 = money(0).replace(/[\d.,]+/, '0,00');
      frame.replaceChildren(
        o.announcement ? h('p', { 'data-pv': 'announcement' }, o.announcement) : null, o.slots.header ? h('header', { 'data-pv': 'header' }, o.slots.header) : null,
        h('p', { class: 'muted' }, `Modelo: ${LABEL_M[o.model]}`), h('div', {}, o.fields.map((f) => h('div', {}, h('label', {}, f), h('input', { disabled: true, 'aria-label': f })))),
        o.shippingSection ? h('fieldset', { 'data-pv': 'shipping' }, h('legend', {}, o.shippingSection.title || 'Entrega'), h('p', {}, o.shippingSection.note || ''), o.shippingSection.showEstimate ? h('p', { class: 'muted' }, 'Prazo estimado calculado pelo servidor') : null) : h('p', { class: 'muted', 'data-pv': 'noship' }, 'Produto digital: sem entrega.'),
        h('fieldset', { 'data-pv': 'payment' }, h('legend', {}, 'Pagamento'), h('ol', {}, o.paymentSection.methodsOrder.map((m) => h('li', {}, m))), o.paymentSection.pixNote ? h('p', {}, o.paymentSection.pixNote) : null, o.paymentSection.showInstallments ? h('p', { class: 'muted' }, 'Parcelamento conforme regras da loja') : null, o.paymentSection.declineMessage ? h('p', { role: 'note', 'data-pv': 'decline' }, `Se recusado: ${o.paymentSection.declineMessage}`) : null),
        ...o.orderBumps.map((x) => h('label', { 'data-pv': 'bump' }, h('input', { type: 'checkbox', disabled: true }), ` ${x.label}`)),
        h('p', { class: 'muted' }, `Total: calculado pelo servidor (ex.: ${money0})`), (() => { const bt = h('button', { class: 'btn primary', type: 'button', disabled: true, 'data-pv': 'button' }, o.button.label || 'Finalizar compra'); if (o.button.color) { bt.style.background = o.button.color; bt.style.color = '#fff'; } return bt; })(),
        o.trust.length ? h('ul', { 'data-pv': 'trust' }, o.trust.map((t) => h('li', {}, t))) : null, o.slots.footer ? h('footer', { 'data-pv': 'footer' }, o.slots.footer) : null,
        o.postPayment.thankYou ? h('p', { class: 'muted', 'data-pv': 'thanks' }, `Após o pagamento: ${o.postPayment.thankYou}`) : null);
      return o;
    }
    editor.addEventListener('input', renderPreview); editor.addEventListener('change', renderPreview);
    const dev = h('div', { class: 'row', role: 'group', 'aria-label': 'Dispositivo da pré-visualização' }, ['desktop', 'tablet', 'mobile'].map((k) => h('button', { class: 'btn', 'data-device': k, onclick: () => { device = k; renderPreview(); } }, k[0].toUpperCase() + k.slice(1))));
    v.append(editor, h('h2', {}, 'Pré-visualização'), dev, frame, h('div', { class: 'row' }, h('button', { class: 'btn primary', id: 'ck-save', onclick: async () => { const o = renderPreview(); if (await act(() => api('POST', `${base()}/checkout/layouts`, { layout: o }), 'Rascunho salvo (nova versão).')) reload(); } }, 'Salvar rascunho')));
    renderPreview();
    // ---- produtos e links
    const prods = S.perm.has('catalog.read') ? await api('GET', `${base()}/products`) : []; const links = S.perm.has('commerce.read') || true ? await api('GET', `${base()}/checkout/cart-links`).catch(() => []) : [];
    const ps = h('select', { id: 'ck-prod', 'aria-label': 'Produto' }, prods.filter((p) => p.status === 'active').flatMap((p) => p.variants.map((x) => h('option', { value: x.sku }, `${x.sku} — ${p.title}`)))); const qty = h('input', { id: 'ck-qty', type: 'number', min: 1, max: 99, value: '1', 'aria-label': 'Quantidade' }); const out = h('div', { id: 'ck-link-out' });
    v.append(h('h2', {}, 'Produtos e links'), h('p', { class: 'muted' }, 'Gera um link que abre o carrinho com o produto; o preço vem sempre do catálogo.'), h('div', { class: 'row' }, h('div', {}, h('label', { for: 'ck-prod' }, 'Produto'), ps), h('div', {}, h('label', { for: 'ck-qty' }, 'Qtd'), qty),
      h('button', { class: 'btn primary', id: 'ck-link', onclick: async () => { const r = await act(() => api('POST', `${base()}/checkout/cart-links`, { items: [{ sku: ps.value, qty: Number(qty.value) }] }), 'Link gerado.'); if (r) { out.replaceChildren(h('p', {}, h('code', { id: 'ck-link-url' }, `${location.origin}${r.url}`))); } } }, 'Gerar link')), out);
    v.append(links.length ? table(['Código', 'Itens', 'Acessos', 'Criado'], links.map((l) => ({ cells: [l.code, (typeof l.items === 'string' ? JSON.parse(l.items) : l.items).map((i) => `${i.sku}×${i.qty}`).join(', '), l.hits, new Date(l.createdAt).toLocaleString('pt-BR')] }))) : h('p', { class: 'muted' }, 'Nenhum link gerado.'));
  };

  // ---------------------------------------------------------------- Suporte: pagamentos (PG-02), credenciais (PG-06), acesso (ACC-02)
  const pay = MENU.find((g) => g.items?.some((i) => i.k === 'payments'));
  if (pay && !pay.items.some((i) => i.k === 'support')) pay.items.push({ k: 'support', t: 'Suporte e segurança', perm: 'payments.read', st: 'ok', ids: ['PG-02', 'PG-06', 'ACC-02'] });
  VIEWS.support = async function support(v) {
    const reload = () => go('support', true);
    v.append(h('h1', {}, 'Suporte e segurança'), h('p', { class: 'lead' }, 'Transações recusadas ou em análise, credenciais mascaradas e recuperação de acesso. Nenhum segredo, número de cartão ou dado bruto do provedor é exibido.'));
    // PG-02
    const tx = await api('GET', `${base()}/support/transactions?limit=50`); const det = h('div', { id: 'sp-detail' });
    v.append(h('h2', {}, 'Transações'), tx.items.length ? table(['Pedido/sessão', 'Método', 'Valor', 'Situação', 'Tentativas', ''], tx.items.map((t) => ({ cells: [t.sessionId, t.method, money(t.amountCents), badge(t.reason, t.kind === 'approved' ? 'ok' : t.kind === 'declined' ? 'bad' : 'warn'), t.attemptsInSession,
      h('button', { class: 'btn', 'data-tx': t.id, onclick: async () => { const d = await api('GET', `${base()}/support/transactions/${t.id}`); det.replaceChildren(h('div', { class: 'card' }, h('b', {}, d.reason), h('p', {}, d.explanation), h('p', {}, h('b', {}, 'Orientação: '), d.merchantGuidance || '—'), h('p', {}, h('b', {}, 'Mensagem ao cliente: '), d.customerMessage || '—'),
        table(['#', 'Método', 'Situação', 'Quando'], d.retryHistory.map((x) => ({ cells: [x.n, x.method, x.reason, new Date(x.createdAt).toLocaleString('pt-BR')] }))), h('p', { class: 'muted' }, d.privacy))); } }, 'Ver histórico')] }))) : h('p', { class: 'muted' }, 'Nenhuma transação.'), det);
    const dm = h('input', { id: 'sp-decline', value: tx.messages.declineMessage, maxlength: 160 }); const rm = h('input', { id: 'sp-review', value: tx.messages.reviewMessage, maxlength: 160 });
    v.append(h('h2', {}, 'Mensagens ao cliente'), h('div', { class: 'row' }, h('div', { class: 'fill' }, h('label', { for: 'sp-decline' }, 'Pagamento recusado'), dm), h('div', { class: 'fill' }, h('label', { for: 'sp-review' }, 'Pagamento em análise'), rm), h('button', { class: 'btn primary', id: 'sp-msg-save', onclick: async () => { if (await act(() => api('PUT', `${base()}/support/pay-messages`, { declineMessage: dm.value, reviewMessage: rm.value }), 'Mensagens salvas.')) reload(); } }, 'Salvar')));
    // PG-06
    const cr = await api('GET', `${base()}/support/credentials`); const nm = h('input', { id: 'sp-cred-name', placeholder: 'ex.: psp.chave' }); const val = h('input', { id: 'sp-cred-val', type: 'password', autocomplete: 'new-password', placeholder: 'deixe vazio para manter o valor atual' }); const cout = h('p', { id: 'sp-cred-out', class: 'muted' });
    v.append(h('h2', {}, 'Credenciais'), h('p', { class: 'muted' }, cr.note), cr.items.length ? table(['Nome', 'Versão', 'Valor', 'Ativa'], cr.items.map((x) => ({ cells: [x.name, x.version, h('code', {}, x.masked), x.active ? 'sim' : 'revogada'] }))) : h('p', { class: 'muted' }, 'Nenhuma credencial no cofre.'),
      h('div', { class: 'row' }, h('div', {}, h('label', { for: 'sp-cred-name' }, 'Nome'), nm), h('div', { class: 'fill' }, h('label', { for: 'sp-cred-val' }, 'Novo valor'), val), h('button', { class: 'btn primary', id: 'sp-cred-save', onclick: async () => { const r = await act(() => api('PUT', `${base()}/support/credentials/${encodeURIComponent(nm.value)}`, { value: val.value }), 'Credencial processada.'); val.value = ''; if (r) { cout.textContent = r.preserved ? `Valor preservado (${r.masked}).` : `Rotacionada para a versão ${r.version} (${r.masked}).`; } } }, 'Salvar / rotacionar')), cout);
    const rt = h('textarea', { id: 'sp-redact-in', rows: 3, placeholder: 'Cole o texto que vai para o suporte' }); const ro = h('pre', { id: 'sp-redact-out', class: 'mono' });
    v.append(h('h3', {}, 'Remover segredos de um texto'), rt, h('button', { class: 'btn', id: 'sp-redact', onclick: async () => { const r = await act(() => api('POST', `${base()}/support/redact`, { text: rt.value })); if (r) ro.textContent = `${r.text}\n\n(${r.redactions} trecho(s) removido(s))`; } }, 'Remover segredos'), ro);
    // ACC-02
    const op = h('input', { id: 'sp-cur', type: 'password', autocomplete: 'current-password' }); const np = h('input', { id: 'sp-new', type: 'password', autocomplete: 'new-password' });
    v.append(h('h2', {}, 'Minha senha'), h('div', { class: 'row' }, h('div', {}, h('label', { for: 'sp-cur' }, 'Senha atual'), op), h('div', {}, h('label', { for: 'sp-new' }, 'Nova senha (mín. 12, letras e números)'), np), h('button', { class: 'btn primary', id: 'sp-pw', onclick: async () => { const r = await act(() => api('POST', '/api/me/password', { current: op.value, next: np.value })); op.value = ''; np.value = ''; if (r) flash(`Senha alterada. Outras sessões encerradas: ${r.otherSessionsRevoked}.`); } }, 'Alterar senha')));
    if (S.perm.has('staff.manage')) {
      const mem = await api('GET', `${base()}/members`); const sel = h('select', { id: 'sp-user', 'aria-label': 'Funcionário' }, mem.map((m) => h('option', { value: m.userId }, m.userId))); const co = h('div', { id: 'sp-rec-out' });
      v.append(h('h2', {}, 'Recuperar acesso de um funcionário'), h('p', { class: 'muted' }, 'Gera um código de uso único (30 min) que você entrega ao funcionário. O envio por e-mail real está bloqueado nesta versão.'), h('div', { class: 'row' }, sel, h('button', { class: 'btn', id: 'sp-rec', onclick: async () => { const r = await act(() => api('POST', `${base()}/support/accounts/${encodeURIComponent(sel.value)}/recovery`, {})); if (r) co.replaceChildren(h('div', { class: 'callout' }, `Código para ${r.userId}: `, h('code', { id: 'sp-rec-code' }, r.code), ` — válido por ${r.expiresInMinutes} minutos; não será exibido de novo.`)); } }, 'Gerar código')), co);
    }
  };
  // tela de entrada: ajuda de login e recuperacao com codigo (publico, sem enumerar usuarios)
  const gate = $('gate'); if (gate && !$('lg-help')) {
    const ui = h('input', { id: 'rc-user', autocomplete: 'username' }); const cd = h('input', { id: 'rc-code', autocomplete: 'one-time-code' }); const pn = h('input', { id: 'rc-new', type: 'password', autocomplete: 'new-password' }); const out = h('div', { id: 'rc-out', class: 'muted' });
    gate.append(h('details', { id: 'lg-help' }, h('summary', {}, 'Problemas de login?'), h('div', { id: 'lg-causes' }), h('h3', {}, 'Recuperar acesso com código'), h('p', { class: 'muted' }, 'Peça o código ao titular da loja.'),
      h('label', { for: 'rc-user' }, 'Usuário'), ui, h('label', { for: 'rc-code' }, 'Código'), cd, h('label', { for: 'rc-new' }, 'Nova senha'), pn,
      h('div', { class: 'row' }, h('button', { class: 'btn', id: 'rc-go', onclick: async () => { try { await api('POST', '/api/public/account/recover', { userId: ui.value, code: cd.value, newPassword: pn.value }); out.textContent = 'Senha redefinida. Entre com a nova senha.'; pn.value = ''; cd.value = ''; } catch (e) { out.textContent = e.status === 401 ? 'Código inválido ou expirado.' : 'Dados inválidos (senha: mínimo 12 caracteres com letras e números).'; } } }, 'Redefinir senha')), out));
    $('lg-help').addEventListener('toggle', async (e) => { if (!e.target.open || $('lg-causes').children.length) return; try { const r = await fetch('/api/public/account/login-help').then((x) => x.json()); $('lg-causes').replaceChildren(h('ul', {}, r.causes.map((c) => h('li', {}, h('b', {}, c.title), ' — ', c.action))), h('p', { class: 'muted' }, r.note)); } catch { /* sem rede */ } });
  }

  // ---------------------------------------------------------------- Migracao: manifesto e relatorio de perdas (NUV-035)
  const mig0 = VIEWS.migration;
  if (mig0) VIEWS.migration = async function migration(v, item) {
    await mig0(v, item);
    const m = await api('GET', `${base()}/migration/manifest`); const lo = h('div', { id: 'mg-loss' });
    v.append(h('h2', {}, 'Manifesto de capacidades e perdas'), h('p', { class: 'muted' }, m.disclaimer),
      h('details', { id: 'mg-manifest' }, h('summary', {}, 'O que o importador carrega e o que não carrega'), table(['Entidade', 'Campos migrados'], Object.entries(m.carried).map(([k, f]) => ({ cells: [k, f.join(', ')] }))), h('ul', {}, m.notCarried.map((x) => h('li', {}, h('b', {}, x.item), ` — ${x.why}`)))),
      h('div', { class: 'row' }, h('button', { class: 'btn', id: 'mg-loss-btn', onclick: async () => { let pkg; try { pkg = JSON.parse(document.getElementById('mg-pkg').value); } catch { return flash('Pacote JSON inválido.', true); } const r = await act(() => api('POST', `${base()}/migration/loss-report`, { package: pkg })); if (!r) return;
        lo.replaceChildren(h('p', {}, r.summary), r.losses.length ? table(['Gravidade', 'Entidade', 'Campo', 'Qtde', 'Efeito'], r.losses.map((l) => ({ cells: [badge(l.severity, l.severity === 'error' ? 'bad' : l.severity === 'warn' ? 'warn' : ''), l.entity, l.field, l.count, l.effect] }))) : null); } }, 'Gerar relatório de perdas')), lo);
  };

  // ---------------------------------------------------------------- Dashboard (NAV-01): indicadores por periodo, adicionados ao painel existente
  const dash0 = VIEWS.dashboard; const PLAB = { today: 'Hoje', yesterday: 'Ontem', week: 'Semana', month: 'Mês', year: 'Ano', all: 'Tudo' };
  VIEWS.dashboard = async function dashboard(v, item) {
    await dash0(v, item);
    if (!S.storeId || !(S.perm.has('orders.read') || S.me?.operator)) return;
    const period = S.dashPeriod ?? 'today'; const d = await api('GET', `${base()}/dashboard?period=${period}`); const reload = () => go('dashboard', true);
    const box = h('section', { id: 'nav-dash' });
    box.append(h('div', { class: 'row', role: 'group', 'aria-label': 'Período' }, d.periods.map((k) => h('button', { class: `btn${k === period ? ' primary' : ''}`, 'data-period': k, 'aria-pressed': String(k === period), onclick: () => { S.dashPeriod = k; reload(); } }, PLAB[k]))));
    box.append(h('div', { class: 'grid' }, [['Vendas totais', money(d.totals.salesCents)], ['Sessões ativas (LIVE)', d.activeSessions], ['Aprovados', d.summary.approved], ['Pendentes', d.summary.pending], ['Ticket médio', money(d.summary.ticketCents)], ['Conversão', d.summary.conversion == null ? '—' : `${d.summary.conversion}%`]].map(([l, n]) => h('div', { class: 'card kpi', 'data-kpi': l }, h('b', {}, n), h('span', {}, l)))),
      h('p', {}, h('a', { href: d.totals.reportLink, id: 'dash-report', onclick: (e) => { e.preventDefault(); go(toKey(d.totals.reportLink)); } }, 'Ver relatório de vendas'), h('span', { class: 'muted' }, ` · ${d.timezone}`)));
    const q = d.quick; box.append(h('h2', {}, 'Ações rápidas'), h('div', { class: 'row' }, [['Pedidos para enviar', q.toShip, 'dash-q-ship'], ['Pix aguardando pagamento', q.pixAwaiting, 'dash-q-pix'], ['Carrinhos abandonados', q.abandoned, 'dash-q-ab']].map(([l, o, id]) => h('button', { class: 'btn', id, onclick: () => go(toKey(o.link)) }, `${l}: ${o.count}`))));
    box.append(h('h2', {}, 'Aprovação por método'), table(['Método', 'Aprovados', 'Finalizados', 'Taxa'], Object.entries(d.approval).map(([m, r]) => ({ cells: [m, r.approved, r.finished, r.rate == null ? '—' : `${r.rate}%`] }))));
    const max = Math.max(1, ...d.hourly.points.map((x) => x.revenueCents)); const bars = h('div', { id: 'dash-hourly', class: 'hourly', role: 'img', 'aria-label': 'Receita por hora' }, d.hourly.points.map((x) => { const b = h('div', { class: 'hbar', title: `${x.hour}h: ${money(x.revenueCents)}`, 'data-hour': x.hour }); b.style.height = `${Math.round((x.revenueCents / max) * 100)}%`; return b; }));
    box.append(h('h2', {}, 'Receita por hora'), bars, h('p', { class: 'muted' }, d.hourly.note));
    box.append(h('h2', {}, 'Pedidos recentes'), d.recent.length ? table(['Pedido', 'Situação', 'Total', 'Quando'], d.recent.map((o) => ({ cells: [o.id, o.status, money(o.totalCents), new Date(o.createdAt).toLocaleString('pt-BR')] }))) : h('p', { class: 'muted' }, 'Nenhum pedido ainda.'));
    let ni = 0; const slide = h('div', { id: 'dash-news-item', 'aria-live': 'polite' }); const draw = () => { const n = d.news[ni]; slide.replaceChildren(h('b', {}, n.title), ' ', h('span', { class: 'muted' }, n.at), ' ', h('a', { href: n.route, onclick: (e) => { e.preventDefault(); go(toKey(n.route)); } }, 'Abrir')); };
    draw(); box.append(h('h2', {}, 'Novidades'), h('div', { class: 'row', id: 'dash-news' }, h('button', { class: 'btn', id: 'dash-news-prev', 'aria-label': 'Anterior', onclick: () => { ni = (ni + d.news.length - 1) % d.news.length; draw(); } }, '‹'), slide, h('button', { class: 'btn', id: 'dash-news-next', 'aria-label': 'Próxima', onclick: () => { ni = (ni + 1) % d.news.length; draw(); } }, '›')));
    v.append(box);
    if (d.guide.show && !S.guideSeen) {
      const dont = h('input', { type: 'checkbox', id: 'dash-guide-dont' });
      const dlg = h('div', { id: 'dash-guide', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Guia inicial', class: 'card' }, h('h2', {}, 'Guia inicial'), h('p', {}, `Configuração da loja: ${d.guide.progress.done}/${d.guide.progress.total} etapas.`), d.guide.next ? h('p', {}, 'Próxima etapa: ', h('a', { href: d.guide.next.route, onclick: (e) => { e.preventDefault(); dlg.remove(); go(toKey(d.guide.next.route)); } }, d.guide.next.title)) : null,
        h('label', {}, dont, ' Não mostrar novamente'), h('div', { class: 'row' }, h('button', { class: 'btn primary', id: 'dash-guide-close', onclick: async () => { S.guideSeen = true; if (dont.checked) await act(() => api('POST', `${base()}/dashboard/guide/dismiss`, {})); dlg.remove(); } }, 'Fechar')));
      v.prepend(dlg);
    }
  };
}

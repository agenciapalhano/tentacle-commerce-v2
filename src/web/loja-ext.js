// Tentacle Commerce — extensao funcional do painel da loja (Full Commerce V01).
// Adiciona, SEM redesenhar o painel, as views: Temas (biblioteca + editor por secoes), Kraken, Clientes, Convide e Ganhe e Migracao de loja.
// Usa somente os componentes existentes (card/row/btn/badge/table). Sem innerHTML, sem estilos inline (CSP). A autorizacao real e do servidor.
export function installExt({ S, h, api, act, VIEWS, MENU, table, field, money, go, flash }) {
  const mark = (k, st = 'ok') => { for (const g of MENU) for (const i of g.items ?? [g]) if (i.k === k) i.st = st; };
  ['themes', 'invite', 'kraken', 'customers'].forEach((k) => mark(k));
  const cfg = MENU.find((g) => g.items?.some((i) => i.k === 'settings'));
  if (cfg && !cfg.items.some((i) => i.k === 'migration')) cfg.items.push({ k: 'migration', t: 'Migração de loja', perm: 'store.configure', st: 'ok', ids: ['MIG-01'] });
  const base = () => `/api/stores/${S.storeId}`;
  const te = () => `${base()}/theme-engine`;
  const E = { tid: null, tpl: 'index', device: 'desktop', open: null, diff: null, prev: null };
  const badge = (t, cls = '') => h('span', { class: `badge ${cls}` }, t);
  const stBadge = (s) => badge(s, s === 'published' || s === 'approved' ? 'ok' : s === 'draft' ? 'warn' : '');
  const reload = () => route2();
  let route2 = () => go(location.pathname.replace(/^\/loja\//, ''), true);

  // ---- editor de configuracoes (formulario gerado a partir do schema da secao) ----
  function control(def, val, set) {
    const id = `f-${def.id}`; const lab = h('label', { for: id }, def.label ?? def.id);
    let inp;
    if (def.type === 'checkbox') { inp = h('input', { id, type: 'checkbox' }); inp.checked = !!val; inp.addEventListener('change', () => set(def.id, inp.checked)); }
    else if (def.type === 'select' || def.type === 'font_picker') { inp = h('select', { id }, (def.type === 'font_picker' ? ['sans', 'serif', 'mono', 'rounded', 'display'] : (def.options ?? [])).map((o) => h('option', { value: o.value ?? o }, o.label ?? o.value ?? o))); inp.value = val ?? def.default ?? ''; inp.addEventListener('change', () => set(def.id, inp.value)); }
    else if (def.type === 'range') { inp = h('input', { id, type: 'number', min: def.min, max: def.max, step: def.step ?? 1, value: val ?? def.default }); inp.addEventListener('change', () => set(def.id, Number(inp.value))); }
    else if (def.type === 'textarea') { inp = h('textarea', { id, rows: 3 }); inp.value = val ?? ''; inp.addEventListener('change', () => set(def.id, inp.value)); }
    else { inp = h('input', { id, value: val ?? '', placeholder: def.type === 'color' ? '#aabbcc' : '' }); inp.addEventListener('change', () => set(def.id, inp.value)); }
    return h('div', { class: 'fill' }, lab, inp);
  }
  const settingsForm = (defs, values, onSave, label = 'Aplicar') => {
    const draft = {}; const box = h('div', { class: 'row' }, defs.map((d) => control(d, values?.[d.id], (k, v) => { draft[k] = v; })));
    return h('div', {}, box, h('div', { class: 'row' }, h('button', { class: 'btn', onclick: () => Object.keys(draft).length ? onSave(draft) : flash('Nada a aplicar.') }, label)));
  };

  async function editor(v) {
    const t = await api('GET', `${te()}/themes/${E.tid}`);
    const ed = await api('GET', `${te()}/themes/${E.tid}/editor?template=${E.tpl}`);
    const done = async (fn, msg) => { const r = await act(fn, msg); if (r !== undefined) reload(); return r; };
    v.append(h('h2', {}, `Editor — ${t.name}`), h('p', { class: 'muted' }, `Versão em edição: v${ed.version} `, stBadge(ed.status), ' · cada alteração fica em rascunho; a loja publicada só muda após salvar, aprovar e publicar.'));
    const sel = h('select', { id: 'ed-tpl', 'aria-label': 'Modelo de página' }, t.templates.map((x) => h('option', { value: x }, x))); sel.value = E.tpl; sel.addEventListener('change', () => { E.tpl = sel.value; reload(); });
    v.append(h('div', { class: 'row' }, h('div', { class: 'fill' }, h('label', { for: 'ed-tpl' }, 'Página'), sel), h('button', { class: 'btn', onclick: () => { E.open = null; E.diff = null; E.prev = null; E.tid = null; reload(); } }, 'Voltar à biblioteca')));

    // secoes (ordenar / remover / editar)
    const ids = ed.order;
    const move = (i, d) => { const o = [...ids]; const j = i + d; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; return done(() => api('PUT', `${te()}/themes/${E.tid}/order`, { template: E.tpl, order: o }), 'Ordem atualizada.'); };
    v.append(h('h3', {}, 'Seções da página'));
    for (const [i, sec] of ed.sections.entries()) {
      const defs = sec.schema.settings;
      const card = h('div', { class: 'card', 'data-section': sec.id }, h('div', { class: 'row' }, h('strong', {}, sec.name ?? sec.type), h('span', { class: 'muted' }, sec.id), h('span', { class: 'grow' }),
        h('button', { class: 'btn', 'aria-label': `Subir ${sec.id}`, disabled: i === 0, onclick: () => move(i, -1) }, '↑'), h('button', { class: 'btn', 'aria-label': `Descer ${sec.id}`, disabled: i === ids.length - 1, onclick: () => move(i, 1) }, '↓'),
        h('button', { class: 'btn danger', onclick: () => done(() => api('DELETE', `${te()}/themes/${E.tid}/sections/${sec.id}?template=${E.tpl}`), 'Seção removida.') }, 'Remover')),
      settingsForm(defs, sec.settings, (vals) => done(() => api('PUT', `${te()}/themes/${E.tid}/sections/${sec.id}`, { template: E.tpl, settings: vals }), 'Seção atualizada.'), 'Aplicar alterações'));
      v.append(card);
    }
    const addSel = h('select', { id: 'ed-add', 'aria-label': 'Tipo de seção' }, ed.addable.map((a) => h('option', { value: a.type }, a.name ?? a.type)));
    v.append(h('div', { class: 'row' }, h('div', { class: 'fill' }, h('label', { for: 'ed-add' }, 'Adicionar seção'), addSel), h('button', { class: 'btn', id: 'ed-add-btn', onclick: () => done(() => api('POST', `${te()}/themes/${E.tid}/sections`, { template: E.tpl, type: addSel.value }), 'Seção adicionada.') }, 'Adicionar')));

    // cabecalho / rodape / anuncio
    v.append(h('h3', {}, 'Cabeçalho, rodapé e anúncio (todas as páginas)'));
    for (const g of ed.groups) v.append(h('div', { class: 'card', 'data-group': g.id }, h('strong', {}, g.name ?? g.id), settingsForm(g.schema.settings, g.settings, (vals) => done(() => api('PUT', `${te()}/themes/${E.tid}/sections/${g.id}`, { settings: vals }), 'Atualizado.'))));

    // configuracoes globais (cores, fontes, imagens)
    v.append(h('h3', {}, 'Configurações globais (cores, fontes, imagens)'), h('div', { class: 'card' }, settingsForm(t.settingsSchema.flatMap((g) => g.settings ?? [g]), t.settings, (vals) => done(() => api('PUT', `${te()}/themes/${E.tid}/settings`, { values: vals }), 'Configurações atualizadas.'))));

    // previa desktop/mobile
    const dev = h('select', { id: 'ed-dev', 'aria-label': 'Dispositivo' }, [['desktop', 'Desktop'], ['mobile', 'Mobile']].map(([a, b]) => h('option', { value: a }, b))); dev.value = E.device; dev.addEventListener('change', () => { E.device = dev.value; });
    v.append(h('h3', {}, 'Pré-visualização'), h('div', { class: 'row' }, h('div', {}, h('label', { for: 'ed-dev' }, 'Dispositivo'), dev),
      h('button', { class: 'btn', id: 'ed-prev', onclick: async () => { const r = await act(() => api('POST', `${te()}/themes/${E.tid}/preview`, { template: E.tpl, device: E.device })); if (r) { E.prev = r; reload(); } } }, 'Gerar prévia')));
    if (E.prev) v.append(h('p', { class: 'muted' }, `Prévia privada, expira em ${E.prev.expiresInSeconds}s, não publicada (${E.prev.device}, v${E.prev.version}).`), h('iframe', { id: 'ed-frame', class: `pv ${E.prev.device}`, src: E.prev.url, title: 'Pré-visualização da loja', sandbox: '', width: E.prev.width, height: 640 }));

    // versoes: salvar / comparar / aprovar / publicar / restaurar
    v.append(h('h3', {}, 'Versões e publicação'));
    const note = h('input', { id: 'ed-note', placeholder: 'Observação da versão (opcional)' });
    v.append(h('div', { class: 'row' }, h('div', { class: 'fill' }, h('label', { for: 'ed-note' }, 'Observação'), note), h('button', { class: 'btn primary', id: 'ed-save', disabled: ed.status !== 'draft', onclick: () => done(() => api('POST', `${te()}/themes/${E.tid}/save`, { note: note.value }), 'Versão salva.') }, 'Salvar versão'),
      h('button', { class: 'btn', id: 'ed-diff', onclick: async () => { E.diff = await act(() => api('GET', `${te()}/themes/${E.tid}/diff`)); reload(); } }, 'Comparar alterações')));
    if (E.diff) v.append(h('div', { class: 'card', id: 'ed-diff-out' }, h('strong', {}, `Diferenças v${E.diff.from} → v${E.diff.to}`), E.diff.changes.length ? h('ul', {}, E.diff.changes.map((c) => h('li', {}, `${c.path} — ${c.change}${c.fields?.length ? ': ' + c.fields.slice(0, 12).map((f) => f.field).join(', ') : ''}`))) : h('p', { class: 'muted' }, 'Sem diferenças.')));
    const conf = h('input', { id: 'ed-conf', type: 'checkbox' });
    v.append(table(['Versão', 'Status', 'Nota', 'Ações'], t.versions.map((x) => ({ cells: [`v${x.version}`, stBadge(x.status), x.note ?? '', h('span', { class: 'row' },
      x.status === 'saved' ? h('button', { class: 'btn', onclick: () => done(() => api('POST', `${te()}/themes/${E.tid}/approve`, { version: x.version }), 'Versão aprovada.') }, 'Aprovar') : null,
      x.status === 'approved' ? h('button', { class: 'btn primary', onclick: () => { if (!conf.checked) return flash('Marque a confirmação de publicação.', true); return done(() => api('POST', `${te()}/themes/${E.tid}/publish`, { version: x.version, confirm: true }), 'Tema publicado nesta loja (pré-produção privada).'); } }, 'Publicar') : null,
      h('button', { class: 'btn', onclick: () => done(() => api('POST', `${te()}/themes/${E.tid}/restore`, { version: x.version }), `Rascunho criado a partir da v${x.version}.`) }, 'Restaurar')) ] }))));
    v.append(h('div', { class: 'row' }, h('label', { for: 'ed-conf' }, conf, ' Confirmo a publicação desta versão aprovada'), h('button', { class: 'btn danger', id: 'ed-rb', onclick: () => { if (!conf.checked) return flash('Marque a confirmação.', true); return done(() => api('POST', `${te()}/rollback`, { confirm: true }), 'Versão anterior restaurada.'); } }, 'Reverter para a versão anterior')));
    v.append(h('p', { class: 'muted' }, 'Quem edita não aprova (separação de funções). Edição de código (CSS/HTML) depende do plano.'));
  }

  VIEWS.themes = async function themes(v) {
    v.append(h('h1', {}, 'Temas'), h('p', { class: 'lead' }, 'Biblioteca própria (4 famílias × 5 variações), motor de templates Liquid-subset e SSR da vitrine privada. Nada é publicado publicamente.'));
    if (E.tid) return editor(v);
    const lib = await api('GET', `${te()}/library`); const inst = await api('GET', `${te()}/themes`);
    v.append(h('h2', {}, 'Meus temas'), inst.themes.length ? table(['Tema', 'Família', 'Versão', 'Estado', ''], inst.themes.map((t) => ({ cells: [t.name, t.family, `v${t.latest}`, t.active ? badge('Ativo', 'ok') : badge('Em preparação', 'warn'), h('span', { class: 'row' }, h('button', { class: 'btn', onclick: () => { E.tid = t.id; E.prev = null; E.diff = null; reload(); } }, 'Editar'),
      t.active ? null : h('button', { class: 'btn danger', onclick: async () => { if (await act(() => api('DELETE', `${te()}/themes/${t.id}`), 'Tema removido.') !== undefined) reload(); } }, 'Remover')) ] }))) : h('p', { class: 'muted' }, `Nenhum tema instalado (limite ${inst.limit}).`));
    v.append(h('h2', {}, `Biblioteca (${lib.count} variações)`), h('p', { class: 'muted' }, lib.note));
    for (const f of lib.families) v.append(h('div', { class: 'card', 'data-family': f.id }, h('strong', {}, f.name), ' ', h('span', { class: 'muted' }, f.blurb ?? ''), h('div', { class: 'row' }, (f.presets ?? []).map((p) => h('button', { class: 'btn', 'data-preset': `${f.id}/${p.id}`, onclick: async () => { const r = await act(() => api('POST', `${te()}/themes`, { family: f.id, preset: p.id }), `${p.name} instalado em preparação.`); if (r) reload(); } }, `Instalar ${p.name}`)))));
  };

  // ---------------------------------------------------------------- Kraken
  const K = { conv: null, msgs: [] };
  VIEWS.kraken = async function kraken(v) {
    const t = await api('GET', `${base()}/kraken/tools`);
    v.append(h('h1', {}, 'Kraken'), h('p', { class: 'lead' }, 'Assistente da loja. Sem modelo de IA autorizado ele permanece indisponível: não há respostas simuladas. As ferramentas abaixo funcionam de forma direta, autorizada e auditada.'));
    const ask = h('input', { id: 'k-ask', placeholder: 'Descreva o que precisa' }); const out = h('div', { id: 'k-out' });
    const send = async () => {
      if (!K.conv) K.conv = (await api('POST', `${base()}/kraken/conversations`, { title: 'Conversa' })).id;
      const r = await act(() => api('POST', `${base()}/kraken/conversations/${K.conv}/ask`, { message: ask.value })); if (!r) return;
      out.replaceChildren(r.answered === false ? h('div', { class: 'callout', id: 'k-unavail' }, 'Modelo de IA indisponível ou não autorizado — nenhuma resposta foi gerada. ', r.suggestedTools?.length ? `Ferramentas relacionadas: ${r.suggestedTools.map((x) => x.tool).join(', ')} (roteamento por palavras-chave, não IA).` : '') : h('p', {}, r.reply ?? JSON.stringify(r)));
    };
    v.append(h('div', { class: 'row' }, h('div', { class: 'fill' }, h('label', { for: 'k-ask' }, 'Mensagem'), ask), h('button', { class: 'btn primary', id: 'k-send', onclick: send }, 'Enviar')), out);
    v.append(h('h2', {}, 'Ferramentas'), table(['Ferramenta', 'Descrição', 'Tipo', ''], t.tools.map((x) => ({ cells: [x.name, x.title, badge(x.kind === 'write' ? 'altera (exige confirmação)' : x.kind === 'blocked' ? 'bloqueada' : 'leitura', x.kind === 'blocked' ? 'bad' : x.kind === 'write' ? 'warn' : 'ok'), x.kind === 'blocked' ? x.reason ?? '' : h('button', { class: 'btn', 'data-tool': x.name, onclick: async () => { const raw = $in.value.trim(); let input = {}; try { input = raw ? JSON.parse(raw) : {}; } catch { return flash('Entrada JSON inválida.', true); } const r = await act(() => api('POST', `${base()}/kraken/call`, { tool: x.name, input })); if (r) { res.textContent = JSON.stringify(r, null, 2); if (r.status === 'proposal') reload(); } } }, 'Executar')] }))));
    const $in = h('textarea', { id: 'k-input', rows: 3, placeholder: '{"campo":"valor"} — entrada da ferramenta (JSON)' }); const res = h('pre', { id: 'k-res', class: 'mono' });
    v.append(h('label', { for: 'k-input' }, 'Entrada da ferramenta'), $in, res);
    const pr = await api('GET', `${base()}/kraken/proposals`);
    v.append(h('h2', {}, 'Propostas aguardando confirmação'), pr.length ? table(['Ferramenta', 'Resumo', 'Status', ''], pr.map((p) => ({ cells: [p.tool, p.preview?.summary ?? JSON.stringify(p.preview), badge(p.status, p.status === 'executed' ? 'ok' : p.status === 'pending' ? 'warn' : ''), p.status === 'pending' ? h('span', { class: 'row' }, h('button', { class: 'btn primary', onclick: async () => { if (await act(() => api('POST', `${base()}/kraken/proposals/${p.id}/confirm`, {}), 'Ação confirmada e executada.')) reload(); } }, 'Confirmar'), h('button', { class: 'btn', onclick: async () => { if (await act(() => api('POST', `${base()}/kraken/proposals/${p.id}/reject`, {}), 'Proposta rejeitada.')) reload(); } }, 'Rejeitar')) : ''] }))) : h('p', { class: 'muted' }, 'Nenhuma proposta.'));
  };

  // ---------------------------------------------------------------- Clientes
  VIEWS.customers = async function customers(v) {
    v.append(h('h1', {}, 'Clientes'), h('p', { class: 'lead' }, 'Busca por nome, e-mail, documento ou telefone. Dados pessoais só para quem tem permissão; consentimento de marketing nunca é presumido.'));
    const q = h('input', { id: 'c-q', placeholder: 'Buscar' }); const box = h('div', { id: 'c-list' });
    const load = async () => { const r = await api('GET', `${base()}/customers?q=${encodeURIComponent(q.value)}&limit=50`); box.replaceChildren(r.items.length ? table(['Nome', 'E-mail', 'Pedidos', 'Total', 'Marketing'], r.items.map((c) => ({ cells: [c.name, c.email, c.orders ?? c.ordersCount ?? 0, money(c.totalCents ?? c.spentCents ?? 0), c.marketingConsent ? badge('consentiu', 'ok') : badge('sem consentimento')] }))) : h('p', { class: 'muted' }, 'Nenhum cliente.'), h('p', { class: 'muted' }, `${r.total} no total`)); };
    v.append(h('div', { class: 'row' }, h('div', { class: 'fill' }, h('label', { for: 'c-q' }, 'Busca'), q), h('button', { class: 'btn', id: 'c-go', onclick: () => load().catch((e) => flash(e.message, true)) }, 'Buscar')), box);
    await load();
    const d = await api('GET', `${base()}/customers/duplicates`);
    v.append(h('h2', {}, 'Possíveis duplicidades'), d.length ? table(['Critério', 'Valor', 'Clientes'], d.map((g) => ({ cells: [g.reason, g.value, g.customers.map((x) => x.email).join(', ')] }))) : h('p', { class: 'muted' }, 'Nenhuma duplicidade detectada.'));
  };

  // ---------------------------------------------------------------- Convide e ganhe
  VIEWS.invite = async function invite(v) {
    const r = await api('GET', `${base()}/referrals`);
    v.append(h('h1', {}, 'Convide e Ganhe'), h('p', { class: 'lead' }, 'Seu código e o acompanhamento das indicações.'));
    v.append(h('div', { class: 'card' }, h('div', {}, 'Seu código: ', h('strong', { id: 'ref-code', class: 'mono' }, r.code)), h('div', {}, 'Link: ', h('span', { class: 'mono' }, r.link))));
    v.append(r.rule?.active ? h('div', { class: 'callout' }, `Regra vigente definida pelo proprietário: bônus ${money(r.rule.bonusCents)}, carência ${r.rule.holdDays} dias.`) : h('div', { class: 'callout', id: 'ref-norule' }, 'Nenhuma regra de bonificação foi definida pelo proprietário: indicações são registradas, mas nenhum bônus é gerado. ' + r.regulation));
    v.append(h('div', { class: 'grid' }, [['Indicados', r.metrics.referred], ['Pendente', money(r.metrics.pendingCents)], ['Liberado', money(r.metrics.releasedCents)], ['Pago', money(r.metrics.paidCents)]].map(([l, n]) => h('div', { class: 'card kpi' }, h('b', {}, n), h('span', {}, l)))));
    const pix = h('input', { id: 'ref-pix', placeholder: 'Chave Pix para repasse manual' });
    v.append(h('div', { class: 'row' }, h('div', { class: 'fill' }, h('label', { for: 'ref-pix' }, `Chave Pix ${r.payoutKey ? `(atual: ${r.payoutKey})` : ''}`), pix), h('button', { class: 'btn', onclick: async () => { if (await act(() => api('PUT', `${base()}/referrals/payout-key`, { pixKey: pix.value }), 'Chave guardada (somente hash).')) reload(); } }, 'Salvar chave')));
    v.append(h('h2', {}, 'Mensagens sugeridas'), h('ul', {}, r.messages.map((m) => h('li', {}, m))), h('h2', {}, 'Indicados'), r.referred.length ? table(['Status', 'Bônus', 'Data'], r.referred.map((x) => ({ cells: [x.status, money(x.bonusCents), x.createdAt] }))) : h('p', { class: 'muted' }, 'Nenhuma indicação ainda.'));
  };

  // ---------------------------------------------------------------- Migracao
  VIEWS.migration = async function migration(v) {
    v.append(h('h1', {}, 'Migração de loja'), h('p', { class: 'lead' }, 'Importa um pacote tentacle-migration/1. Simulação (dry-run) obrigatória antes; a loja de origem nunca é alterada; itens entram como rascunho.'));
    const ta = h('textarea', { id: 'mg-pkg', rows: 8, placeholder: '{"format":"tentacle-migration/1", ...}' }); const out = h('pre', { id: 'mg-out', class: 'mono' });
    const pkg = () => { try { return JSON.parse(ta.value); } catch { flash('JSON inválido.', true); return null; } };
    const conf = h('input', { id: 'mg-conf', type: 'checkbox' });
    v.append(h('label', { for: 'mg-pkg' }, 'Pacote'), ta, h('div', { class: 'row' },
      h('button', { class: 'btn', id: 'mg-dry', onclick: async () => { const p = pkg(); if (!p) return; const r = await act(() => api('POST', `${base()}/migration/dry-run`, { package: p })); if (r) out.textContent = JSON.stringify(r, null, 2); } }, 'Simular (dry-run)'),
      h('label', { for: 'mg-conf' }, conf, ' Confirmo a importação'),
      h('button', { class: 'btn primary', id: 'mg-imp', onclick: async () => { const p = pkg(); if (!p) return; if (!conf.checked) return flash('Marque a confirmação.', true); const r = await act(() => api('POST', `${base()}/migration/import`, { package: p, confirm: true }), 'Importação concluída.'); if (r) { out.textContent = JSON.stringify(r, null, 2); reload(); } } }, 'Importar')), out);
    const runs = await api('GET', `${base()}/migration/runs`);
    v.append(h('h2', {}, 'Importações'), runs.length ? table(['Data', 'Status', 'Resumo', ''], runs.map((r) => ({ cells: [r.createdAt, badge(r.status, r.status === 'imported' ? 'ok' : ''), JSON.stringify(r.summary), r.status === 'imported' ? h('button', { class: 'btn danger', onclick: async () => { if (!conf.checked) return flash('Marque a confirmação.', true); if (await act(() => api('POST', `${base()}/migration/runs/${r.id}/rollback`, { confirm: true }), 'Importação desfeita.')) reload(); } }, 'Desfazer') : ''] }))) : h('p', { class: 'muted' }, 'Nenhuma importação.'));
    const rd = await api('GET', `${base()}/migration/redirects`);
    v.append(h('h2', {}, 'Redirecionamentos 301'), rd.length ? table(['De', 'Para', 'Código'], rd.slice(0, 200).map((x) => ({ cells: [x.from, x.to, x.code] }))) : h('p', { class: 'muted' }, 'Nenhum redirecionamento.'));
  };
}

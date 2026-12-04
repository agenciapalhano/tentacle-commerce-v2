// Extensao 5 do painel (fechamento funcional): estoque avancado, armazenamento, marketplace (temas/apps), vitrines, widgets, prontidao de conectores
// e, no Master, parametros comerciais, demonstracoes autenticadas e revisao do marketplace. Sem innerHTML; autorizacao real no servidor.
export function installExt5({ S, h, api, act, VIEWS, MENU, MASTER, table, money, go }) {
  const badge = (t, cls = '') => h('span', { class: `badge ${cls}` }, t);
  const when = (iso) => (iso ? new Date(iso).toLocaleString('pt-BR') : '—');
  const field = (id, label, attrs = {}) => h('label', {}, label, h('input', { id, 'aria-label': label, ...attrs }));
  MENU.push({ g: 'Operação avançada', items: [
    { k: 'stockpro', t: 'Estoque avançado', st: 'ok', ids: ['Q44'] }, { k: 'storage', t: 'Armazenamento', st: 'ok', ids: ['Q34'] }, { k: 'market', t: 'Temas e aplicativos', st: 'ok', ids: ['Q26', 'Q28'] },
    { k: 'showcases', t: 'Vídeos e stories', st: 'ok', ids: ['LOJ-10'] }, { k: 'widgets', t: 'Widgets', st: 'ok', ids: ['LOJ-11'] }, { k: 'integr', t: 'Prontidão de conectores', st: 'ok', ids: ['Q35'] }] });
  MASTER.push({ k: 'm-comm', t: 'Parâmetros comerciais', st: 'ok', ids: ['Q08'] }, { k: 'm-demos', t: 'Demonstrações', st: 'ok', ids: ['Q10'] }, { k: 'm-market', t: 'Revisão do marketplace', st: 'ok', ids: ['Q26', 'Q28'] });
  const base = () => `/api/stores/${S.storeId}`;

  VIEWS.stockpro = async function stockpro(v) {
    const reload = () => go('stockpro', true); const [loc, ov] = await Promise.all([api('GET', `${base()}/stock/locations`), api('GET', `${base()}/stock/overview`)]);
    v.append(h('h1', {}, 'Estoque avançado'), h('p', { class: 'lead' }, 'Locais, saldo por local, transferências, lotes/validade, fornecedores, reposição e WMS. Limites de locais seguem o plano; o estoque total vendável nunca diverge da soma dos locais.'));
    v.append(h('h2', {}, 'Locais'), table(['Código', 'Nome', 'Tipo', 'Padrão'], loc.locations.map((l) => ({ cells: [l.code, l.name, l.kind, l.isDefault ? 'sim' : '—'] }))));
    const code = field('sp-code', 'Código', { maxlength: '20' }); const name = field('sp-name', 'Nome', { maxlength: '60' });
    v.append(h('div', { class: 'row' }, code, name, h('button', { class: 'btn primary', id: 'sp-add', onclick: async () => { if (await act(() => api('POST', `${base()}/stock/locations`, { code: code.querySelector('input').value, name: name.querySelector('input').value }), 'Local criado.')) reload(); } }, 'Criar local')));
    v.append(h('h2', {}, 'Saldos por SKU'), table(['SKU', 'Total vendável', 'Locais'], ov.items.map((i) => ({ cells: [i.sku, String(i.total ?? i.stock ?? ''), (i.locations ?? []).map((x) => `${x.code}: ${x.qty}`).join(' · ') || '—'] }))));
  };
  VIEWS.storage = async function storage(v) {
    const r = await api('GET', `${base()}/storage`);
    v.append(h('h1', {}, 'Armazenamento'), h('p', { class: 'lead' }, 'Medição efetiva em bytes (ativos, arquivos de código e versões de tema). Ao atingir o limite, novos envios são bloqueados; vendas nunca são bloqueadas e backups não contam na cota.'));
    v.append(h('div', { class: 'card', id: 'st-card' }, h('div', { class: 'row' }, h('b', {}, `${r.usedMb} MB de ${r.limitMb === 'ilimitado' ? 'ilimitado' : `${r.limitMb} MB`}`), badge(`${r.percent ?? 0}%`, r.level ? 'warn' : 'ok'), r.blocksUploads ? badge('envios bloqueados', 'bad') : badge('envios liberados', 'ok'))));
    v.append(table(['Origem', 'Bytes'], [['Ativos', r.assetsBytes], ['Arquivos de código', r.codeBytes], ['Versões de tema', r.themeBytes], ['Total', r.totalBytes]].map(([a, b]) => ({ cells: [a, String(b ?? 0)] }))));
  };
  VIEWS.market = async function market(v) {
    const reload = () => go('market', true); const [cat, inst] = await Promise.all([api('GET', `${base()}/market/catalog`), api('GET', `${base()}/market/installed`)]);
    v.append(h('h1', {}, 'Temas e aplicativos'), h('p', { class: 'lead' }, 'Itens próprios e de terceiros aprovados pela operadora. Preços e comissões só existem após aprovação do proprietário; sem pagamento autenticado a licença paga fica pendente.'));
    v.append(table(['Item', 'Tipo', 'Origem', 'Preço', 'Situação', ''], cat.items.map((l) => ({ cells: [`${l.sponsored ? 'Patrocinado · ' : ''}${l.name} v${l.version}`, l.kind, l.firstParty ? 'Tentacle' : 'Terceiro', l.pricing === 'free' ? 'gratuito' : money(l.authorPriceCents), l.licensed ?? (l.acquirable ? 'disponível' : 'preço pendente do proprietário'),
      l.licensed ? '' : h('button', { class: 'btn', 'data-acquire': l.id, disabled: l.acquirable ? null : 'disabled', onclick: async () => { if (await act(() => api('POST', `${base()}/market/listings/${l.id}/acquire`, {}), 'Licença registrada.')) reload(); } }, 'Adquirir')] }))));
    v.append(h('h2', {}, 'Minhas licenças'), inst.licenses.length ? table(['Licença', 'Situação', 'Valor'], inst.licenses.map((x) => ({ cells: [x.listingId, x.state, money(x.priceCents)] }))) : h('p', { class: 'muted' }, 'Nenhuma licença.'));
  };
  VIEWS.showcases = async function showcases(v) {
    const reload = () => go('showcases', true); const r = await api('GET', `${base()}/showcases`).catch((e) => ({ error: e }));
    v.append(h('h1', {}, 'Vídeos, stories e vitrines interativas'));
    if (r.error) { v.append(h('p', { class: 'muted', id: 'sh-blocked' }, 'Recurso ainda não liberado para este plano (decisão do proprietário pendente).')); return; }
    v.append(table(['Título', 'Tipo', 'Publicado', ''], r.items.map((x) => ({ cells: [x.title, x.kind, x.published ? 'sim' : 'não', h('button', { class: 'btn', onclick: async () => { if (await act(() => api('PUT', `${base()}/showcases/${x.id}`, { published: !x.published }), 'Atualizado.')) reload(); } }, x.published ? 'Despublicar' : 'Publicar')] }))));
    const t = field('sh-title', 'Título', { maxlength: '80' }); const u = field('sh-url', 'URL do vídeo (https: YouTube, Vimeo ou .mp4)');
    v.append(h('div', { class: 'row' }, t, u, h('button', { class: 'btn primary', id: 'sh-add', onclick: async () => { if (await act(() => api('POST', `${base()}/showcases`, { kind: 'video', title: t.querySelector('input').value, spec: { url: u.querySelector('input').value } }), 'Vídeo criado.')) reload(); } }, 'Adicionar vídeo')));
  };
  VIEWS.widgets = async function widgets(v) {
    const reload = () => go('widgets', true); const lib = await api('GET', `${base()}/widgets/library`); const r = await api('GET', `${base()}/widgets`).catch((e) => ({ error: e }));
    v.append(h('h1', {}, 'Biblioteca de widgets'), h('p', { class: 'lead' }, 'Widgets são dados tipados (sem HTML ou JavaScript livre), validados no servidor.'), table(['Tipo', 'Nome'], lib.types.map((t) => ({ cells: [t.id, t.title] }))));
    if (r.error) { v.append(h('p', { class: 'muted', id: 'wd-blocked' }, 'Recurso ainda não liberado para este plano (decisão do proprietário pendente).')); return; }
    v.append(h('h2', {}, 'Meus widgets'), table(['Nome', 'Tipo', 'Posição', 'Ativo', ''], r.items.map((w) => ({ cells: [w.name, w.type, w.placement, w.enabled ? 'sim' : 'não', h('button', { class: 'btn', onclick: async () => { if (await act(() => api('DELETE', `${base()}/widgets/${w.id}`), 'Removido.')) reload(); } }, 'Remover')] }))));
    const txt = field('wd-text', 'Texto da barra de aviso', { maxlength: '140' });
    v.append(h('div', { class: 'row' }, txt, h('button', { class: 'btn primary', id: 'wd-add', onclick: async () => { if (await act(() => api('POST', `${base()}/widgets`, { type: 'announcement_bar', placement: 'home_top', props: { text: txt.querySelector('input').value } }), 'Widget criado.')) reload(); } }, 'Adicionar barra de aviso')));
  };
  VIEWS.integr = async function integr(v) {
    const r = await api('GET', `${base()}/integrations/readiness`);
    v.append(h('h1', {}, 'Prontidão de conectores de terceiros'), h('p', { class: 'lead' }, `${r.items.length} provedores com contrato canônico e dry-run. Chamadas reais estão bloqueadas até credencial (cofre) e autorização do proprietário.`));
    v.append(table(['Provedor', 'Categoria', 'Capacidades', 'Estado', 'Credenciais faltantes'], r.items.map((p) => ({ cells: [p.name ?? p.id, p.category, p.capabilities.join(', ') || '—', badge(p.state, p.state === 'configurado' ? 'ok' : 'warn'), String(p.missingCredentials.length)] }))));
  };

  VIEWS['m-comm'] = async function mComm(v) {
    const reload = () => go('m-comm', true); const [cat, ps] = await Promise.all([api('GET', '/api/master/commercial/catalog'), api('GET', '/api/master/commercial/params')]);
    v.append(h('h1', {}, 'Parâmetros comerciais'), h('p', { class: 'lead' }, 'Preços, comissões, descontos e taxas ficam INATIVOS até aprovação do proprietário (decisão registrada). Nenhum valor padrão existe; a receita é apenas simulada.'));
    v.append(h('h2', {}, '17 fontes de receita'), table(['Fonte', 'Tipos', 'Medição', 'Estado'], cat.sources.map((s) => ({ cells: [s.title, (s.kinds ?? []).join(', ') || '—', s.measure ?? '—', s.ownerToDefine ? 'a definir pelo proprietário' : (s.implemented ? 'medição pronta' : 'parâmetro pronto, sem medição')] }))));
    v.append(h('h2', {}, 'Parâmetros'), ps.items.length ? table(['Fonte', 'Tipo', 'Valor', 'Estado', ''], ps.items.map((p) => ({ cells: [p.source, p.kind, `${p.value} (${p.unit})`, p.status, p.status === 'draft' ? h('button', { class: 'btn', 'data-approve': p.id, onclick: async () => { if (await act(() => api('POST', `/api/master/commercial/params/${p.id}/approve`, { ownerDecisionRef: 'decisão do proprietário registrada no painel' }), 'Aprovado.')) reload(); } }, 'Aprovar') : ''] }))) : h('p', { class: 'muted' }, 'Nenhum parâmetro cadastrado: tudo permanece inativo.'));
  };
  VIEWS['m-demos'] = async function mDemos(v) {
    const reload = () => go('m-demos', true); const r = await api('GET', '/api/master/demos'); const name = field('dm-name', 'Nome da demonstração', { maxlength: '80' });
    v.append(h('h1', {}, 'Demonstrações visuais autenticadas'), h('p', { class: 'lead' }, 'Loja de demonstração com catálogo sintético, acesso por token temporário somente leitura. Não libera recurso comercial, não aceita pedidos nem pagamentos.'));
    v.append(h('div', { class: 'row' }, name, h('button', { class: 'btn primary', id: 'dm-create', onclick: async () => { if (await act(() => api('POST', '/api/master/demos', { name: name.querySelector('input').value }), 'Demonstração criada.')) reload(); } }, 'Criar demonstração')));
    const out = h('p', { id: 'dm-token', class: 'muted' }, '');
    v.append(table(['Loja', 'Criada', ''], r.items.map((d) => ({ cells: [d.name, when(d.created_at), h('button', { class: 'btn', 'data-access': d.id, onclick: async () => { const a = await api('POST', `/api/master/demos/${d.id}/access`, {}); out.textContent = `Token (exibido uma vez): ${a.token}`; } }, 'Gerar acesso')] }))), out);
  };
  VIEWS['m-market'] = async function mMarket(v) {
    const reload = () => go('m-market', true); const r = await api('GET', '/api/master/market/listings?status=submitted');
    v.append(h('h1', {}, 'Revisão do marketplace'), h('p', { class: 'lead' }, 'Aprove, rejeite ou suspenda temas e aplicativos. Nenhum código de terceiros é executado: manifestos são declarativos.'));
    v.append(r.items.length ? table(['Item', 'Tipo', 'Escopos', ''], r.items.map((l) => ({ cells: [`${l.name} v${l.version}`, l.kind, (l.manifest.scopes ?? []).join(', ') || '—', h('span', { class: 'row' }, h('button', { class: 'btn', 'data-approve': l.id, onclick: async () => { if (await act(() => api('POST', `/api/master/market/listings/${l.id}/review`, { decision: 'approve' }), 'Aprovado.')) reload(); } }, 'Aprovar'), h('button', { class: 'btn', onclick: async () => { if (await act(() => api('POST', `/api/master/market/listings/${l.id}/review`, { decision: 'reject', note: 'Recusado na revisão' }), 'Recusado.')) reload(); } }, 'Recusar'))] }))) : h('p', { class: 'muted' }, 'Nenhum item aguardando revisão.'));
    const ads = await api('GET', '/api/master/ads/campaigns?status=submitted');
    v.append(h('h2', {}, 'Publicidade patrocinada interna'), ads.items.length ? table(['Loja', 'Item', 'Limite de cliques', ''], ads.items.map((x) => ({ cells: [x.storeId, x.listingId, String(x.maxClicks), h('button', { class: 'btn', 'data-ad-approve': x.id, onclick: async () => { if (await act(() => api('POST', `/api/master/ads/campaigns/${x.id}/review`, { decision: 'approve' }), 'Campanha aprovada.')) reload(); } }, 'Aprovar')] }))) : h('p', { class: 'muted' }, 'Nenhuma campanha aguardando revisão. Cobrança simulada e inativa até aprovação do parâmetro.'));
  };
}

// Product Tree, importador universal e janela persistente de transferencias.
// Renderizacao somente por nos de texto (h()). O conteudo dos arquivos nunca e exibido; so caminhos, tamanhos e hashes.
export function createTreeViews({ h, api, S, act, flash, led, go }) {
  const KIND = { company: 'Empresa', family: 'Família', product: 'Produto', project: 'Projeto', module: 'Módulo' };
  const CHILDREN = { root: ['company'], company: ['family', 'product', 'project', 'module'], family: ['product', 'project', 'module'], product: ['project', 'module'], project: ['module'], module: [] };
  const ST = { previewed: ['idle', 'Prévia pronta'], queued: ['run', 'Na fila'], running: ['run', 'Importando'], done: ['ok', 'Concluída'], failed: ['bad', 'Falhou'], cancelled: ['idle', 'Cancelada'] };
  const fmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} KB` : `${n} B`);
  const canW = () => (S.me?.roles ?? []).some((r) => r === 'owner' || r === 'member');
  const T = { q: '', sel: null, drag: null };

  // ---------------- Product Tree ----------------
  async function ptree() {
    const { nodes, unclassified } = await api('GET', '/api/product-tree');
    const kids = (id) => nodes.filter((n) => n.parentId === id);
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const q = T.q.trim().toLowerCase();
    const hit = (n) => !q || n.name.toLowerCase().includes(q) || kids(n.id).some(hit);
    const canWrite = canW();
    const move = (n, parentId) => act(async () => { await api('POST', `/api/product-tree/nodes/${n.id}/move`, { parentId }); flash('Movido.'); });
    const item = (n) => {
      const ch = kids(n.id).filter(hit);
      const row = h('div', { class: `tnode${T.sel === n.id ? ' sel' : ''}`, draggable: canWrite ? 'true' : 'false', tabindex: '0', 'data-node': n.id, role: 'treeitem', 'aria-selected': String(T.sel === n.id),
        onclick: () => { T.sel = n.id; refreshView(); },
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); T.sel = n.id; refreshView(); } },
        ondragstart: (e) => { T.drag = n.id; e.dataTransfer?.setData('text/plain', n.id); },
        ondragover: (e) => { if (T.drag && T.drag !== n.id && CHILDREN[n.kind].includes(byId.get(T.drag)?.kind)) e.preventDefault(); },
        ondrop: (e) => { e.preventDefault(); const d = byId.get(T.drag); T.drag = null; if (d && d.id !== n.id) move(d, n.id); } },
      h('span', { class: 'tkind' }, KIND[n.kind]), h('span', { class: 'grow' }, n.name), n.project ? h('small', {}, `registro: ${n.project.name}`) : null);
      return h('li', { role: 'none' }, row, ch.length ? h('ul', { role: 'group' }, ch.map(item)) : null);
    };
    const roots = kids(null).filter(hit);
    const sel = T.sel ? byId.get(T.sel) : null;
    const search = h('input', { type: 'search', id: 'tree-q', value: T.q, placeholder: 'Buscar na árvore', 'aria-label': 'Buscar na árvore', oninput: (e) => { T.q = e.target.value; } , onkeydown: (e) => { if (e.key === 'Enter') refreshView(); } });
    const tree = h('div', { class: 'panel', id: 'tree-box' }, roots.length ? h('ul', { class: 'ttree', role: 'tree' }, roots.map(item)) : h('p', { class: 'muted' }, nodes.length ? 'Nada corresponde à busca.' : 'A árvore está vazia. Crie a empresa para começar.'));
    // Solta na raiz
    tree.addEventListener('dragover', (e) => { if (T.drag && byId.get(T.drag)?.kind === 'company') e.preventDefault(); });
    tree.addEventListener('drop', (e) => { const d = byId.get(T.drag); T.drag = null; if (d && d.kind === 'company' && e.target === tree) { e.preventDefault(); move(d, null); } });
    return [h('h1', {}, 'Product Tree'), h('p', { class: 'lead' }, 'Empresa › família › produto › projeto › módulo. Arraste um item sobre outro para mover; a hierarquia é validada no servidor.'),
      h('div', { class: 'inline' }, h('label', {}, 'Buscar', search), h('button', { class: 'btn', onclick: () => refreshView() }, 'Filtrar'), T.q ? h('button', { class: 'btn', onclick: () => { T.q = ''; refreshView(); } }, 'Limpar filtro') : null),
      tree, sel ? detail(sel, nodes, byId, canWrite, move) : null, canWrite ? createForm(nodes, unclassified, sel) : h('p', { class: 'muted' }, 'Seu perfil só consulta a árvore.'),
      h('h2', {}, 'Registros fora da árvore'), unclassified.length ? h('div', { class: 'rows' }, unclassified.map((p) => h('div', { class: 'row' }, h('span', { class: 'grow' }, p.name, h('small', {}, p.kind)), h('span', { class: 'state' }, 'não classificado')))) : h('p', { class: 'muted' }, 'Todo registro do Project Registry está classificado.')];
  }
  const refreshView = () => go('ptree');
  function detail(n, nodes, byId, canWrite, move) {
    const path = []; for (let c = n; c; c = c.parentId ? byId.get(c.parentId) : null) path.unshift(c.name);
    const parents = nodes.filter((p) => CHILDREN[p.kind].includes(n.kind) && p.id !== n.id);
    const nm = h('input', { type: 'text', id: 'node-rename', value: n.name, maxlength: '80', 'aria-label': 'Novo nome' });
    const to = h('select', { id: 'node-move', 'aria-label': 'Mover para' }, n.kind === 'company' ? [h('option', { value: '' }, 'Raiz')] : [], parents.map((p) => h('option', { value: p.id, ...(p.id === n.parentId ? { selected: '' } : {}) }, `${KIND[p.kind]}: ${p.name}`)));
    return h('section', { class: 'panel', id: 'node-detail', 'aria-label': 'Detalhe do item' }, h('h2', {}, n.name), h('p', { class: 'muted' }, `${KIND[n.kind]} · ${path.join(' › ')}`),
      n.project ? h('p', {}, `Registro vinculado: ${n.project.name} (${n.project.kind}${n.project.synthetic ? '' : ', dados reais'})`) : null,
      canWrite ? h('div', { class: 'inline' }, h('label', {}, 'Renomear', nm), h('button', { class: 'btn', onclick: () => act(async () => { await api('POST', `/api/product-tree/nodes/${n.id}/rename`, { name: nm.value }); flash('Renomeado.'); }) }, 'Renomear'),
        h('label', {}, 'Mover para', to), h('button', { class: 'btn', onclick: () => move(n, to.value || null) }, 'Mover'),
        h('button', { class: 'btn danger', onclick: () => { if (confirm(`Excluir "${n.name}" da árvore? O registro do projeto não é apagado.`)) act(async () => { await api('POST', `/api/product-tree/nodes/${n.id}/delete`); T.sel = null; flash('Item removido da árvore.'); }); } }, 'Excluir da árvore')) : null);
  }
  function createForm(nodes, unclassified, sel) {
    const parent = h('select', { id: 'new-parent', 'aria-label': 'Dentro de' }, h('option', { value: '' }, 'Raiz'), nodes.map((n) => h('option', { value: n.id, ...(sel?.id === n.id ? { selected: '' } : {}) }, `${KIND[n.kind]}: ${n.name}`)));
    const kind = h('select', { id: 'new-kind', 'aria-label': 'Tipo' });
    const reg = h('select', { id: 'new-reg', 'aria-label': 'Registro vinculado' }, unclassified.map((p) => h('option', { value: p.id }, `${p.name} (${p.kind})`)));
    const name = h('input', { type: 'text', id: 'new-name', maxlength: '80', 'aria-label': 'Nome' });
    const sync = () => { const p = nodes.find((n) => n.id === parent.value); const ok = CHILDREN[p ? p.kind : 'root']; kind.replaceChildren(...ok.map((k) => h('option', { value: k }, KIND[k]))); reg.parentElement.hidden = !(ok[0] === 'project' || kind.value === 'project' || kind.value === 'module'); };
    parent.addEventListener('change', sync); kind.addEventListener('change', sync);
    const regLabel = h('label', {}, 'Registro vinculado', reg);
    const wrap = h('div', { class: 'inline' }, h('label', {}, 'Dentro de', parent), h('label', {}, 'Tipo', kind), h('label', {}, 'Nome', name), regLabel,
      h('button', { class: 'btn primary', onclick: () => act(async () => { const body = { parentId: parent.value || null, kind: kind.value, name: name.value }; if (kind.value === 'project' || kind.value === 'module') body.projectId = reg.value || null; await api('POST', '/api/product-tree/nodes', body); name.value = ''; flash('Item criado.'); }) }, 'Criar item'));
    reg.parentElement.hidden = true; queueMicrotask(sync);
    return h('section', { class: 'panel' }, h('h2', {}, 'Novo item'), wrap, h('p', { class: 'muted' }, 'Projeto e módulo da árvore apontam para um registro real do Project Registry (cadastre-o primeiro em Projetos e módulos, ou importe).'));
  }

  // ---------------- Importador ----------------
  const I = { files: [], preview: null, busy: false, last: null };
  const sha256 = async (buf) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const b64 = (buf) => { let s = ''; const u = new Uint8Array(buf); for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
  async function readFiles(list) {
    const out = [];
    for (const f of list) { const path = (f.webkitRelativePath || f._path || f.name); const buf = await f.arrayBuffer(); out.push({ path, size: buf.byteLength, sha256: await sha256(buf), content: b64(buf), encoding: 'base64' }); }
    return out;
  }
  async function walkEntry(entry, prefix = '') {
    if (entry.isFile) return new Promise((res) => entry.file((f) => { f._path = prefix + f.name; res([f]); }, () => res([])));
    const reader = entry.createReader(); const all = [];
    for (;;) { const batch = await new Promise((res) => reader.readEntries(res, () => res([]))); if (!batch.length) break; all.push(...batch); }
    return (await Promise.all(all.map((e) => walkEntry(e, `${prefix}${entry.name}/`)))).flat();
  }
  async function doPreview() {
    if (!I.files.length) { flash('Escolha arquivos ou uma pasta primeiro.'); return; }
    I.busy = true; refreshImport();
    try { I.preview = await api('POST', '/api/imports', { source: 'computer', label: I.label || 'importação', files: I.files }, { 'Idempotency-Key': `pv-${Date.now()}-${I.files.length}` }); flash('Prévia gerada. Nada foi gravado no registro ainda.'); }
    catch (e) { I.preview = null; flash(e.info?.detail?.reason ? `${e.message}: ${e.info.detail.reason}` : e.message); }
    I.busy = false; refreshImport();
  }
  const refreshImport = () => go('import');
  async function doRemote(source, params) {
    I.busy = true; refreshImport();
    try { I.preview = await api('POST', '/api/imports/remote', { source, label: I.label || undefined, ...params }); flash('Prévia gerada a partir da fonte remota. Nada foi gravado no registro ainda.'); }
    catch (e) { I.preview = null; flash(e.info?.detail?.reason ? `${e.message} ${e.info.detail.reason}` : e.message); }
    I.busy = false; refreshImport();
  }
  async function vImport() {
    const [sources, history] = await Promise.all([api('GET', '/api/imports/sources'), api('GET', '/api/imports')]);
    const canWrite = canW();
    const setFiles = async (list) => { I.files = await readFiles(list); I.preview = null; flash(`${I.files.length} arquivo(s) lidos localmente.`); refreshImport(); };
    const fileIn = h('input', { type: 'file', multiple: '', id: 'imp-files', 'aria-label': 'Escolher arquivos', onchange: (e) => setFiles([...e.target.files]) });
    const dirIn = h('input', { type: 'file', webkitdirectory: '', directory: '', id: 'imp-dir', 'aria-label': 'Escolher pasta', onchange: (e) => setFiles([...e.target.files]) });
    const drop = h('div', { class: 'dropzone', id: 'imp-drop', tabindex: '0', role: 'group', 'aria-label': 'Solte arquivos ou pastas aqui',
      ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
      ondrop: async (e) => { e.preventDefault(); drop.classList.remove('over'); const items = [...(e.dataTransfer?.items ?? [])].map((i) => i.webkitGetAsEntry?.()).filter(Boolean); const files = items.length ? (await Promise.all(items.map((en) => walkEntry(en)))).flat() : [...(e.dataTransfer?.files ?? [])]; await setFiles(files); } },
    h('strong', {}, 'Solte arquivos ou uma pasta aqui'), h('p', { class: 'muted' }, 'ou use os botões abaixo. A leitura e o hash SHA-256 acontecem no navegador; o servidor confere o hash.'),
    h('div', { class: 'inline' }, h('label', {}, 'Arquivos', fileIn), h('label', {}, 'Pasta', dirIn)));
    const label = h('input', { type: 'text', id: 'imp-label', maxlength: '80', value: I.label ?? '', placeholder: 'Nome da importação', 'aria-label': 'Nome da importação', oninput: (e) => { I.label = e.target.value; } });
    const SRC_STATE = { available: ['ok', 'Disponível'], implemented_unproven: ['idle', 'Implementada, sem prova real'], needs_credential: ['bad', 'Exige credencial'], blocked: ['bad', 'Bloqueada'] };
    const src = h('div', { class: 'cards' }, sources.map((s) => h('div', { class: 'panel src', 'data-source': s.id, 'data-state': s.state }, h('h3', {}, s.name), h('span', { class: 'state' }, led(...(SRC_STATE[s.state] ?? ['idle', s.state]).slice(0, 1), SRC_STATE[s.state]?.[1] ?? s.state)), h('p', { class: 'muted' }, s.cause ?? s.note), s.credential ? h('small', {}, `Credencial: ${s.credential} ${s.credentialPresent ? '(no cofre)' : '(ausente no cofre)'}`) : null)));
    const gUrl = h('input', { type: 'text', id: 'gh-url', placeholder: 'https://github.com/dono/repositorio', 'aria-label': 'URL do repositório GitHub', maxlength: '200' }); const gRef = h('input', { type: 'text', id: 'gh-ref', placeholder: 'branch, tag ou commit (opcional)', 'aria-label': 'Referência', maxlength: '100' }); const dId = h('input', { type: 'text', id: 'dr-id', placeholder: 'ID da pasta do Drive', 'aria-label': 'ID da pasta do Google Drive', maxlength: '80' });
    const remoteForms = canWrite ? h('div', { class: 'cards' }, h('section', { class: 'panel', id: 'remote-git' }, h('h3', {}, 'Importar do GitHub'), h('div', { class: 'inline' }, h('label', {}, 'Repositório', gUrl), h('label', {}, 'Referência', gRef), h('button', { class: 'btn', id: 'gh-go', onclick: () => doRemote('git', { url: gUrl.value, ref: gRef.value || undefined }) }, 'Gerar prévia'))),
      h('section', { class: 'panel', id: 'remote-drive' }, h('h3', {}, 'Importar do Google Drive'), h('div', { class: 'inline' }, h('label', {}, 'Pasta', dId), h('button', { class: 'btn', id: 'dr-go', onclick: () => doRemote('drive', { folderId: dId.value }) }, 'Gerar prévia')))) : null;
    return [h('h1', {}, 'Importação universal'), h('p', { class: 'lead' }, 'Primeiro a prévia (classificação, licença, duplicados, bloqueios); só depois a confirmação. Arquivos com aparência de segredo são barrados e nunca gravados.'),
      src, remoteForms, canWrite ? [drop, h('div', { class: 'inline' }, h('label', {}, 'Nome', label), h('button', { class: 'btn primary', id: 'imp-preview', disabled: I.busy || !I.files.length ? '' : null, onclick: doPreview }, I.busy ? 'Gerando prévia…' : 'Gerar prévia'), I.files.length ? h('span', { class: 'muted' }, `${I.files.length} arquivo(s), ${fmt(I.files.reduce((a, f) => a + f.size, 0))}`) : null)] : h('p', { class: 'muted' }, 'Seu perfil não importa arquivos.'),
      I.preview ? previewBox(I.preview, canWrite) : null, h('h2', {}, 'Histórico de importações'), history.length ? h('div', { class: 'rows' }, history.map((j) => h('div', { class: 'row' }, h('span', { class: 'grow' }, j.label, h('small', {}, `${j.source} · ${j.total} arquivo(s)${j.error ? ` · ${j.error}` : ''}`)), h('span', { class: 'state' }, led(ST[j.status]?.[0] === 'ok' ? 'ok' : ST[j.status]?.[0] === 'bad' ? 'bad' : 'idle'), ST[j.status]?.[1] ?? j.status)))) : h('p', { class: 'muted' }, 'Nenhuma importação ainda.')];
  }
  function previewBox(p, canWrite) {
    const m = p.manifest; const dest = h('select', { id: 'imp-dest', 'aria-label': 'Destino' }, [['project', 'Projeto'], ['module', 'Módulo'], ['connector', 'Conector (Connector Builder)'], ['theme', 'Tema (Theme Studio)'], ['panel', 'Painel'], ['document', 'Documento'], ['asset', 'Ativo de biblioteca']].map(([v, l]) => h('option', { value: v, ...(v === p.classification.suggested ? { selected: '' } : {}) }, l)));
    const name = h('input', { type: 'text', id: 'imp-name', maxlength: '80', value: p.label, 'aria-label': 'Nome do registro' });
    const env = h('select', { id: 'imp-env', 'aria-label': 'Distribuição' }, h('option', { value: '' }, 'Só registrar (sem distribuir)'), ['sandbox', 'testing', 'staging'].map((e) => h('option', { value: e }, `Pedir distribuição para ${e}`)));
    return h('section', { class: 'panel', id: 'imp-preview-box' }, h('h2', {}, `Prévia: ${p.label}`),
      h('dl', { class: 'kv' }, h('dt', {}, 'Arquivos aceitos'), h('dd', {}, `${p.total} (${fmt(p.bytes)})`), h('dt', {}, 'Classificação sugerida'), h('dd', {}, p.classification.suggested), h('dt', {}, 'Licença'), h('dd', {}, m.license?.spdx ?? 'não identificada'),
        h('dt', {}, 'Duplicados'), h('dd', {}, `${m.duplicates.files} arquivo(s)${m.duplicates.sameSetAs ? ` · conjunto idêntico a ${m.duplicates.sameSetAs}` : ''}`), h('dt', {}, 'Hash do conjunto'), h('dd', {}, m.setHash.slice(0, 16))),
      m.blocked.length ? h('div', { class: 'callout bad', role: 'alert' }, h('strong', {}, `${m.blocked.length} arquivo(s) barrados por parecerem segredo:`), h('ul', {}, m.blocked.map((b) => h('li', {}, `${b.path} — ${b.reason}`)))) : null,
      m.ignored.length ? h('p', { class: 'muted' }, `${m.ignored.length} item(ns) ignorados (dependências/controle de versão).`) : null,
      m.remote ? h('p', { class: 'muted', id: 'imp-remote' }, `Fonte remota: ${m.remote.source === 'git' ? `${m.remote.owner}/${m.remote.repo}${m.remote.ref ? `@${m.remote.ref}` : ''}` : `pasta do Drive ${String(m.remote.folderId).slice(0, 8)}…`} · credencial ${m.remote.usedCredential ? 'do cofre usada' : 'não usada'}`) : null,
      m.skipped?.length ? h('details', {}, h('summary', {}, `${m.skipped.length} item(ns) não trazidos`), h('ul', {}, m.skipped.map((x) => h('li', {}, `${x.path} — ${x.reason}`)))) : null,
      h('details', {}, h('summary', {}, 'Arquivos da prévia'), h('ul', { class: 'flist' }, m.files.slice(0, 200).map((f) => h('li', {}, `${f.path} · ${fmt(f.size)} · ${f.class}`)))),
      canWrite ? h('div', { class: 'inline' }, h('label', {}, 'Destino', dest), h('label', {}, 'Nome do registro', name), h('label', {}, 'Ambiente', env),
        h('button', { class: 'btn primary', id: 'imp-confirm', onclick: () => act(async () => { const j = await api('POST', `/api/imports/${p.id}/confirm`, { dest: { kind: dest.value, name: name.value, environment: env.value || undefined } }); I.preview = null; I.files = []; flash(j.status === 'done' ? 'Importação concluída.' : 'Importação enfileirada.'); watch(); }) }, 'Confirmar importação'),
        h('button', { class: 'btn', onclick: () => act(async () => { await api('POST', `/api/imports/${p.id}/cancel`); I.preview = null; flash('Prévia descartada.'); }) }, 'Descartar')) : null,
      h('p', { class: 'muted' }, 'Pedir distribuição apenas registra a intenção: a promoção a um ambiente continua passando pelo fluxo de promoção com as suas regras.'));
  }

  // ---------------- Janela persistente de transferencias ----------------
  let box = null; let timer = null; let minimized = false;
  function ensureBox() {
    if (box?.isConnected) return box;
    box = h('aside', { id: 'transfers', class: 'transfers', 'aria-label': 'Transferências', hidden: '' }); document.body.appendChild(box); return box;
  }
  async function pollTransfers() {
    if (!S.token) { stop(); if (box) box.hidden = true; return; }
    let list = []; try { list = await api('GET', '/api/imports'); } catch { return; }
    const active = list.filter((j) => ['queued', 'running'].includes(j.status));
    const recent = list.filter((j) => j.status !== 'previewed' && (active.includes(j) || Date.now() - new Date(j.updatedAt).getTime() < 30000)).slice(0, 5);
    const b = ensureBox(); b.hidden = !recent.length; document.body.classList.toggle('has-transfers', recent.length > 0); document.body.classList.toggle('tr-min', minimized);
    b.replaceChildren(h('header', {}, h('strong', {}, active.length ? `Transferências (${active.length} em andamento)` : 'Transferências'), h('button', { class: 'btn', id: 'tr-min', 'aria-expanded': String(!minimized), onclick: () => { minimized = !minimized; pollTransfers(); } }, minimized ? 'Expandir' : 'Minimizar')),
      minimized ? null : h('ul', {}, recent.map((j) => h('li', { 'data-import': j.id }, h('span', { class: 'grow' }, `${j.label}`), h('progress', { max: String(j.total || 1), value: String(j.progress) }), h('small', {}, `${j.progress}/${j.total} · ${ST[j.status]?.[1] ?? j.status}`),
        ['queued', 'running'].includes(j.status) ? h('button', { class: 'btn', onclick: async () => { try { await api('POST', `/api/imports/${j.id}/cancel`); } catch (e) { flash(e.message); } pollTransfers(); } }, 'Cancelar') : null))));
    if (!active.length) stop();
  }
  function stop() { if (timer) { clearInterval(timer); timer = null; } }
  function watch() { pollTransfers(); if (!timer) timer = setInterval(pollTransfers, 1200); }
  const hide = () => { stop(); document.body.classList.remove('has-transfers', 'tr-min'); if (box) { box.hidden = true; box.replaceChildren(); } };
  return { ptree, import: vImport, watch, hide };
}

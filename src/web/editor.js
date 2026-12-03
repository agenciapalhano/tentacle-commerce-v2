// Ponte do Monaco Editor (vendorizado, MIT) com o Code Workspace. Roda em iframe de mesma origem; so aceita mensagens do pai da mesma origem.
// Protocolo (pai -> editor): open{path,content,readOnly}, diff{path,original,modified}, theme{dark}, close{path}, getDirty{id}, markSaved{path,content}.
// (editor -> pai): ready, dirty{path,dirty}, save{path,content}, dirtyList{id,files}.
/* global require, monaco */
self.MonacoEnvironment = { getWorkerUrl: () => '/editor-worker.js' };
require.config({ paths: { vs: '/vendor/monaco/vs' } });
const post = (m) => parent.postMessage(m, location.origin);
require(['vs/editor/editor.main'], () => {
  const host = document.getElementById('ed');
  let editor = monaco.editor.create(host, { automaticLayout: true, minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false, theme: 'vs-dark', tabSize: 2, ariaLabel: 'Editor de código' });
  let diffEd = null; const models = new Map(); const saved = new Map(); const views = new Map(); let cur = null;
  const langOf = (p) => { const ext = `.${p.split('.').pop().toLowerCase()}`; return monaco.languages.getLanguages().find((l) => (l.extensions ?? []).includes(ext))?.id ?? 'plaintext'; };
  const isDirty = (p) => models.has(p) && models.get(p).getValue() !== saved.get(p);
  const showEditor = () => { if (diffEd) { const dm = diffEd.getModel(); diffEd.dispose(); dm?.original.dispose(); dm?.modified.dispose(); diffEd = null; } host.replaceChildren(); editor = monaco.editor.create(host, { automaticLayout: true, minimap: { enabled: false }, fontSize: 13, scrollBeyondLastLine: false, theme: document.body.dataset.theme === 'light' ? 'vs' : 'vs-dark', tabSize: 2, ariaLabel: 'Editor de código' }); bind(); };
  function bind() {
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => { if (cur) post({ type: 'save', path: cur, content: models.get(cur).getValue() }); });
  }
  bind();
  window.addEventListener('message', (ev) => {
    if (ev.origin !== location.origin || ev.source !== parent) return; const m = ev.data; if (!m || typeof m.type !== 'string') return;
    if (m.type === 'open') {
      if (diffEd) showEditor();
      if (cur) views.set(cur, editor.saveViewState());
      let model = models.get(m.path);
      if (!model) { model = monaco.editor.createModel(String(m.content ?? ''), langOf(m.path), monaco.Uri.parse(`file:///${encodeURI(m.path)}`)); models.set(m.path, model); saved.set(m.path, model.getValue()); model.onDidChangeContent(() => post({ type: 'dirty', path: m.path, dirty: isDirty(m.path) })); }
      editor.setModel(model); editor.updateOptions({ readOnly: Boolean(m.readOnly) }); if (views.has(m.path)) editor.restoreViewState(views.get(m.path)); cur = m.path; editor.focus();
    } else if (m.type === 'diff') {
      if (cur) views.set(cur, editor.saveViewState()); editor.dispose(); host.replaceChildren();
      diffEd = monaco.editor.createDiffEditor(host, { automaticLayout: true, readOnly: true, renderSideBySide: true, theme: document.body.dataset.theme === 'light' ? 'vs' : 'vs-dark', ariaLabel: 'Comparação de versões' });
      const lang = langOf(m.path); diffEd.setModel({ original: monaco.editor.createModel(String(m.original ?? ''), lang), modified: monaco.editor.createModel(String(m.modified ?? ''), lang) });
    } else if (m.type === 'theme') { document.body.dataset.theme = m.dark ? 'dark' : 'light'; monaco.editor.setTheme(m.dark ? 'vs-dark' : 'vs'); document.body.style.background = m.dark ? '#1e1e1e' : '#fff'; }
    else if (m.type === 'markSaved') { saved.set(m.path, m.content); post({ type: 'dirty', path: m.path, dirty: isDirty(m.path) }); }
    else if (m.type === 'close') { const mo = models.get(m.path); if (mo) { if (cur === m.path) { cur = null; } mo.dispose(); models.delete(m.path); saved.delete(m.path); views.delete(m.path); } }
    else if (m.type === 'getDirty') post({ type: 'dirtyList', id: m.id, files: [...models.keys()].filter(isDirty).map((p) => ({ path: p, content: models.get(p).getValue() })) });
  });
  post({ type: 'ready' });
});

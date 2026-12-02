// Editor visual isolado (GrapesJS local). O token de acesso fica no painel pai; este documento so conversa por postMessage,
// e somente com a mesma origem. Nada e enviado direto para a API daqui (CSP connect-src 'none').
(() => {
  const gjs = window.grapesjs;
  const editor = gjs.init({
    container: '#gjs', height: '100%', width: 'auto', fromElement: false, storageManager: false, cssIcons: '', telemetry: false, showOffsets: true,
    panels: { defaults: [] }, undoManager: { trackSelection: false },
    blockManager: { appendTo: '#blocks' }, layerManager: { appendTo: '#layers' }, traitManager: { appendTo: '#traits' },
    styleManager: { appendTo: '#styles', sectors: [
      { name: 'Texto', open: false, buildProps: ['font-family', 'font-size', 'font-weight', 'color', 'text-align', 'line-height'] },
      { name: 'Caixa', open: false, buildProps: ['width', 'max-width', 'height', 'padding', 'margin', 'display'] },
      { name: 'Aparência', open: false, buildProps: ['background-color', 'border', 'border-radius', 'box-shadow'] },
    ] },
    deviceManager: { devices: [{ name: 'Desktop', width: '' }, { name: 'Tablet', width: '768px', widthMedia: '992px' }, { name: 'Mobile', width: '375px', widthMedia: '480px' }] },
    canvas: { styles: [], scripts: [] },
  });
  const B = (id, label, category, content) => editor.Blocks.add(id, { label, category, content, select: true });
  const pad = 'padding:48px 24px;';
  B('cabecalho', 'Cabeçalho com menu', 'Estrutura', `<header style="${pad}display:flex;justify-content:space-between;align-items:center"><strong>Minha marca</strong><nav><a href="#">Início</a> <a href="#">Produtos</a> <a href="#">Contato</a></nav></header>`);
  B('hero', 'Destaque principal', 'Estrutura', `<section style="${pad}text-align:center"><h1>Título principal da página</h1><p>Explique em uma frase o que você oferece.</p><a href="#" style="display:inline-block;padding:12px 24px;background:#111;color:#fff;border-radius:6px">Ver produtos</a></section>`);
  B('texto', 'Texto', 'Estrutura', `<section style="${pad}"><h2>Subtítulo</h2><p>Escreva seu texto aqui.</p></section>`);
  B('colunas', 'Três colunas', 'Estrutura', `<section style="${pad}display:flex;gap:24px;flex-wrap:wrap"><div style="flex:1;min-width:200px"><h3>Um</h3><p>Texto.</p></div><div style="flex:1;min-width:200px"><h3>Dois</h3><p>Texto.</p></div><div style="flex:1;min-width:200px"><h3>Três</h3><p>Texto.</p></div></section>`);
  B('imagem', 'Imagem', 'Estrutura', `<figure style="margin:0;padding:24px"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" alt="Descreva a imagem" style="max-width:100%"></figure>`);
  B('rodape', 'Rodapé', 'Estrutura', `<footer style="${pad}border-top:1px solid #ddd"><p>© Minha marca. Todos os direitos reservados.</p></footer>`);
  const card = (n) => `<article style="flex:1;min-width:180px;border:1px solid #ddd;border-radius:8px;padding:16px"><div style="background:#eee;height:140px;border-radius:6px"></div><h3>Produto ${n}</h3><p>R$ 0,00</p><button type="button">Comprar</button></article>`;
  B('grade-produtos', 'Grade de produtos', 'Loja', `<section style="${pad}"><h2>Mais vendidos</h2><div style="display:flex;gap:16px;flex-wrap:wrap">${card(1)}${card(2)}${card(3)}${card(4)}</div></section>`);
  B('produto-destaque', 'Produto em destaque', 'Loja', `<section style="${pad}display:flex;gap:32px;flex-wrap:wrap"><div style="flex:1;min-width:240px;background:#eee;height:320px;border-radius:8px"></div><div style="flex:1;min-width:240px"><h1>Nome do produto</h1><p>R$ 0,00</p><p>Descrição curta do produto.</p><button type="button">Adicionar ao carrinho</button></div></section>`);
  B('categorias', 'Categorias', 'Loja', `<section style="${pad}"><h2>Categorias</h2><ul><li><a href="#">Categoria 1</a></li><li><a href="#">Categoria 2</a></li><li><a href="#">Categoria 3</a></li></ul></section>`);
  B('faixa-frete', 'Faixa de frete e parcelamento', 'Loja', `<section style="padding:12px 24px;background:#111;color:#fff;text-align:center"><p>Frete grátis acima de um valor definido por você • parcelamento conforme o meio de pagamento</p></section>`);
  B('selos', 'Selos de confiança', 'Loja', `<section style="${pad}display:flex;gap:24px;flex-wrap:wrap;text-align:center"><div style="flex:1"><strong>Compra segura</strong><p>Descreva sua política.</p></div><div style="flex:1"><strong>Troca facilitada</strong><p>Descreva sua política.</p></div><div style="flex:1"><strong>Atendimento</strong><p>Informe seus canais.</p></div></section>`);

  const $ = (s) => document.querySelector(s);
  const post = (m) => parent.postMessage(m, location.origin);
  const seoMsg = () => { const t = $('#seo-title').value.trim(); const d = $('#seo-desc').value.trim(); $('#seo-msg').textContent = `Título: ${t.length}/60 · Descrição: ${d.length}/160`; };
  $('#seo-title').addEventListener('input', seoMsg); $('#seo-desc').addEventListener('input', seoMsg);
  $('#seo-toggle').addEventListener('click', () => { const s = $('#seo'); s.hidden = !s.hidden; });
  document.querySelectorAll('[data-dev]').forEach((b) => b.addEventListener('click', () => {
    editor.setDevice(b.dataset.dev); document.querySelectorAll('[data-dev]').forEach((x) => x.classList.toggle('on', x === b));
  }));
  $('#undo').addEventListener('click', () => editor.UndoManager.undo());
  $('#redo').addEventListener('click', () => editor.UndoManager.redo());
  $('#save').addEventListener('click', () => post({ type: 'tdc-builder-save', html: editor.getHtml(), css: editor.getCss(), seo: { title: $('#seo-title').value, description: $('#seo-desc').value } }));
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== parent) return;
    const d = e.data; if (!d || d.type !== 'tdc-builder-load') return;
    if (typeof d.title === 'string') $('#title').textContent = d.title.slice(0, 80);
    editor.setComponents(typeof d.html === 'string' ? d.html : ''); editor.setStyle(typeof d.css === 'string' ? d.css : '');
    $('#seo-title').value = d.seo?.title ?? ''; $('#seo-desc').value = d.seo?.description ?? ''; seoMsg(); editor.UndoManager.clear();
  });
  editor.on('load', () => post({ type: 'tdc-builder-ready' }));
})();

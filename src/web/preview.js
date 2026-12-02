// Prévia isolada: o conteudo ja chega higienizado do servidor e roda em iframe sandbox SEM scripts. Conversa so por postMessage da mesma origem.
const f = document.getElementById('f');
window.addEventListener('message', (e) => {
  if (e.origin !== location.origin || e.source !== parent) return;
  const d = e.data; if (!d || d.type !== 'tdc-preview') return;
  if (typeof d.width === 'string' && /^(100%|\d{2,4}px)$/.test(d.width)) f.style.width = d.width;
  if (typeof d.html === 'string' && typeof d.css === 'string') f.srcdoc = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${d.css.replace(/<\/style/gi, '')}</style>${d.html}`;
});
parent.postMessage({ type: 'tdc-preview-ready' }, location.origin);

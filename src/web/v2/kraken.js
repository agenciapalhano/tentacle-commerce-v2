// Atalhos contextuais do Kraken: widget flutuante + ajuda no topo. Usa os endpoints existentes; nao redesenha o assistente.
import { S, h, api, sp, act, toast, badge, kv } from './ui.js';
let open = false; let tab = 'home'; let conv = null; const root = () => document.getElementById('kw');
export const krakenOpen = () => { open = true; draw(); };
const diff = (p) => (p ? h('pre', { class: 'js mono' }, JSON.stringify(p, null, 1).slice(0, 1500)) : null);
function proposal(r, into, redraw) {
  if (r.status === 'proposal') into.append(h('div', { class: 'alert in', 'data-kw': 'proposal' }, h('b', {}, `Proposta: ${r.preview?.action ?? r.tool ?? ''}`), diff(r.preview), h('div', { class: 'row' }, h('button', { class: 'btn pri sm', onclick: async () => { if (await act(() => api('POST', sp(`/kraken/proposals/${r.proposalId}/confirm`), {}), 'Ação confirmada e executada.')) redraw(); } }, 'Confirmar'), h('button', { class: 'btn sm', onclick: async () => { if (await act(() => api('POST', sp(`/kraken/proposals/${r.proposalId}/reject`), {}), 'Proposta rejeitada.')) redraw(); } }, 'Rejeitar'))));
  else into.append(h('pre', { class: 'js mono' }, JSON.stringify(r.data ?? r, null, 1).slice(0, 2000)));
}
async function body() {
  const b = h('div', {}); const bundle = await api('GET', sp('/kraken/widget')); const out = h('div', {});
  const tabs = h('div', { class: 'tabs' }, [['home', 'Início'], ['messages', 'Mensagens'], ['news', 'Notícias'], ['help', 'Ajuda']].map(([k, l]) => h('a', { href: '#', class: tab === k ? 'on' : '', onclick: (e) => { e.preventDefault(); tab = k; draw(); } }, l)));
  if (tab === 'home') {
    const g = await api('GET', sp('/kraken/guided-setup')).catch(() => null); b.append(h('p', { class: 'mu' }, bundle.model?.note ?? ''));
    if (g) b.append(h('h4', {}, `Configuração guiada (${g.progress.done}/${g.progress.total})`), h('ul', {}, g.items.map((i) => h('li', {}, badge(i.ok ? 'ok' : i.blocked ? 'bloqueado' : 'pendente', i.ok ? 'ok' : i.blocked ? 'er' : 'wa'), ' ', i.title, ' ', h('span', { class: 'mu' }, i.how ?? '')))));
    b.append(h('h4', {}, 'Atalhos'), h('div', { class: 'row' }, (bundle.tabs?.home?.suggestions ?? []).map((s) => h('button', { class: 'btn sm', onclick: async () => { out.replaceChildren(); const r = await act(() => api('POST', sp('/kraken/call'), { tool: s.tool, input: s.input ?? {} })); if (r && r !== true) proposal(r, out, draw); } }, s.label))), out);
  } else if (tab === 'messages') {
    const q = h('input', { placeholder: 'Pergunte ou descreva o que precisa', 'aria-label': 'Pergunta ao Kraken' });
    b.append(h('div', { class: 'row' }, q, h('button', { class: 'btn pri', onclick: async () => { if (!q.value.trim()) return; if (!conv) conv = (await api('POST', sp('/kraken/conversations'), { title: q.value.slice(0, 40) })).id; const r = await act(() => api('POST', sp(`/kraken/conversations/${conv}/ask`), { message: q.value })); if (!r) return; out.replaceChildren(r.answered === false ? h('div', { class: 'alert' }, 'Modelo de IA indisponível ou não autorizado — nenhuma resposta foi gerada. Use os atalhos (roteamento por palavras-chave, não IA).') : h('p', {}, r.reply ?? ''), ...(r.suggestedTools ?? []).map((x) => h('button', { class: 'btn sm', onclick: async () => { const rr = await act(() => api('POST', sp('/kraken/call'), { tool: x.tool, input: {} })); if (rr && rr !== true) proposal(rr, out, draw); } }, x.tool))); q.value = ''; } }, 'Enviar')), out, h('p', { class: 'mu' }, `Anexos: ${bundle.attachments?.reason ?? 'indisponível'}.`));
  } else if (tab === 'news') b.append(h('ul', {}, (bundle.tabs?.news ?? []).map((n) => h('li', {}, h('b', {}, n.title), ' — ', n.text ?? ''))));
  else b.append(h('ul', {}, (bundle.tabs?.help?.docs ?? []).map((d) => h('li', {}, d.title, ' ', badge(d.status)))), h('p', { class: 'mu' }, bundle.tabs?.help?.humanSupport ?? ''));
  const pend = (await api('GET', sp('/kraken/proposals')).catch(() => [])).filter((p) => p.status === 'pending'); const pb = h('div', {}); for (const p of pend) proposal({ status: 'proposal', proposalId: p.id, preview: p.preview, tool: p.tool }, pb, draw);
  return h('div', {}, tabs, b, pend.length ? h('h4', {}, 'Aguardando confirmação') : null, pb, h('h4', {}, 'Status dos serviços'), h('ul', {}, (bundle.services ?? []).map((s) => h('li', {}, `${s.name}: ${s.status}`))));
}
async function draw() {
  const r = root(); if (!r) return; r.replaceChildren(); if (!S.token || !S.storeId || S.me?.operator) return;
  r.append(h('button', { id: 'kw-open', 'aria-expanded': String(open), onclick: () => { open = !open; draw(); } }, open ? 'Fechar Kraken' : '🐙 Kraken'));
  if (open) { const p = h('section', { class: 'kpanel', role: 'dialog', 'aria-label': 'Kraken — assistente da loja' }, h('header', {}, h('b', {}, 'Kraken'), h('span', { class: 'grow' }), h('button', { class: 'ib', 'aria-label': 'Fechar', onclick: () => { open = false; draw(); } }, '✕')), h('div', { class: 'kb' }, h('p', { class: 'mu' }, 'Carregando…'))); r.append(p); try { p.querySelector('.kb').replaceChildren(await body()); } catch (e) { p.querySelector('.kb').replaceChildren(h('div', { class: 'alert er' }, e.message)); } }
}
export const krakenSync = () => draw();

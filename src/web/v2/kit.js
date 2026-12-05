// Renderizadores genericos por especificacao: lista, cartoes, relatorio, JSON. Cada pagina declara abas e usa contratos existentes.
import { S, h, api, sp, act, toast, normalize, kpis, dataTable, empty, errorState, loading, formModal, detailModal, pageHeader, modal, kv, humanize, fmt, barChart, money } from './ui.js';
const P = (p) => (typeof p === 'function' ? p() : p.startsWith('/api/') ? p : sp(p));
export const L = (label, path, x = {}) => ({ id: x.id ?? label.toLowerCase().replace(/[^a-z0-9]+/g, '-'), label, path, ...x });
export const F = (n, label, x = {}) => ({ n, label, ...x });
export const C = (label, title, path, fields, x = {}) => ({ label, title, path, fields, ...x });
// Renderiza uma aba em `box`.
export async function renderTab(box, tab, ctx) {
  box.replaceChildren(loading());
  const reload = () => renderTab(box, tab, ctx);
  if (tab.view) { try { box.replaceChildren(); await tab.view(box, { ...ctx, reload }); } catch (e) { box.replaceChildren(errorState(e, reload)); } return; }
  let data; try { data = await api('GET', P(tab.path)); } catch (e) { box.replaceChildren(errorState(e, reload)); return; }
  const out = []; if (tab.note) out.push(h('div', { class: 'alert in' }, tab.note));
  const bar = h('div', { class: 'row', style: null }); if (tab.create) bar.append(h('button', { class: 'btn pri', onclick: () => openCreate(tab.create, reload) }, tab.create.label)); (tab.actions ?? []).forEach((a) => bar.append(h('button', { class: 'btn', onclick: () => a.on(reload, data) }, a.label)));
  if (bar.children.length) { bar.style.marginBottom = '12px'; out.push(bar); }
  if (tab.render) { out.push(await tab.render(data, reload)); box.replaceChildren(...out); return; }
  if (tab.cards) { const rows = normalize(data).rows; out.push(rows.length ? h('div', { class: 'cards' }, rows.map((r) => tab.cards(r, reload))) : empty(tab.empty ?? { title: 'Nada por aqui ainda', text: 'Não há registros.' })); box.replaceChildren(...out); return; }
  const nd = normalize(data); const rows = tab.filter ? nd.rows.filter(tab.filter) : nd.rows; const stats = nd.stats; const k = tab.stats === false ? null : kpis(tab.statsPick ? Object.fromEntries(tab.statsPick.map((x) => [x, stats[x]]).filter(([, v]) => v != null)) : stats); if (k) out.push(k);
  if (!rows.length) { out.push(h('div', { class: 'card' }, empty({ icon: '🗂️', title: 'Nenhum registro', text: 'Quando houver registros eles aparecem aqui.', ...(tab.empty ?? {}), cta: tab.create ? { label: tab.create.label, on: () => openCreate(tab.create, reload) } : tab.empty?.cta }))); }
  else out.push(dataTable({ rows, cols: tab.cols, filterKey: tab.filterKey, onRow: tab.rowOpen ? (r) => tab.rowOpen(r, reload).catch((e) => toast(e.message, true)) : tab.detail === false ? null : (r) => openDetail(tab, r, reload, box), rowActions: tab.rowActions ? (r) => tab.rowActions.map((a) => h('button', { class: `btn sm ${a.cls ?? ''}`, onclick: () => a.on(r, reload) }, a.label)) : null }));
  box.replaceChildren(...out);
}
export function openCreate(c, reload, init) { formModal({ title: c.title ?? c.label, fields: c.fields, init, label: c.submit ?? 'Salvar', submit: async (o) => { const r = await api(c.method ?? 'POST', P(c.path), c.map ? c.map(o) : o, c.headers?.()); await reload?.(); return r; } }); }
// Detalhe em painel dedicado, sem despejo de JSON ou exposição de campos internos.
const concealed = (k) => /(?:password|secret|credential|token|authorization|api.?key|private.?key|hash|signature|cookie)/i.test(k) || /^(org_?id|store_?id)$/i.test(k);
function readableFields(obj, depth = 0) {
  if (depth > 4) return h('p', {class:'mu'}, 'Detalhe adicional não exibido.');
  if (Array.isArray(obj)) return obj.length ? h('div',{class:'record-list'},obj.slice(0,100).map((item,i)=>h('section',{class:'record-section'},h('h4',{},`Item ${i+1}`),item && typeof item==='object'?readableFields(item,depth+1):h('p',{},String(item??'—'))))) : h('p',{class:'mu'},'Nenhum item.');
  if (!obj || typeof obj!=='object') return h('p',{},String(obj??'—'));
  return h('div',{class:'record-fields'},Object.entries(obj).filter(([k])=>!concealed(k)).map(([k,v])=>h('section',{class:`record-field${v&&typeof v==='object'?' record-wide':''}`},h('span',{class:'record-label'},humanize(k)),v&&typeof v==='object'?readableFields(v,depth+1):h('div',{class:'record-value'},fmt(k,v)))));
}
export async function openDetail(tab,row,reload,box) {
  let obj=row; if(tab.detailPath){try{obj=await api('GET',P(tab.detailPath(row)));}catch(e){return toast(e.message,true);}}
  const title=tab.detailTitle?.(row)??String(row.title??row.name??row.subject??row.code??row.id??tab.label);
  if(!box){return detailModal(title,obj,[{label:'Fechar',on:c=>c()}]);}
  const back=h('button',{class:'btn',onclick:reload},'← Voltar à lista');
  const actions=(tab.rowActions??[]).map(a=>h('button',{class:`btn ${a.cls??''}`,onclick:async()=>{await a.on(row,reload);}},a.label));
  const header=pageHeader(title,`${tab.label} · Detalhes do registro`,back,...actions);
  box.replaceChildren(header,h('section',{class:'card pad record-detail'},readableFields(obj))); back.focus();
}
export const actPost = (path, body, ok) => async (reload) => { const r = await act(() => api('POST', P(path), body), ok); if (r) await reload?.(); };
export { P, barChart, money, kv, humanize, fmt, modal };

import { kv as _kv } from './ui.js';
export const probe = (title, hint, fields, path) => async (box) => { const els = fields.map(([n, l, d]) => [n, h('input', { 'aria-label': l, value: d ?? '' }), l]); const out = h('div', {}); box.append(h('div', { class: 'card pad' }, h('h3', {}, title), h('p', { class: 'mu' }, hint), h('div', { class: 'row' }, els.map(([, i]) => i), h('button', { class: 'btn pri', onclick: async () => { out.replaceChildren(); try { const r = await api('GET', sp(`${path}?${new URLSearchParams(els.map(([n, i]) => [n, i.value]))}`)); out.append(_kv(Array.isArray(r) ? { resultado: r } : r)); } catch (e) { toast(e.message, true); } } }, 'Simular')), out)); };

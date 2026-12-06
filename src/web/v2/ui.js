import { icon as vectorIcon } from './icons.js';
// Biblioteca de componentes do painel V02 (DOM seguro: sem innerHTML).
export const S = { token: null, me: null, stores: [], storeId: null, perm: new Set(), profile: '', retry: null };
export const h = (tag, attrs = {}, ...kids) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(attrs ?? {})) { if (v == null || v === false) continue; if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'value') el.value = v; else el.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat(3)) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c))); return el; };
export const money = (c) => (Number(c) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
export const when = (i) => (i ? new Date(i).toLocaleString('pt-BR') : '—');
const MSG = { FORBIDDEN: 'Sem permissão para esta ação.', NOT_FOUND: 'Não encontrado.', CONFLICT: 'O estado atual não permite esta ação.', BAD_REQUEST: 'Dados inválidos.', UNAUTHENTICATED: 'Sessão inválida ou expirada.', RATE_LIMITED: 'Muitas tentativas. Aguarde.' };
export async function api(method, path, body, headers = {}) {
  const r = await fetch(path, { method, headers: { ...(S.token ? { Authorization: `Bearer ${S.token}` } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch { /* nao JSON */ }
  if (!r.ok) { const e = new Error(j?.error?.message ?? MSG[j?.error?.code] ?? `erro ${r.status}`); e.status = r.status; e.code = j?.error?.code; throw e; }
  return j ?? t;
}
export const sid = () => S.storeId;
export const sp = (p) => `/api/stores/${S.storeId}${p}`;
let tt; export function toast(m, err = false) { document.querySelector('.toast')?.remove(); const t = h('div', { class: `toast${err ? ' er' : ''}`, role: 'status' }, m); document.body.append(t); clearTimeout(tt); tt = setTimeout(() => t.remove(), 3800); }
export const hooks = { mfa: null, logout: null };
// Executa uma acao; MFA pedido pelo servidor abre o dialogo e repete UMA vez.
export async function act(fn, ok) {
  try { const r = await fn(); if (ok) toast(ok); return r ?? true; } catch (e) {
    if (e.code === 'MFA_REQUIRED') { S.retry = fn; hooks.mfa?.(ok); return undefined; }
    if (e.status === 401 && S.token) { hooks.logout?.(); toast('Sessão encerrada. Entre novamente.', true); return undefined; }
    toast(e.message, true); return undefined;
  }
}
export function badge(t, kind) { const k = kind ?? ({ active: 'ok', ativo: 'ok', paid: 'ok', delivered: 'ok', approved: 'ok', ok: 'ok', published: 'ok', completed: 'ok', draft: 'wa', pending: 'wa', requested: 'wa', submitted: 'wa', blocked: 'er', failed: 'er', cancelled: 'er', rejected: 'er', refunded: 'er', archived: '' }[String(t).toLowerCase()] ?? ''); return h('span', { class: `bd ${k}` }, ({active:'Ativo',draft:'Rascunho',archived:'Arquivado',paid:'Pago',pending:'Pendente',approved:'Aprovado',cancelled:'Cancelado',refunded:'Reembolsado',failed:'Falhou',blocked:'Bloqueado',published:'Publicado',delivered:'Entregue'}[String(t)]??String(t))); }
export const humanize = (k) => ({ vendasPagas: 'Vendas pagas', pedidosTotal: 'Pedidos no total', produtos: 'Produtos', estoqueBaixo: 'Estoque baixo', id: 'ID', sku: 'SKU', title: 'Título', name: 'Nome', status: 'Status', state: 'Estado', kind: 'Tipo', type: 'Tipo', email: 'E-mail', phone: 'Telefone', code: 'Código', createdAt: 'Criado em', updatedAt: 'Atualizado em', priceCents: 'Preço', totalCents: 'Total', amountCents: 'Valor', category: 'Categoria', stock: 'Estoque', slug: 'Slug', url: 'URL', host: 'Domínio', plan: 'Plano', note: 'Observação', description: 'Descrição', subject: 'Assunto', priority: 'Prioridade', provider: 'Provedor', method: 'Método', country: 'País', currency: 'Moeda', enabled: 'Ativo', version: 'Versão' }[k] ?? k.replace(/([A-Z])/g, ' $1').replace(/[_-]/g, ' ').replace(/^./, (c) => c.toUpperCase()));
export function fmt(k, v) {
  if (v == null || v === '') return '—'; if (typeof v === 'boolean') return v ? 'Sim' : 'Não';
  if (/Cents$|_cents$/.test(k) && typeof v === 'number') return money(v);
  if (/(At|_at|Date)$/.test(k) && typeof v === 'string' && !Number.isNaN(Date.parse(v))) return when(v);
  if (/^(status|state)$/.test(k)) return badge(v);
  if (typeof v === 'object') return Array.isArray(v) ? `${v.length} item(ns)` : '{…}'; return String(v);
}
// Normaliza qualquer resposta de lista: { rows, stats }.
export function normalize(r) {
  if (Array.isArray(r)) return { rows: r, stats: {} };
  if (!r || typeof r !== 'object') return { rows: [], stats: {} };
  const rows = Object.values(r).find(Array.isArray) ?? []; const stats = {};
  for (const [k, v] of Object.entries(r)) { if (typeof v === 'number') stats[k] = v; else if (v && typeof v === 'object' && !Array.isArray(v) && k === 'counts') Object.assign(stats, v); }
  return { rows, stats };
}
const HIDE = new Set(['org_id', 'orgId', 'store_id', 'storeId', 'passwordHash', 'secret']);
export function autoCols(rows) {
  const keys = []; for (const row of rows.slice(0, 20)) for (const [k, v] of Object.entries(row)) if (!HIDE.has(k) && !keys.includes(k) && (v == null || typeof v !== 'object')) keys.push(k);
  const pri = ['id', 'sku', 'name', 'title', 'subject', 'host', 'code', 'email']; keys.sort((a, b) => (pri.indexOf(a) < 0 ? 99 : pri.indexOf(a)) - (pri.indexOf(b) < 0 ? 99 : pri.indexOf(b)));
  return keys.slice(0, 7).map((k) => [humanize(k), (r) => fmt(k, r[k]), k]);
}
export function kv(obj) { return h('dl', { class: 'kv' }, Object.entries(obj ?? {}).filter(([k]) => !HIDE.has(k)).map(([k, v]) => [h('dt', {}, humanize(k)), h('dd', {}, v && typeof v === 'object' ? h('pre', { class: 'js mono' }, JSON.stringify(v, null, 1).slice(0, 3000)) : fmt(k, v))])); }
export function kpis(stats) { const e = Object.entries(stats).slice(0, 8); if (!e.length) return null; return h('div', { class: 'kpis' }, e.map(([k, v]) => h('div', { class: 'card kpi' }, h('b', {}, /Cents$/.test(k) ? money(v) : String(v)), h('span', {}, humanize(k.replace(/Cents$/, '')))))); }
export function empty({ icon = '📦', title, text, steps, cta }) { return h('div', { class: 'empty' }, h('div', { class: 'ei', 'aria-hidden': 'true' }, vectorIcon('box',30)), h('h3', {}, title), h('p', {}, text ?? ''), cta ? h('button', { class: 'btn pri', onclick: cta.on }, cta.label) : null, steps ? h('div', { class: 'steps' }, steps.map((s, i) => h('div', {}, h('b', {}, `${i + 1}. `), s))) : null); }
export function errorState(e, retry) {
  if (e.status === 403 || e.code === 'FORBIDDEN') return h('div', { class: 'alert' }, h('b', {}, 'Acesso bloqueado. '), 'Seu perfil ou o plano desta loja não permite esta área. O servidor também bloqueia o acesso direto.', e.message ? h('div', { class: 'mu' }, e.message) : null);
  if (e.code === 'EXTERNAL_BLOCKED' || e.status === 423) return h('div', { class: 'alert in' }, h('b', {}, 'Efeito externo bloqueado nesta etapa. '), e.message);
  return h('div', { class: 'alert er' }, h('b', {}, 'Não foi possível carregar. '), e.message, ' ', retry ? h('button', { class: 'btn sm', onclick: retry }, 'Tentar novamente') : null);
}
export const loading = () => h('div', {}, h('div', { class: 'skel' }), h('div', { class: 'skel' }), h('div', { class: 'skel' }));
export function pageHeader(title, desc, ...actions) { return h('div', { class: 'ph' }, h('div', { class: 'grow' }, h('h1', {}, title), desc ? h('p', {}, desc) : null), h('div', { class: 'row' }, actions)); }
export function modal(title, body, { wide = false, actions = [], canDismiss = () => true } = {}) {
  const prev = document.activeElement; const close = () => { ov.remove(); prev?.focus?.(); };
  const ov = h('div', { class: 'ov', onclick: (e) => { if (e.target === ov && canDismiss()) close(); } }, h('div', { class: `modal${wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'mh' }, h('h2', {}, title), h('button', { class: 'ib', 'aria-label': 'Fechar', onclick: () => { if (canDismiss()) close(); } }, '✕')), h('div', { class: 'mb' }, body), actions.length ? h('div', { class: 'mf' }, actions.map((a) => (a.nodeType ? a : h('button', { class: `btn ${a.cls ?? ''}`, onclick: () => a.on(close) }, a.label)))) : null));
  ov.addEventListener('keydown', (e) => { if (e.key === 'Escape' && canDismiss()) close(); if(e.key==='Tab'){const els=[...ov.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex="0"]')].filter(el=>el.getClientRects().length);if(!els.length)return;const first=els[0],last=els.at(-1);if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}} }); document.body.append(ov); (ov.querySelector('input,select,textarea,button.btn') ?? ov).focus?.(); return { close, ov };
}
export function setPath(o, path, v) { const ks = path.split('.'); let c = o; ks.slice(0, -1).forEach((k) => { c = c[k] ??= {}; }); c[ks.at(-1)] = v; }
// Formulario a partir de especificacao. campo: {n,label,type,opts,req,hint,cents,json,csv,def}
export function formModal({ title, fields, submit, afterSuccess, label = 'Salvar', init = {}, wide }) {
  const uid = `f${Math.random().toString(36).slice(2, 7)}`; const els = {};
  const body = h('div', { class: 'g2' }, fields.map((f, i) => {
    const id = `${uid}-${i}`; let el;
    if (f.type === 'select') el = h('select', { id }, (f.opts ?? []).map((o) => (Array.isArray(o) ? h('option', { value: o[0] }, o[1]) : h('option', { value: o }, o))));
    else if (f.type === 'textarea' || f.json) el = h('textarea', { id, rows: f.json ? 4 : 3, placeholder: f.placeholder ?? '' });
    else if (f.type === 'checkbox') el = h('input', { id, type: 'checkbox' });
    else el = h('input', { id, type: f.type ?? 'text', placeholder: f.placeholder ?? '', step: f.cents ? '0.01' : null });
    const dv = init[f.n] ?? f.def; if (dv != null) { if (f.type === 'checkbox') el.checked = Boolean(dv); else el.value = typeof dv === 'object' ? JSON.stringify(dv) : String(f.cents ? dv / 100 : dv); }
    els[f.n] = [el, f]; return h('div', { class: `fld${f.full || f.json || f.type === 'textarea' ? ' full' : ''}`, style: null }, h('label', { for: id }, f.label, f.req ? ' *' : ''), el, f.hint ? h('small', {}, f.hint) : null);
  }));
  body.querySelectorAll('.full').forEach((x) => { x.style.gridColumn = '1 / -1'; });
  const collect = () => { const o = {}; for (const [n, [el, f]] of Object.entries(els)) {
    let v = f.type === 'checkbox' ? el.checked : el.value.trim(); if (v === '' && !f.type?.startsWith('check')) { if (f.req) throw new Error(`Preencha: ${f.label}`); continue; }
    if (f.type === 'number') v = Number(v); if (f.cents) v = Math.round(Number(String(v).replace(',', '.')) * 100); if (f.csv) v = String(v).split(',').map((x) => x.trim()).filter(Boolean);
    if (f.json) { try { v = JSON.parse(v); } catch { throw new Error(`JSON inválido: ${f.label}`); } } setPath(o, n, v); } return o; };
  // A confirmação MFA repete a operação inteira, inclusive fechar o formulário.
  let pending = false, completed = false;
  const setBusy = (busy) => {
    for (const el of m.ov.querySelectorAll('button,input,select,textarea')) {
      if (busy) { if (!el.disabled) { el.dataset.formBusy = '1'; el.disabled = true; } }
      else if (el.dataset.formBusy === '1') { delete el.dataset.formBusy; el.disabled = false; }
    }
    m.ov.setAttribute('aria-busy', String(busy));
  };
  const m = modal(title, body, { wide, canDismiss: () => !pending, actions: [{ label: 'Cancelar', on: (c) => { if (!pending) c(); } }, { label, cls: 'pri', on: async (c) => {
    if (pending || completed) return;
    let o; try { o = collect(); } catch (e) { return toast(e.message, true); }
    await act(async () => {
      if (pending || completed || !m.ov.isConnected) return false;
      pending = true; setBusy(true);
      try {
        const r = await submit(o);
        completed = true;
        c();
        if (afterSuccess) await afterSuccess(r);
        return r;
      } finally { pending = false; if (!completed) setBusy(false); }
    }, 'Salvo com sucesso.');
  } }] });
  return m;
}
// Tabela com busca, filtro por status, paginacao local e estados.
export function dataTable({ rows, cols, onRow, search = true, filterKey, pageSize = 15, rowActions }) {
  const box = h('div', { class: 'card' }); let q = ''; let f = ''; let pg = 0; const cs = cols ?? autoCols(rows);
  const tools = h('div', { class: 'tools' }); const tb = h('div', { class: 'scroll' }); const pager = h('div', { class: 'tools' });
  const si = h('input', { type: 'search', placeholder: 'Buscar…', 'aria-label': 'Buscar', oninput: () => { q = si.value.toLowerCase(); pg = 0; draw(); } });
  if (search) tools.append(si);
  if (filterKey) { const vals = [...new Set(rows.map((r) => r[filterKey]).filter(Boolean))]; if (vals.length > 1) { const s = h('select', { 'aria-label': 'Filtrar', onchange: () => { f = s.value; pg = 0; draw(); } }, h('option', { value: '' }, 'Todos'), vals.map((v) => h('option', { value: v }, v))); tools.append(s); } }
  function draw() {
    const fl = rows.filter((r) => (!f || r[filterKey] === f) && (!q || JSON.stringify(r).toLowerCase().includes(q))); const pages = Math.max(1, Math.ceil(fl.length / pageSize)); pg = Math.min(pg, pages - 1); const cur = fl.slice(pg * pageSize, (pg + 1) * pageSize);
    tb.replaceChildren(cur.length ? h('table', {}, h('thead', {}, h('tr', {}, cs.map((c) => h('th', {}, c[0])), rowActions ? h('th', {}, '') : null)), h('tbody', {}, cur.map((r) => h('tr', { class: onRow ? 'clk' : '', tabindex: onRow ? '0' : null, onclick: onRow ? () => onRow(r) : null, onkeydown: onRow ? (e) => { if (e.key === 'Enter') onRow(r); } : null }, cs.map((c) => h('td', {}, c[1](r))), rowActions ? h('td', { onclick: (e) => e.stopPropagation() }, h('div', { class: 'row' }, rowActions(r))) : null)))) : h('div', { class: 'empty' }, h('p', {}, 'Nenhum resultado para os filtros atuais.')));
    pager.replaceChildren(h('span', { class: 'mu' }, `${fl.length} registro(s)`), h('span', { class: 'grow' }), h('button', { class: 'btn sm', disabled: pg === 0, onclick: () => { pg--; draw(); } }, '‹'), h('span', {}, `${pg + 1}/${pages}`), h('button', { class: 'btn sm', disabled: pg >= pages - 1, onclick: () => { pg++; draw(); } }, '›'));
  }
  draw(); box.append(tools, tb, pager); if (!search && !tools.children.length) tools.remove(); return box;
}
export function detailModal(title, obj, actions) { return modal(title, kv(obj), { wide: true, actions: actions ?? [{ label: 'Fechar', on: (c) => c() }] }); }
export function barChart(vals, labels = []) { const mx = Math.max(1, ...vals); return h('div', { class: 'chart', role: 'img', 'aria-label': 'Gráfico de barras' }, vals.map((v, i) => { const b = h('i', { title: `${labels[i] ?? ''} ${v}` }); b.style.height = `${Math.max(3, (v / mx) * 100)}%`; return b; })); }

// Portal de parceiros: comprador B2B (catalogo, orcamentos, pedidos, aprovacoes) e vendedor do marketplace (anuncios, pedidos, saldo, disputas). Token opaco por conta; sem innerHTML.
const $ = (id) => document.getElementById(id);
const h = (tag, attrs = {}, ...kids) => { const el = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v == null || v === false) continue; if (k === 'class') el.className = v; else if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else el.setAttribute(k, v === true ? '' : v); } for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c))); return el; };
const money = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const brl = (v) => Math.round(Number(String(v).replace(',', '.')) * 100);
let KIND = sessionStorage.getItem('pk') || 'b2b'; let TOK = sessionStorage.getItem('pt') || '';
const flash = (t, bad) => { $('msg').replaceChildren(h('div', { class: `card ${bad ? 'bad' : 'ok'}`, role: bad ? 'alert' : 'status' }, t)); };
async function api(method, path, body, extra = {}) {
  const r = await fetch(path, { method, headers: { authorization: `Bearer ${TOK}`, 'content-type': 'application/json', ...extra }, body: body ? JSON.stringify(body) : undefined }); const j = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(j.error?.message || `Erro ${r.status}`); e.status = r.status; throw e; } return j;
}
const run = async (fn, ok) => { try { const r = await fn(); if (ok) flash(ok); return r; } catch (e) { if (e.status === 401) { out(); flash('Acesso negado ou token inválido.', true); } else flash(e.message, true); return undefined; } };
const list = (items, cols, fmt = {}) => (items.length ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, cols.map((c) => h('th', { scope: 'col' }, c)))), h('tbody', {}, items.map((r) => h('tr', {}, cols.map((c) => h('td', {}, fmt[c] ? fmt[c](r) : String(r[c] ?? '—')))))))) : h('p', { class: 'muted' }, 'Nenhum registro.'));
const auto = (items) => (items.length ? list(items, Object.keys(items[0]).filter((k) => typeof items[0][k] !== 'object').slice(0, 6)) : h('p', { class: 'muted' }, 'Nenhum registro.'));
let uid = 0;
const form = (title, fields, submit, label = 'Enviar') => { const k = ++uid; return h('div', { class: 'card' }, h('h3', {}, title), h('div', { class: 'row' }, fields.map((f) => h('label', {}, f.label, h('input', { id: `p-${k}-${f.id}`, 'aria-label': f.label, value: f.val ?? '' }))), h('button', { class: 'btn primary', onclick: () => submit(Object.fromEntries(fields.map((f) => [f.id, $(`p-${k}-${f.id}`).value.trim()]))) }, label))); };
const lines = (v) => String(v || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => { const [sku, q] = x.split(':'); return { sku, qty: Number(q || 1) }; });
function out() { sessionStorage.removeItem('pt'); TOK = ''; $('view').hidden = true; $('login').hidden = false; }

async function b2b() {
  const v = $('view'); v.replaceChildren(); const me = await run(() => api('GET', '/api/b2b/portal/me')); if (!me) return; const [cat, qs, os, ap] = await Promise.all([api('GET', '/api/b2b/portal/catalog'), api('GET', '/api/b2b/portal/quotes'), api('GET', '/api/b2b/portal/orders'), api('GET', '/api/b2b/portal/approvals')]);
  v.append(h('h2', {}, `${me.account.name} · ${me.store}`), h('p', { class: 'muted' }, `Crédito interno: ${money(me.account.creditLimitCents ?? 0)} · utilizado ${money(me.usedCreditCents ?? 0)}`), h('button', { class: 'btn', onclick: out }, 'Sair'));
  v.append(h('h2', {}, 'Catálogo com seus preços'), list(cat.items, ['sku', 'title', 'unitCents', 'source'], { unitCents: (r) => money(r.unitCents ?? 0) }));
  v.append(form('Solicitar orçamento', [{ id: 'it', label: 'Itens (SKU:qtd, ...)' }], async (f) => { if (await run(() => api('POST', '/api/b2b/portal/quotes', { items: lines(f.it) }), 'Orçamento solicitado.')) b2b(); }, 'Solicitar'));
  v.append(h('h2', {}, 'Orçamentos'), list(qs.items, ['id', 'status', 'totalCents'], { totalCents: (r) => money(r.totalCents ?? 0) }));
  v.append(form('Novo pedido', [{ id: 'it', label: 'Itens (SKU:qtd, ...)' }], async (f) => { if (await run(() => api('POST', '/api/b2b/portal/orders', { items: lines(f.it) }, { 'idempotency-key': `p-${Date.now()}` }), 'Pedido enviado.')) b2b(); }, 'Pedir'));
  v.append(h('h2', {}, 'Pedidos'), list(os.items, ['orderId', 'status', 'totalCents'], { totalCents: (r) => money(r.totalCents ?? 0) }));
  v.append(h('h2', {}, 'Aprovações pendentes'), auto(ap.items), form('Decidir aprovação', [{ id: 'id', label: 'ID' }, { id: 'd', label: 'approve|reject', val: 'approve' }], async (f) => { if (await run(() => api('POST', `/api/b2b/portal/approvals/${f.id}/${f.d}`, {}), 'Decisão registrada.')) b2b(); }, 'Decidir'));
}
async function seller() {
  const v = $('view'); v.replaceChildren(); const me = await run(() => api('GET', '/api/seller/me')); if (!me) return; const [ls, os, bal, ds] = await Promise.all([api('GET', '/api/seller/listings'), api('GET', '/api/seller/orders'), api('GET', '/api/seller/balance'), api('GET', '/api/seller/disputes')]);
  v.append(h('h2', {}, me.name), h('p', { class: 'muted' }, `Nota ${me.rating ?? '—'} (${me.reviews} avaliações) · frete fixo ${money(me.shippingFlatCents)}`), h('button', { class: 'btn', onclick: out }, 'Sair'));
  v.append(h('h2', {}, 'Saldo (registro interno — repasses reais dependem de homologação)'), h('p', {}, `Disponível ${money(bal.availableCents)} · retido ${money(bal.pendingCents)} · total ${money(bal.totalCents)}`), list(bal.ledger, ['kind', 'cents', 'at'], { cents: (r) => money(r.cents) }));
  v.append(h('h2', {}, 'Meus anúncios'), list(ls.items, ['id', 'title', 'priceCents', 'stock', 'status', 'reviewNote'], { priceCents: (r) => money(r.priceCents) }));
  v.append(form('Novo anúncio', [{ id: 't', label: 'Título' }, { id: 'p', label: 'Preço (R$)' }, { id: 's', label: 'Estoque' }, { id: 'c', label: 'Categoria' }, { id: 'd', label: 'Descrição' }], async (f) => { if (await run(() => api('POST', '/api/seller/listings', { title: f.t, priceCents: brl(f.p), stock: Number(f.s || 0), category: f.c, description: f.d }), 'Anúncio criado (rascunho).')) seller(); }, 'Criar'),
    form('Enviar anúncio para aprovação', [{ id: 'id', label: 'ID do anúncio' }], async (f) => { if (await run(() => api('POST', `/api/seller/listings/${f.id}/submit`, {}), 'Enviado para aprovação.')) seller(); }, 'Enviar'));
  v.append(h('h2', {}, 'Pedidos para expedir'), list(os.items, ['id', 'title', 'qty', 'status', 'tracking']), form('Informar envio', [{ id: 'id', label: 'ID do item' }, { id: 'tr', label: 'Código de rastreio' }], async (f) => { if (await run(() => api('POST', `/api/seller/orders/${f.id}/ship`, { tracking: f.tr }), 'Envio informado.')) seller(); }, 'Enviar'));
  v.append(h('h2', {}, 'Disputas'), list(ds.items, ['id', 'kind', 'status']), form('Responder disputa', [{ id: 'id', label: 'ID da disputa' }, { id: 'm', label: 'Mensagem' }], async (f) => { if (await run(() => api('POST', `/api/seller/disputes/${f.id}/respond`, { message: f.m }), 'Resposta enviada.')) seller(); }, 'Responder'));
}
const enter = () => { $('login').hidden = true; $('view').hidden = false; return (KIND === 'b2b' ? b2b : seller)(); };
$('enter').addEventListener('click', () => { KIND = $('kind').value; TOK = $('tok').value.trim(); if (!TOK) return flash('Informe o token.', true); sessionStorage.setItem('pk', KIND); sessionStorage.setItem('pt', TOK); $('tok').value = ''; enter(); });
if (TOK) { $('kind').value = KIND; enter(); }

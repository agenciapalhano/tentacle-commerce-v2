// Kit de telas do Bloco 3: formularios, tabelas, abas verticais e SVG, tudo por nos de texto via h() (nada do servidor vira HTML; sem estilo em linha).
export function createKit({ h, api, S, flash, led, refresh }) {
  const WHEN = (iso) => { try { return new Date(iso).toLocaleString('pt-BR'); } catch { return ''; } };
  const has = (r) => (S.me?.roles ?? []).includes(r); const canW = () => has('owner') || has('member'); const canDecide = () => has('owner') || has('approver');
  const errText = (e) => { const d = e.info?.detail; return [e.message, d?.reason && d.reason !== e.message ? d.reason : null, d?.findings?.slice(0, 3).map((f) => f.message).join('; ')].filter(Boolean).join(' — '); };
  const run = async (fn, ok) => { try { flash(''); const r = await fn(); if (ok) flash(ok); return r; } catch (e) { flash(errText(e)); return undefined; } };
  const post = (p, b = {}) => api('POST', p, b); const get = (p) => api('GET', p); const redraw = () => refresh();
  const box = (title, ...kids) => h('section', { class: 'panel' }, title ? h('h2', {}, title) : null, ...kids);
  const pre = (t, id) => h('pre', { class: 'pre', id, tabindex: '0' }, typeof t === 'string' ? t : JSON.stringify(t, null, 2));
  const page = (title, lead, ...kids) => [h('h1', {}, title), lead ? h('p', { class: 'lead' }, lead) : null, ...kids];
  const rows = (items, render, empty) => (items?.length ? h('div', { class: 'rows' }, items.map(render)) : h('p', { class: 'muted' }, empty ?? 'Nada registrado ainda.'));
  const chip = (t, kind = 'idle') => led(kind, t);
  const kv = (o) => h('dl', { class: 'kv' }, Object.entries(o).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v === null || v === undefined ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v))]));
  const tbl = (items, cols, { empty, id } = {}) => (items?.length ? h('div', { class: 'tblwrap' }, h('table', { class: 'tbl', ...(id ? { id } : {}) }, h('thead', {}, h('tr', {}, cols.map(([l]) => h('th', { scope: 'col' }, l)))), h('tbody', {}, items.map((r) => h('tr', {}, cols.map(([, f]) => h('td', {}, f(r) ?? '—'))))))) : h('p', { class: 'muted' }, empty ?? 'Nada registrado ainda.'));
  const mk = (f, idp) => {
    const id = `${idp}-${f.n}`; const lab = (el) => h('label', { class: 'field' }, f.l, el);
    if (f.t === 'sel') return { id, f, el: lab(h('select', { id }, f.o.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return h('option', { value: v, ...(v === (f.d ?? '') ? { selected: '' } : {}) }, l); }))) };
    if (f.t === 'area' || f.t === 'json') return { id, f, el: lab(h('textarea', { id, rows: String(f.rows ?? 5), class: f.t === 'json' ? 'code' : '', spellcheck: 'false', placeholder: f.ph ?? '' }, f.t === 'json' && f.d !== undefined ? JSON.stringify(f.d, null, 2) : f.d ?? '')) };
    if (f.t === 'check') return { id, f, el: h('label', { class: 'field' }, h('input', { id, type: 'checkbox', ...(f.d ? { checked: '' } : {}) }), ` ${f.l}`) };
    return { id, f, el: lab(h('input', { id, type: f.t === 'num' ? 'number' : f.t === 'date' ? 'datetime-local' : 'text', step: f.step ?? 'any', autocomplete: 'off', placeholder: f.ph ?? '', value: f.d ?? '' })) };
  };
  const val = ({ id, f }) => { const el = document.getElementById(id); const raw = f.t === 'check' ? el.checked : el.value; if (f.t === 'num') return raw === '' ? undefined : Number(raw); if (f.t === 'json') { if (!raw.trim()) return undefined; try { return JSON.parse(raw); } catch (e) { throw Object.assign(new Error(`${f.l}: JSON inválido (${e.message})`), {}); } } if (f.t === 'list') return raw.split(',').map((x) => x.trim()).filter(Boolean); if (f.t === 'date') return raw ? new Date(raw).toISOString() : undefined; return typeof raw === 'string' ? (raw === '' ? undefined : raw) : raw; };
  // form: campos -> POST; resultado em <pre id=out-ID> ou onDone(res)
  function form({ id, title, fields, submit = 'Salvar', fn, ok, onDone, hint, disabled = false }) {
    const ms = fields.map((f) => mk(f.t === 'list' ? { ...f, t: 'text' } : f, id)); ms.forEach((m, i) => { m.f = fields[i]; }); const out = h('pre', { class: 'pre', id: `out-${id}`, hidden: '', tabindex: '0' });
    const go = () => run(async () => { const v = {}; for (const m of ms) { const x = val(m); if (x !== undefined) v[m.f.n] = x; } const r = await fn(v); if (onDone) onDone(r); else { out.hidden = false; out.textContent = typeof r === 'string' ? r : JSON.stringify(r, null, 2); } if (ok) flash(typeof ok === 'function' ? ok(r) : ok); if (!onDone) return r; return r; });
    return box(title, hint ? h('p', { class: 'muted' }, hint) : null, h('div', { class: 'formgrid' }, ms.map((m) => m.el)), disabled ? h('p', { class: 'muted' }, 'Somente leitura para o seu papel.') : h('button', { class: 'btn primary', id: `${id}-go`, onclick: go }, submit), out);
  }
  const btn = (label, fn, { id, cls = 'btn', ok } = {}) => h('button', { class: cls, ...(id ? { id } : {}), onclick: () => run(fn, ok) }, label);
  const menu = (items, cur, pick, label = 'Seções') => h('nav', { class: 'subnav', 'aria-label': label }, items.map(([id, name]) => h('button', { class: `subnav-i${id === cur ? ' on' : ''}`, 'data-tab': id, ...(id === cur ? { 'aria-current': 'page' } : {}), onclick: () => pick(id) }, name)));
  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, ...kids) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v)); for (const k of kids) e.append(k); return e; };
  const tabbed = (stateKey, title, lead, tabs) => async () => { const cur = S[stateKey] && tabs.some((t) => t[0] === S[stateKey]) ? S[stateKey] : tabs[0][0]; const body = await tabs.find((t) => t[0] === cur)[2](); return page(title, lead, h('div', { class: 'arc-layout' }, menu(tabs.map((t) => [t[0], t[1]]), cur, (id) => { S[stateKey] = id; redraw(); }, title), h('div', { class: 'arc-main' }, body))); };
  const note = (t) => h('p', { class: 'callout', role: 'status' }, t);
  return { tabbed, note, h, api, S, flash, led, WHEN, has, canW, canDecide, run, post, get, redraw, box, pre, page, rows, chip, kv, tbl, form, btn, menu, el, errText };
}

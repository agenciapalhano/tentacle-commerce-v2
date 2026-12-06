// Motor de templates Tentacle compativel com um SUBCONJUNTO de Liquid (implementacao PROPRIA, zero dependencias).
// NAO e o motor original da Nuvorafy (nao comprovado) nem LiquidJS; compatibilidade com Shopify limitada ao subconjunto documentado em docs/commerce-v01/THEME-ENGINE.md.
// Seguranca: sem acesso a prototipos/funcoes, limites de passos/saida/profundidade, escape HTML AUTOMATICO (filtro `raw` so para HTML do sistema).
const MAX_STEPS = 400_000; const MAX_OUT = 2_000_000; const MAX_DEPTH = 12; const MAX_LOOP = 5_000;
export class LiquidError extends Error { constructor(m) { super(m); this.code = 'TEMPLATE_ERROR'; } }
const has = (o, k) => o !== null && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
export class Safe { constructor(s) { this.s = String(s); } toString() { return this.s; } }
export const safe = (s) => new Safe(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---------- lexer
function lex(src) {
  const out = []; const re = /{%-?\s*raw\s*-?%}([\s\S]*?){%-?\s*endraw\s*-?%}|{{(-?)([\s\S]*?)(-?)}}|{%(-?)([\s\S]*?)(-?)%}/g; let last = 0; let m;
  const push = (t) => out.push(t);
  while ((m = re.exec(src))) {
    let text = src.slice(last, m.index); last = re.lastIndex;
    if (m[1] !== undefined) { push({ t: 'text', v: text }); push({ t: 'text', v: m[1] }); continue; }
    const lt = m[2] === '-' || m[5] === '-'; if (lt) text = text.replace(/\s+$/, ''); push({ t: 'text', v: text });
    if (m[3] !== undefined) { push({ t: 'out', v: m[3].trim(), rt: m[4] === '-' }); if (m[4] === '-') { const n = re.lastIndex; const mm = /^\s+/.exec(src.slice(n)); if (mm) re.lastIndex = last = n + mm[0].length; } }
    else { push({ t: 'tag', v: m[6].trim() }); if (m[7] === '-') { const n = re.lastIndex; const mm = /^\s+/.exec(src.slice(n)); if (mm) re.lastIndex = last = n + mm[0].length; } }
  }
  push({ t: 'text', v: src.slice(last) }); return out.filter((x) => x.t !== 'text' || x.v !== '');
}
// ---------- expressoes
function splitTop(s, sep) { const r = []; let cur = ''; let q = null; let d = 0; for (const ch of s) { if (q) { cur += ch; if (ch === q) q = null; continue; } if (ch === '"' || ch === "'") { q = ch; cur += ch; continue; } if (ch === '[') d++; if (ch === ']') d--; if (ch === sep && d === 0) { r.push(cur); cur = ''; } else cur += ch; } r.push(cur); return r; }
function parseValue(tok) {
  tok = tok.trim(); if (tok === '') return { k: 'lit', v: null };
  if (/^"[^"]*"$|^'[^']*'$/.test(tok)) return { k: 'lit', v: tok.slice(1, -1) };
  if (/^-?\d+(\.\d+)?$/.test(tok)) return { k: 'lit', v: Number(tok) };
  if (tok === 'true') return { k: 'lit', v: true }; if (tok === 'false') return { k: 'lit', v: false }; if (tok === 'nil' || tok === 'null') return { k: 'lit', v: null }; if (tok === 'empty' || tok === 'blank') return { k: 'empty' };
  const rg = /^\((.+)\.\.(.+)\)$/.exec(tok); if (rg) return { k: 'range', a: parseValue(rg[1]), b: parseValue(rg[2]) };
  const path = []; const re = /([A-Za-z_][\w-]*)|\[("[^"]*"|'[^']*'|[^\]]+)\]/g; let m; let pos = 0; while ((m = re.exec(tok))) { if (m.index !== pos && tok[pos] !== '.') throw new LiquidError(`expressao invalida: ${tok}`); pos = re.lastIndex; if (m[1]) path.push({ k: 'lit', v: m[1] }); else path.push(parseValue(m[2])); if (tok[pos] === '.') pos++; }
  if (!path.length || pos < tok.length) throw new LiquidError(`expressao invalida: ${tok}`); return { k: 'var', path };
}
function parseFilters(src) {
  const parts = splitTop(src, '|'); const base = parseValue(parts[0]); const filters = parts.slice(1).map((p) => { const i = p.indexOf(':'); const name = (i < 0 ? p : p.slice(0, i)).trim(); const args = i < 0 ? [] : splitTop(p.slice(i + 1), ',').map((a) => parseValue(a)); return { name, args }; }); return { base, filters };
}
const COND_RE = /\s+(and|or)\s+/;
function parseCond(src) {
  const parts = src.split(COND_RE); const node = { items: [], ops: [] };
  for (let i = 0; i < parts.length; i++) { if (i % 2) node.ops.push(parts[i]); else { const m = /^(.+?)\s+(==|!=|<>|<=|>=|<|>|contains)\s+(.+)$/.exec(parts[i].trim()); node.items.push(m ? { l: parseValue(m[1]), op: m[2], r: parseValue(m[3]) } : { l: parseValue(parts[i]) }); } }
  return node;
}
// ---------- parser
function parse(tokens) {
  let i = 0;
  function block(stops) {
    const nodes = [];
    while (i < tokens.length) {
      const t = tokens[i];
      if (t.t === 'text') { nodes.push({ type: 'text', v: t.v }); i++; continue; }
      if (t.t === 'out') { nodes.push({ type: 'out', e: parseFilters(t.v) }); i++; continue; }
      const [name, ...restArr] = t.v.split(/\s+/); const rest = t.v.slice(name.length).trim();
      if (stops.includes(name)) return { nodes, stop: name, rest };
      i++;
      switch (name) {
        case 'if': case 'unless': { const branches = []; let cur = { cond: parseCond(rest), neg: name === 'unless' }; let r; for (;;) { r = block(['elsif', 'else', 'endif', 'endunless']); cur.body = r.nodes; branches.push(cur); i++; if (r.stop === 'elsif') { cur = { cond: parseCond(r.rest) }; continue; } if (r.stop === 'else') { cur = { cond: null }; continue; } break; } nodes.push({ type: 'if', branches }); break; }
        case 'case': { const subj = parseValue(rest); const whens = []; let els = null; i--; i++; const first = block(['when', 'else', 'endcase']); let r = first; for (;;) { if (r.stop === 'when') { const vals = splitTop(r.rest.replace(/\s+or\s+/g, ','), ',').map(parseValue); const b = block(['when', 'else', 'endcase']); whens.push({ vals, body: b.nodes }); i++; r = b; if (b.stop === 'endcase') break; continue; } if (r.stop === 'else') { const b = block(['endcase']); els = b.nodes; i++; break; } if (r.stop === 'endcase') { i++; break; } break; } nodes.push({ type: 'case', subj, whens, els }); break; }
        case 'for': { const m = /^(\w+)\s+in\s+(.+?)((?:\s+(?:limit|offset):\s*\S+|\s+reversed)*)$/.exec(rest); if (!m) throw new LiquidError(`for invalido: ${rest}`); const opts = {}; for (const o of m[3].matchAll(/(limit|offset):\s*(\S+)/g)) opts[o[1]] = parseValue(o[2]); opts.reversed = /\breversed\b/.test(m[3]); const b = block(['else', 'endfor']); let els = null; if (b.stop === 'else') { i++; const b2 = block(['endfor']); els = b2.nodes; } i++; nodes.push({ type: 'for', v: m[1], coll: parseValue(m[2]), opts, body: b.nodes, els }); break; }
        case 'assign': { const m = /^([\w-]+)\s*=\s*([\s\S]+)$/.exec(rest); if (!m) throw new LiquidError('assign invalido'); nodes.push({ type: 'assign', n: m[1], e: parseFilters(m[2]) }); break; }
        case 'capture': { const b = block(['endcapture']); i++; nodes.push({ type: 'capture', n: rest, body: b.nodes }); break; }
        case 'comment': { block(['endcomment']); i++; break; }
        case 'break': nodes.push({ type: 'break' }); break; case 'continue': nodes.push({ type: 'continue' }); break;
        case 'render': case 'include': { const m = /^(?:"([^"]+)"|'([^']+)')\s*(?:,\s*([\s\S]*))?$/.exec(rest); if (!m) throw new LiquidError(`${name} invalido`); const args = {}; if (m[3]) for (const a of splitTop(m[3], ',')) { const mm = /^\s*([\w-]+)\s*:\s*([\s\S]+)$/.exec(a); if (mm) args[mm[1]] = parseValue(mm[2]); } nodes.push({ type: 'render', name: m[1] ?? m[2], args, isolated: name === 'render' }); break; }
        case 'section': { const m = /^(?:"([^"]+)"|'([^']+)')$/.exec(rest); if (!m) throw new LiquidError('section invalido'); nodes.push({ type: 'section', name: m[1] ?? m[2] }); break; }
        case 'increment': case 'decrement': nodes.push({ type: 'counter', n: rest, d: name === 'decrement' ? -1 : 1 }); break;
        case 'schema': block(['endschema']); i++; break; // metadado lido a parte (extractSchema)
        default: throw new LiquidError(`tag desconhecida: ${name}`);
      }
      void restArr;
    }
    return { nodes, stop: null };
  }
  const r = block([]); return r.nodes;
}
export function extractSchema(src) { const m = /{%-?\s*schema\s*-?%}([\s\S]*?){%-?\s*endschema\s*-?%}/.exec(src); if (!m) return null; try { return JSON.parse(m[1]); } catch { throw new LiquidError('schema JSON invalido'); } }
export const stripSchema = (src) => src.replace(/{%-?\s*schema\s*-?%}[\s\S]*?{%-?\s*endschema\s*-?%}/g, '');
const cache = new Map();
export function compile(src) { const k = src; let c = cache.get(k); if (!c) { c = parse(lex(src)); if (cache.size > 500) cache.clear(); cache.set(k, c); } return c; }
// ---------- filtros
const toS = (v) => (v === null || v === undefined ? '' : Array.isArray(v) ? v.join('') : String(v));
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const arr = (v) => (Array.isArray(v) ? v : v == null || v === '' ? [] : [v]);
const get = (o, k) => (has(o, k) ? o[k] : undefined);
export const FILTERS = {
  escape: (v) => esc(toS(v)), raw: (v) => (v instanceof Safe ? v : safe(esc(toS(v)))), /* raw so libera HTML ja marcado como seguro pelo sistema; texto do lojista continua escapado */ upcase: (v) => toS(v).toUpperCase(), downcase: (v) => toS(v).toLowerCase(), capitalize: (v) => { const s = toS(v); return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); },
  strip: (v) => toS(v).trim(), lstrip: (v) => toS(v).trimStart(), rstrip: (v) => toS(v).trimEnd(), strip_html: (v) => toS(v).replace(/<[^>]*>/g, ''), newline_to_br: (v) => toS(v).replace(/\r?\n/g, '<br>'),
  truncate: (v, n = 50, e = '...') => { const s = toS(v); return s.length > num(n) ? s.slice(0, Math.max(0, num(n) - toS(e).length)) + toS(e) : s; },
  truncatewords: (v, n = 15, e = '...') => { const w = toS(v).split(/\s+/); return w.length > num(n) ? `${w.slice(0, num(n)).join(' ')}${toS(e)}` : toS(v); },
  replace: (v, a, b) => toS(v).split(toS(a)).join(toS(b)), remove: (v, a) => toS(v).split(toS(a)).join(''), append: (v, a) => toS(v) + toS(a), prepend: (v, a) => toS(a) + toS(v),
  default: (v, d) => (v === null || v === undefined || v === '' || v === false || (Array.isArray(v) && !v.length) ? d : v), size: (v) => (typeof v === 'string' || Array.isArray(v) ? v.length : 0),
  join: (v, s = ' ') => arr(v).map(toS).join(toS(s)), split: (v, s) => toS(v).split(toS(s)), first: (v) => arr(v)[0], last: (v) => arr(v).at(-1), reverse: (v) => [...arr(v)].reverse(), uniq: (v) => [...new Set(arr(v))],
  sort: (v, k) => [...arr(v)].sort((a, b) => { const x = k ? get(a, k) : a; const y = k ? get(b, k) : b; return x < y ? -1 : x > y ? 1 : 0; }), map: (v, k) => arr(v).map((x) => get(x, toS(k))), where: (v, k, val) => arr(v).filter((x) => (val === undefined ? Boolean(get(x, toS(k))) : get(x, toS(k)) === val)),
  plus: (a, b) => num(a) + num(b), minus: (a, b) => num(a) - num(b), times: (a, b) => num(a) * num(b), divided_by: (a, b) => (num(b) === 0 ? 0 : Number.isInteger(num(b)) && Number.isInteger(num(a)) ? Math.floor(num(a) / num(b)) : num(a) / num(b)), modulo: (a, b) => (num(b) === 0 ? 0 : num(a) % num(b)),
  round: (v, d = 0) => { const p = 10 ** num(d); return Math.round(num(v) * p) / p; }, floor: (v) => Math.floor(num(v)), ceil: (v) => Math.ceil(num(v)), abs: (v) => Math.abs(num(v)),
  money: (v) => v===null?'Preço sob consulta':`R$ ${(num(v) / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`, // centavos -> BRL
  date: (v, f = '%d/%m/%Y') => { const d = new Date(v); if (Number.isNaN(d.getTime())) return ''; const p = (n) => String(n).padStart(2, '0'); return toS(f).replace(/%Y/g, d.getUTCFullYear()).replace(/%m/g, p(d.getUTCMonth() + 1)).replace(/%d/g, p(d.getUTCDate())).replace(/%H/g, p(d.getUTCHours())).replace(/%M/g, p(d.getUTCMinutes())); },
  json: (v) => safe(JSON.stringify(v ?? null).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026')), url_encode: (v) => encodeURIComponent(toS(v)),
  handleize: (v) => toS(v).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''),
};
// ---------- render
const BRK = Symbol('break'); const CNT = Symbol('continue');
function truthy(v) { return !(v === null || v === undefined || v === false); }
export function render(src, scope = {}, { snippets = {}, sections = null, filters = {}, maxOut = MAX_OUT } = {}) {
  const st = { steps: 0, out: 0, snippets, sections, filters: { ...FILTERS, ...filters }, counters: {} };
  const ctxStack = [{ ...scope }];
  const lookup = (name) => { for (let i = ctxStack.length - 1; i >= 0; i--) if (has(ctxStack[i], name)) return ctxStack[i][name]; return undefined; };
  const step = () => { if (++st.steps > MAX_STEPS) throw new LiquidError('limite de passos excedido'); };
  const ev = (n, local) => {
    step(); if (n.k === 'lit') return n.v; if (n.k === 'empty') return EMPTY; if (n.k === 'range') { const a = num(ev(n.a, local)); const b = num(ev(n.b, local)); if (b - a > MAX_LOOP) throw new LiquidError('intervalo grande demais'); const r = []; for (let x = a; x <= b; x++) r.push(x); return r; }
    let cur; const [h, ...tl] = n.path; const hk = ev(h, local); cur = has(local, hk) ? local[hk] : lookup(hk);
    for (const p of tl) { const k = ev(p, local); if (cur === null || cur === undefined) return undefined; if (k === 'size' && (Array.isArray(cur) || typeof cur === 'string')) cur = cur.length; else if (k === 'first' && Array.isArray(cur)) cur = cur[0]; else if (k === 'last' && Array.isArray(cur)) cur = cur.at(-1); else if (Array.isArray(cur) && Number.isInteger(k)) cur = cur[k < 0 ? cur.length + k : k]; else if (has(cur, k)) cur = cur[k]; else return undefined; }
    return cur;
  };
  const EMPTY = Symbol('empty');
  const isEmpty = (v) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !(v instanceof Safe) && !Array.isArray(v) && !Object.keys(v ?? {}).length);
  const cmp = (c, local) => { const l = ev(c.l, local); if (!c.op) return truthy(l); const r = ev(c.r, local); const eq = (a, b) => (b === EMPTY ? isEmpty(a) : a === EMPTY ? isEmpty(b) : (a instanceof Safe ? a.s : a) === (b instanceof Safe ? b.s : b)); switch (c.op) { case '==': return eq(l, r); case '!=': case '<>': return !eq(l, r); case '<': return l < r; case '>': return l > r; case '<=': return l <= r; case '>=': return l >= r; case 'contains': return Array.isArray(l) ? l.includes(r) : typeof l === 'string' ? l.includes(toS(r)) : false; default: return false; } };
  const cond = (node, local) => { let res = cmp(node.items[0], local); for (let i = 0; i < node.ops.length; i++) { const nx = cmp(node.items[i + 1], local); res = node.ops[i] === 'and' ? res && nx : res || nx; } return res; };
  const applyF = (e, local) => { let v = ev(e.base, local); for (const f of e.filters) { const fn = st.filters[f.name]; if (!fn || typeof fn !== 'function') throw new LiquidError(`filtro desconhecido: ${f.name}`); step(); v = fn(v instanceof Safe && f.name !== 'raw' && f.name !== 'escape' ? v.s : v, ...f.args.map((a) => ev(a, local))); if (v === EMPTY) v = ''; } return v; };
  const emit = (buf, s) => { st.out += s.length; if (st.out > maxOut) throw new LiquidError('limite de saida excedido'); buf.push(s); };
  function run(nodes, local, buf, depth) {
    if (depth > MAX_DEPTH) throw new LiquidError('profundidade excedida');
    for (const n of nodes) {
      step();
      switch (n.type) {
        case 'text': emit(buf, n.v); break;
        case 'out': { const v = applyF(n.e, local); emit(buf, v instanceof Safe ? v.s : esc(toS(typeof v === 'object' && v !== null && !Array.isArray(v) ? '' : v))); break; }
        case 'assign': local[n.n] = applyF(n.e, local); break;
        case 'capture': { const b2 = []; run(n.body, local, b2, depth + 1); local[n.n] = safe(b2.join('')); break; }
        case 'if': { let done = false; for (const b of n.branches) { const ok = b.cond === null ? true : (b.neg ? !cond(b.cond, local) : cond(b.cond, local)); if (ok) { const r = run(b.body, local, buf, depth + 1); if (r) return r; done = true; break; } } void done; break; }
        case 'case': { const s = ev(n.subj, local); let hit = false; for (const w of n.whens) if (w.vals.some((v) => ev(v, local) === s)) { const r = run(w.body, local, buf, depth + 1); if (r) return r; hit = true; break; } if (!hit && n.els) { const r = run(n.els, local, buf, depth + 1); if (r) return r; } break; }
        case 'for': { let coll = ev(n.coll, local); coll = coll === EMPTY || coll == null ? [] : Array.isArray(coll) ? coll : typeof coll === 'object' ? Object.values(coll) : []; if (n.opts.offset) coll = coll.slice(num(ev(n.opts.offset, local))); if (n.opts.limit) coll = coll.slice(0, num(ev(n.opts.limit, local))); if (n.opts.reversed) coll = [...coll].reverse(); if (coll.length > MAX_LOOP) throw new LiquidError('laco grande demais');
          if (!coll.length && n.els) { const r = run(n.els, local, buf, depth + 1); if (r) return r; break; }
          const prev = local[n.v]; const prevF = local.forloop; for (let i = 0; i < coll.length; i++) { local[n.v] = coll[i]; local.forloop = { index: i + 1, index0: i, first: i === 0, last: i === coll.length - 1, length: coll.length, rindex: coll.length - i }; const r = run(n.body, local, buf, depth + 1); if (r === BRK) break; if (r === CNT) continue; if (r) return r; } if (prev === undefined) delete local[n.v]; else local[n.v] = prev; local.forloop = prevF; break; }
        case 'break': return BRK; case 'continue': return CNT;
        case 'counter': { st.counters[n.n] = (st.counters[n.n] ?? (n.d > 0 ? -1 : 0)) + n.d; if (n.d > 0) st.counters[n.n] = st.counters[n.n]; emit(buf, String(n.d > 0 ? st.counters[n.n] + 0 : st.counters[n.n])); break; }
        case 'render': { const src2 = st.snippets[n.name]; if (typeof src2 !== 'string') throw new LiquidError(`snippet inexistente: ${n.name}`); const args = {}; for (const [k, v] of Object.entries(n.args)) args[k] = ev(v, local); const inner = n.isolated ? args : { ...local, ...args }; run(compile(stripSchema(src2)), inner, buf, depth + 1); break; }
        case 'section': { if (typeof st.sections !== 'function') break; const out = st.sections(n.name, local); if (out) emit(buf, String(out)); break; }
        default: break;
      }
    }
    return null;
  }
  const buf = []; run(compile(src), {}, buf, 0); return buf.join('');
}
export const escapeHtml = esc;

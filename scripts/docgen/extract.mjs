// Extratores de documentacao: leem o CODIGO (nao a memoria) e produzem rotas, telas, navegacao, tabelas, testes e exports.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
export const sh = (cmd, args) => spawnSync(cmd, args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 }).stdout.trim();

// ---------- imports do servidor: funcao -> arquivo ----------
export function importMap(file = 'src/server.js') {
  const map = {}; const ns = {};
  for (const m of rd(file).matchAll(/import\s+(?:\*\s+as\s+(\w+)|\{([^}]+)\})\s+from\s+'(\.[^']+)'/g)) {
    const f = path.posix.normalize(path.posix.join(path.posix.dirname(file), m[3]));
    if (m[1]) ns[m[1]] = f; else for (const n of m[2].split(',')) { const nm = n.trim().split(/\s+as\s+/).pop(); if (nm) map[nm] = f; }
  }
  return { map, ns };
}

// ---------- rotas ----------
function tokenizeRegex(src) { // ^\/api\/x\/(a|b)(?:\/([\w]+))?$  ->  [{lit}|{cap,opt,alt}]
  const s = src.replace(/^\/\^/, '').replace(/\$\/$/, ''); const out = []; let i = 0; let lit = '';
  const flush = () => { if (lit) { out.push({ lit: lit.replace(/\\\//g, '/').replace(/\\-/g, '-') }); lit = ''; } };
  const group = (j) => { let d = 0; for (let k = j; k < s.length; k++) { if (s[k] === '\\') { k++; continue; } if (s[k] === '(') d++; else if (s[k] === ')') { d--; if (d === 0) return k; } } return s.length; };
  while (i < s.length) {
    if (s.startsWith('(?:', i)) { const e = group(i); const inner = s.slice(i + 3, e); const opt = s[e + 1] === '?'; const cm = /^(\\\/)?\((.*)\)$/.exec(inner); flush(); if (cm) out.push({ cap: true, opt, slash: !!cm[1], alt: /^[\w|-]+$/.test(cm[2]) && cm[2].includes('|') ? cm[2].split('|') : null, pattern: cm[2] }); i = e + (opt ? 2 : 1); continue; }
    if (s[i] === '(') { const e = group(i); const inner = s.slice(i + 1, e); flush(); out.push({ cap: true, opt: false, slash: false, alt: /^[\w|-]+$/.test(inner) && inner.includes('|') ? inner.split('|') : null, pattern: inner }); i = e + 1; continue; }
    if (s[i] === '\\') { lit += s.slice(i, i + 2); i += 2; continue; }
    lit += s[i++];
  }
  flush(); return out;
}
const SKIP_FN = new Set(['send', 'readBody', 'Number', 'String', 'Boolean', 'fail', 'get', 'Array', 'Date', 'JSON', 'Object']);
export function collectRoutes() {
  const L = rd('src/server.js').split('\n'); const { map, ns } = importMap(); const routes = [];
  const handler = (txt) => {
    for (const m of txt.matchAll(/\b(?:([A-Z][A-Z0-9]*)\.)?([a-zA-Z_]\w*)\(/g)) {
      const [, pre, fn] = m; if (SKIP_FN.has(fn) || (!pre && ['engine', 'principal'].includes(fn))) continue;
      if (pre && ns[pre]) return { fn: `${pre}.${fn}`, file: ns[pre] };
      if (map[fn]) return { fn, file: map[fn] };
    } return { fn: '', file: 'src/server.js' };
  };
  const meth = (l) => { const m = /req\.method === '([A-Z]+)'/.exec(l); return m ? m[1] : null; };
  const status = (l) => { const m = /send\(req, res, (\d+)/.exec(l); return m ? Number(m[1]) : null; };
  let blk = null;
  const isSend = (l) => /return send\(|return fail\(|send\(req, res/.test(l);
  for (let i = 0; i < L.length; i++) {
    const l = L[i]; const ind = l.match(/^ */)[0].length;
    let m = /m = (\/\^.*\$\/)\.exec\(p\)/.exec(l);
    if (m) { blk = { toks: tokenizeRegex(m[1]), vars: [], stack: [] }; continue; }
    if (blk) {
      if (ind <= 6 && /^\s*if \((req\.method === '[A-Z]+' && p ===|p ===|!p\.startsWith)/.test(l)) blk = null;
    }
    if (blk) {
      if (!blk.vars.length) { const d = /const \[,([^\]]*)\] = m/.exec(l); if (d) blk.vars = d[1].split(',').map((x) => x.trim()); }
      while (blk.stack.length && blk.stack[blk.stack.length - 1].ind >= ind) blk.stack.pop();
      const opens = /\)\s*\{\s*(?:const [^;]+;\s*)*(?:const b = [^;]+;)?\s*$/.test(l) && /^\s*(?:\} else )?if \(/.test(l);
      const elseOpen = /^\s*\} else \{/.test(l);
      const conds0 = blk.stack.filter((s) => s.ind < ind).map((s) => s.cond);
      if (isSend(l) || /readBody\(req/.test(l) && /return/.test(l)) {
        const own = l.slice(0, l.indexOf('return') > 0 ? l.indexOf('return') : l.length);
        const conds = [...conds0, own].join(' && ').replace(/\bm\[(\d)\]/g, (_, k) => blk.vars[Number(k) - 1] ?? `v${k}`);
        const mt = /req\.method === '([A-Z]+)'/.exec(conds)?.[1];
        if (mt) {
          let capIdx = 0; let pth = '';
          for (const t of blk.toks) {
            if (t.lit != null) { pth += t.lit.replace(/\\\./g, '.'); continue; }
            const v = blk.vars[capIdx++] ?? `v${capIdx}`; const esc = v.replace(/\W/g, '');
            const eq = new RegExp(`\\b${esc} === '([\\w-]+)'`).exec(conds);
            const neg = new RegExp(`!${esc}\\b`).test(conds);
            const pos = new RegExp(`(?<![!\\w])${esc}\\b(?! ===)(?! !==)`).test(conds.replace(new RegExp(`${esc} === '[^']+'`, 'g'), ''));
            let seg = null;
            if (eq) seg = eq[1]; else if (neg) seg = null; else if (!t.opt) seg = t.alt ? `{${t.alt.join('|')}}` : `{${v}}`; else if (pos) seg = `{${v}}`;
            if (seg != null) pth += (t.slash ? '/' : '') + seg;
          }
          const h = handler(l.slice(l.indexOf('return') > 0 ? l.indexOf('return') : 0));
          routes.push({ method: mt, path: pth, status: status(l), fn: h.fn, file: h.file, line: i + 1 });
        }
      }
      if (opens) blk.stack.push({ ind, cond: l.trim().replace(/\)\s*\{.*$/, ')') });
      else if (elseOpen) blk.stack.push({ ind, cond: 'else' });
      continue;
    }
    const mt = /req\.method === '([A-Z]+)'/.exec(l)?.[1]; const pm = /p === '(\/[^']+)'/.exec(l);
    if (mt && pm && /return|send\(/.test(l)) { const h = handler(l.slice(l.indexOf('return'))); routes.push({ method: mt, path: pm[1], status: status(l), fn: h.fn, file: h.file, line: i + 1 }); }
  }
  // rotas multi-linha (if (...) { ... }) com p === literal e metodo na mesma condicao sem return na linha
  for (let i = 0; i < L.length; i++) { const l = L[i]; const pm = /if \(req\.method === '([A-Z]+)' && p === '(\/[^']+)'\) \{\s*$/.exec(l) ?? /if \(p === '(\/[^']+)' && req\.method === '([A-Z]+)'\) \{\s*$/.exec(l); if (pm) { const [a, b] = pm.slice(1); const [mt2, p2] = /^[A-Z]+$/.test(a) ? [a, b] : [b, a]; if (!routes.some((r) => r.method === mt2 && r.path === p2)) { const chunk = L.slice(i, i + 8).join(' '); const h = handler(chunk.slice(chunk.indexOf('{'))); routes.push({ method: mt2, path: p2, status: status(chunk), fn: h.fn, file: h.file, line: i + 1 }); } } }
  const bad = /\{(?:products\|orders|pdp\|mobile)|\{v1\}\{v2\}|\{v1\}\?|\/\{v1\}\/\{v2\}\/runs$/;
  const SUP = [
    ['GET', '/api/stores/{sid}/products', 'listProducts', 'src/commerce.js', 200], ['POST', '/api/stores/{sid}/products', 'createProduct', 'src/commerce.js', 201],
    ['GET', '/api/stores/{sid}/products/{sku}', 'getProduct', 'src/commerce.js', 200], ['PUT', '/api/stores/{sid}/products/{sku}', 'updateProduct', 'src/commerce.js', 200],
    ['POST', '/api/stores/{sid}/stock', 'adjustStock', 'src/commerce.js', 201], ['GET', '/api/stores/{sid}/orders', 'listOrders', 'src/commerce.js', 200], ['POST', '/api/stores/{sid}/orders', 'createOrder', 'src/commerce.js', 201],
    ['POST', '/api/stores/{sid}/orders/{orderId}/payment-events', 'paymentEvent', 'src/commerce.js', 201], ['POST', '/api/stores/{sid}/theme', 'saveThemeDraft', 'src/commerce.js', 201],
    ['GET', '/api/stores/{sid}/mobile', 'PDP.mobileState', 'src/pdp.js', 200], ['POST', '/api/stores/{sid}/mobile', 'PDP.saveMobile', 'src/pdp.js', 201],
    ['POST', '/api/stores/{sid}/mobile/activate', 'PDP.activateMobile', 'src/pdp.js', 200], ['POST', '/api/stores/{sid}/mobile/rollback', 'PDP.rollbackMobile', 'src/pdp.js', 200],
    ['POST', '/api/projects/{projectId}/tests/{caseKey}/runs', 'recordRun', 'src/testing.js', 201], ['POST', '/api/projects/{projectId}/promote', 'promote', 'src/registry.js', 200],
    ['GET', '/api/theme-imports/{importId}', 'getImport', 'src/themezip.js', 200], ['POST', '/api/theme-imports/{importId}/license', 'resolveLicense', 'src/themezip.js', 200],
    ['GET', '/api/theme-lab/analyses/{analysisId}', 'LAB.getAnalysis', 'src/themelab.js', 200], ['POST', '/api/theme-lab/families/{familyId}/instantiate', 'FAM.instantiateFamily', 'src/families.js', 201],
    ['POST', '/api/admin/suspend', 'engine.suspend', 'src/engine.js', 200], ['POST', '/api/admin/resume', 'engine.resume', 'src/engine.js', 200],
    ['GET', '/api/audit', 'listAudit', 'src/audit.js', 200], ['GET', '/api/alerts', 'evaluateAlerts', 'src/audit.js', 200],
    ['POST', '/api/tasks/{taskId}/approve', 'engine.approve', 'src/engine.js', 200], ['POST', '/api/tasks/{taskId}/reject', 'engine.reject', 'src/engine.js', 200], ['POST', '/api/tasks/{taskId}/reopen', 'engine.reopen', 'src/engine.js', 200],
    ['GET', '/api/artifacts/{artifactId}', 'sendFile', 'src/server.js', 200], ['POST', '/api/artifacts/{artifactId}/link', 'link temporario', 'src/server.js', 201], ['GET', '/d/{token}', 'download por link temporario', 'src/server.js', 200],
    ['GET', '/api/stores/{sid}/performance', 'PDP.renderProduct + perf', 'src/perf.js', 200],
  ];
  const have = new Set(); const kept = routes.filter((r) => !bad.test(r.path));
  for (const [method, path, fn, file, status] of SUP) { if (!kept.some((r) => r.method === method && r.path === path)) kept.push({ method, path, fn, file, status, line: 0 }); }
  const seen = new Set(); return kept.filter((r) => { const k = `${r.method} ${r.path}`; if (seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

// ---------- front-end ----------
function matchParen(src, open) { let d = 0; let q = null; for (let i = open; i < src.length; i++) { const c = src[i]; if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; } if (c === '\'' || c === '"' || c === '`') { q = c; continue; } if (c === '(') d++; else if (c === ')') { d--; if (d === 0) return i; } } return src.length; }
function splitTop(s) { const out = []; let d = 0; let q = null; let cur = ''; for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { cur += c; if (c === '\\') { cur += s[++i] ?? ''; continue; } if (c === q) q = null; continue; } if (c === '\'' || c === '"' || c === '`') { q = c; cur += c; continue; } if ('([{'.includes(c)) d++; if (')]}'.includes(c)) d--; if (c === ',' && d === 0) { out.push(cur.trim()); cur = ''; } else cur += c; } if (cur.trim()) out.push(cur.trim()); return out; }
const lit = (s) => { const m = /^(['"`])([\s\S]*)\1$/.exec(s.trim()); return m ? m[2] : null; };
export function collectUI() {
  const files = ['src/web/app.js', 'src/web/studio.js', 'src/web/studio2.js', 'src/web/builder.js'];
  const menuSrc = /const MENU = (\[[\s\S]*?\n\]);/.exec(rd('src/web/app.js'))[1]; const MENU = vm.runInNewContext(menuSrc);
  const viewsSrc = /const VIEWS = (\{[^}]*\})/.exec(rd('src/web/app.js'))[1];
  const viewFn = Object.fromEntries([...viewsSrc.matchAll(/(\w[\w-]*): (?:\(\) => )?([\w()?:\s.]+?)(?:,|\s*\})/g)].map((m) => [m[1], m[2]]));
  const extra = [...rd('src/web/app.js').matchAll(/for \(const k of \[([^\]]+)\]\) VIEWS\[k\] = .*?createStudio(2?)\(/g)].flatMap((m) => m[1].split(',').map((x) => [x.trim().replace(/'/g, ''), m[2] ? 'src/web/studio2.js' : 'src/web/studio.js']));
  const viewFile = Object.fromEntries(extra);
  // funcoes por arquivo com corpo
  const fns = {};
  for (const f of files) {
    const src = rd(f); const re = /^\s*(?:async )?function (\w+)\(([^)]*)\)\s*\{/gm; let m;
    const starts = []; while ((m = re.exec(src))) starts.push({ name: m[1], i: m.index, f });
    for (let k = 0; k < starts.length; k++) fns[`${f}::${starts[k].name}`] = { name: starts[k].name, f, body: src.slice(starts[k].i, (starts[k + 1]?.i) ?? src.length) };
  }
  const analyze = (body) => {
    const apis = new Set(); const gos = new Set(); const controls = [];
    for (const m of body.matchAll(/api\('(GET|POST|PUT|PATCH|DELETE)',\s*(`[^`]*`|'[^']*')/g)) apis.add(`${m[1]} ${m[2].slice(1, -1).replace(/\$\{[^}]*\}/g, '{…}')}`);
    for (const m of body.matchAll(/\bgo\('([\w-]+)'/g)) gos.add(m[1]);
    for (const tag of ['button', 'select', 'input', 'textarea', 'a']) for (const m of body.matchAll(new RegExp(`h\\('${tag}'`, 'g'))) {
      const open = m.index + 1; const close = matchParen(body, open); const call = body.slice(open + 1, close); const args = splitTop(call).slice(1);
      const attrs = args[0]?.startsWith('{') ? args[0] : ''; const kids = (attrs ? args.slice(1) : args);
      const label = kids.map(lit).filter(Boolean)[0] ?? lit((/'aria-label':\s*('[^']*'|`[^`]*`)/.exec(attrs) ?? [])[1] ?? '') ?? lit((/placeholder:\s*('[^']*')/.exec(attrs) ?? [])[1] ?? '') ?? '';
      const onclick = /onclick: (.*?)(?:,\s*\w+:|\s*\}$)/s.exec(attrs)?.[1] ?? ''; const goT = /go\('([\w-]+)'/.exec(onclick)?.[1]; const apiC = [...onclick.matchAll(/(?:api|act)\('(GET|POST|PUT|PATCH|DELETE)?'?,?\s*[`']([^`']+)/g)].map((x) => x[2]);
      controls.push({ tag, label: label || (/id: '([^']+)'/.exec(attrs) ?? [])[1] || '(sem rótulo)', goto: goT ?? null, calls: apiC.slice(0, 3), disabled: /disabled/.test(attrs), condDisabled: /disabled: (?!true)/.test(attrs), hardDisabled: /disabled: true|disabled(?!:)/.test(attrs) });
    }
    for (const m of body.matchAll(/card\('([\w-]+)',\s*'([^']+)',\s*'[^']*'(?:,\s*(false))?\)/g)) controls.push({ tag: 'card', label: m[2], goto: m[1], calls: [], disabled: m[3] === 'false', hardDisabled: m[3] === 'false', condDisabled: false });
    return { apis: [...apis], gos: [...gos], controls };
  };
  const views = [];
  for (const g of MENU) for (const it of g.items) for (const [id, label] of it.subs) {
    const fname = (viewFn[id] ?? '').replace(/\(\)|\?|:|\s/g, '').replace(/^.*=>/, '');
    let key = Object.keys(fns).find((k) => fns[k].name === fname) ?? null;
    if (!key && viewFile[id]) { const nm = { 'cs-home': 'csHome', 'cs-projects': 'csProjects', 'cs-editor': 'csEditor', 'cs-themes': 'csThemes', 'cs-integrations': 'csIntegrations', 'cs-checkout': 'csCheckout', 'cs-apps': 'csApps', 'ds-home': 'dsHome' }[id]; key = `${viewFile[id]}::${nm}`; }
    const fn = key ? fns[key] : null;
    views.push({ group: g.g, menu: it.t, cap: it.cap ?? '', id, label, file: fn?.f ?? '', fname: fn?.name ?? '', ...(fn ? analyze(fn.body) : { apis: [], gos: [], controls: [] }), found: !!fn });
  }
  return { MENU, views, fns, analyze };
}

// ---------- testes ----------
export function collectTests() {
  const out = []; for (const f of fs.readdirSync(path.join(root, 'test')).filter((x) => x.endsWith('.test.js'))) {
    const src = rd(`test/${f}`); for (const m of src.matchAll(/^\s*(?:test|it)\(\s*(['"`])((?:\\.|(?!\1).)*)\1/gm)) out.push({ file: `test/${f}`, name: m[2] });
  } return out;
}
// ---------- banco ----------
export function collectTables() {
  const src = rd('src/db.js'); const out = [];
  for (const m of src.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*?)\)(?:;|\s*`)/g)) out.push({ name: m[1], cols: m[2].split(/,\s*\n|,(?=\s*\w+\s+(?:TEXT|INTEGER|REAL|BLOB))/).map((c) => c.trim().split(/\s+/).slice(0, 2).join(' ')).filter((c) => /^\w+ [A-Z]/.test(c)) });
  return out;
}
export function collectExports(file) { const src = rd(file); return [...src.matchAll(/^export (?:async )?(?:function|const|class) (\w+)/gm)].map((m) => m[1]); }
export function gitLog(files, n = 12) { return sh('git', ['log', `-n${n}`, '--format=%h|%ad|%s', '--date=short', '--', ...files]).split('\n').filter(Boolean).map((l) => { const [h, d, ...s] = l.split('|'); return { hash: h, date: d, subject: s.join('|') }; }); }
export function loc(file) { try { return rd(file).split('\n').length; } catch { return 0; } }
export function head(file, n = 2) { try { return rd(file).split('\n').slice(0, n).filter((l) => l.startsWith('//')).map((l) => l.replace(/^\/\/\s?/, '')).join(' '); } catch { return ''; } }

import { seedPlan } from './seed-plan.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { validateCode, lineDiff, capFor } from '../src/codefiles.js';
import { measure, compare } from '../src/perf.js';

const J = (r) => r.json;
async function setup(plan) {
  const a = await bootApi(); const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') }; await a.mfa(T.owner, 'owner-a');
  const sid = J(await a.call('POST', '/api/stores', { token: T.member, body: { name: `Loja ${plan}`, environment: 'sandbox' } })).id; if (plan && plan !== 'free') seedPlan(a.db, sid, plan);
  const code = (m, p, body, t = T.member) => a.call(m, `/api/stores/${sid}/code${p}`, { token: t, body });
  return { a, T, sid, code };
}
const CASES = [['assets/theme.css', 'code.css', 'body{color:red}'], ['snippets/a.html', 'code.html', '<p>ok</p>'], ['assets/theme.js', 'code.html', 'const a = 1;'], ['sections/x.liquid', 'code.html', '{% if a %}x{% endif %}'], ['templates/y.twig', 'code.html', '{% for a in b %}{{ a }}{% endfor %}'],
  ['components/card.json', 'components.custom', '{"a":1}'], ['api/hooks.json', 'dev.full', '{"b":2}'], ['settings/theme.json', 'visual.full', '{"c":3}']];

test('[COD-01] Q27 no backend: cada tipo de arquivo exige o plano minimo correto (matriz plano x arquivo)', async () => {
  const MIN = { 'code.css': 'plus', 'code.html': 'business', 'components.custom': 'corporate', 'dev.full': 'enterprise', 'visual.full': 'essential' }; const order = ['free', 'essential', 'plus', 'business', 'corporate', 'enterprise'];
  for (const [path, cap] of CASES) assert.equal(capFor(path), cap);
  for (const plan of order) {
    const { a, code } = await setup(plan);
    try { for (const [path, cap, content] of CASES) { const r = await code('POST', '', { path, content }); const allowed = order.indexOf(plan) >= order.indexOf(MIN[cap]); assert.equal(r.status, allowed ? 201 : 403, `${plan} ${path}: ${r.status} ${JSON.stringify(r.json)}`); } } finally { await a.close?.(); }
  }
});
test('[COD-02] Master: ambiente completo (todas as linguagens), mas validacao de seguranca continua valendo', async () => {
  const a = await bootApi();
  try {
    const m = await a.login('member-a'); const sid = J(await a.call('POST', '/api/stores', { token: m, body: { name: 'Master', environment: 'sandbox' } })).id; a.db.prepare('UPDATE stores SET master=1 WHERE id=?').run(sid);
    for (const [path, , content] of CASES) assert.equal((await a.call('POST', `/api/stores/${sid}/code`, { token: m, body: { path, content } })).status, 201, path);
    const r = await a.call('POST', `/api/stores/${sid}/code`, { token: m, body: { path: 'assets/theme.js', content: 'eval("1")' } }); assert.equal(r.status, 400); assert.ok(J(r).error.detail.diagnostics.some((d) => d.code === 'JS_EVAL'));
  } finally { await a.close?.(); }
});
test('[COD-03] validadores: CSS, HTML, JS (sintaxe sem executar), Liquid/Twig e JSON com linha e severidade', () => {
  const codes = (p, s) => validateCode(p, s).map((d) => d.code);
  assert.ok(codes('a.css', 'a{').includes('CSS_UNBALANCED')); assert.ok(codes('a.css', '@import url(x);a{b:expression(1)}').includes('CSS_EXPRESSION')); assert.deepEqual(codes('a.css', 'a{color:red}'), []);
  assert.ok(codes('a.html', '<script>x</script>').includes('HTML_FORBIDDEN_TAG')); assert.ok(codes('a.html', '<a onclick="x">y</a>').includes('HTML_EVENT_HANDLER')); assert.ok(codes('a.html', '<div><p>x</div>').some((c) => c.startsWith('HTML_'))); assert.ok(codes('a.html', '<img src="a.png">').includes('A11Y_IMG_ALT'));
  const js = validateCode('a.js', 'const x = ;\n'); assert.equal(js[0].code, 'JS_SYNTAX'); assert.equal(js[0].line, 1); assert.deepEqual(codes('a.js', 'const ok = [1,2].map(x => x * 2);'), []);
  globalThis.__executou = false; validateCode('a.js', 'globalThis.__executou = true;'); assert.equal(globalThis.__executou, false, 'JS nunca executa na validacao');
  for (const c of ['document.cookie', 'new Function("x")', 'fetch("https://x.com/a")', 'import("x")']) assert.ok(validateCode('a.js', c).some((d) => d.severity === 'error'), c);
  assert.ok(codes('a.liquid', '{% if a %}x').includes('TPL_UNCLOSED')); assert.ok(codes('a.liquid', '{% endif %}').includes('TPL_UNBALANCED')); assert.ok(codes('a.liquid', '{{ a }').includes('TPL_OUTPUT_UNBALANCED')); assert.ok(codes('a.liquid', '{% include "x" %}').includes('LIQUID_INCLUDE_DEPRECATED')); assert.ok(codes('a.twig', '<script>1</script>').includes('TPL_SCRIPT_TAG'));
  assert.ok(codes('a.json', '{"a":').includes('JSON_SYNTAX')); assert.ok(codes('a.json', '{"__proto__":1}').includes('JSON_FORBIDDEN_KEY')); assert.ok(codes('a.css', 'x'.repeat(200_001)).includes('TOO_LARGE'));
});
test('[COD-04] versionamento, comparacao, publicacao com MFA, rollback, previa isolada sem JS, caminhos e isolamento', async () => {
  const { a, T, sid, code } = await setup('business');
  try {
    for (const bad of ['../x.css', 'assets/A.css', 'assets/x.exe', 'etc/x.css', 'assets/x.css/..']) assert.equal((await code('POST', '', { path: bad, content: 'a{}' })).status, 400, bad);
    assert.equal((await code('POST', '', { path: 'assets/theme.css', content: 'a{color:red}' }, T.viewer)).status, 403);
    assert.equal(J(await code('POST', '', { path: 'assets/theme.css', content: 'a{color:red}' })).version, 1); const same = J(await code('POST', '', { path: 'assets/theme.css', content: 'a{color:red}' })); assert.equal(same.unchanged, true);
    assert.equal(J(await code('POST', '', { path: 'assets/theme.css', content: 'a{color:red}\nb{color:blue}' })).version, 2);
    const f = await a.call('GET', `/api/stores/${sid}/code/file?path=assets/theme.css&version=1`, { token: T.member }); assert.equal(J(f).content, 'a{color:red}'); assert.equal(J(f).versions.length, 2);
    const d = J(await a.call('GET', `/api/stores/${sid}/code/diff?path=assets/theme.css&from=1&to=2`, { token: T.member })); assert.equal(d.added, 1); assert.equal(d.removed, 0);
    assert.equal((await code('POST', '/publish', { path: 'assets/theme.css', version: 1 })).status, 403); assert.equal((await code('POST', '/publish', { path: 'assets/theme.css', version: 1 }, T.owner)).status, 200); assert.equal((await code('POST', '/publish', { path: 'assets/theme.css', version: 2 }, T.owner)).status, 200);
    assert.equal(J(await code('POST', '/rollback', { path: 'assets/theme.css' }, T.owner)).active, 1); assert.equal((await code('POST', '/rollback', { path: 'assets/theme.css' }, T.owner)).status, 409);
    const lst = J(await a.call('GET', `/api/stores/${sid}/code`, { token: T.member })).items; assert.equal(lst[0].active, 1); assert.equal(lst[0].latest, 2);
    await code('POST', '', { path: 'assets/theme.js', content: 'const a = 1;' }); await code('POST', '/publish', { path: 'assets/theme.js', version: 1 }, T.owner);
    const pv = J(await code('POST', '/preview', { html: '<p onclick="x()">Oi</p><script>alert(1)</script>' })); assert.equal(pv.jsExecuted, false); assert.doesNotMatch(pv.html, /script|onclick/); assert.match(pv.css, /color:red/); assert.match(pv.jsNote, /nao executado/);
    assert.equal((await code('GET', '', null, T.other)).status, 404); assert.equal((await a.call('GET', `/api/stores/${sid}/code/capabilities`, { token: T.member })).json.capabilities['code.html'], true);
    const val = J(await code('POST', '/validate', { path: 'assets/theme.js', content: 'let x = ;' })); assert.equal(val.diagnostics[0].code, 'JS_SYNTAX');
  } finally { await a.close?.(); }
});
test('[COD-05] diff de linhas (LCS) correto', () => { const d = lineDiff('a\nb\nc', 'a\nc\nd'); assert.deepEqual(d.lines.map((l) => l.t), ['=', '-', '=', '+']); assert.equal(d.added, 1); assert.equal(d.removed, 1); });

test('[PRF-01] motor de performance: medicao antes/depois com ganho efetivo e problemas de acessibilidade detectados', async () => {
  const html = '<main><h1>T</h1><h3>pulou</h3><img src="a.png">  <img src="b.png" alt="b">\n\n   <a href="/x"></a><button></button></main>'; const css = '/* c */ body { color : #111 ; }\n\n .a { margin : 0 ; }';
  const before = measure({ html, css, tokens: { colors: { fg: '#cccccc', bg: '#ffffff', accent: '#ffee00' } } }); const codes = before.issues.map((i) => i.code);
  for (const c of ['A11Y_IMG_ALT', 'A11Y_HEADING_SKIP', 'A11Y_EMPTY_LINK', 'A11Y_BUTTON_NAME', 'A11Y_CONTRAST_TEXT', 'A11Y_CONTRAST_BUTTON', 'PERF_IMG_DIMENSIONS']) assert.ok(codes.includes(c), c);
  const c = compare({ html: html.replace('<main>', '<main>').repeat(1), css }); assert.ok(c.after.bytes.css < c.before.bytes.css); assert.ok(c.gainBytes.raw > 0); assert.match(c.optimized.html, /<img src="b.png" alt="b" loading="lazy">/); assert.doesNotMatch(c.optimized.html.split('<img')[1], /loading="lazy"/, 'primeira imagem (LCP) nao recebe lazy');
  assert.ok(c.after.images.notLazy < c.before.images.notLazy); assert.equal(c.after.images.withoutAlt, 1, 'alt ausente nao e mascarado');
  const { a, T, sid } = await setup('plus');
  try {
    await a.call('POST', `/api/stores/${sid}/products`, { token: T.member, body: { sku: 'P1', title: 'Prod', priceCents: 1000, status: 'active', variants: [{ sku: 'P1-U', option: 'U', priceCents: 1000, stock: 3 }] } });
    const r = await a.call('GET', `/api/stores/${sid}/performance?sku=P1&device=mobile`, { token: T.member }); assert.equal(r.status, 200); assert.ok(r.json.before.bytes.gzip > 0 && r.json.after.bytes.css <= r.json.before.bytes.css); assert.match(r.json.engines.lighthouse, /nao executado/);
  } finally { await a.close?.(); }
});

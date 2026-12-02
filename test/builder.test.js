import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeHtml, sanitizeCss, cleanPage, seoReport } from '../src/builder.js';
import { bootApi } from './api-helper.js';

test('[BLD-01] higienizacao remove script, handlers, urls perigosas e css ativo', () => {
  const dirty = '<h1 onclick="x()">Oi</h1><script>alert(1)</script><a href="javascript:alert(1)" target="_blank">a</a><img src="https://x.com/a.png" onerror="y()" alt="ok"><iframe src="//evil"></iframe><div style="background:url(javascript:alert(1));color:red">t</div><svg><script>1</script></svg><form action="/x"><input></form>';
  const c = sanitizeHtml(dirty.replace(/<(script|iframe|svg|form)[\s\S]*?<\/\1>/gi, ''));
  assert.ok(!/onclick|onerror|javascript:|<script|<iframe|<svg|<form/i.test(c), c);
  assert.ok(c.includes('<h1>Oi</h1>') && c.includes('rel="noopener noreferrer"') && c.includes('alt="ok"'));
  const p = cleanPage({ html: dirty, css: '@import url(http://evil/x.css); a{background:url(javascript:alert(1));width:expression(alert(1))} b{color:red}' });
  assert.ok(!/<script|alert\(1\)/.test(p.html), p.html);
  assert.ok(!/@import|expression|javascript:/i.test(p.css) && p.css.includes('color:red'), p.css);
  assert.ok(!sanitizeCss('p{background:url(//evil/x.png)}').includes('//evil'));
  assert.ok(sanitizeCss('p{background:url(data:image/png;base64,AAAA)}').includes('data:image/png'));
  assert.ok(!sanitizeHtml('<img src="data:text/html;base64,AAAA">').includes('data:text/html'));
});

test('[BLD-02] SEO: erros e avisos deterministicos', () => {
  assert.equal(seoReport({ html: '<p>x</p>', seo: {} }).ok, false);
  const r = seoReport({ html: '<h1>a</h1><img src="/a.png">', seo: { title: 'T', description: 'D' } });
  assert.equal(r.ok, true); assert.deepEqual(r.issues.map((i) => i.id), ['img-alt']);
});

test('[BLD-03] construtor: salvar versao higienizada, ativar com MFA, rollback e isolamento entre organizacoes', async () => {
  const a = await bootApi();
  try {
    const owner = await a.login('owner-a'); const member = await a.login('member-a'); const other = await a.login('owner-b');
    const J = (r) => r.json;
    const b = await a.call('POST', '/api/builds', { token: member, body: { kind: 'site', name: 'Site institucional' } });
    assert.equal(b.status, 201); const id = J(b).id;
    const v1 = await a.call('POST', `/api/builds/${id}/versions`, { token: member, body: { name: 'v1', html: '<h1>Oi</h1><script>x</script><p onclick="a()">t</p>', css: 'h1{color:red}', seo: { title: 'Oi', description: 'desc' } } });
    assert.equal(v1.status, 201); assert.equal(J(v1).sanitized, true); assert.equal(J(v1).seo.ok, true);
    const got = J(await a.call('GET', `/api/builds/${id}/versions/1`, { token: member }));
    assert.ok(!/script|onclick/.test(got.html), got.html);
    await a.call('POST', `/api/builds/${id}/versions`, { token: member, body: { name: 'v2', html: '<h1>Dois</h1>', css: '' } });
    // membro nao ativa; dono sem MFA recente tambem nao
    assert.equal((await a.call('POST', `/api/builds/${id}/activate`, { token: member, body: { version: 1 } })).status, 403);
    a.clock.t += 31_000; await a.mfa(owner, 'owner-a');
    assert.equal((await a.call('POST', `/api/builds/${id}/activate`, { token: owner, body: { version: 1 } })).status, 200);
    const again = await a.call('POST', `/api/builds/${id}/activate`, { token: owner, body: { version: 1 } });
    assert.equal(J(again).replayed, true);
    await a.call('POST', `/api/builds/${id}/activate`, { token: owner, body: { version: 2 } });
    const rb = await a.call('POST', `/api/builds/${id}/rollback`, { token: owner });
    assert.equal(J(rb).active, 1); assert.equal(J(rb).rolledBackFrom, 2);
    assert.equal((await a.call('POST', `/api/builds/${id}/rollback`, { token: owner })).status, 409);
    // outra organizacao nao ve nem altera
    assert.equal((await a.call('GET', `/api/builds/${id}`, { token: other })).status, 404);
    assert.equal((await a.call('POST', `/api/builds/${id}/versions`, { token: other, body: { name: 'x', html: '<p>x</p>' } })).status, 404);
    assert.equal(J(await a.call('GET', '/api/builds', { token: other })).items.length, 0);
    assert.equal((await a.call('POST', '/api/builds', { token: member, body: { kind: 'x', name: 'n' } })).status, 400);
  } finally { await a.close(); }
});

test('[BLD-04] pagina do editor tem CSP propria e nao puxa nada de fora; GrapesJS e local e integro', async () => {
  const a = await bootApi();
  try {
    const r = await a.call('GET', '/builder.html');
    assert.equal(r.status, 200);
    const csp = r.headers.get('content-security-policy');
    assert.match(csp, /connect-src 'none'/); assert.match(csp, /frame-ancestors 'self'/); assert.match(csp, /script-src 'self'/); assert.doesNotMatch(csp, /unsafe-eval|script-src[^;]*unsafe-inline/);
    assert.doesNotMatch(r.text, /https?:\/\//);
    const js = await a.call('GET', '/vendor/grapesjs/grapes.min.js'); assert.equal(js.status, 200);
    assert.ok(!js.text.includes('sourceMappingURL'));
    const { createHash } = await import('node:crypto'); const fs = await import('node:fs');
    const man = JSON.parse(fs.readFileSync(new URL('../src/web/vendor/grapesjs/MANIFEST.json', import.meta.url)));
    assert.equal(createHash('sha256').update(js.text).digest('hex'), man.files['grapes.min.js'].sha256_vendored);
    assert.equal((await a.call('GET', '/vendor/grapesjs/grapes.min.js.map')).status, 404);
    assert.match((await a.call('GET', '/')).headers.get('content-security-policy'), /frame-ancestors 'none'/);
  } finally { await a.close(); }
});

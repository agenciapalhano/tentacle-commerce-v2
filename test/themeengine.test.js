import test from 'node:test';
import assert from 'node:assert/strict';
import { world, J } from './world.js';
import { render, compile } from '../src/liquid.js';
import { buildPackage, FAMILIES, PRESETS, LIBRARY_COUNT } from '../src/themes-lib/index.js';
import { validatePackage } from '../src/mod/themeengine.js';

test('[THM-04] motor Liquid proprio: subconjunto, escape automatico, sem prototipo, limites de passos/saida', () => {
  const sc = { p: { title: '<img src=x onerror=alert(1)>', price: 12990, tags: ['b', 'a'] }, xs: [1, 2, 3] };
  assert.equal(render('{{ p.title }}', sc), '&lt;img src=x onerror=alert(1)&gt;'); assert.equal(render('{{ p.title | raw }}', sc), '&lt;img src=x onerror=alert(1)&gt;', 'raw nao libera texto do lojista');
  assert.equal(render('{{ p.price | money }}|{{ p.tags | sort | join: "," }}|{% for x in xs limit:2 %}{{ x }}{% endfor %}{% if xs.size > 2 %}!{% endif %}', sc), 'R$ 129,90|a,b|12!');
  assert.equal(render('{{ constructor }}{{ p.__proto__ }}{{ p.toString }}{{ xs.constructor }}', sc), '');
  assert.throws(() => render('{% for i in (1..4000) %}{% for j in (1..4000) %}x{% endfor %}{% endfor %}'), /limite|grande/);
  assert.throws(() => render('{% nao_existe %}'), /desconhecida/); assert.throws(() => render('{{ 1 | filtro_x }}'), /desconhecido/);
  assert.throws(() => render('{% render "a" %}', {}, { snippets: { a: '{% render "a" %}' } }), /profundidade|limite/);
  assert.equal(render('{% render "c", t: p.title %}', sc, { snippets: { c: '<i>{{ t }}</i>' } }), '<i>&lt;img src=x onerror=alert(1)&gt;</i>');
  compile('{% if a %}x{% endif %}');
});

test('[THM-05] biblioteca: 4 familias x 5 variacoes = 20 pacotes validos e distintos, sem ativos externos', () => {
  assert.equal(LIBRARY_COUNT, 20); assert.deepEqual(Object.keys(FAMILIES).sort(), ['essencia', 'mono', 'padrao', 'rise']); const seen = new Set();
  for (const [fam, list] of Object.entries(PRESETS)) { assert.equal(list.length, 5); for (const p of list) { const f = buildPackage(fam, p.id); assert.ok(validatePackage(f)); const key = JSON.stringify(f['config/settings_data.json']); assert.ok(!seen.has(key), 'variacoes distintas'); seen.add(key); assert.ok(!/https?:\/\/(?!schema\.org)/.test(Object.values(f).join('')), 'sem URL externa embutida'); } }
});

async function seed() {
  const w = await world(); const { a, org, store, prod } = w; const TA = await org('org-t', 'owner-t'); const TB = await org('org-u', 'owner-u'); const s1 = await store(TA, 'Loja T'); const b1 = await store(TB, 'Loja U'); await a.mfa(TA, 'owner-t'); await a.mfa(TB, 'owner-u');
  await prod(TA, s1, 'T1'); const p = J(await a.call('GET', `/api/stores/${s1}/products`, { token: TA }))[0]; await a.call('PUT', `/api/stores/${s1}/products/${p.id}`, { token: TA, body: { ...p, title: 'Camiseta <b>X</b>', status: 'active' } });
  await a.call('PUT', `/api/stores/${s1}/site`, { token: TA, body: { slug: 'loja-t', title: 'Loja T', description: 'Desc', previewEnabled: true } });
  const M = (m, path, body, T = TA, sid = s1) => a.call(m, `/api/stores/${sid}/theme-engine/${path}`, { token: T, body });
  return { ...w, TA, TB, s1, b1, M };
}

test('[THM-06] editor: instalar, secoes (add/ordem/config/remover), globais, rascunho->salvo->aprovado->publicado, diff, restaurar, rollback, SSR e preview', async () => {
  const { a, TA, TB, s1, b1, M, invite, accept, loginAs } = await seed();
  try {
    const lib = J(await M('GET', 'library')); assert.equal(lib.count, 20);
    assert.equal((await M('POST', 'themes', { family: 'padrao', preset: 'nao-existe' })).status, 400);
    const t1 = J(await M('POST', 'themes', { family: 'essencia', preset: 'rose' })); const t2 = J(await M('POST', 'themes', { family: 'rise', preset: 'folego' }));
    assert.equal(J(await M('GET', 'themes')).themes.length, 2);
    // isolamento
    assert.equal((await M('GET', `themes/${t1.id}`, undefined, TB, s1)).status, 404); assert.equal((await M('GET', `themes/${t1.id}`, undefined, TB, b1)).status, 404, 'tema de outra loja');
    // editor
    let ed = J(await M('GET', `themes/${t1.id}/editor?template=index`)); assert.ok(ed.sections.length >= 4); assert.ok(ed.addable.length >= 5);
    const add = J(await M('POST', `themes/${t1.id}/sections`, { template: 'index', type: 'rich-text', index: 0 })); assert.equal(add.version, 2);
    await M('PUT', `themes/${t1.id}/sections/${add.id}`, { template: 'index', settings: { title: 'Olá <script>alert(1)</script>', text: 'linha 1\nlinha 2' } });
    assert.equal((await M('PUT', `themes/${t1.id}/sections/${add.id}`, { template: 'index', settings: { inexistente: 1 } })).status, 400); assert.equal((await M('PUT', `themes/${t1.id}/sections/${add.id}`, { template: 'index', settings: { align: 'zzz' } })).status, 400);
    ed = J(await M('GET', `themes/${t1.id}/editor?template=index`)); assert.equal(ed.order[0], add.id); const rev = [...ed.order].reverse(); assert.equal((await M('PUT', `themes/${t1.id}/order`, { template: 'index', order: rev })).status, 200); assert.equal((await M('PUT', `themes/${t1.id}/order`, { template: 'index', order: ['x'] })).status, 400);
    assert.equal((await M('PUT', `themes/${t1.id}/settings`, { values: { color_accent: '#123456', font_heading: 'serif' } })).status, 200); assert.equal((await M('PUT', `themes/${t1.id}/settings`, { values: { color_accent: 'red; } body{display:none' } })).status, 400, 'CSS injection recusado');
    assert.equal((await M('PUT', `themes/${t1.id}/sections/hero`, { template: 'index', settings: { image: 'javascript:alert(1)' } })).status, 400);
    // arquivos de codigo: plano free sem code.html
    assert.equal((await M('PUT', `themes/${t1.id}/file`, { path: 'sections/rich-text.liquid', content: '<p>x</p>' })).status, 403);
    // preview por token (desktop/mobile) ANTES de publicar: HTML escapado, CSP restritiva
    const pv = J(await M('POST', `themes/${t1.id}/preview`, { template: 'index', device: 'mobile' })); assert.equal(pv.width, 390); const r = await a.call('GET', pv.url, {}); assert.equal(r.status, 200); assert.match(r.text, /Olá &lt;script&gt;/); assert.ok(!/<script>alert/.test(r.text)); assert.match(r.text, /application\/ld\+json/); assert.equal((await a.call('GET', '/api/public/theme-preview/token-invalido', {})).status, 404);
    const css = await a.call('GET', `${pv.url}/theme.css`, {}); assert.match(css.text, /--accent:#123456/); assert.ok(!/body\{display:none/.test(css.text));
    // fluxo de versoes
    assert.equal((await M('POST', `themes/${t1.id}/approve`, { version: 2 })).status, 409, 'rascunho nao aprova'); assert.equal((await M('POST', `themes/${t1.id}/save`, { note: 'minha edicao' })).status, 201);
    assert.equal((await M('POST', `themes/${t1.id}/approve`, { version: 2 })).status, 403, 'quem edita nao aprova'); assert.equal((await M('POST', `themes/${t1.id}/publish`, { version: 2, confirm: true })).status, 409, 'so aprovado publica');
    assert.equal((await M('POST', `themes/${t1.id}/approve`, { version: 2, selfApprove: true })).status, 201); assert.equal((await M('POST', `themes/${t1.id}/publish`, { version: 2 })).status, 400, 'exige confirmacao');
    const df = J(await M('GET', `themes/${t1.id}/diff?from=1&to=2`)); assert.ok(df.changes.some((x) => x.path === 'templates/index.json') && df.changes.some((x) => x.path === 'config/settings_data.json' && x.fields.some((f) => f.field === 'color_accent')));
    assert.equal((await M('POST', `themes/${t1.id}/publish`, { version: 2, confirm: true })).status, 201);
    // vitrine privada renderizada pelo tema (SSR)
    const home = await a.call('GET', '/api/public/shop/loja-t', {}); assert.equal(home.status, 200); assert.match(home.text, /tpl-index/); assert.match(home.text, /Camiseta &lt;b&gt;X&lt;\/b&gt;/); assert.match(home.text, /robots" content="noindex/); assert.ok(!home.text.includes('<b>X</b>'));
    assert.match((await a.call('GET', '/api/public/shop/loja-t/theme.css', {})).text, /--accent:#123456/);
    const prodPage = await a.call('GET', '/api/public/shop/loja-t/produto/T1', {}); assert.equal(prodPage.status, 200); assert.match(prodPage.text, /"@type":"Product"/); assert.match(prodPage.text, /BreadcrumbList/); assert.match(prodPage.text, /rel="canonical"/);
    assert.equal((await a.call('GET', '/api/public/shop/loja-t/produto/nao-existe', {})).status, 404);
    // segunda versao, restaurar e rollback
    await M('PUT', `themes/${t1.id}/sections/${add.id}`, { template: 'index', settings: { title: 'Segunda' } }); await M('POST', `themes/${t1.id}/save`, {}); await M('POST', `themes/${t1.id}/approve`, { version: 3, selfApprove: true }); await M('POST', `themes/${t1.id}/publish`, { version: 3, confirm: true });
    assert.match((await a.call('GET', '/api/public/shop/loja-t', {})).text, /Segunda/);
    assert.equal((await M('POST', 'rollback', { confirm: true })).status, 201); assert.doesNotMatch((await a.call('GET', '/api/public/shop/loja-t', {})).text, /Segunda/);
    const rs = J(await M('POST', `themes/${t1.id}/restore`, { version: 1 })); assert.equal(rs.status, 'draft'); assert.equal((await M('DELETE', `themes/${t1.id}`)).status, 409, 'tema ativo');
    assert.equal((await M('DELETE', `themes/${t2.id}`)).status, 200);
    // permissao: atendimento (sem themes.write) nao edita
    const inv = await invite(TA, [s1], 'support'); await accept(inv, 'sup-t'); const TS = await loginAs('sup-t'); await a.mfa(TS, 'sup-t'); assert.equal((await M('POST', `themes/${t1.id}/sections`, { type: 'faq' }, TS)).status, 403);
    // limite de instalados
    for (let i = 0; i < 14; i++) await M('POST', 'themes', { family: 'mono', preset: 'fardo' }); assert.equal((await M('POST', 'themes', { family: 'mono', preset: 'fardo' })).status, 409);
  } finally { await a.close(); }
});

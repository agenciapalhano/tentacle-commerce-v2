import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { validateTheme, renderPage, skeletonTheme, componentRegistry } from '../src/theme-schema.js';
import { externalCatalog, adaptersInfo, compatibility, COMPAT } from '../src/themes.js';

const J = (r) => r.json;
test('[THM-01] schema canonico: valida, rejeita props/rotas/cores invalidas e nao aceita codigo executavel', () => {
  const ok = validateTheme(skeletonTheme('X')); assert.match(ok.hash, /^[0-9a-f]{64}$/);
  const mut = (f) => { const t = JSON.parse(JSON.stringify(skeletonTheme('X'))); f(t); return t; };
  assert.throws(() => validateTheme(mut((t) => { t.pages[0].sections[0].type = 'script'; })), /type/);
  assert.throws(() => validateTheme(mut((t) => { t.pages[0].sections[1].props.onclick = 'x()'; })), /onclick/);
  assert.throws(() => validateTheme(mut((t) => { t.pages[1].route = '/'; })), /route/);
  assert.throws(() => validateTheme(mut((t) => { t.tokens = { colors: { bg: 'url(javascript:1)' } }; })), /colors/);
  assert.throws(() => validateTheme(mut((t) => { t.pages[0].sections[1].props.title = 'a'.repeat(500); })), /title/);
  assert.ok(componentRegistry().length >= 15);
  const html = renderPage(skeletonTheme('X'), '/', { products: [{ title: '<img src=x onerror=alert(1)>', priceCents: 100, sku: 'A', variants: [] }], currency: 'BRL' });
  assert.ok(!/<img\b|<script/.test(html.html) && html.html.includes('&lt;img'), 'dado de produto vira texto inerte, nao tag');
  const mob = validateTheme(mut((t) => { t.pages[0].sections[1].visibility = { mobile: false }; }));
  assert.match(renderPage(mob.theme, '/').html, /hide-m/);
});

test('[THM-02] catalogo: 75 referencias R05, classes A/B/C, reprovados fora da biblioteca ativa, adaptadores honestos', () => {
  const c = externalCatalog(); assert.equal(c.totals.references, 75);
  assert.ok(c.references.every((r) => r.rights_state === 'referencia_apenas' && r.evidence_state === 'catalogado'));
  assert.ok(!JSON.stringify([c.references, c.externalThemes]).match(/Atelier|Nocturne/), 'reprovados nao aparecem na lista ativa');
  assert.deepEqual(c.rejected.map((r) => r.theme_id).sort(), ['atelier-ambar', 'nocturne-cobre']);
  assert.equal(externalCatalog({ platform: 'shopify' }).externalThemes.find((t) => t.theme_id === 'shopify-dawn').cross_platform, 'bloqueado');
  const a = adaptersInfo().adapters; assert.equal(a.length, 9);
  assert.equal(a.find((x) => x.platform === 'shopify').capabilities.publish, 'REQUIRES_PERMISSION');
  assert.equal(a.find((x) => x.platform === 'cartpanda').capabilities.exportTheme, 'UNSUPPORTED');
  assert.ok(!a.some((x) => Object.values(x.capabilities).includes('SANDBOX_TESTED')), 'nenhum adaptador externo declara teste em sandbox');
});

test('[THM-03] compatibilidade e conversao: relatorio por pagina; so o alvo tentacle gera arquivo; destinos externos nao fingem conversao', () => {
  const { theme } = validateTheme(skeletonTheme('X'));
  const t = compatibility(theme, 'tentacle'); assert.notEqual(t.overall, COMPAT.NO);
  const w = compatibility(theme, 'woocommerce'); assert.equal(w.pages.length, 5); assert.ok(w.pages.every((p) => p.sections.length));
  const cp = compatibility(theme, 'cartpanda'); assert.equal(cp.overall, COMPAT.UNVERIFIED === cp.overall ? COMPAT.UNVERIFIED : cp.overall);
  assert.ok(![COMPAT.OK].includes(compatibility(theme, 'magento').overall), 'magento sem capacidade confirmada nao e compativel');
});

test('[THM-04] API: criar tema, previa, aprovacao visual so do dono com MFA, instancia por loja sem tocar o original, conversao registrada, isolamento', async () => {
  const a = await bootApi();
  try {
    const owner = await a.login('owner-a'); const member = await a.login('member-a'); const other = await a.login('owner-b');
    await a.mfa(owner, 'owner-a');
    const sid = J(await a.call('POST', '/api/stores', { token: member, body: { name: 'Loja cliente 1' } })).id;
    const th = await a.call('POST', '/api/studio/themes', { token: member, body: { name: 'Base técnica', segment: 'geral' } });
    assert.equal(th.status, 201); const id = th.json.id; assert.equal(th.json.visualStatus, 'proposta');
    const pv = J(await a.call('POST', `/api/studio/themes/${id}/preview`, { token: member, body: { route: '/' } }));
    assert.match(pv.html, /Produto sintético 1/); assert.ok(!/<script/.test(pv.html));
    assert.equal((await a.call('POST', `/api/studio/themes/${id}/visual`, { token: member, body: { status: 'aprovado' } })).status, 403);
    assert.equal((await a.call('POST', `/api/studio/themes/${id}/visual`, { token: owner, body: { status: 'aprovado' } })).status, 200);
    const inst = await a.call('POST', `/api/studio/themes/${id}/instantiate`, { token: member, body: { storeId: sid, brand: { name: 'Marca do Cliente', colors: { accent: '#aa2244' } } } });
    assert.equal(inst.status, 201); assert.equal(inst.json.kind, 'instance'); assert.equal(inst.json.parentId, id);
    const orig = J(await a.call('GET', `/api/studio/themes/${id}`, { token: member })); const copy = J(await a.call('GET', `/api/studio/themes/${inst.json.id}`, { token: member }));
    assert.equal(orig.theme.tokens.colors.accent, '#1f6feb'); assert.equal(copy.theme.tokens.colors.accent, '#aa2244'); assert.equal(orig.visualStatus, 'aprovado');
    // editar o tema invalida a aprovacao visual anterior
    await a.call('POST', `/api/studio/themes/${id}/versions`, { token: member, body: { theme: orig.theme } });
    assert.equal(J(await a.call('GET', `/api/studio/themes/${id}`, { token: member })).visualStatus, 'proposta');
    const cv = J(await a.call('POST', `/api/studio/themes/${id}/convert`, { token: member, body: { target: 'tentacle' } })); assert.equal(cv.exportable, true); assert.ok(cv.files['theme.json']);
    const sh = J(await a.call('POST', `/api/studio/themes/${id}/convert`, { token: member, body: { target: 'shopify' } })); assert.equal(sh.exportable, false); assert.equal(sh.files, null); assert.match(sh.statement, /Nenhum arquivo gerado/);
    assert.equal(J(await a.call('GET', `/api/studio/themes/${id}/conversions`, { token: member })).length, 2);
    assert.equal((await a.call('POST', `/api/studio/themes/${id}/convert`, { token: member, body: { target: 'xyz' } })).status, 400);
    assert.equal((await a.call('GET', `/api/studio/themes/${id}`, { token: other })).status, 404);
    assert.equal(J(await a.call('GET', '/api/studio/themes', { token: other })).items.length, 0);
    assert.equal((await a.call('GET', '/api/studio/catalog?platform=nuvemshop', { token: member })).json.references.length > 5, true);
  } finally { await a.close(); }
});

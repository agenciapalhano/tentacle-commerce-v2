import test from 'node:test';
import assert from 'node:assert/strict';
import { J } from './world.js';
import { seed } from './pend-helper.js';
import { PRESETS } from '../src/themes-lib/index.js';

test('[ANA-04] Live View com geografia (UF por prefixo de CEP, sem CEP/IP guardado) e modo TV so com agregados; isolamento por loja', async () => {
  const { a, call, org, T } = await seed();
  try {
    const ev = (body) => a.call('POST', '/api/public/shop/loja-p/events', { body: { type: 'page_view', ...body } });
    assert.equal((await ev({ sessionId: 's1', cepPrefix: '01310' })).status, 201); assert.equal((await ev({ sessionId: 's2', cepPrefix: '20040' })).status, 201); assert.equal((await ev({ sessionId: 's3', cepPrefix: '01001-000' })).status, 201); assert.equal((await ev({ sessionId: 's4', cepPrefix: 'abc' })).status, 201); assert.equal((await ev({ sessionId: 's5' })).status, 201);
    const live = J(await call('GET', 'analytics/live?windowMin=5')); const by = Object.fromEntries(live.geography.byUf.map((r) => [r.uf, r.events])); assert.equal(by.SP, 2); assert.equal(by.RJ, 1); assert.equal(live.geography.total, 3, 'sem prefixo valido nao entra'); assert.match(live.privacy, /sem IP/);
    assert.deepEqual(a.db.prepare("SELECT name FROM pragma_table_info('store_event_geo') ORDER BY cid").all().map((r) => r.name), ['event_id', 'store_id', 'uf', 'at_ms'], 'nenhuma coluna de CEP/IP');
    const tv = J(await call('GET', 'analytics/live/tv')); assert.equal(tv.mode, 'tv'); assert.equal(tv.activeSessions, 5); assert.ok(!('recent' in tv)); assert.equal(tv.geography.byUf[0].uf, 'SP'); assert.match(tv.privacy, /agregados/);
    const T2 = await org('org-q', 'owner-q'); const other = J(await a.call('POST', '/api/stores', { token: T2, body: { name: 'Outra', environment: 'sandbox' } })).id; const sid = J(await call('GET', 'site')).slug; void sid;
    assert.equal((await a.call('GET', `/api/stores/${other}/analytics/live/tv`, { token: T2 })).json.geography.total, 0, 'outra loja nao ve a geografia');
    const own = a.db.prepare("SELECT id FROM stores WHERE name='Loja P'").get().id; assert.equal((await a.call('GET', `/api/stores/${own}/analytics/live/tv`, { token: T2 })).status, 404, 'acesso cruzado = 404'); void T;
  } finally { await a.close(); }
});

test('[REV-01] importacao de avaliacoes legitimas: origem, atestado, simulacao, texto repetitivo recusado, moderacao, compra verificada so por pedido real, rollback e idempotencia', async () => {
  const { a, call, P, buy, sess } = await seed();
  try {
    await P('REV'); const v = await buy([{ sku: 'REV-A', qty: 1 }], { customer: { email: 'ver@x.com', name: 'Ver' } }); assert.ok((await sess(v.s.id)).orderId);
    const r = (n, extra = {}) => ({ originRef: `r${n}`, sku: 'REV-A', rating: 5, body: `Avaliacao real numero ${n} do cliente`, author: `Autor ${n}`, reviewedAt: '2024-05-01T10:00:00Z', ...extra });
    const pkg = { origin: 'Plataforma Antiga', reviews: [r(1, { email: 'ver@x.com' }), r(2, { rating: 4 })] };
    const dry = J(await call('POST', 'review-imports/dry-run', { package: pkg })); assert.equal(dry.valid, 2); assert.equal(dry.errors, 0); assert.equal(dry.verifiedMatches, 1); assert.equal(a.db.prepare('SELECT COUNT(*) n FROM reviews').get().n, 0, 'simulacao nao grava');
    const badPkg = { origin: 'Origem X', reviews: [r(1, { rating: 9 }), r(2, { sku: 'NAO' }), r(3), r(3), r(4, { body: 'abc' }), { ...r(5), originRef: '' }, ...[10, 11, 12, 13].map((n) => r(n, { body: 'Copiado e colado igual' }))] };
    const drr = await call('POST', 'review-imports/dry-run', { package: badPkg }); assert.equal(drr.status, 201, drr.text); const dr = J(drr); const codes = dr.issues.map((i) => i.code); for (const c of ['RATING_INVALID', 'SKU_UNKNOWN', 'DUPLICATE_IN_PACKAGE', 'BODY_INVALID', 'ORIGIN_REF_REQUIRED', 'REPETITIVE_TEXT']) assert.ok(codes.includes(c), c);
    assert.equal((await call('POST', 'review-imports/dry-run', { package: { reviews: [r(1)] } })).status, 400, 'origem obrigatoria'); assert.equal((await call('POST', 'review-imports', { package: pkg })).status, 400, 'exige confirmacao'); assert.equal((await call('POST', 'review-imports', { package: pkg, confirm: true })).status, 400, 'exige atestado');
    assert.equal((await call('POST', 'review-imports', { package: badPkg, confirm: true, attestation: true })).status, 400, 'pacote com erros');
    const imp = await call('POST', 'review-imports', { package: pkg, confirm: true, attestation: true }); assert.equal(imp.status, 201); assert.equal(imp.json.result.imported, 2); assert.equal(imp.json.result.verified, 1); assert.equal(imp.json.result.status, 'pending');
    const again = await call('POST', 'review-imports', { package: pkg, confirm: true, attestation: true }); assert.equal(again.status, 200); assert.equal(again.json.replayed, true);
    assert.equal(J(await call('GET', 'review-summary')).count, 0, 'pendentes nao contam');
    const pend = J(await call('GET', 'reviews?status=pending')); assert.equal(pend.items.length, 2); assert.equal(pend.items.find((x) => x.author === 'Autor 1').verified, 1); assert.equal(pend.items.find((x) => x.author === 'Autor 2').verified, 0); assert.ok(pend.items.every((x) => x.origin === 'importada'));
    assert.equal((await call('POST', `reviews/${pend.items[0].id}/moderate`, { decision: 'approved' })).status, 200); const sm = J(await call('GET', 'review-summary?sku=REV-A')); assert.equal(sm.count, 1); assert.equal(sm.distribution['5'] + sm.distribution['4'], 1);
    assert.equal((await call('POST', 'review-imports', { package: { origin: 'Plataforma Antiga', reviews: [r(1)] }, confirm: true, attestation: true })).status, 400, 'ja importada (origem+id)');
    const pub = await call('POST', 'review-imports', { package: { origin: 'Outra Fonte', reviews: [r(1, { body: 'Texto distinto da outra fonte' })] }, confirm: true, attestation: true, publish: true }); assert.equal(pub.json.result.status, 'approved');
    const runId = imp.json.runId; assert.equal((await call('POST', `review-imports/${runId}/rollback`, {})).status, 400); const rb = J(await call('POST', `review-imports/${runId}/rollback`, { confirm: true })); assert.equal(rb.removed, 2);
    assert.equal(a.db.prepare("SELECT COUNT(*) n FROM reviews WHERE order_id LIKE ?").get(`import:${runId}%`).n, 0); assert.equal(J(await call('GET', 'review-imports')).find((x) => x.id === runId).status, 'rolled_back');
  } finally { await a.close(); }
});

test('[TML-01] Master: biblioteca de temas (habilitar, plano minimo, destaque), integracoes e revisao de apps; lojista nao acessa; motivo e MFA obrigatorios', async () => {
  const { a, M, call, T, org } = await seed();
  try {
    const lib = J(await a.call('GET', '/api/master/theme-library', { token: M })); assert.equal(lib.families.length, 4); assert.equal(lib.families.flatMap((f) => f.presets).length, 20);
    assert.equal((await a.call('GET', '/api/master/theme-library', { token: T })).status, 403, 'lojista nao e operadora');
    const [fam, preset] = ['padrao', PRESETS.padrao[0].id]; const put = (body) => a.call('PUT', `/api/master/theme-library/${fam}/${preset}`, { token: M, body });
    await a.mfa(M, 'master'); assert.equal((await put({ enabled: false })).status, 400, 'motivo obrigatorio'); assert.equal((await put({ minPlan: 'platina', reason: 'teste de plano' })).status, 400);
    assert.equal((await put({ enabled: false, reason: 'revisao de qualidade' })).status, 200);
    assert.equal((await call('POST', 'theme-engine/themes', { family: fam, preset })).status, 409, 'variacao desativada'); const sl = J(await call('GET', 'theme-engine/library')); assert.equal(sl.families.find((f) => f.id === fam).presets.find((p) => p.id === preset).available, false);
    await a.mfa(M, 'master'); assert.equal((await put({ enabled: true, minPlan: 'enterprise', featured: true, reason: 'somente enterprise' })).status, 200); assert.equal((await call('POST', 'theme-engine/themes', { family: fam, preset })).status, 403, 'plano insuficiente (business < enterprise)');
    await a.mfa(M, 'master'); assert.equal((await put({ minPlan: 'free', reason: 'liberar para todos' })).status, 200); assert.equal((await call('POST', 'theme-engine/themes', { family: fam, preset })).status, 201);
    const agg = J(await a.call('GET', '/api/master/theme-library', { token: M })).families.find((f) => f.id === fam).presets.find((p) => p.id === preset); assert.equal(agg.installs, 1); assert.equal(agg.featured, true); assert.ok(!JSON.stringify(agg).includes('Loja P'), 'agregado sem dados da loja');
    // integracoes
    const ig = J(await a.call('GET', '/api/master/integrations', { token: M })); assert.ok(ig.connectors.some((c) => c.id === 'erp_fixture' && c.enabled)); assert.equal((await a.call('PUT', '/api/master/integrations/erp_fixture', { token: M, body: { enabled: false } })).status, 400);
    await a.mfa(M, 'master'); assert.equal((await a.call('PUT', '/api/master/integrations/erp_fixture', { token: M, body: { enabled: false, reason: 'incidente no fornecedor' } })).status, 200); assert.equal((await call('POST', 'connectors', { connector: 'erp_fixture' })).status, 409);
    // apps
    const apps = J(await a.call('GET', '/api/master/apps', { token: M })); assert.ok(apps.apps.length >= 15); const ins = await call('POST', 'apps/carrinho-recuperacao', { config: { delayMinutes: 30 } }); assert.equal(ins.status, 201, ins.text);
    await a.mfa(M, 'master'); assert.equal((await a.call('PUT', '/api/master/apps/carrinho-recuperacao/review', { token: M, body: { status: 'suspended', reason: 'falha de seguranca' } })).status, 200);
    assert.equal(J(await call('GET', 'apps')).installed.find((x) => x.id === 'carrinho-recuperacao' || x.appId === 'carrinho-recuperacao').status, 'disabled'); assert.equal((await call('DELETE', 'apps/carrinho-recuperacao')).status, 200); assert.equal((await call('POST', 'apps/carrinho-recuperacao', { config: { delayMinutes: 30 } })).status, 409, 'app suspenso nao instala');
    void org;
  } finally { await a.close(); }
});

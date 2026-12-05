// Conformidade com o Caderno Mestre R03 (matriz quantitativa e distribuicao por plano). Tags RTR-xx.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world } from './world.js';
import { LIMITS, PLANS, CAPS } from '../src/entitlements.js';
import { R03_DEFAULTS, featureState } from '../src/featuregate.js';

const inf = Infinity;
test('[RTR-01] matriz quantitativa do R03 (Secao III) igual aos limites do codigo', () => {
  const M = { externalGateways: [0, 0, 5, 10, 20, 30], externalCarriers: [0, 0, 5, 10, 20, inf], users: [1, 3, 5, 15, 30, inf], products: [100, 500, 2000, 10000, 50000, inf], ordersPerMonth: [100, 500, 2000, 10000, 50000, inf], storageMb: [500, 3072, 10240, 25600, 51200, 102400], aiCredits: [50, 200, 500, 1500, 5000, 15000], stockLocations: [1, 1, 3, 10, 30, inf] };
  for (const [k, v] of Object.entries(M)) assert.deepEqual(Object.values(LIMITS[k]).map((x) => (x === null || x === 'ilimitado' ? inf : x)), v, k);
  assert.deepEqual([...PLANS], ['free', 'essential', 'plus', 'business', 'corporate', 'enterprise']);
});
test('[RTR-02] Q44/Q49: distribuicao por plano aprovada (sem decisao pendente) e Q26/Q28 sem restricao de plano', async () => {
  const w = await world(); const { a } = w;
  try {
    const st = (plan, id) => featureState(a.db, { plan, master: 0 }, id).allowed;
    const at = (id) => PLANS.filter((p) => st(p, id))[0];
    assert.equal(at('q49.services'), 'essential'); assert.equal(at('q49.digital'), 'plus'); assert.equal(at('q49.recurring'), 'plus'); assert.equal(at('q49.members'), 'business'); assert.equal(at('q49.protection'), 'corporate');
    assert.equal(at('q26.theme_store'), 'free'); assert.equal(at('q28.app_publish'), 'free'); assert.equal(at('nuv.import_ext'), 'free');
    assert.equal(at('q26.standalone_sale'), 'free', 'venda avulsa autorizada em 04/12/2026'); assert.equal(at('loj.showcases'), 'plus'); assert.equal(at('loj.widgets'), 'plus', 'LOJ-10/11 a partir do Plus (decisao de 04/12/2026)');
    const cap = (k) => PLANS.find((p) => CAPS[k]?.(p) ?? false) ?? null; void cap;
    assert.ok(R03_DEFAULTS['q49.members'] === 3);
  } finally { await a.close(); }
});

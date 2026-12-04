import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { J } from './world.js';
import { seed } from './pend-helper.js';
import { PRESETS } from '../src/themes-lib/index.js';
import { createBackup, restoreBackup } from '../src/backup.js';
import { openDb } from '../src/db.js';

test('[JRN-01] jornada integrada: loja -> catalogo -> tema publicado -> vitrine -> link de carrinho -> checkout (parcelas) -> pedido -> relatorio -> migracao -> backup e restauracao isolada', async () => {
  const { a, call, P, buy, sess } = await seed('business'); const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-jrn-'));
  try {
    // catalogo
    await P('JR1', { title: 'Camiseta Jornada' }); assert.equal(J(await call('GET', 'products')).length >= 1, true);
    // tema: instala, edita, salva, aprova, publica
    const th = J(await call('POST', 'theme-engine/themes', { family: 'padrao', preset: PRESETS.padrao[0].id })); await call('POST', `theme-engine/themes/${th.id}/sections`, { type: 'faq' });
    assert.equal((await call('POST', `theme-engine/themes/${th.id}/save`, { note: 'jornada' })).status, 201);
    const ver = J(await call('GET', `theme-engine/themes/${th.id}`)); const v = ver.versions?.[0]?.version ?? ver.latest?.version ?? 2;
    assert.equal((await call('POST', `theme-engine/themes/${th.id}/approve`, { version: v, selfApprove: true })).status, 201);
    assert.equal((await call('POST', `theme-engine/themes/${th.id}/publish`, { version: v, confirm: true })).status, 201);
    // vitrine renderizada pelo motor (SSR) com o produto e dados estruturados
    const home1 = await a.call('GET', '/api/public/shop/loja-p'); assert.equal(home1.status, 200); assert.match(home1.text, /Camiseta Jornada/); assert.match(home1.text, /application\/ld\+json/); assert.match(home1.text, /noindex/);
    // link de carrinho publico
    const lk = J(await call('POST', 'checkout/cart-links', { items: [{ sku: 'JR1-A', qty: 2 }] })); const pub = await a.call('GET', lk.url); assert.equal(pub.json.subtotalCents, 10000);
    // parcelamento e Pix + checkout
    assert.equal((await call('PUT', 'checkout/pay-options', { maxInstallments: 4, monthlyRateBps: 0, pixDiscountBps: 500 })).status, 200);
    const o = await buy([{ sku: 'JR1-A', qty: 2 }], { confirmBody: { installments: 3 } }); assert.equal(o.cf.status, 201, o.cf.text); const oid = (await sess(o.s.id)).orderId; assert.ok(oid);
    assert.equal(J(await call('GET', `checkout/attempt-installments/${o.at.id}`)).installments, 3);
    // estoque baixou e relatorio administrativo enxerga o pedido
    assert.equal(a.db.prepare("SELECT stock FROM variants WHERE sku='JR1-A'").get().stock, 18);
    const rep = J(await call('GET', 'report-builder/run?type=orders')); assert.equal(rep.count, 1); const oc = J(await call('GET', 'orders?limit=1')).counts; assert.equal(oc.approved, 1);
    // migracao com dry-run, confirmacao e redirects
    const pkg = { format: 'tentacle-migration/1', categories: [{ slug: 'c1', name: 'C1' }], products: [{ sku: 'MIG-J', title: 'Importado', handle: 'importado', priceCents: 1500, status: 'active', categories: ['c1'], images: [], variants: [{ sku: 'MIG-J-A', option: 'U', priceCents: 1500, stock: 3 }] }], redirects: [{ from: '/antigo', to: '/produto/importado' }] };
    assert.equal(J(await call('POST', 'migration/dry-run', { package: pkg })).errors, 0); assert.ok(J(await call('POST', 'migration/import', { package: pkg, confirm: true })).runId);
    // backup e restauracao em destino vazio: pedidos, produtos, temas e redirects preservados; sessoes antigas revogadas
    const tables = ['orders', 'products', 'store_themes', 'store_redirects', 'payment_attempts']; const snap = Object.fromEntries(tables.map((t) => [t, a.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n]));
    const bk = path.join(home, 'bk'); createBackup(a.db, { workRoot: path.join(home, 'work'), outDir: bk }); const target = path.join(home, 'restored'); const rs = restoreBackup({ backupDir: bk, targetDir: target }); assert.equal(rs.integrity, 'ok');
    const db2 = openDb(path.join(target, 'pilot.db')); for (const t of tables) assert.equal(db2.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, snap[t], `${t} preservado`); assert.equal(db2.prepare('SELECT COUNT(*) n FROM auth_sessions WHERE revoked_at IS NULL').get().n, 0); db2.close();
  } finally { await a.close(); fs.rmSync(home, { recursive: true, force: true }); }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { world, J } from './world.js';
import { createBackup, restoreBackup } from '../src/backup.js';
import { openDb } from '../src/db.js';

test('[BKP-01] backup/restauracao cobre os dados do comercio (lojas, produtos, temas, migracao, convites): integridade, restauracao isolada, sessoes revogadas, adulteracao detectada', async () => {
  const { a, org, store, prod } = await world();
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-bkc-'));
  try {
    const TA = await org('org-bk', 'owner-bk'); const s1 = await store(TA, 'Loja BK'); await prod(TA, s1, 'BK1');
    const th = J(await a.call('POST', `/api/stores/${s1}/theme-engine/themes`, { token: TA, body: { family: 'padrao', preset: (await import('../src/themes-lib/index.js')).PRESETS.padrao[0].id } }));
    await a.call('GET', `/api/stores/${s1}/referrals`, { token: TA });
    const pkg = { format: 'tentacle-migration/1', categories: [{ slug: 'c1', name: 'C1' }], products: [{ sku: 'BKM-1', title: 'Item', handle: 'item', priceCents: 1000, status: 'draft', categories: ['c1'], images: [], variants: [{ sku: 'BKM-1-U', option: 'U', priceCents: 1000, stock: 2 }] }], redirects: [{ from: '/velho', to: '/' }] };
    assert.ok(J(await a.call('POST', `/api/stores/${s1}/migration/import`, { token: TA, body: { package: pkg, confirm: true } })).runId);
    const before = (t) => a.db.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n;
    const tables = ['stores', 'products', 'variants', 'store_themes', 'theme_pkg_versions', 'migration_runs', 'store_redirects', 'referral_codes'];
    const snap = Object.fromEntries(tables.map((t) => [t, before(t)])); assert.ok(snap.products >= 2 && snap.store_themes === 1 && snap.store_redirects >= 1);
    const bk = path.join(home, 'bk1'); const r = createBackup(a.db, { workRoot: path.join(home, 'work'), outDir: bk }); assert.ok(r.files >= 1);
    // restauracao em destino vazio e isolado
    const target = path.join(home, 'restored'); const rs = restoreBackup({ backupDir: bk, targetDir: target });
    assert.equal(rs.integrity, 'ok'); assert.equal(rs.fkViolations, 0);
    const db2 = openDb(path.join(target, 'pilot.db'));
    for (const t of tables) assert.equal(db2.prepare(`SELECT COUNT(*) n FROM ${t}`).get().n, snap[t], `${t} preservado na restauracao`);
    assert.equal(db2.prepare('SELECT COUNT(*) n FROM auth_sessions WHERE revoked_at IS NULL').get().n, 0, 'nenhuma sessao anterior continua valida');
    assert.equal(db2.prepare("SELECT v FROM meta WHERE k='restore_pending'").get().v, '1', 'reconciliacao humana pendente');
    db2.close();
    assert.throws(() => restoreBackup({ backupDir: bk, targetDir: target }), /destino nao vazio/);
    // adulteracao: o hash do manifesto recusa antes de tocar o destino
    fs.appendFileSync(path.join(bk, 'pilot.db'), 'x'); const t2 = path.join(home, 'restored2');
    assert.throws(() => restoreBackup({ backupDir: bk, targetDir: t2 }), (e) => e.code === 'BACKUP_CORRUPT'); assert.equal(fs.existsSync(t2), false);
    void th;
  } finally { await a.close(); fs.rmSync(home, { recursive: true, force: true }); }
});

// Q34 - armazenamento: medicao efetiva em bytes, cota oficial por plano, alertas 70/85/95/100, bloqueio de upload (nunca de vendas), backup fora da cota. Tags STO-xx.
import test from 'node:test';
import assert from 'node:assert/strict';
import { world, J } from './world.js';
import { LIMITS } from '../src/entitlements.js';

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(1000, 7)]);
const b64 = (b) => b.toString('base64');
async function setup(plan = 'free') { const w = await world(); const { org, store, prod } = w; const T = await org('org-s', 'own-s'); const U = await org('org-su', 'own-su'); const sid = await store(T, 'Loja S', plan); await prod(T, sid, 'P1'); return { ...w, T, U, sid, C: (m, p, b, t = T, id = sid, h) => w.a.call(m, `/api/stores/${id}/${p}`, { token: t, body: b, headers: h }) }; }

test('[STO-01] limites oficiais de armazenamento por plano (500MB/3/10/25/50/100GB)', () => { assert.deepEqual(Object.values(LIMITS.storageMb), [500, 3072, 10240, 25600, 51200, 102400]); });

test('[STO-02] upload medido em bytes: tipo por assinatura binaria, limite por arquivo, nomes seguros, isolamento e exclusao libera cota', async () => {
  const { a, C, U } = await setup();
  try {
    const up = (name, mime, buf, t, alt) => C('POST', 'assets', { name, mime, dataBase64: b64(buf), alt }, t);
    const r = await up('logo.png', 'image/png', PNG); assert.equal(r.status, 201); assert.equal(r.json.size, PNG.length); assert.equal(r.json.storage.assetsBytes, PNG.length);
    assert.equal((await up('logo.png', 'image/png', PNG)).status, 409, 'nome duplicado');
    for (const [n, m, b] of [['x.svg', 'image/svg+xml', Buffer.from('<svg onload=alert(1)>')], ['a.html', 'text/html', Buffer.from('<script>')], ['falso.png', 'image/png', Buffer.from('<html>nao sou png</html>')], ['../etc/passwd.png', 'image/png', PNG], ['bin.txt', 'text/plain', Buffer.from([1, 0, 2])], ['vazio.png', 'image/png', Buffer.alloc(0)]]) assert.equal((await up(n, m, b)).status, 400, n);
    assert.equal((await up('grande.png', 'image/png', Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(2 * 1024 * 1024)]))).status, 400, 'acima de 2 MiB por arquivo');
    assert.equal(J(await C('GET', `assets/${r.json.id}`)).dataBase64, b64(PNG)); assert.equal((await C('GET', `assets/${r.json.id}`, undefined, U)).status, 404); assert.equal((await up('o.png', 'image/png', PNG, U)).status, 404);
    assert.equal(J(await C('GET', 'storage')).totalBytes, PNG.length); assert.equal(J(await C('DELETE', `assets/${r.json.id}`)).storage.totalBytes, 0);
  } finally { await a.close(); }
});

test('[STO-03] cota por plano: bloqueia upload e gravacao de codigo ao atingir o limite, nunca vendas; alertas 70/85/95/100; backup fora da cota; Master ilimitado; cota excepcional do Master', async () => {
  const { a, C, T, sid, M, store } = await setup('essential');
  try {
    const up = (name, n = 1000) => C('POST', 'assets', { name, mime: 'image/png', dataBase64: b64(Buffer.concat([PNG.subarray(0, 8), Buffer.alloc(n)])) });
    // reduz a cota efetiva de teste com excecao do Master (limite), em vez de gravar 3 GB: 1 MB de limite
    const g = await a.call('POST', `/api/master/stores/${sid}/subscription/grants`, { token: M, body: { kind: 'limit', limits: { storageMb: 1 }, reason: 'excecao de teste de cota', validUntil: new Date(Date.now() + 30 * 86_400_000).toISOString() } }); assert.equal(g.status, 200, g.text);
    assert.equal(J(await C('GET', 'storage')).limitMb, 1); const used = (await up('a.png', 700_000)).json.storage; assert.equal(used.percent, 66); assert.equal(used.level, null);
    assert.equal((await up('b.png', 80_000)).json.storage.level, 70); const u2 = (await up('c.png', 220_000)).json.storage; assert.equal(u2.level, 95); assert.equal(u2.percent, 95);
    const rep = J(await C('GET', 'usage')); assert.equal(rep.items.find((i) => i.resource === 'storageMb').limit, 1); assert.deepEqual(rep.notMeasured, []); assert.equal(rep.storage.usedMb < 1, true);
    const over = await up('d.png', 200_000); assert.equal(over.status, 422); assert.equal(over.json.error.code, 'QUOTA_EXCEEDED'); assert.equal(over.json.error.detail.quota, 'storageMb');
    const small = await up('e.png', 40_000); assert.equal(small.status, 201, 'cabe no resto da cota');
    const fill = await up('f.png', 5_000); assert.equal(fill.status, 201); assert.equal(J(await C('GET', 'storage')).blocksUploads, false); const big = a.db.prepare('SELECT SUM(size) n FROM store_assets WHERE store_id=?').get(sid).n; a.db.prepare('UPDATE store_assets SET size=size+? WHERE name=?').run(1024 * 1024 - big, 'f.png'); const full = J(await C('GET', 'storage')); assert.equal(full.percent, 100); assert.equal(full.level, 100); assert.equal(full.blocksUploads, true); assert.equal(full.salesBlocked, false); assert.equal(full.backupCountedInQuota, false);
    assert.equal((await up('g.png', 10)).status, 422, 'no limite: upload bloqueado');
    // vendas NAO sao bloqueadas no limite
    const o = await C('POST', 'orders', { items: [{ sku: 'P1-A', qty: 1 }] }, T, sid, { 'Idempotency-Key': 'sto1' }); assert.equal(o.status, 201); assert.equal((await C('POST', `orders/${o.json.id}/payment-events`, { kind: 'approved' }, T, sid, { 'Idempotency-Key': 'stop1' })).status, 201);
    await C('POST', 'usage/check'); assert.ok(a.db.prepare("SELECT 1 FROM store_alerts WHERE store_id=? AND kind='plan.limit.100'").get(sid), 'alerta 100% registrado');
    // codigo: plano Plus permite CSS; gravacao tambem respeita a cota
    a.db.prepare("UPDATE stores SET plan='plus' WHERE id=?").run(sid); a.db.prepare("UPDATE store_subscriptions SET plan='plus', state='active' WHERE store_id=?").run(sid); a.db.prepare('UPDATE commercial_grants SET limits_json=? WHERE store_id=?').run(JSON.stringify({ storageMb: 1 }), sid);
    const cs = await C('POST', 'code', { path: 'assets/theme.css', content: 'a{color:red}' }); assert.equal(cs.status, 422, `codigo bloqueado no limite: ${cs.status}`);
    // excecao maior libera; Master e ilimitado
    a.db.prepare('UPDATE commercial_grants SET limits_json=? WHERE store_id=?').run(JSON.stringify({ storageMb: 5 }), sid); a.db.prepare("UPDATE stores SET limit_overrides=? WHERE id=?").run(JSON.stringify({ storageMb: 5 }), sid); assert.equal((await C('POST', 'code', { path: 'assets/theme.css', content: 'a{color:red}' })).status, 201); assert.equal(J(await C('GET', 'storage')).totalBytes > 1024 * 1024, true);
    const mp = J(await a.call('POST', '/api/stores', { token: M, body: { name: 'Projeto Master S', environment: 'sandbox' } })); a.db.prepare('UPDATE stores SET master=1 WHERE id=?').run(mp.id); assert.equal(J(await C('GET', 'storage', undefined, M, mp.id)).limitMb, 'ilimitado'); assert.ok(store);
  } finally { await a.close(); }
});

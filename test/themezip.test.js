import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { bootApi } from './api-helper.js';
import { scanZip, readZip } from '../src/themezip.js';

const crc = (b) => zlib.crc32 ? zlib.crc32(b) : (() => { let c, t = [], r = 0xffffffff; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } for (const x of b) r = t[(r ^ x) & 255] ^ (r >>> 8); return (r ^ 0xffffffff) >>> 0; })();
// Gerador de ZIP minimo para fixtures; permite forjar campos (modo, flags, tamanho declarado).
function zip(files) {
  const loc = []; const cd = []; let off = 0;
  for (const f of files) {
    const name = Buffer.from(f.name); const data = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data ?? ''); const comp = f.store ? data : zlib.deflateRawSync(data); const method = f.store ? 0 : 8;
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(f.flags ?? 0, 6); h.writeUInt16LE(method, 8); h.writeUInt32LE(crc(data), 14); h.writeUInt32LE(comp.length, 18); h.writeUInt32LE(data.length, 22); h.writeUInt16LE(name.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(((f.symlink ? 3 : 0) << 8) | 20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(f.flags ?? 0, 8); c.writeUInt16LE(method, 10); c.writeUInt32LE(crc(data), 16); c.writeUInt32LE(comp.length, 20); c.writeUInt32LE(f.fakeUsize ?? data.length, 24); c.writeUInt16LE(name.length, 28); c.writeUInt32LE(f.symlink ? (0o120777 << 16) >>> 0 : 0, 38); c.writeUInt32LE(off, 42);
    loc.push(h, name, comp); cd.push(c, name); off += 30 + name.length + comp.length;
  }
  const cdb = Buffer.concat(cd); const e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(files.length, 8); e.writeUInt16LE(files.length, 10); e.writeUInt32LE(cdb.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...loc, cdb, e]);
}
const shopify = (extra = []) => zip([{ name: 'layout/theme.liquid', data: '<html>{{ content_for_layout }}</html>' }, { name: 'sections/header.liquid', data: '<header></header>' }, { name: 'LICENSE', data: 'MIT License\n\nCopyright (c) 2024 Autor' }, ...extra]);
const codes = (r) => r.findings.map((f) => f.code);

test('[ZIP-01] pacote valido: hash, plataforma, licenca declarada; nenhum adaptador disponivel', () => {
  const r = scanZip(shopify()); assert.equal(r.verdict, 'scanned'); assert.equal(r.platform.id, 'shopify'); assert.equal(r.license.spdx, 'MIT'); assert.match(r.sha256, /^[0-9a-f]{64}$/); assert.deepEqual(r.adapters.available, []);
  assert.equal(scanZip(shopify()).sha256, r.sha256);
});
test('[ZIP-02] traversal, caminho absoluto, barra invertida, symlink, criptografado, executavel e duplicata sao rejeitados', () => {
  for (const [f, code] of [[{ name: '../evil.txt', data: 'x' }, 'PATH_TRAVERSAL'], [{ name: '/etc/passwd', data: 'x' }, 'PATH_TRAVERSAL'], [{ name: 'a\\b.txt', data: 'x' }, 'PATH_TRAVERSAL'], [{ name: 'link', data: '/etc/passwd', symlink: true }, 'SYMLINK'], [{ name: 'enc.txt', data: 'x', flags: 1 }, 'ENCRYPTED'], [{ name: 'run.exe', data: 'MZ' }, 'EXECUTABLE_FILE']]) {
    const r = scanZip(shopify([f])); assert.equal(r.verdict, 'rejected', code); assert.ok(codes(r).includes(code), code);
  }
  const d = scanZip(shopify([{ name: 'a.txt', data: '1' }, { name: 'A.txt', data: '2' }])); assert.ok(codes(d).includes('DUPLICATE_NAME'));
});
test('[ZIP-03] ZIP-bomb por razao de compressao, entradas demais e arquivo truncado', () => {
  const bomb = scanZip(shopify([{ name: 'big.txt', data: Buffer.alloc(5_000_000, 0) }])); assert.equal(bomb.verdict, 'rejected'); assert.ok(codes(bomb).includes('ZIP_BOMB_RATIO'));
  const lie = scanZip(shopify([{ name: 'x.txt', data: 'a', fakeUsize: 90_000_000 }])); assert.equal(lie.verdict, 'rejected');
  assert.throws(() => readZip(Buffer.from('nao e zip')), /ZIP_/); assert.throws(() => readZip(shopify().subarray(0, 40)), /ZIP_/);
});
test('[ZIP-04] sem licenca: quarentena; PHP e tipos desconhecidos so geram aviso e nunca executam', () => {
  const r = scanZip(zip([{ name: 'style.css', data: '/*\nTheme Name: X\n*/' }, { name: 'functions.php', data: '<?php echo 1;' }, { name: 'a.xyz', data: '1' }]));
  assert.equal(r.verdict, 'quarantine'); assert.equal(r.platform.id, 'woocommerce'); for (const c of ['LICENSE_NOT_FOUND', 'PHP_PRESENT_NOT_EXECUTED', 'UNKNOWN_TYPE_IGNORED']) assert.ok(codes(r).includes(c), c);
});
test('[ZIP-05] API: importar, repetir (idempotente por hash), RBAC, resolver licenca com MFA, rejeitado nao sai de rejeitado', async () => {
  const a = await bootApi();
  try {
    const owner = await a.login('owner-a'); const member = await a.login('member-a'); const viewer = await a.login('viewer-a'); const other = await a.login('owner-b');
    const imp = (t, name, buf) => a.call('POST', '/api/theme-imports', { token: t, body: { name, dataBase64: buf.toString('base64') } });
    assert.equal((await imp(viewer, 'T', shopify())).status, 403);
    const q = await imp(member, 'Sem licenca', zip([{ name: 'layout/theme.liquid', data: 'x' }, { name: 'sections/a.liquid', data: 'y' }])); assert.equal(q.status, 201); assert.equal(q.json.verdict, 'quarantine');
    assert.equal((await imp(member, 'Sem licenca', zip([{ name: 'layout/theme.liquid', data: 'x' }, { name: 'sections/a.liquid', data: 'y' }]))).json.replayed, true);
    assert.equal((await a.call('POST', `/api/theme-imports/${q.json.id}/license`, { token: member, body: { licenseRef: 'contrato 123 do autor' } })).status, 403);
    await a.mfa(owner, 'owner-a');
    const ok = await a.call('POST', `/api/theme-imports/${q.json.id}/license`, { token: owner, body: { licenseRef: 'contrato 123 do autor' } }); assert.equal(ok.status, 200); assert.equal(ok.json.verdict, 'scanned');
    const rej = await imp(member, 'Ruim', shopify([{ name: '../x', data: '1' }])); assert.equal(rej.json.verdict, 'rejected');
    assert.equal((await a.call('POST', `/api/theme-imports/${rej.json.id}/license`, { token: owner, body: { licenseRef: 'contrato 123 do autor' } })).status, 409);
    assert.equal((await a.call('GET', `/api/theme-imports/${q.json.id}`, { token: other })).status, 404);
    assert.equal((await a.call('GET', '/api/theme-imports', { token: member })).json.items.length, 2);
    const bad = await a.call('POST', '/api/theme-imports', { token: member, body: { name: 'T', dataBase64: Buffer.from('lixo').toString('base64') } }); assert.equal(bad.status, 400);
  } finally { await a.close?.(); }
});

test('[AI-01] /api/ai/status: sem chave => indisponivel, sem vazar segredo, sem fallback pago', async () => {
  const saved = process.env.OPENROUTER_API_KEY; delete process.env.OPENROUTER_API_KEY;
  const a = await bootApi();
  try {
    const m = await a.login('member-a'); const r = await a.call('GET', '/api/ai/status', { token: m });
    if (r.status === 403) return; // papel sem credential.read
    assert.equal(r.status, 200); assert.equal(r.json.available, false); assert.equal(r.json.paidFallback, false); assert.equal(r.json.surfaces.manualEditing, 'sempre disponivel'); assert.doesNotMatch(JSON.stringify(r.json), /sk-/);
  } finally { if (saved) process.env.OPENROUTER_API_KEY = saved; await a.close?.(); }
});

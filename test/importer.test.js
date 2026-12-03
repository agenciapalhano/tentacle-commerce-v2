import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { bootApi } from './api-helper.js';
import { normalizePath, classify } from '../src/importer.js';

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const f = (path, content) => ({ path, content, sha256: sha(content) });
const PROJ = [f('app/package.json', '{"name":"demo"}'), f('app/src/index.js', 'export const x = 1;\n'), f('app/LICENSE', 'MIT License\n\nPermission is hereby granted, free of charge, to any person'), f('app/README.md', '# demo')];
async function setup() { const a = await bootApi(); const T = { owner: await a.login('owner-a'), member: await a.login('member-a'), viewer: await a.login('viewer-a'), other: await a.login('owner-b') }; return { a, T }; }
const preview = (a, token, body, headers) => a.call('POST', '/api/imports', { token, body: { source: 'computer', label: 'pasta app', files: PROJ, ...body }, headers });

test('[IMP-01] preflight: classifica, detecta licenca, preserva hashes e nao executa nada', async () => {
  const { a, T } = await setup();
  try {
    const r = await preview(a, T.member); assert.equal(r.status, 201); const j = r.json;
    assert.equal(j.status, 'previewed'); assert.equal(j.classification.suggested, 'project'); assert.equal(j.manifest.license.spdx, 'MIT'); assert.equal(j.total, 4);
    assert.equal(j.manifest.files.find((x) => x.path === 'app/src/index.js').sha256, sha('export const x = 1;\n'));
    assert.equal(j.manifest.setHash.length, 64); assert.ok(!JSON.stringify(j).includes('export const x'), 'a resposta nao devolve o conteudo');
    assert.equal((await a.call('GET', '/api/projects', { token: T.member })).json.length, 0, 'preflight nao cria registro');
  } finally { await a.close(); }
});

test('[IMP-02] seguranca do preflight: traversal, segredos, pastas de dependencia, hash adulterado e limites', async () => {
  const { a, T } = await setup();
  try {
    for (const p of ['../x', '/etc/passwd', 'a/../../b', 'C:/x', 'a\\b', 'a//b', './a', '']) assert.equal((await preview(a, T.member, { files: [f(p, 'x')] })).status, 400, `caminho ${p}`);
    const mix = await preview(a, T.member, { files: [...PROJ, f('app/.env', 'TOKEN=abc'), f('app/node_modules/x/index.js', '1'), f('app/chave.txt', ['-----BEGIN', 'RSA PRIVATE', 'KEY-----\nabc'].join(' '))] });
    assert.equal(mix.status, 201); assert.equal(mix.json.manifest.blocked.length, 2, '.env e chave privada ficam de fora'); assert.equal(mix.json.manifest.ignored.length, 1); assert.equal(mix.json.total, 4);
    assert.ok(!(await a.call('GET', `/api/imports/${mix.json.id}`, { token: T.member })).text.includes('RSA PRIVATE'));
    assert.equal((await preview(a, T.member, { files: [{ path: 'a.txt', content: 'x', sha256: 'f'.repeat(64) }] })).status, 400, 'hash divergente');
    assert.equal((await preview(a, T.member, { files: [f('a.txt', 'x'), f('a.txt', 'y')] })).status, 400, 'caminho repetido');
    assert.equal((await preview(a, T.member, { files: [f('big.bin', 'x'.repeat(1_000_001))] })).status, 422, 'arquivo grande');
    assert.equal((await preview(a, T.member, { files: [f('só-ignorado/node_modules/a', 'x')] })).status, 400);
    assert.equal((await preview(a, T.viewer)).status, 403, 'viewer nao importa');
    assert.equal((await a.call('POST', '/api/imports', { token: T.member, body: { source: 'computer', label: 'x', files: [] } })).status, 422);
  } finally { await a.close(); }
});

test('[IMP-03] upload do navegador nao pode se declarar Drive/Git; estados das fontes remotas sao honestos', async () => {
  const { a, T } = await setup();
  try {
    const s = (await a.call('GET', '/api/imports/sources', { token: T.viewer })).json; assert.deepEqual(s.map((x) => [x.id, x.state]), [['computer', 'available'], ['git', 'implemented_unproven'], ['drive', 'needs_credential']]); assert.match(s[2].cause, /google-drive\.token/);
    for (const src of ['drive', 'git']) { const r = await preview(a, T.member, { source: src }); assert.equal(r.status, 409); assert.equal(r.json.error.code, 'SOURCE_BLOCKED'); assert.match(r.json.error.detail.reason, /conector|credencial/i); }
    assert.equal((await preview(a, T.member, { source: 'ftp' })).status, 400);
  } finally { await a.close(); }
});

test('[IMP-04] fila: confirmar cria o registro, preserva original, e distribuicao a ambiente fica pendente (nao promove)', async () => {
  const { a, T } = await setup();
  try {
    const pv = (await preview(a, T.member)).json;
    const c = await a.call('POST', `/api/imports/${pv.id}/confirm`, { token: T.member, body: { dest: { kind: 'project', name: 'App importado', environment: 'sandbox' } } });
    assert.equal(c.status, 202); assert.equal(c.json.status, 'done'); assert.equal(c.json.progress, 4); assert.ok(c.json.result.projectId);
    const proj = (await a.call('GET', '/api/projects', { token: T.member })).json; assert.equal(proj.length, 1); assert.match(proj[0].origin, /importado \(computer\)/); assert.deepEqual(proj[0].placements, {}, 'nada foi promovido a ambiente');
    assert.match(c.json.result.distribution.state, /pendente/);
    assert.equal((await a.call('POST', `/api/imports/${pv.id}/confirm`, { token: T.member, body: { dest: { kind: 'project', name: 'Outro' } } })).status, 409, 'confirmar duas vezes');
    const again = (await preview(a, T.member)).json; assert.equal(again.manifest.duplicates.sameSetAs, pv.id, 'conjunto identico e sinalizado como duplicado');
    assert.equal(again.manifest.duplicates.files, 4);
    assert.equal((await a.call('POST', `/api/imports/${again.id}/confirm`, { token: T.member, body: { dest: { kind: 'project', name: 'App importado' } } })).status, 409, 'nome ja existente e recusado antes de enfileirar');
  } finally { await a.close(); }
});

test('[IMP-05] destinos sem central ficam bloqueados com causa; cancelar descarta o conteudo; idempotencia do preflight', async () => {
  const { a, T } = await setup();
  try {
    const pv = (await preview(a, T.member, {}, { 'Idempotency-Key': 'k1' })).json; const rep = await preview(a, T.member, {}, { 'Idempotency-Key': 'k1' });
    assert.equal(rep.json.id, pv.id); assert.equal(rep.json.replayed, true);
    for (const kind of ['connector', 'theme', 'panel', 'document', 'asset']) { const r = await a.call('POST', `/api/imports/${pv.id}/confirm`, { token: T.member, body: { dest: { kind, name: 'x' } } }); assert.equal(r.status, 409, kind); assert.equal(r.json.error.code, 'DEST_NOT_WIRED'); }
    assert.equal((await a.call('POST', `/api/imports/${pv.id}/confirm`, { token: T.member, body: { dest: { kind: 'project', name: 'x', environment: 'producao' } } })).status, 400, 'nao existe ambiente publico');
    const x = await a.call('POST', `/api/imports/${pv.id}/cancel`, { token: T.member }); assert.equal(x.json.status, 'cancelled');
    assert.equal(a.db.prepare('SELECT COUNT(*) AS n FROM import_files WHERE import_id=?').get(pv.id).n, 0, 'conteudo descartado');
    assert.equal((await a.call('POST', `/api/imports/${pv.id}/cancel`, { token: T.member })).status, 409);
  } finally { await a.close(); }
});

test('[IMP-06] isolamento entre organizacoes e listagem sem conteudo', async () => {
  const { a, T } = await setup();
  try {
    const pv = (await preview(a, T.member)).json;
    assert.equal((await a.call('GET', `/api/imports/${pv.id}`, { token: T.other })).status, 404);
    assert.equal((await a.call('POST', `/api/imports/${pv.id}/confirm`, { token: T.other, body: { dest: { kind: 'project', name: 'x' } } })).status, 404);
    assert.equal((await a.call('POST', `/api/imports/${pv.id}/cancel`, { token: T.other })).status, 404);
    assert.equal((await a.call('GET', '/api/imports', { token: T.other })).json.length, 0);
    const l = await a.call('GET', '/api/imports', { token: T.viewer }); assert.equal(l.json.length, 1); assert.equal(l.json[0].manifest, undefined, 'lista nao traz o manifesto completo');
    assert.equal((await a.call('GET', '/api/imports')).status, 401);
  } finally { await a.close(); }
});

test('[IMP-07] reinicio: job em andamento vira falha legivel, sem apagar historico', async () => {
  const { a, T } = await setup();
  try {
    const pv = (await preview(a, T.member)).json; a.db.prepare("UPDATE imports SET status='running' WHERE id=?").run(pv.id);
    const { recoverImports } = await import('../src/importer.js'); recoverImports(a.db);
    const j = (await a.call('GET', `/api/imports/${pv.id}`, { token: T.member })).json; assert.equal(j.status, 'failed'); assert.match(j.error, /INTERRUPTED/);
  } finally { await a.close(); }
});

test('[IMP-08] normalizePath e classify (unidade)', () => {
  assert.equal(normalizePath('a/b.txt'), 'a/b.txt'); assert.equal(normalizePath('a/../b'), null); assert.equal(normalizePath('a\u0000b'), null);
  const mk = (...ps) => ps.map((p) => ({ path: p, class: /\.(png|svg)$/.test(p) ? 'midia' : /\.md$/.test(p) ? 'documento' : 'codigo' }));
  assert.equal(classify(mk('x/theme.json', 'x/a.liquid')).suggested, 'theme'); assert.equal(classify(mk('connector.json')).suggested, 'connector');
  assert.equal(classify(mk('a.png', 'b.svg')).suggested, 'asset'); assert.equal(classify(mk('a.md', 'b.md')).suggested, 'document'); assert.equal(classify(mk('package.json', 'a.js')).suggested, 'project');
});

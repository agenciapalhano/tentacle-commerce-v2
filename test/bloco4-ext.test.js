import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { bootApi } from './api-helper.js';
import { signV4 } from '../src/extconn.js';

const B = '/api/b4'; const AK = ['AKIA', 'TESTTESTTEST12'].join(''); const SK = 'segredo-de-teste-s3-0123456789abcdef'; const GH = ['ghp', '_tokenDeTesteLongoSuficiente1234'].join('');
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

test('[B4-06] SigV4 reproduz o vetor oficial da AWS (GET Object)', () => {
  const r = signV4({ method: 'GET', url: 'https://examplebucket.s3.amazonaws.com/test.txt', headers: { Range: 'bytes=0-9' }, payloadHash: sha(''), accessKey: ['AKIA', 'IOSFODNN7EXAMPLE'].join(''), secretKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY', region: 'us-east-1', amzDate: '20130524T000000Z' });
  assert.equal(r.signature, 'f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41');
});

async function mocks() {
  const st = { objs: new Map(), bad: 0, gh: new Map(), drive: [], ghAuth: [] };
  const srv = http.createServer((q, r) => {
    const chunks = []; q.on('data', (c) => chunks.push(c)); q.on('end', () => {
      const body = Buffer.concat(chunks); const u = new URL(q.url, 'http://x');
      if (u.pathname.startsWith('/tdc-bkt/')) { // verifica a assinatura de verdade
        const auth = q.headers.authorization ?? ''; const sh = /SignedHeaders=([^,]+)/.exec(auth)?.[1] ?? '';
        const hdr = {}; for (const n of sh.split(';')) if (n !== 'host' && n !== 'x-amz-content-sha256' && n !== 'x-amz-date') hdr[n] = q.headers[n];
        const exp = signV4({ method: q.method, url: `http://${q.headers.host}${q.url}`, headers: hdr, payloadHash: q.headers['x-amz-content-sha256'], accessKey: AK, secretKey: SK, region: 'sa-east-1', amzDate: q.headers['x-amz-date'] });
        if (exp.headers.Authorization !== auth || q.headers['x-amz-content-sha256'] !== sha(body)) { st.bad++; r.writeHead(403); return r.end('SignatureDoesNotMatch'); }
        if (q.method === 'PUT') { st.objs.set(u.pathname, body); r.setHeader('etag', `"${crypto.createHash('md5').update(body).digest('hex')}"`); r.writeHead(200); return r.end(); }
        if (q.method === 'GET') { const o = st.objs.get(u.pathname); if (!o) { r.writeHead(404); return r.end(); } r.writeHead(200); return r.end(o); }
        if (q.method === 'HEAD') { r.writeHead(st.objs.has(u.pathname) ? 200 : 404); return r.end(); }
        if (q.method === 'DELETE') { st.objs.delete(u.pathname); r.writeHead(204); return r.end(); }
      }
      if (u.pathname.startsWith('/repos/')) {
        st.ghAuth.push(q.headers.authorization); const f = u.pathname;
        if (q.method === 'GET') { const o = st.gh.get(f); if (!o) { r.writeHead(404); return r.end('{}'); } r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ sha: o.sha })); }
        if (q.method === 'PUT') { const j = JSON.parse(body); const o = st.gh.get(f); if (o && j.sha !== o.sha) { r.writeHead(409); return r.end('{}'); } const ns = sha(j.content).slice(0, 40); st.gh.set(f, { sha: ns, content: j.content, branch: j.branch }); r.writeHead(o ? 200 : 201, { 'content-type': 'application/json' }); return r.end(JSON.stringify({ commit: { sha: ns } })); }
      }
      if (u.pathname === '/upload/drive/v3/files') {
        const txt = body.toString('latin1'); const meta = JSON.parse(/\r\n\r\n(\{.*?\})\r\n--/s.exec(txt)[1]); const m = /Content-Type: [^\r]+\r\n\r\n([\s\S]*)\r\n--tdc[0-9a-f]+--$/.exec(txt.slice(txt.indexOf('}\r\n--') + 3));
        const data = Buffer.from(m[1], 'latin1'); st.drive.push({ meta, auth: q.headers.authorization, data }); r.setHeader('content-type', 'application/json'); return r.end(JSON.stringify({ id: 'drv123456789', name: meta.name, md5Checksum: crypto.createHash('md5').update(data).digest('hex') }));
      }
      r.writeHead(404); r.end();
    });
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); st.url = `http://127.0.0.1:${srv.address().port}`; st.close = () => new Promise((r) => srv.close(r)); return st;
}

test('[B4-06] Conectores externos: bloqueio sem credencial; S3 assinado (replicar/verificar/restaurar/excluir), GitHub push e Drive upload contra mocks', async () => {
  const a = await bootApi(); const m = await mocks();
  try {
    const o = await a.login('owner-a'); const mem = await a.login('member-a'); await a.mfa(o, 'owner-a');
    const c = (t, me, p, body) => a.call(me, p, { token: t, body });
    a.engine.vaultKey = crypto.randomBytes(32).toString('base64'); a.engine.extBases = { github: m.url, drive: m.url };
    const s0 = (await c(mem, 'GET', `${B}/ext`)).json; assert.deepEqual(s0.connectors.map((x) => x.state), ['needs_config', 'needs_config', 'needs_config']);
    assert.equal((await c(mem, 'POST', `${B}/ext/config/s3`, { endpoint: `${m.url}/s3`, region: 'sa-east-1', bucket: 'tdc-bkt' })).status, 403, 'membro não configura');
    for (const bad of [{ endpoint: 'http://example.com', region: 'sa-east-1', bucket: 'tdc-bkt' }, { endpoint: m.url, region: 'X', bucket: 'tdc-bkt' }, { endpoint: m.url, region: 'sa-east-1', bucket: 'A' }]) assert.equal((await c(o, 'POST', `${B}/ext/config/s3`, bad)).status, 400);
    assert.equal((await c(o, 'POST', `${B}/ext/config/s3`, { endpoint: m.url, region: 'sa-east-1', bucket: 'tdc-bkt', pathStyle: true, prefix: 'bk' })).status, 201);
    // custodia: arquivo local
    const content = Buffer.from('conteudo de custodia 🐙 ' + 'x'.repeat(500)); assert.equal((await c(o, 'POST', '/api/custody/files/rel-final', { name: 'rel.txt', mime: 'text/plain', base64: content.toString('base64') })).status, 201);
    const blocked = await c(o, 'POST', `${B}/ext/s3/replicate`, { file: 'rel-final' }); assert.equal(blocked.status, 409, 'sem credencial: bloqueado'); assert.equal(m.objs.size, 0);
    assert.equal(a.engine.db.prepare("SELECT count(*) n FROM audit_events WHERE action='extconn.blocked'").get().n >= 1, true);
    // credenciais no cofre (nunca devolvidas)
    for (const [name, value] of [['s3.access-key-id', AK], ['s3.secret-access-key', SK]]) assert.equal((await c(o, 'PUT', '/api/credentials', { name, value })).status, 201);
    const s1 = (await c(mem, 'GET', `${B}/ext`)); assert.equal(s1.json.connectors[0].state, 'ready_unproven'); assert.doesNotMatch(JSON.stringify(s1.json), new RegExp(SK));
    // chave errada => servidor recusa a assinatura
    await c(o, 'PUT', '/api/credentials', { name: 's3.secret-access-key', value: 'segredo-errado-0123456789abcdef-xx' });
    assert.equal((await c(o, 'POST', `${B}/ext/s3/replicate`, { file: 'rel-final' })).status, 502); assert.ok(m.bad >= 1, 'mock rejeitou assinatura inválida');
    await c(o, 'PUT', '/api/credentials', { name: 's3.secret-access-key', value: SK });
    assert.equal((await c(mem, 'POST', `${B}/ext/s3/replicate`, { file: 'rel-final' })).status, 403, 'membro não replica');
    const rep = await c(o, 'POST', `${B}/ext/s3/replicate`, { file: 'rel-final' }); assert.ok(rep.status < 300, JSON.stringify(rep.json)); const rk = rep.json.replica; assert.equal(m.objs.size, 1);
    assert.equal([...m.objs.values()][0].equals(content), true, 'objeto no S3 é idêntico');
    const vv = (await c(o, 'POST', `${B}/ext/s3/replicas/${rk}/verify`)).json; assert.equal(vv.ok, true, JSON.stringify(vv));
    // corrompe no S3 => verificacao detecta
    const k = [...m.objs.keys()][0]; m.objs.set(k, Buffer.from('adulterado')); const v2 = (await c(o, 'POST', `${B}/ext/s3/replicas/${rk}/verify`)).json; assert.equal(v2.ok, false);
    assert.equal((await c(o, 'POST', `${B}/ext/s3/replicas/${rk}/restore`)).status, 409, 'restauração recusa objeto corrompido');
    m.objs.set(k, content); // restaura objeto bom; apaga local e restaura a partir do S3
    assert.equal((await c(o, 'POST', `${B}/ext/s3/replicas/${rk}/verify`)).json.ok, true);
    const rs = await c(o, 'POST', `${B}/ext/s3/replicas/${rk}/restore`); assert.ok(rs.status < 300); assert.equal(rs.json.sha256, sha(content));
    assert.equal((await c(mem, 'GET', `${B}/ext/s3/replicas`)).json.find((r) => r.key === rk).status, 'verified');
    assert.equal((await c(o, 'POST', `${B}/ext/s3/replicas/${rk}/delete`)).status, 201); assert.equal(m.objs.size, 0);
    assert.equal((await c(o, 'POST', `${B}/ext/s3/replicas/${rk}/verify`)).json.ok, false, 'objeto ausente detectado');
    // GitHub
    assert.equal((await c(o, 'POST', `${B}/ext/config/github`, { repo: 'tentacle/privado', branch: 'main', dir: 'tdc' })).status, 201);
    assert.equal((await c(o, 'POST', `${B}/ext/github/push`, { path: 'a/b.txt', base64: content.toString('base64') })).status, 409, 'sem token: bloqueado');
    await c(o, 'PUT', '/api/credentials', { name: 'github.token', value: GH });
    assert.equal((await c(o, 'POST', `${B}/ext/github/push`, { path: '../x', base64: 'QQ==' })).status, 400);
    const g1 = await c(o, 'POST', `${B}/ext/github/push`, { path: 'a/b.txt', base64: content.toString('base64') }); assert.ok(g1.status < 300); assert.equal(g1.json.created, true);
    const g2 = await c(o, 'POST', `${B}/ext/github/push`, { path: 'a/b.txt', base64: Buffer.from('v2').toString('base64') }); assert.equal(g2.json.created, false, 'segunda vez atualiza com o sha atual');
    assert.ok(m.ghAuth.every((x) => x === `Bearer ${GH}`));
    // Drive
    assert.equal((await c(o, 'POST', `${B}/ext/config/drive`, { folderId: '1AbCdEfGhIjKlMnOpQrStUv' })).status, 201);
    assert.equal((await c(o, 'POST', `${B}/ext/drive/upload`, { name: 'r.txt', base64: content.toString('base64') })).status, 409);
    await c(o, 'PUT', '/api/credentials', { name: 'google-drive.token', value: 'ya29.tokenDeTesteLongoSuficiente' });
    const d = await c(o, 'POST', `${B}/ext/drive/upload`, { name: 'r.txt', mime: 'text/plain', base64: Buffer.from('ola drive').toString('base64') }); assert.ok(d.status < 300, JSON.stringify(d.json)); assert.equal(d.json.md5Match, true);
    assert.equal(m.drive[0].meta.parents[0], '1AbCdEfGhIjKlMnOpQrStUv'); assert.equal(m.drive[0].data.toString(), 'ola drive');
    const all = JSON.stringify((await c(o, 'GET', `${B}/ext/pushes`)).json); assert.equal(all.includes(GH) || all.includes('ya29.'), false);
    assert.equal((await c(a.users ? await a.login('owner-b') : o, 'GET', `${B}/ext/s3/replicas`)).json.length, 0, 'isolamento entre organizações');
  } finally { await m.close(); await a.close(); }
});

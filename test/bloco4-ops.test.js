import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';

const S = '/api/security'; const file = (n) => ({ name: `${n}.txt`, mime: 'text/plain', base64: Buffer.from('ola').toString('base64') });

test('[B4-07] Política de segurança aplicada de verdade: rascunho não vale, aplicada nega no motor, só restringe, protegidas não bloqueiam, liberar restaura', async () => {
  const a = await bootApi();
  try {
    const o = await a.login('owner-a'); const m = await a.login('member-a'); const ob = await a.login('owner-b'); await a.mfa(o, 'owner-a'); await a.mfa(ob, 'owner-b');
    const c = (t, me, p, body) => a.call(me, p, { token: t, body });
    assert.equal((await c(m, 'POST', '/api/custody/files/doc-1', file('a'))).status, 201, 'sem política o membro envia');
    assert.equal((await c(o, 'POST', `${S}/policies/sem-membro-envio`, { name: 'Membro não envia arquivos', effect: 'negar', actions: ['cust.write'], roles: ['member'] })).status, 201);
    assert.equal((await c(m, 'POST', '/api/custody/files/doc-2', file('b'))).status, 201, 'rascunho não é aplicado');
    assert.equal((await c(m, 'POST', `${S}/policies/sem-membro-envio/enforce`, {})).status, 403, 'membro não aplica política');
    assert.equal((await c(o, 'POST', `${S}/policies/sem-membro-envio/enforce`, { on: true })).status, 201);
    const den = await c(m, 'POST', '/api/custody/files/doc-3', file('c')); assert.equal(den.status, 403, 'política aplicada nega no motor');
    assert.ok(a.engine.db.prepare("SELECT count(*) n FROM audit_events WHERE action='cust.write' AND decision='deny' AND reason LIKE 'POLICY_DENY:%'").get().n >= 1, 'negativa auditada com a política');
    assert.equal((await c(o, 'POST', '/api/custody/files/doc-4', file('d'))).status, 201, 'owner não é afetado (papel não listado)');
    assert.equal((await c(ob, 'POST', '/api/custody/files/doc-5', file('e'))).status, 201, 'isolamento: outra org não é afetada');
    assert.equal((await c(m, 'GET', '/api/custody/files')).status, 200, 'leitura segue permitida');
    // não amplia: política "permitir" não concede o que o RBAC nega, e nem pode ser aplicada
    assert.equal((await c(o, 'POST', `${S}/policies/amplia`, { name: 'Viewer envia', effect: 'permitir', actions: ['cust.write'], roles: ['viewer'] })).status, 201);
    assert.equal((await c(o, 'POST', `${S}/policies/amplia/enforce`, { on: true })).status, 400);
    const v = await a.login('viewer-a'); assert.equal((await c(v, 'POST', '/api/custody/files/doc-6', file('f'))).status, 403, 'RBAC continua sendo o piso');
    // ações protegidas não podem ser negadas (sem auto-bloqueio)
    assert.equal((await c(o, 'POST', `${S}/policies/trava`, { name: 'Trava', effect: 'negar', actions: ['sec.write'], roles: ['owner'] })).status, 201);
    assert.equal((await c(o, 'POST', `${S}/policies/trava/enforce`, { on: true })).status, 400);
    // liberar restaura
    assert.equal((await c(o, 'POST', `${S}/policies/sem-membro-envio/enforce`, { on: false })).status, 201);
    assert.equal((await c(m, 'POST', '/api/custody/files/doc-7', file('g'))).status, 201);
    const hist = (await c(o, 'GET', `${S}/policies`)).json.find((p) => p.key === 'sem-membro-envio'); assert.equal(hist.status, 'active');
  } finally { await a.close(); }
});

test('[B4-08] Observabilidade real: coletor grava métricas de sistema e da organização, alerta dispara sozinho e /prometheus expõe só o escopo do chamador', async () => {
  const a = await bootApi();
  try {
    const o = await a.login('owner-a'); const m = await a.login('member-a'); const ob = await a.login('owner-b'); await a.mfa(o, 'owner-a');
    const c = (t, me, p, body) => a.call(me, p, { token: t, body });
    assert.equal((await c(m, 'POST', '/api/infra/collect')).status, 403, 'membro não aciona coleta');
    assert.equal((await c(o, 'POST', '/api/infra/alerts/negativas', { metric: 'security.denials_5m', op: '>', threshold: 0, windowMs: 300000, minSamples: 1 })).status, 201);
    await c(o, 'POST', '/api/infra/collect'); assert.equal((await c(o, 'GET', '/api/infra/alerts/evaluate')).json?.find?.((x) => x.key === 'negativas')?.state ?? 'normal', 'normal');
    // gera negativas reais (viewer tenta gravar) e coleta de novo
    const v = await a.login('viewer-a'); for (let i = 0; i < 3; i += 1) await c(v, 'POST', '/api/custody/files/x-' + i, { name: 'a.txt', base64: 'AAAA' });
    const col = (await c(o, 'POST', '/api/infra/collect')).json; assert.ok(col.samples >= 8, JSON.stringify(col)); assert.ok(col.fired.some((f) => f.alert === 'negativas'), 'alerta disparou automaticamente: ' + JSON.stringify(col));
    assert.equal(a.engine.db.prepare("SELECT count(*) n FROM rec WHERE org_id='org-a' AND kind='ialertev'").get().n >= 1, true, 'evento de alerta registrado');
    const pr = await c(o, 'GET', '/api/infra/prometheus'); assert.equal(pr.status, 200);
    const text = typeof pr.json === 'string' ? pr.json : (pr.text ?? pr.raw ?? JSON.stringify(pr.json)); assert.match(text, /tdc_proc_rss_bytes\{scope="system"\}/); assert.match(text, /tdc_security_denials_5m\{scope="org"\} [1-9]/); assert.match(text, /tdc_up 1/);
    const tb = (await c(ob, 'GET', '/api/infra/prometheus')); const tbt = typeof tb.json === 'string' ? tb.json : (tb.text ?? tb.raw ?? JSON.stringify(tb.json)); assert.doesNotMatch(tbt, /tdc_security_denials_5m\{scope="org"\} [1-9]/, 'outra organização não vê as negativas da org-a');
    assert.equal((await a.call('GET', '/api/infra/prometheus', {})).status, 401, 'sem autenticação não expõe');
  } finally { await a.close(); }
});

test('[B4-09] Receber distribuição: assinatura e SHA-256 verificados, release imutável, promoção e execução contida no ambiente de destino; adulteração e outra org barradas', async () => {
  const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path'); const http = await import('node:http');
  const { createUser } = await import('./identity-shim.js'); const { zipStore } = await import('../src/distribution.js'); const { stopRuntime } = await import('../src/runtime.js');
  const a = await bootApi(); a.engine.runtimeHome = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-b4r-'));
  a.users['approver-a'] = { ...createUser(a.engine.db, { id: 'approver-a', orgId: 'org-a', kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: 'org-a' };
  try {
    const o = await a.login('owner-a'); const m = await a.login('member-a'); const ap = await a.login('approver-a'); const ob = await a.login('owner-b'); await a.mfa(o, 'owner-a'); await a.mfa(ob, 'owner-b');
    const c = (t, me, p, body) => a.call(me, p, { token: t, body });
    const id = (await c(m, 'POST', '/api/projects', { name: 'App Dist', kind: 'project' })).json.id; const W = (s) => `/api/projects/${id}/ws/${s}`;
    const src = "import http from 'node:http';\nhttp.createServer((q, r) => r.end('distribuido-v1')).listen(Number(process.env.PORT), '127.0.0.1');\n";
    const cm = (await c(m, 'POST', W('commit'), { message: 'v1', changes: [{ op: 'write', path: 'server.mjs', content: src }, { op: 'write', path: 'README.md', content: 'x' }] })).json;
    await c(m, 'POST', `/api/projects/${id}/versions/label`, { commit: cm.id, channel: 'candidate', label: 'rc1' });
    const d = (await c(ap, 'POST', `/api/projects/${id}/distributions`, { commit: cm.id, targetEnv: 'testing' })).json;
    const dl = await fetch(a.base + d.downloadPath, { headers: { Authorization: `Bearer ${d.token}` } }); const zip = Buffer.from(await dl.arrayBuffer());
    assert.equal((await c(m, 'POST', '/api/b4/dist/receive', { zipBase64: zip.toString('base64') })).status, 403, 'membro não implanta');
    assert.equal((await c(ob, 'POST', '/api/b4/dist/receive', { zipBase64: zip.toString('base64') })).status, 404, 'outra organização não recebe');
    // adulteração do conteúdo (hash) e do manifesto (assinatura)
    const { readZip } = await import('../src/themezip.js'); const ents = readZip(zip).map((e) => { const s = e.lho + 30 + zip.readUInt16LE(e.lho + 26) + zip.readUInt16LE(e.lho + 28); return { name: e.name, data: Buffer.from(zip.subarray(s, s + e.csize)) }; });
    const tampered = ents.map((e) => (e.name === 'files/server.mjs' ? { ...e, data: Buffer.from(src.replace('v1', 'EVIL')) } : e));
    const base0 = a.engine.db.prepare('SELECT count(*) n FROM releases WHERE project_id=?').get(id).n; const rc = () => a.engine.db.prepare('SELECT count(*) n FROM releases WHERE project_id=?').get(id).n; const t1 = await c(o, 'POST', '/api/b4/dist/receive', { zipBase64: zipStore(tampered).toString('base64') }); assert.equal(t1.status, 422, 'hash divergente ' + t1.text); assert.equal(rc(), base0, 'após hash ' + t1.text);
    const meta = JSON.parse(ents.find((e) => e.name === 'TDC-DISTRIBUTION.json').data.toString()); const forged = ents.map((e) => (e.name === 'TDC-DISTRIBUTION.json' ? { ...e, data: Buffer.from(JSON.stringify({ ...meta, manifest: meta.manifest.replace('"testing"', '"staging"') })) } : e));
    assert.equal((await c(o, 'POST', '/api/b4/dist/receive', { zipBase64: zipStore(forged).toString('base64') })).status, 422, 'assinatura inválida');
    assert.ok(a.engine.db.prepare("SELECT count(*) n FROM audit_events WHERE action='dist.receive' AND decision='deny'").get().n >= 2);
    const none = a.engine.db.prepare("SELECT count(*) n FROM releases WHERE project_id=?").get(id).n; assert.equal(none, base0, 'nada foi criado antes de passar nas verificações');
    // recebimento válido
    const r = await c(o, 'POST', '/api/b4/dist/receive', { zipBase64: zip.toString('base64') }); assert.ok(r.status < 300, r.text); assert.equal(r.json.environment, 'testing'); assert.match(r.json.version, /^dist-/);
    const port = r.json.runtime?.port ?? a.engine.db.prepare("SELECT port FROM runtimes WHERE project_id=? AND environment='testing'").get(id).port;
    const body = await new Promise((res, rej) => http.get({ host: '127.0.0.1', port, path: '/' }, (x) => { let s = ''; x.on('data', (k) => (s += k)); x.on('end', () => res(s)); }).on('error', rej)); assert.equal(body, 'distribuido-v1');
    const again = await c(o, 'POST', '/api/b4/dist/receive', { zipBase64: zip.toString('base64') }); assert.ok(again.status < 300, 'reenvio idempotente'); assert.equal(again.json.replayed, true);
    await stopRuntime(a.engine, { id: 'owner-a', orgId: 'org-a', kind: 'human', roles: ['owner'], projects: '*', mfaAt: a.engine.now() }, id, 'testing');
  } finally { await a.close(); }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { bootApi } from './api-helper.js';
import { createUser } from './identity-shim.js';

async function setup() {
  const a = await bootApi();
  a.users['approver-a'] = { ...createUser(a.engine.db, { id: 'approver-a', orgId: 'org-a', kind: 'human', roles: ['approver'], projects: '*', password: a.pw, synthetic: true }), orgId: 'org-a' };
  const t = {}; for (const u of ['owner-a', 'member-a', 'viewer-a', 'owner-b', 'approver-a']) t[u] = await a.login(u);
  const call = (m, u, p, body) => a.call(m, p, { token: t[u], body });
  return { a, t, get: (u, p) => call('GET', u, p), post: (u, p, body = {}) => call('POST', u, p, body) };
}
const F = '/api/infra'; const C = '/api/custody'; const S = '/api/security';
const b64 = (s) => Buffer.from(s).toString('base64');

test('[OPS-01] Infraestrutura: snapshot real, métricas, alertas com estado, saúde, hosting preparado ≠ aplicado, Data Center isolado', async () => {
  const { a, get, post } = await setup();
  try {
    const s = (await get('viewer-a', `${F}/snapshot`)).json; assert.equal(s.node, process.version); assert.ok(s.rssBytes > 0 && s.dbBytes > 0);
    assert.equal((await post('member-a', `${F}/sample`)).status, 403, 'só owner coleta'); assert.equal((await get('viewer-a', `${F}/series?name=proc.rss_bytes`)).json.points.length, 0, 'sem amostra → indisponível'); assert.match((await get('viewer-a', `${F}/series?name=proc.rss_bytes`)).json.note, /indisponível/);
    assert.equal((await post('owner-a', `${F}/sample`)).json.sampled, true); await post('owner-a', `${F}/sample`); const sr = (await get('viewer-a', `${F}/series?name=proc.rss_bytes&sinceMs=600000&bucketMs=600000`)).json; assert.equal(sr.points.reduce((x, y) => x + y.n, 0), 2); assert.equal((await get('viewer-a', `${F}/series?name=Bad Name`)).status, 400);
    assert.equal((await post('owner-a', `${F}/alerts/mem-alta`, { metric: 'proc.rss_bytes', op: '>', threshold: 1, windowMs: 600000 })).status, 201); assert.equal((await post('owner-a', `${F}/alerts/mem-baixa`, { metric: 'proc.rss_bytes', op: '<', threshold: 1, windowMs: 600000 })).status, 201); assert.equal((await post('owner-a', `${F}/alerts/sem-dado`, { metric: 'disk.nada', op: '>', threshold: 1 })).status, 201);
    const ev = (await post('owner-a', `${F}/alerts/evaluate`)).json; const st = Object.fromEntries(ev.map((x) => [x.key, x.state])); assert.deepEqual(st, { 'mem-alta': 'disparado', 'mem-baixa': 'normal', 'sem-dado': 'sem dados' }); const ev2 = (await get('viewer-a', `${F}/alerts`)).json; assert.ok(ev2.events.length >= 2, 'transições registradas'); assert.equal((await post('member-a', `${F}/alerts/evaluate`)).status, 403);
    assert.equal((await get('viewer-a', `${F}/health`)).json.checks.find((c) => c.id === 'db').status, 'ok');
    const h = (await get('viewer-a', `${F}/hosting`)).json; assert.equal(h.applied, false); assert.match(h.note, /NUNCA aplicada/); const dc = (await get('viewer-a', `${F}/data`)).json; assert.ok(dc.tables.some((t) => t.table === 'rec' && t.scope === 'por organização')); assert.equal(dc.tables.find((t) => t.scope === 'sistema').rows, null);
    assert.equal((await post('owner-a', `${F}/integrity`)).json.ok, true);
    // domínio / DNS / e-mail / host
    assert.equal((await post('owner-a', `${F}/domains/dom-um`, { name: 'http://x', target: '1.2.3.4' })).status, 400); assert.equal((await post('owner-a', `${F}/domains/dom-um`, { name: 'app.exemplo.com.br', target: '203.0.113.10' })).json.tls, 'não emitido');
    const plan = (await get('viewer-a', `${F}/domains/dom-um/plan`)).json; assert.equal(plan.records[0].type, 'A'); assert.equal(plan.verified, false); assert.ok(plan.records.some((r) => r.type === 'TXT' && /tdc-verification=[a-f0-9]{24}/.test(r.value)));
    const chk = (await post('viewer-a', `${F}/domains/dom-um/check`, { observed: [{ type: 'A', name: 'app.exemplo.com.br.', value: '203.0.113.10' }] })).json; assert.equal(chk.matched, 1); assert.equal(chk.ok, false); assert.match(chk.note, /não consulta DNS/);
    const m1 = (await post('viewer-a', `${F}/mail/check`, { spf: 'v=spf1 +all', dkim: 'v=DKIM1; k=rsa; p=ABC', dmarc: 'v=DMARC1; p=none' })).json; assert.equal(m1.grade, 'reprovado'); assert.ok(m1.findings.some((f) => /\+all/.test(f.msg)));
    const m2 = (await post('viewer-a', `${F}/mail/check`, { spf: 'v=spf1 include:_spf.x.com -all', dkim: `v=DKIM1; k=rsa; p=${'A'.repeat(380)}`, dmarc: 'v=DMARC1; p=reject; rua=mailto:d@x.com' })).json; assert.equal(m2.grade, 'aprovado');
    assert.equal((await post('owner-a', `${F}/hosts/srv-um`, { name: 'S', kind: 'servidor', address: 'http://x' })).status, 400); assert.equal((await post('owner-a', `${F}/hosts/srv-um`, { name: 'S', kind: 'servidor', address: 'srv1.exemplo.com' })).json.reachability, 'não verificada');
    assert.equal((await get('owner-b', `${F}/domains`)).json.length, 0); assert.equal((await get('owner-b', `${F}/hosts`)).json.length, 0);
  } finally { await a.close(); }
});

test('[OPS-02] Migração com gates, FinOps com tetos reais e custo R$0', async () => {
  const { a, t, get, post } = await setup();
  try {
    const step = { id: 's1', title: 'copiar', verify: 'contagem igual', rollback: 'restaurar' };
    await post('owner-a', `${F}/migrations/mig-um`, { name: 'M', from: 'a', to: 'b', steps: [step, { id: 's2', title: 'trocar', verify: '', rollback: '' }] }); assert.equal((await post('owner-a', `${F}/migrations/mig-um/advance`, { to: 'validado' })).status, 409, 'passo sem verificação/reversão'); assert.equal((await post('owner-a', `${F}/migrations/mig-um`, { name: 'M', from: 'a', to: 'b', steps: [step], backupRef: '' })).json.status, 'plano');
    assert.equal((await post('owner-a', `${F}/migrations/mig-um/advance`, { to: 'validado' })).status, 409, 'sem backup de referência'); await post('owner-a', `${F}/migrations/mig-um`, { name: 'M', from: 'a', to: 'b', steps: [step], backupRef: 'bk-teste' });
    assert.equal((await post('owner-a', `${F}/migrations/mig-um/advance`, { to: 'validado' })).json.status, 'validado'); assert.equal((await post('owner-a', `${F}/migrations/mig-um/advance`, { to: 'aprovado' })).status, 403, 'mesma pessoa não aprova');
    await a.engine.db.prepare("UPDATE rec SET created_by='alguem', updated_by='alguem' WHERE kind='imig'").run(); assert.equal((await post('owner-a', `${F}/migrations/mig-um/advance`, { to: 'aprovado' })).json.status, 'aprovado'); assert.equal((await post('owner-a', `${F}/migrations/mig-um/advance`, { to: 'executado' })).status, 409, 'evidência obrigatória');
    assert.equal((await post('owner-a', `${F}/migrations/mig-um/advance`, { to: 'executado', evidence: 'log da execução manual #1' })).json.status, 'executado');
    // FinOps
    assert.equal((await get('viewer-a', `${F}/finops`)).json.costBRL, 0); assert.equal((await post('member-a', `${F}/finops/budget`, { projectId: 'PRJ-A', ceiling: 100000 })).status, 403); assert.equal((await post('owner-a', `${F}/finops/budget`, { projectId: 'PRJ-A', ceiling: 1000 })).json.ceiling, 1000);
    a.engine.db.prepare("INSERT INTO usage_ledger(key,org_id,project_id,session_id,task_id,reserved,confirmed,status,at_ms) VALUES ('k1','org-a','PRJ-A','s','t',900,900,'confirmed',1)").run(); const f = (await get('viewer-a', `${F}/finops`)).json.projects.find((x) => x.project === 'PRJ-A'); assert.equal(f.state, 'alerta'); assert.equal(f.usedPct, 90); assert.equal((await get('owner-b', `${F}/finops`)).json.projects.length, 0);
    void t;
  } finally { await a.close(); }
});

test('[OPS-03] Storage: cota, versões, hash reverificado na leitura, bloqueios; isolamento entre organizações', async () => {
  const { a, get, post } = await setup();
  try {
    assert.equal((await post('viewer-a', `${C}/files/doc-um`, { name: 'a.txt', base64: b64('x') })).status, 403);
    assert.equal((await post('member-a', `${C}/files/doc-um`, { name: '../a.txt', base64: b64('x') })).status, 400, 'traversal'); assert.equal((await post('member-a', `${C}/files/doc-um`, { name: 'run.exe', base64: b64('x') })).status, 400, 'executável'); assert.equal((await post('member-a', `${C}/files/doc-um`, { name: 'a.txt', base64: '***' })).status, 400);
    const v1 = (await post('member-a', `${C}/files/doc-um`, { name: 'a.txt', mime: 'text/plain', base64: b64('versão um') })).json; assert.equal(v1.versions.length, 1); const v2 = (await post('member-a', `${C}/files/doc-um`, { name: 'a.txt', mime: 'text/plain', base64: b64('versão dois') })).json; assert.equal(v2.versions.length, 2);
    const g1 = (await get('viewer-a', `${C}/files/doc-um?version=1`)).json; assert.equal(Buffer.from(g1.base64, 'base64').toString(), 'versão um'); assert.equal(g1.sha256, crypto.createHash('sha256').update('versão um').digest('hex')); assert.equal(Buffer.from((await get('viewer-a', `${C}/files/doc-um`)).json.base64, 'base64').toString(), 'versão dois');
    // corrupção detectada
    const fs = await import('node:fs'); const path = await import('node:path'); const dir = path.join(a.engine.workRoot, '_custody', 'org-a'); fs.writeFileSync(path.join(dir, g1.sha256), 'adulterado'); const bad = await get('viewer-a', `${C}/files/doc-um?version=1`); assert.equal(bad.status, 409); assert.match(JSON.stringify(bad.json), /CORRUPTED|integridade/);
    // cota
    assert.equal((await post('owner-a', `${C}/quota`, { bytes: 2048 })).json.bytes, 2048); assert.equal((await post('member-a', `${C}/files/grande`, { name: 'g.bin', base64: b64('z'.repeat(3000)) })).status, 409, 'cota excedida'); assert.equal((await post('member-a', `${C}/quota`, { bytes: 99999 })).status, 403);
    const u = (await get('viewer-a', `${C}/usage`)).json; assert.equal(u.files, 1); assert.equal(u.destinations.find((d) => d.kind === 'drive').state, 'não conectado');
    assert.equal((await get('owner-b', `${C}/files`)).json.length, 0); assert.equal((await get('owner-b', `${C}/files/doc-um`)).status, 404, 'outra org não lê');
    assert.equal((await post('owner-a', `${C}/files/doc-um/remove`)).json.removed, true); assert.equal((await get('viewer-a', `${C}/files/doc-um`)).status, 404);
  } finally { await a.close(); }
});

test('[OPS-04] Backup & Recovery: cria, verifica, detecta corrupção, prova restauração isolada, retenção', async () => {
  const { a, t, get, post } = await setup();
  try {
    assert.equal((await post('member-a', `${C}/backups`)).status, 403); assert.equal((await post('owner-a', `${C}/backups`)).status, 403, 'MFA recente'); await a.mfa(t['owner-a'], 'owner-a');
    const b = (await post('owner-a', `${C}/backups`)).json; assert.match(b.name, /^bk-\d{8}T\d{6}-[a-f0-9]{4}$/); assert.match(b.scope, /sistema inteiro/);
    assert.equal((await get('viewer-a', `${C}/backups`)).json[0].name, b.name); assert.equal((await get('viewer-a', `${C}/backups/${b.name}/verify`)).json.ok, true);
    await a.mfa(t['owner-a'], 'owner-a'); const rc = await post('owner-a', `${C}/backups/${b.name}/restore-check`); assert.equal(rc.status, 201); assert.equal(rc.json.ok, true); assert.equal(rc.json.integrity ?? 'ok', 'ok'); assert.match(rc.json.note, /NÃO substitui/);
    const fs = await import('node:fs'); const path = await import('node:path'); const bd = path.join(path.dirname(a.engine.workRoot), `${path.basename(a.engine.workRoot)}-backups`, b.name); fs.appendFileSync(path.join(bd, 'pilot.db'), 'x'); const v = (await get('viewer-a', `${C}/backups/${b.name}/verify`)).json; assert.equal(v.ok, false); assert.deepEqual(v.corrupted, ['pilot.db']);
    await a.mfa(t['owner-a'], 'owner-a'); const rc2 = await post('owner-a', `${C}/backups/${b.name}/restore-check`); assert.equal(rc2.status, 409, 'backup corrompido não restaura'); assert.equal((await get('viewer-a', `${C}/backups/bk-19990101T000000-abcd/verify`)).status, 404); assert.equal((await post('owner-a', `${C}/backups/prune`, { keep: 1 })).status, 201);
    fs.rmSync(path.dirname(bd), { recursive: true, force: true });
  } finally { await a.close(); }
});

test('[OPS-05] Documentos, prompts, intranet e Recall: versão, diff, aprovação separada, renderização controlada, recuperação com fonte', async () => {
  const { a, get, post } = await setup();
  try {
    await post('member-a', `${C}/docs/manual-um`, { title: 'Manual de deploy', body: 'Passo 1: gerar o build.\nPasso 2: validar a assinatura do pacote.' }); await post('member-a', `${C}/docs/manual-um`, { title: 'Manual de deploy', body: 'Passo 1: gerar o build.\nPasso 2: validar o SHA-256 do pacote.\nPasso 3: publicar no ambiente de teste.' });
    const d = (await get('viewer-a', `${C}/docs/manual-um/diff?from=1&to=2`)).json; assert.equal(d.added, 2); assert.equal(d.removed, 1);
    assert.equal((await post('member-a', `${C}/docs/manual-um/advance`, { to: 'em_revisao' })).json.status, 'em_revisao'); assert.equal((await post('member-a', `${C}/docs/manual-um/advance`, { to: 'aprovado' })).status, 403); assert.equal((await post('approver-a', `${C}/docs/manual-um/advance`, { to: 'aprovado' })).status, 403, 'approver sem cust.write'); 
    a.engine.db.prepare("UPDATE rec SET created_by='x', updated_by='x' WHERE kind='idoc'").run(); // aprovador diferente do autor
    assert.equal((await post('owner-a', `${C}/docs/manual-um/advance`, { to: 'aprovado' })).json.status, 'aprovado'); assert.equal((await post('member-a', `${C}/docs/manual-um`, { title: 'x', body: 'y' })).status, 409, 'aprovado é imutável');
    // prompts
    assert.equal((await post('member-a', `${C}/prompts/rev-texto`, { title: 'Revisão', template: 'Revise {{texto}} no tom {{tom}}', variables: { texto: { required: true } } })).status, 400, 'variável não declarada'); assert.equal((await post('member-a', `${C}/prompts/rev-texto`, { title: 'Revisão', template: `chave ${'sk' + '-or-v1-'}abcdefghijklmnopqrstuvwx` })).status, 400, 'segredo');
    await post('member-a', `${C}/prompts/rev-texto`, { title: 'Revisão', template: 'Revise {{texto}} no tom {{tom}}' }); assert.equal((await post('member-a', `${C}/prompts/rev-texto/render`, { vars: { texto: 'a', tom: 'b' } })).status, 409, 'só aprovado renderiza'); a.engine.db.prepare("UPDATE rec SET created_by='x', updated_by='x' WHERE kind='iprompt'").run();
    assert.equal((await post('owner-a', `${C}/prompts/rev-texto/advance`, { to: 'aprovado' })).json.status, 'aprovado'); assert.equal((await post('member-a', `${C}/prompts/rev-texto/render`, { vars: { texto: 'meu texto' } })).status, 400, 'variável obrigatória'); assert.equal((await post('member-a', `${C}/prompts/rev-texto/render`, { vars: { texto: 'meu texto', tom: 'formal', x: 1 } })).status, 400, 'não declarada'); assert.equal((await post('member-a', `${C}/prompts/rev-texto/render`, { vars: { texto: 'meu texto', tom: 'formal' } })).json.text, 'Revise meu texto no tom formal');
    // intranet por papel + leitura
    await post('member-a', `${C}/pages/aviso-geral`, { title: 'Aviso', body: 'Manutenção no sábado.', pinned: true }); await post('member-a', `${C}/pages/so-owner`, { title: 'Reservado', body: 'x', audience: ['owner'] }); assert.equal((await get('viewer-a', `${C}/pages`)).json.length, 1); assert.equal((await get('viewer-a', `${C}/pages/so-owner`)).status, 403); assert.equal((await get('viewer-a', `${C}/pages/aviso-geral`)).status, 200); assert.equal((await get('viewer-a', `${C}/pages`)).json[0].read, true); assert.equal((await get('owner-a', `${C}/pages/aviso-geral/readers`)).json[0].user, 'viewer-a'); assert.equal((await get('viewer-a', `${C}/pages/aviso-geral/readers`)).status, 403);
    // Recall
    const r = (await post('viewer-a', `${C}/recall`, { q: 'como validar o SHA-256 do pacote?' })).json; assert.equal(r.results[0].source.key, 'manual-um'); assert.equal(r.results[0].source.version, 4, 'cita a versão vigente (2 edições + 2 transições)'); assert.match(r.results[0].snippet, /SHA-256/);
    const none = (await post('viewer-a', `${C}/recall`, { q: 'receita de bolo de cenoura' })).json; assert.deepEqual(none.results, []); assert.match(none.note, /Não há resposta sem fonte/); assert.equal((await post('viewer-a', `${C}/recall`, { q: 'de a o' })).status, 400); assert.deepEqual((await post('owner-b', `${C}/recall`, { q: 'validar pacote' })).json.results, [], 'isolamento');
  } finally { await a.close(); }
});

test('[OPS-06] Drive Manager: registro com hash, verificação, divergência e importação dos manifestos versionados', async () => {
  const { a, get, post } = await setup();
  try {
    const h = crypto.createHash('sha256').update('arquivo').digest('hex'); assert.equal((await post('member-a', `${C}/drive/pacote-um`, { driveId: '1abc', name: 'pacote.zip', sha256: 'curto' })).status, 400); await post('member-a', `${C}/drive/pacote-um`, { driveId: '1abc', name: 'pacote.zip', sha256: h });
    assert.equal((await post('member-a', `${C}/drive/pacote-um/verify`, { sha256: h })).json.integrity, 'verificado'); const d = (await post('member-a', `${C}/drive/pacote-um/verify`, { sha256: 'f'.repeat(64) })).json; assert.equal(d.match, false); assert.equal((await get('viewer-a', `${C}/drive`)).json[0].integrity, 'DIVERGENTE'); assert.equal((await get('viewer-a', `${C}/drive`)).json[0].checks.length, 2);
    const imp = (await post('member-a', `${C}/drive/import`)).json; assert.ok(imp.imported >= 1, 'manifestos do repositório'); assert.equal((await post('member-a', `${C}/drive/import`)).json.imported, 0, 'idempotente'); assert.equal((await get('owner-b', `${C}/drive`)).json.length, 0);
  } finally { await a.close(); }
});

test('[SEC-3D-01] Security Center: postura medida com evidência, achados com SLA e aceite separado, incidentes, políticas simuladas, sessões', async () => {
  const { a, t, get, post } = await setup();
  try {
    const p = (await get('viewer-a', `${S}/posture`)).json; const by = Object.fromEntries(p.checks.map((c) => [c.id, c])); assert.equal(by['mais-de-um-owner'].status, 'falha'); assert.equal(by['backup-recente'].status, 'desconhecido'); assert.equal(by['credenciais-rotacao'].status, 'desconhecido'); assert.equal(by['segredos-no-repositorio'].status, 'ok'); assert.ok(p.summary.desconhecido >= 2); assert.match(p.note, /desconhecido” não conta/);
    assert.equal((await post('owner-a', `${S}/findings/sync`)).json.created, p.checks.filter((c) => c.status === 'falha').length); assert.equal((await post('owner-a', `${S}/findings/sync`)).json.created, 0, 'idempotente');
    await post('owner-a', `${S}/findings/ach-um`, { title: 'Falha X', severity: 'alta', evidence: 'log' }); let f = (await get('viewer-a', `${S}/findings`)).json.find((x) => x.key === 'ach-um'); assert.equal(Math.round((Date.parse(f.dueAt) - Date.parse(f.createdAt)) / 86400000), 30); assert.equal(f.overdue, false);
    assert.equal((await post('owner-a', `${S}/findings/ach-um/status`, { to: 'aceito', justification: 'risco aceito pelo comitê', until: new Date(Date.now() + 30 * 86400000).toISOString() })).status, 403, 'quem registrou não aceita'); a.engine.db.prepare("UPDATE rec SET created_by='x', updated_by='x' WHERE kind='sfind' AND key='ach-um'").run();
    assert.equal((await post('owner-a', `${S}/findings/ach-um/status`, { to: 'aceito', justification: 'curta' })).status, 409); assert.equal((await post('owner-a', `${S}/findings/ach-um/status`, { to: 'aceito', justification: 'risco aceito pelo comitê', until: new Date(Date.now() + 900 * 86400000).toISOString() })).status, 400, 'validade máxima'); assert.equal((await post('owner-a', `${S}/findings/ach-um/status`, { to: 'aceito', justification: 'risco aceito pelo comitê', until: new Date(Date.now() + 30 * 86400000).toISOString() })).json.status, 'aceito');
    // incidentes
    const inc = (await post('owner-a', `${S}/incidents/inc-um`, { title: 'Vazamento', severity: 'critica', personalData: true })).json; assert.ok(inc.notifyAnpdBy); assert.equal((await post('owner-a', `${S}/incidents/inc-um/advance`, { to: 'resolvido', note: 'pulou etapas' })).status, 409); assert.equal((await post('owner-a', `${S}/incidents/inc-um/advance`, { to: 'contido', note: '' })).status, 409, 'nota obrigatória'); const c = (await post('owner-a', `${S}/incidents/inc-um/advance`, { to: 'contido', note: 'credencial revogada' })).json; assert.equal(c.timeline.length, 2);
    // políticas simuladas
    await post('owner-a', `${S}/policies/mfa-gateway`, { name: 'MFA no gateway', effect: 'permitir', actions: ['int.key'], requireFreshMfa: true }); const s1 = (await post('viewer-a', `${S}/simulate`, { action: 'int.key', roles: ['owner'], mfaFresh: false })).json; assert.equal(s1.decision, 'negado'); assert.equal(s1.enforced, false); assert.equal((await post('viewer-a', `${S}/simulate`, { action: 'int.key', roles: ['owner'], mfaFresh: true })).json.decision, 'permitido'); assert.equal((await post('viewer-a', `${S}/simulate`, { action: 'int.key', roles: ['viewer'] })).json.decision, 'negado'); assert.equal((await post('viewer-a', `${S}/simulate`, { action: 'nao.existe', roles: [] })).status, 400);
    const am = (await get('viewer-a', `${S}/access-matrix`)).json; assert.deepEqual(am.actions.find((x) => x.action === 'int.admin').roles, ['owner']);
    // identidade e sessões
    const idn = (await get('viewer-a', `${S}/identity`)).json; assert.ok(idn.some((u) => u.id === 'owner-a') && !idn.some((u) => u.id === 'owner-b')); assert.ok(idn.find((u) => u.id === 'member-a').activeSessions >= 1);
    assert.equal((await post('owner-a', `${S}/identity/member-a/revoke-sessions`)).status, 403, 'MFA'); await a.mfa(t['owner-a'], 'owner-a'); assert.ok((await post('owner-a', `${S}/identity/member-a/revoke-sessions`)).json.revoked >= 1); assert.equal((await get('member-a', `${S}/overview`)).status, 401); assert.equal((await post('owner-a', `${S}/identity/owner-b/revoke-sessions`)).status, 404, 'outra org');
  } finally { await a.close(); }
});

test('[SEC-3D-02] Privacidade LGPD, retenção e auditoria: inventário, bases legais, DSR com prazo e atendimento real, retenção com dry-run, export com SHA-256', async () => {
  const { a, t, get, post } = await setup();
  try {
    const act = { name: 'CRM', purpose: 'relacionamento', categories: ['contato'], legalBasis: 'consentimento', processors: [] };
    assert.equal((await post('owner-a', `${S}/privacy/activities/crm-ativ`, { ...act, legalBasis: 'qualquer' })).status, 400); assert.equal((await post('owner-a', `${S}/privacy/activities/crm-ativ`, { ...act, legalBasis: 'interesse-legitimo', sensitive: true })).status, 400, 'art. 11'); assert.equal((await post('owner-a', `${S}/privacy/activities/crm-ativ`, { ...act, internationalTransfer: true })).status, 409, 'salvaguarda');
    await post('owner-a', `${S}/privacy/activities/crm-ativ`, act); const ro = (await get('viewer-a', `${S}/privacy/ropa`)).json; assert.ok(ro.gaps.some((g) => g.gap.includes('retenção'))); assert.match(ro.note, /não é parecer jurídico/);
    // DSR integrado ao CRM de marketing
    const M = '/api/marketing'; const ct = (await post('member-a', `${M}/contacts`, { name: 'Ana', email: 'ana@exemplo.com', source: 'site' })).json; await post('owner-a', `${S}/privacy/requests/dsr-acesso`, { type: 'acesso', subject: 'Ana', contact: ct.key }); const r1 = (await post('owner-a', `${S}/privacy/requests/dsr-acesso/fulfil`, {})).json; assert.equal(r1.status, 'atendida'); assert.equal(r1.result.contact.email, 'ana@exemplo.com');
    await post('owner-a', `${S}/privacy/requests/dsr-elim`, { type: 'eliminacao', subject: 'Ana', contact: ct.key }); assert.equal((await post('owner-a', `${S}/privacy/requests/dsr-elim/fulfil`, {})).status, 403, 'eliminação exige MFA'); await a.mfa(t['owner-a'], 'owner-a'); assert.equal((await post('owner-a', `${S}/privacy/requests/dsr-elim/fulfil`, {})).json.result.erased, true); assert.equal((await get('viewer-a', `${M}/contacts/${ct.key}/export`)).json.contact.email, null);
    await post('owner-a', `${S}/privacy/requests/dsr-rec`, { type: 'correcao', subject: 'Bia' }); assert.equal((await post('owner-a', `${S}/privacy/requests/dsr-rec/fulfil`, { refuse: true, reason: 'curta' })).status, 409); assert.equal((await post('owner-a', `${S}/privacy/requests/dsr-rec/fulfil`, { refuse: true, reason: 'titular não identificado' })).json.status, 'recusada'); assert.equal((await post('owner-a', `${S}/privacy/requests/dsr-rec/fulfil`, {})).status, 409);
    const dl = (await get('viewer-a', `${S}/privacy/requests`)).json.find((x) => x.key === 'dsr-acesso'); assert.equal(Math.round((Date.parse(dl.dueAt) - Date.parse(dl.createdAt)) / 86400000), 15); assert.equal((await get('owner-b', `${S}/privacy/requests`)).json.length, 0);
    // retenção
    const old = Date.now() - 100 * 86400000; for (let i = 0; i < 3; i++) a.engine.db.prepare("INSERT INTO gw_calls(id,org_id,api_id,key_id,route,status,reason,ms,at,at_ms) VALUES (?,?,?,?,?,?,?,?,?,?)").run(`gc${i}`, 'org-a', 'x', 'k', 'GET /', 200, 'ok', 1, new Date(old).toISOString(), old); a.engine.db.prepare("INSERT INTO gw_calls(id,org_id,api_id,key_id,route,status,reason,ms,at,at_ms) VALUES ('gcb','org-b','x','k','GET /',200,'ok',1,'2020-01-01',1)").run();
    assert.equal((await post('owner-a', `${S}/retention/pol-um`, { target: 'audit_events', ttlDays: 30, reason: 'não pode' })).status, 400, 'auditoria não é apagável'); assert.equal((await post('owner-a', `${S}/retention/pol-um`, { target: 'gw_calls', ttlDays: 30, reason: 'minimização' })).status, 201);
    const dry = (await get('viewer-a', `${S}/retention`)).json; assert.equal(dry.results[0].expired, 3); assert.equal(dry.results[0].deleted, 0); assert.equal((await post('member-a', `${S}/retention/run`, { dryRun: false })).status, 403, 'apagar exige owner'); await a.mfa(t['owner-a'], 'owner-a'); assert.equal((await post('owner-a', `${S}/retention/run`, { dryRun: false })).json.results[0].deleted, 3); assert.equal(a.engine.db.prepare("SELECT COUNT(*) n FROM gw_calls WHERE org_id='org-b'").get().n, 1, 'outra org intacta');
    // auditoria: relatório e export com hash
    const rep = (await get('owner-a', `${S}/audit/report`)).json; assert.ok(rep.total > 0 && rep.byAction.length > 0); assert.equal((await get('member-a', `${S}/audit/report`)).status, 403); await a.mfa(t['owner-a'], 'owner-a'); const ex = (await post('owner-a', `${S}/audit/export`, {})).json; assert.equal(ex.sha256, crypto.createHash('sha256').update(ex.csv).digest('hex')); assert.ok(ex.csv.startsWith('at,actor,action'));
  } finally { await a.close(); }
});

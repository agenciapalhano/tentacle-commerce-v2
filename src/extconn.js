// Conectores externos executaveis (Bloco 4, item 05): S3 (SigV4 proprio, sem SDK), GitHub (push via Contents API) e Google Drive (upload multipart).
// Codigo real, provado contra servidores simulados que VERIFICAM assinatura/cabecalhos. Operacao contra o servico real depende de
// configuracao (rec xconn) + credencial no Credential Engine (nunca em chat) + decisao do proprietario: sem isso, EXTERNAL_BLOCKED.
// Base dos servicos so por configuracao do servidor (engine.extBases) ou do endpoint S3 configurado: sem SSRF por entrada do usuario.
import crypto from 'node:crypto';
import { useCredential } from './vault.js';
import * as CU from './custody.js';
import { bad, aud, need, str, oneOf, safe, recGet, recMust, recList, recPut } from './kit.js';

const R = (e, p, a, crit = false) => e._assert(p, a, { orgId: p.orgId, critical: crit });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const hmac = (k, s) => crypto.createHmac('sha256', k).update(s).digest();
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
export const CREDS = Object.freeze({ s3Id: 's3.access-key-id', s3Secret: 's3.secret-access-key', github: 'github.token', drive: 'google-drive.token' });
export const DEFAULT_BASES = Object.freeze({ github: 'https://api.github.com', drive: 'https://www.googleapis.com' });
const TIMEOUT = 20_000; const MAX_OBJ = 5 * 1024 * 1024;

// ---- SigV4 (AWS Signature Version 4) ----
export function signV4({ method, url, headers = {}, payloadHash, accessKey, secretKey, region, service = 's3', amzDate, sessionToken }) {
  const u = new URL(url); const date = amzDate.slice(0, 8);
  const h = { ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, ' ')])), host: u.host, 'x-amz-content-sha256': payloadHash, 'x-amz-date': amzDate };
  if (sessionToken) h['x-amz-security-token'] = sessionToken;
  const names = Object.keys(h).sort(); const signedHeaders = names.join(';');
  const canonUri = u.pathname.split('/').map((s) => enc(decodeURIComponent(s))).join('/') || '/';
  const q = [...u.searchParams.entries()].map(([k, v]) => [enc(k), enc(v)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)).map(([k, v]) => `${k}=${v}`).join('&');
  const canon = [method, canonUri, q, names.map((n) => `${n}:${h[n]}\n`).join(''), signedHeaders, payloadHash].join('\n');
  const scope = `${date}/${region}/${service}/aws4_request`;
  const sts = ['AWS4-HMAC-SHA256', amzDate, scope, sha(canon)].join('\n');
  const key = hmac(hmac(hmac(hmac(`AWS4${secretKey}`, date), region), service), 'aws4_request');
  const signature = crypto.createHmac('sha256', key).update(sts).digest('hex');
  return { headers: { ...h, Authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}` }, signature, canonicalRequest: canon, signedHeaders };
}

// ---- configuracao ----
const hasCred = (e, orgId, name) => Boolean(e.db.prepare('SELECT 1 FROM credentials WHERE org_id=? AND name=? AND revoked_at IS NULL LIMIT 1').get(orgId, name));
const cfgOf = (e, p, k) => recGet(e, p, 'xconn', k);
const fetcher = (e) => e.fetchImpl ?? fetch;
function s3Url(cfg, objectKey) {
  const ep = new URL(cfg.endpoint); const key = objectKey.split('/').map(enc).join('/');
  if (cfg.pathStyle) return `${ep.protocol}//${ep.host}/${enc(cfg.bucket)}/${key}`;
  return `${ep.protocol}//${cfg.bucket}.${ep.host}/${key}`;
}
export function putConfig(e, p, kind, d) {
  R(e, p, 'int.write', true); oneOf(kind, ['s3', 'github', 'drive'], 'conector');
  let data;
  if (kind === 's3') {
    const ep = str(d.endpoint, 'endpoint', { max: 200 }); let u; try { u = new URL(ep); } catch { throw bad('BAD_REQUEST', 'endpoint inválido'); }
    need(u.protocol === 'https:' || (u.protocol === 'http:' && /^(127\.|localhost$|10\.|192\.168\.)/.test(u.hostname)), 'BAD_REQUEST', 'endpoint deve ser https (http só em rede local)');
    need(/^[a-z0-9][a-z0-9.-]{2,62}$/.test(d.bucket ?? ''), 'BAD_REQUEST', 'bucket inválido'); need(/^[a-z0-9-]{2,30}$/.test(d.region ?? ''), 'BAD_REQUEST', 'região inválida');
    data = { endpoint: `${u.protocol}//${u.host}`, region: d.region, bucket: d.bucket, pathStyle: d.pathStyle !== false, prefix: String(d.prefix ?? 'tdc').replace(/[^\w/-]/g, '').slice(0, 40) };
  } else if (kind === 'github') {
    need(/^[\w.-]{1,39}\/[\w.-]{1,100}$/.test(d.repo ?? ''), 'BAD_REQUEST', 'repo deve ser dono/nome'); need(/^[\w./-]{1,100}$/.test(d.branch ?? 'main'), 'BAD_REQUEST', 'branch inválida');
    data = { repo: d.repo, branch: d.branch ?? 'main', dir: String(d.dir ?? 'tdc').replace(/[^\w/-]/g, '').slice(0, 60) };
  } else { need(/^[\w-]{10,80}$/.test(d.folderId ?? ''), 'BAD_REQUEST', 'folderId inválido'); data = { folderId: d.folderId }; }
  return recPut(e, p, 'xconn', kind, data, { status: 'configured', auditAction: 'extconn.config' });
}
export function status(e, p) {
  R(e, p, 'int.read'); const o = p.orgId; const c = (k) => cfgOf(e, p, k);
  const row = (id, name, creds, extra) => { const cfg = c(id); const missing = creds.filter((n) => !hasCred(e, o, n)); const state = !cfg ? 'needs_config' : missing.length ? 'needs_credential' : 'ready_unproven';
    return { id, name, state, configured: Boolean(cfg), config: cfg ? Object.fromEntries(Object.entries(cfg).filter(([k]) => !['id', 'kind', 'key', 'status', 'ver', 'createdBy', 'createdAt', 'updatedBy', 'updatedAt'].includes(k))) : null, credentials: creds.map((n) => ({ name: n, present: hasCred(e, o, n) })), ...extra }; };
  return {
    note: 'Código real e provado contra servidores simulados que verificam assinatura. Prova contra o serviço real depende de credencial no cofre e autorização do proprietário (homologação externa).',
    connectors: [
      row('s3', 'Armazenamento S3 (compatível)', [CREDS.s3Id, CREDS.s3Secret], { ops: ['replicar', 'verificar', 'restaurar', 'listar', 'excluir réplica'] }),
      row('github', 'GitHub (push de arquivo)', [CREDS.github], { ops: ['publicar arquivo no repositório'] }),
      row('drive', 'Google Drive (upload)', [CREDS.drive], { ops: ['enviar arquivo à pasta'] }),
    ],
  };
}
const gate = (e, p, creds) => { for (const n of creds) if (!hasCred(e, p.orgId, n)) { aud(e, p, 'extconn.blocked', n, 'deny', 'CREDENTIAL_UNAVAILABLE'); throw bad('EXTERNAL_BLOCKED', 'operação externa bloqueada: credencial ausente no cofre', { reason: 'EXTERNAL_BLOCKED', missing: n }); } };
const cfgMust = (e, p, k) => { const c = cfgOf(e, p, k); if (!c) throw bad('EXTERNAL_BLOCKED', 'conector não configurado', { reason: 'EXTERNAL_BLOCKED', missing: 'config' }); return c; };

async function call(e, url, init) {
  try { return await fetcher(e)(url, { ...init, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT) }); }
  catch (x) { throw bad('EXTERNAL_UNREACHABLE', x?.name === 'TimeoutError' ? 'tempo esgotado' : 'serviço externo inacessível (rede/DNS)'); }
}
async function s3(e, p, method, objectKey, body) {
  const cfg = cfgMust(e, p, 's3'); gate(e, p, [CREDS.s3Id, CREDS.s3Secret]);
  const ak = useCredential(e, p.orgId, CREDS.s3Id, 's3'); const sk = useCredential(e, p.orgId, CREDS.s3Secret, 's3');
  const amzDate = new Date(e.now()).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const payload = body ?? Buffer.alloc(0); const s = signV4({ method, url: s3Url(cfg, objectKey), headers: body ? { 'content-type': 'application/octet-stream' } : {}, payloadHash: sha(payload), accessKey: ak, secretKey: sk, region: cfg.region, amzDate });
  const r = await call(e, s3Url(cfg, objectKey), { method, headers: s.headers, body: body ?? undefined });
  return r;
}
const objKey = (e, p, sha256) => `${(cfgOf(e, p, 's3')?.prefix ?? 'tdc')}/${p.orgId.replace(/[^\w-]/g, '_')}/${sha256}`;

// ---- S3: replicar / verificar / restaurar custodia ----
export async function replicate(e, p, fileKey, { version } = {}) {
  R(e, p, 'int.write', true); const f = CU.getFile(e, p, fileKey, { version }); const buf = Buffer.from(f.base64, 'base64'); need(buf.length <= MAX_OBJ, 'BAD_REQUEST', 'objeto acima do limite');
  const r = await s3(e, p, 'PUT', objKey(e, p, f.sha256), buf);
  if (r.status >= 300) { aud(e, p, 'extconn.s3.put', fileKey, 'deny', `HTTP ${r.status}`); throw bad('EXTERNAL_FAILED', `S3 recusou o envio (HTTP ${r.status})`, { reason: `HTTP ${r.status}` }); }
  const rep = recPut(e, p, 'xrep', `${fileKey}-v${f.version}`, { file: fileKey, version: f.version, sha256: f.sha256, size: f.size, object: objKey(e, p, f.sha256), etag: r.headers.get('etag') ?? null, replicatedAt: new Date(e.now()).toISOString(), verified: false }, { status: 'replicated', auditAction: 'extconn.s3.replicate' });
  return { replica: rep.key, sha256: f.sha256, size: f.size, object: rep.object, note: 'Enviado e registrado; use verificar para reler o objeto e confirmar o SHA-256.' };
}
export async function verifyReplica(e, p, repKey) {
  R(e, p, 'int.write'); const rep = recMust(e, p, 'xrep', repKey); const r = await s3(e, p, 'GET', rep.object);
  if (r.status === 404) { recPut(e, p, 'xrep', repKey, { ...strip(rep), verified: false, lastCheck: 'missing' }, { status: 'missing' }); return { replica: repKey, ok: false, reason: 'objeto ausente no S3' }; }
  need(r.status < 300, 'EXTERNAL_FAILED', `S3 recusou a leitura (HTTP ${r.status})`);
  const got = Buffer.from(await r.arrayBuffer()); const ok = sha(got) === rep.sha256 && got.length === rep.size;
  recPut(e, p, 'xrep', repKey, { ...strip(rep), verified: ok, lastCheck: new Date(e.now()).toISOString() }, { status: ok ? 'verified' : 'corrupted', auditAction: 'extconn.s3.verify' });
  return { replica: repKey, ok, expected: rep.sha256, observed: sha(got), size: got.length };
}
export async function restoreReplica(e, p, repKey) {
  R(e, p, 'int.write', true); const rep = recMust(e, p, 'xrep', repKey); const r = await s3(e, p, 'GET', rep.object); need(r.status < 300, 'EXTERNAL_FAILED', `S3 recusou a leitura (HTTP ${r.status})`);
  const got = Buffer.from(await r.arrayBuffer()); need(sha(got) === rep.sha256, 'CONFLICT', 'objeto restaurado não confere com o SHA-256 registrado', { reason: 'CORRUPTED' });
  const orig = recGet(e, p, 'ifile', rep.file); const out = CU.putFile(e, p, rep.file, { name: orig?.name ?? `${rep.file}.bin`, mime: orig?.mime ?? 'application/octet-stream', base64: got.toString('base64') });
  aud(e, p, 'extconn.s3.restore', repKey); return { restored: rep.file, versions: out.versions.length, sha256: rep.sha256 };
}
export async function deleteReplica(e, p, repKey) {
  R(e, p, 'int.write', true); const rep = recMust(e, p, 'xrep', repKey); const r = await s3(e, p, 'DELETE', rep.object); need(r.status < 300 || r.status === 404, 'EXTERNAL_FAILED', `S3 recusou a exclusão (HTTP ${r.status})`);
  recPut(e, p, 'xrep', repKey, strip(rep), { status: 'deleted', auditAction: 'extconn.s3.delete' }); return { replica: repKey, deleted: true };
}
export function replicas(e, p) { R(e, p, 'int.read'); return recList(e, p, 'xrep').map((r) => ({ key: r.key, file: r.file, version: r.version, sha256: r.sha256, size: r.size, status: r.status, verified: r.verified, replicatedAt: r.replicatedAt, lastCheck: r.lastCheck })); }
export async function s3Ping(e, p) { R(e, p, 'int.write'); const r = await s3(e, p, 'HEAD', `${cfgOf(e, p, 's3')?.prefix ?? 'tdc'}/.ping`); return { reachable: true, status: r.status, authorized: r.status !== 403 && r.status !== 401 }; }
const strip = (r) => { const { id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = r; void [id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return rest; };

// ---- GitHub: publicar arquivo (Contents API) ----
export async function githubPush(e, p, { path: rel, base64, message }) {
  R(e, p, 'int.write', true); const cfg = cfgMust(e, p, 'github'); gate(e, p, [CREDS.github]);
  need(/^[\w./-]{1,160}$/.test(rel ?? '') && !rel.includes('..') && !rel.startsWith('/'), 'BAD_REQUEST', 'caminho inválido'); need(typeof base64 === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(base64) && base64.length > 0 && base64.length < 7_000_000, 'BAD_REQUEST', 'conteúdo base64 inválido');
  const tok = useCredential(e, p.orgId, CREDS.github, 'github.push'); const base = e.extBases?.github ?? DEFAULT_BASES.github; const full = `${cfg.dir}/${rel}`.replace(/\/+/g, '/');
  const url = `${base}/repos/${cfg.repo}/contents/${full.split('/').map(enc).join('/')}`; const H = { Authorization: `Bearer ${tok}`, Accept: 'application/vnd.github+json', 'User-Agent': 'tdc-connector', 'Content-Type': 'application/json' };
  const cur = await call(e, `${url}?ref=${enc(cfg.branch)}`, { headers: H }); let prev; if (cur.status === 200) prev = (await cur.json()).sha; else need(cur.status === 404, 'EXTERNAL_FAILED', `GitHub recusou a consulta (HTTP ${cur.status})`);
  const r = await call(e, url, { method: 'PUT', headers: H, body: JSON.stringify({ message: str(message ?? `tdc: ${rel}`, 'mensagem', { max: 200 }), content: base64, branch: cfg.branch, ...(prev ? { sha: prev } : {}) }) });
  if (r.status >= 300) { aud(e, p, 'extconn.github.push', full, 'deny', `HTTP ${r.status}`); throw bad('EXTERNAL_FAILED', `GitHub recusou o envio (HTTP ${r.status})`, { reason: `HTTP ${r.status}` }); }
  const out = await r.json(); const rec = recPut(e, p, 'xpush', `gh-${sha(full + Date.now()).slice(0, 10)}`, { target: 'github', path: full, repo: cfg.repo, branch: cfg.branch, commit: out.commit?.sha ?? null, created: !prev }, { status: 'sent', auditAction: 'extconn.github.push' });
  return { path: full, commit: rec.commit, created: !prev };
}

// ---- Google Drive: upload multipart ----
export async function driveUpload(e, p, { name, mime = 'application/octet-stream', base64 }) {
  R(e, p, 'int.write', true); const cfg = cfgMust(e, p, 'drive'); gate(e, p, [CREDS.drive]);
  const nm = str(name, 'nome', { max: 120 }); need(!/[\\/]/.test(nm), 'BAD_REQUEST', 'nome inválido'); need(typeof base64 === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(base64) && base64.length > 0, 'BAD_REQUEST', 'conteúdo base64 inválido');
  const buf = Buffer.from(base64, 'base64'); need(buf.length <= MAX_OBJ, 'BAD_REQUEST', 'arquivo acima do limite'); const tok = useCredential(e, p.orgId, CREDS.drive, 'drive.upload');
  const b = `tdc${crypto.randomBytes(8).toString('hex')}`; const meta = JSON.stringify({ name: nm, parents: [cfg.folderId] });
  const body = Buffer.concat([Buffer.from(`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${b}\r\nContent-Type: ${mime.replace(/[^\w/+.-]/g, '')}\r\n\r\n`), buf, Buffer.from(`\r\n--${b}--`)]);
  const r = await call(e, `${e.extBases?.drive ?? DEFAULT_BASES.drive}/upload/drive/v3/files?uploadType=multipart&fields=id,name,md5Checksum,size`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': `multipart/related; boundary=${b}` }, body });
  if (r.status >= 300) { aud(e, p, 'extconn.drive.upload', nm, 'deny', `HTTP ${r.status}`); throw bad('EXTERNAL_FAILED', `Drive recusou o envio (HTTP ${r.status})`, { reason: `HTTP ${r.status}` }); }
  const out = await r.json(); const md5 = crypto.createHash('md5').update(buf).digest('hex');
  const rec = recPut(e, p, 'xpush', `dr-${sha(nm + Date.now()).slice(0, 10)}`, { target: 'drive', name: nm, driveId: out.id, sha256: sha(buf), md5Sent: md5, md5Remote: out.md5Checksum ?? null, md5Match: out.md5Checksum ? out.md5Checksum === md5 : null }, { status: 'sent', auditAction: 'extconn.drive.upload' });
  return { id: out.id, name: out.name, sha256: rec.sha256, md5Match: rec.md5Match };
}
export function pushes(e, p) { R(e, p, 'int.read'); return recList(e, p, 'xpush').map((r) => safe(r)); }

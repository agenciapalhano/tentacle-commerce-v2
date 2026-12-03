// Fontes remotas do importador universal (TDC-CAP-07-01 / 06-01): GitHub (zipball da API oficial) e Google Drive (API v3 com token OAuth do cofre).
// O servidor busca o conteudo; o resultado entra no MESMO preflight do importador (hash, segredos, licenca, duplicados, revisao, confirmacao).
// Seguranca: URL/ID validados (sem SSRF: hosts base so por configuracao do servidor), credencial lida do cofre e nunca devolvida/logada,
// limites de bytes/arquivos/profundidade, redirecionamentos so para hosts conhecidos, tempo limitado. Nada baixado e executado.
import zlib from 'node:zlib';
import { useCredential } from './vault.js';
import { readZip } from './themezip.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code, detail: { reason: m ?? code } });
export const REMOTE_LIMITS = Object.freeze({ zipBytes: 25_000_000, files: 500, fileBytes: 1_000_000, totalBytes: 4_000_000, driveDepth: 6, timeoutMs: 20_000, driveListPages: 20 });
export const BASES = Object.freeze({ github: 'https://api.github.com', drive: 'https://www.googleapis.com' });
export const CRED = Object.freeze({ git: 'github.token', drive: 'google-drive.token' });
const REDIRECT_OK = /^(api\.github\.com|codeload\.github\.com|objects\.githubusercontent\.com)$/;
const CRED_NAME = /^[\w.\-]{1,60}$/;

const baseOf = (engine, k) => engine.sourceBases?.[k] ?? BASES[k];
const fetcher = (engine) => engine.fetchImpl ?? fetch;
const hasCred = (engine, orgId, name) => Boolean(engine.db.prepare('SELECT 1 FROM credentials WHERE org_id=? AND name=? AND revoked_at IS NULL LIMIT 1').get(orgId, name));

export function sourceStates(engine, principal) {
  const orgId = principal.orgId;
  return [
    { id: 'computer', name: 'Computador', state: 'available', note: 'Arquivos ou pasta escolhidos no navegador; o conteúdo é lido localmente e enviado ao servidor privado.' },
    { id: 'git', name: 'GitHub', state: 'implemented_unproven', credential: CRED.git, credentialPresent: hasCred(engine, orgId, CRED.git), note: 'Importa o zipball de um repositório (branch, tag ou commit) pela API oficial. Repositório público dispensa credencial; privado exige o token no Credential Engine. Ainda sem prova contra o GitHub real neste ambiente (a rede de desenvolvimento bloqueia o host); o contrato é provado em teste com servidor simulado.' },
    { id: 'drive', name: 'Google Drive', state: hasCred(engine, orgId, CRED.drive) ? 'implemented_unproven' : 'needs_credential', credential: CRED.drive, credentialPresent: hasCred(engine, orgId, CRED.drive), cause: hasCred(engine, orgId, CRED.drive) ? undefined : 'Exige um token OAuth do Google (escopo drive.readonly) guardado no Credential Engine com o nome google-drive.token. A autorização é decisão do proprietário; nenhuma foi concedida ao servidor.', note: 'Importa uma pasta (recursiva) pela API v3. Documentos nativos são exportados como texto/CSV. Contrato provado em teste com servidor simulado; sem prova contra o Google real.' },
  ];
}

async function http(engine, url, { headers = {}, max, accept } = {}) {
  const ctl = AbortSignal.timeout(REMOTE_LIMITS.timeoutMs); let cur = url; let res;
  for (let hop = 0; hop < 4; hop++) {
    try { res = await fetcher(engine)(cur, { headers, redirect: 'manual', signal: ctl }); } catch (e) { throw bad('SOURCE_UNREACHABLE', e?.name === 'TimeoutError' ? 'tempo esgotado ao contatar a fonte' : 'não foi possível contatar a fonte (rede ou DNS)'); }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      const next = new URL(res.headers.get('location'), cur);
      if (next.protocol !== 'https:' && !engine.sourceBases) throw bad('SOURCE_UNREACHABLE', 'redirecionamento inseguro recusado');
      if (!engine.sourceBases && !REDIRECT_OK.test(next.hostname)) throw bad('SOURCE_UNREACHABLE', 'redirecionamento para host não autorizado');
      cur = next.toString(); headers = { ...headers }; if (new URL(cur).host !== new URL(url).host) delete headers.Authorization; continue; // nunca envia o token a outro host
    }
    break;
  }
  if (res.status === 404) throw bad('SOURCE_NOT_FOUND', 'não encontrado (ou privado e sem credencial com acesso)');
  if (res.status === 401 || res.status === 403) throw bad('SOURCE_AUTH', res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0' ? 'limite de requisições da fonte atingido' : 'a fonte recusou a credencial ou o acesso');
  if (!res.ok) throw bad('SOURCE_UNREACHABLE', `a fonte respondeu ${res.status}`);
  if (accept === 'json') return res.json().catch(() => { throw bad('SOURCE_UNREACHABLE', 'resposta inválida da fonte'); });
  const chunks = []; let n = 0; for await (const c of res.body) { n += c.length; if (n > max) { throw bad('LIMIT_EXCEEDED', 'conteúdo remoto acima do limite'); } chunks.push(c); }
  return Buffer.concat(chunks);
}

export function unzipFiles(buf, { stripRoot = true } = {}) {
  const entries = readZip(buf, { maxZipBytes: REMOTE_LIMITS.zipBytes, maxEntries: 5000, maxTotalBytes: 200_000_000, maxEntryBytes: 20_000_000, maxRatio: 100 });
  const out = []; const skipped = []; let total = 0;
  const live = entries.filter((e) => !e.name.endsWith('/'));
  const root = stripRoot && live.length && live.every((e) => e.name.includes('/')) && new Set(live.map((e) => e.name.split('/')[0])).size === 1 ? `${live[0].name.split('/')[0]}/` : '';
  for (const e of live) {
    const name = root ? e.name.slice(root.length) : e.name;
    if (!name || name.includes('\0') || name.includes('\\') || name.startsWith('/') || name.split('/').some((s) => s === '..' || s === '' || s === '.')) { skipped.push({ path: e.name.slice(0, 120), reason: 'caminho inseguro' }); continue; }
    if ((e.mode & 0o170000) === 0o120000) { skipped.push({ path: name, reason: 'link simbólico' }); continue; }
    if (e.flags & 1) { skipped.push({ path: name, reason: 'criptografado' }); continue; }
    if (e.usize > REMOTE_LIMITS.fileBytes) { skipped.push({ path: name, reason: `acima de ${REMOTE_LIMITS.fileBytes} bytes` }); continue; }
    if (out.length >= REMOTE_LIMITS.files || total + e.usize > REMOTE_LIMITS.totalBytes) { skipped.push({ path: name, reason: 'limite de volume da importação' }); continue; }
    try {
      if (buf.readUInt32LE(e.lho) !== 0x04034b50) throw new Error('lho'); const nl = buf.readUInt16LE(e.lho + 26); const xl = buf.readUInt16LE(e.lho + 28); const st = e.lho + 30 + nl + xl; const raw = buf.subarray(st, st + e.csize);
      const data = e.method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: REMOTE_LIMITS.fileBytes + 16 }) : e.method === 0 ? raw : null; if (!data || data.length !== e.usize) throw new Error('size');
      out.push({ path: name, content: data }); total += data.length;
    } catch { skipped.push({ path: name, reason: 'entrada ilegível' }); }
  }
  return { files: out, skipped, root: root.replace(/\/$/, '') };
}

const GH_URL = /^https:\/\/github\.com\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/;
export function parseGithubUrl(u) { const m = typeof u === 'string' ? GH_URL.exec(u.trim()) : null; if (!m || m[2] === '.' || m[2] === '..') throw bad('BAD_REQUEST', 'use https://github.com/dono/repositorio'); return { owner: m[1], repo: m[2] }; }
export async function pullGithub(engine, principal, { url, ref, credential }) {
  const { owner, repo } = parseGithubUrl(url);
  if (ref !== undefined && ref !== null && ref !== '' && (typeof ref !== 'string' || !/^[A-Za-z0-9._\/-]{1,100}$/.test(ref) || ref.includes('..'))) throw bad('BAD_REQUEST', 'ref inválida (branch, tag ou commit)');
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'tentacle-development-center', 'X-GitHub-Api-Version': '2022-11-28' };
  const cname = credential ?? CRED.git; if (credential !== undefined && !CRED_NAME.test(cname)) throw bad('BAD_REQUEST', 'credential');
  if (hasCred(engine, principal.orgId, cname)) headers.Authorization = `Bearer ${useCredential(engine, principal.orgId, cname, 'import:github')}`;
  else if (credential !== undefined) throw bad('CREDENTIAL_UNAVAILABLE', 'credencial informada ausente ou revogada');
  const zip = await http(engine, `${baseOf(engine, 'github')}/repos/${owner}/${repo}/zipball${ref ? `/${ref}` : ''}`, { headers, max: REMOTE_LIMITS.zipBytes });
  const { files, skipped, root } = unzipFiles(zip);
  if (!files.length) throw bad('BAD_REQUEST', 'o repositório não trouxe arquivos importáveis');
  return { label: `${owner}/${repo}${ref ? `@${ref}` : ''}`, files, skipped, remote: { source: 'git', owner, repo, ref: ref || null, archiveRoot: root, usedCredential: Boolean(headers.Authorization) } };
}

const DRIVE_ID = /^[\w-]{10,80}$/; const GFOLDER = 'application/vnd.google-apps.folder';
const NATIVE = { 'application/vnd.google-apps.document': ['text/plain', '.txt'], 'application/vnd.google-apps.spreadsheet': ['text/csv', '.csv'], 'application/vnd.google-apps.presentation': ['text/plain', '.txt'] };
const safeSeg = (s) => String(s).replace(/[\\/\0]/g, '_').replace(/^\.+$/, '_').slice(0, 120) || '_';
export async function pullDrive(engine, principal, { folderId, credential }) {
  if (typeof folderId !== 'string' || !DRIVE_ID.test(folderId)) throw bad('BAD_REQUEST', 'ID de pasta do Drive inválido');
  const cname = credential ?? CRED.drive; if (!CRED_NAME.test(cname)) throw bad('BAD_REQUEST', 'credential');
  if (!hasCred(engine, principal.orgId, cname)) throw bad('CREDENTIAL_UNAVAILABLE', `guarde o token OAuth no Credential Engine com o nome ${cname}`);
  const headers = { Authorization: `Bearer ${useCredential(engine, principal.orgId, cname, 'import:drive')}`, Accept: 'application/json' }; const base = baseOf(engine, 'drive');
  const files = []; const skipped = []; let total = 0; const sourceMeta = [];
  async function walk(id, prefix, depth) {
    let token = null; let pages = 0;
    do {
      const q = new URLSearchParams({ q: `'${id}' in parents and trashed=false`, fields: 'nextPageToken,files(id,name,mimeType,size,md5Checksum)', pageSize: '100', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true' }); if (token) q.set('pageToken', token);
      const page = await http(engine, `${base}/drive/v3/files?${q}`, { headers, accept: 'json' }); token = page.nextPageToken ?? null;
      if (++pages > REMOTE_LIMITS.driveListPages) throw bad('LIMIT_EXCEEDED', 'pasta grande demais');
      for (const f of page.files ?? []) {
        const name = safeSeg(f.name);
        if (f.mimeType === GFOLDER) { if (depth >= REMOTE_LIMITS.driveDepth) skipped.push({ path: `${prefix}${name}/`, reason: 'profundidade máxima' }); else await walk(f.id, `${prefix}${name}/`, depth + 1); continue; }
        if (!DRIVE_ID.test(String(f.id))) { skipped.push({ path: `${prefix}${name}`, reason: 'ID inválido' }); continue; }
        const nat = NATIVE[f.mimeType]; if (f.mimeType?.startsWith('application/vnd.google-apps.') && !nat) { skipped.push({ path: `${prefix}${name}`, reason: 'tipo nativo sem exportação textual' }); continue; }
        if (!nat && Number(f.size ?? 0) > REMOTE_LIMITS.fileBytes) { skipped.push({ path: `${prefix}${name}`, reason: `acima de ${REMOTE_LIMITS.fileBytes} bytes` }); continue; }
        if (files.length >= REMOTE_LIMITS.files || total >= REMOTE_LIMITS.totalBytes) { skipped.push({ path: `${prefix}${name}`, reason: 'limite de volume da importação' }); continue; }
        const url = nat ? `${base}/drive/v3/files/${f.id}/export?mimeType=${encodeURIComponent(nat[0])}` : `${base}/drive/v3/files/${f.id}?alt=media&supportsAllDrives=true`;
        const data = await http(engine, url, { headers: { Authorization: headers.Authorization }, max: REMOTE_LIMITS.fileBytes });
        total += data.length; const path = `${prefix}${name}${nat && !name.endsWith(nat[1]) ? nat[1] : ''}`; files.push({ path, content: data }); sourceMeta.push({ path, driveId: f.id, mime: f.mimeType });
      }
    } while (token);
  }
  await walk(folderId, '', 0);
  if (!files.length) throw bad('BAD_REQUEST', 'a pasta não trouxe arquivos importáveis');
  return { label: `drive:${folderId.slice(0, 8)}…`, files, skipped, remote: { source: 'drive', folderId, usedCredential: true, items: sourceMeta.slice(0, 500) } };
}

// Custodia e conhecimento (05-03 Storage, 05-10 Backup & Recovery, 06-01 Drive Manager, 06-04 Document Center, 06-05 Recall AI, 06-06 Prompt Center, 06-07 Intranet).
// Arquivos ficam em disco local com SHA-256 (integridade reverificada na leitura), cota por organizacao e versoes. Drive/S3 sao so REGISTRO (sem OAuth/egress).
// Backup: cria, verifica e prova restauracao em diretorio isolado; e backup do SISTEMA inteiro (restrito a quem tem infra.write).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { nowIso } from './db.js';
import { createBackup, restoreBackup } from './backup.js';
import { bad, aud, need, str, num, oneOf, uniq, safe, recGet, recMust, recList, recPut, recHistory, KEY } from './kit.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (e, p, a, crit = false) => e._assert(p, a, { orgId: p.orgId, critical: crit });
const strip = (r) => { const { id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = r; void [id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return rest; };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const DEFAULT_QUOTA = 50 * 1024 * 1024; const MAX_FILE = 5 * 1024 * 1024;
const BLOCKED_EXT = /\.(exe|bat|cmd|com|scr|msi|sh|ps1|jar|dll)$/i;

// ================= 05-03 Storage Center =================
const storeDir = (e, p) => path.join(e.workRoot, '_custody', p.orgId.replace(/[^\w-]/g, '_'));
export const quota = (e, p) => recGet(e, p, 'iquota', 'principal')?.bytes ?? DEFAULT_QUOTA;
export function setQuota(e, p, bytes) { R(e, p, 'cust.admin'); const b = num(bytes, 'cota', { min: 1024, max: 10 * 1024 ** 3, int: true }); recPut(e, p, 'iquota', 'principal', { bytes: b }, { auditAction: 'cust.quota' }); return { bytes: b }; }
export function usage(e, p) {
  R(e, p, 'cust.read'); const files = recList(e, p, 'ifile').filter((f) => f.status !== 'removido'); const used = files.reduce((a, f) => a + f.versions.reduce((s, v) => s + v.size, 0), 0); const q = quota(e, p);
  return { files: files.length, usedBytes: used, quotaBytes: q, usedPct: Math.round((used / q) * 1000) / 10, destinations: [{ kind: 'local', state: 'ativo', note: 'disco do servidor, por organização' }, { kind: 'drive', state: 'não conectado', note: 'exige OAuth do Google; só registro de custódia (Drive Manager)' }, { kind: 's3', state: 'não conectado', note: 'sem credenciais; não configurado' }] };
}
export function putFile(e, p, key, { name, mime = 'application/octet-stream', base64 }) {
  R(e, p, 'cust.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const nm = str(name, 'nome do arquivo', { max: 120 }); need(!/[\\/]|\.\./.test(nm) && !BLOCKED_EXT.test(nm), 'BAD_REQUEST', 'nome de arquivo não permitido (sem caminho; executáveis são bloqueados)');
  need(typeof base64 === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(base64), 'BAD_REQUEST', 'conteúdo deve ser base64'); const buf = Buffer.from(base64, 'base64'); need(buf.length > 0 && buf.length <= MAX_FILE, 'BAD_REQUEST', `arquivo de 1 byte a ${MAX_FILE / 1024 / 1024} MB`);
  const cur = recGet(e, p, 'ifile', key); const u = usage(e, p); need(u.usedBytes + buf.length <= u.quotaBytes, 'CONFLICT', 'cota de armazenamento excedida', { reason: `usado ${u.usedBytes} + ${buf.length} > cota ${u.quotaBytes}` });
  const h = sha(buf); const dir = storeDir(e, p); fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, h); if (!fs.existsSync(f)) fs.writeFileSync(f, buf, { mode: 0o600 });
  const versions = [...(cur?.versions ?? []), { n: (cur?.versions.length ?? 0) + 1, sha256: h, size: buf.length, at: nowIso(), by: p.id }];
  return recPut(e, p, 'ifile', key, { name: nm, mime: str(mime, 'mime', { max: 80 }), versions, destination: 'local' }, { status: 'ativo', auditAction: 'cust.file' });
}
export function getFile(e, p, key, { version } = {}) {
  R(e, p, 'cust.read'); const f = recMust(e, p, 'ifile', key); need(f.status !== 'removido', 'NOT_FOUND', 'arquivo removido'); const v = version ? f.versions.find((x) => x.n === Number(version)) : f.versions.at(-1); need(v, 'NOT_FOUND', 'versão inexistente');
  const fp = path.join(storeDir(e, p), v.sha256); let buf; try { buf = fs.readFileSync(fp); } catch { throw bad('NOT_FOUND', 'conteúdo ausente no armazenamento'); }
  if (sha(buf) !== v.sha256) { aud(e, p, 'cust.file.corrupt', key, 'deny', 'sha256 divergente'); throw bad('CONFLICT', 'integridade violada: o conteúdo não confere com o SHA-256 registrado', { reason: 'CORRUPTED' }); }
  return { key, name: f.name, mime: f.mime, version: v.n, sha256: v.sha256, size: v.size, base64: buf.toString('base64') };
}
export function removeFile(e, p, key) { R(e, p, 'cust.admin'); const f = recMust(e, p, 'ifile', key); recPut(e, p, 'ifile', key, strip(f), { status: 'removido', auditAction: 'cust.file.remove' }); return { key, removed: true, note: 'Marcado como removido; o conteúdo permanece até a limpeza de retenção.' }; }
export const files = (e, p) => { R(e, p, 'cust.read'); return recList(e, p, 'ifile').map((f) => ({ key: f.key, name: f.name, mime: f.mime, status: f.status, versions: f.versions.length, size: f.versions.at(-1)?.size, sha256: f.versions.at(-1)?.sha256, updatedAt: f.updatedAt })); };

// ================= 05-10 Backup & Recovery =================
const backupRoot = (e) => e.backupRoot ?? path.join(path.dirname(e.workRoot), `${path.basename(e.workRoot)}-backups`);
const bdirOf = (e, name) => { need(/^bk-\d{8}T\d{6}-[a-f0-9]{4}$/.test(name), 'BAD_REQUEST', 'nome de backup inválido'); return path.join(backupRoot(e), name); };
export function backupCreate(e, p) {
  R(e, p, 'infra.write', true); const stamp = new Date(e.now()).toISOString().replace(/[-:]/g, '').slice(0, 15); const name = `bk-${stamp}-${crypto.randomBytes(2).toString('hex')}`; fs.mkdirSync(backupRoot(e), { recursive: true });
  const r = createBackup(e.db, { workRoot: e.workRoot, outDir: bdirOf(e, name) }); aud(e, p, 'backup.create', name); return { name, files: r.files, counts: r.counts, durationMs: r.durationMs, scope: 'sistema inteiro (todas as organizações)' };
}
export function backupList(e, p) {
  R(e, p, 'infra.read'); let dirs = []; try { dirs = fs.readdirSync(backupRoot(e)).filter((d) => /^bk-/.test(d)).sort().reverse(); } catch { /* nenhum */ }
  return dirs.map((d) => { try { const m = JSON.parse(fs.readFileSync(path.join(backupRoot(e), d, 'manifest.json'), 'utf8')); return { name: d, createdAt: new Date(m.createdAtMs).toISOString(), files: m.files.length, bytes: m.files.length, counts: m.counts }; } catch { return { name: d, createdAt: null, files: 0, state: 'manifesto ilegível' }; } });
}
export function backupVerify(e, p, name) {
  R(e, p, 'infra.read'); const dir = bdirOf(e, name); let m; try { m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')); } catch { throw bad('NOT_FOUND', 'backup não encontrado'); }
  const bad2 = []; for (const f of m.files) { try { if (sha(fs.readFileSync(path.join(dir, f.path))) !== f.sha256) bad2.push(f.path); } catch { bad2.push(f.path); } } return { name, files: m.files.length, corrupted: bad2, ok: bad2.length === 0 };
}
export function backupRestoreCheck(e, p, name) {
  R(e, p, 'infra.write', true); const dir = bdirOf(e, name); const scratch = path.join(backupRoot(e), `_restore-check-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`);
  try { const r = restoreBackup({ backupDir: dir, targetDir: scratch }); aud(e, p, 'backup.restore-check', name); return { name, restoredInto: 'diretório temporário isolado (removido ao final)', ok: true, ...Object.fromEntries(Object.entries(r).filter(([k]) => ['integrity', 'sessionsRevoked', 'tasksHeld', 'counts', 'durationMs'].includes(k))), note: 'Prova a integridade e a restauração em área isolada; NÃO substitui o banco em produção.' }; }
  catch (x) { aud(e, p, 'backup.restore-check', name, 'deny', x.code ?? 'ERR'); throw bad('CONFLICT', `restauração falhou: ${x.code ?? x.message}`, { reason: x.code ?? 'RESTORE_FAILED' }); }
  finally { fs.rmSync(scratch, { recursive: true, force: true }); }
}
export function backupPrune(e, p, keep) { R(e, p, 'infra.write', true); const k = num(keep, 'quantidade a manter', { min: 1, max: 100, int: true }); const all = backupList(e, p); const del = all.slice(k); for (const b of del) fs.rmSync(bdirOf(e, b.name), { recursive: true, force: true }); aud(e, p, 'backup.prune', `keep=${k}`); return { kept: all.length - del.length, removed: del.map((b) => b.name) }; }

// ================= 06-01 Drive Manager (custodia por registro; sem chamada ao Drive) =================
export function putDriveRecord(e, p, key, d) {
  R(e, p, 'cust.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const cur = recGet(e, p, 'idrive', key); const h = d.sha256 == null ? null : str(d.sha256, 'sha256', { min: 64, max: 64 }); need(h === null || /^[a-f0-9]{64}$/.test(h), 'BAD_REQUEST', 'sha256 inválido');
  return recPut(e, p, 'idrive', key, { driveId: str(d.driveId, 'id do Drive', { max: 80 }), name: str(d.name, 'nome', { max: 160 }), driveKind: oneOf(d.kind ?? 'arquivo', ['pasta', 'arquivo', 'documento'], 'tipo'), purpose: String(d.purpose ?? '').slice(0, 200), sha256: h, folder: String(d.folder ?? '').slice(0, 80), checks: cur?.checks ?? [], integrity: h ? 'declarado' : 'sem hash' }, { auditAction: 'cust.drive' });
}
export function verifyDriveRecord(e, p, key, observedSha256) {
  R(e, p, 'cust.write'); const r = recMust(e, p, 'idrive', key); need(r.sha256, 'CONFLICT', 'registro sem sha256 declarado'); need(/^[a-f0-9]{64}$/.test(String(observedSha256)), 'BAD_REQUEST', 'informe o sha256 observado (64 hex)'); const ok = r.sha256 === observedSha256;
  recPut(e, p, 'idrive', key, { ...strip(r), checks: [...r.checks, { at: nowIso(), by: p.id, observed: observedSha256, match: ok }].slice(-20), integrity: ok ? 'verificado' : 'DIVERGENTE' }, { auditAction: 'cust.drive.verify' }); return { key, match: ok, integrity: ok ? 'verificado' : 'DIVERGENTE', note: 'Compara o hash que você informou (ex.: sha256 do download) com o declarado; o TDC não acessa o Drive.' };
}
export function importDriveManifests(e, p) {
  R(e, p, 'cust.write'); const dir = path.join(root, 'docs', 'oficial'); let n = 0; const seen = [];
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.json')) : []) { let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); } catch { continue; } for (const [nm, v] of Object.entries(j.pacotes ?? {})) { if (!v?.id || !/^[a-f0-9]{64}$/.test(v.sha256 ?? '')) continue; const key = `pkg-${sha(nm).slice(0, 10)}`; if (!recGet(e, p, 'idrive', key)) { putDriveRecord(e, p, key, { driveId: v.id, name: nm, kind: 'arquivo', purpose: `pacote registrado em ${f}`, sha256: v.sha256, folder: j.pastaEvidencias13 ?? '' }); n += 1; } seen.push(nm); } }
  return { imported: n, scanned: uniq(seen).length, note: 'Registros vindos dos manifestos versionados em docs/oficial; a existência no Drive não é reverificada aqui.' };
}
export const driveRecords = (e, p) => { R(e, p, 'cust.read'); return recList(e, p, 'idrive'); };

// ================= 06-04 Document Center =================
const DOC_FLOW = { rascunho: ['em_revisao'], em_revisao: ['aprovado', 'rascunho'], aprovado: ['obsoleto', 'rascunho'], obsoleto: [] };
export function putDoc(e, p, key, d) {
  R(e, p, 'cust.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const cur = recGet(e, p, 'idoc', key); need(!cur || ['rascunho'].includes(cur.status), 'CONFLICT', 'só documentos em rascunho são editáveis: volte a rascunho para criar nova versão');
  return recPut(e, p, 'idoc', key, { title: str(d.title, 'título', { max: 160 }), body: str(d.body, 'texto', { max: 50000 }), owner: String(d.owner ?? p.id).slice(0, 80), reviewBy: d.reviewBy ? new Date(d.reviewBy).toISOString() : null, tags: (d.tags ?? []).map((x) => str(x, 'tag', { max: 30 })).slice(0, 12), project: d.project ? str(d.project, 'projeto', { max: 60 }) : null }, { status: 'rascunho', auditAction: 'cust.doc' });
}
export function advanceDoc(e, p, key, to) {
  R(e, p, 'cust.write'); const d = recMust(e, p, 'idoc', key); need((DOC_FLOW[d.status] ?? []).includes(to), 'CONFLICT', `transição inválida: ${d.status} → ${to}`);
  if (to === 'aprovado') { R(e, p, 'stu.decide'); need(d.createdBy !== p.id && d.updatedBy !== p.id, 'SEPARATION_OF_DUTIES', 'quem escreveu o documento não o aprova', { reason: 'separação de funções' }); }
  return recPut(e, p, 'idoc', key, strip(d), { status: to, auditAction: `cust.doc.${to}` });
}
const lcsDiff = (a, b) => { const A = a.split('\n'); const B = b.split('\n'); const dp = Array.from({ length: A.length + 1 }, () => new Array(B.length + 1).fill(0)); for (let i = A.length - 1; i >= 0; i--) for (let k = B.length - 1; k >= 0; k--) dp[i][k] = A[i] === B[k] ? dp[i + 1][k + 1] + 1 : Math.max(dp[i + 1][k], dp[i][k + 1]); const out = []; let i = 0; let k = 0; while (i < A.length && k < B.length) { if (A[i] === B[k]) { out.push({ t: '=', s: A[i] }); i++; k++; } else if (dp[i + 1][k] >= dp[i][k + 1]) out.push({ t: '-', s: A[i++] }); else out.push({ t: '+', s: B[k++] }); } while (i < A.length) out.push({ t: '-', s: A[i++] }); while (k < B.length) out.push({ t: '+', s: B[k++] }); return out; };
export function diffVersions(e, p, kind, key, from, to) { R(e, p, 'cust.read'); need(['idoc', 'iprompt'].includes(kind), 'BAD_REQUEST', 'tipo'); const h = recHistory(e, p, kind, key); const field = kind === 'idoc' ? 'body' : 'template'; const get = (n) => { const v = h.find((x) => Number(x.ver) === Number(n)); need(v, 'NOT_FOUND', `versão ${n} inexistente`); return String((v.data ?? v)[field] ?? ''); }; const d = lcsDiff(get(from), get(to)); return { from: Number(from), to: Number(to), added: d.filter((x) => x.t === '+').length, removed: d.filter((x) => x.t === '-').length, lines: d }; }
export const docs = (e, p) => { R(e, p, 'cust.read'); return recList(e, p, 'idoc').map(({ body, ...x }) => ({ ...x, chars: body.length, overdueReview: x.reviewBy ? Date.parse(x.reviewBy) < e.now() : false })); };
export const doc = (e, p, key) => { R(e, p, 'cust.read'); return recMust(e, p, 'idoc', key); };
export const docHistory = (e, p, key) => { R(e, p, 'cust.read'); return recHistory(e, p, 'idoc', key).map((h) => ({ ver: h.ver, at: h.at ?? h.createdAt, by: h.by ?? h.createdBy, status: h.status })); };

// ================= 06-06 Prompt Center =================
const VAR = /\{\{\s*([a-z][a-z0-9_]{0,30})\s*\}\}/g;
export function putPrompt(e, p, key, d) {
  R(e, p, 'cust.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const cur = recGet(e, p, 'iprompt', key); need(!cur || cur.status === 'rascunho', 'CONFLICT', 'prompt aprovado é imutável: volte a rascunho');
  const template = str(d.template, 'template', { max: 8000 }); const vars = uniq([...template.matchAll(VAR)].map((m) => m[1])); const decl = d.variables ?? Object.fromEntries(vars.map((v) => [v, { required: true }])); need(vars.every((v) => v in decl), 'BAD_REQUEST', 'toda variável do template precisa estar declarada'); need(JSON.stringify(safe({ template })).indexOf('[REDIGIDO]') === -1 && !/sk-or-|ghp_|AKIA[0-9A-Z]{12}/.test(template), 'BAD_REQUEST', 'template parece conter segredo');
  return recPut(e, p, 'iprompt', key, { title: str(d.title, 'título', { max: 120 }), purpose: String(d.purpose ?? '').slice(0, 300), template, variables: decl, model: String(d.model ?? 'modelo gratuito via OpenRouter').slice(0, 80) }, { status: 'rascunho', auditAction: 'cust.prompt' });
}
export function advancePrompt(e, p, key, to) {
  R(e, p, 'cust.write'); const x = recMust(e, p, 'iprompt', key); const flow = { rascunho: ['aprovado'], aprovado: ['rascunho', 'obsoleto'], obsoleto: [] }; need((flow[x.status] ?? []).includes(to), 'CONFLICT', `transição inválida: ${x.status} → ${to}`);
  if (to === 'aprovado') { R(e, p, 'stu.decide'); need(x.createdBy !== p.id && x.updatedBy !== p.id, 'SEPARATION_OF_DUTIES', 'quem escreveu o prompt não o aprova', { reason: 'separação de funções' }); } return recPut(e, p, 'iprompt', key, strip(x), { status: to, auditAction: `cust.prompt.${to}` });
}
export function renderPrompt(e, p, key, vars = {}) {
  R(e, p, 'cust.read'); const x = recMust(e, p, 'iprompt', key); need(x.status === 'aprovado', 'CONFLICT', 'só prompts aprovados podem ser renderizados para uso'); for (const k of Object.keys(vars)) need(k in x.variables, 'BAD_REQUEST', `variável não declarada: ${k}`);
  for (const [k, s] of Object.entries(x.variables)) { if (s.required !== false) need(vars[k] !== undefined && String(vars[k]).length > 0, 'BAD_REQUEST', `variável obrigatória: ${k}`); if (vars[k] !== undefined) need(String(vars[k]).length <= (s.maxLength ?? 4000), 'BAD_REQUEST', `variável ${k} longa demais`); }
  return { key, version: x.ver, text: x.template.replace(VAR, (_, k) => String(vars[k] ?? '')), note: 'Substituição literal de variáveis; o texto renderizado não é executado nem enviado a modelo por esta rota.' };
}
export const prompts = (e, p) => { R(e, p, 'cust.read'); return recList(e, p, 'iprompt'); };

// ================= 06-07 Intranet =================
export function putPage(e, p, key, d) {
  R(e, p, 'cust.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const aud2 = (d.audience ?? ['owner', 'member', 'viewer', 'approver']).map((r) => oneOf(r, ['owner', 'member', 'viewer', 'approver'], 'público')); need(aud2.length > 0, 'BAD_REQUEST', 'público vazio');
  return recPut(e, p, 'ipage', key, { title: str(d.title, 'título', { max: 160 }), body: str(d.body, 'texto', { max: 20000 }), audience: aud2, pinned: d.pinned === true }, { auditAction: 'cust.page' });
}
const roleOk = (p, pg) => pg.audience.some((r) => (p.roles ?? []).includes(r));
export function pages(e, p) { R(e, p, 'cust.read'); const reads = new Set(recList(e, p, 'iread').filter((r) => r.user === p.id).map((r) => r.page)); return recList(e, p, 'ipage').filter((x) => roleOk(p, x)).sort((a, b) => Number(b.pinned) - Number(a.pinned)).map(({ body, ...x }) => ({ ...x, read: reads.has(x.key) })); }
export function page(e, p, key) { R(e, p, 'cust.read'); const x = recMust(e, p, 'ipage', key); need(roleOk(p, x), 'FORBIDDEN', 'esta página não é destinada ao seu papel'); recPut(e, p, 'iread', `${key}.${p.id}`.toLowerCase().replace(/[^a-z0-9.-]/g, '-').slice(0, 100), { page: key, user: p.id, ver: x.ver }, { status: 'lida' }); return x; }
export function pageReaders(e, p, key) { R(e, p, 'cust.admin'); recMust(e, p, 'ipage', key); return recList(e, p, 'iread').filter((r) => r.page === key).map((r) => ({ user: r.user, ver: r.ver, at: r.updatedAt })); }

// ================= 06-05 Recall AI (recuperacao textual com citacao; sem modelo generativo) =================
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'a', 'o', 'as', 'os', 'e', 'em', 'um', 'uma', 'para', 'por', 'com', 'que', 'se', 'na', 'no', 'nas', 'nos', 'ou']);
const toks = (s) => norm(s).split(/[^a-z0-9]+/).filter((t) => t.length > 1 && !STOP.has(t));
export function recall(e, p, q, { limit = 8, kinds } = {}) {
  R(e, p, 'cust.read'); const qt = uniq(toks(String(q ?? ''))); need(qt.length > 0, 'BAD_REQUEST', 'pergunta vazia'); const docsAll = [];
  const add = (kind, key, title, body, ver, status) => docsAll.push({ kind, key, title, body: String(body), ver, status });
  for (const d of recList(e, p, 'idoc')) add('documento', d.key, d.title, d.body, d.ver, d.status); for (const x of recList(e, p, 'iprompt')) add('prompt', x.key, x.title, `${x.purpose} ${x.template}`, x.ver, x.status); for (const l of recList(e, p, 'ilib')) add('biblioteca', l.key, l.title, l.content, l.ver, l.status); for (const g of recList(e, p, 'ipage')) if (roleOk(p, g)) add('intranet', g.key, g.title, g.body, g.ver, g.status);
  const pool = docsAll.filter((d) => !kinds || kinds.includes(d.kind)); const N = pool.length || 1; const df = new Map(); const tk = pool.map((d) => { const t = toks(`${d.title} ${d.body}`); for (const w of new Set(t)) df.set(w, (df.get(w) ?? 0) + 1); return t; });
  const scored = pool.map((d, i) => { const tf = new Map(); for (const w of tk[i]) tf.set(w, (tf.get(w) ?? 0) + 1); const titleT = new Set(toks(d.title)); let s = 0; const hit = []; for (const w of qt) { const f = tf.get(w) ?? 0; if (f) { s += (1 + Math.log(f)) * Math.log(1 + N / (df.get(w) ?? 1)) * (titleT.has(w) ? 2 : 1); hit.push(w); } } return { d, s, hit }; }).filter((x) => x.s > 0).sort((a, b) => b.s - a.s).slice(0, Math.min(limit, 20));
  const results = scored.map(({ d, s, hit }) => { const sents = d.body.split(/(?<=[.!?\n])\s+/); const best = sents.map((t) => ({ t, c: hit.filter((w) => norm(t).includes(w)).length })).sort((a, b) => b.c - a.c)[0]?.t ?? d.body; return { source: { kind: d.kind, key: d.key, version: d.ver, status: d.status }, score: Math.round(s * 100) / 100, matched: hit, snippet: best.slice(0, 280) }; });
  return { query: String(q).slice(0, 200), results, note: results.length ? 'Trechos recuperados por relevância textual (TF-IDF), com fonte e versão. Sem geração de texto: nada é inventado.' : 'Nada encontrado nos documentos, prompts, biblioteca e intranet desta organização. Não há resposta sem fonte.' };
}
void safe;

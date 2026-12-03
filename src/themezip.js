// Importacao segura de pacotes ZIP de tema (R01 secao 9). O pacote e tratado como NAO CONFIAVEL: nada e executado, extraido para disco ou
// publicado. O leitor valida diretorio central, caminhos, links simbolicos, criptografia, razao de compressao (ZIP-bomb), tipos, duplicatas
// e licenca; produz relatorio e hash. Adaptadores Liquid/Twig/Stencil NAO existem: o pacote entra como REFERENCIA em quarentena.
import zlib from 'node:zlib';
import { createHash } from 'node:crypto';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
export const ZIP_LIMITS = Object.freeze({ maxZipBytes: 25_000_000, maxEntries: 2000, maxTotalBytes: 80_000_000, maxEntryBytes: 20_000_000, maxRatio: 100 });
const BLOCKED_EXT = new Set(['exe', 'dll', 'bat', 'cmd', 'com', 'sh', 'ps1', 'jar', 'so', 'dylib', 'msi', 'scr', 'vbs', 'apk', 'bin']);
const THEME_EXT = new Set(['liquid', 'twig', 'html', 'htm', 'css', 'scss', 'js', 'mjs', 'json', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico', 'woff', 'woff2', 'ttf', 'otf', 'eot', 'txt', 'md', 'yml', 'yaml', 'xml', 'tpl', 'php', 'po', 'mo', 'pot', 'map', 'lock', '']);
const ext = (n) => { const b = n.split('/').pop(); return b.includes('.') ? b.split('.').pop().toLowerCase() : ''; };

// Le o diretorio central; nao confia em nenhum campo sem conferir limites.
export function readZip(buf, limits = ZIP_LIMITS) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw bad('BAD_REQUEST', 'ZIP_TRUNCATED');
  if (buf.length > limits.maxZipBytes) throw bad('BAD_REQUEST', 'ZIP_TOO_LARGE');
  let eocd = -1; for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw bad('BAD_REQUEST', 'ZIP_NO_EOCD');
  const total = buf.readUInt16LE(eocd + 10); const cdSize = buf.readUInt32LE(eocd + 12); const cdOff = buf.readUInt32LE(eocd + 16);
  if (total === 0xffff || cdOff === 0xffffffff) throw bad('BAD_REQUEST', 'ZIP64_UNSUPPORTED'); if (total > limits.maxEntries) throw bad('BAD_REQUEST', 'ZIP_TOO_MANY_ENTRIES');
  if (cdOff + cdSize > eocd || cdOff > buf.length) throw bad('BAD_REQUEST', 'ZIP_BAD_DIRECTORY');
  const entries = []; let p = cdOff;
  for (let n = 0; n < total; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw bad('BAD_REQUEST', 'ZIP_BAD_DIRECTORY');
    const flags = buf.readUInt16LE(p + 8); const method = buf.readUInt16LE(p + 10); const csize = buf.readUInt32LE(p + 20); const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28); const elen = buf.readUInt16LE(p + 30); const clen = buf.readUInt16LE(p + 32); const attrs = buf.readUInt32LE(p + 38); const lho = buf.readUInt32LE(p + 42); const made = buf.readUInt16LE(p + 4) >> 8;
    if (p + 46 + nlen + elen + clen > buf.length) throw bad('BAD_REQUEST', 'ZIP_BAD_DIRECTORY');
    entries.push({ name: buf.toString('utf8', p + 46, p + 46 + nlen), flags, method, csize, usize, mode: made === 3 ? (attrs >>> 16) : 0, lho });
    p += 46 + nlen + elen + clen;
  }
  return entries;
}
const safeName = (n) => !(n === '' || n.includes('\0') || n.includes('\\') || n.startsWith('/') || /^[a-zA-Z]:/.test(n) || n.split('/').some((s) => s === '..') || n.length > 240);

// Varre o pacote e devolve relatorio. Nada e escrito em disco. Conteudo so e descompactado para medir/ler licenca e detectar plataforma.
export function scanZip(buf, limits = ZIP_LIMITS) {
  const entries = readZip(buf, limits); const findings = []; const files = []; const seen = new Set(); let totalU = 0; const read = {};
  const reject = (code, name) => findings.push({ level: 'reject', code, file: name });
  for (const e of entries) {
    const isDir = e.name.endsWith('/');
    if (!safeName(e.name)) { reject('PATH_TRAVERSAL', e.name.slice(0, 80)); continue; }
    if ((e.mode & 0o170000) === 0o120000) { reject('SYMLINK', e.name); continue; }
    if (e.flags & 1) { reject('ENCRYPTED', e.name); continue; }
    const key = e.name.toLowerCase(); if (seen.has(key)) { reject('DUPLICATE_NAME', e.name); continue; } seen.add(key);
    if (isDir) continue;
    if (BLOCKED_EXT.has(ext(e.name))) { reject('EXECUTABLE_FILE', e.name); continue; }
    if (![0, 8].includes(e.method)) { reject('UNSUPPORTED_COMPRESSION', e.name); continue; }
    if (e.usize > limits.maxEntryBytes) { reject('ENTRY_TOO_LARGE', e.name); continue; }
    if (e.csize > 0 && e.usize / e.csize > limits.maxRatio && e.usize > 1_000_000) { reject('ZIP_BOMB_RATIO', e.name); continue; }
    totalU += e.usize; if (totalU > limits.maxTotalBytes) { reject('TOTAL_TOO_LARGE', e.name); break; }
    if (!THEME_EXT.has(ext(e.name))) findings.push({ level: 'warn', code: 'UNKNOWN_TYPE_IGNORED', file: e.name });
    files.push({ name: e.name, size: e.usize });
    if (/^(license|licence|copying)(\.[a-z]+)?$/i.test(e.name.split('/').pop()) || /(^|\/)(style\.css|package\.json|theme\.json|config\/settings_schema\.json|config\/settings\.txt)$/i.test(e.name)) read[e.name] = e;
  }
  const texts = {};
  if (!findings.some((f) => f.level === 'reject')) for (const [name, e] of Object.entries(read)) {
    try { if (e.lho + 30 > buf.length || buf.readUInt32LE(e.lho) !== 0x04034b50) throw new Error('lho'); const nl = buf.readUInt16LE(e.lho + 26); const xl = buf.readUInt16LE(e.lho + 28); const start = e.lho + 30 + nl + xl; const raw = buf.subarray(start, start + e.csize);
      if (start + e.csize > buf.length) throw new Error('trunc'); const data = e.method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: Math.min(e.usize + 16, 2_000_000) }) : raw; if (data.length !== e.usize) throw new Error('size'); texts[name] = data.toString('utf8').slice(0, 200_000); }
    catch { findings.push({ level: 'reject', code: 'ENTRY_CORRUPT', file: name }); }
  }
  const names = files.map((f) => f.name);
  const lic = detectLicense(texts); const platform = detectPlatform(names, texts);
  if (lic.status === 'unknown') findings.push({ level: 'warn', code: 'LICENSE_NOT_FOUND' });
  if (names.some((n) => ext(n) === 'php')) findings.push({ level: 'warn', code: 'PHP_PRESENT_NOT_EXECUTED' });
  const rejected = findings.some((f) => f.level === 'reject');
  return { sha256: createHash('sha256').update(buf).digest('hex'), size: buf.length, entryCount: files.length, totalBytes: totalU, platform, license: lic, findings, files: files.slice(0, 500), verdict: rejected ? 'rejected' : (lic.status === 'unknown' ? 'quarantine' : 'scanned'),
    adapters: { available: [], note: 'Nenhum adaptador Liquid/Twig/Stencil existe: o pacote fica como referencia, sem conversao nem publicacao.' } };
}
export function detectPlatform(names, texts) {
  const has = (re) => names.some((n) => re.test(n));
  if (has(/(^|\/)layout\/theme\.liquid$/) && has(/(^|\/)sections\//)) return { id: 'shopify', evidence: 'layout/theme.liquid + sections/' };
  if (Object.entries(texts).some(([n, t]) => /style\.css$/i.test(n) && /Theme Name:/i.test(t))) return { id: 'woocommerce', evidence: 'cabecalho Theme Name em style.css (tema WordPress)' };
  if (has(/\.tpl$/) && has(/(^|\/)config\//)) return { id: 'nuvemshop', evidence: 'templates .tpl + config/' };
  if (has(/\.twig$/)) return { id: 'twig', evidence: 'templates .twig' };
  if (has(/\.html?$/)) return { id: 'html-estatico', evidence: 'arquivos HTML' };
  return { id: 'desconhecida', evidence: 'sem assinatura reconhecida' };
}
export function detectLicense(texts) {
  for (const [n, t] of Object.entries(texts)) if (/(^|\/)(license|licence|copying)/i.test(n)) { const id = /MIT License/i.test(t) ? 'MIT' : /Apache License/i.test(t) ? 'Apache-2.0' : /GNU GENERAL PUBLIC LICENSE/i.test(t) ? 'GPL' : /BSD/i.test(t) ? 'BSD' : /proprietary|all rights reserved|todos os direitos/i.test(t) ? 'proprietary' : 'texto-nao-classificado'; return { status: id === 'proprietary' ? 'restricted' : 'declared', spdx: id, source: n, textHash: createHash('sha256').update(t).digest('hex') }; }
  for (const [n, t] of Object.entries(texts)) { const m = /^\s*License:\s*(.+)$/im.exec(t) ?? (/\.json$/.test(n) ? /"license"\s*:\s*"([^"]+)"/.exec(t) : null); if (m) return { status: /proprietary|all rights/i.test(m[1]) ? 'restricted' : 'declared', spdx: m[1].trim().slice(0, 60), source: n, textHash: createHash('sha256').update(m[0]).digest('hex') }; }
  return { status: 'unknown', spdx: null, source: null, textHash: null };
}

// Extrai textos (somente apos varredura sem rejeicao) para o conversor. Limites por arquivo e total; nada e gravado em disco.
const TEXT_EXT = new Set(['liquid', 'twig', 'tpl', 'html', 'htm', 'css', 'scss', 'js', 'json', 'yml', 'yaml', 'txt', 'md', 'hbs', 'handlebars', 'xml']);
export function extractTexts(buf, { maxFile = 400_000, maxTotal = 4_000_000 } = {}) {
  const out = {}; let total = 0;
  for (const e of readZip(buf)) {
    if (e.name.endsWith('/') || !safeName(e.name) || !TEXT_EXT.has(ext(e.name)) || e.usize > maxFile || total + e.usize > maxTotal || (e.flags & 1)) continue;
    try { if (buf.readUInt32LE(e.lho) !== 0x04034b50) continue; const nl = buf.readUInt16LE(e.lho + 26); const xl = buf.readUInt16LE(e.lho + 28); const st = e.lho + 30 + nl + xl; const raw = buf.subarray(st, st + e.csize);
      const data = e.method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: maxFile + 16 }) : raw; if (data.length !== e.usize) continue; out[e.name] = data.toString('utf8'); total += data.length; } catch { /* entrada ilegivel: ignorada */ }
  }
  return out;
}
// ---------------- persistencia (sem executar nada) ----------------
export function importThemeZip(engine, principal, { name, dataBase64 }) {
  engine._assert(principal, 'build.write', { orgId: principal.orgId });
  if (typeof name !== 'string' || !/^[\w .-]{1,80}$/.test(name)) throw bad('BAD_REQUEST', 'name'); if (typeof dataBase64 !== 'string' || dataBase64.length > ZIP_LIMITS.maxZipBytes * 1.4) throw bad('BAD_REQUEST', 'pacote grande demais');
  const buf = Buffer.from(dataBase64, 'base64'); const report = scanZip(buf);
  const prior = engine.db.prepare('SELECT * FROM theme_imports WHERE org_id=? AND sha256=?').get(principal.orgId, report.sha256); if (prior) return { ...shape(prior), replayed: true };
  const id = newId('imp'); engine.db.prepare('INSERT INTO theme_imports(id,org_id,name,sha256,platform,license_status,verdict,report,license_ref,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,NULL,?,?)').run(id, principal.orgId, name, report.sha256, report.platform.id, report.license.status, report.verdict, JSON.stringify(report), principal.id, nowIso());
  if (report.verdict !== 'rejected') { const ins = engine.db.prepare('INSERT INTO theme_import_files(import_id,path,content) VALUES (?,?,?)'); for (const [n, t] of Object.entries(extractTexts(buf))) ins.run(id, n, t); }
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'theme.import', resource: id, decision: report.verdict === 'rejected' ? 'deny' : 'allow', reason: report.verdict, now: engine.now() });
  return { ...shape(engine.db.prepare('SELECT * FROM theme_imports WHERE id=?').get(id)), replayed: false };
}
const shape = (r) => ({ id: r.id, name: r.name, sha256: r.sha256, platform: r.platform, licenseStatus: r.license_status, verdict: r.verdict, licenseRef: r.license_ref, report: JSON.parse(r.report), createdAt: r.created_at });
export function listImports(engine, principal) { engine._assert(principal, 'build.read', { orgId: principal.orgId }); return engine.db.prepare('SELECT * FROM theme_imports WHERE org_id=? ORDER BY created_at DESC').all(principal.orgId).map((r) => { const s = shape(r); return { ...s, report: { findings: s.report.findings, entryCount: s.report.entryCount } }; }); }
export function getImport(engine, principal, id) { engine._assert(principal, 'build.read', { orgId: principal.orgId }); const r = engine.db.prepare('SELECT * FROM theme_imports WHERE id=? AND org_id=?').get(id, principal.orgId); if (!r) throw bad('NOT_FOUND'); return shape(r); }
// O proprietario informa a origem da licenca para tirar o pacote da quarentena. Rejeitado nunca sai de rejeitado; restrito exige decisao explicita.
export function resolveLicense(engine, principal, id, { licenseRef }) {
  engine._assert(principal, 'build.publish', { orgId: principal.orgId, critical: true }); const r = engine.db.prepare('SELECT * FROM theme_imports WHERE id=? AND org_id=?').get(id, principal.orgId); if (!r) throw bad('NOT_FOUND');
  if (r.verdict === 'rejected') throw bad('CONFLICT', 'pacote rejeitado nao pode ser aceito'); if (typeof licenseRef !== 'string' || licenseRef.trim().length < 5 || licenseRef.length > 300) throw bad('BAD_REQUEST', 'licenseRef');
  engine.db.prepare("UPDATE theme_imports SET license_ref=?, verdict='scanned', license_status='declared' WHERE id=?").run(licenseRef.trim(), id); return getImport(engine, principal, id);
}

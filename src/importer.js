// Importador universal (TDC-CAP-07-01 / 06-01): preflight -> revisao -> fila -> job com progresso real.
// Regras: o original e preservado (hash por arquivo e do conjunto); NADA importado e executado; segredos suspeitos ficam de fora e sao relatados;
// fontes que dependem de conector/credencial (Drive, Git) ficam BLOQUEADAS com causa, sem simular.
import crypto from 'node:crypto';
import { newId, nowIso, tx } from './db.js';
import { audit } from './audit.js';
import { createProject } from './registry.js';
import { createNode } from './producttree.js';
import { seedFiles } from './workspace.js';

export const LIMITS = Object.freeze({ files: 500, fileBytes: 1_000_000, totalBytes: 4_000_000, pathLen: 300, chunk: 20 });
const bad = (code, m) => Object.assign(new Error(m ?? code), { code, detail: { reason: m ?? code } }); // texto seguro, escrito aqui; nunca de dados do usuario
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

export const SOURCES = Object.freeze([
  { id: 'computer', name: 'Computador', state: 'available', note: 'Arquivos ou pasta escolhidos no navegador; o conteúdo é lido localmente e enviado ao servidor privado.' },
  { id: 'drive', name: 'Google Drive', state: 'blocked', cause: 'Exige o conector Google Drive autorizado no Integration Center (OAuth do proprietário). Nenhum conector real está ativo.' },
  { id: 'git', name: 'Git / repositório privado', state: 'blocked', cause: 'Exige credencial no cofre e conector Git real; os repositórios cadastrados são apenas registros (sem clone).' },
]);
const IGNORED_DIRS = /(^|\/)(node_modules|\.git|\.svn|\.hg|__pycache__|\.venv|dist|build|\.next)(\/|$)/;
const SECRET_NAME = /(^|\/)(\.env(\..*)?|id_rsa|id_ed25519|.*\.pem|.*\.key|.*\.p12|.*\.pfx|credentials(\.json)?|\.npmrc|\.netrc)$/i;
const SECRET_BODY = /(-----BEGIN [A-Z ]*PRIVATE KEY-----|\bsk-[A-Za-z0-9_-]{20,}|\bghp_[A-Za-z0-9]{30,}|\bAKIA[0-9A-Z]{16}\b|xox[abp]-[A-Za-z0-9-]{10,})/;
const EXT = { codigo: /\.(m?js|cjs|ts|tsx|jsx|py|go|rs|java|rb|php|c|h|cpp|cs|sh|sql|liquid|twig|html|vue|svelte)$/i, estilo: /\.(css|scss|sass|less)$/i, documento: /\.(md|txt|pdf|docx?|odt|rtf|adoc)$/i, dados: /\.(json|ya?ml|csv|tsv|toml|xml|ini)$/i, midia: /\.(png|jpe?g|gif|webp|svg|ico|mp4|webm|mp3|wav|glb|gltf|woff2?|ttf|otf)$/i };

export function normalizePath(p) {
  if (typeof p !== 'string' || !p || p.length > LIMITS.pathLen || /[\0\\]/.test(p) || p.startsWith('/') || /^[A-Za-z]:/.test(p)) return null;
  const parts = p.split('/'); if (parts.some((x) => x === '' || x === '.' || x === '..')) return null;
  return parts.join('/');
}
export const secretFinding = (p, text) => (SECRET_NAME.test(p) ? 'nome de arquivo típico de segredo' : SECRET_BODY.test(text ?? '') ? 'conteúdo com aparência de chave/segredo' : null);
export { sha as sha256Of };
const classOf = (p) => (/(^|\/)(LICEN[CS]E|COPYING|NOTICE)(\.\w+)?$/i.test(p) ? 'licenca' : Object.entries(EXT).find(([, re]) => re.test(p))?.[0] ?? 'outro');
const licenseOf = (files) => {
  const f = files.find((x) => x.class === 'licenca'); if (!f) return { declared: false, spdx: null, note: 'nenhuma licença declarada: confirme os direitos antes de distribuir' };
  const t = f.content.toString('utf8').slice(0, 4000);
  const spdx = /MIT License|Permission is hereby granted, free of charge/i.test(t) ? 'MIT' : /Apache License/i.test(t) ? 'Apache-2.0' : /GNU GENERAL PUBLIC LICENSE/i.test(t) ? 'GPL' : /BSD/i.test(t) ? 'BSD' : null;
  return { declared: true, spdx, note: spdx ? `detectada ${spdx} (confira o texto)` : 'arquivo de licença presente, tipo não reconhecido' };
};
export function classify(files) {
  const has = (re) => files.some((f) => re.test(f.path)); const only = (c) => files.length && files.every((f) => ['licenca', c, 'documento'].includes(f.class) || (c === 'documento' && f.class === 'documento'));
  const signals = []; let suggested = 'project';
  if (has(/(^|\/)(connector|integration)\.json$/)) { suggested = 'connector'; signals.push('connector.json'); }
  else if (has(/(^|\/)(theme\.json|layout\/theme\.liquid|templates\/index\.(liquid|json))$/)) { suggested = 'theme'; signals.push('estrutura de tema (theme.json/templates)'); }
  else if (has(/(^|\/)panel\.json$/)) { suggested = 'panel'; signals.push('panel.json'); }
  else if (has(/(^|\/)package\.json$|(^|\/)(pyproject\.toml|go\.mod|Cargo\.toml|pom\.xml|composer\.json)$/)) { suggested = has(/(^|\/)(module|plugin)\.json$/) ? 'module' : 'project'; signals.push('manifesto de projeto'); }
  else if (files.length && only('documento')) { suggested = 'document'; signals.push('somente documentos'); }
  else if (files.length && files.every((f) => f.class === 'midia')) { suggested = 'asset'; signals.push('somente mídia'); }
  else signals.push('sem manifesto: tratado como projeto');
  const alternatives = ['project', 'module', 'connector', 'theme', 'panel', 'document', 'asset'].filter((k) => k !== suggested);
  return { suggested, alternatives, signals };
}

export function previewImport(engine, principal, { source, label, files, idempotencyKey, remote = null, skipped = [] }) {
  engine._assert(principal, 'import.write', { orgId: principal.orgId });
  const src = SOURCES.find((s) => s.id === source); if (!src) throw bad('BAD_REQUEST', 'source');
  if (!remote && src.state === 'blocked') throw bad('SOURCE_BLOCKED', src.cause); // cliente nao pode se declarar Drive/Git: so o servidor busca fontes remotas
  if (typeof label !== 'string' || !label.trim() || label.length > 120) throw bad('BAD_REQUEST', 'label');
  if (!Array.isArray(files) || files.length === 0 || files.length > LIMITS.files) throw bad('LIMIT_EXCEEDED', `de 1 a ${LIMITS.files} arquivos`);
  const db = engine.db; const org = principal.orgId;
  if (idempotencyKey) { const prior = db.prepare('SELECT id FROM imports WHERE org_id=? AND idem=?').get(org, String(idempotencyKey).slice(0, 120)); if (prior) return { ...getImport(engine, principal, prior.id), replayed: true }; }
  const ok = []; const ignored = []; const blocked = []; const seen = new Set(); let total = 0;
  for (const f of files) {
    const p = normalizePath(f?.path); if (!p) throw bad('BAD_REQUEST', 'caminho de arquivo inválido (use caminhos relativos, sem .. nem barras invertidas)');
    if (seen.has(p)) throw bad('BAD_REQUEST', `caminho repetido: ${p}`); seen.add(p);
    if (IGNORED_DIRS.test(p)) { ignored.push({ path: p, reason: 'pasta de dependências/artefatos ou de controle de versão' }); continue; }
    if (f.encoding !== undefined && !['utf8', 'base64'].includes(f.encoding)) throw bad('BAD_REQUEST', 'encoding');
    const buf = Buffer.from(String(f.content ?? ''), f.encoding === 'base64' ? 'base64' : 'utf8');
    if (buf.length > LIMITS.fileBytes) throw bad('LIMIT_EXCEEDED', `arquivo acima de ${LIMITS.fileBytes} bytes: ${p}`);
    const digest = sha(buf);
    if (f.sha256 !== undefined && f.sha256 !== digest) throw bad('BAD_REQUEST', `hash divergente em ${p}: o arquivo mudou durante o envio`);
    if (SECRET_NAME.test(p) || SECRET_BODY.test(buf.toString('utf8', 0, 20000))) { blocked.push({ path: p, reason: 'possível segredo/chave: não importado' }); continue; }
    total += buf.length; if (total > LIMITS.totalBytes) throw bad('LIMIT_EXCEEDED', `total acima de ${LIMITS.totalBytes} bytes`);
    ok.push({ path: p, size: buf.length, sha256: digest, class: classOf(p), content: buf });
  }
  if (!ok.length) throw bad('BAD_REQUEST', 'nenhum arquivo importável (tudo ignorado ou bloqueado)');
  const setHash = sha(Buffer.from(ok.map((f) => `${f.path}\n${f.sha256}`).sort().join('\n')));
  const done = db.prepare("SELECT id,label FROM imports WHERE org_id=? AND status='done'").all(org);
  const dupHashes = new Set(db.prepare("SELECT DISTINCT f.sha256 FROM import_files f JOIN imports i ON i.id=f.import_id WHERE i.org_id=? AND i.status='done'").all(org).map((r) => r.sha256));
  const sameSet = done.find((d) => JSON.parse(db.prepare('SELECT manifest FROM imports WHERE id=?').get(d.id).manifest).setHash === setHash);
  const id = newId('imp'); const at = nowIso();
  const manifest = { files: ok.map(({ content, ...m }) => m), ignored, blocked, ...(remote ? { remote, skipped } : {}), setHash, license: licenseOf(ok), duplicates: { files: ok.filter((f) => dupHashes.has(f.sha256)).length, sameSetAs: sameSet?.id ?? null }, tree: [...new Set(ok.map((f) => f.path.split('/')[0] + (f.path.includes('/') ? '/' : '')))].sort() };
  tx(db, () => {
    db.prepare("INSERT INTO imports(id,org_id,source,status,label,manifest,classification,total,bytes,idem,created_by,created_at,updated_at) VALUES (?,?,?,'previewed',?,?,?,?,?,?,?,?,?)").run(id, org, source, label.trim(), JSON.stringify(manifest), JSON.stringify(classify(ok)), ok.length, total, idempotencyKey ? String(idempotencyKey).slice(0, 120) : null, principal.id, at, at);
    const ins = db.prepare('INSERT INTO import_files(import_id,path,sha256,size,class,content) VALUES (?,?,?,?,?,?)'); for (const f of ok) ins.run(id, f.path, f.sha256, f.size, f.class, f.content);
  });
  audit(db, { actor: principal.id, orgId: org, action: 'import.preview', resource: id, decision: 'allow', now: engine.now() });
  return getImport(engine, principal, id);
}

const shape = (r, withManifest) => ({ id: r.id, source: r.source, status: r.status, label: r.label, progress: r.progress, total: r.total, bytes: r.bytes, error: r.error, dest: r.dest ? JSON.parse(r.dest) : null, result: r.result ? JSON.parse(r.result) : null, classification: JSON.parse(r.classification), createdAt: r.created_at, updatedAt: r.updated_at, ...(withManifest ? { manifest: JSON.parse(r.manifest) } : {}) });
export function getImport(engine, principal, id) {
  engine._assert(principal, 'import.read', { orgId: principal.orgId });
  const r = engine.db.prepare('SELECT * FROM imports WHERE id=?').get(id); if (!r || r.org_id !== principal.orgId) throw bad('NOT_FOUND');
  return shape(r, true);
}
export function listImports(engine, principal) {
  engine._assert(principal, 'import.read', { orgId: principal.orgId });
  return engine.db.prepare('SELECT * FROM imports WHERE org_id=? ORDER BY created_at DESC, id LIMIT 100').all(principal.orgId).map((r) => shape(r, false));
}

const REGISTRY_KIND = { project: 'project', module: 'module' };
const DEST_BLOCKED = { connector: 'Connector Builder (ausente): a importação de conectores aguarda a central dona.', theme: 'Theme Studio: use a importação de ZIP de tema (preflight e quarentena próprios).', panel: 'Panel Studio (ausente).', document: 'Document Center (ausente).', asset: 'Biblioteca universal (ausente).' };
export function confirmImport(engine, principal, id, { dest = {} } = {}) {
  engine._assert(principal, 'import.write', { orgId: principal.orgId });
  const db = engine.db; const r = db.prepare('SELECT * FROM imports WHERE id=?').get(id); if (!r || r.org_id !== principal.orgId) throw bad('NOT_FOUND');
  if (r.status !== 'previewed') throw bad('CONFLICT', `a importação está em "${r.status}"`);
  const kind = dest.kind;
  if (DEST_BLOCKED[kind]) throw bad('DEST_NOT_WIRED', DEST_BLOCKED[kind]);
  if (!REGISTRY_KIND[kind]) throw bad('BAD_REQUEST', 'dest.kind');
  if (typeof dest.name !== 'string' || !dest.name.trim() || dest.name.length > 80) throw bad('BAD_REQUEST', 'dest.name');
  if (dest.environment !== undefined && !['sandbox', 'testing', 'staging'].includes(dest.environment)) throw bad('BAD_REQUEST', 'dest.environment');
  if (db.prepare('SELECT 1 FROM projects WHERE org_id=? AND name=?').get(principal.orgId, dest.name.trim())) throw bad('CONFLICT', 'já existe um item com este nome no registro');
  const clean = { kind, name: dest.name.trim(), environment: dest.environment ?? null, nodeParentId: dest.nodeParentId ?? null, distribution: dest.environment ? { environment: dest.environment, state: 'pendente: escolha manual em Ambientes › Distribuir' } : null };
  db.prepare("UPDATE imports SET status='queued', dest=?, updated_at=? WHERE id=?").run(JSON.stringify(clean), nowIso(), id);
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'import.confirm', resource: id, decision: 'allow', now: engine.now() });
  return getImport(engine, principal, id);
}

export function cancelImport(engine, principal, id) {
  engine._assert(principal, 'import.write', { orgId: principal.orgId });
  const db = engine.db; const r = db.prepare('SELECT * FROM imports WHERE id=?').get(id); if (!r || r.org_id !== principal.orgId) throw bad('NOT_FOUND');
  if (!['previewed', 'queued', 'running'].includes(r.status)) throw bad('CONFLICT', `a importação já está em "${r.status}"`);
  tx(db, () => { db.prepare("UPDATE imports SET status='cancelled', updated_at=? WHERE id=?").run(nowIso(), id); db.prepare('DELETE FROM import_files WHERE import_id=?').run(id); }); // cancelar descarta o conteudo em fila
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'import.cancel', resource: id, decision: 'allow', now: engine.now() });
  return getImport(engine, principal, id);
}

// Job: verifica a integridade de cada arquivo (hash) em lotes, atualiza progresso real e so no fim cria o registro. Cancelavel entre lotes.
export async function runImport(engine, principal, id) {
  const db = engine.db; const get = () => db.prepare('SELECT * FROM imports WHERE id=?').get(id);
  let r = get(); if (!r || r.org_id !== principal.orgId || r.status !== 'queued') return null;
  db.prepare("UPDATE imports SET status='running', progress=0, updated_at=? WHERE id=?").run(nowIso(), id);
  try {
    const paths = db.prepare('SELECT path,sha256,content FROM import_files WHERE import_id=? ORDER BY path').all(id); let n = 0;
    for (let i = 0; i < paths.length; i += LIMITS.chunk) {
      r = get(); if (r.status === 'cancelled') return shape(r, false);
      for (const f of paths.slice(i, i + LIMITS.chunk)) { if (sha(f.content) !== f.sha256) throw bad('INTEGRITY', `hash divergente em ${f.path}`); n++; }
      db.prepare('UPDATE imports SET progress=?, updated_at=? WHERE id=? AND status=\'running\'').run(n, nowIso(), id);
      await new Promise((res) => setImmediate(res)); // cede o laco: a fila e a interface continuam respondendo
    }
    r = get(); if (r.status === 'cancelled') return shape(r, false);
    const dest = JSON.parse(r.dest); const manifest = JSON.parse(r.manifest);
    const result = tx(db, () => {
      const proj = createProject(engine, principal, { name: dest.name, kind: REGISTRY_KIND[dest.kind], origin: `importado (${r.source}): ${r.label}`.slice(0, 120), synthetic: true });
      const rows = db.prepare('SELECT path,content FROM import_files WHERE import_id=? ORDER BY path').all(id); const commit = seedFiles(engine, principal, proj.id, rows.map((f) => ({ path: f.path, content: Buffer.from(f.content) })), `importação ${id}: ${r.label}`.slice(0, 200), 'import'); // mesmo motor de versões do Code Workspace
      let node = null; if (dest.nodeParentId) node = createNode(engine, principal, { parentId: dest.nodeParentId, kind: dest.kind === 'module' ? 'module' : 'project', name: dest.name, projectId: proj.id });
      db.prepare("UPDATE imports SET status='done', progress=?, result=?, updated_at=? WHERE id=?").run(n, JSON.stringify({ projectId: proj.id, commit: commit.id, nodeId: node?.id ?? null, files: n, bytes: r.bytes, setHash: manifest.setHash, distribution: dest.distribution }), nowIso(), id);
      return proj.id;
    });
    audit(db, { actor: principal.id, orgId: principal.orgId, action: 'import.done', resource: `${id}->${result}`, decision: 'allow', now: engine.now() });
  } catch (e) {
    db.prepare("UPDATE imports SET status='failed', error=?, updated_at=? WHERE id=? AND status IN ('running','queued')").run(String(e.code ?? 'FAILED').slice(0, 40) + (e.code === 'CONFLICT' || e.code === 'INTEGRITY' || e.code === 'BAD_REQUEST' ? `: ${String(e.message).slice(0, 160)}` : ''), nowIso(), id);
    audit(db, { actor: principal.id, orgId: principal.orgId, action: 'import.done', resource: id, decision: 'deny', reason: String(e.code ?? 'FAILED'), now: engine.now() });
  }
  return shape(get(), false);
}

// Reinicio do servidor: jobs que estavam em andamento nao continuam sozinhos; ficam falhos e legiveis (sem apagar historico).
export function recoverImports(db) { db.prepare("UPDATE imports SET status='failed', error='INTERRUPTED: o servidor reiniciou durante a importação; reenvie', updated_at=? WHERE status IN ('queued','running')").run(nowIso()); }

// Fonte remota (GitHub/Drive): o servidor busca, e o resultado passa pelo MESMO preflight (hash, segredos, licenca, duplicados).
import { pullGithub, pullDrive } from './sources.js';
export async function previewRemote(engine, principal, { source, label, idempotencyKey, ...params }) {
  engine._assert(principal, 'import.write', { orgId: principal.orgId });
  if (!['git', 'drive'].includes(source)) throw bad('BAD_REQUEST', 'source remota: git ou drive');
  if (idempotencyKey) { const prior = engine.db.prepare('SELECT id FROM imports WHERE org_id=? AND idem=?').get(principal.orgId, String(idempotencyKey).slice(0, 120)); if (prior) return { ...getImport(engine, principal, prior.id), replayed: true }; }
  const got = source === 'git' ? await pullGithub(engine, principal, params) : await pullDrive(engine, principal, params);
  const files = got.files.map((f) => ({ path: f.path, content: f.content.toString('base64'), encoding: 'base64', sha256: sha(f.content) }));
  return previewImport(engine, principal, { source, label: (typeof label === 'string' && label.trim() ? label : got.label).slice(0, 120), files, idempotencyKey, remote: got.remote, skipped: got.skipped });
}

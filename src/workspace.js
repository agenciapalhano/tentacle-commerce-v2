// Workspace de projeto (TDC-CAP-02-02 Code Workspace / 06-03 Version Center): arvore de arquivos versionada, por projeto do Project Registry.
// Modelo: blobs enderecados por hash + commits imutaveis com a arvore completa (path -> sha256) + branches. Nada e executado aqui.
// Regras: caminhos normalizados, sem segredos, limites, concorrencia otimista (expectedHead), historico nunca reescrito (restaurar cria novo commit).
import crypto from 'node:crypto';
import { newId, nowIso, tx } from './db.js';
import { audit } from './audit.js';
import { normalizePath, secretFinding } from './importer.js';

export const WS_LIMITS = Object.freeze({ files: 1500, fileBytes: 1_000_000, treeBytes: 20_000_000, message: 200, changes: 500, branch: 60 });
const bad = (code, m) => Object.assign(new Error(m ?? code), { code, detail: { reason: m ?? code } });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const BRANCH = /^[A-Za-z0-9][A-Za-z0-9._\/-]{0,59}$/;
const isText = (buf) => !buf.includes(0);

const project = (engine, principal, projectId) => { const p = engine.db.prepare('SELECT * FROM projects WHERE id=?').get(projectId); if (!p || p.org_id !== principal.orgId) throw bad('NOT_FOUND'); return p; };
const archived = (db, id) => Boolean(db.prepare('SELECT archived_at FROM project_meta WHERE project_id=?').get(id)?.archived_at);
const treeHash = (tree) => sha(Object.keys(tree).sort().map((k) => `${k}\0${tree[k]}`).join('\n'));

function putBlob(db, buf) { const h = sha(buf); db.prepare('INSERT OR IGNORE INTO ws_blobs(sha256,size,content) VALUES (?,?,?)').run(h, buf.length, buf); return h; }
function insertCommit(engine, p, { parent = null, parent2 = null, tree, message, author, kind }) {
  const id = newId('cmt'); engine.db.prepare('INSERT INTO ws_commits(id,org_id,project_id,parent_id,parent2_id,tree,tree_hash,message,author,kind,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, p.org_id, p.id, parent, parent2, JSON.stringify(tree), treeHash(tree), message, author, kind, nowIso());
  return id;
}
const commitRow = (db, p, id) => { const c = db.prepare('SELECT * FROM ws_commits WHERE id=?').get(id); if (!c || c.project_id !== p.id) throw bad('NOT_FOUND', 'commit'); return c; };
const shapeCommit = (c) => ({ id: c.id, parent: c.parent_id, parent2: c.parent2_id, message: c.message, author: c.author, kind: c.kind, treeHash: c.tree_hash, files: Object.keys(JSON.parse(c.tree)).length, createdAt: c.created_at });

// Garante main com commit raiz vazio (criacao preguicosa, idempotente).
export function ensureWorkspace(engine, principal, projectId) {
  const p = project(engine, principal, projectId); const db = engine.db;
  if (!db.prepare("SELECT 1 FROM ws_branches WHERE project_id=? AND name='main'").get(p.id)) {
    tx(db, () => { const id = insertCommit(engine, p, { tree: {}, message: 'workspace criado', author: principal.id, kind: 'init' }); db.prepare('INSERT INTO ws_branches(project_id,org_id,name,head,created_by,created_at) VALUES (?,?,?,?,?,?)').run(p.id, p.org_id, 'main', id, principal.id, nowIso()); });
  }
  return p;
}
const headOf = (db, p, branch) => { const b = db.prepare('SELECT head FROM ws_branches WHERE project_id=? AND name=?').get(p.id, branch); if (!b) throw bad('NOT_FOUND', 'branch'); return b.head; };
const treeOf = (db, p, ref) => JSON.parse(commitRow(db, p, ref).tree);

export function listBranches(engine, principal, projectId) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId);
  return engine.db.prepare('SELECT name,head,created_by createdBy,created_at createdAt FROM ws_branches WHERE project_id=? ORDER BY name').all(p.id);
}
export function createBranch(engine, principal, projectId, { name, from = 'main' }) {
  engine._assert(principal, 'ws.write', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId);
  if (archived(engine.db, p.id)) throw bad('CONFLICT', 'projeto arquivado: somente leitura');
  if (typeof name !== 'string' || !BRANCH.test(name) || name.includes('..') || name.endsWith('/') || name.endsWith('.lock')) throw bad('BAD_REQUEST', 'nome de branch inválido');
  if (engine.db.prepare('SELECT 1 FROM ws_branches WHERE project_id=? AND name=?').get(p.id, name)) throw bad('CONFLICT', 'a branch já existe');
  const head = headOf(engine.db, p, from);
  engine.db.prepare('INSERT INTO ws_branches(project_id,org_id,name,head,created_by,created_at) VALUES (?,?,?,?,?,?)').run(p.id, p.org_id, name, head, principal.id, nowIso());
  audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'ws.branch.create', resource: `${p.id}:${name}`, decision: 'allow', now: engine.now() });
  return { name, head };
}
export function deleteBranch(engine, principal, projectId, name) {
  engine._assert(principal, 'ws.write', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId);
  if (name === 'main') throw bad('CONFLICT', 'a branch main não pode ser removida');
  headOf(engine.db, p, name); engine.db.prepare('DELETE FROM ws_branches WHERE project_id=? AND name=?').run(p.id, name); // commits permanecem (historico imutavel)
  audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'ws.branch.delete', resource: `${p.id}:${name}`, decision: 'allow', now: engine.now() });
  return { deleted: name };
}

export function listFiles(engine, principal, projectId, { branch = 'main', commit } = {}) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId); const db = engine.db;
  const ref = commit ?? headOf(db, p, branch); const tree = treeOf(db, p, ref);
  const sizes = new Map(db.prepare(`SELECT sha256,size FROM ws_blobs WHERE sha256 IN (${[...new Set(Object.values(tree))].map(() => '?').join(',') || "''"})`).all(...new Set(Object.values(tree))).map((r) => [r.sha256, r.size]));
  return { branch: commit ? null : branch, commit: ref, files: Object.keys(tree).sort().map((path) => ({ path, sha256: tree[path], size: sizes.get(tree[path]) ?? 0 })) };
}
export function readFile(engine, principal, projectId, path, { branch = 'main', commit } = {}) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId); const db = engine.db;
  const ref = commit ?? headOf(db, p, branch); const h = treeOf(db, p, ref)[path]; if (!h) throw bad('NOT_FOUND', 'arquivo');
  const blob = db.prepare('SELECT content,size FROM ws_blobs WHERE sha256=?').get(h); if (!blob) throw bad('INTEGRITY', 'blob ausente');
  const buf = Buffer.from(blob.content); if (sha(buf) !== h) throw bad('INTEGRITY', 'hash divergente'); // confere a cada leitura
  const text = isText(buf);
  return { path, commit: ref, sha256: h, size: buf.length, binary: !text, encoding: text ? 'utf8' : 'base64', content: text ? buf.toString('utf8') : buf.toString('base64') };
}

// changes: [{op:'write',path,content,encoding?}, {op:'delete',path}, {op:'rename',from,to}]
export function commitChanges(engine, principal, projectId, { branch = 'main', message, changes, expectedHead, kind = 'commit' }) {
  engine._assert(principal, 'ws.write', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId); const db = engine.db;
  if (archived(db, p.id)) throw bad('CONFLICT', 'projeto arquivado: somente leitura');
  if (typeof message !== 'string' || !message.trim() || message.length > WS_LIMITS.message) throw bad('BAD_REQUEST', 'mensagem do commit obrigatória (até 200 caracteres)');
  if (!Array.isArray(changes) || !changes.length || changes.length > WS_LIMITS.changes) throw bad('LIMIT_EXCEEDED', `de 1 a ${WS_LIMITS.changes} alterações`);
  const head = headOf(db, p, branch); if (expectedHead && expectedHead !== head) throw bad('CONFLICT', 'a branch avançou desde que você abriu os arquivos: recarregue e reaplique');
  const tree = { ...treeOf(db, p, head) }; const written = [];
  for (const c of changes) {
    if (c?.op === 'delete') { const q = normalizePath(c.path); if (!q || !(q in tree)) throw bad('BAD_REQUEST', 'delete: arquivo inexistente'); delete tree[q]; }
    else if (c?.op === 'rename') { const a = normalizePath(c.from); const b = normalizePath(c.to); if (!a || !b || !(a in tree)) throw bad('BAD_REQUEST', 'rename: caminho inválido'); if (b in tree && b !== a) throw bad('CONFLICT', 'rename: destino já existe'); tree[b] = tree[a]; if (a !== b) delete tree[a]; }
    else if (c?.op === 'write') {
      const q = normalizePath(c.path); if (!q) throw bad('BAD_REQUEST', 'caminho inválido (relativo, sem .. nem barra invertida)');
      if (c.encoding !== undefined && !['utf8', 'base64'].includes(c.encoding)) throw bad('BAD_REQUEST', 'encoding');
      if (typeof c.content !== 'string') throw bad('BAD_REQUEST', 'content');
      const buf = Buffer.from(c.content, c.encoding === 'base64' ? 'base64' : 'utf8'); if (buf.length > WS_LIMITS.fileBytes) throw bad('LIMIT_EXCEEDED', `arquivo acima de ${WS_LIMITS.fileBytes} bytes`);
      const sec = secretFinding(q, isText(buf) ? buf.toString('utf8') : ''); if (sec) throw bad('SECRET_BLOCKED', `${q}: ${sec}. Guarde segredos no Credential Engine, nunca em arquivos.`);
      written.push([q, buf]);
    } else throw bad('BAD_REQUEST', 'op deve ser write, delete ou rename');
  }
  const out = tx(db, () => {
    for (const [q, buf] of written) tree[q] = putBlob(db, buf);
    const paths = Object.keys(tree); if (paths.length > WS_LIMITS.files) throw bad('LIMIT_EXCEEDED', `mais de ${WS_LIMITS.files} arquivos`);
    const total = db.prepare(`SELECT COALESCE(SUM(size),0) n FROM ws_blobs WHERE sha256 IN (${[...new Set(Object.values(tree))].map(() => '?').join(',') || "''"})`).get(...new Set(Object.values(tree))).n; if (total > WS_LIMITS.treeBytes) throw bad('LIMIT_EXCEEDED', 'árvore acima do limite');
    if (treeHash(tree) === commitRow(db, p, head).tree_hash) throw bad('CONFLICT', 'nenhuma alteração em relação ao commit atual');
    const id = insertCommit(engine, p, { parent: head, tree, message: message.trim(), author: principal.id, kind });
    db.prepare('UPDATE ws_branches SET head=? WHERE project_id=? AND name=?').run(id, p.id, branch); return id;
  });
  audit(db, { actor: principal.id, orgId: p.org_id, action: 'ws.commit', resource: `${p.id}:${branch}@${out}`, decision: 'allow', now: engine.now() });
  return shapeCommit(commitRow(db, p, out));
}

export function log(engine, principal, projectId, { branch = 'main', limit = 50 } = {}) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId); const db = engine.db;
  const out = []; let id = headOf(db, p, branch); const seen = new Set();
  while (id && out.length < Math.min(limit, 200) && !seen.has(id)) { seen.add(id); const c = commitRow(db, p, id); out.push(shapeCommit(c)); id = c.parent_id; }
  return out;
}
export function getCommit(engine, principal, projectId, id) { engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId); return shapeCommit(commitRow(engine.db, p, id)); }

// ---- diff de linhas (LCS) ----
function lineDiff(a, b) {
  const A = a.split('\n'); const B = b.split('\n'); if (A.length * B.length > 4_000_000) return { tooLarge: true, added: B.length, removed: A.length, lines: [] };
  const n = A.length; const m = B.length; const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i][j] = A[i] === B[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const raw = []; let i = 0; let j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { raw.push([' ', A[i]]); i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) raw.push(['-', A[i++]]); else raw.push(['+', B[j++]]); }
  while (i < n) raw.push(['-', A[i++]]); while (j < m) raw.push(['+', B[j++]]);
  const keep = new Set(); raw.forEach(([t], k) => { if (t !== ' ') for (let d = -3; d <= 3; d++) keep.add(k + d); });
  const lines = []; let gap = false; raw.forEach(([t, text], k) => { if (keep.has(k)) { if (gap) lines.push({ t: '…', text: '' }); gap = false; lines.push({ t, text }); } else gap = true; });
  return { tooLarge: false, added: raw.filter((r) => r[0] === '+').length, removed: raw.filter((r) => r[0] === '-').length, lines };
}
export function diff(engine, principal, projectId, { from, to }) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId); const db = engine.db;
  const A = treeOf(db, p, from); const B = treeOf(db, p, to); const blob = (h) => Buffer.from(db.prepare('SELECT content FROM ws_blobs WHERE sha256=?').get(h).content);
  const files = [];
  for (const path of [...new Set([...Object.keys(A), ...Object.keys(B)])].sort()) {
    if (A[path] === B[path]) continue; const status = !A[path] ? 'added' : !B[path] ? 'deleted' : 'modified';
    const a = A[path] ? blob(A[path]) : Buffer.alloc(0); const b = B[path] ? blob(B[path]) : Buffer.alloc(0);
    if (!isText(a) || !isText(b)) { files.push({ path, status, binary: true, before: A[path] ?? null, after: B[path] ?? null }); continue; }
    files.push({ path, status, binary: false, ...lineDiff(a.toString('utf8'), b.toString('utf8')) });
  }
  return { from, to, files, summary: { added: files.filter((f) => f.status === 'added').length, modified: files.filter((f) => f.status === 'modified').length, deleted: files.filter((f) => f.status === 'deleted').length } };
}

// Restaurar nunca reescreve historico: cria um novo commit com a arvore do commit escolhido (rollback rastreavel).
export function restore(engine, principal, projectId, { branch = 'main', commit, message }) {
  engine._assert(principal, 'ws.write', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId); const db = engine.db;
  if (archived(db, p.id)) throw bad('CONFLICT', 'projeto arquivado: somente leitura');
  const target = commitRow(db, p, commit); const head = headOf(db, p, branch); const cur = commitRow(db, p, head);
  if (cur.tree_hash === target.tree_hash) throw bad('CONFLICT', 'a branch já está nesse estado');
  const id = tx(db, () => { const n = insertCommit(engine, p, { parent: head, tree: JSON.parse(target.tree), message: (message ?? `restaura ${commit}`).slice(0, WS_LIMITS.message), author: principal.id, kind: 'restore' }); db.prepare('UPDATE ws_branches SET head=? WHERE project_id=? AND name=?').run(n, p.id, branch); return n; });
  audit(db, { actor: principal.id, orgId: p.org_id, action: 'ws.restore', resource: `${p.id}:${branch}<-${commit}`, decision: 'allow', now: engine.now() });
  return shapeCommit(commitRow(db, p, id));
}

// Merge de arquivos em 3 vias (base = ancestral comum mais proximo). Conflito em arquivo nunca e resolvido sozinho.
export function merge(engine, principal, projectId, { from, into = 'main', message }) {
  engine._assert(principal, 'ws.write', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId); const db = engine.db;
  if (archived(db, p.id)) throw bad('CONFLICT', 'projeto arquivado: somente leitura');
  if (from === into) throw bad('BAD_REQUEST', 'origem e destino iguais');
  const theirs = headOf(db, p, from); const ours = headOf(db, p, into); if (theirs === ours) throw bad('CONFLICT', 'nada a mesclar');
  const parentsOf = (id) => { const c = commitRow(db, p, id); return [c.parent_id, c.parent2_id].filter(Boolean); };
  const anc = new Set(); for (let q = [theirs]; q.length;) { const x = q.pop(); if (anc.has(x)) continue; anc.add(x); q.push(...parentsOf(x)); }
  let base = null; const seen = new Set(); for (let q = [ours]; q.length && !base;) { const x = q.shift(); if (seen.has(x)) continue; seen.add(x); if (anc.has(x)) base = x; else q.push(...parentsOf(x)); }
  if (base === theirs) throw bad('CONFLICT', 'a branch de origem já está contida no destino');
  const B = base ? treeOf(db, p, base) : {}; const O = treeOf(db, p, ours); const T = treeOf(db, p, theirs); const out = {}; const conflicts = [];
  for (const path of new Set([...Object.keys(B), ...Object.keys(O), ...Object.keys(T)])) {
    const [b, o, t] = [B[path], O[path], T[path]]; let v;
    if (o === t) v = o; else if (o === b) v = t; else if (t === b) v = o; else { conflicts.push(path); continue; }
    if (v) out[path] = v;
  }
  if (conflicts.length) throw Object.assign(bad('MERGE_CONFLICT', `conflito em ${conflicts.length} arquivo(s)`), { detail: { reason: `conflito em ${conflicts.length} arquivo(s)`, conflicts: conflicts.sort() } });
  const id = tx(db, () => { const n = insertCommit(engine, p, { parent: ours, parent2: theirs, tree: out, message: (message ?? `merge ${from} em ${into}`).slice(0, WS_LIMITS.message), author: principal.id, kind: 'merge' }); db.prepare('UPDATE ws_branches SET head=? WHERE project_id=? AND name=?').run(n, p.id, into); return n; });
  audit(db, { actor: principal.id, orgId: p.org_id, action: 'ws.merge', resource: `${p.id}:${from}->${into}`, decision: 'allow', now: engine.now() });
  return shapeCommit(commitRow(db, p, id));
}

// Integridade (Version Center NAV-06-03-03): reconfere hash de cada blob da arvore e o hash da arvore gravado.
export function verifyCommit(engine, principal, projectId, id) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId); const db = engine.db; const c = commitRow(db, p, id);
  const tree = JSON.parse(c.tree); const problems = [];
  for (const [path, h] of Object.entries(tree)) { const b = db.prepare('SELECT content FROM ws_blobs WHERE sha256=?').get(h); if (!b) problems.push({ path, problem: 'blob ausente' }); else if (sha(Buffer.from(b.content)) !== h) problems.push({ path, problem: 'hash divergente' }); }
  if (treeHash(tree) !== c.tree_hash) problems.push({ path: '*', problem: 'hash da árvore divergente' });
  return { commit: id, treeHash: c.tree_hash, files: Object.keys(tree).length, ok: problems.length === 0, problems };
}

// Atalho de importacao/fabrica: cria o commit inicial/adicional a partir de {path -> Buffer}. Chamado por importer e factory (mesmo motor).
export function seedFiles(engine, principal, projectId, files, message, kind = 'import') {
  const changes = files.map((f) => ({ op: 'write', path: f.path, content: Buffer.from(f.content).toString('base64'), encoding: 'base64' }));
  return commitChanges(engine, principal, projectId, { message, changes, kind });
}
export function workspaceSummary(engine, principal, projectId) {
  const p = ensureWorkspace(engine, principal, projectId); const db = engine.db; const br = db.prepare('SELECT name,head FROM ws_branches WHERE project_id=?').all(p.id);
  const main = br.find((b) => b.name === 'main'); const c = main ? commitRow(db, p, main.head) : null;
  return { branches: br.length, commits: db.prepare('SELECT COUNT(*) n FROM ws_commits WHERE project_id=?').get(p.id).n, files: c ? Object.keys(JSON.parse(c.tree)).length : 0, head: main?.head ?? null, lastCommitAt: c?.created_at ?? null };
}

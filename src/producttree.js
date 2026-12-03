// Product Tree (TDC-CAP-01-06): arvore LOGICA de empresas, familias, produtos, projetos e modulos.
// Reorganizar muda so a classificacao; nao move arquivo original nem altera o projeto. Tudo e escopado por organizacao.
import { newId, nowIso, tx } from './db.js';
import { audit } from './audit.js';

export const NODE_KINDS = Object.freeze(['company', 'family', 'product', 'project', 'module']);
// Quem pode ser filho de quem. Projeto e modulo apontam para um registro existente (project_id).
const CHILDREN = Object.freeze({ root: ['company'], company: ['family', 'product', 'project', 'module'], family: ['product', 'project', 'module'], product: ['project', 'module'], project: ['module'], module: [] });
const bad = (code, m) => Object.assign(new Error(m ?? code), { code, detail: { reason: m ?? code } }); // texto seguro, escrito aqui; nunca de dados do usuario
const clean = (n) => { if (typeof n !== 'string' || !n.trim() || n.trim().length > 80) throw bad('BAD_REQUEST', 'name'); return n.trim(); };

const row = (db, org, id) => { const r = db.prepare('SELECT * FROM product_nodes WHERE id=?').get(id); if (!r || r.org_id !== org) throw bad('NOT_FOUND'); return r; }; // outra organizacao = inexistente
const shape = (r, projects) => ({ id: r.id, parentId: r.parent_id, kind: r.kind, name: r.name, projectId: r.project_id, position: r.position, project: r.project_id ? projects.get(r.project_id) ?? null : null });

export function listTree(engine, principal) {
  engine._assert(principal, 'tree.read', { orgId: principal.orgId });
  const db = engine.db;
  const projects = new Map(db.prepare('SELECT id,name,kind,synthetic FROM projects WHERE org_id=?').all(principal.orgId).map((p) => [p.id, { id: p.id, name: p.name, kind: p.kind, synthetic: Boolean(p.synthetic) }]));
  const nodes = db.prepare('SELECT * FROM product_nodes WHERE org_id=? ORDER BY position, created_at, id').all(principal.orgId).map((r) => shape(r, projects));
  const placed = new Set(nodes.filter((n) => n.projectId).map((n) => n.projectId));
  return { nodes, unclassified: [...projects.values()].filter((p) => !placed.has(p.id)) }; // registros ainda fora da arvore (nada some)
}

export function createNode(engine, principal, { parentId = null, kind, name, projectId = null }) {
  engine._assert(principal, 'tree.write', { orgId: principal.orgId });
  const db = engine.db; const nm = clean(name);
  if (!NODE_KINDS.includes(kind)) throw bad('BAD_REQUEST', 'kind');
  const parent = parentId ? row(db, principal.orgId, parentId) : null;
  if (!CHILDREN[parent ? parent.kind : 'root'].includes(kind)) throw bad('BAD_REQUEST', `um(a) ${kind} nao pode ficar sob ${parent ? parent.kind : 'a raiz'}`);
  if (kind === 'project' || kind === 'module') {
    const p = db.prepare('SELECT * FROM projects WHERE id=?').get(projectId);
    if (!p || p.org_id !== principal.orgId) throw bad('NOT_FOUND', 'projeto');
    if (kind === 'module' && p.kind === 'project') throw bad('BAD_REQUEST', 'um projeto do tipo "project" nao e modulo');
  } else if (projectId) throw bad('BAD_REQUEST', 'projectId so em projeto ou modulo');
  const id = newId('nod'); const at = nowIso();
  try { db.prepare('INSERT INTO product_nodes(id,org_id,parent_id,kind,name,project_id,position,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, parent?.id ?? null, kind, nm, projectId, db.prepare('SELECT COALESCE(MAX(position),0)+1 AS n FROM product_nodes WHERE org_id=? AND parent_id IS ?').get(principal.orgId, parent?.id ?? null).n, principal.id, at, at); }
  catch { throw bad('CONFLICT', 'ja existe um item com este nome neste nivel'); }
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'tree.create', resource: id, decision: 'allow', now: engine.now() });
  return listTree(engine, principal).nodes.find((n) => n.id === id);
}

export function renameNode(engine, principal, id, name) {
  engine._assert(principal, 'tree.write', { orgId: principal.orgId });
  const r = row(engine.db, principal.orgId, id); const nm = clean(name);
  try { engine.db.prepare('UPDATE product_nodes SET name=?, updated_at=? WHERE id=?').run(nm, nowIso(), r.id); } catch { throw bad('CONFLICT', 'ja existe um item com este nome neste nivel'); }
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'tree.rename', resource: id, decision: 'allow', now: engine.now() });
  return { id, name: nm };
}

// Arrastar e soltar: muda so o pai (e a posicao). Impede ciclo, tipo invalido e colisao de nome.
export function moveNode(engine, principal, id, { parentId = null, position }) {
  engine._assert(principal, 'tree.write', { orgId: principal.orgId });
  const db = engine.db; const n = row(db, principal.orgId, id); const parent = parentId ? row(db, principal.orgId, parentId) : null;
  if (!CHILDREN[parent ? parent.kind : 'root'].includes(n.kind)) throw bad('BAD_REQUEST', `um(a) ${n.kind} nao pode ficar sob ${parent ? parent.kind : 'a raiz'}`);
  for (let cur = parent; cur; cur = cur.parent_id ? row(db, principal.orgId, cur.parent_id) : null) if (cur.id === n.id) throw bad('BAD_REQUEST', 'nao e possivel mover um item para dentro de si mesmo');
  tx(db, () => {
    try { db.prepare('UPDATE product_nodes SET parent_id=?, position=?, updated_at=? WHERE id=?').run(parent?.id ?? null, Number.isInteger(position) && position >= 0 ? position : db.prepare('SELECT COALESCE(MAX(position),0)+1 AS n FROM product_nodes WHERE org_id=? AND parent_id IS ?').get(principal.orgId, parent?.id ?? null).n, nowIso(), n.id); }
    catch { throw bad('CONFLICT', 'ja existe um item com este nome no destino'); }
  });
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'tree.move', resource: `${id}->${parent?.id ?? 'raiz'}`, decision: 'allow', now: engine.now() });
  return { id, parentId: parent?.id ?? null };
}

export function deleteNode(engine, principal, id) {
  engine._assert(principal, 'tree.write', { orgId: principal.orgId });
  const db = engine.db; const n = row(db, principal.orgId, id);
  if (db.prepare('SELECT 1 FROM product_nodes WHERE parent_id=?').get(n.id)) throw bad('CONFLICT', 'o item tem filhos: mova ou remova-os antes'); // sem exclusao em cascata silenciosa
  db.prepare('DELETE FROM product_nodes WHERE id=?').run(n.id); // remove so a classificacao; o projeto continua no registro
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'tree.delete', resource: id, decision: 'allow', now: engine.now() });
  return { id, deleted: true, projectKept: Boolean(n.project_id) };
}

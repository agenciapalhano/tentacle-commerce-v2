// Detalhe do projeto (TDC-CAP-01-05 Project Registry): agrega, sem duplicar motores, o que ja existe em outras centrais:
// registro, Product Tree, workspace (arquivos/versoes), repositorios, releases/ambientes, importacoes, execucoes e auditoria.
// Vinculos (NAV-01-05-03) so aceitam tipos que tem tabela real; os demais ficam declarados como nao ligados, sem simular.
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { getProject } from './registry.js';
import { workspaceSummary, readFile } from './workspace.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code, detail: { reason: m ?? code } });
// kind -> [tabela de validacao, rota do estudio compativel]
export const LINK_KINDS = Object.freeze({
  repository: { table: 'repositories', label: 'Repositório', route: '/tdc/custodia/repository-center' },
  module: { table: 'projects', label: 'Módulo / ferramenta / plugin', route: '/tdc/painel/product-tree', needs: (r) => r.kind !== 'project' },
  store: { table: 'stores', label: 'Loja (Commerce Studio)', route: '/tdc/commerce/commerce-studio' },
  design_doc: { table: 'design_docs', label: 'Documento de design (Design Studio)', route: '/tdc/design/design-studio' },
  integration: { table: 'integrations', label: 'Integração', route: '/tdc/integracoes/integration-center' },
  file: { table: null, label: 'Arquivo do workspace', route: null },
});
export const LINK_NOT_WIRED = Object.freeze({ panel: 'Painéis são documentos do Panel Studio, versionados como arquivos do workspace do projeto (studio/panels); não há vínculo separado.', agent: 'Vínculo de agentes passa pelo Team Assignment (ainda sem grants por projeto).', document: 'Document Center ainda ausente.' });
const META_LIMITS = Object.freeze({ briefing: 4000, text: 600, items: 40 });

const proj = (engine, principal, id) => getProject(engine, principal, id); // 404 entre orgs, project.read
const metaRow = (db, id) => db.prepare('SELECT * FROM project_meta WHERE project_id=?').get(id);
const readMeta = (db, id) => { const r = metaRow(db, id); return { data: r ? JSON.parse(r.data) : {}, archivedAt: r?.archived_at ?? null, archivedBy: r?.archived_by ?? null }; };
function saveMeta(db, p, data) { db.prepare('INSERT INTO project_meta(project_id,org_id,data,updated_at) VALUES (?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET data=excluded.data, updated_at=excluded.updated_at').run(p.id, p.org_id ?? p.orgId, JSON.stringify(data), nowIso()); }
const orgOf = (engine, id) => engine.db.prepare('SELECT org_id FROM projects WHERE id=?').get(id).org_id;

export function setMeta(engine, principal, id, patch) {
  proj(engine, principal, id); engine._assert(principal, 'project.write', { orgId: principal.orgId });
  const db = engine.db; const cur = readMeta(db, id); if (cur.archivedAt) throw bad('CONFLICT', 'projeto arquivado: somente leitura');
  const out = { ...cur.data };
  const str = (k, max) => { if (patch[k] === undefined) return; if (typeof patch[k] !== 'string' || patch[k].length > max) throw bad('BAD_REQUEST', `${k}: texto de até ${max} caracteres`); out[k] = patch[k]; };
  str('briefing', META_LIMITS.briefing); str('objective', META_LIMITS.text); str('description', META_LIMITS.text); str('ownerLabel', 120);
  if (patch.requirements !== undefined) { if (!Array.isArray(patch.requirements) || patch.requirements.length > META_LIMITS.items || patch.requirements.some((r) => typeof r?.text !== 'string' || !r.text.trim() || r.text.length > META_LIMITS.text || (r.accept !== undefined && (typeof r.accept !== 'string' || r.accept.length > META_LIMITS.text)))) throw bad('BAD_REQUEST', 'requirements: lista de {text, accept}'); out.requirements = patch.requirements.map((r) => ({ text: r.text.trim(), accept: r.accept?.trim() ?? '' })); }
  if (patch.scope !== undefined) { const s = patch.scope; if (!s || !Array.isArray(s.in) || !Array.isArray(s.out) || [...s.in, ...s.out].some((x) => typeof x !== 'string' || x.length > 200) || s.in.length > 30 || s.out.length > 30) throw bad('BAD_REQUEST', 'scope: {in:[], out:[]}'); out.scope = { in: s.in, out: s.out }; }
  saveMeta(db, { id, org_id: orgOf(engine, id) }, out);
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'project.meta', resource: id, decision: 'allow', now: engine.now() });
  return readMeta(db, id).data;
}

export function listLinks(engine, principal, id) {
  proj(engine, principal, id); engine._assert(principal, 'project.read', { orgId: principal.orgId });
  return engine.db.prepare('SELECT id,kind,ref,label,meta,created_by createdBy,created_at createdAt FROM project_links WHERE project_id=? ORDER BY kind,label').all(id).map((r) => ({ ...r, meta: JSON.parse(r.meta), route: LINK_KINDS[r.kind]?.route ?? null }));
}
export function addLink(engine, principal, id, { kind, ref, label }) {
  proj(engine, principal, id); engine._assert(principal, 'project.write', { orgId: principal.orgId }); const db = engine.db;
  if (readMeta(db, id).archivedAt) throw bad('CONFLICT', 'projeto arquivado: somente leitura');
  if (LINK_NOT_WIRED[kind]) throw bad('LINK_KIND_NOT_WIRED', LINK_NOT_WIRED[kind]);
  const K = LINK_KINDS[kind]; if (!K) throw bad('BAD_REQUEST', 'tipo de vínculo');
  if (typeof ref !== 'string' || !ref || ref.length > 300) throw bad('BAD_REQUEST', 'ref');
  let name = label;
  if (K.table) {
    const row = db.prepare(`SELECT * FROM ${K.table} WHERE id=?`).get(ref); if (!row || row.org_id !== principal.orgId) throw bad('NOT_FOUND', 'recurso inexistente nesta organização');
    if (K.needs && !K.needs(row)) throw bad('BAD_REQUEST', 'esse registro é um projeto, não um módulo/ferramenta/plugin'); if (kind === 'module' && ref === id) throw bad('BAD_REQUEST', 'um projeto não se vincula a si mesmo');
    name = row.name ?? row.title ?? row.url ?? ref;
  } else { readFile(engine, principal, id, ref); name = ref; } // file: precisa existir no head de main
  try { db.prepare('INSERT INTO project_links(id,org_id,project_id,kind,ref,label,meta,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(newId('lnk'), principal.orgId, id, kind, ref, String(name).slice(0, 120), '{}', principal.id, nowIso()); }
  catch { throw bad('CONFLICT', 'vínculo já existe'); }
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'project.link', resource: `${id}:${kind}:${ref}`, decision: 'allow', now: engine.now() });
  return listLinks(engine, principal, id);
}
export function removeLink(engine, principal, id, linkId) {
  proj(engine, principal, id); engine._assert(principal, 'project.write', { orgId: principal.orgId });
  if (!engine.db.prepare('DELETE FROM project_links WHERE id=? AND project_id=? RETURNING id').get(linkId, id)) throw bad('NOT_FOUND', 'vínculo');
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'project.unlink', resource: `${id}:${linkId}`, decision: 'allow', now: engine.now() });
  return listLinks(engine, principal, id);
}

// Arquivamento (NAV-01-05-04-02): nunca apaga historico; mostra impacto antes; exige reconhecimento explicito e papel owner.
export function archiveImpact(engine, principal, id) {
  const p = proj(engine, principal, id); const db = engine.db;
  return { placements: Object.entries(p.placements).map(([env, v]) => ({ environment: env, version: v.version })), links: db.prepare('SELECT COUNT(*) n FROM project_links WHERE project_id=?').get(id).n, usedAsLinkIn: db.prepare("SELECT project_id FROM project_links WHERE kind='module' AND ref=?").all(id).map((r) => r.project_id), treeNodes: db.prepare('SELECT COUNT(*) n FROM product_nodes WHERE project_id=?').get(id).n, note: 'O arquivamento preserva arquivos, versões, auditoria e ambientes; o projeto passa a ser somente leitura.' };
}
export function setArchived(engine, principal, id, archive, { acknowledge } = {}) {
  proj(engine, principal, id); engine._assert(principal, 'project.archive', { orgId: principal.orgId }); const db = engine.db; const cur = readMeta(db, id);
  if (archive) { if (cur.archivedAt) throw bad('CONFLICT', 'já arquivado'); if (acknowledge !== true) throw bad('BAD_REQUEST', 'confirme o impacto (acknowledge: true)'); }
  else if (!cur.archivedAt) throw bad('CONFLICT', 'o projeto não está arquivado');
  db.prepare('INSERT INTO project_meta(project_id,org_id,data,archived_at,archived_by,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(project_id) DO UPDATE SET archived_at=excluded.archived_at, archived_by=excluded.archived_by, updated_at=excluded.updated_at').run(id, principal.orgId, JSON.stringify(cur.data), archive ? nowIso() : null, archive ? principal.id : null, nowIso());
  audit(db, { actor: principal.id, orgId: principal.orgId, action: archive ? 'project.archive' : 'project.unarchive', resource: id, decision: 'allow', now: engine.now() });
  return { archived: archive };
}
export const isArchived = (db, id) => Boolean(readMeta(db, id).archivedAt);

export function projectDetail(engine, principal, id) {
  const p = proj(engine, principal, id); const db = engine.db; const m = readMeta(db, id);
  const path = []; let n = db.prepare('SELECT * FROM product_nodes WHERE project_id=? AND org_id=? LIMIT 1').get(id, principal.orgId); const nodeId = n?.id ?? null;
  for (let c = n; c; c = c.parent_id ? db.prepare('SELECT * FROM product_nodes WHERE id=?').get(c.parent_id) : null) path.unshift({ id: c.id, kind: c.kind, name: c.name });
  const imports = db.prepare("SELECT id,label,source,status,created_at createdAt,result FROM imports WHERE org_id=? AND status='done' ORDER BY created_at DESC LIMIT 100").all(principal.orgId).filter((r) => { try { return JSON.parse(r.result).projectId === id; } catch { return false; } }).map((r) => ({ id: r.id, label: r.label, source: r.source, status: r.status, createdAt: r.createdAt }));
  const ws = workspaceSummary(engine, principal, id);
  const rels = db.prepare('SELECT version,entry,sha256,files,bytes,created_at createdAt FROM releases WHERE project_id=? ORDER BY created_at DESC, rowid DESC').all(id);
  const runtimes = db.prepare('SELECT environment,version,status,started_at startedAt FROM runtimes WHERE project_id=?').all(id);
  const history = db.prepare("SELECT at,actor,action,decision FROM audit_events WHERE org_id=? AND resource LIKE ? ORDER BY id DESC LIMIT 30").all(principal.orgId, `${id}%`);
  return {
    project: { id: p.id, name: p.name, kind: p.kind, origin: p.origin, synthetic: p.synthetic, createdAt: p.createdAt }, meta: m.data, archived: Boolean(m.archivedAt), archivedAt: m.archivedAt,
    tree: { nodeId, path }, workspace: ws, links: listLinks(engine, principal, id), environments: ['sandbox', 'testing', 'staging'].map((env) => ({ environment: env, placement: p.placements[env] ?? null, runtime: runtimes.find((r) => r.environment === env) ?? null })),
    releases: rels, imports, repositories: db.prepare('SELECT id,name,url FROM repositories WHERE org_id=? AND (project_id=? OR id IN (SELECT ref FROM project_links WHERE project_id=? AND kind=\'repository\')) ORDER BY name').all(principal.orgId, id, id),
    runs: db.prepare('SELECT id,command,status,created_at createdAt FROM ws_runs WHERE project_id=? ORDER BY created_at DESC, rowid DESC LIMIT 5').all(id), history,
    unsupportedLinks: LINK_NOT_WIRED,
    tabs: [['overview', 'Visão geral'], ['files', 'Arquivos'], ['versions', 'Versões'], ['links', 'Recursos vinculados'], ['envs', 'Ambientes'], ['repos', 'Repositórios'], ['history', 'Histórico'], ['settings', 'Configurações e arquivamento']],
  };
}

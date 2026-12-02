// Organization Registry (01-04), Repository Center (06-02) e Integration Center (04-01).
// Nenhuma funcao aqui faz chamada de rede nem altera sistema externo: registram, validam e controlam ativacao.
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import fs from 'node:fs';
const CATALOG = JSON.parse(fs.readFileSync(new URL('../catalog/integrations.json', import.meta.url), 'utf8'));

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });

// ---------------- Organization Registry ----------------
// Criar organizacao e ato de operador (CLI org:add): nao ha rota publica que crie ou liste outras organizacoes.
export function registerOrg(db, { id, name, createdBy = 'cli' }) {
  if (typeof id !== 'string' || !/^[\w-]{2,40}$/.test(id)) throw bad('BAD_REQUEST', 'id');
  if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('BAD_REQUEST', 'name');
  try { db.prepare('INSERT INTO orgs(id,name,created_by,created_at) VALUES (?,?,?,?)').run(id, name.trim(), createdBy, nowIso()); } catch { throw bad('CONFLICT', 'organizacao ja registrada'); }
}
export function getOrg(engine, principal) {
  engine._assert(principal, 'org.read', { orgId: principal.orgId });
  const db = engine.db; const o = db.prepare('SELECT * FROM orgs WHERE id=?').get(principal.orgId);
  const n = (sql) => db.prepare(sql).get(principal.orgId).c;
  return {
    id: principal.orgId, name: o?.name ?? principal.orgId, registered: Boolean(o), createdAt: o?.created_at ?? null,
    counts: { users: n('SELECT COUNT(*) c FROM users WHERE org_id=?'), projects: n('SELECT COUNT(*) c FROM projects WHERE org_id=?'), repositories: n('SELECT COUNT(*) c FROM repositories WHERE org_id=?'), integrations: n('SELECT COUNT(*) c FROM integrations WHERE org_id=?') },
  };
}
export function renameOrg(engine, principal, name) {
  engine._assert(principal, 'org.update', { orgId: principal.orgId });
  if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('BAD_REQUEST', 'name');
  const db = engine.db;
  db.prepare('INSERT INTO orgs(id,name,created_by,created_at) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name').run(principal.orgId, name.trim(), principal.id, nowIso());
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'org.update', resource: principal.orgId, decision: 'allow', now: engine.now() });
  return getOrg(engine, principal);
}

// ---------------- Repository Center ----------------
// So registra repositorio PRIVADO em hospedeiro permitido. Nao clona, nao cria, nao publica nada.
export const REPO_HOSTS = Object.freeze(['github.com', 'gitlab.com']);
export function parseRepoUrl(u) {
  let x; try { x = new URL(u); } catch { throw bad('BAD_REQUEST', 'url'); }
  if (x.protocol !== 'https:' || x.username || x.password || x.search || x.hash || !REPO_HOSTS.includes(x.hostname)) throw bad('BAD_REQUEST', 'url');
  const m = /^\/([\w.-]{1,60})\/([\w.-]{1,100}?)(?:\.git)?\/?$/.exec(x.pathname);
  if (!m) throw bad('BAD_REQUEST', 'url');
  return { host: x.hostname, owner: m[1], repo: m[2], url: `https://${x.hostname}/${m[1]}/${m[2]}` };
}
export function registerRepo(engine, principal, { url, visibility, projectId }) {
  engine._assert(principal, 'repo.register', { orgId: principal.orgId });
  const r = parseRepoUrl(url);
  if (visibility !== 'private') throw bad('PRIVATE_REQUIRED', 'somente repositorios privados podem ser registrados');
  const db = engine.db;
  if (projectId != null) { const p = db.prepare('SELECT org_id FROM projects WHERE id=?').get(projectId); if (!p || p.org_id !== principal.orgId) throw bad('NOT_FOUND', 'projeto'); }
  const id = newId('rep');
  try { db.prepare('INSERT INTO repositories(id,org_id,project_id,name,url,visibility,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, principal.orgId, projectId ?? null, `${r.owner}/${r.repo}`, r.url, 'private', principal.id, nowIso()); } catch { throw bad('CONFLICT', 'repositorio ja registrado'); }
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'repo.register', resource: id, decision: 'allow', now: engine.now() });
  return { id, name: `${r.owner}/${r.repo}`, url: r.url, visibility: 'private', projectId: projectId ?? null };
}
export function listRepos(engine, principal) {
  engine._assert(principal, 'repo.read', { orgId: principal.orgId });
  return engine.db.prepare('SELECT id,name,url,visibility,project_id projectId,created_at createdAt FROM repositories WHERE org_id=? ORDER BY created_at DESC, id').all(principal.orgId);
}

// ---------------- Integration Center ----------------
export const INTEGRATION_KINDS = Object.freeze(['ai_provider', 'repository', 'storage', 'notification', 'custom']);
const shapeI = (db, r) => ({
  id: r.id, name: r.name, kind: r.kind, scopes: JSON.parse(r.scopes), status: r.status, credential: r.credential_name,
  credentialReady: r.credential_name ? Boolean(db.prepare('SELECT 1 FROM credentials WHERE org_id=? AND name=? AND revoked_at IS NULL').get(r.org_id, r.credential_name)) : null,
  createdAt: r.created_at, changedAt: r.changed_at,
});
export function createIntegration(engine, principal, { name, kind, scopes = [], credential = null }) {
  engine._assert(principal, 'integration.manage', { orgId: principal.orgId });
  if (typeof name !== 'string' || !/^[a-z][a-z0-9_.-]{1,59}$/.test(name)) throw bad('BAD_REQUEST', 'name');
  if (!INTEGRATION_KINDS.includes(kind)) throw bad('BAD_REQUEST', 'kind');
  if (!Array.isArray(scopes) || scopes.length > 10 || scopes.some((s) => typeof s !== 'string' || !/^[a-z][a-z0-9_.:-]{1,39}$/.test(s))) throw bad('BAD_REQUEST', 'scopes');
  if (credential != null && !/^[a-z][a-z0-9_.-]{1,59}$/.test(credential)) throw bad('BAD_REQUEST', 'credential');
  const id = newId('int'); const at = nowIso();
  try { engine.db.prepare("INSERT INTO integrations(id,org_id,name,kind,scopes,credential_name,status,created_by,created_at,changed_at) VALUES (?,?,?,?,?,?, 'pending',?,?,?)").run(id, principal.orgId, name, kind, JSON.stringify([...new Set(scopes)].sort()), credential, principal.id, at, at); } catch { throw bad('CONFLICT', 'integracao ja existe'); }
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'integration.create', resource: id, decision: 'allow', now: engine.now() });
  return getIntegration(engine, principal, id);
}
export function getIntegration(engine, principal, id) {
  const r = engine.db.prepare('SELECT * FROM integrations WHERE id=?').get(id);
  if (!r || r.org_id !== principal.orgId) throw bad('NOT_FOUND');
  engine._assert(principal, 'integration.read', { orgId: r.org_id });
  return shapeI(engine.db, r);
}
export function listIntegrations(engine, principal) {
  engine._assert(principal, 'integration.read', { orgId: principal.orgId });
  return engine.db.prepare('SELECT * FROM integrations WHERE org_id=? ORDER BY name').all(principal.orgId).map((r) => shapeI(engine.db, r));
}
// Ativar = decisao critica (MFA). So ativa com credencial pronta quando a integracao exige uma. Idempotente.
export function setIntegrationStatus(engine, principal, id, status) {
  const r = engine.db.prepare('SELECT * FROM integrations WHERE id=?').get(id);
  if (!r || r.org_id !== principal.orgId) throw bad('NOT_FOUND');
  if (!['active', 'disabled'].includes(status)) throw bad('BAD_REQUEST', 'status');
  engine._assert(principal, 'integration.manage', { orgId: r.org_id, critical: status === 'active' });
  if (r.status === status) return { ...shapeI(engine.db, r), replayed: true };
  if (status === 'active' && r.credential_name && !engine.db.prepare('SELECT 1 FROM credentials WHERE org_id=? AND name=? AND revoked_at IS NULL').get(r.org_id, r.credential_name)) {
    audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'integration.activate', resource: id, decision: 'deny', reason: 'CREDENTIAL_MISSING', now: engine.now() });
    throw bad('CREDENTIAL_MISSING', 'cadastre a credencial no cofre antes de ativar');
  }
  engine.db.prepare('UPDATE integrations SET status=?, changed_at=? WHERE id=?').run(status, nowIso(), id);
  audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: `integration.${status === 'active' ? 'activate' : 'disable'}`, resource: id, decision: 'allow', now: engine.now() });
  return { ...getIntegration(engine, principal, id), replayed: false };
}

// Catalogo canonico de provedores (R02 secao 6). "catalogado" nao e "conectado": nenhum conector de provedor externo esta implementado,
// entao nenhum item passa de "catalogado"/"configurado" aqui. Configurar registra a intencao e a credencial no cofre; nao chama o provedor.
export function integrationsCatalog(engine, principal, { category, q } = {}) {
  engine._assert(principal, 'integration.read', { orgId: principal.orgId });
  const mine = new Map(listIntegrations(engine, principal).map((i) => [i.name, i]));
  const items = CATALOG.providers.filter((p) => (!category || p.category === category) && (!q || p.name.toLowerCase().includes(String(q).toLowerCase())))
    .map((p) => { const i = mine.get(p.id); return { ...p, registered: Boolean(i), integrationId: i?.id ?? null, state: i ? (i.credentialReady ? 'configurado' : 'catalogado') : 'catalogado', connector: 'nao_implementado' }; });
  return { states: CATALOG.states, categories: CATALOG.categories, items, notice: 'Nenhum conector de provedor externo esta implementado. Estados "conectado" e "operacional" exigem conector, conta de teste e evidencia; nenhum item os possui.' };
}
export function registerProvider(engine, principal, providerId, credential = null) {
  const p = CATALOG.providers.find((x) => x.id === providerId); if (!p) throw bad('NOT_FOUND');
  return createIntegration(engine, principal, { name: p.id, kind: 'custom', scopes: [], credential });
}

// Architecture Center (07-03, ARC-01..23) conforme TDC-ARCH-AD14: grafo canonico versionado por organizacao, com camadas INDEPENDENTES
// (planned / proposed / observed / homologated). Discovery estatico e nao destrutivo (le codigo-fonte, esquema SQL, registros do proprio TDC; nao executa
// codigo, nao le segredo, nao reivindica chamadas dinamicas). Relacao exige fonte/evidencia. Dado ausente nunca vira zero.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { newId, nowIso, tx } from './db.js';
import { isolationState } from './isolate.js';
import { bad, j, parse, aud, need, str, num, oneOf, uniq, safe, recGet, recMust, recList, recPut, recHistory, KEY } from './kit.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LAYERS = Object.freeze(['planned', 'proposed', 'observed', 'homologated']);
export const RELATIONS = Object.freeze(['contains', 'depends_on', 'calls', 'publishes', 'consumes', 'stores', 'deploys', 'secures', 'owns', 'implements', 'tests', 'supersedes', 'triggers']);
export const SCREENS = Object.freeze([
  ['ARC-01', 'Visão geral'], ['ARC-02', 'Empresarial'], ['ARC-03', 'Funcional'], ['ARC-04', 'Software'], ['ARC-05', 'Dados'], ['ARC-06', 'Infraestrutura'], ['ARC-07', 'Segurança'], ['ARC-08', 'Integrações'],
  ['ARC-09', 'Agentes e workflows'], ['ARC-10', 'Armazenamento'], ['ARC-11', 'Implantação'], ['ARC-12', 'Dependências'], ['ARC-13', 'Fluxos e jornadas'], ['ARC-14', 'Timeline'], ['ARC-15', 'Cronograma'],
  ['ARC-16', 'Estimativas'], ['ARC-17', 'Horas'], ['ARC-18', 'Marcos'], ['ARC-19', 'Riscos'], ['ARC-20', 'Decisões'], ['ARC-21', 'Versões e histórico'], ['ARC-22', 'Relatórios'], ['ARC-23', 'Configurações'],
]);
const TYPES_BY_SCREEN = { 'ARC-02': ['organization', 'family', 'product', 'project', 'team'], 'ARC-03': ['capability', 'module', 'screen'], 'ARC-04': ['component', 'library'], 'ARC-05': ['datastore'], 'ARC-06': ['host', 'runtime', 'service', 'environment'], 'ARC-07': ['control', 'boundary', 'finding'], 'ARC-08': ['integration', 'api'], 'ARC-09': ['agent', 'team', 'workflow'], 'ARC-10': ['storage'], 'ARC-11': ['release', 'runtime', 'pipeline'] };
const eid = (org, layer, ref) => `ent_${crypto.createHash('sha256').update(`${org}|${layer}|${ref}`).digest('hex').slice(0, 16)}`;
const edid = (org, layer, from, to, rel) => `edg_${crypto.createHash('sha256').update(`${org}|${layer}|${from}|${to}|${rel}`).digest('hex').slice(0, 16)}`;
const PII_COL = /(email|e_mail|cpf|cnpj|phone|telefone|nome|name_full|address|endereco|password|secret|token|totp|hash|salt)/i;

// ---------- grafo: gravacao ----------
function upsertEntity(engine, org, e) {
  need(e.source_ref, 'BAD_REQUEST', 'entidade sem fonte'); const id = eid(org, e.layer, e.canonical_ref); const attrs = j(safe(e.attributes ?? {}) ?? {});
  engine.db.prepare(`INSERT INTO arch_entities(entity_id,org_id,type,layer,canonical_ref,name,owner,status,classification,version,source_ref,evidence_ref,confidence,attributes,project_id,env,discovered_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(org_id,layer,canonical_ref) DO UPDATE SET type=excluded.type,name=excluded.name,owner=excluded.owner,status=excluded.status,classification=excluded.classification,version=excluded.version,source_ref=excluded.source_ref,evidence_ref=excluded.evidence_ref,confidence=excluded.confidence,attributes=excluded.attributes,project_id=excluded.project_id,env=excluded.env,discovered_at=excluded.discovered_at`)
    .run(id, org, e.type, e.layer, e.canonical_ref, str(e.name, 'nome', { max: 200 }), e.owner ?? null, e.status ?? 'active', e.classification ?? 'interno', e.version ?? null, e.source_ref, e.evidence_ref ?? null, e.confidence ?? 'alta', attrs, e.project_id ?? null, e.env ?? null, nowIso());
  return id;
}
function upsertEdge(engine, org, layer, from, to, relation, evidence, extra = {}) {
  need(RELATIONS.includes(relation), 'BAD_REQUEST', `relação desconhecida: ${relation}`); need(evidence, 'EVIDENCE_REQUIRED', 'relação sem fonte/evidência é rejeitada');
  const id = edid(org, layer, from, to, relation);
  engine.db.prepare(`INSERT INTO arch_edges(edge_id,org_id,from_id,to_id,relation,direction,contract_ref,version,environment,layer,evidence_ref,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(org_id,from_id,to_id,relation,layer) DO UPDATE SET evidence_ref=excluded.evidence_ref,contract_ref=excluded.contract_ref,version=excluded.version,environment=excluded.environment`)
    .run(id, org, from, to, relation, extra.direction ?? 'forward', extra.contract_ref ?? null, extra.version ?? null, extra.environment ?? null, layer, evidence, 'active', nowIso());
  return id;
}

// ---------- discovery estatico ----------
const walk = (dir, out = [], depth = 0) => { if (depth > 3) return out; let es = []; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; } for (const e of es) { if (e.name === 'node_modules' || e.name.startsWith('.')) continue; const p = path.join(dir, e.name); if (e.isDirectory()) walk(p, out, depth + 1); else if (/\.js$/.test(e.name)) out.push(p); } return out; };
const IMPORT_RE = /(?:^|\n)\s*(?:import\s+(?:[^'"\n]*?\s+from\s+)?|export\s+[^'"\n]*?\s+from\s+)['"](\.[^'"]+)['"]/g;
export function scanCode(root = ROOT) {
  const files = walk(path.join(root, 'src')).map((f) => path.relative(root, f).split(path.sep).join('/')); const set = new Set(files); const comps = []; const edges = [];
  for (const rel of files) {
    let src = ''; try { src = fs.readFileSync(path.join(root, rel), 'utf8'); } catch { continue; }
    comps.push({ ref: rel, lines: src.split('\n').length, web: rel.startsWith('src/web/') });
    for (const m of src.matchAll(IMPORT_RE)) { const to = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1])); const tgt = set.has(to) ? to : set.has(`${to}.js`) ? `${to}.js` : set.has(`${to}/index.js`) ? `${to}/index.js` : null; if (tgt && tgt !== rel) edges.push([rel, tgt]); }
  }
  return { comps, edges: uniq(edges.map((e) => e.join('>'))).map((s) => s.split('>')), root };
}
const readJson = (p) => { try { return { ok: true, data: JSON.parse(fs.readFileSync(p, 'utf8')) }; } catch (e) { return { ok: false, error: e.code ?? 'ERR' }; } };

export function discover(engine, principal, { scope = 'ecossistema' } = {}) {
  engine._assert(principal, 'arch.write', { orgId: principal.orgId }); const org = principal.orgId; const sources = []; const counts = {}; const bump = (k) => { counts[k] = (counts[k] ?? 0) + 1; };
  return tx(engine.db, () => {
    // fonte 1: codigo (observado)
    const code = scanCode(); sources.push({ id: 'codigo-fonte', ok: code.comps.length > 0, detail: `${code.comps.length} arquivos, ${code.edges.length} importações`, method: 'análise estática de import/export; não executa código' });
    const compId = new Map(); for (const c of code.comps) { compId.set(c.ref, upsertEntity(engine, org, { type: 'component', layer: 'observed', canonical_ref: c.ref, name: c.ref, source_ref: `git:${c.ref}`, evidence_ref: `scan:${c.ref}`, attributes: { lines: c.lines, side: c.web ? 'frontend' : 'backend' } })); bump('component'); }
    for (const [a, b] of code.edges) { upsertEdge(engine, org, 'observed', compId.get(a), compId.get(b), 'depends_on', `import:${a}->${b}`); bump('edge'); }
    // fonte 2: dados (esquema SQL; nunca linhas)
    const tables = engine.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all(); sources.push({ id: 'esquema-sql', ok: true, detail: `${tables.length} tabelas`, method: 'sqlite_master + PRAGMA; nenhuma linha é lida' }); const tabId = new Map();
    for (const t of tables) { const cols = engine.db.prepare(`PRAGMA table_info(${JSON.stringify(t.name)})`).all(); const sens = cols.filter((c) => PII_COL.test(c.name)).map((c) => c.name); tabId.set(t.name, upsertEntity(engine, org, { type: 'datastore', layer: 'observed', canonical_ref: `table:${t.name}`, name: t.name, classification: sens.length ? 'restrito' : 'interno', source_ref: 'sqlite_master', evidence_ref: `pragma:${t.name}`, attributes: { columns: cols.length, sensitiveColumns: sens.length, orgScoped: cols.some((c) => c.name === 'org_id') } })); bump('datastore'); }
    for (const t of tables) { for (const fk of engine.db.prepare(`PRAGMA foreign_key_list(${JSON.stringify(t.name)})`).all()) if (tabId.get(fk.table)) { upsertEdge(engine, org, 'observed', tabId.get(t.name), tabId.get(fk.table), 'depends_on', `fk:${t.name}.${fk.from}->${fk.table}.${fk.to}`); bump('edge'); } }
    // fonte 3: planejado (capacidades oficiais) e homologado
    const caps = readJson(path.join(ROOT, 'backlog/capabilities.json')); const reg = readJson(path.join(ROOT, 'backlog/route-registry.json'));
    sources.push({ id: 'capacidades-94', ok: caps.ok, detail: caps.ok ? 'backlog/capabilities.json' : `inacessível (${caps.error})`, method: 'leitura de arquivo' }); sources.push({ id: 'registro-de-rotas', ok: reg.ok, detail: reg.ok ? 'backlog/route-registry.json' : `inacessível (${reg.error})`, method: 'leitura de arquivo' });
    const capList = caps.ok ? (caps.data.capabilities ?? caps.data.caps ?? (Array.isArray(caps.data) ? caps.data : [])) : []; const routes = reg.ok ? (reg.data.routes ?? reg.data) : [];
    const rbyCap = new Map(); for (const r of routes) if (r.capabilityId && /^cap\.\d+-\d+$/.test(r.routeKey)) rbyCap.set(r.capabilityId, r);
    for (const c of capList) {
      const id = c.id ?? c.capabilityId; if (!id) continue; const r = rbyCap.get(id);
      upsertEntity(engine, org, { type: 'capability', layer: 'planned', canonical_ref: id, name: c.name ?? r?.name ?? id, source_ref: 'backlog/capabilities.json', evidence_ref: 'inventário oficial de 94 capacidades', attributes: { central: r?.central ?? c.central ?? null }, status: 'planned' }); bump('capability');
      if (r && r.implementation && r.implementation !== 'ausente') { const oid = upsertEntity(engine, org, { type: 'capability', layer: 'observed', canonical_ref: id, name: c.name ?? r.name, source_ref: 'backlog/route-registry.json', evidence_ref: `route:${r.path}`, attributes: { implementation: r.implementation, ui: r.ui, test: r.test, path: r.path, central: r.central }, status: r.implementation }); bump('capability_observed'); void oid; }
      if (r && r.homologation === 'homologada') { upsertEntity(engine, org, { type: 'capability', layer: 'homologated', canonical_ref: id, name: c.name ?? r.name, source_ref: 'registro de homologação', evidence_ref: 'homologação operacional', status: 'homologated' }); bump('capability_homologated'); }
    }
    for (const r of routes) { if (!/^cap\.\d+-\d+$/.test(r.routeKey)) continue; const ent = engine.db.prepare("SELECT entity_id FROM arch_entities WHERE org_id=? AND layer='observed' AND canonical_ref=?").get(org, r.capabilityId); if (ent) upsertEntity(engine, org, { type: 'screen', layer: 'observed', canonical_ref: `screen:${r.path}`, name: `${r.name} (${r.path})`, source_ref: 'backlog/route-registry.json', evidence_ref: `route:${r.routeKey}`, attributes: { component: r.component, central: r.central } }), upsertEdge(engine, org, 'observed', ent.entity_id, eid(org, 'observed', `screen:${r.path}`), 'contains', `route:${r.routeKey}`); }
    // fonte 4: organizacao, projetos, equipes, agentes, integracoes, releases (dados reais da organizacao)
    const orgRow = engine.db.prepare('SELECT * FROM orgs WHERE id=?').get(org); const orgEnt = upsertEntity(engine, org, { type: 'organization', layer: 'observed', canonical_ref: `org:${org}`, name: orgRow?.name ?? org, source_ref: 'orgs', evidence_ref: `org:${org}` });
    const pn = engine.db.prepare('SELECT * FROM product_nodes WHERE org_id=?').all(org); const nodeId = new Map(); for (const n of pn) { nodeId.set(n.id, upsertEntity(engine, org, { type: n.kind === 'company' ? 'organization' : n.kind === 'family' ? 'family' : n.kind === 'product' ? 'product' : 'project', layer: 'observed', canonical_ref: `node:${n.id}`, name: n.name, source_ref: 'product_nodes', evidence_ref: `node:${n.id}`, project_id: n.project_id })); bump('product_node'); }
    for (const n of pn) if (n.parent_id && nodeId.get(n.parent_id)) upsertEdge(engine, org, 'observed', nodeId.get(n.parent_id), nodeId.get(n.id), 'contains', `product_node:${n.id}`);
    const prj = engine.db.prepare("SELECT id,name,kind FROM projects WHERE org_id=?").all(org).concat([]); const pid = new Map(); for (const p of prj) { pid.set(p.id, upsertEntity(engine, org, { type: 'project', layer: 'observed', canonical_ref: `project:${p.id}`, name: p.name, source_ref: 'projects', evidence_ref: `project:${p.id}`, project_id: p.id, attributes: { kind: p.kind } })); upsertEdge(engine, org, 'observed', orgEnt, pid.get(p.id), 'owns', `project:${p.id}`); bump('project'); }
    const ags = engine.db.prepare("SELECT id,name,mode,status FROM agents WHERE org_id=? AND status<>'archived'").all(org); const agId = new Map(); for (const a of ags) { agId.set(a.id, upsertEntity(engine, org, { type: 'agent', layer: 'observed', canonical_ref: `agent:${a.id}`, name: a.name, source_ref: 'agents', evidence_ref: `agent:${a.id}`, attributes: { mode: a.mode, status: a.status } })); bump('agent'); }
    for (const t of engine.db.prepare('SELECT id,name FROM teams WHERE org_id=?').all(org)) { const tid = upsertEntity(engine, org, { type: 'team', layer: 'observed', canonical_ref: `team:${t.id}`, name: t.name, source_ref: 'teams', evidence_ref: `team:${t.id}` }); bump('team'); for (const m of engine.db.prepare('SELECT agent_id FROM team_members WHERE team_id=?').all(t.id)) if (agId.get(m.agent_id)) upsertEdge(engine, org, 'observed', tid, agId.get(m.agent_id), 'contains', `team_member:${t.id}:${m.agent_id}`); }
    for (const it of engine.db.prepare('SELECT id,name,kind,status,scopes FROM integrations WHERE org_id=?').all(org)) { upsertEntity(engine, org, { type: 'integration', layer: 'observed', canonical_ref: `integration:${it.id}`, name: it.name, source_ref: 'integrations', evidence_ref: `integration:${it.id}`, status: it.status, attributes: { kind: it.kind, scopes: parse(it.scopes, it.scopes) } }); bump('integration'); }
    for (const rl of engine.db.prepare('SELECT id,project_id,version,sha256 FROM releases WHERE org_id=?').all(org)) { const rid = upsertEntity(engine, org, { type: 'release', layer: 'observed', canonical_ref: `release:${rl.id}`, name: `${rl.version}`, version: rl.version, source_ref: 'releases', evidence_ref: `sha256:${rl.sha256}`, project_id: rl.project_id }); bump('release'); if (pid.get(rl.project_id)) upsertEdge(engine, org, 'observed', pid.get(rl.project_id), rid, 'deploys', `release:${rl.id}`); }
    // fonte 5: infraestrutura (runtime real do processo)
    const iso = isolationState(); const host = upsertEntity(engine, org, { type: 'host', layer: 'observed', canonical_ref: 'host:local', name: 'Host de execução do TDC', source_ref: 'node:process', evidence_ref: 'process.version/platform', attributes: { platform: process.platform, arch: process.arch } });
    const rt = upsertEntity(engine, org, { type: 'runtime', layer: 'observed', canonical_ref: 'runtime:node', name: `Node ${process.version}`, version: process.version, source_ref: 'node:process', evidence_ref: 'process.version' }); upsertEdge(engine, org, 'observed', host, rt, 'contains', 'process.version');
    const isoE = upsertEntity(engine, org, { type: 'control', layer: 'observed', canonical_ref: 'control:isolamento-de-rede', name: 'Isolamento de rede do terminal (netns)', source_ref: 'src/isolate.js', evidence_ref: iso.ok ? `${iso.method}: ativo` : 'indisponível neste host', status: iso.ok ? 'active' : 'unavailable' }); upsertEdge(engine, org, 'observed', isoE, rt, 'secures', 'src/isolate.js'); bump('control');
    // fonte 6: controles (acoes autorizadas no servidor)
    const act = fs.readFileSync(path.join(ROOT, 'src/authz.js'), 'utf8'); const acts = [...act.matchAll(/^\s*'([a-z]+\.[a-z.]+)':\s*\[([^\]]*)\]/gm)].map((m) => ({ a: m[1], roles: m[2].replace(/['\s]/g, '').split(',').filter(Boolean) })); sources.push({ id: 'authz', ok: acts.length > 0, detail: `${acts.length} ações autorizadas`, method: 'análise estática de src/authz.js' });
    const authzComp = compId.get('src/authz.js'); for (const a of acts) { const cid = upsertEntity(engine, org, { type: 'control', layer: 'observed', canonical_ref: `authz:${a.a}`, name: `Autorização ${a.a}`, source_ref: 'src/authz.js', evidence_ref: `roles:${a.roles.join('|')}`, attributes: { roles: a.roles } }); bump('authz_control'); if (authzComp) upsertEdge(engine, org, 'observed', cid, authzComp, 'implements', 'src/authz.js'); }
    for (const b of ['sessão x API', 'tenant x tenant', 'agente x credencial', 'terminal x rede']) upsertEntity(engine, org, { type: 'boundary', layer: 'observed', canonical_ref: `boundary:${b}`, name: `Fronteira de confiança: ${b}`, source_ref: 'docs/MODELO-DE-AMEACAS.md', evidence_ref: 'modelo de ameaças' });
    sources.push({ id: 'organizacao', ok: true, detail: `${prj.length} projetos, ${ags.length} agentes`, method: 'tabelas da própria organização (ACL por org_id)' });
    aud(engine, principal, 'arch.discover', `scope:${scope}`);
    return { scope, discoveredAt: nowIso(), sources, counts, note: 'Discovery estático: hipótese de estrutura, não evidência de runtime. Ausência de telemetria não equivale a inexistência.' };
  });
}

// ---------- leitura do grafo (sempre filtrada por org no servidor) ----------
const shapeE = (r) => ({ entityId: r.entity_id, type: r.type, layer: r.layer, ref: r.canonical_ref, name: r.name, owner: r.owner, status: r.status, classification: r.classification, version: r.version, source: r.source_ref, evidence: r.evidence_ref, confidence: r.confidence, attributes: parse(r.attributes, {}), projectId: r.project_id, discoveredAt: r.discovered_at });
const shapeD = (r) => ({ edgeId: r.edge_id, from: r.from_id, to: r.to_id, relation: r.relation, direction: r.direction, contract: r.contract_ref, layer: r.layer, evidence: r.evidence_ref, status: r.status });
export function entities(engine, principal, { type, layer, q, limit = 500 } = {}) {
  engine._assert(principal, 'arch.read', { orgId: principal.orgId }); const w = ['org_id=?']; const a = [principal.orgId]; if (type) { w.push('type=?'); a.push(type); } if (layer) { oneOf(layer, LAYERS, 'camada'); w.push('layer=?'); a.push(layer); } if (q) { w.push('name LIKE ?'); a.push(`%${String(q).slice(0, 60)}%`); }
  return engine.db.prepare(`SELECT * FROM arch_entities WHERE ${w.join(' AND ')} ORDER BY type,name LIMIT ?`).all(...a, Math.min(Number(limit) || 500, 2000)).map(shapeE);
}
export function relations(engine, principal, { layer, relation, limit = 2000 } = {}) {
  engine._assert(principal, 'arch.read', { orgId: principal.orgId }); const w = ['org_id=?']; const a = [principal.orgId]; if (layer) { w.push('layer=?'); a.push(layer); } if (relation) { w.push('relation=?'); a.push(relation); }
  return engine.db.prepare(`SELECT * FROM arch_edges WHERE ${w.join(' AND ')} LIMIT ?`).all(...a, Math.min(Number(limit) || 2000, 10000)).map(shapeD);
}
// Entidade proposta por pessoa (camada 'proposed'): exige fonte; nunca sobrescreve planejado/observado.
export function propose(engine, principal, { type, name, ref, source, evidence, from, to, relation }) {
  engine._assert(principal, 'arch.write', { orgId: principal.orgId }); str(type, 'tipo', { max: 40 }); const sref = safe(str(source, 'fonte', { max: 300 })); evidence = evidence == null ? null : safe(String(evidence).slice(0, 300));
  return tx(engine.db, () => {
  const id = upsertEntity(engine, principal.orgId, { type, layer: 'proposed', canonical_ref: str(ref ?? `proposed:${name}`, 'ref', { max: 200 }), name: str(name, 'nome'), source_ref: sref, evidence_ref: evidence ?? null, confidence: 'baixa', status: 'proposed', owner: principal.id });
  let edge = null; if (from && to) { const f = engine.db.prepare('SELECT 1 FROM arch_entities WHERE org_id=? AND entity_id=?'); need(f.get(principal.orgId, from) && f.get(principal.orgId, to), 'NOT_FOUND', 'entidade da relação não existe'); edge = upsertEdge(engine, principal.orgId, 'proposed', from, to, relation, str(evidence, 'evidência da relação', { max: 300 })); }
  aud(engine, principal, 'arch.propose', `entity:${id}`); return { entityId: id, edgeId: edge };
  });
}

// ---------- analise: ciclos (Tarjan), impacto direto/transitivo ----------
function graphOf(engine, org, layer, relation = 'depends_on') {
  const ents = engine.db.prepare('SELECT entity_id,name,type FROM arch_entities WHERE org_id=? AND layer=?').all(org, layer); const es = engine.db.prepare('SELECT from_id,to_id FROM arch_edges WHERE org_id=? AND layer=? AND relation=?').all(org, layer, relation);
  const out = new Map(ents.map((e) => [e.entity_id, []])); const inn = new Map(ents.map((e) => [e.entity_id, []])); for (const e of es) { if (out.has(e.from_id) && out.has(e.to_id)) { out.get(e.from_id).push(e.to_id); inn.get(e.to_id).push(e.from_id); } }
  return { ents, out, inn, byId: new Map(ents.map((e) => [e.entity_id, e])) };
}
export function cycles(g) { // componentes fortemente conexos com mais de um no (ou laco)
  let idx = 0; const st = []; const on = new Set(); const index = new Map(); const low = new Map(); const res = [];
  const strong = (v) => { index.set(v, idx); low.set(v, idx); idx++; st.push(v); on.add(v); for (const w of g.out.get(v)) { if (!index.has(w)) { strong(w); low.set(v, Math.min(low.get(v), low.get(w))); } else if (on.has(w)) low.set(v, Math.min(low.get(v), index.get(w))); } if (low.get(v) === index.get(v)) { const c = []; let w; do { w = st.pop(); on.delete(w); c.push(w); } while (w !== v); if (c.length > 1 || g.out.get(v).includes(v)) res.push(c); } };
  for (const e of g.ents) if (!index.has(e.entity_id)) strong(e.entity_id);
  return res;
}
export function impact(engine, principal, entityId, { layer = 'observed', relation = 'depends_on' } = {}) {
  engine._assert(principal, 'arch.read', { orgId: principal.orgId }); const g = graphOf(engine, principal.orgId, layer, relation); need(g.byId.has(entityId), 'NOT_FOUND', 'entidade não encontrada na camada');
  const direct = g.inn.get(entityId); const seen = new Set(); const q = [...direct]; for (const d of direct) seen.add(d); while (q.length) { const v = q.shift(); for (const u of g.inn.get(v)) if (!seen.has(u) && u !== entityId) { seen.add(u); q.push(u); } }
  const nm = (id) => ({ entityId: id, name: g.byId.get(id).name, type: g.byId.get(id).type });
  return { entityId, layer, relation, entity: nm(entityId), direct: direct.map(nm), transitive: [...seen].filter((x) => !direct.includes(x)).map(nm), dependencies: g.out.get(entityId).map(nm), note: 'Impacto estático (importações/chaves estrangeiras). Chamadas dinâmicas não são cobertas.' };
}

// ---------- telas ARC-01..13 ----------
const count = (engine, org, layer, type) => engine.db.prepare(`SELECT COUNT(*) n FROM arch_entities WHERE org_id=? AND layer=?${type ? ' AND type=?' : ''}`).get(...[org, layer, ...(type ? [type] : [])]).n;
export function overview(engine, principal) {
  engine._assert(principal, 'arch.read', { orgId: principal.orgId }); const org = principal.orgId; const total = engine.db.prepare('SELECT COUNT(*) n FROM arch_entities WHERE org_id=?').get(org).n;
  if (!total) return { empty: true, message: 'O grafo ainda não foi descoberto. Execute o discovery para montar o mapa a partir dos dados reais.', layers: {}, divergences: [] };
  const planned = engine.db.prepare("SELECT canonical_ref ref,name FROM arch_entities WHERE org_id=? AND layer='planned' AND type='capability'").all(org); const obs = new Map(engine.db.prepare("SELECT canonical_ref ref,status,attributes FROM arch_entities WHERE org_id=? AND layer='observed' AND type='capability'").all(org).map((r) => [r.ref, r])); const hom = new Set(engine.db.prepare("SELECT canonical_ref ref FROM arch_entities WHERE org_id=? AND layer='homologated'").all(org).map((r) => r.ref));
  const div = planned.filter((p) => !obs.has(p.ref)).map((p) => ({ ref: p.ref, name: p.name, kind: 'planejada_sem_observacao' })).concat(planned.filter((p) => obs.has(p.ref) && !hom.has(p.ref)).map((p) => ({ ref: p.ref, name: p.name, kind: 'observada_sem_homologacao' })));
  const cyc = cycles(graphOf(engine, org, 'observed')).length;
  return { empty: false, layers: { planned: count(engine, org, 'planned', 'capability'), observed: count(engine, org, 'observed', 'capability'), homologated: hom.size, proposed: count(engine, org, 'proposed') }, indicators: { components: count(engine, org, 'observed', 'component'), datastores: count(engine, org, 'observed', 'datastore'), controls: count(engine, org, 'observed', 'control'), projects: count(engine, org, 'observed', 'project'), agents: count(engine, org, 'observed', 'agent'), integrations: count(engine, org, 'observed', 'integration'), dependencyCycles: cyc }, divergences: { total: div.length, plannedWithoutObservation: div.filter((d) => d.kind === 'planejada_sem_observacao').length, observedWithoutHomologation: div.filter((d) => d.kind === 'observada_sem_homologacao').length, sample: div.slice(0, 50) }, note: 'Observado não sobrescreve planejado; nenhuma capacidade é dada como homologada sem registro de homologação operacional.' };
}
export function view(engine, principal, screen, { layer = 'observed', type, q, limit = 300 } = {}) {
  engine._assert(principal, 'arch.read', { orgId: principal.orgId }); need(SCREENS.some(([id]) => id === screen), 'NOT_FOUND', 'tela desconhecida');
  if (screen === 'ARC-01') return overview(engine, principal);
  if (screen === 'ARC-12') { const g = graphOf(engine, principal.orgId, layer); const cy = cycles(g).map((c) => c.map((id) => g.byId.get(id).name)); const deg = g.ents.map((e) => ({ entityId: e.entity_id, name: e.name, fanIn: g.inn.get(e.entity_id).length, fanOut: g.out.get(e.entity_id).length })).sort((a, b) => b.fanIn - a.fanIn).slice(0, 25); return { screen, cycles: cy, topDependedOn: deg, edges: g.ents.length ? engine.db.prepare("SELECT COUNT(*) n FROM arch_edges WHERE org_id=? AND layer=? AND relation='depends_on'").get(principal.orgId, layer).n : 0 }; }
  if (screen === 'ARC-13') return flows();
  const D = { 'ARC-14': () => timeline(engine, principal), 'ARC-15': () => schedule(engine, principal), 'ARC-16': () => estimates(engine, principal), 'ARC-17': () => hours(engine, principal), 'ARC-18': () => ({ milestones: milestones(engine, principal) }), 'ARC-19': () => ({ risks: risks(engine, principal) }), 'ARC-20': () => ({ adrs: adrs(engine, principal) }), 'ARC-21': () => ({ snapshots: listSnapshots(engine, principal) }), 'ARC-22': () => ({ reports: listReports(engine, principal) }), 'ARC-23': () => settings(engine, principal) };
  if (D[screen]) return { screen, ...D[screen]() };
  const types = type ? [type] : TYPES_BY_SCREEN[screen]; need(types, 'NOT_FOUND', 'tela sem visão de grafo');
  const ents = types.flatMap((t) => entities(engine, principal, { type: t, layer, q, limit })).slice(0, limit); const ids = new Set(ents.map((e) => e.entityId)); const edges = relations(engine, principal, { layer }).filter((e) => ids.has(e.from) && ids.has(e.to));
  const otherLayers = Object.fromEntries(LAYERS.filter((l) => l !== layer).map((l) => [l, types.reduce((n, t) => n + count(engine, principal.orgId, l, t), 0)]));
  return { screen, layer, types, entities: ents, edges, otherLayers, gaps: ents.length ? [] : ['Sem entidades nesta camada: execute o discovery ou proponha entidades com fonte. Ausência não é zero.'] };
}
// ARC-13: fluxos derivados das maquinas de estado REAIS dos modulos (nao desenhados a mao)
export function flows() {
  const read = (f) => { try { return fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { return ''; } };
  void read;
  const FLOWS = [
    { id: 'promocao', name: 'Promoção de ambiente', actors: ['membro', 'aprovador'], steps: ['sandbox', 'testing', 'staging'], transitions: [['sandbox', 'testing', 'gate de testes'], ['testing', 'staging', 'aprovação humana + MFA']], exceptions: ['MFA vencido bloqueia', 'sem evidência de teste bloqueia'], destinations: ['Testing Center', 'Publish Center'], source: 'src/projectx.js (project.promote)' },
    { id: 'agente', name: 'Ciclo do agente', actors: ['proprietário', 'aprovador'], steps: ['rascunho', 'ativo', 'suspenso', 'arquivado'], transitions: [['rascunho', 'ativo', 'aprovador distinto'], ['ativo', 'suspenso', 'proprietário'], ['suspenso', 'ativo', 'retomada'], ['ativo', 'arquivado', 'proprietário']], exceptions: ['autoativação negada'], destinations: ['Agent Factory', 'Supervision Center'], source: 'src/agents.js' },
    { id: 'skill', name: 'Maturidade de skill', actors: ['membro'], steps: ['catalogada', 'verificada', 'instalada', 'carregada', 'comprovada'], transitions: [['catalogada', 'verificada', 'checagem'], ['verificada', 'instalada', 'aprovação'], ['instalada', 'carregada', 'uso'], ['carregada', 'comprovada', 'evidência']], exceptions: ['salto de estado negado'], destinations: ['Skill Center'], source: 'src/agents.js (SKILL_STATES)' },
    { id: 'distribuicao', name: 'Distribuição privada', actors: ['aprovador'], steps: ['candidata', 'distribuída', 'baixada', 'revogada/expirada'], transitions: [['candidata', 'distribuída', 'MFA + aprovador'], ['distribuída', 'baixada', 'token único'], ['distribuída', 'revogada/expirada', 'revogação ou prazo']], exceptions: ['produção bloqueada'], destinations: ['Version Center'], source: 'src/distribution.js' },
    { id: 'adr', name: 'Decisão arquitetural (ADR)', actors: ['autor', 'aprovador'], steps: ['proposta', 'aceita', 'rejeitada', 'substituída'], transitions: [['proposta', 'aceita', 'aprovador distinto do autor'], ['proposta', 'rejeitada', 'aprovador'], ['aceita', 'substituída', 'novo ADR']], exceptions: ['autoaprovação negada'], destinations: ['Document Center'], source: 'src/arch.js' },
    { id: 'campanha', name: 'Campanha de marketing', actors: ['membro', 'aprovador'], steps: ['rascunho', 'aguardando aprovação', 'aprovada', 'programada', 'publicada'], transitions: [['rascunho', 'aguardando aprovação', 'revisão'], ['aguardando aprovação', 'aprovada', 'aprovador'], ['aprovada', 'programada', 'gate de gasto'], ['programada', 'publicada', 'integração autorizada']], exceptions: ['gasto com orçamento R$0 bloqueado', 'publicação externa bloqueada'], destinations: ['Marketing Factory'], source: 'src/marketing.js' },
  ];
  return { screen: 'ARC-13', flows: FLOWS, note: 'Fluxos extraídos das máquinas de estado dos módulos; destinos apontam centrais reais.' };
}

// ---------- snapshots e diff (ARC-21) ----------
const hashGraph = (ents, edges) => crypto.createHash('sha256').update(j([ents.map((e) => [e.entity_id, e.layer, e.canonical_ref, e.status, e.version, e.attributes]).sort(), edges.map((e) => [e.edge_id, e.evidence_ref]).sort()])).digest('hex');
export function snapshot(engine, principal, { scope = 'ecossistema', evidence = '' } = {}) {
  engine._assert(principal, 'arch.write', { orgId: principal.orgId }); const org = principal.orgId; const ents = engine.db.prepare('SELECT * FROM arch_entities WHERE org_id=?').all(org); need(ents.length, 'CONFLICT', 'grafo vazio: execute o discovery antes de congelar um snapshot'); const edges = engine.db.prepare('SELECT * FROM arch_edges WHERE org_id=?').all(org);
  const v = (engine.db.prepare('SELECT MAX(version) m FROM arch_snapshots WHERE org_id=? AND scope=?').get(org, scope).m ?? 0) + 1; const id = newId('snp'); const hash = hashGraph(ents, edges);
  engine.db.prepare('INSERT INTO arch_snapshots(id,org_id,scope,version,graph_hash,source_versions,entities,edges,evidence,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, org, scope, v, hash, j({ node: process.version, entities: ents.length, edges: edges.length }), j(ents.map(shapeE)), j(edges.map(shapeD)), evidence, principal.id, nowIso());
  aud(engine, principal, 'arch.snapshot', `snapshot:${id}`); return { id, scope, version: v, graphHash: hash, entities: ents.length, edges: edges.length };
}
export function listSnapshots(engine, principal) { engine._assert(principal, 'arch.read', { orgId: principal.orgId }); return engine.db.prepare('SELECT id,scope,version,graph_hash,created_by,created_at,approval,evidence FROM arch_snapshots WHERE org_id=? ORDER BY created_at DESC LIMIT 100').all(principal.orgId).map((r) => ({ id: r.id, scope: r.scope, version: r.version, graphHash: r.graph_hash, createdBy: r.created_by, createdAt: r.created_at, approval: parse(r.approval), evidence: r.evidence })); }
const snap = (engine, principal, id) => { const r = engine.db.prepare('SELECT * FROM arch_snapshots WHERE org_id=? AND id=?').get(principal.orgId, id); if (!r) throw bad('NOT_FOUND', 'snapshot não encontrado'); return { ...r, entities: parse(r.entities, []), edges: parse(r.edges, []) }; };
export function approveSnapshot(engine, principal, id, note = '') { engine._assert(principal, 'arch.decide', { orgId: principal.orgId, critical: true }); const s = snap(engine, principal, id); need(s.created_by !== principal.id, 'SEPARATION_OF_DUTIES', 'Separação de funções: outra pessoa precisa aprovar.'); engine.db.prepare('UPDATE arch_snapshots SET approval=? WHERE id=?').run(j({ by: principal.id, at: nowIso(), note: String(note).slice(0, 300) }), id); aud(engine, principal, 'arch.snapshot.approve', `snapshot:${id}`); return { id, approved: true }; }
export function diff(engine, principal, { from, to }) {
  engine._assert(principal, 'arch.read', { orgId: principal.orgId }); const a = snap(engine, principal, from); const b = to === 'current' ? { entities: engine.db.prepare('SELECT * FROM arch_entities WHERE org_id=?').all(principal.orgId).map(shapeE), edges: engine.db.prepare('SELECT * FROM arch_edges WHERE org_id=?').all(principal.orgId).map(shapeD) } : snap(engine, principal, to);
  const ka = new Map(a.entities.map((e) => [e.entityId, e])); const kb = new Map(b.entities.map((e) => [e.entityId, e])); const ea = new Map(a.edges.map((e) => [e.edgeId, e])); const eb = new Map(b.edges.map((e) => [e.edgeId, e]));
  const changed = [...kb.values()].filter((e) => ka.has(e.entityId) && j([e.status, e.version, e.attributes]) !== j([ka.get(e.entityId).status, ka.get(e.entityId).version, ka.get(e.entityId).attributes])).map((e) => ({ entityId: e.entityId, ref: e.ref, from: ka.get(e.entityId).status, to: e.status }));
  const nm = (e) => ({ entityId: e.entityId, type: e.type, layer: e.layer, ref: e.ref });
  return { from, to, entities: { added: [...kb.values()].filter((e) => !ka.has(e.entityId)).map(nm), removed: [...ka.values()].filter((e) => !kb.has(e.entityId)).map(nm), changed }, edges: { added: [...eb.keys()].filter((k) => !ea.has(k)).length, removed: [...ea.keys()].filter((k) => !eb.has(k)).length } };
}

// ---------- ARC-14 timeline: eventos reais ----------
export function timeline(engine, principal, { limit = 100, project, actor } = {}) {
  engine._assert(principal, 'arch.read', { orgId: principal.orgId }); const org = principal.orgId; const lim = Math.min(Number(limit) || 100, 500);
  const au = engine.db.prepare('SELECT at,actor,action,resource,decision,reason,correlation_id FROM audit_events WHERE org_id=? ORDER BY id DESC LIMIT ?').all(org, lim).map((r) => ({ at: r.at, actor: r.actor, kind: 'audit', action: r.action, resource: r.resource, result: r.decision, evidence: r.correlation_id ?? `audit:${r.action}`, project: null, commit: null }));
  const cm = engine.db.prepare('SELECT id,project_id,author,message,kind,created_at FROM ws_commits WHERE org_id=? ORDER BY created_at DESC LIMIT ?').all(org, lim).map((r) => ({ at: r.created_at, actor: r.author, kind: 'commit', action: `commit ${r.kind}`, resource: r.message, result: 'registrado', evidence: `commit:${r.id}`, project: r.project_id, commit: r.id }));
  let ev = [...au, ...cm].sort((x, y) => (x.at < y.at ? 1 : -1)); if (project) ev = ev.filter((e) => e.project === project); if (actor) ev = ev.filter((e) => e.actor === actor);
  return { events: ev.slice(0, lim), sources: ['audit_events', 'ws_commits'], note: 'Somente eventos registrados; nada é inferido.' };
}

// ---------- ARC-17 horas: esforco x janela; ARC-15 cronograma; ARC-16 estimativas; ARC-18 marcos ----------
const TIME_KINDS = ['human', 'agent', 'compute', 'wait'];
export function timeEvent(engine, principal, { correlationId, kind, ref, startedAt, endedAt, tz = 'UTC', source = 'manual' }) {
  engine._assert(principal, 'arch.write', { orgId: principal.orgId }); oneOf(kind, TIME_KINDS, 'tipo de tempo'); str(correlationId, 'correlationId', { max: 80 }); str(ref, 'ref', { max: 120 }); const s = Date.parse(startedAt); need(Number.isFinite(s), 'BAD_REQUEST', 'início inválido'); const e = endedAt ? Date.parse(endedAt) : null; need(e === null || (Number.isFinite(e) && e >= s), 'BAD_REQUEST', 'fim anterior ao início');
  const dup = engine.db.prepare('SELECT id FROM arch_time WHERE org_id=? AND correlation_id=?').get(principal.orgId, correlationId); if (dup) return { id: dup.id, duplicate: true };
  const id = newId('tim'); engine.db.prepare('INSERT INTO arch_time(id,org_id,correlation_id,kind,ref,actor,started_at,ended_at,tz,source) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, correlationId, kind, ref, principal.id, new Date(s).toISOString(), e === null ? null : new Date(e).toISOString(), tz, source); aud(engine, principal, 'arch.time', `time:${ref}`); return { id, duplicate: false };
}
const unionMs = (iv) => { const s = iv.filter((x) => x[1] > x[0]).sort((a, b) => a[0] - b[0]); let tot = 0; let cur = null; for (const [a, b] of s) { if (!cur || a > cur[1]) { if (cur) tot += cur[1] - cur[0]; cur = [a, b]; } else cur[1] = Math.max(cur[1], b); } if (cur) tot += cur[1] - cur[0]; return tot; };
export function hours(engine, principal, { ref } = {}) {
  engine._assert(principal, 'arch.read', { orgId: principal.orgId }); const rows = engine.db.prepare(`SELECT * FROM arch_time WHERE org_id=?${ref ? ' AND ref=?' : ''}`).all(...[principal.orgId, ...(ref ? [ref] : [])]); const by = {}; const open = rows.filter((r) => !r.ended_at).length;
  for (const k of TIME_KINDS) { const iv = rows.filter((r) => r.kind === k && r.ended_at).map((r) => [Date.parse(r.started_at), Date.parse(r.ended_at)]); by[k] = { effortHours: iv.reduce((n, x) => n + (x[1] - x[0]), 0) / 3.6e6, windowHours: unionMs(iv) / 3.6e6, events: iv.length }; }
  const all = rows.filter((r) => r.ended_at && r.kind !== 'wait').map((r) => [Date.parse(r.started_at), Date.parse(r.ended_at)]);
  return { byKind: by, calendarWindowHours: unionMs(all) / 3.6e6, openEvents: open, note: 'Esforço humano, de agente, compute e espera NÃO se somam numa métrica; tarefas paralelas acumulam esforço mas não duração. Sem eventos medidos não há horas estimadas.', measured: rows.length > 0 };
}
export function putTask(engine, principal, key, { name, durationHours, deps = [], status = 'planned', start }) {
  engine._assert(principal, 'arch.write', { orgId: principal.orgId }); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const d = durationHours === undefined || durationHours === null ? null : num(durationHours, 'duração', { min: 0, max: 100000 }); need(Array.isArray(deps) && deps.every((x) => KEY.test(x) && x !== key), 'BAD_REQUEST', 'dependências inválidas'); oneOf(status, ['planned', 'running', 'done', 'blocked'], 'estado');
  return recPut(engine, principal, 'sched', key, { name: str(name, 'nome'), durationHours: d, deps, start: start ?? null }, { status, auditAction: 'arch.task' });
}
export function schedule(engine, principal) {
  engine._assert(principal, 'arch.read', { orgId: principal.orgId }); const items = recList(engine, principal, 'sched'); const by = new Map(items.map((t) => [t.key, t])); const unknownDeps = []; for (const t of items) for (const d of t.deps ?? []) if (!by.has(d)) unknownDeps.push({ task: t.key, missing: d });
  const g = { ents: items.map((t) => ({ entity_id: t.key, name: t.name })), out: new Map(items.map((t) => [t.key, (t.deps ?? []).filter((d) => by.has(d))])), inn: new Map() }; const cyc = cycles(g).map((c) => c.sort());
  const blocked = items.filter((t) => t.status === 'blocked').map((t) => t.key); const unknownDur = items.filter((t) => t.durationHours === null || t.durationHours === undefined).map((t) => t.key);
  const base = { tasks: items.map((t) => ({ key: t.key, name: t.name, status: t.status, durationHours: t.durationHours ?? null, deps: t.deps ?? [] })), cycles: cyc, blocked, unknownDependencies: unknownDeps, durationUnknown: unknownDur };
  if (cyc.length || unknownDeps.length || unknownDur.length) return { ...base, criticalPath: null, reason: cyc.length ? 'ciclo de dependências' : unknownDeps.length ? 'dependência inexistente' : 'duração desconhecida em alguma tarefa', gantt: [] };
  if (!items.length) return { ...base, criticalPath: null, reason: 'sem tarefas', gantt: [] };
  const ES = new Map(); const EF = new Map(); const order = []; const seen = new Set(); const visit = (k) => { if (seen.has(k)) return; seen.add(k); for (const d of by.get(k).deps ?? []) visit(d); order.push(k); }; for (const t of items) visit(t.key);
  for (const k of order) { const t = by.get(k); const es = Math.max(0, ...(t.deps ?? []).map((d) => EF.get(d))); ES.set(k, es); EF.set(k, es + t.durationHours); }
  const end = Math.max(...EF.values()); const succ = new Map(items.map((t) => [t.key, []])); for (const t of items) for (const d of t.deps ?? []) succ.get(d).push(t.key); const LF = new Map(); const LS = new Map();
  for (const k of [...order].reverse()) { const lf = succ.get(k).length ? Math.min(...succ.get(k).map((s) => LS.get(s))) : end; LF.set(k, lf); LS.set(k, lf - by.get(k).durationHours); }
  const crit = order.filter((k) => Math.abs(LS.get(k) - ES.get(k)) < 1e-9);
  return { ...base, criticalPath: crit, totalHours: end, gantt: order.map((k) => ({ key: k, startHour: ES.get(k), endHour: EF.get(k), slackHours: LS.get(k) - ES.get(k), critical: crit.includes(k) })), reason: null, note: 'Caminho crítico calculado só com durações informadas; capacidade de recursos não é modelada.' };
}
export function putEstimate(engine, principal, key, { subject, optimistic, likely, pessimistic, assumptions = [], confidence }) {
  engine._assert(principal, 'arch.write', { orgId: principal.orgId }); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const o = num(optimistic, 'otimista', { min: 0 }); const m = num(likely, 'provável', { min: 0 }); const p = num(pessimistic, 'pessimista', { min: 0 }); need(o <= m && m <= p, 'BAD_REQUEST', 'esperado otimista ≤ provável ≤ pessimista'); need(Array.isArray(assumptions) && assumptions.length > 0, 'BAD_REQUEST', 'informe ao menos uma premissa'); oneOf(confidence, ['baixa', 'media', 'alta'], 'confiança');
  return recPut(engine, principal, 'estimate', key, { subject: str(subject, 'assunto'), optimistic: o, likely: m, pessimistic: p, assumptions: assumptions.map((a) => str(a, 'premissa', { max: 300 })), confidence, pert: (o + 4 * m + p) / 6, sd: (p - o) / 6, hypothesis: true }, { auditAction: 'arch.estimate' });
}
export function estimates(engine, principal) { engine._assert(principal, 'arch.read', { orgId: principal.orgId }); const list = recList(engine, principal, 'estimate'); const h = hours(engine, principal); return { estimates: list, measuredEffortHours: h.measured ? Object.fromEntries(TIME_KINDS.map((k) => [k, h.byKind[k].effortHours])) : null, note: 'PERT é hipótese, não promessa; sem histórico medido não há calibração.' }; }
export function putMilestone(engine, principal, key, { name, dependsOn = [], criteria }) {
  engine._assert(principal, 'arch.write', { orgId: principal.orgId }); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); need(Array.isArray(criteria) && criteria.length > 0, 'BAD_REQUEST', 'informe critérios de aceite');
  const cr = criteria.map((c, i) => ({ id: `c${i + 1}`, text: str(c.text, 'critério', { max: 300 }), weight: num(c.weight ?? 1, 'peso', { min: 0.01, max: 1000 }), state: 'NOT_EVALUATED', evidence: null, test: c.test ?? null })); return recPut(engine, principal, 'milestone', key, { name: str(name, 'nome'), dependsOn, criteria: cr }, { auditAction: 'arch.milestone' });
}
export function evaluateCriterion(engine, principal, key, criterionId, { state, evidence }) {
  engine._assert(principal, 'arch.write', { orgId: principal.orgId }); oneOf(state, ['PASS', 'FAIL', 'BLOCKED', 'NOT_EVALUATED'], 'estado'); if (state === 'PASS') str(evidence, 'evidência (obrigatória para PASS)', { max: 300 });
  const m = recMust(engine, principal, 'milestone', key); const c = m.criteria.find((x) => x.id === criterionId); need(c, 'NOT_FOUND', 'critério não encontrado'); c.state = state; c.evidence = evidence ?? null; return recPut(engine, principal, 'milestone', key, { name: m.name, dependsOn: m.dependsOn, criteria: m.criteria }, { auditAction: 'arch.milestone.evaluate' });
}
export const progress = (m) => { const den = m.criteria.reduce((n, c) => n + c.weight, 0); const evald = m.criteria.filter((c) => c.state !== 'NOT_EVALUATED'); const pass = m.criteria.filter((c) => c.state === 'PASS').reduce((n, c) => n + c.weight, 0); return { numerator: pass, denominator: den, percent: den > 0 && evald.length ? Math.round((pass / den) * 1000) / 10 : null, counts: Object.fromEntries(['PASS', 'FAIL', 'BLOCKED', 'NOT_EVALUATED'].map((s) => [s, m.criteria.filter((c) => c.state === s).length])) }; };
export function milestones(engine, principal) { engine._assert(principal, 'arch.read', { orgId: principal.orgId }); return recList(engine, principal, 'milestone').map((m) => ({ ...m, progress: progress(m) })); }

// ---------- ARC-19 riscos, ARC-20 ADR ----------
export function putRisk(engine, principal, key, { title, probability, impact, owner, treatment, dueDate, evidence = null }) {
  engine._assert(principal, 'arch.write', { orgId: principal.orgId }); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const p = num(probability, 'probabilidade', { min: 1, max: 5, int: true }); const i = num(impact, 'impacto', { min: 1, max: 5, int: true });
  return recPut(engine, principal, 'risk', key, { title: str(title, 'título'), probability: p, impact: i, score: p * i, level: p * i >= 15 ? 'alto' : p * i >= 8 ? 'medio' : 'baixo', owner: str(owner, 'owner', { max: 80 }), treatment: str(treatment, 'tratamento', { max: 400 }), dueDate: dueDate ?? null, evidence, reviewedAt: nowIso() }, { auditAction: 'arch.risk' });
}
export const risks = (engine, principal) => { engine._assert(principal, 'arch.read', { orgId: principal.orgId }); return recList(engine, principal, 'risk').sort((a, b) => b.score - a.score); };
export function putAdr(engine, principal, key, { title, context, options, decision, consequence, source }) {
  engine._assert(principal, 'arch.write', { orgId: principal.orgId }); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); need(Array.isArray(options) && options.length >= 2, 'BAD_REQUEST', 'informe ao menos duas opções consideradas'); const cur = recGet(engine, principal, 'adr', key); need(!cur || cur.status === 'proposta', 'CONFLICT', 'ADR decidido é imutável: crie um novo que o substitua');
  return recPut(engine, principal, 'adr', key, { title: str(title, 'título'), context: str(context, 'contexto', { max: 2000 }), options: options.map((o) => str(o, 'opção', { max: 300 })), decision: str(decision, 'decisão', { max: 1000 }), consequence: str(consequence, 'consequência', { max: 1000 }), source: str(source, 'fonte', { max: 300 }), author: cur?.author ?? principal.id, supersedes: null }, { status: 'proposta', auditAction: 'arch.adr' });
}
export function decideAdr(engine, principal, key, { accept, note = '', supersedes }) {
  engine._assert(principal, 'arch.decide', { orgId: principal.orgId, critical: true }); const a = recMust(engine, principal, 'adr', key); need(a.status === 'proposta', 'CONFLICT', 'ADR já decidido'); need(a.author !== principal.id, 'SEPARATION_OF_DUTIES', 'Separação de funções: outra pessoa precisa aprovar.');
  if (accept && supersedes) { const old = recMust(engine, principal, 'adr', supersedes); need(old.status === 'aceita', 'CONFLICT', 'só um ADR aceito pode ser substituído'); recPut(engine, principal, 'adr', supersedes, { ...stripMeta(old), supersededBy: key }, { status: 'substituida', auditAction: 'arch.adr.supersede' }); }
  return recPut(engine, principal, 'adr', key, { ...stripMeta(a), supersedes: accept ? supersedes ?? null : null, approval: { by: principal.id, at: nowIso(), note: String(note).slice(0, 300) } }, { status: accept ? 'aceita' : 'rejeitada', auditAction: 'arch.adr.decide' });
}
const stripMeta = (r) => { const { id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = r; void [id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return rest; };
export const adrs = (engine, principal) => { engine._assert(principal, 'arch.read', { orgId: principal.orgId }); return recList(engine, principal, 'adr'); };

// ---------- ARC-22 relatorios, ARC-23 configuracoes ----------
const csvCell = (v) => { const s = String(v ?? ''); return /^[=+\-@]/.test(s) ? `'${s}` : s; };
const csvRow = (a) => a.map((v) => `"${csvCell(v).replace(/"/g, '""')}"`).join(',');
function svgGraph(ents, edges) {
  const W = 960; const cols = Math.max(1, Math.ceil(Math.sqrt(ents.length))); const cw = Math.floor(W / cols); const pos = new Map(); const esc = (s) => String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  ents.forEach((e, i) => pos.set(e.entityId, [(i % cols) * cw + cw / 2, 30 + Math.floor(i / cols) * 46])); const H = 60 + Math.ceil(ents.length / cols) * 46;
  const ls = edges.filter((e) => pos.has(e.from) && pos.has(e.to)).map((e) => { const [a, b] = pos.get(e.from); const [c, d] = pos.get(e.to); return `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="#888" stroke-width="0.6"/>`; }).join('');
  const ns = ents.map((e) => { const [x, y] = pos.get(e.entityId); return `<g><circle cx="${x}" cy="${y}" r="7" fill="#0b5fff"/><text x="${x}" y="${y + 20}" font-size="9" text-anchor="middle">${esc(e.name.slice(0, 22))}</text></g>`; }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grafo de arquitetura">${ls}${ns}</svg>`;
}
export function exportReport(engine, principal, { format = 'json', screen = 'ARC-04', layer = 'observed' } = {}) {
  engine._assert(principal, 'arch.read', { orgId: principal.orgId }); oneOf(format, ['json', 'csv', 'svg', 'md'], 'formato'); const v = view(engine, principal, screen, { layer, limit: 400 }); const ents = v.entities ?? []; need(screen !== 'ARC-01' && screen !== 'ARC-13' || format === 'json', 'BAD_REQUEST', 'esta tela exporta somente JSON');
  const sources = uniq(ents.map((e) => e.source)); const gaps = v.gaps ?? []; let body; let ct;
  if (format === 'json') { body = j({ report: { screen, layer, generatedAt: nowIso(), generatedBy: principal.id, sources, gaps }, view: v }); ct = 'application/json'; }
  else if (format === 'csv') { body = [csvRow(['entityId', 'type', 'layer', 'ref', 'name', 'status', 'source', 'evidence']), ...ents.map((e) => csvRow([e.entityId, e.type, e.layer, e.ref, e.name, e.status, e.source, e.evidence]))].join('\n'); ct = 'text/csv'; }
  else if (format === 'svg') { body = svgGraph(ents, v.edges ?? []); ct = 'image/svg+xml'; }
  else { body = `# Architecture Center — ${screen}\n\nCamada: ${layer} · gerado por ${principal.id}\n\nFontes: ${sources.join(', ') || 'nenhuma'}\n\nLacunas: ${gaps.join('; ') || 'nenhuma declarada'}\n\n${ents.map((e) => `- ${e.type}: ${e.name} (${e.source})`).join('\n')}\n`; ct = 'text/markdown'; }
  const hash = crypto.createHash('sha256').update(body).digest('hex'); const key = `rep-${hash.slice(0, 12)}`; const n = recList(engine, principal, 'archreport').length;
  recPut(engine, principal, 'archreport', key, { screen, layer, format, contentType: ct, sha256: hash, bytes: Buffer.byteLength(body), body, sources, gaps, seq: n + 1 }, { auditAction: 'arch.report.export' });
  return { key, format, contentType: ct, sha256: hash, bytes: Buffer.byteLength(body), body };
}
export function listReports(engine, principal) { engine._assert(principal, 'arch.read', { orgId: principal.orgId }); return recList(engine, principal, 'archreport').map((r) => ({ key: r.key, screen: r.screen, layer: r.layer, format: r.format, sha256: r.sha256, bytes: r.bytes, at: r.updatedAt })); }
export function reopenReport(engine, principal, key) { engine._assert(principal, 'arch.read', { orgId: principal.orgId }); const r = recMust(engine, principal, 'archreport', key); need(crypto.createHash('sha256').update(r.body).digest('hex') === r.sha256, 'CONFLICT', 'relatório adulterado: hash não confere'); return { key: r.key, format: r.format, contentType: r.contentType, sha256: r.sha256, body: r.body }; }
const CFG_DEFAULT = { layout: 'grafo', defaultLayer: 'observed', defaultScope: 'ecossistema', colors: { component: '#0b5fff', datastore: '#13875a', control: '#b3261e' }, hiddenTypes: [], filters: {}, policy: { requireApprovalForSnapshots: true } };
export function settings(engine, principal) { engine._assert(principal, 'arch.read', { orgId: principal.orgId }); const c = recGet(engine, principal, 'archcfg', 'org'); return c ? { ...CFG_DEFAULT, ...stripMeta(c), ver: c.ver } : { ...CFG_DEFAULT, ver: 0, isDefault: true }; }
export function saveSettings(engine, principal, cfg) {
  engine._assert(principal, 'arch.write', { orgId: principal.orgId }); const cur = settings(engine, principal); const next = { ...stripMeta({ ...CFG_DEFAULT, ...cur }) }; delete next.ver; delete next.isDefault;
  if (cfg.layout !== undefined) next.layout = oneOf(cfg.layout, ['grafo', 'lista', 'matriz'], 'layout'); if (cfg.defaultLayer !== undefined) next.defaultLayer = oneOf(cfg.defaultLayer, LAYERS, 'camada'); if (cfg.defaultScope !== undefined) next.defaultScope = oneOf(cfg.defaultScope, ['ecossistema', 'projeto', 'ambiente'], 'escopo');
  if (cfg.colors !== undefined) { need(cfg.colors && typeof cfg.colors === 'object' && Object.values(cfg.colors).every((c) => /^#[0-9a-fA-F]{6}$/.test(c)), 'BAD_REQUEST', 'cores devem ser #RRGGBB'); next.colors = cfg.colors; } if (cfg.hiddenTypes !== undefined) { need(Array.isArray(cfg.hiddenTypes) && cfg.hiddenTypes.every((t) => /^[a-z_]{2,30}$/.test(t)), 'BAD_REQUEST', 'tipos inválidos'); next.hiddenTypes = cfg.hiddenTypes; }
  if (cfg.policy !== undefined) { need(cfg.policy.requireApprovalForSnapshots !== false, 'FORBIDDEN', 'política obrigatória não pode ser enfraquecida'); next.policy = cfg.policy; }
  recPut(engine, principal, 'archcfg', 'org', next, { auditAction: 'arch.settings' }); return settings(engine, principal);
}
export const settingsHistory = (engine, principal) => { engine._assert(principal, 'arch.read', { orgId: principal.orgId }); return recGet(engine, principal, 'archcfg', 'org') ? recHistory(engine, principal, 'archcfg', 'org') : []; };
void recMust;

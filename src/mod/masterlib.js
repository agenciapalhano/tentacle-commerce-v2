// Painel Master (ADM-08 biblioteca de temas, ADM-10 integracoes, ADM-11 aplicativos). So operadora; mudancas criticas pedem MFA e motivo e sao auditadas.
// Nao define precos nem comissoes: apenas habilita/desabilita itens, marca destaque e define o plano minimo (decisao operacional, nao comercial de valores).
import fs from 'node:fs';
import { register } from './router.js';
import { bad, oneOf, newId, nowIso, json } from './kit.js';
import { audit } from '../audit.js';
import { isOperator } from '../tenancy.js';
import { PLANS } from '../entitlements.js';
import { catalog as themeCatalog } from '../themes-lib/index.js';
import { CONNECTORS } from './connectors.js';

const APPS = JSON.parse(fs.readFileSync(new URL('../../catalog/apps.json', import.meta.url), 'utf8')).apps;
function OP(c, critical = false) { const { engine, principal } = c; if (!isOperator(engine.db, principal.orgId)) { audit(engine.db, { actor: principal.id, orgId: principal.orgId, action: 'master.operator', decision: 'deny', reason: 'NOT_OPERATOR', now: engine.now() }); throw Object.assign(new Error('NOT_OPERATOR'), { code: 'FORBIDDEN' }); } engine._assert(principal, critical ? 'master.admin' : 'master.read', { orgId: principal.orgId, critical }); }
const A = (c, action, resource, reason) => audit(c.engine.db, { actor: c.principal.id, orgId: c.principal.orgId, action, resource: String(resource), decision: 'allow', ...(reason ? { reason } : {}), now: c.engine.now() });
const why = (v) => { if (typeof v !== 'string' || v.trim().length < 5 || v.length > 300) throw bad('BAD_REQUEST', 'motivo obrigatorio (5 a 300 caracteres)'); return v.trim(); };

export const libraryAdmin = (db, family, preset) => ({ enabled: 1, min_plan: 'free', featured: 0, note: '', ...(db.prepare('SELECT * FROM theme_library_admin WHERE family=? AND preset=?').get(family, preset) ?? {}) });
export const planAtLeast = (plan, min) => PLANS.indexOf(plan) >= PLANS.indexOf(min);
export const appSuspended = (db, appId) => db.prepare("SELECT 1 FROM master_app_review WHERE app_id=? AND status='suspended'").get(appId);
export const connectorDisabled = (db, id) => db.prepare('SELECT 1 FROM master_connector_switch WHERE connector=? AND enabled=0').get(id);

register([
  ['GET', '/api/master/theme-library', (c) => { OP(c); const db = c.engine.db;
    const installs = new Map(db.prepare('SELECT family, preset, COUNT(*) n, COUNT(DISTINCT store_id) stores FROM store_themes GROUP BY family, preset').all().map((r) => [`${r.family}/${r.preset}`, r]));
    const active = new Map(db.prepare('SELECT t.family, t.preset, COUNT(*) n FROM theme_active2 a JOIN store_themes t ON t.id=a.theme_id GROUP BY t.family, t.preset').all().map((r) => [`${r.family}/${r.preset}`, r.n]));
    return { plans: PLANS, families: themeCatalog().map((f) => ({ id: f.id, name: f.name, presets: f.presets.map((p) => { const a = libraryAdmin(db, f.id, p.id); const k = `${f.id}/${p.id}`; return { id: p.id, name: p.name, enabled: Boolean(a.enabled), minPlan: a.min_plan, featured: Boolean(a.featured), note: a.note, installs: installs.get(k)?.n ?? 0, stores: installs.get(k)?.stores ?? 0, activeStores: active.get(k) ?? 0 }; }) })), note: 'agregados por variacao; sem dados de lojas individuais' }; }],
  ['PUT', '/api/master/theme-library/:family/:preset', (c) => { OP(c, true); const db = c.engine.db; const f = themeCatalog().find((x) => x.id === c.params.family); const p = f?.presets.find((x) => x.id === c.params.preset); if (!p) throw bad('NOT_FOUND', 'variacao');
    const b = c.body; const cur = libraryAdmin(db, f.id, p.id); const reason = why(b.reason);
    const next = { enabled: b.enabled === undefined ? cur.enabled : (b.enabled ? 1 : 0), min_plan: b.minPlan === undefined ? cur.min_plan : oneOf(b.minPlan, PLANS, 'minPlan'), featured: b.featured === undefined ? cur.featured : (b.featured ? 1 : 0), note: b.note === undefined ? cur.note : String(b.note).slice(0, 200) };
    db.prepare('INSERT INTO theme_library_admin(family,preset,enabled,min_plan,featured,note,updated_by,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(family,preset) DO UPDATE SET enabled=excluded.enabled,min_plan=excluded.min_plan,featured=excluded.featured,note=excluded.note,updated_by=excluded.updated_by,updated_at=excluded.updated_at').run(f.id, p.id, next.enabled, next.min_plan, next.featured, next.note, c.principal.id, nowIso());
    A(c, 'master.theme_library', `${f.id}/${p.id}`, reason); return { family: f.id, preset: p.id, enabled: Boolean(next.enabled), minPlan: next.min_plan, featured: Boolean(next.featured), note: next.note, effect: 'lojas que ja instalaram mantem o tema; novas instalacoes seguem a regra' }; }],
  // ADM-10 integracoes: visao agregada por conector (instancias) e chave geral por conector
  ['GET', '/api/master/integrations', (c) => { OP(c); const db = c.engine.db; const used = new Map(db.prepare('SELECT connector, COUNT(*) n, COUNT(DISTINCT store_id) stores FROM connector_instances GROUP BY connector').all().map((r) => [r.connector, r]));
    return { connectors: Object.entries(CONNECTORS).map(([id, k]) => ({ id, name: k.name, kind: k.kind, live: k.live, status: k.status, enabled: !connectorDisabled(db, id), instances: used.get(id)?.n ?? 0, stores: used.get(id)?.stores ?? 0 })), note: 'conectores reais permanecem bloqueados sem credenciais/contrato; nada e enviado a terceiros' }; }],
  ['PUT', '/api/master/integrations/:id', (c) => { OP(c, true); const id = String(c.params.id); if (!CONNECTORS[id]) throw bad('NOT_FOUND'); const reason = why(c.body.reason); const enabled = c.body.enabled === true;
    c.engine.db.prepare('INSERT INTO master_connector_switch(connector,enabled,note,updated_by,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(connector) DO UPDATE SET enabled=excluded.enabled,note=excluded.note,updated_by=excluded.updated_by,updated_at=excluded.updated_at').run(id, enabled ? 1 : 0, reason, c.principal.id, nowIso()); A(c, 'master.integration', id, reason); return { id, enabled }; }],
  // ADM-11 aplicativos: revisao Master (aprovar/suspender) e instalacoes agregadas
  ['GET', '/api/master/apps', (c) => { OP(c); const db = c.engine.db; const inst = new Map(db.prepare('SELECT app_id, COUNT(*) n, SUM(status=\'enabled\') en FROM app_installs GROUP BY app_id').all().map((r) => [r.app_id, r]));
    return { apps: APPS.map((a) => { const rv = db.prepare('SELECT * FROM master_app_review WHERE app_id=?').get(a.id); return { id: a.id, name: a.name, scopes: a.scopes, latestVersion: a.versions.map((v) => v.version).sort().at(-1), review: rv?.status ?? 'approved', note: rv?.note ?? '', installs: inst.get(a.id)?.n ?? 0, enabled: inst.get(a.id)?.en ?? 0 }; }) }; }],
  ['PUT', '/api/master/apps/:id/review', (c) => { OP(c, true); const a = APPS.find((x) => x.id === c.params.id); if (!a) throw bad('NOT_FOUND'); const status = oneOf(c.body.status, ['approved', 'suspended'], 'status'); const reason = why(c.body.reason);
    c.engine.db.prepare('INSERT INTO master_app_review(app_id,status,note,updated_by,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(app_id) DO UPDATE SET status=excluded.status,note=excluded.note,updated_by=excluded.updated_by,updated_at=excluded.updated_at').run(a.id, status, reason, c.principal.id, nowIso());
    if (status === 'suspended') c.engine.db.prepare("UPDATE app_installs SET status='disabled', updated_at=? WHERE app_id=? AND status='enabled'").run(nowIso(), a.id);
    A(c, 'master.app_review', a.id, reason); return { id: a.id, status, effect: status === 'suspended' ? 'novas instalacoes bloqueadas e instalacoes ativas desativadas' : 'liberado' }; }],
]);
void newId; void json;

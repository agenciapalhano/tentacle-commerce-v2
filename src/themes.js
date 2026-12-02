// Theme Library, Theme Compatibility Engine e Theme Converter (R03 secoes 4-6, R04, R05).
// Honestidade: so o alvo "tentacle" (schema canonico) gera arquivo e foi testado localmente. Os demais alvos produzem
// RELATORIO de compatibilidade (o que a documentacao oficial permite, exige ou bloqueia) e nunca declaram conversao perfeita.
import fs from 'node:fs';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { validateTheme, renderPage, skeletonTheme, COMPONENTS, componentRegistry } from './theme-schema.js';

const bad = (code, m) => Object.assign(new Error(m ?? code), { code });
const load = (f) => JSON.parse(fs.readFileSync(new URL(`../catalog/${f}`, import.meta.url), 'utf8'));
const ADAPTERS = load('adapters.json'); const CATALOG = load('themes-catalog.json');
export const PLATFORM_IDS = Object.freeze(ADAPTERS.adapters.map((a) => a.platform));

// ---------- biblioteca ----------
export function adaptersInfo() { return { operations: ADAPTERS.operations, states: ADAPTERS.states, adapters: ADAPTERS.adapters }; }
export function externalCatalog({ platform, q, kind } = {}) {
  const has = (r) => !platform || (r.platforms ?? [r.platform]).includes(platform);
  const text = (r) => !q || `${r.name} ${r.note ?? ''}`.toLowerCase().includes(String(q).toLowerCase());
  return {
    notice: 'Catalogo de REFERENCIAS e fontes (R03/R04/R05): URLs oficiais listadas, nao renderizadas nem testadas. Acesso a uma demo nao e licenca de reutilizacao. Nenhum codigo, imagem ou marca foi copiado.',
    references: CATALOG.references.filter((r) => has(r) && text(r) && (!kind || r.kind === kind)),
    externalThemes: CATALOG.externalThemes.filter((r) => has(r) && text(r) && r.class !== 'REPROVADO'),
    rejected: CATALOG.externalThemes.filter((r) => r.class === 'REPROVADO').map((r) => ({ theme_id: r.theme_id, name: r.name, status: r.validation_status })),
    totals: { references: CATALOG.references.length, externalThemes: CATALOG.externalThemes.filter((r) => r.class !== 'REPROVADO').length },
  };
}
const asTheme = (r) => ({ id: r.id, kind: r.kind, parentId: r.parent_id, storeId: r.store_id, name: r.name, platform: r.platform, segment: r.segment, visualStatus: r.visual_status, techStatus: r.tech_status, licenseRef: r.license_ref, createdAt: r.created_at });
const own = (engine, principal, id, action) => {
  const t = engine.db.prepare('SELECT * FROM studio_themes WHERE id=?').get(id);
  if (!t || t.org_id !== principal.orgId) throw bad('NOT_FOUND');
  engine._assert(principal, action, { orgId: t.org_id });
  return t;
};
const latest = (db, id) => db.prepare('SELECT * FROM studio_theme_versions WHERE theme_id=? ORDER BY version DESC LIMIT 1').get(id);

export function createTheme(engine, principal, { name, platform = 'tentacle', segment = '', theme = null, licenseRef = 'autoral-tentacle' }) {
  engine._assert(principal, 'build.write', { orgId: principal.orgId });
  if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('BAD_REQUEST', 'name');
  if (!PLATFORM_IDS.includes(platform)) throw bad('BAD_REQUEST', 'platform');
  if (typeof segment !== 'string' || segment.length > 60) throw bad('BAD_REQUEST', 'segment');
  const { theme: t, hash } = validateTheme(theme ?? skeletonTheme(name.trim()));
  const id = newId('thm'); const at = nowIso(); const db = engine.db;
  try { db.prepare("INSERT INTO studio_themes(id,org_id,kind,name,platform,segment,license_ref,created_by,created_at) VALUES (?,?, 'own',?,?,?,?,?,?)").run(id, principal.orgId, name.trim(), platform, segment, String(licenseRef).slice(0, 120), principal.id, at); } catch { throw bad('CONFLICT', 'ja existe um tema com este nome'); }
  db.prepare('INSERT INTO studio_theme_versions(theme_id,version,data,hash,created_by,created_at) VALUES (?,?,?,?,?,?)').run(id, 1, JSON.stringify(t), hash, principal.id, at);
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'theme.create', resource: id, decision: 'allow', now: engine.now() });
  return { ...asTheme(db.prepare('SELECT * FROM studio_themes WHERE id=?').get(id)), version: 1, hash };
}
export function listThemes(engine, principal) {
  engine._assert(principal, 'build.read', { orgId: principal.orgId });
  const db = engine.db;
  return db.prepare('SELECT * FROM studio_themes WHERE org_id=? ORDER BY created_at DESC, id').all(principal.orgId).map((r) => ({ ...asTheme(r), version: latest(db, r.id)?.version ?? 0 }));
}
export function getTheme(engine, principal, id) {
  const t = own(engine, principal, id, 'build.read'); const v = latest(engine.db, id);
  return { ...asTheme(t), version: v.version, hash: v.hash, theme: JSON.parse(v.data), versions: engine.db.prepare('SELECT version,hash,created_by createdBy,created_at createdAt FROM studio_theme_versions WHERE theme_id=? ORDER BY version DESC').all(id) };
}
export function saveThemeVersion(engine, principal, id, theme) {
  const t = own(engine, principal, id, 'build.write'); const { theme: clean, hash } = validateTheme(theme);
  const v = (latest(engine.db, id)?.version ?? 0) + 1;
  engine.db.prepare('INSERT INTO studio_theme_versions(theme_id,version,data,hash,created_by,created_at) VALUES (?,?,?,?,?,?)').run(id, v, JSON.stringify(clean), hash, principal.id, nowIso());
  if (t.visual_status === 'aprovado') engine.db.prepare("UPDATE studio_themes SET visual_status='proposta' WHERE id=?").run(id); // mudou o visual: a aprovacao anterior nao vale
  audit(engine.db, { actor: principal.id, orgId: t.org_id, action: 'theme.version', resource: `${id}@v${v}`, decision: 'allow', now: engine.now() });
  return { version: v, hash, visualStatus: 'proposta' };
}
export function previewTheme(engine, principal, id, route, data) {
  own(engine, principal, id, 'build.read'); const v = latest(engine.db, id);
  const products = Array.isArray(data?.products) ? data.products.slice(0, 24).map((p) => ({ title: String(p.title ?? '').slice(0, 160), sku: String(p.sku ?? '').slice(0, 40), priceCents: Number.isInteger(p.priceCents) ? p.priceCents : 0, variants: Array.isArray(p.variants) ? p.variants.slice(0, 20).map((x) => ({ sku: String(x.sku ?? ''), option: String(x.option ?? '') })) : [] })) : SYNTHETIC;
  return renderPage(JSON.parse(v.data), route, { products, currency: 'BRL' });
}
const SYNTHETIC = [1, 2, 3, 4].map((i) => ({ title: `Produto sintético ${i}`, sku: `SINT-${i}`, priceCents: 4990 + i * 1000, variants: [] }));

// Aprovacao visual (proprietario) e homologacao tecnica sao decisoes separadas (R04/criterio 31). Ambas criticas (MFA).
export function setVisualStatus(engine, principal, id, status) {
  const t = own(engine, principal, id, 'build.read'); engine._assert(principal, 'build.publish', { orgId: t.org_id, critical: true });
  if (!['proposta', 'aprovado', 'reprovado'].includes(status)) throw bad('BAD_REQUEST', 'status');
  engine.db.prepare('UPDATE studio_themes SET visual_status=? WHERE id=?').run(status, id);
  audit(engine.db, { actor: principal.id, orgId: t.org_id, action: 'theme.visual', resource: id, decision: 'allow', reason: status, now: engine.now() });
  return asTheme(engine.db.prepare('SELECT * FROM studio_themes WHERE id=?').get(id));
}
// Instancia independente por loja (Brand Customization): copia a versao atual; o original nao e tocado.
export function instantiateTheme(engine, principal, id, { storeId, name, brand = {} }) {
  const t = own(engine, principal, id, 'build.write'); const db = engine.db;
  const s = db.prepare('SELECT * FROM stores WHERE id=?').get(storeId); if (!s || s.org_id !== principal.orgId) throw bad('NOT_FOUND', 'loja');
  const cur = JSON.parse(latest(db, id).data);
  if (brand.colors && typeof brand.colors === 'object') cur.tokens = { ...cur.tokens, colors: { ...cur.tokens.colors, ...brand.colors } };
  if (brand.fonts && typeof brand.fonts === 'object') cur.tokens = { ...cur.tokens, font: { ...cur.tokens.font, ...brand.fonts } };
  if (typeof brand.name === 'string') for (const pg of cur.pages) for (const sec of pg.sections) if ('brand' in COMPONENTS[sec.type].props) sec.props.brand = brand.name.slice(0, 60);
  const { theme: clean, hash } = validateTheme(cur);
  const iid = newId('thm'); const at = nowIso(); const iname = (typeof name === 'string' && name.trim() ? name.trim() : `${t.name} — ${s.name}`).slice(0, 80);
  try { db.prepare("INSERT INTO studio_themes(id,org_id,kind,parent_id,store_id,name,platform,segment,visual_status,license_ref,created_by,created_at) VALUES (?,?, 'instance',?,?,?,?,?, 'proposta',?,?,?)").run(iid, principal.orgId, id, storeId, iname, t.platform, t.segment, t.license_ref, principal.id, at); } catch { throw bad('CONFLICT', 'ja existe um tema com este nome'); }
  db.prepare('INSERT INTO studio_theme_versions(theme_id,version,data,hash,created_by,created_at) VALUES (?,?,?,?,?,?)').run(iid, 1, JSON.stringify(clean), hash, principal.id, at);
  audit(db, { actor: principal.id, orgId: principal.orgId, action: 'theme.instantiate', resource: `${id}->${iid}`, decision: 'allow', now: engine.now() });
  return { ...asTheme(db.prepare('SELECT * FROM studio_themes WHERE id=?').get(iid)), version: 1 };
}

// ---------- Theme Compatibility Engine (R02 secao 25) ----------
export const COMPAT = Object.freeze({ OK: 'compativel', ADAPT: 'compativel_mediante_adaptacao', PARTIAL: 'parcialmente_compativel', AUTH: 'dependente_de_autorizacao', PAID: 'dependente_de_recurso_comercial', NO: 'incompativel', UNVERIFIED: 'nao_verificado' });
const rank = [COMPAT.NO, COMPAT.PAID, COMPAT.AUTH, COMPAT.UNVERIFIED, COMPAT.PARTIAL, COMPAT.ADAPT, COMPAT.OK]; // pior primeiro
const classify = (state) => ({ LOCAL_TESTED: COMPAT.OK, SANDBOX_TESTED: COMPAT.OK, SANDBOX_SIMULADO: COMPAT.ADAPT, SUPPORTED_DOCUMENTED: COMPAT.ADAPT, REQUIRES_PERMISSION: COMPAT.AUTH, REQUIRES_PAID_PLAN: COMPAT.PAID, UNSUPPORTED: COMPAT.NO, BLOCKED_LICENSE: COMPAT.NO, UNKNOWN: COMPAT.UNVERIFIED }[state] ?? COMPAT.UNVERIFIED);
const worst = (list) => list.reduce((a, b) => (rank.indexOf(b) < rank.indexOf(a) ? b : a), COMPAT.OK);
export function compatibility(theme, target) {
  const ad = ADAPTERS.adapters.find((a) => a.platform === target); if (!ad) throw bad('BAD_REQUEST', 'plataforma');
  const pages = theme.pages.map((pg) => {
    const sections = pg.sections.map((s) => {
      const need = COMPONENTS[s.type].caps; const per = need.map((c) => ({ capability: c, state: ad.capabilities[c], result: classify(ad.capabilities[c]) }));
      return { id: s.id, type: s.type, result: need.length ? worst(per.map((x) => x.result)) : COMPAT.ADAPT, needs: per };
    });
    return { route: pg.route, type: pg.type, result: worst(sections.map((s) => s.result)), sections };
  });
  const licenseBlocks = /^(shopify-dawn|BLOQUEADO)/i.test(theme.source.licenseRef) && target !== 'shopify';
  return { target, overall: licenseBlocks ? COMPAT.NO : worst(pages.map((p) => p.result)), licenseBlocked: licenseBlocks, pages };
}
// ---------- Theme Converter ----------
export function convertTheme(engine, principal, id, target) {
  const t = own(engine, principal, id, 'build.write'); const v = latest(engine.db, id); const theme = JSON.parse(v.data); const ad = ADAPTERS.adapters.find((a) => a.platform === target); if (!ad) throw bad('BAD_REQUEST', 'plataforma');
  const compat = compatibility(theme, target);
  const losses = []; for (const p of compat.pages) for (const s of p.sections) if (![COMPAT.OK].includes(s.result)) losses.push({ page: p.route, section: s.id, type: s.type, result: s.result, why: s.needs.filter((n) => n.result !== COMPAT.OK).map((n) => `${n.capability}: ${n.state}`) });
  const exportable = target === 'tentacle' && compat.overall !== COMPAT.NO;
  const files = exportable ? { 'theme.json': JSON.stringify(theme, null, 2) } : null;
  const report = { theme: { id, version: v.version, hash: v.hash }, target, adapter: { id: ad.id, formats: ad.formats, notes: ad.notes, officialDocs: ad.officialDocs }, compatibility: compat, losses,
    exportable, files: files ? Object.keys(files) : [], statement: exportable ? 'Exportacao do schema canonico Tentacle gerada e validada localmente.' : 'Nenhum arquivo gerado: este destino nao tem adaptador testado. O relatorio mostra o que a documentacao oficial permite, exige ou bloqueia; nao ha conversao automatica nem escrita em loja externa.' };
  const jid = newId('cnv');
  engine.db.prepare('INSERT INTO conversion_jobs(id,org_id,theme_id,version,target,report,exportable,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(jid, principal.orgId, id, v.version, target, JSON.stringify(report), exportable ? 1 : 0, principal.id, nowIso());
  audit(engine.db, { actor: principal.id, orgId: t.org_id, action: 'theme.convert', resource: `${id}->${target}`, decision: 'allow', reason: compat.overall, now: engine.now() });
  return { id: jid, ...report, files };
}
export function listConversions(engine, principal, id) {
  own(engine, principal, id, 'build.read');
  return engine.db.prepare('SELECT id,target,exportable,created_at createdAt, version FROM conversion_jobs WHERE theme_id=? ORDER BY created_at DESC, rowid DESC').all(id).map((r) => ({ ...r, exportable: Boolean(r.exportable) }));
}
export { componentRegistry };

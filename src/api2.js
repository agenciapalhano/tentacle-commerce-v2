// Tabela de rotas do Bloco 2 (studios, Version Center, Terminal Center, previas, distribuicao privada, IA/chat, equipes de agentes).
// Cada rota: [metodo, regex, { max?, run(ctx) }]; ctx = { engine, principal, m, b, q }. O retorno vira JSON (201 em POST, 200 em GET);
// `{ __raw: { status, headers, body } }` devolve resposta crua (download, HTML). Autorizacao e feita nos modulos (engine._assert), nunca aqui.
import * as ST from './studios.js';
import * as VER from './versions.js';
import * as TC from './termcenter.js';
import * as PV from './preview.js';
import * as DIST from './distribution.js';
import { extraRoutes } from './api3.js';
import { routes4 } from './api4.js';

const kind = '(module|api|panel|ux)'; const P = '/api/projects/([\\w]+)';
const R = (method, re, run, max) => ({ method, re: new RegExp(`^${re}$`), run, max });
const opts = (q) => ({ branch: q.get('branch') ?? 'main', commit: q.get('commit') ?? undefined });
export const ROUTES = [
  R('GET', `${P}/studio-check`, ({ engine, principal, m, q }) => ST.projectCheck(engine, principal, m[1], opts(q))),
  R('GET', `${P}/studio/${kind}`, ({ engine, principal, m, q }) => ST.listArtifacts(engine, principal, m[1], m[2], opts(q))),
  R('POST', `${P}/studio/${kind}/validate`, ({ engine, principal, m, b }) => ST.validateArtifact(engine, principal, m[1], m[2], b.doc, { id: b.id })),
  R('GET', `${P}/studio/${kind}/([a-z][a-z0-9-]{1,39})`, ({ engine, principal, m, q }) => ST.getArtifact(engine, principal, m[1], m[2], m[3], opts(q))),
  R('POST', `${P}/studio/${kind}/([a-z][a-z0-9-]{1,39})`, ({ engine, principal, m, b }) => ST.saveArtifact(engine, principal, m[1], m[2], m[3], b.doc, { branch: b.branch ?? 'main', message: b.message, expectedHead: b.expectedHead }), 600_000),
  R('POST', `${P}/studio/${kind}/([a-z][a-z0-9-]{1,39})/delete`, ({ engine, principal, m, b }) => ST.deleteArtifact(engine, principal, m[1], m[2], m[3], { branch: b.branch ?? 'main', expectedHead: b.expectedHead })),
  R('GET', `${P}/studio/api/([a-z][a-z0-9-]{1,39})/tools`, ({ engine, principal, m, q }) => ST.apiTools(engine, principal, m[1], m[2], { operationId: q.get('operationId') ?? undefined, commit: q.get('commit') ?? undefined })),
  R('GET', `${P}/studio/api/([a-z][a-z0-9-]{1,39})/compare`, ({ engine, principal, m, q }) => ST.compareApi(engine, principal, m[1], m[2], { from: q.get('from'), to: q.get('to') })),
  R('GET', `${P}/studio/panel/([a-z][a-z0-9-]{1,39})/preview`, ({ engine, principal, m, q }) => ST.panelPreview(engine, principal, m[1], m[2], opts(q))),
  R('GET', `${P}/studio/ux/([a-z][a-z0-9-]{1,39})/export`, ({ engine, principal, m, q }) => ST.uxExport(engine, principal, m[1], m[2], opts(q))),
  R('GET', '/api/versions', ({ engine, principal }) => VER.overview(engine, principal)),
  R('GET', `${P}/versions`, ({ engine, principal, m }) => VER.listLabels(engine, principal, m[1])),
  R('POST', `${P}/versions/label`, ({ engine, principal, m, b }) => VER.label(engine, principal, m[1], { commit: b.commit, channel: b.channel, label: b.label, note: b.note })),
  R('POST', `${P}/versions/rollback`, ({ engine, principal, m, b }) => VER.rollbackTo(engine, principal, m[1], { channel: b.channel, commit: b.commit, branch: b.branch ?? 'main', message: b.message })),
  R('GET', `${P}/versions/compare`, ({ engine, principal, m, q }) => VER.compare(engine, principal, m[1], { from: q.get('from'), to: q.get('to') })),
  R('GET', '/api/terminal-center', ({ engine, principal }) => ({ policy: TC.policy(engine), stats: TC.stats(engine, principal) })),
  R('GET', '/api/terminal-center/runs', ({ engine, principal, q }) => TC.runs(engine, principal, { projectId: q.get('projectId') ?? undefined, status: q.get('status') ?? undefined, limit: q.get('limit') ?? 50 })),
  R('GET', '/api/terminal-center/runs/(run_[0-9a-f]+)', ({ engine, principal, m }) => TC.runDetail(engine, principal, m[1])),
  R('POST', `${P}/preview`, async ({ engine, principal, m, b }) => PV.runPreview(engine, principal, m[1], { branch: b.branch ?? 'main', commit: b.commit, entry: b.entry, probes: b.probes })),
  R('GET', `${P}/preview/static`, ({ engine, principal, m, q }) => PV.staticBundle(engine, principal, m[1], { ...opts(q), file: q.get('file') ?? undefined })),
  R('POST', `${P}/distributions`, ({ engine, principal, m, b }) => DIST.createDistribution(engine, principal, m[1], { commit: b.commit, targetEnv: b.targetEnv, label: b.label, ttlHours: b.ttlHours ?? undefined, maxDownloads: b.maxDownloads ?? undefined })),
  R('GET', `${P}/distributions`, ({ engine, principal, m }) => DIST.listDistributions(engine, principal, m[1])),
  R('POST', '/api/distributions/(dst_[0-9a-f]+)/revoke', ({ engine, principal, m }) => DIST.revoke(engine, principal, m[1])),
  R('GET', '/api/distributions/(dst_[0-9a-f]+)/events', ({ engine, principal, m }) => DIST.events(engine, principal, m[1])),
  ...extraRoutes(R),
  ...routes4(R),
];
export function match(method, p) { for (const r of ROUTES) { if (r.method !== method) continue; const m = r.re.exec(p); if (m) return { route: r, m }; } return null; }
// Download privado (autenticacao por token da distribuicao, nao por sessao).
export function privateDownload(engine, method, p, authHeader) {
  const m = /^\/api\/dist\/(dst_[0-9a-f]+)\/download$/.exec(p); if (!m || method !== 'GET') return null;
  const tok = /^Bearer (tdcd_[\w-]{20,80})$/.exec(authHeader ?? '')?.[1]; const out = DIST.download(engine, m[1], tok);
  return { status: 200, headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="${out.filename}"`, 'Cache-Control': 'no-store' }, body: out.buffer };
}

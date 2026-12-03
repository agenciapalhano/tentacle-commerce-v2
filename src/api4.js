// Rotas do Bloco 3 (Architecture Center, Marketing Factory, Integration Center, custodia, infraestrutura, seguranca, estudios).
import * as ARC from './arch.js';
import * as MK from './marketing.js';
import * as IG from './integ3.js';
import * as IF from './infra.js';
import * as CU from './custody.js';
import * as SC from './secops.js';
import * as EV from './events.js';
import * as S3 from './studios3.js';
import * as CT from './cloudterm.js';
import * as E4 from './envs4.js';
import * as SS from './sitestudio.js';
import * as AIR from './airouter.js';
import * as XC from './extconn.js';
import * as COL from './collector.js';
import { receiveDistribution } from './recvdist.js';
import * as MI from './missions.js';

const AR = '/api/architecture';
export const routes4 = (R) => [
  ...routesMkt(R), ...routesInt(R), ...routesOps(R), ...routesStudios(R), ...routesB4(R),
  R('POST', `${AR}/discover`, ({ engine, principal, b }) => ARC.discover(engine, principal, { scope: b.scope })),
  R('GET', `${AR}/screens`, () => ARC.SCREENS.map(([id, name]) => ({ id, name }))),
  R('GET', `${AR}/overview`, ({ engine, principal }) => ARC.overview(engine, principal)),
  R('GET', `${AR}/entities`, ({ engine, principal, q }) => ARC.entities(engine, principal, { type: q.get('type') ?? undefined, layer: q.get('layer') ?? undefined, q: q.get('q') ?? undefined, limit: q.get('limit') ?? undefined })),
  R('GET', `${AR}/relations`, ({ engine, principal, q }) => ARC.relations(engine, principal, { layer: q.get('layer') ?? undefined, relation: q.get('relation') ?? undefined })),
  R('POST', `${AR}/proposals`, ({ engine, principal, b }) => ARC.propose(engine, principal, b)),
  R('GET', `${AR}/views/(ARC-\\d\\d)`, ({ engine, principal, m, q }) => ARC.view(engine, principal, m[1], { layer: q.get('layer') ?? 'observed', type: q.get('type') ?? undefined, q: q.get('q') ?? undefined })),
  R('GET', `${AR}/impact/(ent_[0-9a-f]+)`, ({ engine, principal, m, q }) => ARC.impact(engine, principal, m[1], { layer: q.get('layer') ?? 'observed' })),
  R('POST', `${AR}/snapshots`, ({ engine, principal, b }) => ARC.snapshot(engine, principal, { scope: b.scope, evidence: b.evidence })),
  R('GET', `${AR}/snapshots`, ({ engine, principal }) => ARC.listSnapshots(engine, principal)),
  R('POST', `${AR}/snapshots/(snp_[0-9a-f]+)/approve`, ({ engine, principal, m, b }) => ARC.approveSnapshot(engine, principal, m[1], b.note)),
  R('GET', `${AR}/diff`, ({ engine, principal, q }) => ARC.diff(engine, principal, { from: q.get('from'), to: q.get('to') ?? 'current' })),
  R('GET', `${AR}/timeline`, ({ engine, principal, q }) => ARC.timeline(engine, principal, { limit: q.get('limit') ?? 100, project: q.get('project') ?? undefined, actor: q.get('actor') ?? undefined })),
  R('GET', `${AR}/schedule`, ({ engine, principal }) => ARC.schedule(engine, principal)),
  R('POST', `${AR}/tasks/([a-z][a-z0-9-]{1,47})`, ({ engine, principal, m, b }) => ARC.putTask(engine, principal, m[1], b)),
  R('GET', `${AR}/estimates`, ({ engine, principal }) => ARC.estimates(engine, principal)),
  R('POST', `${AR}/estimates/([a-z][a-z0-9-]{1,47})`, ({ engine, principal, m, b }) => ARC.putEstimate(engine, principal, m[1], b)),
  R('GET', `${AR}/hours`, ({ engine, principal, q }) => ARC.hours(engine, principal, { ref: q.get('ref') ?? undefined })),
  R('POST', `${AR}/time`, ({ engine, principal, b }) => ARC.timeEvent(engine, principal, b)),
  R('GET', `${AR}/milestones`, ({ engine, principal }) => ARC.milestones(engine, principal)),
  R('POST', `${AR}/milestones/([a-z][a-z0-9-]{1,47})`, ({ engine, principal, m, b }) => ARC.putMilestone(engine, principal, m[1], b)),
  R('POST', `${AR}/milestones/([a-z][a-z0-9-]{1,47})/criteria/(c\\d+)`, ({ engine, principal, m, b }) => ARC.evaluateCriterion(engine, principal, m[1], m[2], b)),
  R('GET', `${AR}/risks`, ({ engine, principal }) => ARC.risks(engine, principal)),
  R('POST', `${AR}/risks/([a-z][a-z0-9-]{1,47})`, ({ engine, principal, m, b }) => ARC.putRisk(engine, principal, m[1], b)),
  R('GET', `${AR}/adrs`, ({ engine, principal }) => ARC.adrs(engine, principal)),
  R('POST', `${AR}/adrs/([a-z][a-z0-9-]{1,47})`, ({ engine, principal, m, b }) => ARC.putAdr(engine, principal, m[1], b)),
  R('POST', `${AR}/adrs/([a-z][a-z0-9-]{1,47})/decide`, ({ engine, principal, m, b }) => ARC.decideAdr(engine, principal, m[1], { accept: b.accept === true, note: b.note, supersedes: b.supersedes })),
  R('GET', `${AR}/reports`, ({ engine, principal }) => ARC.listReports(engine, principal)),
  R('POST', `${AR}/reports`, ({ engine, principal, b }) => { const r = ARC.exportReport(engine, principal, { format: b.format, screen: b.screen, layer: b.layer }); return { key: r.key, format: r.format, sha256: r.sha256, bytes: r.bytes }; }),
  R('GET', `${AR}/reports/(rep-[0-9a-f]+)`, ({ engine, principal, m }) => { const r = ARC.reopenReport(engine, principal, m[1]); return { __raw: { status: 200, headers: { 'Content-Type': `${r.contentType}; charset=utf-8`, 'X-Report-Sha256': r.sha256, 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", 'X-Content-Type-Options': 'nosniff' }, body: Buffer.from(r.body) } }; }),
  R('GET', `${AR}/settings`, ({ engine, principal }) => ARC.settings(engine, principal)),
  R('POST', `${AR}/settings`, ({ engine, principal, b }) => ARC.saveSettings(engine, principal, b)),
  R('GET', `${AR}/settings/history`, ({ engine, principal }) => ARC.settingsHistory(engine, principal)),
];

const MP = '/api/marketing'; const K = '([a-z][a-z0-9-]{1,47})'; const KD = '([a-z][a-z0-9.-]{1,120})';
export const routesMkt = (R) => [
  R('GET', `${MP}/overview`, ({ engine, principal }) => MK.overview(engine, principal)),
  R('GET', `${MP}/clients`, ({ engine, principal }) => MK.clients(engine, principal)), R('POST', `${MP}/clients/${K}`, ({ engine, principal, m, b }) => MK.putClient(engine, principal, m[1], b)),
  R('GET', `${MP}/briefs`, ({ engine, principal }) => MK.briefs(engine, principal)), R('POST', `${MP}/briefs/${K}`, ({ engine, principal, m, b }) => MK.putBrief(engine, principal, m[1], b)), R('POST', `${MP}/briefs/${K}/advance`, ({ engine, principal, m, b }) => MK.advanceBrief(engine, principal, m[1], b.to)),
  R('GET', `${MP}/strategies`, ({ engine, principal }) => MK.strategies(engine, principal)), R('POST', `${MP}/strategies/${K}`, ({ engine, principal, m, b }) => MK.putStrategy(engine, principal, m[1], b)),
  R('GET', `${MP}/campaigns`, ({ engine, principal }) => MK.campaigns(engine, principal)), R('POST', `${MP}/campaigns/${K}`, ({ engine, principal, m, b }) => MK.putCampaign(engine, principal, m[1], b)), R('POST', `${MP}/campaigns/${K}/advance`, ({ engine, principal, m, b }) => MK.advanceCampaign(engine, principal, m[1], b.to)),
  R('POST', `${MP}/campaigns/${K}/calendar`, ({ engine, principal, m, b }) => MK.scheduleItem(engine, principal, m[1], b)), R('POST', `${MP}/campaigns/${K}/publish`, ({ engine, principal, m, b }) => MK.publishIntent(engine, principal, m[1], b)),
  R('POST', `${MP}/campaigns/${K}/budget`, ({ engine, principal, m, b }) => MK.proposeBudget(engine, principal, m[1], b)), R('POST', `${MP}/campaigns/${K}/budget/authorize`, ({ engine, principal, m, b }) => MK.authorizeBudget(engine, principal, m[1], b)), R('POST', `${MP}/campaigns/${K}/spend`, ({ engine, principal, m, b }) => MK.trySpend(engine, principal, m[1], b)), R('GET', `${MP}/campaigns/${K}/history`, ({ engine, principal, m }) => MK.campaignHistory(engine, principal, m[1])),
  R('GET', `${MP}/brands`, ({ engine, principal }) => MK.brands(engine, principal)), R('POST', `${MP}/brands/${K}`, ({ engine, principal, m, b }) => MK.putBrand(engine, principal, m[1], b)), R('POST', `${MP}/brands/${K}/kits`, ({ engine, principal, m, b }) => MK.newKit(engine, principal, m[1], b)), R('GET', `${MP}/brands/${K}/kit`, ({ engine, principal, m }) => (() => { const k = MK.currentKit(engine, principal, m[1]); if (!k) { const er = new Error('kit aprovado não encontrado'); er.code = 'NOT_FOUND'; throw er; } return k; })()),
  R('GET', `${MP}/kits`, ({ engine, principal }) => MK.kits(engine, principal)), R('POST', `${MP}/kits/${KD}/approve`, ({ engine, principal, m }) => MK.approveKit(engine, principal, m[1])), R('POST', `${MP}/kits/${KD}/distribute`, ({ engine, principal, m, b }) => MK.distributeKit(engine, principal, m[1], b.consumer)),
  R('GET', `${MP}/contents`, ({ engine, principal }) => MK.contents(engine, principal)), R('POST', `${MP}/contents/${K}`, ({ engine, principal, m, b }) => MK.putContent(engine, principal, m[1], b)), R('POST', `${MP}/contents/${K}/variants`, ({ engine, principal, m, b }) => MK.addVariant(engine, principal, m[1], b)), R('POST', `${MP}/contents/${K}/approve`, ({ engine, principal, m, b }) => MK.approveContent(engine, principal, m[1], b.channel)),
  R('GET', `${MP}/datasets`, ({ engine, principal }) => MK.datasets(engine, principal)), R('POST', `${MP}/datasets/${K}`, ({ engine, principal, m, b }) => MK.putDataset(engine, principal, m[1], b)), R('POST', `${MP}/datasets/${K}/import`, ({ engine, principal, m, b }) => MK.importCsv(engine, principal, m[1], b.csv), 3_000_000), R('POST', `${MP}/datasets/${K}/reconcile`, ({ engine, principal, m, b }) => MK.reconcile(engine, principal, m[1], b.declared)),
  R('GET', `${MP}/metrics`, ({ engine, principal, q }) => MK.metrics(engine, principal, Object.fromEntries([...q.entries()]))),
  R('POST', `${MP}/seo/audit`, ({ engine, principal, b }) => MK.seoAudit(engine, principal, b), 600_000), R('POST', `${MP}/seo/sitemap`, ({ engine, principal, b }) => MK.parseSitemap(b.xml), 1_200_000), R('POST', `${MP}/seo/clusters`, ({ engine, principal, b }) => MK.keywordClusters(engine, principal, b.keywords)),
  R('GET', `${MP}/editorial`, ({ engine, principal }) => MK.editorial(engine, principal)), R('POST', `${MP}/editorial/${K}`, ({ engine, principal, m, b }) => MK.putEditorial(engine, principal, m[1], b)),
  R('GET', `${MP}/contacts`, ({ engine, principal }) => MK.contacts(engine, principal)), R('POST', `${MP}/contacts`, ({ engine, principal, b }) => MK.putContact(engine, principal, b)), R('POST', `${MP}/contacts/(ct-[0-9a-f]+)/consent`, ({ engine, principal, m, b }) => MK.setConsent(engine, principal, m[1], b)), R('POST', `${MP}/contacts/(ct-[0-9a-f]+)/optout`, ({ engine, principal, m, b }) => MK.optOutAll(engine, principal, m[1], b.channel)),
  R('GET', `${MP}/contacts/(ct-[0-9a-f]+)/export`, ({ engine, principal, m }) => MK.exportContact(engine, principal, m[1])), R('POST', `${MP}/contacts/(ct-[0-9a-f]+)/erase`, ({ engine, principal, m }) => MK.eraseContact(engine, principal, m[1])), R('POST', `${MP}/send`, ({ engine, principal, b }) => MK.simulateSend(engine, principal, b)), R('GET', `${MP}/outbox`, ({ engine, principal }) => MK.outbox(engine, principal)),
  R('GET', `${MP}/segments`, ({ engine, principal }) => MK.segments(engine, principal)), R('POST', `${MP}/segments/${K}`, ({ engine, principal, m, b }) => MK.segment(engine, principal, m[1], b)), R('GET', `${MP}/segments/${K}/members`, ({ engine, principal, m }) => MK.segmentMembers(engine, principal, m[1])),
  R('GET', `${MP}/opportunities`, ({ engine, principal }) => MK.opportunities(engine, principal)), R('POST', `${MP}/opportunities/${K}`, ({ engine, principal, m, b }) => MK.putOpportunity(engine, principal, m[1], b)), R('POST', `${MP}/opportunities/${K}/activities`, ({ engine, principal, m, b }) => MK.addActivity(engine, principal, m[1], b)), R('GET', `${MP}/funnel`, ({ engine, principal }) => MK.funnel(engine, principal)),
  R('GET', `${MP}/ad-accounts`, ({ engine, principal }) => MK.adAccounts(engine, principal)), R('POST', `${MP}/ad-accounts/${K}`, ({ engine, principal, m, b }) => MK.putAdAccount(engine, principal, m[1], b)), R('POST', `${MP}/utm`, ({ engine, principal, b }) => MK.buildUtm(engine, principal, b)),
  R('POST', `${MP}/ab/assign`, ({ engine, principal, b }) => MK.abAssign(engine, principal, b.test, b.unit, b.variants)), R('POST', `${MP}/ab/analyze`, ({ engine, principal, b }) => MK.abAnalyze(engine, principal, b)), R('GET', `${MP}/media`, ({ engine, principal }) => MK.mediaOverview(engine, principal)),
];

const IP = '/api/integration';
function routesInt(R) {
  return [
    R('GET', `${IP}/overview`, ({ engine, principal }) => IG.overview(engine, principal)),
    // 04-03/04-04 API Center + Gateway
    R('GET', `${IP}/apis`, ({ engine, principal }) => IG.apis(engine, principal)), R('POST', `${IP}/apis/${K}`, ({ engine, principal, m, b }) => IG.putApi(engine, principal, m[1], b)), R('POST', `${IP}/apis/${K}/status`, ({ engine, principal, m, b }) => IG.setApiStatus(engine, principal, m[1], b.to)),
    R('GET', `${IP}/apis/${K}/openapi`, ({ engine, principal, m }) => IG.openapi(engine, principal, m[1])), R('GET', `${IP}/apis/${K}/usage`, ({ engine, principal, m }) => IG.usage(engine, principal, m[1])),
    R('GET', `${IP}/keys`, ({ engine, principal, q }) => IG.listKeys(engine, principal, q.get('api'))), R('POST', `${IP}/apis/${K}/keys`, ({ engine, principal, m, b }) => IG.issueKey(engine, principal, m[1], b)),
    R('POST', `${IP}/keys/(gk_[A-Za-z0-9_-]+)/revoke`, ({ engine, principal, m }) => IG.revokeKey(engine, principal, m[1])), R('POST', `${IP}/keys/(gk_[A-Za-z0-9_-]+)/rotate`, ({ engine, principal, m }) => IG.rotateKey(engine, principal, m[1])),
    // 04-02 Connector Builder
    R('GET', `${IP}/connectors`, ({ engine, principal }) => IG.connectors(engine, principal)), R('GET', `${IP}/connectors/${K}`, ({ engine, principal, m }) => IG.connector(engine, principal, m[1])), R('POST', `${IP}/connectors/${K}`, ({ engine, principal, m, b }) => IG.putConnector(engine, principal, m[1], b)),
    R('POST', `${IP}/connectors/${K}/test`, ({ engine, principal, m, b }) => IG.testConnector(engine, principal, m[1], b)), R('POST', `${IP}/connectors/${K}/advance`, ({ engine, principal, m, b }) => IG.advanceConnector(engine, principal, m[1], b.to)),
    // 04-06 MCP Gateway
    R('GET', `${IP}/mcp/tools`, ({ engine, principal }) => IG.allTools(engine, principal)), R('POST', `${IP}/mcp/tools/${K}`, ({ engine, principal, m, b }) => IG.putTool(engine, principal, m[1], b)), R('POST', `${IP}/mcp/tools/${K}/grant`, ({ engine, principal, m, b }) => IG.grantTool(engine, principal, m[1], b)),
    R('POST', `${IP}/mcp/grants/${KD}/revoke`, ({ engine, principal, m }) => IG.revokeGrant(engine, principal, m[1])), R('POST', '/api/mcp', ({ engine, principal, b }) => IG.mcpRpc(engine, principal, b)),
    // 04-07 / 04-08 / 04-09
    R('GET', `${IP}/tech`, ({ engine, principal }) => IG.techReport(engine, principal)), R('POST', `${IP}/tech/discover`, ({ engine, principal }) => IG.techDiscover(engine, principal)), R('POST', `${IP}/tech/${K}`, ({ engine, principal, m, b }) => IG.putTech(engine, principal, m[1], b)),
    R('GET', `${IP}/library`, ({ engine, principal, q }) => IG.searchLib(engine, principal, { q: q.get('q') ?? '', kind: q.get('kind') ?? undefined })), R('POST', `${IP}/library/${K}`, ({ engine, principal, m, b }) => IG.putLib(engine, principal, m[1], b)), R('POST', `${IP}/library/${K}/use`, ({ engine, principal, m }) => IG.useLib(engine, principal, m[1])), R('GET', `${IP}/library/${K}/history`, ({ engine, principal, m }) => IG.libHistory(engine, principal, m[1])),
    R('GET', `${IP}/marketplace`, ({ engine, principal }) => IG.listings(engine, principal)), R('POST', `${IP}/marketplace/${K}`, ({ engine, principal, m, b }) => IG.publishListing(engine, principal, m[1], b)), R('POST', `${IP}/marketplace/${K}/decide`, ({ engine, principal, m, b }) => IG.decideListing(engine, principal, m[1], b.approve === true)),
    R('POST', `${IP}/marketplace/${K}/install`, ({ engine, principal, m, b }) => IG.installListing(engine, principal, m[1], b)), R('POST', `${IP}/marketplace/${K}/uninstall`, ({ engine, principal, m }) => IG.uninstallListing(engine, principal, m[1])),
  ];
}

const FP = '/api/infra'; const CP = '/api/custody'; const SP = '/api/security';
function routesOps(R) {
  return [
    // ---- Infraestrutura ----
    R('GET', `${FP}/snapshot`, ({ engine, principal }) => { engine._assert(principal, 'infra.read', { orgId: principal.orgId }); return IF.snapshot(engine); }), R('POST', `${FP}/sample`, ({ engine, principal }) => IF.sample(engine, principal)),
    R('GET', `${FP}/series`, ({ engine, principal, q }) => IF.series(engine, principal, q.get('name') ?? '', { sinceMs: Number(q.get('sinceMs') ?? 3600000), bucketMs: Number(q.get('bucketMs') ?? 60000) })),
    R('GET', `${FP}/health`, ({ engine, principal }) => IF.health(engine, principal)), R('GET', `${FP}/hosting`, ({ engine, principal }) => IF.hosting(engine, principal)), R('GET', `${FP}/data`, ({ engine, principal }) => IF.dataCenter(engine, principal)), R('POST', `${FP}/integrity`, ({ engine, principal }) => IF.integrity(engine, principal)),
    R('GET', `${FP}/alerts`, ({ engine, principal }) => ({ rules: IF.evaluateAlerts(engine, principal), events: IF.alertEvents(engine, principal) })), R('POST', `${FP}/alerts/evaluate`, ({ engine, principal }) => IF.evaluateAlerts(engine, principal, { record: true })), R('POST', `${FP}/alerts/${K}`, ({ engine, principal, m, b }) => IF.putAlert(engine, principal, m[1], b)),
    R('GET', `${FP}/hosts`, ({ engine, principal }) => IF.hosts(engine, principal)), R('POST', `${FP}/hosts/${K}`, ({ engine, principal, m, b }) => IF.putHost(engine, principal, m[1], b)),
    R('GET', `${FP}/domains`, ({ engine, principal }) => IF.domains(engine, principal)), R('POST', `${FP}/domains/${K}`, ({ engine, principal, m, b }) => IF.putDomain(engine, principal, m[1], b)), R('GET', `${FP}/domains/${K}/plan`, ({ engine, principal, m }) => IF.dnsPlan(engine, principal, m[1])), R('POST', `${FP}/domains/${K}/check`, ({ engine, principal, m, b }) => IF.checkDns(engine, principal, m[1], b.observed)),
    R('POST', `${FP}/mail/check`, ({ engine, principal, b }) => { engine._assert(principal, 'infra.read', { orgId: principal.orgId }); return IF.mailCheck(b); }),
    R('GET', `${FP}/migrations`, ({ engine, principal }) => IF.migrations(engine, principal)), R('POST', `${FP}/migrations/${K}`, ({ engine, principal, m, b }) => IF.putMigration(engine, principal, m[1], b)), R('POST', `${FP}/migrations/${K}/advance`, ({ engine, principal, m, b }) => IF.advanceMigration(engine, principal, m[1], b.to, { evidence: b.evidence })),
    R('GET', `${FP}/finops`, ({ engine, principal }) => IF.finops(engine, principal)), R('POST', `${FP}/finops/budget`, ({ engine, principal, b }) => IF.setBudget(engine, principal, b.projectId, b.ceiling)),
    // ---- Custodia ----
    R('GET', `${CP}/usage`, ({ engine, principal }) => CU.usage(engine, principal)), R('POST', `${CP}/quota`, ({ engine, principal, b }) => CU.setQuota(engine, principal, b.bytes)),
    R('GET', `${CP}/files`, ({ engine, principal }) => CU.files(engine, principal)), R('POST', `${CP}/files/${K}`, ({ engine, principal, m, b }) => CU.putFile(engine, principal, m[1], b), 8_000_000), R('GET', `${CP}/files/${K}`, ({ engine, principal, m, q }) => CU.getFile(engine, principal, m[1], { version: q.get('version') })), R('POST', `${CP}/files/${K}/remove`, ({ engine, principal, m }) => CU.removeFile(engine, principal, m[1])),
    R('GET', `${CP}/backups`, ({ engine, principal }) => CU.backupList(engine, principal)), R('POST', `${CP}/backups`, ({ engine, principal }) => CU.backupCreate(engine, principal)), R('GET', `${CP}/backups/(bk-[0-9T]+-[a-f0-9]{4})/verify`, ({ engine, principal, m }) => CU.backupVerify(engine, principal, m[1])), R('POST', `${CP}/backups/(bk-[0-9T]+-[a-f0-9]{4})/restore-check`, ({ engine, principal, m }) => CU.backupRestoreCheck(engine, principal, m[1])), R('POST', `${CP}/backups/prune`, ({ engine, principal, b }) => CU.backupPrune(engine, principal, b.keep)),
    R('GET', `${CP}/drive`, ({ engine, principal }) => CU.driveRecords(engine, principal)), R('POST', `${CP}/drive/import`, ({ engine, principal }) => CU.importDriveManifests(engine, principal)), R('POST', `${CP}/drive/${K}`, ({ engine, principal, m, b }) => CU.putDriveRecord(engine, principal, m[1], b)), R('POST', `${CP}/drive/${K}/verify`, ({ engine, principal, m, b }) => CU.verifyDriveRecord(engine, principal, m[1], b.sha256)),
    R('GET', `${CP}/docs`, ({ engine, principal }) => CU.docs(engine, principal)), R('GET', `${CP}/docs/${K}`, ({ engine, principal, m }) => CU.doc(engine, principal, m[1])), R('POST', `${CP}/docs/${K}`, ({ engine, principal, m, b }) => CU.putDoc(engine, principal, m[1], b)), R('POST', `${CP}/docs/${K}/advance`, ({ engine, principal, m, b }) => CU.advanceDoc(engine, principal, m[1], b.to)), R('GET', `${CP}/docs/${K}/history`, ({ engine, principal, m }) => CU.docHistory(engine, principal, m[1])), R('GET', `${CP}/docs/${K}/diff`, ({ engine, principal, m, q }) => CU.diffVersions(engine, principal, 'idoc', m[1], q.get('from'), q.get('to'))),
    R('GET', `${CP}/prompts`, ({ engine, principal }) => CU.prompts(engine, principal)), R('POST', `${CP}/prompts/${K}`, ({ engine, principal, m, b }) => CU.putPrompt(engine, principal, m[1], b)), R('POST', `${CP}/prompts/${K}/advance`, ({ engine, principal, m, b }) => CU.advancePrompt(engine, principal, m[1], b.to)), R('POST', `${CP}/prompts/${K}/render`, ({ engine, principal, m, b }) => CU.renderPrompt(engine, principal, m[1], b.vars ?? {})), R('GET', `${CP}/prompts/${K}/diff`, ({ engine, principal, m, q }) => CU.diffVersions(engine, principal, 'iprompt', m[1], q.get('from'), q.get('to'))),
    R('GET', `${CP}/pages`, ({ engine, principal }) => CU.pages(engine, principal)), R('GET', `${CP}/pages/${K}`, ({ engine, principal, m }) => CU.page(engine, principal, m[1])), R('POST', `${CP}/pages/${K}`, ({ engine, principal, m, b }) => CU.putPage(engine, principal, m[1], b)), R('GET', `${CP}/pages/${K}/readers`, ({ engine, principal, m }) => CU.pageReaders(engine, principal, m[1])),
    R('POST', `${CP}/recall`, ({ engine, principal, b }) => CU.recall(engine, principal, b.q, { limit: b.limit, kinds: b.kinds })),
    // ---- Seguranca e privacidade ----
    R('GET', `${SP}/overview`, ({ engine, principal }) => SC.overview(engine, principal)), R('GET', `${SP}/posture`, ({ engine, principal }) => SC.posture(engine, principal)), R('GET', `${SP}/identity`, ({ engine, principal }) => SC.identity(engine, principal)), R('POST', `${SP}/identity/(\\w[\\w.-]*)/revoke-sessions`, ({ engine, principal, m }) => SC.revokeUserSessions(engine, principal, m[1])), R('GET', `${SP}/access-matrix`, ({ engine, principal }) => SC.accessMatrix(engine, principal)),
    R('GET', `${SP}/policies`, ({ engine, principal }) => SC.policies(engine, principal)), R('POST', `${SP}/policies/${K}`, ({ engine, principal, m, b }) => SC.putPolicy(engine, principal, m[1], b)), R('POST', `${SP}/policies/${K}/enforce`, ({ engine, principal, m, b }) => SC.enforcePolicy(engine, principal, m[1], b?.on !== false)), R('POST', `${SP}/simulate`, ({ engine, principal, b }) => SC.simulate(engine, principal, b)),
    R('GET', `${SP}/findings`, ({ engine, principal }) => SC.findings(engine, principal)), R('POST', `${SP}/findings/sync`, ({ engine, principal }) => SC.syncFindings(engine, principal)), R('POST', `${SP}/findings/${K}`, ({ engine, principal, m, b }) => SC.putFinding(engine, principal, m[1], b)), R('POST', `${SP}/findings/${K}/status`, ({ engine, principal, m, b }) => SC.setFinding(engine, principal, m[1], b.to, b)),
    R('GET', `${SP}/incidents`, ({ engine, principal }) => SC.incidents(engine, principal)), R('POST', `${SP}/incidents/${K}`, ({ engine, principal, m, b }) => SC.openIncident(engine, principal, m[1], b)), R('POST', `${SP}/incidents/${K}/advance`, ({ engine, principal, m, b }) => SC.advanceIncident(engine, principal, m[1], b.to, b.note)),
    R('GET', `${SP}/audit/report`, ({ engine, principal, q }) => SC.auditReport(engine, principal, { sinceMs: Number(q.get('sinceMs') ?? 604800000) })), R('POST', `${SP}/audit/export`, ({ engine, principal, b }) => SC.auditExport(engine, principal, b), 200_000),
    R('GET', `${SP}/retention`, ({ engine, principal }) => SC.retentionRun(engine, principal, { dryRun: true })), R('POST', `${SP}/retention/run`, ({ engine, principal, b }) => SC.retentionRun(engine, principal, { dryRun: b.dryRun !== false })), R('POST', `${SP}/retention/${K}`, ({ engine, principal, m, b }) => SC.putRetention(engine, principal, m[1], b)),
    R('GET', `${SP}/privacy/ropa`, ({ engine, principal }) => SC.ropa(engine, principal)), R('POST', `${SP}/privacy/activities/${K}`, ({ engine, principal, m, b }) => SC.putActivity(engine, principal, m[1], b)),
    R('GET', `${SP}/privacy/requests`, ({ engine, principal }) => SC.dsrs(engine, principal)), R('POST', `${SP}/privacy/requests/${K}`, ({ engine, principal, m, b }) => SC.openDsr(engine, principal, m[1], b)), R('POST', `${SP}/privacy/requests/${K}/fulfil`, ({ engine, principal, m, b }) => SC.fulfilDsr(engine, principal, m[1], b)),
  ];
}

const EP = '/api/events'; const WP = '/api/workflow'; const XP = '/api/studio3';
function routesStudios(R) {
  const L = (fn) => ({ engine, principal, m, b, q }) => fn(engine, principal, m, b, q);
  return [
    // ---- Event Engine ----
    R('POST', `${EP}/publish`, L((e, p, m, b) => EV.publish(e, p, b.topic, b.payload, { idempotencyKey: b.idempotencyKey }))), R('GET', `${EP}/recent`, L((e, p, m, b, q) => EV.recent(e, p, { topic: q.get('topic') ?? undefined, limit: q.get('limit') ?? 50 }))),
    R('GET', `${EP}/subscriptions`, L((e, p) => EV.subs(e, p))), R('POST', `${EP}/subscriptions/${K}`, L((e, p, m, b) => EV.putSub(e, p, m[1], b))),
    R('GET', `${EP}/deliveries`, L((e, p, m, b, q) => EV.deliveries(e, p, { status: q.get('status') ?? undefined }))), R('POST', `${EP}/dispatch`, L((e, p, m, b) => EV.dispatch(e, p, { limit: b?.limit }))), R('POST', `${EP}/deliveries/([0-9a-z_-]+)/replay`, L((e, p, m) => EV.replay(e, p, m[1]))), R('GET', `${EP}/stats`, L((e, p) => EV.stats(e, p))),
    // ---- Workflow / Automation ----
    R('GET', `${WP}/definitions`, L((e, p) => EV.workflows(e, p))), R('POST', `${WP}/definitions/${K}/status`, L((e, p, m, b) => EV.setWorkflowStatus(e, p, m[1], b.status))), R('POST', `${WP}/definitions/${K}`, L((e, p, m, b) => EV.putWorkflow(e, p, m[1], b))),
    R('POST', `${WP}/definitions/${K}/run`, L((e, p, m, b) => EV.startRun(e, p, m[1], { trigger: b?.trigger ?? {}, test: !!b?.test }))), R('GET', `${WP}/runs`, L((e, p) => EV.runs(e, p))), R('POST', `${WP}/runs/(run-[a-z0-9]+)/decide`, L((e, p, m, b) => EV.decideRun(e, p, m[1], !!b.approve))),
    R('GET', `${WP}/automations`, L((e, p) => EV.automations(e, p))), R('POST', `${WP}/automations/${K}/status`, L((e, p, m, b) => EV.setAutomation(e, p, m[1], !!b.on))), R('POST', `${WP}/automations/${K}/run`, L((e, p, m) => EV.runAutomation(e, p, m[1]))), R('POST', `${WP}/automations/${K}`, L((e, p, m, b) => EV.putAutomation(e, p, m[1], b))), R('POST', `${WP}/tick`, L((e, p) => EV.tick(e, p))),
    // ---- Estudios ----
    R('GET', `${XP}/db/models`, L((e, p) => S3.models(e, p))), R('POST', `${XP}/db/models/${K}/verify`, L((e, p, m) => S3.verifyModel(e, p, m[1]))), R('POST', `${XP}/db/models/${K}/query`, L((e, p, m, b) => S3.queryModel(e, p, m[1], b.sql))), R('GET', `${XP}/db/models/${K}/ddl`, L((e, p, m, b, q) => S3.modelDdl(e, p, m[1], q.get('dialect') ?? 'sqlite'))), R('GET', `${XP}/db/models/${K}/diff`, L((e, p, m, b, q) => S3.modelDiff(e, p, m[1], q.get('from'), q.get('to')))), R('POST', `${XP}/db/models/${K}`, L((e, p, m, b) => S3.putModel(e, p, m[1], b))),
    R('GET', `${XP}/plugins`, L((e, p) => S3.plugins(e, p))), R('POST', `${XP}/plugins/${K}/test`, L((e, p, m) => S3.testPlugin(e, p, m[1]))), R('POST', `${XP}/plugins/${K}/status`, L((e, p, m, b) => S3.advancePlugin(e, p, m[1], b.to))), R('POST', `${XP}/plugins/${K}/run`, L((e, p, m, b) => S3.runPlugin(e, p, m[1], b.hook ?? 'transform', b.input))), R('POST', `${XP}/plugins/${K}`, L((e, p, m, b) => S3.putPlugin(e, p, m[1], b))),
    R('GET', `${XP}/systems`, L((e, p) => S3.systems(e, p))), R('GET', `${XP}/systems/${K}/readiness`, L((e, p, m) => S3.readiness(e, p, m[1]))), R('POST', `${XP}/systems/${K}/bundle`, L((e, p, m) => S3.bundle(e, p, m[1]))), R('POST', `${XP}/systems/${K}`, L((e, p, m, b) => S3.putSystem(e, p, m[1], b))),
    R('GET', `${XP}/tickets`, L((e, p) => S3.tickets(e, p))), R('POST', `${XP}/tickets/${K}/check`, L((e, p, m) => S3.checkTicket(e, p, m[1]))), R('POST', `${XP}/tickets/${K}/criteria/(c\\d+)`, L((e, p, m, b) => S3.setCriterion(e, p, m[1], m[2], b))), R('POST', `${XP}/tickets/${K}/status`, L((e, p, m, b) => S3.advanceTicket(e, p, m[1], b.to))), R('POST', `${XP}/tickets/${K}`, L((e, p, m, b) => S3.putTicket(e, p, m[1], b)), 1_000_000),
    R('GET', `${XP}/contexts`, L((e, p) => S3.contexts(e, p))), R('GET', `${XP}/contexts/${K}/assemble`, L((e, p, m) => S3.assemble(e, p, m[1]))), R('POST', `${XP}/contexts/${K}`, L((e, p, m, b) => S3.putContext(e, p, m[1], b))),
    R('GET', `${XP}/design-system`, L((e, p) => S3.designSystem(e, p))), R('GET', `${XP}/executive`, L((e, p) => S3.executive(e, p))),
    R('GET', `${XP}/publish/gates`, L((e, p) => S3.gates(e, p))), R('GET', `${XP}/publish/releases`, L((e, p) => S3.releases(e, p))), R('POST', `${XP}/publish/releases/${K}/approve`, L((e, p, m) => S3.approveRelease(e, p, m[1]))), R('POST', `${XP}/publish/releases/${K}`, L((e, p, m, b) => S3.proposeRelease(e, p, m[1], b))),
    R('POST', `${XP}/agent-tools/seed`, L((e, p) => S3.seedAgentTools(e, p))),
  ];
}

const B4 = '/api/b4'; const EN = '(sandbox|testing|staging)'; const CID = '(cts_[0-9a-f]+)'; const CMD = '(ctc_[0-9a-f]+)';
function routesB4(R) {
  const L = (fn) => ({ engine, principal, m, b, q }) => fn(engine, principal, m, b, q);
  return [
    // ---- Cloud Terminal Engine (05-06) ----
    R('POST', `${B4}/cterm/sessions`, L((e, p, m, b) => CT.openSession(e, p, b.projectId, { branch: b.branch }))), R('GET', `${B4}/cterm/sessions`, L((e, p, m, b, q) => CT.listSessions(e, p, { projectId: q.get('projectId') ?? undefined }))),
    R('GET', `${B4}/cterm/sessions/${CID}`, L((e, p, m) => CT.getSession(e, p, m[1]))), R('POST', `${B4}/cterm/sessions/${CID}/commands`, L((e, p, m, b) => CT.submit(e, p, m[1], { command: b.command }))),
    R('GET', `${B4}/cterm/sessions/${CID}/output`, L((e, p, m, b, q) => CT.output(e, p, m[1], { after: q.get('after') ?? 0 }))), R('POST', `${B4}/cterm/sessions/${CID}/commands/${CMD}/cancel`, L((e, p, m) => CT.cancel(e, p, m[1], m[2]))),
    R('POST', `${B4}/cterm/sessions/${CID}/close`, L((e, p, m) => CT.closeSession(e, p, m[1]))), R('GET', `${B4}/cterm/processes`, L((e, p) => CT.processes(e, p))), R('GET', `${B4}/cterm/stats`, L((e, p) => CT.engineStats(e, p))),
    // ---- Ambientes independentes (07-05/06/07) ----
    R('GET', `${B4}/envs/profiles`, L((e, p) => E4.profiles(e, p))), R('POST', `${B4}/envs/profiles/${EN}`, L((e, p, m, b) => E4.putProfile(e, p, m[1], b))), R('GET', `${B4}/envs/profiles/${EN}/history`, L((e, p, m) => E4.profileHistory(e, p, m[1]))),
    R('GET', `${B4}/envs/independence`, L((e, p, m, b, q) => E4.independence(e, p, q.get('projectId')))), R('POST', `${B4}/envs/${EN}/probe`, L((e, p, m, b) => E4.probeIsolation(e, p, b.projectId, m[1]))), R('GET', `${B4}/envs/${EN}/url`, L((e, p, m, b, q) => E4.urlFor(e, p, q.get('projectId'), m[1]))),
    // ---- Roteador de IA (Ollama local + OpenRouter gratuito) e Missões de agentes ----
    // ---- Conectores externos (item 05): S3 SigV4, GitHub, Drive ----
    R('GET', `${FP}/prometheus`, L((e, p) => COL.exposition(e, p))), R('POST', `${FP}/collect`, L((e, p) => { e._assert(p, 'infra.write', { orgId: p.orgId }); return COL.collect(e); })),
    R('POST', `${B4}/dist/receive`, L((e, p, m, b) => receiveDistribution(e, p, b ?? {})), 30_000_000),
    R('GET', `${B4}/ext`, L((e, p) => XC.status(e, p))), R('POST', `${B4}/ext/config/(s3|github|drive)`, L((e, p, m, b) => XC.putConfig(e, p, m[1], b ?? {}))),
    R('GET', `${B4}/ext/s3/replicas`, L((e, p) => XC.replicas(e, p))), R('POST', `${B4}/ext/s3/ping`, L((e, p) => XC.s3Ping(e, p))),
    R('POST', `${B4}/ext/s3/replicate`, L((e, p, m, b) => XC.replicate(e, p, b.file, { version: b.version }))), R('POST', `${B4}/ext/s3/replicas/([a-z0-9-]+)/verify`, L((e, p, m) => XC.verifyReplica(e, p, m[1]))),
    R('POST', `${B4}/ext/s3/replicas/([a-z0-9-]+)/restore`, L((e, p, m) => XC.restoreReplica(e, p, m[1]))), R('POST', `${B4}/ext/s3/replicas/([a-z0-9-]+)/delete`, L((e, p, m) => XC.deleteReplica(e, p, m[1]))),
    R('POST', `${B4}/ext/github/push`, L((e, p, m, b) => XC.githubPush(e, p, b ?? {}))), R('POST', `${B4}/ext/drive/upload`, L((e, p, m, b) => XC.driveUpload(e, p, b ?? {}))), R('GET', `${B4}/ext/pushes`, L((e, p) => XC.pushes(e, p))),
    R('GET', `${B4}/ai/router`, L(async (e, p) => AIR.status(e, p))), R('POST', `${B4}/ai/router/config`, L((e, p, m, b) => AIR.putConfig(e, p, b))),
    R('GET', `${B4}/missions`, L((e, p) => MI.missions(e, p))), R('GET', `${B4}/missions/${K}`, L((e, p, m) => MI.mission(e, p, m[1]))), R('GET', `${B4}/missions/${K}/history`, L((e, p, m) => MI.missionHistory(e, p, m[1]))),
    R('POST', `${B4}/missions/${K}`, L((e, p, m, b) => MI.putMission(e, p, m[1], b))), R('POST', `${B4}/missions/${K}/run`, L((e, p, m, b) => MI.run(e, p, m[1], { maxTurns: b.maxTurns }))), R('POST', `${B4}/missions/${K}/decide`, L((e, p, m, b) => MI.decide(e, p, m[1], b))),
    R('POST', `${B4}/missions/${K}/state`, L((e, p, m, b) => MI.setState(e, p, m[1], b.to))), R('POST', `${B4}/missions/${K}/resume`, L((e, p, m) => MI.resume(e, p, m[1]))), R('GET', `${B4}/agent-memory`, L((e, p) => MI.memory(e, p))),
    // ---- Site Studio (09-01) ----
    R('GET', `${B4}/site/sections`, L((e, p) => SS.sections(e, p))), R('POST', `${B4}/site/sections/seed`, L((e, p) => SS.seedSections(e, p))), R('POST', `${B4}/site/sections/${K}`, L((e, p, m, b) => SS.putSection(e, p, m[1], b))),
    R('GET', `${B4}/site/sites`, L((e, p) => SS.sites(e, p))), R('GET', `${B4}/site/sites/${K}`, L((e, p, m) => SS.site(e, p, m[1]))), R('POST', `${B4}/site/sites/${K}`, L((e, p, m, b) => SS.putSite(e, p, m[1], b)), 1_000_000),
    R('GET', `${B4}/site/sites/${K}/history`, L((e, p, m) => SS.siteHistory(e, p, m[1]))), R('GET', `${B4}/site/sites/${K}/audit`, L((e, p, m) => SS.audit(e, p, m[1]))), R('GET', `${B4}/site/sites/${K}/seo/([a-z0-9-]{1,41})`, L((e, p, m) => SS.suggestSeo(e, p, m[1], m[2]))),
    R('GET', `${B4}/site/sites/${K}/domain-plan`, L((e, p, m) => SS.domainPlan(e, p, m[1]))), R('POST', `${B4}/site/sites/${K}/publish`, L((e, p, m, b) => SS.publish(e, p, m[1], { environment: b.environment, operationId: b.operationId }))),
  ];
}

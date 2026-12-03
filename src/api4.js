// Rotas do Bloco 3 (Architecture Center, Marketing Factory, Integration Center, custodia, infraestrutura, seguranca, estudios).
import * as ARC from './arch.js';
import * as MK from './marketing.js';
import * as IG from './integ3.js';

const AR = '/api/architecture';
export const routes4 = (R) => [
  ...routesMkt(R), ...routesInt(R),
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

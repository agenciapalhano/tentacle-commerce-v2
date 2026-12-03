// Gera backlog/route-registry.json: registro canonico Capacidade -> NAV-ID -> controle -> rota -> destino -> componente -> API -> permissao -> retorno.
// Entradas: backlog/nav-canonical.json (ANEXO R01 + DET R02), backlog/capabilities.json, rotas reais do servidor (collectRoutes) e SYSTEMS.
import fs from 'node:fs';
import { collectRoutes } from '../docgen/extract.mjs';
import { SYSTEMS } from '../docgen/systems.mjs';

const N = JSON.parse(fs.readFileSync('backlog/nav-canonical.json', 'utf8'));
const CAPS = JSON.parse(fs.readFileSync('backlog/capabilities.json', 'utf8'));
const capState = Object.fromEntries(CAPS.map((c) => [c.id, c]));
const SLUGS = { 'Design & Creative Factory': 'factory', 'Painel central': 'painel-central' };
const slug0 = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/&/g, 'e').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const slug = (s) => SLUGS[s] ?? slug0(s);

// Centrais (superficies hospedeiras). kind: ambiente = experiencia independente; area = area interna de uma central; editor = editor especializado; motor = opera pela central hospedeira.
const CENTRALS = [
  { key: 'painel', name: 'Painel Geral', icon: 'painel', caps: ['07-01', '07-02', '01-05', '01-06'] },
  { key: 'ambientes', name: 'Ambientes', icon: 'ambientes', caps: ['07-05', '07-07', '07-06', '07-08'] },
  { key: 'organizacao', name: 'Organização e segurança', icon: 'escudo', caps: ['01-04', '07-04', '01-01', '01-02', '01-03', '01-08', '01-09', '01-07'] },
  { key: 'code', name: 'Code Workspace', icon: 'codigo', caps: ['02-02', '02-03', '02-04', '02-05', '02-06', '02-07', '02-08', '02-09', '02-10', '02-11', '02-12', '02-13'] },
  { key: 'ia', name: 'AI Workspace', icon: 'chat', caps: ['02-01'] },
  { key: 'profissionais', name: 'Profissionais e trabalho', icon: 'equipe', caps: ['03-01', '03-02', '03-03', '03-04', '03-05', '03-06', '03-07', '03-08'] },
  { key: 'integracoes', name: 'Integration Center', icon: 'plug', caps: ['04-01', '04-02', '04-03', '04-04', '04-05', '04-06', '04-07', '04-08', '04-09'] },
  { key: 'infra', name: 'Infraestrutura', icon: 'servidor', caps: ['05-01', '05-02', '05-03', '05-04', '05-05', '05-06', '05-07', '05-08', '05-09', '05-10', '05-11', '05-12'] },
  { key: 'custodia', name: 'Custódia e conhecimento', icon: 'cofre', caps: ['06-01', '06-02', '06-03', '06-04', '06-05', '06-06', '06-07'] },
  { key: 'arquitetura', name: 'Architecture Center', icon: 'mapa', caps: ['07-03'] },
  { key: 'design', name: 'Design & Creative Factory', icon: 'paleta', caps: ['08-01', '08-02', '08-03', '08-04', '08-05', '08-06', '08-07', '08-08', '08-09', '08-10', '08-11', '08-12', '08-13', '08-14', '08-15'] },
  { key: 'sites', name: 'Site Studio', icon: 'site', caps: ['09-01'] },
  { key: 'commerce', name: 'Commerce Studio', icon: 'loja', caps: ['09-02', '09-05', '09-04', '09-03', '09-06'] },
  { key: 'marketing', name: 'Marketing Factory', icon: 'megafone', caps: ['10-01', '10-02', '10-03', '10-04', '10-05', '10-06', '10-07'] },
];
const CAP_PATH = { '07-01': '', '07-05': 'sandbox', '07-06': 'staging', '07-07': 'testing' }; // path especial dentro da central
const ENV_OF = { '07-05': 'sandbox', '07-06': 'staging', '07-07': 'testing' };
// Visoes legadas (existentes no painel) por capacidade; a primeira e a visao-home da capacidade.
const LEGACY = {
  '07-01': ['overview', 'import'], '01-05': ['projects'], '01-06': ['ptree'], '02-02': ['workspace'], '02-04': ['factory'], '07-07': ['tests', 'envcfg-testing'], '07-04': ['seccenter', 'security'], '01-04': ['org'],
  '04-01': ['integrations', 'cs-integrations'], '04-05': ['vault'], '04-02': ['connb'], '04-03': ['apic'], '04-04': ['gateway'], '04-06': ['mcpg'], '04-07': ['tech'], '04-08': ['lib'], '04-09': ['mktp'], '06-02': ['repos'], '03-07': ['work', 'new'], '03-01': ['agentf', 'team'], '03-02': ['skillc', 'skills'],
  '09-02': ['cs-home', 'cs-projects', 'commerce'], '09-05': ['cs-editor'], '09-04': ['cs-themes'], '09-03': ['cs-checkout'], '09-06': ['cs-apps'], '08-01': ['ds-home'],
  '05-11': ['runtime'],
  '02-06': ['st-panel'], '02-07': ['st-module'], '02-10': ['st-api'], '08-04': ['st-ux'], '02-09': ['chat'], '06-03': ['versions'], '05-05': ['termc'], '03-08': ['aiorch', 'airouter'], '07-03': ['arch'], '05-01': ['infra'], '05-02': ['hosting'], '05-03': ['storage'], '05-04': ['datac'], '05-07': ['domainc'], '05-08': ['mailc'], '05-09': ['migr'], '05-10': ['backup'], '05-12': ['finops'], '06-01': ['drivem'], '06-04': ['docc'], '06-05': ['recall'], '06-06': ['promptc'], '06-07': ['intranet'], '01-01': ['ident'], '01-02': ['secpol'], '01-03': ['privacy'], '01-09': ['auditc'], '10-01': ['mkt'], '10-02': ['brand'], '10-03': ['creative'], '10-04': ['mktan'], '10-05': ['seo'], '10-06': ['crm'], '10-07': ['media'],
  '08-02': ['ds-ds-02'], '08-03': ['ds-ds-03'], '08-05': ['ds-ds-05'], '08-06': ['ds-ds-06'], '08-07': ['ds-ds-07'], '08-08': ['ds-ds-08'], '08-09': ['ds-ds-09'], '08-10': ['ds-ds-10'], '08-11': ['ds-ds-11'], '08-12': ['ds-ds-12'], '08-13': ['ds-ds-13'], '08-14': ['ds-ds-14'], '08-15': ['ds-ds-15'],
  '01-08': ['events'], '02-13': ['wfs'], '02-12': ['auto'], '02-11': ['dbs'], '02-08': ['plug'], '02-05': ['sysb'], '02-03': ['mdev'], '02-01': ['aiws'], '01-07': ['dsys'], '07-02': ['exec'], '07-08': ['pubc'],
  '05-06': ['cterm'], '07-05': ['envcfg-sandbox'], '07-06': ['envcfg-staging'], '09-01': ['sitest'],
  '03-03': ['train'], '03-04': ['assign'], '03-05': ['superv'], '03-06': ['evalc'],
};
const VIEW_LABEL = { airouter: 'Roteador de IA e missões', cterm: 'Sessões do Cloud Terminal', 'envcfg-sandbox': 'Sandbox — recursos e configuração', 'envcfg-staging': 'Staging — recursos e configuração', 'envcfg-testing': 'Testing — recursos e configuração', sitest: 'Site Studio', overview: 'Visão geral', import: 'Importação universal', workspace: 'Code Workspace', factory: 'Project Factory', ptree: 'Product Tree', envs: 'Ambientes (racks e promoção)', runtime: 'Execução dos ambientes', approvals: 'Fila de decisões', security: 'Auditoria e alertas', org: 'Dados da organização', integrations: 'Conexões', 'cs-integrations': 'Catálogo de integrações', vault: 'Cofre de credenciais', repos: 'Repositórios privados', projects: 'Registro de projetos', work: 'Trabalhos', new: 'Novo trabalho', tests: 'Matriz de testes', team: 'Profissionais', skills: 'Skills e ferramentas', 'cs-home': 'Início do Commerce Studio', 'cs-projects': 'Projetos de loja', 'cs-editor': 'Editor visual', 'cs-themes': 'Biblioteca de temas', 'cs-checkout': 'Checkout Studio', 'cs-apps': 'App Store', commerce: 'Operação da loja (teste)', 'ds-home': 'Documentos e ambientes', 'st-module': 'Module Studio', 'st-api': 'API Studio', 'st-panel': 'Panel Studio', 'st-ux': 'UI/UX Studio', chat: 'Chat Studio', versions: 'Version Center', termc: 'Terminal Center', aiorch: 'AI Orchestrator', arch: 'Architecture Center', infra: 'Infrastructure Center', hosting: 'Hosting Center', storage: 'Storage Center', datac: 'Data Center', domainc: 'Domain Center', mailc: 'Mail Center', migr: 'Migration Center', backup: 'Backup & Recovery', finops: 'AI FinOps', drivem: 'Drive Manager', docc: 'Document Center', recall: 'Recall AI', promptc: 'Prompt Center', intranet: 'Intranet', seccenter: 'Security Center', ident: 'Identity Core', secpol: 'Security Core', privacy: 'Privacy & Compliance', auditc: 'Audit Engine', connb: 'Connector Builder', apic: 'API Center', gateway: 'API Gateway', mcpg: 'MCP Gateway', tech: 'Technology Center', lib: 'Biblioteca universal', mktp: 'Marketplace privado', mkt: 'Marketing Factory', brand: 'Brand Center', creative: 'Creative Studio', mktan: 'Marketing Analytics', seo: 'SEO e conteúdo', crm: 'CRM e relacionamento', media: 'Mídia e campanhas', agentf: 'Agent Factory', skillc: 'Skill Center', train: 'Training Center', assign: 'Team Assignment', superv: 'Supervision Center', evalc: 'Evaluation Center', events: 'Event Engine', 'ds-ds-02': 'Brand Studio', 'ds-ds-03': 'Graphic Studio', 'ds-ds-05': 'Image Studio', 'ds-ds-06': 'Web Design', 'ds-ds-07': 'Video Studio', 'ds-ds-08': 'Motion Studio', 'ds-ds-09': '3D Studio', 'ds-ds-10': 'Audio Studio', 'ds-ds-11': 'Social Design', 'ds-ds-12': 'Presentation Studio', 'ds-ds-13': 'Campaign Studio', 'ds-ds-14': 'Template Studio', 'ds-ds-15': 'Prototype Studio', wfs: 'Workflow Studio', auto: 'Automation Studio', dbs: 'Database Studio', plug: 'Plugin Studio', sysb: 'System Builder', mdev: 'Manual Development Studio', aiws: 'AI Workspace', dsys: 'Design System', exec: 'Painel executivo', pubc: 'Publish Center' };
// Superficie conforme MASTER secao 2 (classificacao heuristica pelo campo "Entrada/hospedagem" do ANEXO).
const surfaceOf = (host, capId) => {
  if (/^Motor|motor/.test(host)) return 'motor';
  if (/Ambiente independente|Sistema|Portal|Estúdio|Estação|Central|Catálogo|Construtor|Biblioteca|Área de|Cadastro|Página|Painel/.test(host)) {
    if (/^(Estúdio|Construtor)/.test(host) || /Área de web/.test(host)) return 'editor';
    if (/^(Sistema|Ambiente independente|Portal|Sistema próprio)/.test(host)) return 'ambiente_proprio';
    return 'area_interna';
  }
  return 'area_interna';
};
// Aliases de destino textual -> capacidade (para ligar NAV-ID a rota destino; inferencia marcada).
const ALIAS = [
  ['security center', '07-04'], ['identidade e acesso', '01-01'], ['painel geral', '07-01'], ['work center', '03-07'], ['version center', '06-03'], ['publish center', '07-08'],
  ['product tree', '01-06'], ['project registry', '01-05'], ['organization registry', '01-04'], ['repository center', '06-02'], ['drive manager', '06-01'], ['document center', '06-04'],
  ['integration center', '04-01'], ['credential engine', '04-05'], ['api center', '04-03'], ['connector builder', '04-02'], ['agent factory', '03-01'], ['skill center', '03-02'],
  ['prompt center', '06-06'], ['testing center', '07-07'], ['architecture center', '07-03'], ['code workspace', '02-02'], ['audit engine', '01-09'], ['backup & recovery', '05-10'],
  ['hosting center', '05-02'], ['infrastructure', '05-01'], ['domain center', '05-07'], ['terminal center', '05-05'], ['data center', '05-04'], ['database studio', '02-11'],
  ['theme studio', '09-04'], ['checkout studio', '09-03'], ['store builder', '09-05'], ['commerce studio', '09-02'], ['site studio', '09-01'], ['marketing factory', '10-01'],
  ['design studio', '08-01'], ['sandbox', '07-05'], ['staging', '07-06'], ['testing', '07-07'], ['ai orchestrator', '03-08'], ['recall ai', '06-05'], ['intranet', '06-07'],
];
const capNameIdx = CAPS.map((c) => [c.name.toLowerCase(), c.id.slice(8)]);
const destCap = (txt) => { const t = txt.toLowerCase(); let best = null; for (const [k, id] of [...ALIAS, ...capNameIdx]) { if (t.includes(k) && (!best || k.length > best[0].length)) best = [k, id]; } return best ? best[1] : null; };

// ---- rotas ----
const centralOf = {}; const routes = [];
for (const c of CENTRALS) for (const id of c.caps) centralOf[id] = c.key;
const apis = collectRoutes();
const sysOf = (id) => SYSTEMS.filter((s) => s.caps.includes(id));
const capRouteKey = (id) => `cap.${id}`;
for (const cap of N.caps) {
  const id = cap.id.slice(8); const central = centralOf[id]; if (!central) throw new Error(`capacidade sem central: ${id}`);
  const seg = CAP_PATH[id] !== undefined ? CAP_PATH[id] : slug(cap.name);
  const base = central === 'ambientes' || (central === 'painel' && id === '07-01') ? (id === '07-01' ? '/tdc/painel' : `/tdc/ambientes/${seg}`) : `/tdc/${central}/${seg}`;
  const legacy = LEGACY[id] ?? []; const homeLegacy = !ENV_OF[id];
  const files = sysOf(id).flatMap((s) => s.files);
  const api = [...new Set(apis.filter((r) => files.includes(r.file)).map((r) => `${r.method} ${r.path}`))].slice(0, 40);
  const st = capState[cap.id];
  const entries = N.entries.filter((e) => e.cap === cap.id);
  routes.push({
    routeKey: capRouteKey(id), path: base, central, capabilityId: cap.id, name: cap.name, host: cap.host, surface: ENV_OF[id] ? 'ambiente_proprio' : surfaceOf(cap.host, id),
    homeView: homeLegacy ? legacy[0] ?? null : null, component: ENV_OF[id] ? 'env-shell' : legacy.length ? `legado:${legacy[0]}` : 'capability-page', env: ENV_OF[id] ?? null, legacyViews: legacy, api, perm: 'overview.read',
    implementation: st?.as_is ?? 'ausente', ui: legacy.length ? 'existente' : (files.length ? 'api_sem_tela' : 'ausente'), test: 'NOT_TESTED', homologation: 'nao_homologada',
    returnTo: '/tdc/painel', detail: !ENV_OF[id] && id !== '07-01', entries: entries.map((e) => e.navId),
  });
  routes.push({ routeKey: `cap.${id}.spec`, path: `${base}/especificacao`, central, capabilityId: cap.id, name: `${cap.name} — especificação e contrato`, component: 'capability-page', perm: 'overview.read', returnTo: base });
  for (const v of homeLegacy ? legacy.slice(1) : legacy) routes.push({ routeKey: `view.${v}`, path: `${base}/${v}`, central, capabilityId: cap.id, name: VIEW_LABEL[v] ?? v, component: `legado:${v}`, legacyView: v, ...(ENV_OF[id] ? { env: ENV_OF[id] } : {}), perm: 'overview.read', returnTo: base });
}
// ambientes independentes: paginas proprias por ambiente
const ENV_PAGES = [['visao-geral', 'Visão geral'], ['projetos', 'Projetos e versões'], ['execucao', 'Execução e logs'], ['historico', 'Histórico']];
for (const [id, env] of Object.entries(ENV_OF)) for (const [p, label] of ENV_PAGES) routes.push({ routeKey: `env.${env}.${p}`, path: `/tdc/ambientes/${env}/${p}`, central: 'ambientes', capabilityId: `TDC-CAP-${id}`, name: `${env[0].toUpperCase()}${env.slice(1)} — ${label}`, component: 'env-shell', env, perm: 'overview.read', returnTo: '/tdc/ambientes' });
routes.push({ routeKey: 'ambientes.seletor', path: '/tdc/ambientes', central: 'ambientes', name: 'Ambientes — seletor', component: 'legado:envs', legacyView: 'envs', perm: 'overview.read', returnTo: '/tdc/painel' });
routes.push({ routeKey: 'view.approvals', path: '/tdc/trabalho/aprovacoes', central: 'profissionais', capabilityId: 'TDC-CAP-03-07', name: 'Work Center — Aprovações', component: 'legado:approvals', legacyView: 'approvals', perm: 'overview.read', returnTo: '/tdc/profissionais/work-center' });
routes.push({ routeKey: 'central.index', path: '/tdc', central: 'painel', name: 'Mapa das centrais', component: 'central-index', perm: 'overview.read', returnTo: '/tdc/painel' });
for (const c of CENTRALS.filter((x) => !['painel', 'ambientes'].includes(x.key))) routes.push({ routeKey: `central.${c.key}`, path: `/tdc/${c.key}`, central: c.key, name: c.name, component: 'central-home', perm: 'overview.read', returnTo: '/tdc/painel' });

// ---- entradas NAV e controles ----
const routeOfCap = (id) => routes.find((r) => r.routeKey === capRouteKey(id));
const entries = N.entries.map((e) => {
  const id = e.cap.slice(8); const dc = destCap(e.destino); const r = routeOfCap(id);
  return { navId: e.navId, capabilityId: e.cap, label: e.label, routeKey: r.routeKey, actionKey: e.navId, origem: e.origem, acao: e.acao, destino: e.destino, destRouteKey: dc && routeOfCap(dc) ? capRouteKey(dc) : null, destInferred: !!dc, estadoHeuristico: e.estadoHeuristico, status: 'NOT_TESTED' };
});
const controls = N.controls.map((c) => {
  const e = entries.find((x) => x.navId === c.parent); const dc = destCap(c.destino);
  return { id: c.id, parent: c.parent, label: c.label, routeKey: e.routeKey, actionKey: c.id, destino: c.destino, destRouteKey: dc && routeOfCap(dc) ? capRouteKey(dc) : null, efeito: c.efeito, retorno: c.retorno, status: 'NOT_TESTED' };
});
const aliases = {};
for (const [id, vs] of Object.entries(LEGACY)) { const r = routeOfCap(id); vs.forEach((v, i) => { aliases[v] = i === 0 && !ENV_OF[id] ? r.path : `${r.path}/${v}`; }); }
aliases.envs = '/tdc/ambientes'; aliases.approvals = '/tdc/trabalho/aprovacoes';

const out = {
  schema: 'tdc.route-registry/1', fontes: N.fonte, centrals: CENTRALS.map((c) => ({ key: c.key, name: c.name, icon: c.icon, caps: c.caps.map((x) => `TDC-CAP-${x}`) })),
  routes, entries, controls, aliases,
  coverage: { capabilities: N.caps.length, entries: entries.length, controls: controls.length, routes: routes.length, withLegacyView: routes.filter((r) => r.routeKey.startsWith('cap.') && !r.routeKey.endsWith('.spec') && r.legacyViews?.length).length, entriesWithDest: entries.filter((e) => e.destRouteKey).length },
};
fs.writeFileSync(process.argv[2] ?? 'backlog/route-registry.json', JSON.stringify(out, null, 1));
console.log(JSON.stringify(out.coverage), 'aliases', Object.keys(aliases).length);

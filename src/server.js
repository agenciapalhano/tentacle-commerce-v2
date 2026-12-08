// API HTTP + painel estatico. Principal, papeis e escopo vem do BANCO a cada requisicao (sessao revogavel);
// nada sensivel e decidido no cliente. Erros publicos sao curtos, com ID de ocorrencia.
//
// CONTRATO PUBLICO DO CLIENTE (o que o navegador pode receber): dados da sessao do usuario (estado, tarefas,
// responsavel, status, erro publico, evidencia por nome/hash), e descricao publica do profissional
// (id, versao, status). NUNCA: prompts mestres, missao/limites internos, regras de orquestracao, segredos,
// configuracao de provedor, diagnostico interno. Ver docs/CONTRATO-PUBLICO.md.
import { gatewayCall } from './integ3.js';
import { listTree, createNode, renameNode, moveNode, deleteNode } from './producttree.js';
import * as WS from './workspace.js';
import * as TERM from './terminal.js';
import * as PX from './projectx.js';
import { createFromFactory, TEMPLATES } from './factory.js';
import { sourceStates } from './sources.js';
import { previewRemote, previewImport, getImport as getUniImport, listImports as listUniImports, confirmImport, cancelImport, runImport, recoverImports } from './importer.js';
import { match as match2, privateDownload } from './api2.js';
import { navigationFor, capabilityNav, resolvePath } from './navigation.js';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { authorize } from './authz.js';
import { boardProjection } from './state.js';
import { newId, sha256 } from './db.js';
import { authenticate, login, revokeSession, verifyMfa } from './identity.js';
import { audit, evaluateAlerts, listAudit } from './audit.js';
import { createProject, listProjects, getProject, promote, environments } from './registry.js';
import { overview, team, approvals } from './overview.js';
import { createRelease, listReleases, startRuntime, stopRuntime, runtimeStatus, runtimeLogs, rollbackRuntime } from './runtime.js';
import { respondOffer, startSession, getSession, quote as checkoutQuote, confirm as checkoutConfirm, receiveWebhook, fixtureDeliver, reconcile as checkoutReconcile, listAttempts, webhookInbox, refundOrder, getLedger, assignExperiment, createCoupon, saveLayout, layoutState, approveLayout, activateLayout, rollbackLayout, previewLayout, shippingQuote, compatibilityMatrix } from './checkout.js';
import { catalog as appCatalog, listInstalled, install as appInstall, configure as appConfigure, setEnabled as appSetEnabled, upgrade as appUpgrade, rollbackApp, uninstall as appUninstall, revoke as appRevoke, appLogs, walletOf, submitReview, moderateReview, listReviews, subscribeRestock, runCartRecovery, outbox } from './apps.js';
import * as DS from './design.js';
import * as PDP from './pdp.js';
import * as LAB from './themelab.js';
import * as CODE from './codefiles.js';
import * as INT from './integ2.js';
import * as FAM from './families.js';
import { compare as perfCompare } from './perf.js';
import { importThemeZip, listImports, getImport, resolveLicense, ZIP_LIMITS } from './themezip.js';
import { createStore, listStores, createProduct, updateProduct, getProduct, listProducts, importProducts, proposeAiDraft, reviewAiDraft, adjustStock, createOrder, listOrders, paymentEvent, saveTheme, setStorePlan, storeEntitlements, themeState, themePreview, activateTheme, rollbackTheme } from './commerce.js';
import * as MODR from './mod/router.js';
import { authenticateApiKey } from './mod/apikeys.js';
import './mod/all.js';
import { listProfiles, saveProfile, createInvite, listInvites, revokeInvite, acceptInvite, listMembers, setMember, setUserAccess, listOrgUsers, updateStore, getSettings, putSettings, getOnboarding, saveOnboardingStep, myPermissions, orgGate, isOperator } from './tenancy.js';
import * as MASTER from './master.js';
import { changeState, markPaymentReview, setTracking, addNote, getOrderDetail, searchOrders, STATES as ORDER_STATES } from './orderflow.js';
import { defineCase, recordRun, matrix, history } from './testing.js';
import { putCredential, listCredentials, revokeCredential, vaultConfigured } from './vault.js';
import { createBuild, listBuilds, saveVersion, buildState, getVersion, activateVersion, rollbackBuild, BUILD_KINDS, PLATFORMS } from './builder.js';
import { externalCatalog, adaptersInfo, componentRegistry, createTheme, listThemes, getTheme, saveThemeVersion, previewTheme, setVisualStatus, instantiateTheme, convertTheme, listConversions, PLATFORM_IDS } from './themes.js';
import { getOrg, renameOrg, registerRepo, listRepos, createIntegration, integrationsCatalog, registerProvider, getIntegration, listIntegrations, setIntegrationStatus, INTEGRATION_KINDS } from './center.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(here, 'web');
const MAX_BODY = 64 * 1024;
export const LINK_TTL_MS = 60 * 1000;

export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-src 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cache-Control': 'no-store',
});
export const HSTS = 'max-age=31536000; includeSubDomains';

// Unica lista de arquivos estaticos publicos. Nao ha source maps nem rotas de arquivo arbitrarias.
const JS = 'text/javascript; charset=utf-8';
// Editor visual: documento proprio, CSP propria (estilos inline sao necessarios ao editor; script continua somente 'self'; sem rede).
export const EDITOR_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; worker-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const MONACO_ROOT = path.join(WEB, 'vendor', 'monaco');
const MONACO_TYPES = { '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.ttf': 'font/ttf', '.json': 'application/json; charset=utf-8' };
export const BUILDER_CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'none'; frame-src 'self' about: blob: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";
const STATIC = {
  '/painel': ['v2/painel.html', 'text/html; charset=utf-8', { 'Content-Security-Policy': SECURITY_HEADERS['Content-Security-Policy'].replace("img-src 'self' data:", "img-src 'self' data: https://dcdn-us.mitiendanube.com/stores/006/846/847/products/") + "; media-src 'self'" }],
  '/v2/core.js': ['v2/core.js', JS],
  '/v2/icons.js': ['v2/icons.js', JS],
  '/v2/kit.js': ['v2/kit.js', JS],
  '/v2/kraken.js': ['v2/kraken.js', JS],
  '/v2/logo.png': ['v2/logo.png', 'image/png'],
  '/v2/logo-claro.png': ['v2/logo-claro.png', 'image/png'],
  '/v2/logo-escuro.png': ['v2/logo-escuro.png', 'image/png'],
  '/v2/welcome.js': ['v2/welcome.js', JS],
  '/v2/brand-welcome.css': ['v2/brand-welcome.css', 'text/css; charset=utf-8'],
  '/v2/pages-a.js': ['v2/pages-a.js', JS],
  '/v2/pages-b.js': ['v2/pages-b.js', JS],
  '/v2/pages-m.js': ['v2/pages-m.js', JS],
  '/v2/painel.css': ['v2/painel.css', 'text/css; charset=utf-8'],
  '/v2/design-system.css': ['v2/design-system.css', 'text/css; charset=utf-8'],
  '/v2/refinamento.css': ['v2/refinamento.css', 'text/css; charset=utf-8'],
  '/v2/painel.html': ['v2/painel.html', 'text/html; charset=utf-8', { 'Content-Security-Policy': SECURITY_HEADERS['Content-Security-Policy'].replace("img-src 'self' data:", "img-src 'self' data: https://dcdn-us.mitiendanube.com/stores/006/846/847/products/") + "; media-src 'self'" }],
  '/v2/ui.js': ['v2/ui.js', JS],
  '/v2/visual-centers.js': ['v2/visual-centers.js', JS],
  '/v2/visual-commerce.js': ['v2/visual-commerce.js', JS],
  '/v2/visual-final.js': ['v2/visual-final.js', JS],
  '/v2/visual-main.js': ['v2/visual-main.js', JS],
  '/v2/catalog-extension.js': ['v2/catalog-extension.js', JS],
  '/v2/photo-inpaint.js': ['v2/photo-inpaint.js', JS],
  '/v2/visual-master.js': ['v2/visual-master.js', JS],
  '/v2/visual-operations.js': ['v2/visual-operations.js', JS],
 '/loja.js': ['loja.js', JS], '/loja-ext.js': ['loja-ext.js', JS], '/loja-ext2.js': ['loja-ext2.js', JS], '/loja-ext3.js': ['loja-ext3.js', JS], '/loja-ext4.js': ['loja-ext4.js', JS], '/loja-ext5.js': ['loja-ext5.js', JS],  '/loja-ext6.js': ['loja-ext6.js', JS],  '/parceiros.js': ['parceiros.js', JS], '/parceiros.html': ['parceiros.html', 'text/html; charset=utf-8'], '/loja.css': ['loja.css', 'text/css; charset=utf-8'], '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', JS], '/draft.js': ['draft.js', JS], '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/studio.js': ['studio.js', JS], '/studio2.js': ['studio2.js', JS], '/router.js': ['router.js', JS], '/nav-views.js': ['nav-views.js', JS], '/tree-views.js': ['tree-views.js', JS], '/b2-views.js': ['b2-views.js', JS], '/b3-views.js': ['b3-views.js', JS], '/b3kit.js': ['b3kit.js', JS], '/b3-arch.js': ['b3-arch.js', JS], '/b3-more.js': ['b3-more.js', JS], '/b3-int.js': ['b3-int.js', JS], '/b3-ops.js': ['b3-ops.js', JS], '/b3-studios.js': ['b3-studios.js', JS], '/b4-views.js': ['b4-views.js', JS], '/project-views.js': ['project-views.js', JS],
  '/editor.html': ['editor.html', 'text/html; charset=utf-8', { 'Content-Security-Policy': EDITOR_CSP }], '/editor.js': ['editor.js', JS, { 'Content-Security-Policy': EDITOR_CSP }], '/editor.css': ['editor.css', 'text/css; charset=utf-8'], '/editor-worker.js': ['editor-worker.js', JS, { 'Content-Security-Policy': EDITOR_CSP }],
  '/builder.html': ['builder.html', 'text/html; charset=utf-8', { 'Content-Security-Policy': BUILDER_CSP }], '/builder.js': ['builder.js', JS, { 'Content-Security-Policy': BUILDER_CSP }], '/builder.css': ['builder.css', 'text/css; charset=utf-8'],
  '/preview.html': ['preview.html', 'text/html; charset=utf-8', { 'Content-Security-Policy': BUILDER_CSP }], '/preview.js': ['preview.js', JS, { 'Content-Security-Policy': BUILDER_CSP }],
  '/viewer3d.js': ['viewer3d.js', JS], '/vendor/three/three-bundle.js': ['vendor/three/three-bundle.js', JS], '/vendor/grapesjs/grapes.min.js': ['vendor/grapesjs/grapes.min.js', JS], '/vendor/grapesjs/grapes.min.css': ['vendor/grapesjs/grapes.min.css', 'text/css; charset=utf-8'] };

const STATUS = { UNPROCESSABLE: 422, SOURCE_BLOCKED: 409, DEST_NOT_WIRED: 409, BAD_REQUEST: 400, UNAUTHENTICATED: 401, FORBIDDEN: 403, MFA_REQUIRED: 403, NOT_FOUND: 404, CONFLICT: 409, LIMIT_EXCEEDED: 422, RATE_LIMITED: 429, REAL_DATA_BLOCKED: 409, VAULT_NOT_CONFIGURED: 503, PROVIDER_AUTH: 502, PROVIDER_UNAVAILABLE: 502, CREDENTIAL_UNREADABLE: 500, PRIVATE_REQUIRED: 422, PLAN_LIMIT: 403, REVISION_CONFLICT: 409, ITEM_LOCKED: 409, RIGHTS_UNVERIFIED: 409, NOTHING_TO_UNDO: 409, RENDER_BLOCKED: 409, NO_DISPATCH: 409, AI_UNAVAILABLE: 503, SIGNATURE_INVALID: 403, QUOTA_EXCEEDED: 422, CREDENTIAL_MISSING: 409, CREDENTIAL_UNAVAILABLE: 409, NOT_PLACED: 409, RELEASE_MISSING: 409, UNHEALTHY: 502, NOTHING_TO_ROLLBACK: 409, RUNTIME_NOT_CONFIGURED: 503, SECRET_BLOCKED: 422, VALIDATION_FAILED: 422, AI_NOT_ROUTED: 409, MODEL_NOT_FREE: 422, BUDGET_BLOCKED: 429, EVIDENCE_REQUIRED: 409, SEPARATION_OF_DUTIES: 403, VERSION_NOT_ELIGIBLE: 409, GONE: 410, ISOLATION_UNAVAILABLE: 503, MERGE_CONFLICT: 409, COMMAND_NOT_ALLOWED: 422, BUSY: 429, LINK_KIND_NOT_WIRED: 409, INTEGRITY: 500, SOURCE_UNREACHABLE: 502, SOURCE_NOT_FOUND: 424, SOURCE_AUTH: 424 };
const MESSAGE = { SOURCE_UNREACHABLE: 'A fonte remota não respondeu.', SOURCE_NOT_FOUND: 'Origem não encontrada.', SOURCE_AUTH: 'A fonte recusou o acesso.', AI_NOT_ROUTED: 'Defina o modelo gratuito da tarefa.', MODEL_NOT_FREE: 'Modelo não gratuito.', BUDGET_BLOCKED: 'Bloqueado pela política de custo.', VALIDATION_FAILED: 'O documento não passou na validação.', EVIDENCE_REQUIRED: 'Falta evidência de teste.', SEPARATION_OF_DUTIES: 'Separação de funções: outra pessoa precisa aprovar.', VERSION_NOT_ELIGIBLE: 'Versão ainda não elegível.', GONE: 'Distribuição indisponível.', ISOLATION_UNAVAILABLE: 'Isolamento de rede indisponível; execução recusada.', SECRET_BLOCKED: 'Conteúdo com aparência de segredo foi barrado.', MERGE_CONFLICT: 'A mesclagem tem conflitos.', COMMAND_NOT_ALLOWED: 'Comando não autorizado.', BUSY: 'Muitas execuções simultâneas.', LINK_KIND_NOT_WIRED: 'Este tipo de vínculo ainda não tem central própria.', INTEGRITY: 'Falha de integridade.', SOURCE_BLOCKED: 'Esta fonte está bloqueada.', DEST_NOT_WIRED: 'Este destino ainda não tem central própria.', PROVIDER_AUTH: 'O provedor recusou a autorização.', PROVIDER_UNAVAILABLE: 'Provedor indisponível.', CREDENTIAL_UNREADABLE: 'Credencial ilegível.', BAD_REQUEST: 'Requisição inválida.', UNAUTHENTICATED: 'Autenticação necessária.', FORBIDDEN: 'Ação não autorizada.', MFA_REQUIRED: 'Verificação em duas etapas necessária.', NOT_FOUND: 'Recurso não encontrado.', CONFLICT: 'Conflito com o estado atual do recurso.', LIMIT_EXCEEDED: 'Limite excedido.', RATE_LIMITED: 'Muitas tentativas. Aguarde um momento.', REAL_DATA_BLOCKED: 'Dados reais permanecem bloqueados até a homologação dos controles de isolamento, revogação, contenção e restauração.', VAULT_NOT_CONFIGURED: 'O cofre de credenciais não está configurado neste ambiente.', PLAN_LIMIT: 'O plano desta loja não inclui este recurso.', REVISION_CONFLICT: 'O documento mudou. Recarregue a versão atual.', ITEM_LOCKED: 'O item está bloqueado.', RIGHTS_UNVERIFIED: 'Há ativo sem direitos declarados.', NOTHING_TO_UNDO: 'Não há o que desfazer ou refazer.', RENDER_BLOCKED: 'O render não pode rodar neste ambiente.', NO_DISPATCH: 'Nenhum disparo ou publicação é permitido.', AI_UNAVAILABLE: 'IA indisponível: sem credencial no cofre. A edição manual continua disponível.', QUOTA_EXCEEDED: 'O limite do plano desta loja foi atingido.', PRIVATE_REQUIRED: 'Somente repositórios privados podem ser registrados.', CREDENTIAL_MISSING: 'Cadastre a credencial no cofre antes de ativar a integração.', CREDENTIAL_UNAVAILABLE: 'Credencial ausente ou revogada.', NOT_PLACED: 'Promova o projeto a este ambiente antes de iniciar.', RELEASE_MISSING: 'Não há release para a versão implantada neste ambiente.', UNHEALTHY: 'O aplicativo não ficou saudável. Veja os logs do ambiente.', NOTHING_TO_ROLLBACK: 'Não há versão anterior neste ambiente.', RUNTIME_NOT_CONFIGURED: 'O ambiente executável não está configurado.', INTERNAL: 'Erro interno. Informe o número do incidente ao suporte.' };

const CODES3 = ['SPEND_BLOCKED', 'EXTERNAL_BLOCKED', 'CONSENT_REQUIRED', 'POLICY_BLOCKED', 'SCOPE_DENIED', 'KEY_INVALID', 'UNSAFE_INPUT', 'NOT_ACTIVE', 'DUPLICATE'];
Object.assign(STATUS, { SPEND_BLOCKED: 409, EXTERNAL_BLOCKED: 409, CONSENT_REQUIRED: 409, POLICY_BLOCKED: 409, SCOPE_DENIED: 403, KEY_INVALID: 401, UNSAFE_INPUT: 422, NOT_ACTIVE: 409, DUPLICATE: 409 });
Object.assign(STATUS, { EXTERNAL_UNREACHABLE: 502, EXTERNAL_FAILED: 502, DIST_INTEGRITY: 422 }); Object.assign(MESSAGE, { DIST_INTEGRITY: 'Verificação de integridade do pacote falhou.', EXTERNAL_UNREACHABLE: 'O serviço externo não respondeu.', EXTERNAL_FAILED: 'O serviço externo recusou a operação.' });
Object.assign(MESSAGE, { SPEND_BLOCKED: 'Gasto bloqueado pela política.', EXTERNAL_BLOCKED: 'Efeito externo bloqueado nesta etapa.', CONSENT_REQUIRED: 'Comunicação bloqueada: falta consentimento ou há opt-out.', POLICY_BLOCKED: 'Bloqueado por política.', SCOPE_DENIED: 'Escopo insuficiente.', KEY_INVALID: 'Chave inválida, expirada ou revogada.', UNSAFE_INPUT: 'Entrada recusada por segurança.', NOT_ACTIVE: 'O recurso não está ativo.', DUPLICATE: 'Registro duplicado.' });

export function buildInfo(buildId = process.env.TDC_BUILD_ID ?? 'dev') {
  const assets = {};
  for (const [, [file]] of Object.entries(STATIC)) assets[file] = sha256(fs.readFileSync(path.join(WEB, file)));
  return { buildId, assets };
}

// Fluxo da equipe pedido pelo cliente: item de backlog validado (tamanho/tipo); o cenario de simulacao NUNCA vem do cliente.
function teamFlow(b) {
  if (b.flow !== 'team') return {};
  const it = b.backlogItem ?? {}; const str = (v, n) => (typeof v === 'string' ? v.slice(0, n) : '');
  return { flow: 'team', backlogItem: { id: str(it.id, 40) || 'BL-USR', capability: str(it.capability, 40), title: str(it.title, 120) || 'Item', as_is: ['funcional', 'parcial', 'ausente', 'nao_verificado'].includes(it.as_is) ? it.as_is : 'nao_verificado', briefing: str(it.briefing, 8000) } };
}

export function createServer({ engine, background = true, allowedOrigins = [], https = false, loginLimit = { max: 5, windowMs: 60_000 } }) {
  const db = engine.db; recoverImports(db); // jobs interrompidos por reinicio ficam falhos e legiveis
  let running = null;
  const kick = () => { if (running) return; running = engine.runUntilIdle().catch(() => {}).finally(() => { running = null; }); };
  const attempts = new Map();
  const build = buildInfo();

  const baseHeaders = (req) => {
    const h = { ...SECURITY_HEADERS };
    if (https) h['Strict-Transport-Security'] = HSTS;
    const origin = req.headers.origin;
    if (origin && allowedOrigins.includes(origin)) { h['Access-Control-Allow-Origin'] = origin; h.Vary = 'Origin'; }
    return h;
  };
  const send = (req, res, status, body, extra = {}) => {
    res.writeHead(status, { ...baseHeaders(req), 'Content-Type': 'application/json; charset=utf-8', ...extra });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  const fail = (req, res, code, corr, incidentId, detail) => send(req, res, STATUS[code] ?? 500, { error: { code, message: MESSAGE[code] ?? MESSAGE.INTERNAL, correlation_id: corr, ...(incidentId ? { incident_id: incidentId } : {}), ...(detail ? { detail } : {}) } });

  const readBody = (req, max = MAX_BODY) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('too_large'), { code: 'BAD_REQUEST' })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(Object.assign(new Error('bad_json'), { code: 'BAD_REQUEST' })); } });
    req.on('error', reject);
  });

  const principalOf = (req) => {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    if (m && m[1].startsWith('tck_')) return authenticateApiKey(db, m[1], engine.now());
    return m ? authenticate(db, m[1], engine.now()) : null;
  };
  // Recurso de outra organizacao/projeto e tratado como inexistente (sem enumeracao).
  const scoped = (principal, action, resource) => {
    const a = authorize(principal, action, resource, { now: engine.now(), enforceMfa: engine.enforceMfa });
    if (a.allowed) return;
    if (a.reason === 'CROSS_ORG' || a.reason === 'PROJECT_NOT_IN_SCOPE') { audit(db, { actor: principal.id, orgId: principal.orgId, action, resource: 'fora-do-escopo', decision: 'deny', reason: a.reason, now: engine.now() }); throw Object.assign(new Error('nf'), { code: 'NOT_FOUND' }); }
    throw Object.assign(new Error(a.reason), { code: a.reason === 'MFA_REQUIRED' ? 'MFA_REQUIRED' : 'FORBIDDEN' });
  };
  const authorizeRead = (principal) => scoped(principal, 'build.read', { orgId: principal.orgId });
  const sessionFor = (principal, id, action = 'session.read') => {
    const s = engine.getSession(id);
    if (!s) throw Object.assign(new Error('nf'), { code: 'NOT_FOUND' });
    scoped(principal, action, { orgId: s.org_id, projectId: s.project_id });
    return s;
  };
  const artifactFor = (principal, id, action = 'artifact.read') => {
    const a = db.prepare('SELECT a.*, s.org_id, s.project_id FROM artifacts a JOIN sessions s ON s.id=a.session_id WHERE a.id=?').get(id);
    if (!a) throw Object.assign(new Error('nf'), { code: 'NOT_FOUND' });
    scoped(principal, action, { orgId: a.org_id, projectId: a.project_id });
    return a;
  };
  const sendFile = (req, res, a) => {
    res.writeHead(200, { ...baseHeaders(req), 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${a.name.replace(/[^\w.\-]/g, '_')}"` });
    res.end(a.content);
  };

  const handle = async (req, res) => {
    const corr = newId('corr');
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;

      if (req.method === 'OPTIONS') { // CORS: somente origens explicitamente permitidas; nunca "*"
        const ok = req.headers.origin && allowedOrigins.includes(req.headers.origin);
        res.writeHead(ok ? 204 : 403, { ...baseHeaders(req), ...(ok ? { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Authorization, Content-Type, Idempotency-Key', 'Access-Control-Max-Age': '600' } : {}) });
        return res.end();
      }
      if (req.method === 'GET' && p.startsWith('/vendor/monaco/vs/') && /^\/vendor\/monaco\/vs\/[A-Za-z0-9_.\/-]+$/.test(p) && !p.includes('..') && MONACO_TYPES[path.extname(p)]) { // editor vendorizado: so arquivos existentes dentro da pasta, tipos fixos
        const f = path.join(WEB, p); if (f.startsWith(MONACO_ROOT + path.sep) && fs.existsSync(f) && fs.statSync(f).isFile()) { res.writeHead(200, { ...baseHeaders(req), 'Content-Security-Policy': EDITOR_CSP, 'Cache-Control': 'private, max-age=3600', 'Content-Type': MONACO_TYPES[path.extname(p)] }); return res.end(fs.readFileSync(f)); }
      }
      if (req.method === 'GET' && p === '/v2/welcome.mp4') {
        const f=path.join(WEB,'v2','welcome.mp4');
        if (!fs.existsSync(f) || !fs.statSync(f).isFile()) return send(req,res,404,{error:{code:'NOT_FOUND',message:'Vídeo ainda não disponível.'}});
        res.writeHead(200,{...baseHeaders(req),'Content-Type':'video/mp4','Content-Length':fs.statSync(f).size});
        return fs.createReadStream(f).pipe(res);
      }
      // Nimbus R01: opt-in private preview only, no deployment or storefront change.
      if (req.method === 'GET' && process.env.COMMERCE_NIMBUS_PREVIEW === '1' && process.env.TDC_ENV === 'sandbox' && fs.existsSync(path.join(WEB, 'nimbus-admin', 'index.html'))) { // sem o bundle compilado nao ha redirecionamento: o painel anterior (/loja) continua acessivel em vez de 404
        // A instancia privada Nimbus tem uma unica entrada administrativa.
        // Os arquivos legados permanecem no repositorio, sem exposicao nesta instancia.
        if (p === '/' || /^\/(?:loja|painel|tdc)(?:\/|$)/.test(p) || p === '/v2/painel.html' || p === '/loja.html' || p === '/index.html') {
          res.writeHead(302, { ...baseHeaders(req), Location: '/loja-nimbus', 'X-Robots-Tag': 'noindex, nofollow' });
          return res.end();
        }
        if (p.startsWith('/v2/') || /^\/loja(?:-ext\d*)?\.(?:js|css)$/.test(p) || p === '/parceiros.html' || p === '/parceiros.js') return fail(req, res, 'NOT_FOUND', corr);
        const nimbusAssets = { '/loja-nimbus': ['index.html', 'text/html; charset=utf-8'], '/loja-nimbus/': ['index.html', 'text/html; charset=utf-8'], '/loja-nimbus/app.js': ['app.js', JS], '/loja-nimbus/app.css': ['app.css', 'text/css; charset=utf-8'] };
        if (Object.hasOwn(nimbusAssets, p)) {
          const [filename, mime] = nimbusAssets[p];
          const file = path.join(WEB, 'nimbus-admin', filename);
          if (!fs.existsSync(file)) return fail(req, res, 'NOT_FOUND', corr);
          res.writeHead(200, { ...baseHeaders(req), 'Content-Type': mime, 'Content-Security-Policy': SECURITY_HEADERS['Content-Security-Policy'] + "; font-src 'self' data:", 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
          return res.end(fs.readFileSync(file));
        }
      }
      if (req.method === 'GET' && STATIC[p]) {
        const [file, type, extra = {}] = STATIC[p];
        res.writeHead(200, { ...baseHeaders(req), ...extra, 'Content-Type': type });
        return res.end(fs.readFileSync(path.join(WEB, file)));
      }
      if (req.method === 'GET' && (p === '/loja' || p.startsWith('/loja/')) && /^\/loja(\/[A-Za-z0-9][A-Za-z0-9._-]*)*\/?$/.test(p)) { // painel da loja: mesma pagina; o acesso e decidido pela API
        res.writeHead(200, { ...baseHeaders(req), 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(fs.readFileSync(path.join(WEB, 'loja.html')));
      }
      if (req.method === 'GET' && (p === '/tdc' || p.startsWith('/tdc/')) && /^\/tdc(\/[A-Za-z0-9][A-Za-z0-9._-]*)*\/?$/.test(p)) { // deep link: a pagina e a mesma; quem decide acesso e a API (sessao)
        res.writeHead(200, { ...baseHeaders(req), 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(fs.readFileSync(path.join(WEB, 'index.html')));
      }
      if (req.method === 'GET' && p === '/api/build') return send(req, res, 200, build);
      if (req.method === 'GET' && p === '/healthz') { db.prepare('SELECT 1').get(); return send(req, res, 200, { ok: true }); } // sem detalhes internos

      // Link temporario: emitido so por autorizacao vigente, TTL curto, revalidado a cada uso.
      let m = /^\/d\/([0-9a-f]{64})$/.exec(p);
      if (req.method === 'GET' && m) {
        const now = engine.now();
        const l = db.prepare('SELECT * FROM links WHERE id=?').get(sha256(m[1]));
        const s = l && db.prepare('SELECT * FROM auth_sessions WHERE id=?').get(l.auth_session);
        const u = l && db.prepare('SELECT * FROM users WHERE id=?').get(l.user_id);
        if (!l || l.revoked_at || now >= l.expires_at || !s || s.revoked_at || now >= s.expires_at || !u || u.disabled) {
          audit(db, { actor: l?.user_id ?? 'desconhecido', action: 'artifact.download', decision: 'deny', reason: 'LINK_INVALID', now });
          return fail(req, res, 'NOT_FOUND', corr);
        }
        const principal = { id: u.id, kind: u.kind, orgId: u.org_id, roles: JSON.parse(u.roles), projects: JSON.parse(u.projects), sessionId: s.id, mfaAt: s.mfa_at };
        const a = artifactFor(principal, l.artifact_id);
        audit(db, { actor: u.id, orgId: u.org_id, action: 'artifact.download', resource: a.id, decision: 'allow', now });
        return sendFile(req, res, a);
      }

      if (req.method === 'POST' && p === '/api/login') {
        const b = await readBody(req);
        const key = `${req.socket.remoteAddress}|${String(b.userId).slice(0, 80)}`;
        const now = engine.now(); const rec = attempts.get(key) ?? { n: 0, from: now };
        if (now - rec.from > loginLimit.windowMs) { rec.n = 0; rec.from = now; }
        const ipKey = `ip|${req.socket.remoteAddress}`; const ip = attempts.get(ipKey) ?? { n: 0, from: now };
        if (now - ip.from > loginLimit.windowMs) { ip.n = 0; ip.from = now; }
        if (rec.n >= loginLimit.max || ip.n >= loginLimit.max * 5) { audit(db, { actor: String(b.userId).slice(0, 80), action: 'login', decision: 'deny', reason: 'RATE_LIMITED', now }); return fail(req, res, 'RATE_LIMITED', corr); }
        const out = login(db, { userId: b.userId, password: b.password, now });
        if (!out) { rec.n += 1; ip.n += 1; attempts.set(key, rec); attempts.set(ipKey, ip); return fail(req, res, 'UNAUTHENTICATED', corr); }
        attempts.delete(key);
        return send(req, res, 200, out);
      }

      // Webhook do PSP (fixture): publico, mas SO aceita corpo com assinatura HMAC valida; corpo cru e usado na verificacao.
      m = /^\/api\/checkout\/webhook\/([\w]+)$/.exec(p);
      if (m && req.method === 'POST') {
        const raw = await new Promise((resolve, reject) => { let size = 0; const ch = []; req.on('data', (c) => { size += c.length; if (size > 100_000) { reject(Object.assign(new Error('too_large'), { code: 'BAD_REQUEST' })); req.destroy(); } else ch.push(c); }); req.on('end', () => resolve(Buffer.concat(ch).toString('utf8'))); req.on('error', reject); });
        return send(req, res, 200, receiveWebhook(engine, m[1], raw, req.headers['x-psp-signature']));
      }
      // Gateway de APIs (04-04): autenticacao pelo segredo da chave (Bearer), nunca por sessao; so executa handlers internos allowlisted.
      m = /^\/gw\/([a-z][a-z0-9-]{1,47})(\/[\w\-./]*)?$/.exec(p);
      if (m && (req.method === 'GET' || req.method === 'POST')) {
        const sec = /^Bearer\s+(tdcgw_[\w-]{20,80})$/.exec(req.headers.authorization ?? '')?.[1]; const gb = req.method === 'POST' ? await readBody(req) : undefined;
        return send(req, res, 200, gatewayCall(engine, { apiKey: m[1], secret: sec, method: req.method, path: m[2] ?? '/', body: gb, env: String(req.headers['x-tdc-env'] ?? 'teste') }));
      }
      if (req.method === 'POST' && p === '/api/invites/accept') {
        const b = await readBody(req); const ipk = `inv|${req.socket.remoteAddress}`; const now = engine.now(); const rec = attempts.get(ipk) ?? { n: 0, from: now };
        if (now - rec.from > loginLimit.windowMs) { rec.n = 0; rec.from = now; }
        if (rec.n >= loginLimit.max * 2) return fail(req, res, 'RATE_LIMITED', corr);
        try { return send(req, res, 201, acceptInvite(engine, { token: b.token, userId: b.userId, password: b.password })); } catch (e) { rec.n += 1; attempts.set(ipk, rec); throw e; }
      }
      { const dl = privateDownload(engine, req.method, p, req.headers.authorization); if (dl) { res.writeHead(dl.status, { ...dl.headers, 'X-Content-Type-Options': 'nosniff' }); return res.end(dl.body); } }
      { const pub = MODR.matchPublic(req.method, p);
        if (pub) {
          const ipk = `pub:${req.socket.remoteAddress}`; const rec0 = attempts.get(ipk) ?? { n: 0, t: Date.now() }; if (Date.now() - rec0.t > 60_000) { rec0.n = 0; rec0.t = Date.now(); } rec0.n += 1; attempts.set(ipk, rec0);
          if (rec0.n > 120) return fail(req, res, 'RATE_LIMITED', corr);
          const body = ['POST', 'PUT'].includes(req.method) ? await readBody(req, pub.max) : {};
          const out = await pub.fn({ engine, params: pub.params, q: Object.fromEntries(url.searchParams), body, headers: req.headers, db });
          if(Buffer.isBuffer(out?.__binary)&&['image/webp','image/png','image/jpeg','image/gif'].includes(out.__type)){res.writeHead(200,{...baseHeaders(req),...(out.__headers??{}),'Content-Type':out.__type,'Content-Length':out.__binary.length,'X-Content-Type-Options':'nosniff'});return res.end(out.__binary);}
          if (out?.__text !== undefined) { res.writeHead(200, { ...baseHeaders(req), 'Content-Type': `${out.__type ?? 'text/plain'}; charset=utf-8`, ...(out.__headers ?? {}) }); return res.end(out.__text); }
          if (out?.__html !== undefined) { res.writeHead(200, { ...baseHeaders(req), 'Content-Type': 'text/html; charset=utf-8', ...(out.__headers ?? {}) }); return res.end(out.__html); }
          if (out?.__text !== undefined && false) return;
          if (out?.__notFound) return fail(req, res, 'NOT_FOUND', corr);
          return send(req, res, out?.__status ?? 200, out?.__status ? out.body : out);
        } }
      if (!p.startsWith('/api/')) return fail(req, res, 'NOT_FOUND', corr);
      const principal = principalOf(req);
      if (!principal) return fail(req, res, 'UNAUTHENTICATED', corr);

      if (principal.apiKey && !(p === '/api/openapi.json' || p.startsWith(`/api/stores/${principal.apiKey.storeId}/`))) { audit(db, { actor: principal.id, orgId: principal.orgId, action: 'apikey.scope', resource: 'fora-da-loja', decision: 'deny', reason: 'API_KEY_STORE_ONLY', now: engine.now() }); return fail(req, res, 'FORBIDDEN', corr); }
      if (p !== '/api/logout' && orgGate(db, principal.orgId)) { audit(db, { actor: principal.id, orgId: principal.orgId, action: 'org.gate', decision: 'deny', reason: 'ORG_SUSPENDED', now: engine.now() }); return fail(req, res, 'FORBIDDEN', corr); }
      { const hit = MODR.match(req.method, p);
        if (hit) {
          const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req, hit.max) : {};
          const out = await hit.fn({ engine, principal, params: hit.params, q: Object.fromEntries(url.searchParams), body, headers: req.headers, db });
          if (out && out.__text !== undefined) { res.writeHead(200, { ...baseHeaders(req), 'Content-Type': `${out.__type ?? 'text/plain'}; charset=utf-8` }); return res.end(out.__text); }
          if (out && out.__csv !== undefined) { res.writeHead(200, { ...baseHeaders(req), 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${String(out.__name ?? 'export.csv').replace(/[^\w.\-]/g, '_')}"` }); return res.end(out.__csv); }
          return send(req, res, out?.__status ?? (req.method === 'POST' ? 201 : 200), out?.__status ? out.body : out);
        } }
      if (req.method === 'GET' && p === '/api/me') return send(req, res, 200, { id: principal.id, orgId: principal.orgId, roles: principal.roles, kind: principal.kind, synthetic: principal.synthetic, mfaVerified: principal.mfaAt != null, operator: isOperator(db, principal.orgId) });
      if (req.method === 'POST' && p === '/api/logout') { revokeSession(db, principal.sessionId, principal.id, engine.now()); return send(req, res, 200, { ok: true }); }
      if (req.method === 'POST' && p === '/api/mfa') { const b = await readBody(req); return verifyMfa(db, principal, b.code, engine.now()) ? send(req, res, 200, { ok: true }) : fail(req, res, 'UNAUTHENTICATED', corr); }

      if (req.method === 'GET' && p === '/api/sessions') {
        const rows = db.prepare('SELECT id,project_id,title,target_env,provider_kind,created_at FROM sessions WHERE org_id=? ORDER BY created_at DESC').all(principal.orgId);
        return send(req, res, 200, rows.filter((r) => authorize(principal, 'session.read', { orgId: principal.orgId, projectId: r.project_id }).allowed));
      }
      if (req.method === 'POST' && p === '/api/sessions') {
        const b = await readBody(req);
        const out = engine.createSession({ principal, projectId: String(b.projectId ?? ''), title: typeof b.title === 'string' ? b.title.slice(0, 120) : 'Sessao', briefing: b.briefing, targetEnv: b.targetEnv, idempotencyKey: req.headers['idempotency-key'], attachments: b.attachments ?? [], ...teamFlow(b) });
        if (background) kick();
        return send(req, res, out.replayed ? 200 : 201, { ...out, correlation_id: corr });
      }

      // ---- Painel Geral: registro de projetos, ambientes, visao geral, equipe, aprovacoes ----
      // ---- Product Tree e Importador universal (Painel Geral) ----
      if (req.method === 'GET' && p === '/api/product-tree') return send(req, res, 200, listTree(engine, principal));
      if (req.method === 'POST' && p === '/api/product-tree/nodes') { const b = await readBody(req); return send(req, res, 201, createNode(engine, principal, { parentId: b.parentId ?? null, kind: b.kind, name: b.name, projectId: b.projectId ?? null })); }
      if (req.method === 'POST' && (m = /^\/api\/product-tree\/nodes\/(nod_[0-9a-f]+)\/(rename|move)$/.exec(p))) { const b = await readBody(req); return send(req, res, 200, m[2] === 'rename' ? renameNode(engine, principal, m[1], b.name) : moveNode(engine, principal, m[1], { parentId: b.parentId ?? null, position: b.position })); }
      if (req.method === 'POST' && (m = /^\/api\/product-tree\/nodes\/(nod_[0-9a-f]+)\/delete$/.exec(p))) return send(req, res, 200, deleteNode(engine, principal, m[1]));
      if (req.method === 'GET' && p === '/api/imports/sources') return send(req, res, 200, sourceStates(engine, principal));
      if (req.method === 'POST' && p === '/api/imports/remote') { const b = await readBody(req, 100_000); return send(req, res, 201, await previewRemote(engine, principal, { source: b.source, label: b.label, url: b.url, ref: b.ref, folderId: b.folderId, credential: b.credential, idempotencyKey: req.headers['idempotency-key'] })); }
      if (req.method === 'GET' && p === '/api/imports') return send(req, res, 200, listUniImports(engine, principal));
      if (req.method === 'POST' && p === '/api/imports') { const b = await readBody(req, 6 * 1024 * 1024); return send(req, res, 201, previewImport(engine, principal, { source: b.source, label: b.label, files: b.files, idempotencyKey: req.headers['idempotency-key'] })); }
      if (req.method === 'GET' && (m = /^\/api\/imports\/(imp_[0-9a-f]+)$/.exec(p))) return send(req, res, 200, getUniImport(engine, principal, m[1]));
      if (req.method === 'POST' && (m = /^\/api\/imports\/(imp_[0-9a-f]+)\/(confirm|cancel)$/.exec(p))) {
        const b = m[2] === 'confirm' ? await readBody(req) : {}; const out = m[2] === 'confirm' ? confirmImport(engine, principal, m[1], { dest: b.dest }) : cancelImport(engine, principal, m[1]);
        if (m[2] === 'confirm') { if (background) setImmediate(() => { runImport(engine, principal, m[1]).catch(() => {}); }); else await runImport(engine, principal, m[1]); return send(req, res, 202, getUniImport(engine, principal, m[1])); }
        return send(req, res, 200, out);
      }
      if (req.method === 'GET' && p === '/api/navigation') return send(req, res, 200, navigationFor(principal));
      if (req.method === 'GET' && p === '/api/navigation/resolve') { const r = resolvePath(url.searchParams.get('path')); if (!r || !navigationFor(principal).routes.find((x) => x.routeKey === r.route.routeKey)?.allowed) return fail(req, res, 'NOT_FOUND', corr); return send(req, res, 200, { routeKey: r.route.routeKey, path: r.route.path, rest: r.rest, central: r.route.central, capabilityId: r.route.capabilityId ?? null }); }
      if (req.method === 'GET' && (m = /^\/api\/navigation\/capabilities\/(TDC-CAP-\d\d-\d\d)$/.exec(p))) { const c = capabilityNav(principal, m[1]); return c && c.route.allowed ? send(req, res, 200, c) : fail(req, res, 'NOT_FOUND', corr); }
      if (req.method === 'GET' && p === '/api/overview') { engine._assert(principal, 'overview.read', { orgId: principal.orgId }); return send(req, res, 200, overview(engine, principal)); }
      if (req.method === 'GET' && p === '/api/team') { engine._assert(principal, 'overview.read', { orgId: principal.orgId }); return send(req, res, 200, team(engine, principal)); }
      if (req.method === 'GET' && p === '/api/approvals') { engine._assert(principal, 'overview.read', { orgId: principal.orgId }); return send(req, res, 200, approvals(engine, principal)); }
      if (req.method === 'GET' && p === '/api/environments') return send(req, res, 200, environments(engine, principal));
      if (req.method === 'GET' && p === '/api/projects') return send(req, res, 200, listProjects(engine, principal));
      if (req.method === 'POST' && p === '/api/projects') { const b = await readBody(req); return send(req, res, 201, createProject(engine, principal, { name: b.name, kind: b.kind, origin: typeof b.origin === 'string' ? b.origin : undefined, synthetic: b.synthetic !== false })); }

      // ---- Organizacao, cofre, repositorios e integracoes (o valor de um segredo nunca volta por aqui) ----
      if (req.method === 'GET' && p === '/api/org') return send(req, res, 200, getOrg(engine, principal));
      if (req.method === 'PATCH' && p === '/api/org') { const b = await readBody(req); return send(req, res, 200, renameOrg(engine, principal, b.name)); }
      if (req.method === 'GET' && p === '/api/credentials') return send(req, res, 200, { vaultConfigured: vaultConfigured(engine), items: listCredentials(engine, principal) });
      if (req.method === 'PUT' && p === '/api/credentials') { const b = await readBody(req); return send(req, res, 201, putCredential(engine, principal, { name: b.name, value: b.value })); }
      m = /^\/api\/credentials\/([\w.-]{2,60})$/.exec(p);
      if (req.method === 'DELETE' && m) return send(req, res, 200, revokeCredential(engine, principal, m[1]));
      if (req.method === 'GET' && p === '/api/repositories') return send(req, res, 200, listRepos(engine, principal));
      if (req.method === 'POST' && p === '/api/repositories') { const b = await readBody(req); return send(req, res, 201, registerRepo(engine, principal, { url: b.url, visibility: b.visibility, projectId: b.projectId })); }
      if (p === '/api/integrations/summary' && req.method === 'GET') return send(req, res, 200, INT.summary(engine, principal));
      if (p === '/api/integrations/monitor' && req.method === 'GET') return send(req, res, 200, { items: INT.monitor(engine, principal) });
      if (p === '/api/integrations/oauth/callback' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, await INT.oauthCallback(engine, principal, b)); }
      m = /^\/api\/integrations\/providers\/([a-z0-9-]{1,60})(?:\/(configure|test|oauth-start|bind|activate|disable|revoke|logs|status|reset-breaker))?$/.exec(p);
      if (m) { const [, pid, act] = m;
        if (!act && req.method === 'GET') return send(req, res, 200, INT.sheet(engine, principal, pid));
        if (act === 'status' && req.method === 'GET') return send(req, res, 200, INT.status(engine, principal, pid));
        if (act === 'logs' && req.method === 'GET') return send(req, res, 200, { items: INT.logsOf(engine, principal, pid) });
        if (req.method === 'POST') { const b = await readBody(req);
          if (act === 'configure') return send(req, res, 200, INT.configure(engine, principal, pid, b)); if (act === 'test') return send(req, res, 200, await INT.testConnection(engine, principal, pid));
          if (act === 'oauth-start') return send(req, res, 200, INT.oauthStart(engine, principal, pid)); if (act === 'bind') return send(req, res, 200, INT.bind(engine, principal, pid, b));
          if (act === 'activate') return send(req, res, 200, INT.activate(engine, principal, pid, true)); if (act === 'disable') return send(req, res, 200, INT.activate(engine, principal, pid, false));
          if (act === 'revoke') return send(req, res, 200, INT.revoke(engine, principal, pid)); if (act === 'reset-breaker') return send(req, res, 200, INT.resetBreaker(engine, principal, pid)); } }
      if (req.method === 'GET' && p === '/api/integrations/catalog') return send(req, res, 200, integrationsCatalog(engine, principal, { category: url.searchParams.get('category') || undefined, q: url.searchParams.get('q') || undefined }));
      m = /^\/api\/integrations\/catalog\/([a-z0-9-]{1,60})\/register$/.exec(p);
      if (req.method === 'POST' && m) { const b = await readBody(req); return send(req, res, 201, registerProvider(engine, principal, m[1], b.credential ?? null)); }
      if (req.method === 'GET' && p === '/api/integrations') return send(req, res, 200, { kinds: INTEGRATION_KINDS, items: listIntegrations(engine, principal) });
      if (req.method === 'POST' && p === '/api/integrations') { const b = await readBody(req); return send(req, res, 201, createIntegration(engine, principal, { name: b.name, kind: b.kind, scopes: b.scopes, credential: b.credential ?? null })); }
      m = /^\/api\/integrations\/([\w]+)$/.exec(p);
      if (req.method === 'GET' && m) return send(req, res, 200, getIntegration(engine, principal, m[1]));
      m = /^\/api\/integrations\/([\w]+)\/(activate|disable)$/.exec(p);
      if (req.method === 'POST' && m) { const out = setIntegrationStatus(engine, principal, m[1], m[2] === 'activate' ? 'active' : 'disabled'); return send(req, res, 200, out); }
      // ---- Theme Library / Converter (catalogo de referencias, temas proprios, compatibilidade e relatorio de conversao) ----
      if (req.method === 'GET' && p === '/api/studio/catalog') { authorizeRead(principal); return send(req, res, 200, externalCatalog({ platform: url.searchParams.get('platform') || undefined, q: url.searchParams.get('q') || undefined, kind: url.searchParams.get('kind') || undefined })); }
      if (req.method === 'GET' && p === '/api/studio/adapters') { authorizeRead(principal); return send(req, res, 200, adaptersInfo()); }
      if (req.method === 'GET' && p === '/api/studio/components') { authorizeRead(principal); return send(req, res, 200, { components: componentRegistry() }); }
      if (req.method === 'GET' && p === '/api/studio/themes') return send(req, res, 200, { platforms: PLATFORM_IDS, items: listThemes(engine, principal) });
      if (req.method === 'POST' && p === '/api/studio/themes') { const b = await readBody(req, 500_000); return send(req, res, 201, createTheme(engine, principal, { name: b.name, platform: b.platform, segment: b.segment, theme: b.theme ?? null, licenseRef: b.licenseRef })); }
      m = /^\/api\/studio\/themes\/([\w]+)(?:\/(versions|preview|visual|instantiate|convert|conversions))?$/.exec(p);
      if (m) {
        const [, tid, area] = m;
        if (!area && req.method === 'GET') return send(req, res, 200, getTheme(engine, principal, tid));
        if (area === 'versions' && req.method === 'POST') { const b = await readBody(req, 500_000); return send(req, res, 201, saveThemeVersion(engine, principal, tid, b.theme)); }
        if (area === 'preview' && req.method === 'POST') { const b = await readBody(req, 200_000); return send(req, res, 200, previewTheme(engine, principal, tid, b.route ?? '/', b.data)); }
        if (area === 'visual' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, setVisualStatus(engine, principal, tid, b.status)); }
        if (area === 'instantiate' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 201, instantiateTheme(engine, principal, tid, { storeId: b.storeId, name: b.name, brand: b.brand })); }
        if (area === 'convert' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 201, convertTheme(engine, principal, tid, b.target)); }
        if (area === 'conversions' && req.method === 'GET') return send(req, res, 200, listConversions(engine, principal, tid));
      }
      // ---- Estudios de construcao (Site Studio / Commerce Studio construtor): paginas versionadas, higienizadas, com MFA para ativar ----
      if (req.method === 'GET' && p === '/api/builds') return send(req, res, 200, { kinds: BUILD_KINDS, platforms: PLATFORMS, items: listBuilds(engine, principal, url.searchParams.get('kind') || null) });
      if (req.method === 'POST' && p === '/api/builds') { const b = await readBody(req); return send(req, res, 201, createBuild(engine, principal, { kind: b.kind, name: b.name, platform: b.platform, storeId: b.storeId ?? null })); }
      m = /^\/api\/builds\/([\w]+)(?:\/(versions|activate|rollback))?(?:\/(\d+))?$/.exec(p);
      if (m) {
        const [, bid, area, ver] = m;
        if (!area && req.method === 'GET') return send(req, res, 200, buildState(engine, principal, bid));
        if (area === 'versions' && !ver && req.method === 'POST') { const b = await readBody(req, 700_000); return send(req, res, 201, saveVersion(engine, principal, bid, { name: b.name, html: b.html, css: b.css, seo: b.seo, mode: b.mode })); }
        if (area === 'versions' && ver && req.method === 'GET') return send(req, res, 200, getVersion(engine, principal, bid, ver));
        if (area === 'activate' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, activateVersion(engine, principal, bid, b.version)); }
        if (area === 'rollback' && req.method === 'POST') return send(req, res, 200, rollbackBuild(engine, principal, bid));
      }
      // ---- Commerce Studio (pagamento = sandbox simulado; nenhuma cobranca ou chamada a terceiros) ----
      // ---- Master (operadora): somente organizacao 'operator' (ADM-01..17, estrutura inicial) ----
      m = /^\/api\/master\/(sections|overview|orgs|stores|staff|audit)(?:\/([\w-]{1,60}))?(?:\/(status|limit|state))?$/.exec(p);
      if (m) {
        const [, area, id, sub] = m; const qs = Object.fromEntries(new URL(req.url, 'http://x').searchParams);
        if (area === 'sections' && req.method === 'GET') return send(req, res, 200, MASTER.sections(engine, principal));
        if (area === 'overview' && req.method === 'GET') return send(req, res, 200, MASTER.overview(engine, principal));
        if (area === 'orgs' && !id && req.method === 'GET') return send(req, res, 200, MASTER.listOrgs(engine, principal, qs));
        if (area === 'orgs' && !id && req.method === 'POST') return send(req, res, 201, MASTER.createOrg(engine, principal, await readBody(req)));
        if (area === 'orgs' && id && sub === 'status' && req.method === 'POST') return send(req, res, 200, MASTER.setOrgStatus(engine, principal, id, await readBody(req)));
        if (area === 'orgs' && id && sub === 'limit' && req.method === 'POST') return send(req, res, 200, MASTER.setOrgLimit(engine, principal, id, await readBody(req)));
        if (area === 'stores' && !id && req.method === 'GET') return send(req, res, 200, MASTER.listAllStores(engine, principal, qs));
        if (area === 'stores' && id && sub === 'state' && req.method === 'POST') return send(req, res, 200, MASTER.setStoreState(engine, principal, id, await readBody(req)));
        if (area === 'staff' && req.method === 'GET') return send(req, res, 200, MASTER.listStaffGlobal(engine, principal));
        if (area === 'audit' && req.method === 'GET') return send(req, res, 200, MASTER.searchAudit(engine, principal, qs));
      }
      // ---- Lojista: equipe, perfis, convites, configuracao, onboarding ----
      m = /^\/api\/tenancy\/(profiles|invites|users)(?:\/([\w.-]{1,80}))?(?:\/(revoke|access))?$/.exec(p);
      if (m) {
        const [, area, id, sub] = m;
        if (area === 'profiles' && !id && req.method === 'GET') return send(req, res, 200, listProfiles(engine, principal));
        if (area === 'profiles' && !id && req.method === 'POST') return send(req, res, 201, saveProfile(engine, principal, await readBody(req)));
        if (area === 'invites' && !id && req.method === 'GET') return send(req, res, 200, listInvites(engine, principal));
        if (area === 'invites' && !id && req.method === 'POST') return send(req, res, 201, createInvite(engine, principal, await readBody(req)));
        if (area === 'invites' && id && sub === 'revoke' && req.method === 'POST') return send(req, res, 200, revokeInvite(engine, principal, id));
        if (area === 'users' && !id && req.method === 'GET') return send(req, res, 200, listOrgUsers(engine, principal));
        if (area === 'users' && id && sub === 'access' && req.method === 'POST') return send(req, res, 200, setUserAccess(engine, principal, id, await readBody(req)));
      }
      m = /^\/api\/stores\/([\w]+)\/(members|settings|onboarding|me)(?:\/([\w.-]{1,80}))?$/.exec(p);
      if (m) {
        const [, sid, area, a1] = m;
        if (area === 'members' && !a1 && req.method === 'GET') return send(req, res, 200, listMembers(engine, principal, sid));
        if (area === 'members' && a1 && req.method === 'POST') return send(req, res, 200, setMember(engine, principal, sid, a1, await readBody(req)));
        if (area === 'settings' && !a1 && req.method === 'GET') return send(req, res, 200, getSettings(engine, principal, sid));
        if (area === 'settings' && !a1 && req.method === 'PUT') { const b = await readBody(req); return send(req, res, 200, putSettings(engine, principal, sid, { data: b.data, ifVersion: b.ifVersion })); }
        if (area === 'onboarding' && !a1 && req.method === 'GET') return send(req, res, 200, getOnboarding(engine, principal, sid));
        if (area === 'onboarding' && a1 && req.method === 'POST') return send(req, res, 200, saveOnboardingStep(engine, principal, sid, a1, await readBody(req)));
        if (area === 'me' && !a1 && req.method === 'GET') return send(req, res, 200, myPermissions(engine, principal, sid));
      }
      m = /^\/api\/stores\/([\w]+)$/.exec(p);
      if (m && req.method === 'PUT') { const b = await readBody(req); return send(req, res, 200, updateStore(engine, principal, m[1], { name: b.name })); }
      if (req.method === 'GET' && p === '/api/stores') return send(req, res, 200, listStores(engine, principal));
      if (req.method === 'POST' && p === '/api/stores') { const b = await readBody(req); return send(req, res, 201, createStore(engine, principal, { name: b.name, environment: b.environment, currency: b.currency, plan: b.plan, master: b.master === true })); }
      // ---- Design Studio ----
      if (p === '/api/theme-imports' && req.method === 'POST') { const b = await readBody(req, 36_000_000); return send(req, res, 201, importThemeZip(engine, principal, { name: b.name, dataBase64: b.dataBase64 })); }
      if (p === '/api/theme-imports' && req.method === 'GET') return send(req, res, 200, { items: listImports(engine, principal), limits: ZIP_LIMITS });
      if (p === '/api/theme-lab/families' && req.method === 'GET') return send(req, res, 200, { items: FAM.listFamilies() });
      m = /^\/api\/theme-lab\/families\/([a-z0-9-]{1,40})\/instantiate$/.exec(p); if (m && req.method === 'POST') { const b = await readBody(req); return send(req, res, 201, FAM.instantiateFamily(engine, principal, m[1], b)); }
      if (p === '/api/theme-lab/adapters' && req.method === 'GET') return send(req, res, 200, LAB.ADAPTER_STATUS);
      if (p === '/api/theme-lab/analyses' && req.method === 'GET') return send(req, res, 200, { items: LAB.listAnalyses(engine, principal) });
      if (p === '/api/theme-lab/analyses' && req.method === 'POST') { const b = await readBody(req, 2_500_000); return send(req, res, 201, LAB.analyzeReference(engine, principal, b)); }
      m = /^\/api\/theme-lab\/analyses\/(ana_\w+)$/.exec(p); if (m && req.method === 'GET') return send(req, res, 200, LAB.getAnalysis(engine, principal, m[1]));
      if (p === '/api/theme-lab/generate' && req.method === 'POST') { const b = await readBody(req, 200_000); return send(req, res, 201, LAB.generateTheme(engine, principal, b)); }
      m = /^\/api\/theme-imports\/(imp_\w+)\/(convert|conversions)$/.exec(p);
      if (m && m[2] === 'convert' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 201, LAB.convertImport(engine, principal, m[1], b.adapter)); }
      if (m && m[2] === 'conversions' && req.method === 'GET') return send(req, res, 200, { items: LAB.listConversions2(engine, principal, m[1]) });
      m = /^\/api\/theme-imports\/(imp_\w+)(\/license)?$/.exec(p);
      if (m && req.method === 'GET' && !m[2]) return send(req, res, 200, getImport(engine, principal, m[1]));
      if (m && req.method === 'POST' && m[2]) { const b = await readBody(req); return send(req, res, 200, resolveLicense(engine, principal, m[1], { licenseRef: b.licenseRef })); }
      m = /^\/api\/design\/(catalog|brands|assets|briefs|docs|renders)(?:\/([\w]+))?(?:\/([\w-]+))?(?:\/([\w.-]+))?$/.exec(p);
      if (m) {
        const [, area, a1, a2, a3] = m;
        if (area === 'catalog' && req.method === 'GET') return send(req, res, 200, { items: DS.catalog(), roles: DS.ROLES, exports: DS.EXPORTS });
        if (area === 'brands') {
          if (!a1 && req.method === 'GET') return send(req, res, 200, { items: DS.listBrands(engine, principal) });
          if (!a1 && req.method === 'POST') return send(req, res, 201, DS.createBrand(engine, principal, await readBody(req)));
          if (a1 && !a2 && req.method === 'PUT') return send(req, res, 200, DS.updateBrand(engine, principal, a1, await readBody(req)));
          if (a1 && a2 === 'kit' && req.method === 'GET') return send(req, res, 200, DS.brandKit(engine, principal, a1));
          if (a1 && a2 === 'restore' && a3 && req.method === 'POST') return send(req, res, 200, DS.restoreBrand(engine, principal, a1, a3));
        } else if (area === 'assets') {
          if (!a1 && req.method === 'GET') return send(req, res, 200, { items: DS.listAssets(engine, principal) });
          if (!a1 && req.method === 'POST') { const b = await readBody(req, 3_500_000); const r = DS.uploadAsset(engine, principal, b); return send(req, res, r.duplicate ? 200 : 201, r); }
          if (a1 && a2 === 'license' && req.method === 'POST') return send(req, res, 200, DS.setAssetLicense(engine, principal, a1, await readBody(req)));
        } else if (area === 'briefs') {
          if (!a1 && req.method === 'GET') return send(req, res, 200, { items: DS.listBriefs(engine, principal) });
          if (!a1 && req.method === 'POST') return send(req, res, 201, DS.createBrief(engine, principal, await readBody(req)));
          if (a1 && !a2 && req.method === 'GET') return send(req, res, 200, DS.briefState(engine, principal, a1));
          if (a1 && a2 === 'route' && req.method === 'POST') return send(req, res, 201, DS.routeBrief(engine, principal, a1, await readBody(req)));
          if (a1 && a2 === 'deliver' && req.method === 'POST') return send(req, res, 200, DS.deliverBrief(engine, principal, a1));
        } else if (area === 'renders' && a1) {
          if (!a2 && req.method === 'GET') return send(req, res, 200, DS.getRender(engine, principal, a1));
          if (a2 === 'step' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, await DS.stepRender(engine, principal, a1, b.frames ?? 10)); }
          if (a2 === 'cancel' && req.method === 'POST') return send(req, res, 200, DS.cancelRender(engine, principal, a1));
          if (a2 === 'resume' && req.method === 'POST') return send(req, res, 200, DS.resumeRender(engine, principal, a1));
          if (a2 === 'frames' && a3 && req.method === 'GET') return send(req, res, 200, DS.renderFrame(engine, principal, a1, a3));
          if (a2 === 'result' && req.method === 'GET') return send(req, res, 200, DS.renderResult(engine, principal, a1));
        } else if (area === 'docs') {
          if (!a1 && req.method === 'GET') return send(req, res, 200, { items: DS.listDocs(engine, principal, { env: url.searchParams.get('env') ?? undefined }) });
          if (!a1 && req.method === 'POST') return send(req, res, 201, DS.createDoc(engine, principal, await readBody(req, 1_500_000)));
          if (a1 && !a2 && req.method === 'GET') return send(req, res, 200, DS.getDoc(engine, principal, a1, url.searchParams.get('version') ? Number(url.searchParams.get('version')) : null));
          if (a1 && !a2 && req.method === 'PUT') return send(req, res, 200, DS.renameDoc(engine, principal, a1, await readBody(req)));
          if (a1 && a2 === 'commands' && req.method === 'POST') return send(req, res, 200, DS.applyCommands(engine, principal, a1, await readBody(req, 1_500_000)));
          if (a1 && a2 === 'undo' && req.method === 'POST') return send(req, res, 200, DS.undo(engine, principal, a1));
          if (a1 && a2 === 'redo' && req.method === 'POST') return send(req, res, 200, DS.redo(engine, principal, a1));
          if (a1 && a2 === 'versions' && !a3 && req.method === 'GET') return send(req, res, 200, DS.listVersions(engine, principal, a1));
          if (a1 && a2 === 'versions' && a3 && req.method === 'POST') return send(req, res, 200, DS.restoreVersion(engine, principal, a1, a3));
          if (a1 && a2 === 'comments' && !a3 && req.method === 'GET') return send(req, res, 200, { items: DS.listComments(engine, principal, a1) });
          if (a1 && a2 === 'comments' && !a3 && req.method === 'POST') return send(req, res, 201, DS.addComment(engine, principal, a1, await readBody(req)));
          if (a1 && a2 === 'comments' && a3 && req.method === 'POST') return send(req, res, 200, DS.resolveComment(engine, principal, a1, a3));
          if (a1 && a2 === 'submit' && req.method === 'POST') return send(req, res, 200, DS.submitReview(engine, principal, a1));
          if (a1 && a2 === 'decision' && req.method === 'POST') return send(req, res, 200, DS.decide(engine, principal, a1, await readBody(req)));
          if (a1 && a2 === 'export' && req.method === 'GET') return send(req, res, 200, DS.exportDoc(engine, principal, a1, { format: url.searchParams.get('format'), version: url.searchParams.get('version') ? Number(url.searchParams.get('version')) : null, scale: url.searchParams.get('scale') ?? 1, variant: url.searchParams.get('variant'), time: url.searchParams.get('time') ?? 0 }));
          if (a1 && a2 === 'instantiate' && req.method === 'POST') return send(req, res, 201, DS.instantiateTemplate(engine, principal, a1, await readBody(req)));
          if (a1 && a2 === 'forward' && req.method === 'POST') return send(req, res, 201, DS.forwardDoc(engine, principal, a1, await readBody(req)));
          if (a1 && a2 === 'renders' && req.method === 'POST') return send(req, res, 201, DS.createRender(engine, principal, a1, await readBody(req)));
          if (a1 && a2 === 'prototype-check' && req.method === 'GET') return send(req, res, 200, DS.prototypeCheck(engine, principal, a1));
          if (a1 && a2 === 'contrast' && req.method === 'GET') return send(req, res, 200, { items: DS.uiContrast(engine, principal, a1) });
          if (a1 && a2 === 'dispatch' && req.method === 'POST') return DS.campaignDispatch();
          if (a1 && a2 === 'ai' && req.method === 'POST') return DS.aiAssist();
        }
      }
      // ---- Commerce App Store ----
      m = /^\/api\/stores\/([\w]+)\/(apps|wallet|reviews|restock|recovery|outbox|offers)(?:\/([^/]{1,200}))?(?:\/([\w.\-]+))?$/.exec(p);
      if (m) {
        const [, sid, area, a1, a2] = m;
        if (area === 'apps') {
          if (!a1 && req.method === 'GET') return send(req, res, 200, { catalog: appCatalog(engine, principal, sid), installed: listInstalled(engine, principal, sid) });
          if (a1 === 'logs' && req.method === 'GET') return send(req, res, 200, { items: appLogs(engine, principal, sid, a2 ?? null) });
          if (a1 && !a2 && req.method === 'POST') { const b = await readBody(req); return send(req, res, 201, appInstall(engine, principal, sid, a1, b.config ?? {})); }
          if (a1 && !a2 && req.method === 'DELETE') return send(req, res, 200, appUninstall(engine, principal, sid, a1));
          if (a1 && a2 === 'config' && req.method === 'PUT') { const b = await readBody(req); return send(req, res, 200, appConfigure(engine, principal, sid, a1, b.config)); }
          if (a1 && a2 === 'enable' && req.method === 'POST') return send(req, res, 200, appSetEnabled(engine, principal, sid, a1, true));
          if (a1 && a2 === 'disable' && req.method === 'POST') return send(req, res, 200, appSetEnabled(engine, principal, sid, a1, false));
          if (a1 && a2 === 'upgrade' && req.method === 'POST') return send(req, res, 200, appUpgrade(engine, principal, sid, a1));
          if (a1 && a2 === 'rollback' && req.method === 'POST') return send(req, res, 200, rollbackApp(engine, principal, sid, a1));
          if (a1 && a2 === 'revoke' && req.method === 'POST') return send(req, res, 200, appRevoke(engine, principal, sid, a1));
        } else if (area === 'wallet' && a1 && req.method === 'GET') return send(req, res, 200, walletOf(engine, principal, sid, decodeURIComponent(a1)));
        else if (area === 'reviews') {
          if (!a1 && req.method === 'GET') return send(req, res, 200, listReviews(engine, principal, sid, { sku: url.searchParams.get('sku') ?? undefined, status: url.searchParams.get('status') ?? 'approved' }));
          if (!a1 && req.method === 'POST') return send(req, res, 201, submitReview(engine, principal, sid, await readBody(req)));
          if (a1 && a2 === 'moderate' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, moderateReview(engine, principal, sid, a1, b.decision)); }
        } else if (area === 'restock' && !a1 && req.method === 'POST') return send(req, res, 201, subscribeRestock(engine, principal, sid, await readBody(req)));
        else if (area === 'recovery' && a1 === 'run' && req.method === 'POST') return send(req, res, 200, runCartRecovery(engine, principal, sid));
        else if (area === 'outbox' && !a1 && req.method === 'GET') return send(req, res, 200, { items: outbox(engine, principal, sid) });
        else if (area === 'offers' && a1 && req.method === 'POST') return send(req, res, 200, respondOffer(engine, principal, sid, a1, await readBody(req)));
      }
      // ---- Checkout Studio: sessao -> cotacao -> pagamento -> webhook; layouts versionados ----
      m = /^\/api\/stores\/([\w]+)\/checkout\/(sessions|coupons|layouts|ledger|webhooks|compat|shipping|experiments|attempts|refunds)(?:\/([\w.\-]+))?(?:\/([\w.\-]+))?$/.exec(p);
      if (m) {
        const [, sid, area, a1, a2] = m; const idem = req.headers['idempotency-key'];
        if (area === 'sessions') {
          if (!a1 && req.method === 'POST') { const b = await readBody(req); return send(req, res, 201, startSession(engine, principal, sid, b)); }
          if (a1 && !a2 && req.method === 'GET') return send(req, res, 200, getSession(engine, principal, sid, a1));
          if (a1 && a2 === 'quote' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 201, checkoutQuote(engine, principal, sid, a1, b)); }
          if (a1 && a2 === 'confirm' && req.method === 'POST') { const b = await readBody(req); const out = checkoutConfirm(engine, principal, sid, a1, b, idem); return send(req, res, out.replayed ? 200 : 201, out); }
          if (a1 && a2 === 'attempts' && req.method === 'GET') return send(req, res, 200, listAttempts(engine, principal, sid, a1));
        } else if (area === 'coupons' && !a1 && req.method === 'POST') return send(req, res, 201, createCoupon(engine, principal, sid, await readBody(req)));
        else if (area === 'layouts') {
          if (!a1 && req.method === 'GET') return send(req, res, 200, layoutState(engine, principal, sid));
          if (!a1 && req.method === 'POST') { const b = await readBody(req); return send(req, res, 201, saveLayout(engine, principal, sid, b.layout)); }
          if (a1 === 'rollback' && req.method === 'POST') return send(req, res, 200, rollbackLayout(engine, principal, sid));
          if (/^\d+$/.test(a1 ?? '') && a2 === 'approve' && req.method === 'POST') return send(req, res, 200, approveLayout(engine, principal, sid, a1));
          if (/^\d+$/.test(a1 ?? '') && a2 === 'activate' && req.method === 'POST') return send(req, res, 200, activateLayout(engine, principal, sid, a1));
          if (/^\d+$/.test(a1 ?? '') && a2 === 'preview' && req.method === 'GET') return send(req, res, 200, previewLayout(engine, principal, sid, a1, url.searchParams.get('state') ?? 'success'));
        } else if (area === 'ledger' && a1 && req.method === 'GET') return send(req, res, 200, getLedger(engine, principal, sid, a1));
        else if (area === 'refunds' && a1 && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, refundOrder(engine, principal, sid, a1, b, idem)); }
        else if (area === 'webhooks' && !a1 && req.method === 'GET') return send(req, res, 200, { items: webhookInbox(engine, principal, sid) });
        else if (area === 'webhooks' && a1 === 'simulate' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, fixtureDeliver(engine, principal, sid, b)); }
        else if (area === 'attempts' && a1 && a2 === 'reconcile' && req.method === 'POST') return send(req, res, 200, checkoutReconcile(engine, principal, sid, a1));
        else if (area === 'compat' && req.method === 'GET') return send(req, res, 200, compatibilityMatrix());
        else if (area === 'shipping' && req.method === 'GET') return send(req, res, 200, shippingQuote(url.searchParams.get('cep') ?? '', Number(url.searchParams.get('qty') ?? 1)));
        else if (area === 'experiments' && req.method === 'POST') return send(req, res, 200, assignExperiment(engine, principal, sid, await readBody(req)));
      }
      m = /^\/api\/stores\/([\w]+)\/code(?:\/(capabilities|validate|publish|rollback|diff|preview|file))?$/.exec(p);
      if (m) {
        const [, sid, act] = m; const q = new URL(req.url, 'http://x').searchParams;
        if (!act && req.method === 'GET') return send(req, res, 200, { items: CODE.listFiles(engine, principal, sid) });
        if (act === 'capabilities' && req.method === 'GET') return send(req, res, 200, CODE.codeCapabilities(engine, principal, sid));
        if (act === 'file' && req.method === 'GET') return send(req, res, 200, CODE.getFile(engine, principal, sid, q.get('path'), q.get('version')));
        if (act === 'diff' && req.method === 'GET') return send(req, res, 200, CODE.diffFile(engine, principal, sid, { path: q.get('path'), from: q.get('from'), to: q.get('to') }));
        if (req.method === 'POST') { const b = await readBody(req, 300_000);
          if (!act) return send(req, res, 201, CODE.saveFile(engine, principal, sid, b));
          if (act === 'validate') return send(req, res, 200, CODE.validateFile(engine, principal, sid, b));
          if (act === 'publish') return send(req, res, 200, CODE.publishFile(engine, principal, sid, b));
          if (act === 'rollback') return send(req, res, 200, CODE.rollbackFile(engine, principal, sid, b));
          if (act === 'preview') return send(req, res, 200, CODE.previewCode(engine, principal, sid, b)); }
      }
      m = /^\/api\/stores\/([\w]+)\/performance$/.exec(p);
      if (m && req.method === 'GET') { const q = new URL(req.url, 'http://x').searchParams; const r = PDP.renderProduct(engine, principal, m[1], q.get('sku'), { device: q.get('device') ?? 'desktop' }); const c = perfCompare({ html: r.html, css: r.css, tokens: r.tokens }); return send(req, res, 200, { sku: r.sku, device: r.device, ...c, engines: { staticAudit: 'local', lighthouse: 'nao executado no servidor (use o script de navegador)', webVitals: 'medidos no navegador', axe: 'regras estaticas equivalentes parciais; axe-core nao instalado' } }); }
      m = /^\/api\/stores\/([\w]+)\/(pdp|mobile)(?:\/(\w+))?$/.exec(p);
      if (m) {
        const [, sid, kind, act] = m; const q = new URL(req.url, 'http://x').searchParams;
        if (kind === 'pdp') {
          if (!act && req.method === 'GET') return send(req, res, 200, PDP.pdpState(engine, principal, sid));
          if (act === 'versions' && req.method === 'GET') return send(req, res, 200, PDP.getPdpVersion(engine, principal, sid, { scopeType: q.get('scopeType') ?? 'default', scopeKey: q.get('scopeKey') ?? '*', version: q.get('version') }));
          if (act === 'render' && req.method === 'GET') return send(req, res, 200, PDP.renderProduct(engine, principal, sid, q.get('sku'), { device: q.get('device') ?? 'desktop', cep: q.get('cep'), qty: Number(q.get('qty') ?? 1) }));
          if (req.method === 'POST') { const b = await readBody(req, 500_000);
            if (!act) return send(req, res, 201, PDP.savePdp(engine, principal, sid, { scopeType: b.scopeType, scopeKey: b.scopeKey, config: b.config }));
            if (act === 'activate') return send(req, res, 200, PDP.activatePdp(engine, principal, sid, { scopeType: b.scopeType, scopeKey: b.scopeKey, version: b.version }));
            if (act === 'rollback') return send(req, res, 200, PDP.rollbackPdp(engine, principal, sid, { scopeType: b.scopeType, scopeKey: b.scopeKey }));
            if (act === 'draft') return send(req, res, 200, PDP.renderProduct(engine, principal, sid, b.sku, { device: b.device, cep: b.cep, draft: b.config })); }
        } else {
          if (!act && req.method === 'GET') return send(req, res, 200, PDP.mobileState(engine, principal, sid));
          if (req.method === 'POST') { const b = await readBody(req, 100_000);
            if (!act) return send(req, res, 201, PDP.saveMobile(engine, principal, sid, b.config));
            if (act === 'activate') return send(req, res, 200, PDP.activateMobile(engine, principal, sid, b.version));
            if (act === 'rollback') return send(req, res, 200, PDP.rollbackMobile(engine, principal, sid)); }
        }
      }
      m = /^\/api\/stores\/([\w]+)\/(products|orders|stock|theme|plan|entitlements)(?:\/([\w.\-]+))?(?:\/([\w.\-]+))?(?:\/([\w.\-]+))?$/.exec(p);
      if (m) {
        const [, sid, area, a1, a2, a3] = m;
        if (area === 'products') {
          if (!a1) { if (req.method === 'GET') return send(req, res, 200, listProducts(engine, principal, sid, { q: url.searchParams.get('q') ?? '', category: url.searchParams.get('category') ?? '' })); if (req.method === 'POST') return send(req, res, 201, createProduct(engine, principal, sid, await readBody(req))); }
          else if (a1 === 'import' && !a2 && req.method === 'POST') { const b = await readBody(req, 2_000_000); return send(req, res, 200, importProducts(engine, principal, sid, b.rows)); }
          else if (!a2) { if (req.method === 'GET') return send(req, res, 200, getProduct(engine, principal, sid, a1)); if (req.method === 'PUT') return send(req, res, 200, updateProduct(engine, principal, sid, a1, await readBody(req))); }
          else if (a2 === 'ai-draft' && !a3 && req.method === 'POST') return send(req, res, 200, proposeAiDraft(engine, principal, sid, a1, await readBody(req)));
          else if (a2 === 'ai-draft' && a3 === 'review' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, reviewAiDraft(engine, principal, sid, a1, b.decision)); }
        } else if (area === 'entitlements' && !a1 && req.method === 'GET') return send(req, res, 200, storeEntitlements(engine, principal, sid));
        else if (area === 'plan' && !a1 && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, setStorePlan(engine, principal, sid, b.plan)); }
        else if (area === 'stock' && !a1 && req.method === 'POST') { const b = await readBody(req); const out = adjustStock(engine, principal, sid, { sku: b.sku, delta: b.delta, eventId: req.headers['idempotency-key'] ?? b.eventId, reason: b.reason }); return send(req, res, out.replayed ? 200 : 201, out); }
        else if (area === 'orders') {
          if (!a1 && req.method === 'GET' && req.url.includes('?')) { const qs = Object.fromEntries(new URL(req.url, 'http://x').searchParams); return send(req, res, 200, searchOrders(engine, principal, sid, qs)); }
          if (a1 === 'states' && req.method === 'GET') return send(req, res, 200, ORDER_STATES);
          if (a1 && !a2 && req.method === 'GET') return send(req, res, 200, getOrderDetail(engine, principal, sid, a1));
          if (a2 === 'state' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, changeState(engine, principal, sid, a1, { to: b.to, note: b.note })); }
          if (a2 === 'review' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, markPaymentReview(engine, principal, sid, a1, { reason: b.reason })); }
          if (a2 === 'tracking' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 200, setTracking(engine, principal, sid, a1, b)); }
          if (a2 === 'notes' && req.method === 'POST') { const b = await readBody(req); return send(req, res, 201, addNote(engine, principal, sid, a1, { note: b.note })); }
          if (!a1) { if (req.method === 'GET') return send(req, res, 200, listOrders(engine, principal, sid)); if (req.method === 'POST') { const b = await readBody(req); const out = createOrder(engine, principal, sid, { items: b.items }, req.headers['idempotency-key']); return send(req, res, out.replayed ? 200 : 201, out); } }
          else if (a2 === 'payment-events' && req.method === 'POST') { const b = await readBody(req); const out = paymentEvent(engine, principal, sid, a1, { eventId: req.headers['idempotency-key'] ?? b.eventId, kind: b.kind }); return send(req, res, out.replayed ? 200 : 201, out); }
        } else if (area === 'theme') {
          if (!a1) { if (req.method === 'GET') return send(req, res, 200, themeState(engine, principal, sid)); if (req.method === 'POST') { const b = await readBody(req); return send(req, res, 201, saveTheme(engine, principal, sid, { name: b.name, sections: b.sections })); } }
          else if (a1 === 'rollback' && req.method === 'POST') return send(req, res, 200, rollbackTheme(engine, principal, sid));
          else if (/^\d+$/.test(a1) && !a2 && req.method === 'GET') return send(req, res, 200, themePreview(engine, principal, sid, Number(a1)));
          else if (/^\d+$/.test(a1) && a2 === 'activate' && req.method === 'POST') return send(req, res, 200, activateTheme(engine, principal, sid, a1));
        }
      }
      if (req.method === 'GET' && p === '/api/factory/templates') return send(req, res, 200, Object.entries(TEMPLATES).map(([id, t]) => ({ id, ...t })));
      if (req.method === 'POST' && p === '/api/factory/projects') { const b = await readBody(req, 200_000); return send(req, res, 201, createFromFactory(engine, principal, b)); }
      m = /^\/api\/projects\/(prj_[0-9a-f]+)\/(detail|links|archive-impact|archive|unarchive|meta)$/.exec(p);
      if (m) {
        const id = m[1];
        if (req.method === 'GET' && m[2] === 'detail') return send(req, res, 200, PX.projectDetail(engine, principal, id));
        if (req.method === 'GET' && m[2] === 'links') return send(req, res, 200, PX.listLinks(engine, principal, id));
        if (req.method === 'GET' && m[2] === 'archive-impact') return send(req, res, 200, PX.archiveImpact(engine, principal, id));
        if (req.method === 'POST' && m[2] === 'links') { const b = await readBody(req); return send(req, res, 201, PX.addLink(engine, principal, id, { kind: b.kind, ref: b.ref, label: b.label })); }
        if (req.method === 'POST' && m[2] === 'meta') { const b = await readBody(req); return send(req, res, 200, PX.setMeta(engine, principal, id, b)); }
        if (req.method === 'POST' && (m[2] === 'archive' || m[2] === 'unarchive')) { const b = await readBody(req); return send(req, res, 200, PX.setArchived(engine, principal, id, m[2] === 'archive', { acknowledge: b.acknowledge })); }
      }
      if (req.method === 'POST' && (m = /^\/api\/projects\/(prj_[0-9a-f]+)\/links\/(lnk_[0-9a-f]+)\/delete$/.exec(p))) return send(req, res, 200, PX.removeLink(engine, principal, m[1], m[2]));
      m = /^\/api\/projects\/(prj_[0-9a-f]+)\/ws\/([a-z-]+)(?:\/([\w.\/-]+))?$/.exec(p);
      if (m) {
        const [, id, op, arg] = m; const br = url.searchParams.get('branch') ?? 'main'; const cm = url.searchParams.get('commit') ?? undefined;
        if (req.method === 'GET') {
          if (op === 'branches') return send(req, res, 200, WS.listBranches(engine, principal, id));
          if (op === 'files') return send(req, res, 200, WS.listFiles(engine, principal, id, { branch: br, commit: cm }));
          if (op === 'file') return send(req, res, 200, WS.readFile(engine, principal, id, url.searchParams.get('path') ?? '', { branch: br, commit: cm }));
          if (op === 'log') return send(req, res, 200, WS.log(engine, principal, id, { branch: br, limit: Number(url.searchParams.get('limit') ?? 50) || 50 }));
          if (op === 'diff') return send(req, res, 200, WS.diff(engine, principal, id, { from: url.searchParams.get('from') ?? '', to: url.searchParams.get('to') ?? '' }));
          if (op === 'verify') return send(req, res, 200, WS.verifyCommit(engine, principal, id, url.searchParams.get('commit') ?? ''));
          if (op === 'runs') return send(req, res, 200, TERM.history(engine, principal, id));
          if (op === 'tasks') return send(req, res, 200, TERM.listTasks(engine, principal, id));
          if (op === 'commands') return send(req, res, 200, TERM.COMMANDS);
        } else if (req.method === 'POST') {
          const b = await readBody(req, 6 * 1024 * 1024);
          if (op === 'branches' && !arg) return send(req, res, 201, WS.createBranch(engine, principal, id, { name: b.name, from: b.from }));
          if (op === 'branches' && arg?.endsWith('/delete')) return send(req, res, 200, WS.deleteBranch(engine, principal, id, arg.slice(0, -7)));
          if (op === 'commit') return send(req, res, 201, WS.commitChanges(engine, principal, id, { branch: b.branch ?? 'main', message: b.message, changes: b.changes, expectedHead: b.expectedHead }));
          if (op === 'restore') return send(req, res, 201, WS.restore(engine, principal, id, { branch: b.branch ?? 'main', commit: b.commit, message: b.message }));
          if (op === 'merge') return send(req, res, 201, WS.merge(engine, principal, id, { from: b.from, into: b.into ?? 'main', message: b.message }));
          if (op === 'term') return send(req, res, 200, await TERM.runCommand(engine, principal, id, { command: b.command, branch: b.branch ?? 'main' }));
          if (op === 'tasks' && !arg) return send(req, res, 201, TERM.saveTask(engine, principal, id, { name: b.name, command: b.command }));
          if (op === 'tasks' && arg?.endsWith('/delete')) return send(req, res, 200, TERM.deleteTask(engine, principal, id, arg.slice(0, -7)));
          if (op === 'release') { // Distribuir: congela um commit como release imutavel (motor existente). Promover a ambiente continua sendo outra decisao.
            const snap = WS.listFiles(engine, principal, id, { commit: b.commit, branch: b.branch ?? 'main' }); const files = {};
            for (const f of snap.files) { const r = WS.readFile(engine, principal, id, f.path, { commit: snap.commit }); if (r.binary) throw Object.assign(new Error('BAD_REQUEST'), { code: 'BAD_REQUEST', detail: { reason: `release aceita só texto: ${f.path} é binário` } }); files[f.path] = r.content; }
            return send(req, res, 201, { ...createRelease(engine, principal, id, { version: b.version, entry: b.entry, files }), commit: snap.commit });
          }
        }
      }
      m = /^\/api\/projects\/([\w]+)\/releases$/.exec(p);
      if (req.method === 'GET' && m) return send(req, res, 200, listReleases(engine, principal, m[1]));
      if (req.method === 'POST' && m) { const b = await readBody(req, 2_000_000); return send(req, res, 201, createRelease(engine, principal, m[1], { version: b.version, entry: b.entry, files: b.files })); }
      m = /^\/api\/projects\/([\w]+)\/runtime$/.exec(p);
      if (req.method === 'GET' && m) return send(req, res, 200, runtimeStatus(engine, principal, m[1]));
      m = /^\/api\/projects\/([\w]+)\/runtime\/(sandbox|testing|staging)\/(start|stop|rollback|logs)$/.exec(p);
      if (m && req.method === 'GET' && m[3] === 'logs') return send(req, res, 200, runtimeLogs(engine, principal, m[1], m[2]));
      if (m && req.method === 'POST') {
        if (m[3] === 'start') return send(req, res, 200, await startRuntime(engine, principal, m[1], m[2]));
        if (m[3] === 'stop') return send(req, res, 200, await stopRuntime(engine, principal, m[1], m[2]));
        if (m[3] === 'rollback') return send(req, res, 200, await rollbackRuntime(engine, principal, m[1], m[2], req.headers['idempotency-key'] ?? `rb-${Date.now()}`));
      }
      m = /^\/api\/projects\/([\w]+)\/tests\/matrix$/.exec(p);
      if (req.method === 'GET' && m) return send(req, res, 200, matrix(engine, principal, m[1]));
      m = /^\/api\/projects\/([\w]+)\/tests$/.exec(p);
      if (req.method === 'POST' && m) { const b = await readBody(req); return send(req, res, 201, defineCase(engine, principal, m[1], { key: b.key, title: b.title, area: b.area, action: b.action })); }
      m = /^\/api\/projects\/([\w]+)\/tests\/([\w.\-]{2,40})\/runs$/.exec(p);
      if (req.method === 'GET' && m) return send(req, res, 200, history(engine, principal, m[1], m[2]));
      if (req.method === 'POST' && m) { const b = await readBody(req); const out = recordRun(engine, principal, m[1], m[2], { environment: b.environment, result: b.result, version: b.version, evidence: b.evidence }, req.headers['idempotency-key']); return send(req, res, out.replayed ? 200 : 201, out); }
      m = /^\/api\/projects\/([\w]+)$/.exec(p);
      if (req.method === 'GET' && m) return send(req, res, 200, getProject(engine, principal, m[1]));
      m = /^\/api\/projects\/([\w]+)\/promote$/.exec(p);
      if (req.method === 'POST' && m) { const b = await readBody(req); const out = promote(engine, principal, { projectId: m[1], environment: b.environment, version: b.version ?? 'v1', operationId: req.headers['idempotency-key'] }); return send(req, res, out.replayed ? 200 : 201, out); }

      m = /^\/api\/sessions\/([\w]+)$/.exec(p);
      if (req.method === 'GET' && m) { sessionFor(principal, m[1]); return send(req, res, 200, boardProjection(db, m[1])); }
      m = /^\/api\/sessions\/([\w]+)\/run$/.exec(p);
      if (req.method === 'POST' && m) { sessionFor(principal, m[1], 'engine.run'); if (background) kick(); return send(req, res, 202, { accepted: true, correlation_id: corr }); }
      m = /^\/api\/sessions\/([\w]+)\/cancel$/.exec(p);
      if (req.method === 'POST' && m) { sessionFor(principal, m[1]); engine.cancelSession(principal, m[1]); return send(req, res, 202, { accepted: true, correlation_id: corr }); }

      m = /^\/api\/tasks\/([\w:-]+)\/(approve|reject|reopen)$/.exec(p);
      if (req.method === 'POST' && m) {
        const t = engine.getTask(m[1]);
        if (!t) throw Object.assign(new Error('nf'), { code: 'NOT_FOUND' });
        sessionFor(principal, t.session_id);
        const b = await readBody(req);
        engine[m[2]](principal, m[1], { note: typeof b.note === 'string' ? b.note.slice(0, 500) : undefined });
        if (background) kick();
        return send(req, res, 200, { ok: true, correlation_id: corr });
      }

      m = /^\/api\/artifacts\/([\w]+)$/.exec(p);
      if (req.method === 'GET' && m) return sendFile(req, res, artifactFor(principal, m[1]));
      m = /^\/api\/artifacts\/([\w]+)\/link$/.exec(p);
      if (req.method === 'POST' && m) {
        const a = artifactFor(principal, m[1], 'artifact.link');
        const token = crypto.randomBytes(32).toString('hex'); const now = engine.now();
        db.prepare('INSERT INTO links(id,artifact_id,user_id,auth_session,issued_at,expires_at) VALUES (?,?,?,?,?,?)').run(sha256(token), a.id, principal.id, principal.sessionId, now, now + LINK_TTL_MS);
        audit(db, { actor: principal.id, orgId: principal.orgId, action: 'artifact.link', resource: a.id, decision: 'allow', now });
        return send(req, res, 201, { url: `/d/${token}`, expiresAt: now + LINK_TTL_MS });
      }

      { const r2 = match2(req.method, p); if (r2) { const b2 = req.method === 'POST' ? await readBody(req, r2.route.max) : {}; const out = await r2.route.run({ engine, principal, m: r2.m, b: b2, q: new URL(req.url, 'http://x').searchParams }); if (out?.__raw) { res.writeHead(out.__raw.status, { 'X-Content-Type-Options': 'nosniff', ...out.__raw.headers }); return res.end(out.__raw.body); } return send(req, res, req.method === 'POST' ? 201 : 200, out); } }
      // ---- administracao (papel owner + MFA recente, validados no servidor) ----
      if (req.method === 'POST' && (p === '/api/admin/suspend' || p === '/api/admin/resume')) {
        const b = await readBody(req);
        const out = p.endsWith('suspend') ? engine.suspend(principal, { scope: b.scope, target: b.target ?? principal.orgId }) : { lifted: engine.resume(principal, { scope: b.scope, target: b.target ?? principal.orgId }) };
        if (background && p.endsWith('resume')) kick();
        return send(req, res, 200, out);
      }
      m = /^\/api\/admin\/users\/([\w:.\- ()]+)\/revoke$/.exec(p);
      if (req.method === 'POST' && m) return send(req, res, 200, engine.revokeUser(principal, decodeURIComponent(m[1])));
      m = /^\/api\/admin\/auth-sessions\/([0-9a-f]{64})\/revoke$/.exec(p);
      if (req.method === 'POST' && m) return send(req, res, 200, engine.revokeAuthSession(principal, m[1]));
      if (req.method === 'POST' && p === '/api/admin/budget') { const b = await readBody(req); engine.setBudget(principal, { projectId: String(b.projectId), tokenCeiling: b.tokenCeiling }); return send(req, res, 200, { ok: true }); }
      if (req.method === 'POST' && p === '/api/admin/reconcile') { const b = await readBody(req); const n = engine.reconcileRestore(principal, { action: b.action }); if (background) kick(); return send(req, res, 200, { reconciled: n }); }
      if (req.method === 'GET' && (p === '/api/audit' || p === '/api/alerts')) {
        engine._assert(principal, 'audit.read', { orgId: principal.orgId });
        return send(req, res, 200, p === '/api/audit' ? listAudit(db, principal.orgId) : evaluateAlerts(db, principal.orgId, { now: engine.now() }));
      }
      m = /^\/api\/diagnostics\/([\w]+)$/.exec(p);
      if (req.method === 'GET' && m) { const d = engine.getDiagnostic(principal, m[1]); return d ? send(req, res, 200, d) : fail(req, res, 'NOT_FOUND', corr); }
      return fail(req, res, 'NOT_FOUND', corr);
    } catch (e) {
      const code = e.code === 'FORBIDDEN' && e.reason === 'MFA_REQUIRED' ? 'MFA_REQUIRED' : e.code;
      if (STATUS[code]) return fail(req, res, code, corr, undefined, ['BAD_REQUEST', 'UNPROCESSABLE', 'PLAN_LIMIT', 'QUOTA_EXCEEDED', 'CONFLICT', 'LIMIT_EXCEEDED', 'SOURCE_BLOCKED', 'DEST_NOT_WIRED', 'AI_UNAVAILABLE', 'AI_NOT_ROUTED', 'MODEL_NOT_FREE', 'BUDGET_BLOCKED', 'PROVIDER_UNAVAILABLE', 'ISOLATION_UNAVAILABLE', 'SECRET_BLOCKED', 'VALIDATION_FAILED', 'EVIDENCE_REQUIRED', 'SEPARATION_OF_DUTIES', 'VERSION_NOT_ELIGIBLE', 'MERGE_CONFLICT', 'COMMAND_NOT_ALLOWED', 'BUSY', 'LINK_KIND_NOT_WIRED', 'SOURCE_UNREACHABLE', 'SOURCE_NOT_FOUND', 'SOURCE_AUTH', 'CREDENTIAL_UNAVAILABLE', ...CODES3].includes(code) && e.detail && typeof e.detail === 'object' ? e.detail : undefined);
      const incident = engine._restricted(`HTTP ${req.method} ${String(req.url).slice(0, 200)} :: ${e.stack ?? e.message}`);
      return fail(req, res, 'INTERNAL', corr, incident);
    }
  };

  return http.createServer((req, res) => { handle(req, res); });
}

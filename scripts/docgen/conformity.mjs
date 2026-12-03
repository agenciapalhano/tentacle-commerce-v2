// Confronto: Caderno 18 (menus/destinos) + AD07 (tecnologia/aceite) + fontes originais × código/UI/rotas atuais.
// Uso: node scripts/docgen/conformity.mjs <dir-com-originais-texto>
import fs from 'node:fs';
import { collectRoutes, collectUI } from './extract.mjs';
import { SYSTEMS } from './systems.mjs';
const O = process.argv[2];
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const cad = J('scripts/docgen/orig/cad18.json'), ad7 = J('scripts/docgen/orig/ad07.json');
const caps = J('backlog/capabilities.json');
const routes = collectRoutes(); const ui = collectUI();
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// ---------- fontes originais indexadas ----------
const DOCS = { MASTERBOOK: 'Masterbook R01', AD01: 'TECH-AD01', AD02: 'INT-AD02', AD03: 'ARCH-AD03', MAP01: 'MAP-01', CAD17: 'Especificação 17', AD04R07: 'COMMERCE-AD04 R07', AD05: 'CODE-AD05', AD06: 'DESIGN-AD06 R02', AD08: 'SITE-AD08', AD09: 'INT-AD09', AD10: 'AI-AD10', AD11: 'SEC-AD11', AD12: 'INFRA-AD12', AD13: 'MKT-AD13', AD14: 'ARCH-AD14', AD15: 'DOC-AD15', AD16: 'CUST-AD16' };
const SRC = {};
for (const k of Object.keys(DOCS)) {
  const lines = fs.readFileSync(`${O}/${k}.txt`, 'utf8').split('\n').map((l) => l.trim());
  let head = '';
  SRC[k] = lines.map((l, i) => { if (l.length < 90 && /^\d{1,2}([.\d]*)?\s*[—.\-]\s*\S|^\d+\.\s/.test(l)) head = l; return { i: i + 1, l, h: head }; }).filter((x) => x.l.length > 30);
}
const sourceStats = Object.fromEntries(Object.keys(DOCS).map((k) => [k, { nome: DOCS[k], paragrafos: SRC[k].length, chars: fs.statSync(`${O}/${k}.txt`).size }]));
sourceStats.CAD18 = { nome: 'Caderno 18 (menus, subgrupos e destinos)', paragrafos: 0, chars: fs.statSync(`${O}/CAD18.md`).size };
const PREFER = ['MASTERBOOK', 'AD03', 'CAD17', 'AD09', 'AD10', 'AD11', 'AD12', 'AD13', 'AD14', 'AD15', 'AD16', 'AD05', 'AD06', 'AD08', 'AD04R07', 'AD01', 'AD02', 'MAP01'];
function mentions(name, max = 3) {
  const n = norm(name); const out = [];
  for (const k of PREFER) {
    const hit = SRC[k].filter((x) => norm(x.l).includes(n) && !/^TDC-CAP-/.test(x.l) && x.l.length < 1400);
    for (const x of hit.slice(0, k === 'MASTERBOOK' || k === 'AD03' ? 2 : 1)) out.push({ doc: DOCS[k], sec: x.h.slice(0, 60), ln: x.i, txt: x.l.slice(0, 330) });
    if (out.length >= max) break;
  }
  return out.slice(0, max);
}
// ---------- implementação atual ----------
const sysOf = (cid) => SYSTEMS.filter((s) => s.caps.includes(cid.replace('TDC-CAP-', ''))).map((s) => s.id);
const viewsOf = (cid) => ui.views.filter((v) => v.cap === cid);
const menuOf = (cid) => { for (const g of ui.MENU) for (const it of g.items) if (it.cap === cid) return { grupo: g.g, titulo: it.t, subs: it.subs }; return null; };
const routesOf = (c) => { const f = (c.evidence || '').split(/[,;\s]+/).filter((x) => x.startsWith('src/')); return routes.filter((r) => f.includes(r.file)); };
// ---------- tecnologia ----------
const TECH = [
  [/^postgresql$|inbox postgresql|pgvector|qdrant|pgbackrest/i, 'substituída', 'node:sqlite (SQLite embutido do Node 22): zero infraestrutura e R$0; transações ACID equivalentes para o piloto. Limites: sem RLS nativo, sem concorrência multiusuário pesada, sem vetores. Isolamento por organização é feito no backend e provado por teste; migração para PostgreSQL exige servidor autorizado.'],
  [/rls/i, 'não incorporada', 'Recurso do PostgreSQL; substituído por checagem de organização em toda consulta (teste de isolamento entre organizações).'],
  [/auth\.js|keycloak|oidc|oauth2?|oauth pkce|webauthn|jose/i, 'parcial/substituída', 'Identidade própria (scrypt, sessões revogáveis, TOTP). OIDC/OAuth/WebAuthn/passkeys não incorporados; bibliotecas gratuitas MIT (ex.: jose) podem ser vendorizadas quando houver SSO.'],
  [/^mfa$/i, 'usada', 'TOTP próprio (src/totp.js) exigido em ações críticas.'],
  [/^rbac|abac|opa/i, 'parcial', 'RBAC por papel no backend (src/authz.js, default deny). ABAC/OPA não incorporados.'],
  [/zod|ajv|json schema|schema$|^schema /i, 'substituída', 'Validação própria sem dependências (src/schemas.js, theme-schema.js). AJV/Zod são MIT e podem ser vendorizados se houver necessidade.'],
  [/gitleaks/i, 'substituída', 'scripts/scan-secrets.mjs (árvore e histórico). Gitleaks (MIT) não instalado.'],
  [/opentelemetry|prometheus|grafana/i, 'não incorporada', 'Sem coletor/servidor de observabilidade; trilha de auditoria própria. Grafana é AGPL-3.0 (análise de fronteira de serviço pendente).'],
  [/monaco/i, 'bloqueada (BLK-04)', 'Editor textual local no lugar; Monaco (MIT) não vendorizado ainda — licença permite; pendente decisão/execução.'],
  [/xterm|pty|^ssh$|lsp|^dap$|job control/i, 'não incorporada', 'Terminal remoto interativo/LSP/DAP ausentes; execução de comandos é registro por API.'],
  [/grapesjs/i, 'usada', 'GrapesJS 0.23.9 vendorizado em src/web/vendor (BSD-3) no Editor visual.'],
  [/three/i, 'usada', 'three 0.170.0 vendorizado (MIT) no viewport 3D do Design Studio.'],
  [/^git$|git hashes|apis de repositório|branch protection/i, 'parcial', 'Git privado usado para custódia; Repository Center parcial (registro/verificação).'],
  [/openrouter|adaptadores openrouter|budget guard|ledger de tokens/i, 'usada', 'Provedor OpenRouter pelo backend com ledger e orçamento; chamada real BLOCKED (chave recusada, BLK-01).'],
  [/ollama/i, 'não incorporada', 'Fora da ordem vigente (IA somente OpenRouter, modelos gratuitos).'],
  [/temporal|n8n|nats|rabbitmq|^outbox$|motor de workflow existente|workflow$/i, 'substituída', 'Fila/worker durável próprio em SQLite com retomada após kill -9 (REC-01). Temporal (MIT) e n8n (licença restritiva) não adotados; reavaliar só se houver lacuna comprovada.'],
  [/react flow|mermaid|echarts|recharts|dnd-kit|storybook|tiptap|prosemirror|puck|react hook form|konva|fabric/i, 'não incorporada', 'Painel em JavaScript puro sem framework e sem dependências; bibliotecas MIT podem ser vendorizadas por módulo quando a tela for construída.'],
  [/playwright|axe/i, 'parcial', 'Playwright usado fora do runtime para capturas e verificação de navegador; axe (acessibilidade) não executado.'],
  [/lighthouse/i, 'não incorporada', 'Lighthouse real não executado; PRF-01 mede antes/depois por heurística própria.'],
  [/vitest|pytest/i, 'substituída', 'node:test nativo (198 casos).'],
  [/ffmpeg|ffprobe/i, 'parcial', 'ffmpeg 6.1.1 usado só em verificação de renders; sem pipeline de vídeo no produto.'],
  [/whisper|remotion|comfyui|blender|wavesurfer|web audio|motion|web animations|sharp/i, 'não incorporada', 'Ferramenta criativa externa ou com licença especial (Remotion/Blender/ComfyUI exigem análise); BLK-05.'],
  [/pptxgenjs/i, 'substituída', 'Gerador PPTX próprio (OOXML) validado com LibreOffice; equivalente funcional para o escopo editável implementado.'],
  [/penpot|theia/i, 'bloqueada', 'Exigem infraestrutura e análise de licença (MPL-2.0/EPL-2.0); BLK-05.'],
  [/nginx|caddy|kong|traefik|reverse proxy/i, 'substituída', 'Traefik/Docker preparados em deploy/ (não aplicados em servidor); Caddy/Nginx equivalentes quando houver host.'],
  [/restic|criptografia|restore/i, 'substituída', 'Backup/restore próprio com verificação (src/backup.js).'],
  [/nodemailer|mjml|smtp|spf|dkim|dmarc/i, 'não incorporada', 'Mail Center ausente.'],
  [/csv-parse|importador/i, 'substituída', 'Importador próprio (CSV) no Commerce Studio.'],
  [/liquidjs|twig|stencil/i, 'parcial', 'Conversor Liquid/HTML próprio e parcial; Twig/Stencil apenas inventário (BLK-03).'],
  [/matomo|umami|ga4|chatwoot|mautic|meta|tiktok|google drive api|search console|performark|marketing hub/i, 'não incorporada', 'Conector real exige conta de teste/autorização (BLK-02); sem integração.'],
  [/openbao|vault|secret refs|credential engine/i, 'substituída', 'Cofre próprio AES-256-GCM com referência de segredo (src/vault.js); chave-mestra em KMS pendente.'],
  [/syft|grype|sbom|spdx|osv|owasp zap|renovate/i, 'não incorporada', 'Sem SBOM/scanner de vulnerabilidade; manifesto de build e lockfile próprios.'],
  [/sse/i, 'não incorporada', 'Sem streaming SSE; atualização por consulta.'],
  [/mcp/i, 'não incorporada', 'MCP Gateway ausente.'],
  [/swagger|redoc|spectral|prism|openapi|asyncapi/i, 'parcial', 'OpenAPI 3.0.3 gerado como documentação (docs/oficial/11/openapi.json); sem UI interativa/gateway.'],
  [/nimbus/i, 'parcial', 'Nimbus é referência visual; originais aprovados ainda não anexados (BLK de interfaces).'],
  [/node|express/i, 'usada', 'Node 22 sem dependências de runtime.'],
];
function techStatus(tok) { for (const [re, s, n] of TECH) if (re.test(tok)) return { s, n }; return { s: 'conceito/contrato', n: 'Requisito de contrato ou padrão, sem biblioteca específica.' }; }
function techList(str) { const set = []; for (const t of str.split(/,| e | ou |;/)) { const x = t.trim().replace(/\.$/, ''); if (x && !set.includes(x)) set.push(x); } return set; }
// ---------- cobertura item a item (heurística textual rotulada) ----------
const STOP = new Set(['para', 'com', 'como', 'dados', 'abrir', 'listar', 'criar', 'por', 'uma', 'entre', 'sobre', 'cada', 'antes']);
const words = (s) => norm(s).replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length >= 5 && !STOP.has(w));
function covered(item, c, vs, rs) {
  if (c.as_is === 'ausente') return 'inexistente';
  const sy = SYSTEMS.filter((x) => x.caps.includes(c.id.replace('TDC-CAP-', '')));
  const flat = (a) => (a || []).map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
  const hayImpl = norm(vs.map((v) => `${v.label} ${v.menu} ${v.controls.map((x) => x.label).join(' ')}`).join(' ') + ' ' + sy.map((x) => flat(x.impl)).join(' ') + ' ' + (c.evidence || ''));
  const hayPend = norm(sy.map((x) => flat(x.pending) + ' ' + flat(x.partial)).join(' ') + ' ' + (c.next_increment || ''));
  const w = words(item.menu + ' ' + item.action);
  const stem = (x) => x.slice(0, 6);
  const pend = w.filter((x) => hayPend.includes(stem(x))).length;
  const impl = w.filter((x) => hayImpl.includes(stem(x))).length;
  if (impl >= 1 && impl >= pend) return 'indício de implementação';
  if (pend >= 1) return 'pendência documentada';
  return 'sem indício';
}
// ---------- montagem ----------
const SPEC_INDEP = /sistema próprio|ambiente independente|estúdio|central independente|studio|sistema/i;
const rec = [];
const byFam = {};
for (const c of caps) {
  const sp = cad[c.id], t7 = ad7[c.id];
  const vs = viewsOf(c.id), m = menuOf(c.id), rs = routesOf(c), sys = sysOf(c.id);
  const items = sp.items.map((it) => ({ ...it, cov: covered(it, c, vs, rs) }));
  const indep = SPEC_INDEP.test(sp.entry);
  const arch = [];
  if (indep && m) arch.push(`Especificado como "${sp.entry}" com Home, menu vertical próprio e área ampla; implementado como grupo/itens dentro do painel único (src/web/app.js, uma única MENU), sem Home nem menu vertical independentes.`);
  if (indep && !m) arch.push(`Especificado como "${sp.entry}"; não existe superfície própria na interface atual.`);
  if (!indep && !m && c.as_is === 'parcial') arch.push(`Motor/cadastro especificado dentro de "${sp.entry.replace(/^(Motor|Cadastro|Central|Catálogo|Página) em /, '')}"; existe no backend (${c.evidence || 's/ arquivo'}), mas sem superfície de administração/observação própria na interface.`);
  if (m && /Commerce|Design/.test(m.titulo) === false && /Motor/.test(sp.entry) && false) arch.push('');
  const iface = [];
  if (!m && vs.length === 0) iface.push('Sem tela correspondente.');
  if (m) iface.push(`Tela atual: ${m.grupo} › ${m.titulo} › ${m.subs.map((x) => x[1]).join(' | ')} (${vs.length} visão(ões)); especificado: ${sp.items.length} itens de menu.`);
  const entry = { id: c.id, name: c.name, family: c.family, spec: sp, t7, asIs: c.as_is, evidence: c.evidence, next: c.next_increment, prio: c.priority, sys, views: vs.map((v) => v.id), menu: m, routes: rs.length, routeSample: rs.slice(0, 6).map((r) => `${r.method} ${r.path}`), items, arch, iface, src: mentions(c.name), tech: t7 ? techList(t7.tech).map((x) => ({ x, ...techStatus(x) })) : [] };
  rec.push(entry); (byFam[c.family] ||= []).push(entry);
}
// ---------- navegação ----------
const navRows = [];
for (const e of rec) {
  for (const it of e.spec.items) {
    const impl = e.menu ? `${e.menu.grupo} › ${e.menu.titulo}` + (e.views.length ? ` (visões: ${e.views.join(', ')})` : '') : 'inexistente';
    const ex = e.items.find((x) => x.menu === it.menu).cov;
    const retorno = /Em Conectores|Integration/.test(e.spec.entry) ? 'Abrir a ficha interna, autenticar no parceiro e retomar a mesma ficha' : (/^(Code|Commerce|Design|Security|Painel|Integration|Architecture|Testing|Work|Agent|Skill|Drive|Repository)/.test(it.dest) ? `Navegar ao recurso específico em ${it.dest} com retorno à origem (${e.name})` : 'Página interna do mesmo sistema; preservar contexto e voltar ao menu de origem');
    let dv = '', corr = '';
    if (e.asIs === 'ausente') { dv = 'Capacidade ausente: sem tela, rota ou ação.'; corr = 'Desenvolver conforme Caderno 18; criar menu e destino dentro do sistema/central correspondente.'; }
    else if (ex === 'sem indício') { dv = 'Item especificado sem indício de implementação.'; corr = 'Desenvolver/complementar a ação e o destino especificados.'; }
    else if (ex === 'pendência documentada') { dv = 'Item especificado ainda pendente (registrado como pendência/parcial).'; corr = 'Complementar conforme o próximo incremento registrado.'; }
    else if (!e.menu) { dv = 'Funcionalidade existe só no backend (sem menu/tela).'; corr = 'Criar a superfície de menu e a página de destino no sistema hospedeiro.'; }
    else { dv = 'Existe como visão dentro do painel único; menu, rótulos e destinos diferem do especificado.'; corr = 'Alinhar rótulo, destino e retorno ao Caderno 18 após validação do proprietário (sem reorganizar antes).'; }
    navRows.push({ cap: e.id, sistema: e.name, familia: e.family, entrada: e.spec.entry, origem: `${e.name} › ${it.menu}`, caminhoEsp: `${e.spec.entry} › ${it.menu}`, caminhoImpl: impl, destinoCorreto: it.dest, telaDestino: it.dest, funcEsperada: it.action, funcExistente: ex, contexto: 'organização, ator, projeto/recurso, ambiente e versão', retorno, divergencia: dv, correcao: corr, base: e.spec.base });
  }
}
// elementos atuais (menu, visões, controles)
const curRows = [];
for (const g of ui.MENU) for (const it of g.items) for (const [vid, label] of it.subs) {
  const v = ui.views.find((x) => x.id === vid && (x.menu === it.t || x.cap === it.cap)) || ui.views.find((x) => x.id === vid);
  const cap = it.cap || '';
  const specHit = cap && cad[cap] ? 'sim' : 'não (item de apoio sem capacidade correspondente no Caderno 18)';
  curRows.push({ tipo: 'menu/visão', grupo: g.g, menu: it.t, visao: `${vid} · ${label}`, cap, noCaderno18: specHit, apis: (v?.apis || []).join('; '), gos: (v?.gos || []).join('; '), controles: (v?.controls || []).length });
  for (const c of v?.controls || []) curRows.push({ tipo: c.tag, grupo: g.g, menu: it.t, visao: `${vid} · ${label}`, cap, noCaderno18: specHit, apis: (c.calls || []).join('; '), gos: c.goto || '', controles: '', rotulo: c.label, desabilitado: c.hardDisabled ? 'sim (cartão ainda não disponível)' : (c.condDisabled ? 'condicional' : 'não') });
}
const tests = { npmTest: 198, nodeTestAuto: 202, anterior: 201 };
fs.mkdirSync('docs/conformidade', { recursive: true });
fs.writeFileSync('docs/conformidade/conformidade.json', JSON.stringify({ gerado: '2026-12-03', fontes: sourceStats, tests, caps: rec, nav: navRows, atual: curRows }, null, 1));
const cnt = (f) => rec.filter(f).length;
console.log('caps', rec.length, 'itens spec', navRows.length, 'atual', curRows.length, 'com menu', cnt((e) => e.menu), 'sem menu', cnt((e) => !e.menu), 'com src', cnt((e) => e.src.length), 'sem src', cnt((e) => !e.src.length));
console.log('indício cobertura', navRows.filter((r) => r.funcExistente.startsWith('indício')).length, 'sem', navRows.filter((r) => r.funcExistente==='sem indício').length, 'pend', navRows.filter((r) => r.funcExistente==='pendência documentada').length, 'inexist', navRows.filter((r) => r.funcExistente === 'inexistente').length);

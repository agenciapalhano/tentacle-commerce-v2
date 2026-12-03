// Gera os documentos oficiais (HTML -> Google Docs nativos) a partir do CODIGO. Uso: node scripts/docgen/build.mjs
// Saida: docs/oficial/<pasta-drive>/<arquivo>.html + docs/oficial/manifest.json (titulo, pasta, sha256). Nada aqui contem segredo.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { root, sh, collectRoutes, collectUI, collectTests, collectTables, collectExports, gitLog, loc, head } from './extract.mjs';
import { SYSTEMS, COMMON_TECH } from './systems.mjs';
import { CAPABILITIES } from '../backlog.mjs';

const OUT = path.join(root, 'docs/oficial');
const HEAD = sh('git', ['rev-parse', 'HEAD']); const SHORT = HEAD.slice(0, 7); const TODAY = new Date().toISOString().slice(0, 10);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const code = (s) => `<code>${esc(s)}</code>`;
const ul = (a) => (a?.length ? `<ul>${a.map((x) => `<li>${x}</li>`).join('')}</ul>` : '<p><i>Nenhum item registrado.</i></p>');
const table = (cols, rows) => `<table border="1" cellpadding="4" cellspacing="0"><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${c ?? ''}</td>`).join('')}</tr>`).join('')}</table>`;
const wrap = (title, body, meta = '') => `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title></head><body><h1>${esc(title)}</h1><p><i>Commit ${SHORT} · gerado em ${TODAY} · repositório canônico: Git privado do TDC (ramo de trabalho do piloto). ${meta}</i></p>${body}</body></html>`;
const docs = []; // {folder,file,title,desc}
function save(folder, file, title, body, desc = '', meta = '') {
  const dir = path.join(OUT, folder); fs.mkdirSync(dir, { recursive: true });
  const html = wrap(title, body, meta); const p = path.join(dir, `${file}.html`); fs.writeFileSync(p, html);
  docs.push({ folder, file: `docs/oficial/${folder}/${file}.html`, title, desc, sha256: crypto.createHash('sha256').update(html).digest('hex'), bytes: Buffer.byteLength(html) });
}
function md2html(md) { // conversor minimo (titulos, tabelas, listas, codigo, negrito, codigo inline)
  const inline = (t) => esc(t).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  const out = []; const L = md.split('\n'); let i = 0;
  while (i < L.length) {
    const l = L[i];
    if (/^```/.test(l)) { const buf = []; i++; while (i < L.length && !/^```/.test(L[i])) buf.push(L[i++]); i++; out.push(`<pre>${esc(buf.join('\n'))}</pre>`); continue; }
    if (/^#{1,4} /.test(l)) { const n = l.match(/^#+/)[0].length; out.push(`<h${Math.min(n + 1, 4)}>${inline(l.replace(/^#+ /, ''))}</h${Math.min(n + 1, 4)}>`); i++; continue; }
    if (/^\|.*\|$/.test(l.trim()) && /^\|[\s:|-]+\|$/.test((L[i + 1] ?? '').trim())) {
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim()); const hdr = cells(l); i += 2; const rows = [];
      while (i < L.length && /^\|.*\|$/.test(L[i].trim())) rows.push(cells(L[i++]));
      out.push(`<table border="1" cellpadding="4" cellspacing="0"><tr>${hdr.map((c) => `<th>${inline(c)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${inline(c)}</td>`).join('')}</tr>`).join('')}</table>`); continue;
    }
    if (/^\s*[-*] /.test(l)) { const items = []; while (i < L.length && /^\s*[-*] /.test(L[i])) items.push(`<li>${inline(L[i++].replace(/^\s*[-*] /, ''))}</li>`); out.push(`<ul>${items.join('')}</ul>`); continue; }
    if (/^\s*\d+\. /.test(l)) { const items = []; while (i < L.length && /^\s*\d+\. /.test(L[i])) items.push(`<li>${inline(L[i++].replace(/^\s*\d+\. /, ''))}</li>`); out.push(`<ol>${items.join('')}</ol>`); continue; }
    if (l.trim()) out.push(`<p>${inline(l)}</p>`); i++;
  }
  return out.join('\n');
}

// ============ dados extraidos ============
const routesRaw = collectRoutes();
const normalize = (r) => {
  let p = r.path.replace(/\{v1\}/g, '{id}').replace(/\{v2\}/g, '{key}').replace(/\{a1\}/g, '{id}').replace(/\{a3\}/g, '{subId}');
  if (/\{apps\|wallet/.test(p)) p = p.replace(/\{apps\|wallet[^}]*\}/, r.fn === 'moderateReview' ? 'reviews' : 'apps');
  return { ...r, path: p };
};
const routes = routesRaw.map(normalize).filter((r, i, a) => a.findIndex((x) => x.method === r.method && x.path === r.path) === i).sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
const tests = collectTests(); const tables = collectTables(); const ui = collectUI();
// chamadas de API presentes nos testes (metodo+caminho normalizado)
const testCalls = []; for (const f of fs.readdirSync(path.join(root, 'test')).filter((x) => x.endsWith('.js'))) {
  const src = fs.readFileSync(path.join(root, 'test', f), 'utf8');
  for (const m of src.matchAll(/\b(?:call|api|req|request)\(\s*'(GET|POST|PUT|PATCH|DELETE)',\s*([`'"])(\/?[^`'"]*)\2/g)) { let pth = m[3]; if (!pth.startsWith('/')) pth = `/api/stores/{}/${pth}`; testCalls.push({ method: m[1], path: pth.replace(/\$\{[^}]*\}/g, '{}').replace(/\?.*$/, ''), file: `test/${f}` }); }
}
const routeTests = (r) => { const pat = new RegExp(`^${r.path.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{[^}]+\}/g, '[^/]+').replace(/\\\{[^}]+\\\}/g, '[^/]+')}$`); const hit = new Set(); for (const c of testCalls) { if (c.method !== r.method) continue; const cp = c.path.replace(/\{\}/g, 'x'); if (pat.test(cp) || pat.test(c.path.replace(/\{\}/g, 'x'))) hit.add(c.file.replace('test/', '').replace('.test.js', '')); } return [...hit]; };
const sysOfFile = (f) => SYSTEMS.find((s) => s.files.includes(f))?.id ?? (f === 'src/server.js' ? 'S01' : '');
const testRows = (tags) => tests.filter((t) => tags.some((g) => t.name.includes(`[${g}`) || (g.endsWith('-') ? t.name.includes(`[${g}`) : false)));
const caps = Object.fromEntries(CAPABILITIES.map((c) => [c.id.replace('TDC-CAP-', ''), c]));
const sysLink = {}; // preenchido apos upload (indice); aqui apenas ids

// ============ documentos por sistema ============
for (const s of SYSTEMS) {
  const sysRoutes = routes.filter((r) => s.files.includes(r.file) || (s.id === 'S08' && /integrations/.test(r.path)) || (s.id === 'S10' && /(studio\/|theme-lab|theme-imports)/.test(r.path) && !/commerce\.js/.test(r.file)) || (s.id === 'S09' && /(\/builds|\/api\/stores(\/\{sid\}\/(products|stock|orders|plan|entitlements|theme))?$)/.test(r.path)) || (s.id === 'S04' && /(\/api\/(projects|repositories|org|overview|environments|approvals)\b)/.test(r.path) && !/runtime|tests|releases/.test(r.path)) || (s.id === 'S06' && /(runtime|\/tests|releases)/.test(r.path)) || (s.id === 'S02' && /(\/api\/(sessions|tasks|artifacts|ai\/status)|\/d\/)/.test(r.path)) || (s.id === 'S01' && /(\/api\/(login|logout|me|mfa|admin|audit|alerts|diagnostics|build)|healthz)/.test(r.path)) || (s.id === 'S05' && /credentials/.test(r.path)) || (s.id === 'S03' && /\/api\/team/.test(r.path)));
  const myTests = testRows(s.testTags); const myTables = tables.filter((t) => s.files.some((f) => { try { return fs.readFileSync(path.join(root, f), 'utf8').includes(t.name); } catch { return false; } }));
  const views = ui.views.filter((v) => s.views.includes(v.id));
  const log = gitLog(s.files.filter((f) => fs.existsSync(path.join(root, f))), 10);
  const exportsByFile = s.files.filter((f) => f.endsWith('.js') && fs.existsSync(path.join(root, f))).map((f) => [f, collectExports(f)]);
  const caplist = s.caps.map((c) => caps[c]).filter(Boolean);
  const body = [
    `<p><b>Sistema:</b> ${esc(s.name)} (${s.id}) · <b>Capacidades do inventário oficial:</b> ${s.caps.map((c) => `TDC-CAP-${c}`).join(', ')}</p>`,
    '<h2>1. Finalidade</h2>', `<p>${esc(s.purpose)}</p>`,
    '<h2>2. Escopo</h2>', `<p>${esc(s.scope)}</p>`,
    '<h2>3. Requisitos funcionais</h2>', ul(s.reqs.map(esc)),
    '<h2>4. Regras de negócio</h2>', ul(s.rules.map(esc)),
    '<h2>5. Arquitetura</h2>', `<p>${esc(s.arch)}</p>`,
    '<h2>6. Tecnologias e versões</h2>', table(['Tecnologia', 'Versão', 'Papel', 'Licença'], [...COMMON_TECH.map((t) => [esc(t[0]), esc(t[1]), esc(t[2]), esc(t[3])]), ...s.tech.map((t) => t.map(esc))]),
    '<h2>7. Dependências</h2>', `<p>Dependências npm de runtime: <b>nenhuma</b> (package.json com <code>dependencies: {}</code>). Dependências vendorizadas e ferramentas de sistema estão na tabela de tecnologias acima.</p>`,
    '<h2>8. Estrutura de arquivos</h2>', table(['Arquivo', 'Linhas', 'Exports públicos / observação'], s.files.map((f) => [code(f), String(loc(f) || '-'), esc((collectExportsSafe(f).slice(0, 30).join(', ')) || head(f, 1) || '-')])),
    '<h2>9. Frontend</h2>', views.length ? table(['Menu', 'Tela', 'ID da visão', 'Arquivo/função'], views.map((v) => [esc(`${v.group} › ${v.menu}`), esc(v.label), code(v.id), code(`${v.file}::${v.fname}`)])) + '<p>Detalhe de campos, botões e destinos: documento <b>Interfaces e Mapa de Navegação</b>.</p>' : '<p>Este sistema <b>não possui tela própria</b> no painel atual; é operado por API (ver seção 11) ou por CLI.</p>',
    '<h2>10. Backend e banco de dados</h2>', `<p>Módulos listados na seção 8. Tabelas SQLite criadas em <code>src/db.js</code> e usadas por este sistema:</p>`, myTables.length ? table(['Tabela', 'Colunas (nome tipo)'], myTables.map((t) => [code(t.name), esc(t.cols.join(', '))])) : '<p><i>Nenhuma tabela própria identificada automaticamente.</i></p>',
    '<h2>11. APIs</h2>', sysRoutes.length ? table(['Método', 'Endpoint', 'Handler', 'Arquivo', 'Testes que a exercitam'], sysRoutes.map((r) => [r.method, code(r.path), code(r.fn || '(inline em server.js)'), code(`${r.file}${r.line ? `:${r.line}` : ''}`), esc(routeTests(r).join(', ') || 'nenhum teste de rota direto')])) + '<p>Contratos completos e exemplos: documento <b>Referência da API</b> e <code>openapi.json</code>.</p>' : '<p>Sem rotas HTTP próprias (módulo interno ou CLI).</p>',
    '<h2>12. Integrações</h2>', `<p>${esc(s.id === 'S08' ? 'Ver inventário de integrações (98 provedores catalogados; nenhum conectado a serviço real).' : s.id === 'S02' ? 'OpenRouter (somente backend, modelos gratuitos). Sem chave válida a IA fica indisponível.' : 'Sem integração externa própria; qualquer conector passa pelo Integration Center e pelo cofre.')}</p>`,
    '<h2>13. Segurança</h2>', ul(s.security.map(esc)),
    '<h2>14. Permissões</h2>', `<p>${esc(s.perms)}</p>`,
    '<h2>15. Funcionalidades implementadas (código + teste automatizado local)</h2>', ul(s.impl.map(esc)),
    '<h2>16. Parcialmente implementadas e pendências</h2>', '<h3>Parciais</h3>', ul(s.partial.map(esc)), '<h3>Pendentes / bloqueios</h3>', ul(s.pending.map(esc)),
    '<h2>17. Estado no inventário das 94 capacidades</h2>', caplist.length ? table(['ID', 'Capacidade', 'Estado as-is', 'Evidência', 'Próximo incremento'], caplist.map((c) => [c.id, esc(c.name), c.as_is, c.evidence ? code(c.evidence) : '-', esc(c.next_increment || '-')])) : '<p>-</p>',
    '<p><b>Homologação operacional:</b> nenhuma. Os resultados abaixo são de teste automatizado em ambiente sintético local.</p>',
    '<h2>18. Testes</h2>', myTests.length ? table(['Arquivo', 'Teste'], myTests.map((t) => [code(t.file), esc(t.name)])) : '<p><i>Sem testes dedicados.</i></p>',
    '<h2>19. Evidências</h2>', ul(['Matriz de requisitos e matriz de testes geradas da execução real da suíte (<code>node scripts/requirements-matrix.mjs</code>).', 'Capturas reais de interface em <code>docs/evidencias/</code> (pasta 13 do Drive).', 'Pacote de código-fonte com manifesto e SHA-256 (pasta 13 do Drive).']),
    '<h2>20. Histórico de versões (commits que tocaram os arquivos)</h2>', table(['Commit', 'Data', 'Descrição'], log.map((c) => [code(c.hash), c.date, esc(c.subject)])),
    '<h2>21. Instruções de operação e manutenção</h2>', ul(s.ops.map(esc)),
    '<h2>22. Regras de manutenção desta documentação</h2>', '<p>Toda implementação substantiva deve atualizar código, testes, este documento, a matriz de rastreabilidade, as jornadas, o registro de versões e as evidências no Drive. Uma funcionalidade só é declarada entregue com a documentação correspondente.</p>',
  ].join('\n');
  save('11', `SIS-${s.id}-${s.slug}`, `TDC-DOC-${s.id} — ${s.name}`, body, s.purpose);
}
function collectExportsSafe(f) { try { return collectExports(f); } catch { return []; } }

// ============ Referencia da API + OpenAPI ============
const grp = {}; for (const r of routes) { const g = r.path.split('/').slice(1, 3).join('/'); (grp[g] ??= []).push(r); }
const apiBody = [
  `<p>Total de rotas documentadas: <b>${routes.length}</b>. Extraídas do código (<code>src/server.js</code>) por análise estática; sub-rotas que o analisador não resolve foram complementadas manualmente e conferidas contra o código. A coluna <i>Testes</i> mostra arquivos de teste que chamam a rota diretamente; "nenhum" significa que não há chamada HTTP direta em teste (a função pode estar coberta por teste de módulo).</p>`,
  '<h2>Convenções comuns</h2>', ul(['<b>Autenticação:</b> <code>Authorization: Bearer &lt;token da sessão&gt;</code>, obtido em <code>POST /api/login</code>. O token é guardado apenas como hash; revogação vale na próxima requisição.', '<b>MFA:</b> ações críticas respondem <code>403 {error:{code:"MFA_REQUIRED"}}</code> até <code>POST /api/mfa</code> com o código TOTP.', '<b>Idempotência:</b> cabeçalho <code>Idempotency-Key</code> (checkout, estoque, pagamento, rollback de runtime); repetição devolve o mesmo resultado com <code>replayed:true</code> e status 200.', '<b>Erros:</b> <code>{error:{code, message, incidentId?, detail?}}</code>; códigos: UNAUTHENTICATED, FORBIDDEN, MFA_REQUIRED, NOT_FOUND, BAD_REQUEST, PLAN_LIMIT, QUOTA_EXCEEDED, CONFLICT, INTERNAL (mensagem genérica + ID de ocorrência). Nunca stack, caminho ou segredo.', '<b>Escopo:</b> toda resposta é filtrada pela organização do principal; recurso de outra organização responde NOT_FOUND/FORBIDDEN.', '<b>Corpo:</b> JSON; limites de corpo por rota (ex.: 36 MB para ZIP de tema, 2 MB para importação de produtos).']),
  ...Object.entries(grp).flatMap(([g, rs]) => [`<h2>/${esc(g)}</h2>`, table(['Método', 'Endpoint', 'Status OK', 'Handler', 'Arquivo:linha', 'Testes'], rs.map((r) => [r.method, code(r.path), String(r.status ?? '-'), code(r.fn || '(inline)'), code(`${r.file}${r.line ? `:${r.line}` : ''}`), esc(routeTests(r).join(', ') || 'nenhum')]))]),
  '<h2>Exemplos</h2>', '<h3>Login</h3><pre>POST /api/login\n{"user":"&lt;usuario&gt;","password":"&lt;senha&gt;"}\n→ 200 {"token":"&lt;opaco&gt;","principal":{...}}</pre>', '<h3>Salvar configuração da página de produto</h3><pre>POST /api/stores/{sid}/pdp\n{"scopeType":"default","scopeKey":"","config":{"layout":"galeria-lateral","sections":[...]}}\n→ 201 {"version":3,...}\nPOST /api/stores/{sid}/pdp/activate {"scopeType":"default","version":3}   (MFA)</pre>', '<h3>Cotação de checkout</h3><pre>POST /api/stores/{sid}/checkout/sessions/{id}/quote   (Idempotency-Key)\n→ 201 {"quoteId":...,"totalCents":12990,"lines":[...]}</pre>',
];
save('11', 'API-referencia', 'TDC-DOC-API — Referência da API (rotas reais)', apiBody.join('\n'), 'Rotas reais extraídas do código');
// OpenAPI
const oa = { openapi: '3.0.3', info: { title: 'TDC Sala de Trabalho — API do piloto', version: `0.1.0-pilot+${SHORT}`, description: 'Gerado de src/server.js por scripts/docgen. Esquemas de corpo detalhados por módulo estão nos documentos de sistema.' }, servers: [{ url: 'http://127.0.0.1:8787' }], components: { securitySchemes: { bearer: { type: 'http', scheme: 'bearer' } } }, security: [{ bearer: [] }], paths: {} };
for (const r of routes) { const pth = r.path.replace(/\{(\w+)\|[^}]+\}/g, '{$1}').replace(/\{([^}|]+)\}/g, '{$1}'); const params = [...pth.matchAll(/\{(\w+)\}/g)].map((m) => ({ name: m[1], in: 'path', required: true, schema: { type: 'string' } })); (oa.paths[pth] ??= {})[r.method.toLowerCase()] = { operationId: `${r.method.toLowerCase()}_${pth.replace(/\W+/g, '_')}`, summary: r.fn || 'inline', description: `Implementação: ${r.file}${r.line ? `:${r.line}` : ''}`, parameters: params, responses: { [String(r.status ?? 200)]: { description: 'OK' }, 401: { description: 'UNAUTHENTICATED' }, 403: { description: 'FORBIDDEN / MFA_REQUIRED' }, 404: { description: 'NOT_FOUND' } } }; }
fs.mkdirSync(path.join(OUT, '11'), { recursive: true }); fs.writeFileSync(path.join(OUT, '11/openapi.json'), JSON.stringify(oa, null, 2));
docs.push({ folder: '11', file: 'docs/oficial/11/openapi.json', title: 'openapi.json', desc: 'OpenAPI 3.0.3 gerado do código', binary: true, sha256: crypto.createHash('sha256').update(fs.readFileSync(path.join(OUT, '11/openapi.json'))).digest('hex'), bytes: fs.statSync(path.join(OUT, '11/openapi.json')).size });

// ============ Interfaces e navegacao ============
const viewIds = new Set(Object.keys(ui.views.reduce((a, v) => ({ ...a, [v.id]: 1 }), {})));
const issues = [];
for (const v of ui.views) {
  if (!v.found) issues.push(['Visão sem função localizada pelo analisador', v.id, `${v.menu} › ${v.label}`, 'A visão "work" alterna entre lista e detalhe da sessão (vWorkList/vWorkDetail); não é defeito.']);
  for (const c of v.controls) {
    if (c.goto && !viewIds.has(c.goto)) issues.push(['Destino inexistente no menu', `${v.id} → ${c.goto}`, c.label, 'go() aponta para visão não registrada como submenu (pode ser visão interna).']);
    if (c.goto === v.id) issues.push(['Destino aponta para a própria tela', `${v.id} → ${c.goto}`, c.label, 'Cartão que deveria abrir módulo próprio ainda não construído.']);
    if (c.tag === 'card' && false) issues.push([]);
    if (c.tag === 'card' && c.hardDisabled) issues.push(['Cartão desabilitado (módulo ainda não construído)', v.id, c.label, 'Exibido como "Ainda não disponível".']);
    else if (c.condDisabled) issues.push(['Controle com desabilitação condicional (depende de estado/permissão)', v.id, c.label || '(sem rótulo)', 'Não é defeito: o atributo disabled depende de condição em tempo de execução.']);
  }
}
const navRows = []; for (const v of ui.views) for (const c of v.controls) navRows.push([esc(`${v.menu} › ${v.label}`), code(v.id), c.tag, esc(c.label), c.goto ? `${code(c.goto)}` : '-', esc((c.calls || []).join('; ') || '-'), c.disabled ? 'desabilitado' : 'ativo']);
const verbs = ['Home', 'Voltar', 'Salvar', 'Criar', 'Editar', 'Importar', 'Exportar', 'Duplicar', 'Distribuir', 'Executar', 'Prévia', 'Testar', 'Publicar', 'Reverter', 'Configurar', 'Excluir'];
const allCtl = ui.views.flatMap((v) => v.controls.map((c) => ({ ...c, view: v.id })));
const webSrc = ['src/web/app.js', 'src/web/studio.js', 'src/web/studio2.js', 'src/web/builder.js', 'src/web/index.html'].map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8').split('\n')]);
const VERBRE = { Home: /\bHome\b|In[ií]cio/, Voltar: /Voltar/, Salvar: /Salvar/, Criar: /Criar|Novo /, Editar: /Editar/, Importar: /Importar/, Exportar: /Exportar|export/i, Duplicar: /Duplicar|Clonar/, Distribuir: /Distribuir/, Executar: /Executar|Rodar|Iniciar/, 'Prévia': /Pr[eé]via|Pr[eé]-visualiz|Visualizar/, Testar: /Testar|Teste/, Publicar: /Publicar|Ativar|Promover/, Reverter: /Reverter|Rollback|Voltar vers/, Configurar: /Configurar|Configura[cç]/, Excluir: /Excluir|Remover|Apagar/ };
const verbRows = verbs.map((vb) => { const re = VERBRE[vb]; const hits = []; for (const [f, ls] of webSrc) ls.forEach((l, i) => { for (const m of l.matchAll(/'([^'\n]{2,60})'|>([^<>\n]{2,60})</g)) { const t = m[1] ?? m[2]; if (re.test(t) && /[A-Za-zÀ-ú]/.test(t)) hits.push(`${f.replace('src/web/', '')}:${i + 1} "${t}"`); } }); const u = [...new Set(hits)]; return [vb, u.length ? esc(u.slice(0, 10).join('; ') + (u.length > 10 ? ` … (+${u.length - 10})` : '')) : '<b>Nenhuma ocorrência do texto nas telas (busca textual em app.js, studio.js, studio2.js, builder.js, index.html).</b>', String(u.length)]; });
const navBody = [
  '<p>Levantamento ESTÁTICO do front-end (<code>src/web/app.js</code>, <code>studio.js</code>, <code>studio2.js</code>, <code>builder.*</code>), complementado pelas jornadas Chromium em <code>scripts/browser-security-check.mjs</code>. Nenhuma navegação foi alterada nesta etapa.</p>',
  '<h2>1. Estrutura global</h2>', ul(['Cabeçalho: botão <b>Menu</b> (recolhe/expande o menu; em telas ≤960 px inicia recolhido), indicador de saúde do servidor (/healthz), botão <b>Tema</b> (claro/escuro, guardado na sessão do navegador), nome do usuário, botão <b>Sair</b>.', 'Porta de entrada: <b>Login</b> (usuário/senha) e <b>MFA</b> (código TOTP) quando exigido; erro 401 encerra a sessão e limpa o estado.', 'Região de mensagens (<code>#flash</code>) para erros e confirmações; o conteúdo da visão fica em <code>#view</code> e é redesenhado por <code>refresh()</code>; visões operacionais atualizam a cada 3 s (não interrompe quem digita).', '<b>Não existe</b> botão "Home" nem "Voltar" global: a navegação é pelo menu lateral e por cartões/botões internos que chamam <code>go(visão)</code>. O botão Voltar do navegador não é mapeado (SPA sem rotas de URL).', 'Rota efetiva de interface: apenas <code>/</code> (página única), <code>/builder</code> (editor visual isolado), <code>/preview.html</code> (prévia isolada). As "telas" são visões internas identificadas por ID, sem URL própria.']),
  '<h2>2. Menu lateral (grupo › item › submenu → visão)</h2>', table(['Grupo', 'Item', 'Submenu', 'ID da visão', 'Capacidade', 'Função'], ui.views.map((v) => [esc(v.group), esc(v.menu), esc(v.label), code(v.id), esc(v.cap || '-'), code(`${v.file || '-'}::${v.fname || (v.id === 'work' ? 'vWorkList/vWorkDetail' : '-')}`)])),
  '<h2>3. Telas: finalidade, APIs, estados</h2>', ...ui.views.flatMap((v) => [`<h3>${esc(v.menu)} › ${esc(v.label)} (${esc(v.id)})</h3>`, table(['Campo', 'Valor'], [['Sistema', esc(SYSTEMS.find((s) => s.views.includes(v.id))?.name ?? 'Gestão/Painel')], ['Implementação', code(`${v.file}::${v.fname}`)], ['APIs chamadas', esc(v.apis.join('; ') || '-')], ['Destinos (go)', esc(v.gos.join(', ') || '-')], ['Controles', String(v.controls.length)], ['Estados', 'Carregamento: conteúdo anterior permanece até a resposta; erro: mensagem em #flash (401 encerra a sessão; MFA_REQUIRED abre o diálogo de MFA e repete a ação); sucesso: a visão é redesenhada.'], ['Capturas', 'ver pasta 13 (capturas reais de desktop e celular quando existentes)']])]),
  '<h2>4. Controles por tela (botões, cartões, campos) e destino/ação</h2>', table(['Tela', 'ID', 'Tipo', 'Rótulo', 'Destino (go)', 'API chamada no clique', 'Estado'], navRows),
  '<h2>5. Comportamento por ação (Home, Voltar, Salvar, Criar, ...)</h2>', '<p>Busca textual por rótulos no código do painel (arquivo:linha). Rótulos dinâmicos (montados em tempo de execução) podem não aparecer; ausência aqui significa ausência do texto no código, a confirmar nas jornadas Chromium.</p>', table(['Ação', 'Ocorrências no código do painel', 'Qtde'], verbRows),
  '<h2>6. Defeitos de navegação e interfaces não construídas</h2>', table(['Tipo', 'Onde', 'Controle', 'Observação'], issues.filter((x) => x.length)),
  '<h3>Módulos com API e sem interface (não aparecem em nenhum menu)</h3>', ul(['Product Page Studio e Mobile Studio (<code>/api/stores/{sid}/pdp</code>, <code>/mobile</code>)', 'Editor de código do tema (<code>/api/stores/{sid}/code</code>) e Performance (<code>/performance</code>)', 'Section Library como catálogo navegável (<code>/api/studio/components</code> é usado só internamente)', 'Theme Analyzer, Generator, importação de ZIP, Conversor de ZIP e Famílias premium (<code>/api/theme-lab/*</code>, <code>/api/theme-imports</code>)', 'Integration Center: ficha, configurar, OAuth, teste de conexão, vínculo, monitor (<code>/api/integrations/providers/*</code>)', 'Importação de projeto/módulos, distribuição de recursos, Drive Manager, Document Center (ausentes também no backend)']),
  '<h2>7. Contexto preservado entre telas</h2>', ul(['<code>S.sessionId</code> (Work Center), <code>S.view</code> (visão atual) e o estado do Commerce Studio (<code>ST.storeId</code>, <code>ST.route</code>, <code>ST.platform</code>) permanecem ao trocar de submenu; ao sair, tudo é limpo.', 'Rascunhos de texto do Work Center ficam em armazenamento do navegador, vinculados à conta, com expiração e limpeza na saída/troca/401 (SEC-14).']),
  '<h2>8. Nota sobre a confrontação com as interfaces aprovadas</h2>', '<p>Este levantamento descreve apenas o que existe. Ele deve ser confrontado com as interfaces originalmente aprovadas pelo proprietário (pasta 03) <b>antes</b> de qualquer reorganização dos painéis. Nenhuma reorganização foi feita.</p>',
].join('\n');
save('11', 'UI-interfaces-navegacao', 'TDC-DOC-UI — Interfaces e Mapa de Navegação (estado real)', navBody, 'Telas, menus, controles e destinos');

// ============ Jornadas ============
const J = [
  ['Criação de projeto', 'existente', 'Projetos e módulos › Registro: nome, tipo, "contém dados reais" → Criar', 'POST /api/projects', 'REG-01'],
  ['Importação de projeto', 'ausente', 'Não há rota nem tela de importação', '-', '-'],
  ['Importação de módulos', 'ausente', 'Não há rota nem tela', '-', '-'],
  ['Importação pelo Google Drive', 'ausente no produto', 'Custódia no Drive é feita fora do produto (Drive Manager 06-01 ausente)', '-', '-'],
  ['Importação pelo GitHub', 'parcial', 'Repository Center registra repositório PRIVADO e valida hospedeiro; não clona nem importa conteúdo', 'POST /api/repositories', 'CEN-03'],
  ['Distribuição de recursos', 'ausente', 'Sem rota/tela de distribuição', '-', '-'],
  ['Desenvolvimento de sistemas', 'parcial', 'Work Center › Novo trabalho → briefing → critérios → proposta → implementação → revisão → entrega (provedor simulado; real bloqueado por chave)', 'POST /api/sessions, /run, /api/tasks/{id}/approve', 'TEAM-03, SEC-09'],
  ['Desenvolvimento de sites', 'parcial', 'Commerce Studio › Editor visual (tipo Site) → salvar versão → ativar (MFA) → reverter', 'POST /api/builds ...', 'BLD-03'],
  ['Desenvolvimento de lojas', 'parcial', 'Projetos de loja → Editor visual → Biblioteca de temas → instanciar → Checkout/Apps', 'POST /api/stores ...', 'COM-01..05'],
  ['Criação de temas', 'parcial', 'Biblioteca de temas: criar tema, prévia, aprovação visual (MFA), instância por loja, conversão com relatório. Analyzer/Generator/ZIP/Famílias: só API', '/api/studio/themes*, /api/theme-lab/*', 'THM-*, ANA-*, GEN-01, ZIP-*, FAM-01'],
  ['Desenvolvimento de checkout', 'parcial', 'Checkout Studio: layouts, sandbox, cupons; motor completo via API', '/api/stores/{sid}/checkout/*', 'CHK-*'],
  ['Configuração de aplicativos', 'parcial', 'Commerce App Store: instalar, configurar, desativar, atualizar, reverter, remover, revogar', '/api/stores/{sid}/apps/*', 'APP-*'],
  ['Criação de trabalhos no Design Studio', 'parcial', 'Design Studio › Documentos e ambientes: criar documento por ambiente, editar, versões, comentar, aprovar, exportar', '/api/design/*', 'DS-*'],
  ['Configuração de integrações', 'parcial', 'Integration Center: catálogo e conexões simples na tela; ficha/configurar/OAuth/teste só via API', '/api/integrations/*', 'INT-*, CEN-04'],
  ['Utilização de agentes', 'parcial', 'Equipe de agentes › Profissionais; execução pelo Work Center (simulada)', '/api/team', 'TEAM-*'],
  ['Execução de tarefas', 'existente (simulado)', 'Work Center › Trabalhos: iniciar, cancelar, aprovar/rejeitar/reabrir', '/api/sessions/*, /api/tasks/*', 'SEC-12/13'],
  ['Testes', 'existente', 'Testing Center › Matriz de testes: definir caso, registrar execução, importar TAP', '/api/projects/{id}/tests*', 'TST-01..04'],
  ['Homologação', 'parcial', 'Roteiro em HOMOLOGACAO.md; nenhuma homologação executada em servidor real', '-', '-'],
  ['Versionamento', 'parcial', 'Versões por módulo (builder, tema, PDP, layout, código, design); Version Center ausente', 'vários', 'BLD-03, PDP-01, COD-04'],
  ['Publicação privada autorizada', 'parcial', 'Promoção a staging com MFA; nenhum servidor real autorizado/conectado', 'POST /api/projects/{id}/promote', 'REG-02'],
  ['Recuperação e rollback', 'existente', 'Rollback de versão (builder, tema, PDP, mobile, layout, código, app, runtime); backup/restauração por CLI', 'POST .../rollback', 'RUN-05, SEC-22/23'],
];
save('11', 'JORNADAS', 'TDC-DOC-JOR — Jornadas Operacionais (existentes, parciais e ausentes)', `<p>Classificação conferida contra rotas, telas e testes. "Existente" = executável pela interface ou API com teste automatizado local; "parcial" = parte da jornada existe; "ausente" = sem implementação.</p>${table(['Jornada', 'Estado', 'Caminho / passos reais', 'APIs', 'Testes'], J.map((j) => j.map(esc)))}<h2>Resumo</h2><p>${['existente', 'parcial', 'ausente'].map((k) => `${k}: ${J.filter((j) => j[1].startsWith(k)).length}`).join(' · ')}</p>`, 'Jornadas ponta a ponta');

// ============ Tecnologias ============
const T = [
  ['Node.js', '22.23.5 (>=22.13)', 'instalada e utilizada', 'MIT', 'Runtime', 'todos', 'package.json engines'],
  ['node:sqlite', 'Node 22', 'instalada e utilizada', 'embutido', 'Persistência', 'todos', 'src/db.js'],
  ['node:test', 'Node 22', 'instalada e utilizada', 'embutido', 'Testes', 'todos', 'npm test'],
  ['GrapesJS', '0.23.9', 'incorporada ao código (vendorizada)', 'BSD-3-Clause', 'Editor visual', 'S09', 'src/web/vendor/grapesjs/MANIFEST.json'],
  ['three', '0.170.0 (bundle com GLTFLoader/OrbitControls/TransformControls)', 'incorporada ao código (vendorizada)', 'MIT', 'Viewport 3D', 'S15', 'src/web/vendor/three/MANIFEST.json (sha256 c736dcc2…)'],
  ['esbuild', '0.24.0', 'utilizada uma vez fora do runtime (build do bundle three)', 'MIT', 'Bundling', 'S15', 'MANIFEST.json'],
  ['Playwright + Chromium', 'pré-instalado no ambiente', 'ferramenta de teste (não é dependência do produto)', 'Apache-2.0', 'Jornadas no navegador', 'todos', 'scripts/browser-security-check.mjs'],
  ['FFmpeg', '6.1.1', 'ferramenta de sistema utilizada', 'LGPL/GPL (build)', 'Render de vídeo', 'S15', 'DS-07'],
  ['LibreOffice', '24.2.7.2', 'ferramenta de verificação (testes)', 'MPL-2.0', 'Validação PPTX/PDF', 'S15', 'DS-12b'],
  ['Python 3 (wave)', '3.13', 'ferramenta de verificação (testes)', 'PSF', 'Leitura independente de WAV', 'S15', 'DS-10'],
  ['OpenRouter', 'API v1', 'adaptador implementado; chamada real bloqueada por credencial (401)', 'serviço', 'IA (modelos gratuitos)', 'S02', 'src/providers/openrouter.js; real-provider-smoke.json'],
  ['OAuth2 PKCE', 'RFC 7636', 'implementada (fluxo do lado do servidor)', 'padrão', 'Autorização de parceiros', 'S08', 'INT-05'],
  ['TOTP', 'RFC 6238', 'implementada', 'padrão', 'MFA', 'S01', 'SEC-08'],
  ['OOXML (PPTX)', 'ECMA-376', 'implementada (escritor próprio)', 'padrão', 'Apresentações', 'S15', 'src/design/pptx.js'],
  ['glTF/GLB 2.0', 'Khronos', 'implementada (escritor próprio)', 'padrão', '3D', 'S15', 'src/design/scene.js'],
  ['Docker / Compose / Traefik', '-', 'configuração preparada; não executada', 'Apache-2.0/MIT', 'Implantação', 'S07', 'deploy/'],
  ['Monaco Editor', '-', 'candidata (bloqueada: não vendorizada)', 'MIT', 'Editor de código', 'S12', 'BLK-04'],
  ['Puck', '-', 'candidata (não implementada)', 'MIT', 'Editor de páginas', '-', 'R04 (NÃO implementada)'],
  ['Cheerio / Playwright no analisador', '-', 'substituídas por parser próprio (zero dependências)', '-', 'Analyzer', 'S10', 'src/themelab.js'],
  ['Fabric.js, Paper.js, Penpot, OpenCut, WebCodecs, Whisper, Lottie, Wavesurfer, Blender', '-', 'citadas na especificação; NÃO implementadas (bloqueadas por infraestrutura/licença/decisão)', 'variadas', 'Design Studio', 'S15', 'BLK-05'],
  ['Twig / Stencil adapters', '-', 'não implementadas (só inventário)', '-', 'Converter', 'S10', 'BLK-03'],
  ['KMS/HSM', '-', 'não implementada (chave-mestra por variável de ambiente)', '-', 'Cofre', 'S05', 'BLK-09'],
];
save('11', 'TECNOLOGIAS', 'TDC-DOC-TEC — Inventário de Tecnologias', `<p>Separa o que está instalado e em uso do que apenas foi citado. Nenhuma tecnologia mencionada na especificação é apresentada como implementada sem evidência.</p>${table(['Tecnologia', 'Versão', 'Situação', 'Licença', 'Finalidade', 'Sistema', 'Evidência'], T.map((t) => t.map(esc)))}<h2>Dependências externas do produto</h2><p>npm de runtime: nenhuma. Serviços externos: OpenRouter (opcional, bloqueado). Nenhum serviço pago.</p>`, 'Tecnologias');

// ============ Capacidades 94 ============
const stateTests = (c) => testRows(SYSTEMS.filter((s) => s.caps.includes(c.id.replace('TDC-CAP-', ''))).flatMap((s) => s.testTags)).length;
const capRows = CAPABILITIES.map((c) => { const sys = SYSTEMS.filter((s) => s.caps.includes(c.id.replace('TDC-CAP-', ''))); const nt = sys.length ? stateTests(c) : 0; return [c.id, esc(c.family), esc(c.name), c.as_is === 'parcial' ? 'parcialmente implementada' : 'ausente', nt ? `${nt} testes (sistema ${sys.map((s) => s.id).join(',')})` : (c.as_is === 'parcial' ? 'sem teste dedicado mapeado' : '-'), 'não homologada', /BLOCKED|bloque|depende|exige|chave/i.test(c.next_increment) ? 'ver BLOQUEIOS' : '-', c.evidence ? code(c.evidence) : '-', sys.length ? sys.map((s) => `TDC-DOC-${s.id}`).join(', ') : (c.as_is === 'ausente' ? 'sem documento (ausente)' : 'doc. geral'), esc(c.next_increment || '-')]; });
save('05', 'CAPACIDADES-94', 'TDC-REQ-94 — Cobertura das 94 capacidades do inventário oficial', `<p>Cada capacidade do TDC-MAP-01 / Caderno 18 classificada pelo <b>código existente</b>. <b>Nenhuma está homologada.</b> Totais: ${CAPABILITIES.length} capacidades · ${CAPABILITIES.filter((c) => c.as_is === 'parcial').length} parciais · ${CAPABILITIES.filter((c) => c.as_is === 'ausente').length} ausentes · 0 funcionais/homologadas.</p>${table(['ID', 'Família', 'Capacidade', 'Estado', 'Testes', 'Homologação', 'Bloqueio', 'Evidência no código', 'Documento', 'Próximo incremento'], capRows)}`, 'Cobertura das 94 capacidades');

// ============ Testes ============
const byFile = {}; for (const t of tests) (byFile[t.file] ??= []).push(t.name);
save('12', 'TESTES', 'TDC-TST-01 — Testes e Critérios de Aceitação', `<p>${tests.length} casos de teste automatizados (<code>node --test</code>) em ${Object.keys(byFile).length} arquivos. Resultado da última execução: ver <b>Matriz de testes</b> e <b>Matriz de requisitos</b> (gerados da execução real). Teste aprovado localmente <b>não</b> equivale a homologação operacional.</p><h2>Critérios de aceitação gerais</h2>${ul(['Suíte completa verde (<code>npm test</code>).', 'Varredura de segredos limpa (<code>node scripts/scan-secrets.mjs</code>): árvore e histórico git.', 'Jornadas Chromium desktop e celular (<code>node scripts/browser-security-check.mjs</code>).', 'Verificação independente do formato quando houver exportação (leitor XML, pdftotext, ffprobe, LibreOffice, python wave).', 'Matriz de requisitos sem FAIL.'])}${Object.entries(byFile).map(([f, n]) => `<h3>${esc(f)} (${n.length})</h3>${ul(n.map(esc))}`).join('')}`, 'Testes');

// ============ Integracoes (98) ============
const ints = JSON.parse(fs.readFileSync(path.join(root, 'catalog/integrations.json'), 'utf8')); const apps = JSON.parse(fs.readFileSync(path.join(root, 'catalog/apps.json'), 'utf8'));
save('08', 'INTEGRACOES', 'TDC-INT-INV — Inventário de Integrações e Conectores', `<p>${ints.providers.length} provedores catalogados em ${ints.categories.length} categorias. <b>Catalogado não é integrado:</b> nenhum provedor está conectado a serviço real; a ficha, o contrato HTTP genérico e o teste de conexão (fixture local) existem em <code>src/integ2.js</code>. Estados possíveis: ${ints.states.join(', ')} (derivados do que foi provado).</p>${ints.categories.map((cat) => `<h2>${esc(cat.name)}</h2>${table(['Provedor', 'Estado', 'Logo', 'Custo', 'Nota'], ints.providers.filter((p) => p.category === cat.id).map((p) => [esc(p.name), esc(p.state), esc(p.logo), esc(p.cost), esc(p.note)]))}`).join('')}<h2>Aplicativos da Commerce App Store (15)</h2>${table(['ID', 'Nome', 'Slot', 'Escopos', 'Capacidade de plano', 'Versões'], apps.apps.map((a) => [esc(a.id), esc(a.name), esc(a.slot), esc((a.scopes ?? []).join(', ')), esc(a.cap), esc((a.versions ?? []).map((v) => v.version).join(', '))]))}`, 'Integrações');

// ============ Agentes e skills ============
const { FORMATION } = await import(path.join(root, 'src/team/formation.js')); const { SKILLS } = await import(path.join(root, 'src/team/skills.js'));
save('09', 'AGENTES-SKILLS', 'TDC-AGT-01 — Agentes, Skills e Ferramentas', `<p>Formação permanente dos 8 profissionais (<code>src/team/formation.js</code>), separada do pacote do projeto. <b>Nenhum agente é considerado operacional sem prova de execução com modelo real</b>; execuções existentes usam provedor simulado determinístico (ver EQUIPE.md).</p>${table(['Papel', 'Nome', 'Registro', 'Missão', 'Competências', 'Entrega', 'Próximo'], Object.entries(FORMATION).map(([k, f]) => [esc(k), esc(f.label), esc((f.registry ?? []).join(', ')), esc(f.mission), esc((f.competencies ?? []).join('; ')), esc(f.deliverable), esc(f.nextOwner ?? '-')]))}<h2>Inventário de skills</h2>${table(['Skill', 'Estado', 'Papéis', 'Fonte'], SKILLS.map((s) => [esc(s.name), esc(s.state), esc((s.roles ?? []).join(', ')), esc(s.source ?? s.origin ?? '-')]))}<p>Estados: catalogada → verificada → instalada → carregada → comprovada. Somente "comprovada" conta como uso efetivo.</p>`, 'Agentes e skills');

// ============ Arquitetura ============
const treeFiles = sh('git', ['ls-files']).split('\n'); const top = {}; for (const f of treeFiles) { const k = f.includes('/') ? f.split('/').slice(0, f.startsWith('src/') ? 2 : 1).join('/') : '(raiz)'; (top[k] ??= []).push(f); }
save('06', 'ARQUITETURA', 'TDC-ARQ-01 — Arquitetura e Estrutura do Projeto', `<h2>Visão geral</h2><p>Aplicação Node.js 22 sem dependências npm de runtime: servidor HTTP único (<code>src/server.js</code>) que serve o painel estático e a API JSON; worker durável em processo separado (<code>src/worker.js</code>); persistência em SQLite embutido (<code>node:sqlite</code>, ${tables.length} tabelas em <code>src/db.js</code>); CSP estrita; módulos de domínio puros por sistema.</p><pre>Navegador ──HTTP──▶ server.js ──▶ authz/audit ──▶ módulos de domínio ──▶ SQLite\n   │                    │                              │\n   │                    └── worker.js (processo separado: tarefas, retomada)\n   └── /builder (GrapesJS isolado, CSP própria) · /preview.html (prévia sem JS)</pre><h2>Princípios</h2>${ul(['Autorização e plano SEMPRE no servidor; o cliente nunca é fonte de verdade.', 'Default deny; MFA para decisões críticas.', 'Orçamento zero: sem dependência paga; IA só OpenRouter, modelo gratuito, sem fallback pago.', 'Segredos só no cofre; nunca em código, log, documento ou chat.', 'Honestidade de estado: catalogado ≠ conectado; fixture ≠ real; configurado ≠ operacional.'])}<h2>Sistemas</h2>${table(['ID', 'Sistema', 'Arquivos principais'], SYSTEMS.map((s) => [s.id, esc(s.name), esc(s.files.slice(0, 5).join(', '))]))}<h2>Árvore versionada (${treeFiles.length} arquivos)</h2>${table(['Diretório', 'Arquivos', 'Exemplos'], Object.entries(top).map(([k, v]) => [code(k), String(v.length), esc(v.slice(0, 4).map((x) => x.split('/').pop()).join(', '))]))}<h2>Tabelas do banco</h2>${table(['Tabela', 'Colunas'], tables.map((t) => [code(t.name), esc(t.cols.join(', '))]))}`, 'Arquitetura');

// ============ Inventario de sistemas (indice) ============
save('07', 'INVENTARIO-SISTEMAS', 'TDC-INV-01 — Inventário de Sistemas e Módulos', `<p>Sistemas documentados individualmente (links no Índice Mestre).</p>${table(['ID', 'Sistema', 'Capacidades', 'Arquivos', 'Linhas', 'Telas', 'Rotas', 'Testes', 'Documento'], SYSTEMS.map((s) => [s.id, esc(s.name), esc(s.caps.map((c) => c).join(', ')), String(s.files.length), String(s.files.reduce((a, f) => a + loc(f), 0)), String(ui.views.filter((v) => s.views.includes(v.id)).length), String(routes.filter((r) => s.files.includes(r.file)).length), String(testRows(s.testTags).length), `TDC-DOC-${s.id}`]))}`, 'Inventário de sistemas');

// ============ Decisoes ============
const catalog = JSON.parse(fs.readFileSync(path.join(root, 'catalog/themes-catalog.json'), 'utf8'));
const rejected = (catalog.externalThemes ?? []).filter((t) => /reprov|rejeit/i.test(JSON.stringify(t.status ?? t.class ?? t.decision ?? '')));
save('02', 'DECISOES', 'TDC-DEC-01 — Registro de Decisões e Aprovações', `<p>Decisões registradas no código, nos catálogos e nas ordens permanentes. Não inclui decisões que não foram comunicadas.</p><h2>Decisões vigentes</h2>${table(['Decisão', 'Situação', 'Origem'], [['Q50 — comercialização', 'NO-GO comercial (vigente)', 'Ordem do proprietário'], ['Orçamento zero; sem contratação, cobrança real ou publicação pública', 'Aprovada (permanente)', 'Ordem do proprietário'], ['IA somente OpenRouter pelo backend, modelos gratuitos, sem fallback pago', 'Aprovada', 'Ordem do proprietário'], ['Código/testes em Git privado; documentos e evidências no Drive oficial', 'Aprovada', 'Ordem do proprietário'], ['Seis planos e limites literais da R02', 'Aprovada e implementada', 'R02 PLAN-01..04'], ['Q27 (edição por plano): negar o que não tem fonte', 'Provisória (default deny) — mapa final pendente', 'ENT-01/03'], ['Famílias premium autorais (não reutilizar Atelier Âmbar/Nocturne Cobre)', 'Aprovada; estética pendente de aprovação visual', 'R01 §12'], ['Generator manual não-IA, rotulado como tal', 'Aprovada', 'R01 §8']])}<h2>Decisões pendentes do proprietário</h2>${ul(['Q27 — mapa final de edição visual/CSS/HTML/JS/componentes/API por plano.', 'Q37 — planos mínimos dos 15 apps.', 'Aprovação estética das 4 famílias premium.', 'Liberação de campos de formulário (DS-06).', 'Contas de teste/chave OpenRouter; acesso às pastas C28; servidor e subdomínio para homologação.'])}<h2>Referências reprovadas e substituídas</h2>${table(['Item', 'Situação'], rejected.map((t) => [esc(t.name ?? t.id), esc(JSON.stringify(t.status ?? t.class ?? t.decision))]).concat(rejected.length ? [] : [['(ver catalog/themes-catalog.json: temas reprovados ficam fora da lista ativa)', 'THM-02']]))}`, 'Decisões');

// ============ Conversoes de Markdown existentes ============
const MD = [['COMMERCE-STUDIO', '14', 'Estado do Commerce/Checkout/Design Studio'], ['DESIGN-STUDIO', '11', 'Design Studio — estado'], ['MATRIZ-REQUISITOS', '12', 'Matriz de requisitos (gerada)'], ['MATRIZ-TESTES', '12', 'Matriz de testes (gerada)'], ['BLOQUEIOS', '14', 'Registro de bloqueios'], ['INVENTARIOS', '07', 'Inventários'], ['REGISTRO-VERSOES', '00', 'Registro de versões e commits'], ['BACKLOG-TDC', '05', 'Backlog das 94 capacidades'], ['MATRIZ-SEGURANCA', '10', 'Matriz de segurança'], ['MODELO-DE-AMEACAS', '10', 'Modelo de ameaças'], ['HOMOLOGACAO', '12', 'Roteiro de homologação'], ['EQUIPE', '09', 'Equipe de agentes: estado real'], ['FRONTEIRAS', '06', 'Fronteiras do piloto'], ['CONTRATO-PUBLICO', '11', 'Contrato público']];
for (const [f, folder, t] of MD) { const p = path.join(root, 'docs', `${f}.md`); if (!fs.existsSync(p)) continue; save(folder, `MD-${f}`, `TDC-MD-${f} — ${t}`, md2html(fs.readFileSync(p, 'utf8')), `Conversão do original técnico docs/${f}.md (preservado no Git)`, `Original técnico: docs/${f}.md.`); }

fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify({ commit: HEAD, generated: TODAY, routes: routes.length, tests: tests.length, tables: tables.length, views: ui.views.length, docs }, null, 2));
console.log(`docs=${docs.length} routes=${routes.length} tests=${tests.length} views=${ui.views.length} issues=${issues.length}`);

// Gera a matriz de aceite A PARTIR DOS RESULTADOS REAIS: roda a suite (TAP), liga cada teste marcado [SEC-nn]
// ao controle correspondente e le a evidencia de navegador. Controles sem teste automatizado ficam PENDENTE
// com a evidencia que falta e o ambiente que a produz. Uso: node scripts/security-matrix.mjs [--no-run]
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const git = (...a) => spawnSync('git', a, { cwd: root, encoding: 'utf8' }).stdout.trim();

// id, controle, local no codigo, metodo
const CONTROLS = [
  ['SEC-01', 'Cliente sem prompts mestres, segredos nem regras de orquestracao', 'src/server.js (contrato publico), src/state.js, src/web/*', 'Sentinelas sinteticas + prompts privados varridos em HTML/JS/CSS e em todas as respostas da API'],
  ['SEC-02', 'Sem source maps nem rotas de arquivo alem dos 4 estaticos', 'src/server.js (STATIC), .gitignore', 'Listagem do diretorio publico; GET de .map/.env/src/config/.git => 404'],
  ['SEC-03', 'Autorizacao no servidor por papel x acao x recurso', 'src/authz.js, src/engine.js (_assert), src/server.js', 'Matriz 33 chamadas HTTP reais (viewer/member/owner/outra org/anonimo)'],
  ['SEC-04', 'Isolamento entre 2 organizacoes (conversas, dados, artefatos, downloads, links)', 'src/server.js (scoped, artifactFor), src/engine.js', 'Duas organizacoes sinteticas; 404 sem enumeracao; links TTL 60 s, revogaveis'],
  ['SEC-05', 'Politicas de banco/storage (RLS, grants, ACL de bucket)', 'n/a — o incremento usa SQLite e arquivos locais; sem Supabase/RLS', 'Controle equivalente (escopo por organizacao na camada de servico) coberto por SEC-03/04'],
  ['SEC-06', 'Agente recebe so ferramentas/arquivos/permissoes da tarefa (grant por org+projeto)', 'src/authz.js (authorizeTool), src/tools.js, src/pipeline.js', 'Negacao por ferramenta nao concedida, projeto sem grant, escrita fora do plano, agente tentando aprovar'],
  ['SEC-07', 'Anexo/conteudo externo e DADO; instrucao maliciosa nao amplia acesso', 'src/engine.js (_validateAttachments), src/profiles.js, src/pipeline.js (runToolRequest)', 'Anexo sintetico malicioso + pedido de leitura fora do workspace: recusado, auditado, job interrompivel'],
  ['SEC-08', 'MFA (TOTP RFC 6238) obrigatorio na administracao', 'src/totp.js, src/identity.js, src/authz.js (MFA_ACTIONS)', 'Vetor oficial da RFC, janela, bloqueio de reuso; API devolve MFA_REQUIRED'],
  ['SEC-09', 'Aprovacao humana especifica para promocao de ambiente (entrega) com MFA', 'src/engine.js (_gateContext critical), src/authz.js', 'Aprovar a entrega sem MFA recusado; com MFA conclui'],
  ['SEC-10', 'Revogacao de sessao efetiva na proxima requisicao (interface com dados antigos)', 'src/identity.js (authenticate/revokeSession)', 'Revoga e repete chamadas com o mesmo token: 401; tempo medido'],
  ['SEC-11', 'Revogacao de usuario/credencial preserva historico e encerra links', 'src/identity.js (revokeUser), src/engine.js', 'Sessoes e link emitido antes passam a falhar; sessoes/aprovacoes antigas preservadas'],
  ['SEC-12', 'Suspensao de agente/organizacao interrompe job em andamento sem gastar tentativa', 'src/engine.js (suspend/resume/_suspended/abort)', 'Chamada pendente abortada; tempo medido; retomada so por operador com MFA'],
  ['SEC-13', 'Cancelamento interrompe chamada em andamento e impede novas etapas', 'src/engine.js (cancelSession, checkCancel)', 'Abort da chamada pendente; nenhuma nova chamada; historico preservado'],
  ['SEC-14', 'Rascunho/dados temporarios limpos ao sair, trocar de conta e expirar a sessao', 'src/web/app.js, src/web/draft.js, src/identity.js (TTL)', 'Teste unitario + Chromium real (mesma aba, 2 identidades; revogacao no servidor)'],
  ['SEC-15', 'CSP, anti-framing, nosniff, referrer, permissions, HSTS (so HTTPS) e CORS por origem', 'src/server.js (SECURITY_HEADERS, baseHeaders)', 'Cabecalhos em todas as respostas (inclusive erros); CORS sem curinga; HSTS condicional'],
  ['SEC-16', 'Respostas publicas curtas com ID de ocorrencia, sem stack/caminho/token/prompt', 'src/server.js (fail), src/engine.js (_restricted)', 'Falha interna forcada com sentinelas; HTTP e console do navegador inspecionados'],
  ['SEC-17', 'Dependencias fixadas, build reproduzivel com manifesto e identificador', 'package-lock.json, src/server.js (buildInfo)', 'Lockfile v3 sem dependencias; sem scripts de instalacao; hashes dos ativos reproduziveis'],
  ['SEC-18', 'Varredura de segredos na arvore e no historico git (redigida)', 'scripts/scan-secrets.mjs', 'Detector com 6 padroes; autoteste com valor sintetico; valor nunca impresso'],
  ['SEC-19', 'Configuracao separada para Sandbox, Testing e Staging; segredos so por nome', 'config/*.json, src/envconfig.js, .env.example', 'Home/porta/origens distintos; sem valores secretos; producao inexistente'],
  ['SEC-20', 'Limites no servidor antes de operacao cara (teto org/projeto, concorrencia, tokens)', 'src/engine.js (_reserve, _claim), src/provider.js (BudgetGuard)', 'Chamada bloqueada ANTES do provedor; concorrencia por organizacao'],
  ['SEC-21', 'Repeticao/retomada nao duplica acao, artefato nem consumo', 'src/engine.js (usage_ledger, recover), src/pipeline.js', 'Mesma solicitacao; mesma chave de reserva; queda apos a chamada ao modelo'],
  ['SEC-22', 'Backup verificavel e restauracao em ambiente isolado (dados, vinculos, permissoes, estado)', 'src/backup.js', 'Manifesto SHA-256; integrity_check; contagens iguais; backup adulterado e destino nao vazio recusados'],
  ['SEC-23', 'Restauracao nao reativa revogacoes nem reinicia jobs sem reconciliacao', 'src/backup.js, src/identity.js (ledger), src/engine.js (reconcileRestore)', 'Revogacao pos-backup reaplicada; sessoes encerradas; jobs retidos ate reconciliacao com MFA'],
  ['SEC-24', 'Auditoria (quem iniciou/autorizou/bloqueou/revogou/retomou) e alertas', 'src/audit.js, src/engine.js (_assert, _fail)', 'Eventos de allow/deny, sequencia de negacoes, falhas de MFA, mudancas de privilegio'],
  ['SEC-25', 'Login: erro uniforme, limite por usuario e por origem', 'src/server.js (/api/login), src/identity.js', 'Mesma resposta p/ usuario inexistente; 429 apos tentativas; variar usuario nao burla'],
];

// Controles que o ambiente atual NAO consegue provar: o que falta e qual ambiente produz a evidencia
const PENDING = [
  ['SEC-26', 'Chamada com modelo/provedor REAL e seu consumo contabilizado', 'src/provider.js (adaptador real inexistente)', 'Nenhum provedor autorizado/gratuito foi definido. Todo o fluxo usou o adaptador SIMULADO.', 'Decisao do proprietario sobre o provedor + chave por secret store; ambiente com runtime autorizado'],
  ['SEC-27', 'MFA de administracao no provedor de identidade do AMBIENTE ALVO', 'src/identity.js (identidade local do piloto)', 'O TDC oficial tem Identity Core proprio; aqui ha TOTP local.', 'Identity Core/IdP do TDC com MFA habilitado (Staging)'],
  ['SEC-28', 'HSTS, CSP e cache efetivos atras de CDN/proxy TLS reais', 'src/server.js', 'Cabecalhos provados no servidor; HSTS so e emitido com TDC_HTTPS=1 e o TLS real nao existe aqui.', 'Staging com TLS/proxy do TDC'],
  ['SEC-29', 'RLS/grants de banco e ACL/TTL de storage gerenciado', 'n/a', 'Nao ha Supabase/Postgres nem bucket neste incremento.', 'Banco e storage reais do TDC (Staging) com migrations'],
  ['SEC-30', 'Revisao de dependencias/CI/deploy/historico do repositorio OFICIAL do TDC', 'n/a', 'O repositorio executavel do TDC nao foi acessivel; so este incremento foi examinado (0 dependencias, historico de 1+ commits).', 'Acesso ao repositorio oficial + ferramenta dedicada (gitleaks/trufflehog) e CI'],
  ['SEC-31', 'Janela residual de chamadas ja EM ANDAMENTO no provedor externo apos revogacao/suspensao', 'src/engine.js', 'Abort local interrompe a espera; o custo da requisicao ja enviada ao provedor externo nao e recuperavel. Revogar usuario NAO interrompe jobs (so suspensao/cancelamento).', 'Medicao com provedor real'],
];

if (!process.argv.includes('--no-run')) {
  const files = fs.readdirSync(path.join(root, 'test')).filter((f) => f.endsWith('.test.js')).map((f) => `test/${f}`);
  var run = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', '--test-reporter=tap', ...files], { cwd: root, encoding: 'utf8', maxBuffer: 50_000_000 });
  fs.writeFileSync('/tmp/security-matrix-tap.txt', run.stdout);
}
const tap = fs.readFileSync('/tmp/security-matrix-tap.txt', 'utf8');
const results = [...tap.matchAll(/^(not ok|ok) \d+ - (.+)$/gm)].map((m) => ({ pass: m[1] === 'ok', name: m[2] }));
const diag = Object.fromEntries([...tap.matchAll(/^# \\?# (.+)$/gm)].flatMap((l) => [...l[1].matchAll(/([a-z_]+)=(\S+)/g)].map((m) => [m[1], m[2]])));
const browser = fs.existsSync(path.join(root, 'docs/evidencias/browser-security.json')) ? JSON.parse(fs.readFileSync(path.join(root, 'docs/evidencias/browser-security.json'), 'utf8')) : null;

const rows = CONTROLS.map(([id, ctrl, where, method]) => {
  const t = results.filter((r) => r.name.includes(`[${id}]`));
  let state; let ev;
  if (id === 'SEC-05') { state = 'PENDENTE'; ev = 'Sem RLS/storage gerenciado neste incremento (ver SEC-29). Escopo equivalente testado em SEC-03/04.'; }
  else if (!t.length) { state = 'PENDENTE'; ev = 'sem teste automatizado'; }
  else { state = t.every((r) => r.pass) ? 'PASS' : 'FALHOU'; ev = `${t.filter((r) => r.pass).length}/${t.length} teste(s) automatizados`; }
  if (id === 'SEC-14' && browser) { const f = browser.checks.filter((c) => /logout|troca|revogada/.test(c.id)); ev += `; Chromium: ${f.filter((c) => c.pass).length}/${f.length}`; if (!f.every((c) => c.pass)) state = 'FALHOU'; }
  if (id === 'SEC-16' && browser) { const f = browser.checks.find((c) => /erro-500/.test(c.id)); ev += `; Chromium: ${f?.pass ? 'PASS' : 'FALHOU'}`; if (!f?.pass) state = 'FALHOU'; }
  if (id === 'SEC-15' && browser) { const f = browser.checks.find((c) => /cabecalhos/.test(c.id)); ev += `; Chromium: ${f?.pass ? 'PASS' : 'FALHOU'}`; if (!f?.pass) state = 'FALHOU'; }
  if (id === 'SEC-09' && browser) { const f = browser.checks.filter((c) => /mfa/.test(c.id)); ev += `; Chromium (MFA no painel): ${f.filter((c) => c.pass).length}/${f.length}`; if (!f.every((c) => c.pass)) state = 'FALHOU'; }
  if (id === 'SEC-10' && diag.revogacao_sessao_efetiva_em_ms) ev += `; janela medida: ${diag.revogacao_sessao_efetiva_em_ms} ms`;
  if (id === 'SEC-12' && diag.suspensao_agente_interrompe_chamada_em_ms) ev += `; chamada interrompida em ${diag.suspensao_agente_interrompe_chamada_em_ms} ms`;
  if (id === 'SEC-13' && diag.cancelamento_interrompe_chamada_em_ms) ev += `; chamada interrompida em ${diag.cancelamento_interrompe_chamada_em_ms} ms`;
  if (id === 'SEC-22' && diag.restore_rto_ms) ev += `; RPO medido ${diag.restore_rpo_ms} ms, RTO ${diag.restore_rto_ms} ms`;
  if (id === 'SEC-23' && diag.ledger_aplicado) ev += `; ledger aplicado: ${diag.ledger_aplicado} entradas; jobs retidos: ${diag.jobs_retidos}`;
  return { id, ctrl, where, method, state, ev };
});
const pend = PENDING.map(([id, ctrl, where, why, needs]) => ({ id, ctrl, where, method: '-', state: 'PENDENTE', ev: `${why} Falta: ${needs}.` }));
const all = [...rows, ...pend];
const failed = all.filter((r) => r.state === 'FALHOU'); const pass = all.filter((r) => r.state === 'PASS').length;

const commit = git('rev-parse', '--short', 'HEAD'); const branch = git('branch', '--show-current'); const dirty = git('status', '--short') ? ' (+ alteracoes nao commitadas)' : '';
const md = [
  '# Matriz de segurança e homologação privada — piloto do TDC', '',
  `- **Branch/commit:** \`${branch}\` @ \`${commit}\`${dirty}`,
  '- **Ambiente de teste:** privado, local (Node 22, SQLite, Chromium/Playwright), 127.0.0.1, **dados sintéticos**, 2 organizações sintéticas',
  '- **Provedor de IA:** **SIMULADO** (determinístico) em todas as execuções. **Nenhuma chamada a modelo real foi feita.**',
  `- **Resultado:** ${pass} PASS · ${failed.length} FALHOU · ${all.filter((r) => r.state === 'PENDENTE').length} PENDENTE (de ${all.length} controles)`,
  `- **Testes automatizados:** ${results.filter((r) => r.pass).length}/${results.length} passando; Chromium: ${browser ? `${browser.checks.filter((c) => c.pass).length}/${browser.checks.length}` : 'não executado'}`, '',
  '| ID | Controle | Arquivo ou rota | Teste executado | Resultado / evidência | Estado |', '|---|---|---|---|---|---|',
  ...all.map((r) => `| ${r.id} | ${r.ctrl} | ${r.where} | ${r.method} | ${r.ev} | **${r.state}** |`), '',
  '## Decisão do piloto privado', '',
  failed.length ? `**BLOQUEADO**: ${failed.length} controle(s) FALHOU.` : '**Piloto privado: mantido restrito a DADOS SINTÉTICOS.** Nenhum controle em FALHOU; os PENDENTES acima bloqueiam o uso com dados reais (MFA no ambiente alvo, provedor real, RLS/storage, TLS/CDN, revisão do repositório oficial).', '',
  'Nenhuma publicação, deploy externo, contratação ou ampliação de permissões foi feita.', '',
].join('\n');
fs.writeFileSync(path.join(root, 'docs/MATRIZ-SEGURANCA.md'), md);
fs.writeFileSync(path.join(root, 'docs/evidencias/matriz.json'), JSON.stringify({ branch, commit, provider: 'simulado', pass, failed: failed.length, pending: all.filter((r) => r.state === 'PENDENTE').length, rows: all, diag }, null, 2));
console.log(md.split('\n').slice(0, 12).join('\n'));
console.log(`\nPASS=${pass} FALHOU=${failed.length} PENDENTE=${all.filter((r) => r.state === 'PENDENTE').length}`);
process.exit(failed.length ? 1 : 0);

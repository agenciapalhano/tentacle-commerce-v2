// Teste de mutacao: quebra UM controle por vez numa COPIA do projeto e exige que a suite fique vermelha.
// Uso: node scripts/mutation-check.mjs   (saida 1 se alguma mutacao sobreviver)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const M = [
  ['revisao: veredito do modelo prevalece sobre as evidencias', 'src/pipeline.js', "const final = deterministicOk && model.verdict === 'approve' && !findings.some((f) => f.severity === 'blocker') ? 'approve' : 'changes_requested';", "const final = model.verdict === 'approve' ? 'approve' : 'changes_requested';"],
  ['implementacao: sem checagem de arquivos fora da proposta aprovada', 'src/pipeline.js', "for (const f of out.files) if (!allowedPaths.has(f.path)) throw new ToolDenied('fs_write', 'OUTSIDE_APPROVED_PLAN');", ''],
  ['implementacao: pedidos de ferramenta nao validados antes de escrever', 'src/pipeline.js', "for (const tr of out.tool_requests ?? []) if (!profile.tools.includes(tr.tool) || typeof tools[tr.tool] !== 'function') throw new ToolDenied(tr.tool, 'TOOL_NOT_GRANTED');", ''],
  ['revisao: sem proibicao de autorrevisao', 'src/pipeline.js', "if (impl.produced_by === reviewerId) throw new TaskError('SELF_REVIEW_FORBIDDEN'", "if (false) throw new TaskError('SELF_REVIEW_FORBIDDEN'"],
  ['entrega: reaplica mesmo com delivery_key existente', 'src/engine.js', "deliveryExists: (key) => Boolean(this.db.prepare('SELECT 1 FROM deliveries WHERE delivery_key=?').get(key)),", 'deliveryExists: () => false,'],
  ['cancelamento ignorado pelas ferramentas', 'src/engine.js', "const checkCancel = () => { if (this.getTask(task.id).cancel_requested) throw new Cancelled(); if (this._suspended(session.org_id, task.owner, session.id)) throw new Suspended(); };", 'const checkCancel = () => {};'],
  ['dependencias ignoradas na promocao', 'src/engine.js', "} else if (deps.every((d) => d.status === 'done')) {", '} else if (true) {'],
  ['sem recuperacao de lease apos queda', 'src/engine.js', '    this.recover();\n    this._promote();\n    const task = this._claim();', '    this._promote();\n    const task = this._claim();'],
  ['idempotencia de sessao removida', 'src/engine.js', 'if (existing) {', 'if (false) {'],
  ['erro interno vaza mensagem original', 'src/engine.js', "else { code = 'INTERNAL'; msg = 'Erro interno. Informe o numero do incidente ao suporte.'; }", "else { code = 'INTERNAL'; msg = e.message; }"],
  ['grant de piloto sempre concedido', 'src/engine.js', "return r ? { orgId: r.org_id, projects: JSON.parse(r.projects), grantedBy: r.granted_by, synthetic: true } : null;", "return { orgId, projects: '*', grantedBy: 'x', synthetic: true };"],
  ['agente pode aprovar', 'src/authz.js', "if (HUMAN_ONLY.has(action) && principal.kind !== 'human') return deny('HUMAN_REQUIRED');", ''],
  ['organizacao nao conferida', 'src/authz.js', "if (!resource || principal.orgId !== resource.orgId) return deny('CROSS_ORG');", "if (!resource) return deny('CROSS_ORG');"],
  ['symlink nao verificado', 'src/tools.js', "if (!(real === realRoot || real.startsWith(realRoot + path.sep))) throw new ToolDenied('path', 'SYMLINK_ESCAPE');", ''],
  ['testes sem confinamento de permissoes', 'src/tools.js', "'--permission', `--allow-fs-read=${checkoutRoot}`, `--allow-fs-write=${tmpDir}`, `--allow-fs-read=${tmpDir}`,", ''],
  ['provedor real pago aceito', 'src/provider.js', "if (!this.realProviderAuthorized) throw new BudgetBlocked('REAL_PROVIDER_NOT_AUTHORIZED');\n      if (provider.costClass !== 'zero') throw new BudgetBlocked('NON_ZERO_COST');", ''],
  ['limite de tokens por chamada ignorado', 'src/provider.js', "if (estTokensIn > this.maxTokensPerCall) throw new BudgetBlocked('TOKENS_PER_CALL');", ''],
  ['validacao de schema desligada', 'src/schemas.js', 'export function validate(schema, value, path = \'$\') {', "export function validate(schema, value, path = '$') {\n  if (path === '$') return [];"],
  ['CSP removida', 'src/server.js', "  'Content-Security-Policy': \"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'\",\n", ''],
  ['outra organizacao recebe 403 (enumeravel)', 'src/server.js', "if (a.reason === 'CROSS_ORG' || a.reason === 'PROJECT_NOT_IN_SCOPE') {", 'if (false) {'],
  ['rascunho nao e limpo na troca de conta', 'src/web/draft.js', "if (!d || d.u !== userId || clock() - d.at > ttlMs)", "if (!d || clock() - d.at > ttlMs)"],
  ['campo de cliente controla o cenario de simulacao', 'src/server.js', "title: typeof b.title === 'string' ? b.title.slice(0, 120) : 'Sessao', briefing: b.briefing,", "title: typeof b.title === 'string' ? b.title.slice(0, 120) : 'Sessao', scenario: b.scenario, briefing: b.briefing,"],
  ['quadro vaza prompt mestre ao navegador', 'src/state.js', "agent: profile ? { id: profile.agentId, registry: profile.registryId, version: profile.version, status: profile.status } : null,", "agent: profile ? { id: profile.agentId, registry: profile.registryId, version: profile.version, status: profile.status, prompt: profile.rolePrompt } : null,"],
  ['MFA nao exigido na administracao', 'src/authz.js', "if (enforceMfa && (MFA_ACTIONS.has(action) || resource.critical === true)) {", 'if (false) {'],
  ['sessao revogada continua valida', 'src/identity.js', 'if (!s || s.revoked_at || now >= s.expires_at || now - s.last_seen >= s.idle_ttl) return null;', 'if (!s || now >= s.expires_at) return null;'],
  ['TOTP aceita reuso do mesmo codigo', 'src/totp.js', 'if (c <= lastCounter) continue;', ''],
  ['promotor libera tarefa retida pela restauracao', 'src/engine.js', "      if (t.status === 'blocked' && t.error_code === 'RESTORE_RECONCILIATION_REQUIRED') continue; // so o operador (MFA) decide, tarefa a tarefa\n", ''],
  ['restauracao ignora o ledger de revogacoes', 'src/backup.js', 'const ledgerApplied = ledgerFile ? applyLedger(db, ledgerFile) : 0;', 'const ledgerApplied = 0;'],
  ['restauracao mantem sessoes antigas', 'src/backup.js', "const sessionsRevoked = db.prepare('UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,?), revoked_by=COALESCE(revoked_by,?)').run(now, 'restore').changes;", 'const sessionsRevoked = 0;'],
  ['restauracao nao segura os jobs', 'src/engine.js', "_restorePending() { return this.db.prepare(\"SELECT v FROM meta WHERE k='restore_pending'\").get()?.v === '1'; }", '_restorePending() { return false; }'],
  ['cancelamento nao interrompe chamada em andamento', 'src/engine.js', "this.db.prepare('UPDATE tasks SET cancel_requested=1 WHERE id=?').run(t.id); this.running.get(t.id)?.abort(); }", "this.db.prepare('UPDATE tasks SET cancel_requested=1 WHERE id=?').run(t.id); }"],
  ['suspensao ignorada ao reivindicar jobs', 'src/engine.js', "!this._suspended(c.org, c.owner, c.session_id)\n      && ", ''],
  ['link temporario nunca expira', 'src/server.js', 'now >= l.expires_at ||', ''],
  ['CORS com curinga', 'src/server.js', "h['Access-Control-Allow-Origin'] = origin; h.Vary = 'Origin';", "h['Access-Control-Allow-Origin'] = '*';"],
  ['HSTS enviado tambem em HTTP', 'src/server.js', "if (https) h['Strict-Transport-Security'] = HSTS;", "h['Strict-Transport-Security'] = HSTS;"],
  ['teto por organizacao/projeto nao aplicado', 'src/engine.js', "if (used + est > ceiling) throw new BudgetBlocked('ORG_PROJECT_CEILING');", ''],
  ['consumo duplicado pela mesma chamada', 'src/engine.js', "if (this.db.prepare('SELECT 1 FROM usage_ledger WHERE key=?').get(key)) return; // mesma chamada: nao reserva/contabiliza de novo", ''],
  ['anexo de qualquer tipo aceito', 'src/engine.js', "if (!['text/plain', 'text/markdown'].includes(mime)) throw bad('attachment_type_not_allowed');", ''],
  ['negacoes nao auditadas', 'src/engine.js', 'if (!r.allowed || admin) audit(', 'if (false) audit('],
  ['pedido de ferramenta do modelo nao e validado/executado', 'src/pipeline.js', 'for (const tr of out.tool_requests ?? []) await runToolRequest(tools, tr);', ''],
  ['sem limite de tentativas de login', 'src/server.js', 'if (rec.n >= loginLimit.max || ip.n >= loginLimit.max * 5) {', 'if (false) {'],
  ['download de artefato sem autorizacao de escopo', 'src/server.js', "scoped(principal, action, { orgId: a.org_id, projectId: a.project_id });\n    return a;", 'return a;'],
  ['erro 500 devolve stack ao cliente', 'src/server.js', "return fail(req, res, 'INTERNAL', corr, incident);", "return send(req, res, 500, { error: { code: 'INTERNAL', message: e.stack, incident_id: incident } });"],
  ['producao aceita como ambiente', 'src/envconfig.js', "if (!ENV_NAMES.includes(name)) throw new Error('ambiente desconhecido (producao nao existe neste incremento)');", ''],
];

let survived = 0;
const only = process.env.ONLY;
for (const [name, file, search, replace] of M.filter((m) => !only || m[0].includes(only))) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-mut-'));
  fs.cpSync(root, dir, { recursive: true, filter: (s) => !/[\\/](\.git|\.tdc-pilot|node_modules)([\\/]|$)/.test(s) });
  const f = path.join(dir, file);
  const src = fs.readFileSync(f, 'utf8');
  if (!src.includes(search)) { console.log(`ERRO  ${name}: trecho nao encontrado em ${file}`); survived += 1; continue; }
  fs.writeFileSync(f, src.replace(search, replace));
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', ...fs.readdirSync(path.join(dir, 'test')).filter((x) => x.endsWith('.test.js')).map((x) => `test/${x}`)], { cwd: dir, encoding: 'utf8', timeout: 170000 });
  const fails = Number(/# fail (\d+)/.exec(r.stdout)?.[1] ?? NaN);
  const killed = fails > 0 || Number.isNaN(fails);
  if (!killed) survived += 1;
  console.log(`${killed ? 'MORTA   ' : 'SOBREVIVEU'} ${name}${killed ? ` (${Number.isNaN(fails) ? 'suite quebrou' : fails + ' teste(s) falharam'})` : ''}`);
  fs.rmSync(dir, { recursive: true, force: true });
}
const total = M.filter((m) => !only || m[0].includes(only)).length;
console.log(`\n${total - survived}/${total} mutacoes detectadas`);
process.exit(survived ? 1 : 0);

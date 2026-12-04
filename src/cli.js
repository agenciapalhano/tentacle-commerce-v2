#!/usr/bin/env node
// CLI local do piloto (privado, 127.0.0.1). Uso:
//   node src/cli.js demo   --grant-pilot [--synthetic-approvals] [--env staging]
//   node src/cli.js serve  --grant-pilot [--port 8787]
//   node src/cli.js board <sessionId> | approve <taskId> | run
// "--grant-pilot" e o ATO EXPLICITO do operador que autoriza os perfis candidatos a rodar neste piloto
// (somente dados sinteticos, esta organizacao/projeto). Sem ele nada executa.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { Engine } from './engine.js';
import { handlers as pilotHandlers } from './pipeline.js';
import { teamHandlers } from './team/flow.js';
import { TEAM_SCRIPTS } from './simulated/team-scripts.js';
import { OpenRouterProvider } from './providers/openrouter.js';
import { runWorker } from './worker.js';
import { SimulatedProvider } from './provider.js';
import { SCRIPTS, SYNTHETIC_BRIEFING } from './simulated/scripts.js';
const handlers = { ...pilotHandlers, ...teamHandlers };
import { boardProjection } from './state.js';
import { createServer } from './server.js';
import { createUser, setLedger } from './identity.js';
import { createBackup, restoreBackup } from './backup.js';
import { totpAt } from './totp.js';
import { registerOrg } from './center.js';
import { provisionOperator } from './master.js';
import { useCredential } from './vault.js';
import { reconcileRuntimes } from './runtime.js';
import { reconcileCloudTerm } from './cloudterm.js';
import { reconcileMissions } from './missions.js';
import { startCollector } from './collector.js';
import { createEnvProxy } from './envs4.js';
const vaultRef = { engine: null }; // preenchido depois que o Engine existe (a chave do cofre so e lida na hora da chamada)

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = path.resolve(process.env.TDC_PILOT_HOME ?? '.tdc-pilot');
fs.mkdirSync(home, { recursive: true });

// CLI = administracao local de emergencia: a confianca e o acesso ao host (o MFA do painel nao se aplica aqui).
const OWNER = { id: 'human:operador-local', kind: 'human', orgId: 'org-local', roles: ['owner'], projects: '*', mfaAt: Date.now() };
const MEMBER = { id: 'human:membro-local', kind: 'human', orgId: 'org-local', roles: ['member'], projects: ['PRJ-LOCAL'] };
const SYNTHETIC_OWNER = { ...OWNER, id: 'human:aprovador-sintetico (teste)', synthetic: true };

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };

function makeProvider() {
  const which = opt('--provider', 'simulated');
  if (which === 'openrouter') {
    // Chamadas reais exigem autorizacao EXPLICITA do operador; so modelos gratuitos verificados (sem fallback pago).
    const model = opt('--model', process.env.TDC_OPENROUTER_MODEL ?? 'google/gemma-4-31b-it:free');
    return new OpenRouterProvider({ defaultModel: model, keyResolver: (rq) => { try { return rq.meta?.orgId && vaultRef.engine ? useCredential(vaultRef.engine, rq.meta.orgId, 'openrouter.key', 'chamada ao provedor') : undefined; } catch { return undefined; } }, apiKey: process.env.OPENROUTER_API_KEY ?? (process.env.TDC_KEY_PROXY_PLACEHOLDER ? 'proxy-injected' : undefined) });
  }
  const p = new SimulatedProvider({ scripts: { ...SCRIPTS, ...TEAM_SCRIPTS } });
  if (process.env.TDC_SIM_HANG_ROLE) p.addFault({ role: process.env.TDC_SIM_HANG_ROLE, type: 'hang', times: 1 }); // SOMENTE para testes de recuperacao
  return p;
}

function boot() {
  const db = openDb(path.join(home, 'pilot.db'));
  setLedger(db, path.join(home, 'revocations.jsonl')); // ledger de revogacoes FORA do banco (sobrevive a restauracoes)
  const provider = makeProvider();
  const num = (v, d) => (v ? Number(v) : d);
  const engine = new Engine({
    db, provider, handlers, workRoot: path.join(home, 'work'), skeletonDir: path.join(root, 'fixtures/target-skeleton'), harnessPath: path.join(root, 'scripts/acceptance-harness.mjs'),
    vaultKey: process.env.TDC_VAULT_KEY ?? null, runtimeHome: path.join(home, 'runtime'),
    limits: { leaseMs: num(process.env.TDC_LEASE_MS, 30_000), maxTokensPerCall: 30_000, maxTokensPerSession: 400_000 },
    realProviderAuthorized: flag('--authorize-real-provider'),
  });
  vaultRef.engine = engine;
  // ato do operador local no terminal (grant dos perfis candidatos)
  if (flag('--grant-pilot')) engine.grantPilot(OWNER, { orgId: OWNER.orgId, projects: ['PRJ-LOCAL'] });
  return { db, engine };
}

function print(board) {
  console.log(`\nSessao ${board.session.id} · destino ${board.session.target_env} · adaptador: ${board.session.provider_kind} (${board.session.provider_name})`);
  for (const t of board.tasks) {
    console.log(`  ${t.key.padEnd(14)} ${t.status.padEnd(18)} ${String(t.owner).padEnd(22)} tentativa ${t.attempt}/${t.maxAttempts}${t.error ? `  ERRO ${t.error.code}: ${t.error.message}` : ''}`);
  }
}

async function main() {
  const { db, engine } = boot();
  if (cmd === 'demo') {
    if (!flag('--grant-pilot')) return console.error('Recusado: passe --grant-pilot para autorizar os perfis candidatos neste piloto (dados sinteticos).');
    const { sessionId } = engine.createSession({ principal: MEMBER, projectId: 'PRJ-LOCAL', title: 'Encaminhar projeto sintetico ao ambiente', briefing: SYNTHETIC_BRIEFING, targetEnv: opt('--env', 'staging'), idempotencyKey: `demo-${Date.now()}` });
    await engine.runUntilIdle();
    if (flag('--synthetic-approvals')) {
      console.log('\n[AVISO] aprovacoes feitas por ator SINTETICO de teste; nao representam decisao do proprietario.');
      engine.approve(SYNTHETIC_OWNER, `${sessionId}:gate-proposta`, { note: 'aprovacao sintetica de demonstracao' });
      await engine.runUntilIdle();
      engine.approve(SYNTHETIC_OWNER, `${sessionId}:gate-entrega`, { note: 'aprovacao sintetica de demonstracao' });
      await engine.runUntilIdle();
    }
    print(boardProjection(db, sessionId));
    console.log(`\nWorkspace: ${path.join(home, 'work', sessionId)}`);
    if (!flag('--synthetic-approvals')) console.log(`Aprovacao humana pendente. Revise e rode: node src/cli.js approve ${sessionId}:gate-proposta`);
  } else if (cmd === 'approve') {
    const id = args[1];
    engine.approve(OWNER, id, { note: 'aprovado pelo operador no terminal' });
    await engine.runUntilIdle();
    const t = engine.getTask(id);
    print(boardProjection(db, t.session_id));
  } else if (cmd === 'run') {
    const n = await engine.runUntilIdle();
    console.log(`passos executados: ${n}`);
  } else if (cmd === 'board') {
    print(boardProjection(db, args[1]));
  } else if (cmd === 'worker') {
    const code = await runWorker({ engine, pollMs: Number(process.env.TDC_POLL_MS ?? 500), log: (m) => console.log(`[worker ${process.pid}] ${m}`) });
    process.exit(code);
  } else if (cmd === 'team:create') {
    const item = opt('--item') ? JSON.parse(fs.readFileSync(path.resolve(opt('--item')), 'utf8')) : { id: 'BL-SYN-1', capability: 'TDC-CAP-01-05', title: 'Encaminhar projeto sintetico ao ambiente escolhido', as_is: 'ausente', briefing: SYNTHETIC_BRIEFING };
    const r = engine.createSession({ principal: MEMBER, projectId: 'PRJ-LOCAL', title: item.title, briefing: item.briefing, targetEnv: opt('--env', 'sandbox'), idempotencyKey: opt('--key', `team-${item.id}-${opt('--env', 'sandbox')}`), flow: 'team', backlogItem: item });
    console.log(JSON.stringify(r));
  } else if (cmd === 'user:add') {
    const id = opt('--id'); const org = opt('--org', 'org-local'); const roles = opt('--roles', 'member').split(','); const projects = opt('--projects', 'PRJ-LOCAL').split(',');
    const password = crypto.randomBytes(12).toString('base64url');
    const u = createUser(db, { id, orgId: org, roles, projects, password, synthetic: flag('--synthetic') });
    console.log(`Usuario ${u.id} criado.\nSenha (exibida uma unica vez): ${password}\nSegredo TOTP (cadastre no autenticador; exibido uma unica vez): ${u.totpSecret}`);
  } else if (cmd === 'tests:run') {
    // Execucao REAL da suite do repositorio; cada teste [XXX-nn] vira um resultado automatizado do projeto/ambiente informados.
    const { spawnSync } = await import('node:child_process'); const { ingestTap } = await import('./testing.js');
    const projectId = opt('--project'); const environment = opt('--env', 'sandbox');
    const version = opt('--version', spawnSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).stdout.trim() || 'local');
    const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', '--test', '--test-reporter=tap', 'test/'], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const out = ingestTap(engine, OWNER, { projectId, environment, version, tap: r.stdout, batch: `cli-${Date.now()}` });
    console.log(JSON.stringify({ exit: r.status, version, environment, ...out }));
    process.exitCode = r.status === 0 ? 0 : 1;
  } else if (cmd === 'org:add') {
    registerOrg(db, { id: opt('--id'), name: opt('--name', opt('--id')) });
    console.log(`Organizacao ${opt('--id')} registrada.`);
  } else if (cmd === 'operator:provision') {
    // Uso: node src/cli.js operator:provision --id operadora --owner master-1 --name "Operadora" --confirm
    if (!args.includes('--confirm')) { console.error('Informe --confirm: cria a organizacao operadora e imprime a senha temporaria + TOTP UMA vez.'); process.exitCode = 2; return; }
    const r = provisionOperator(db, { id: opt('--id'), name: opt('--name'), ownerId: opt('--owner'), allowAdditional: args.includes('--allow-additional') });
    console.log(`Operadora ${r.orgId} criada. Titular: ${r.ownerId}\nSenha temporaria (troque no primeiro acesso): ${r.temporaryPassword}\nSegredo TOTP (cadastre no autenticador): ${r.totpSecret}\nAnote agora: nao sera exibido novamente.`);
  } else if (cmd === 'vault:key') {
    console.log(crypto.randomBytes(32).toString('base64')); // gere uma vez e guarde FORA do repositorio (TDC_VAULT_KEY); perde-la torna os segredos ilegiveis
  } else if (cmd === 'totp') {
    console.log(totpAt(args[1], Date.now())); // utilitario de teste local com segredos SINTETICOS
  } else if (cmd === 'backup') {
    const outDir = path.resolve(args[1] ?? path.join(home, 'backups', String(Date.now())));
    const r = createBackup(db, { workRoot: path.join(home, 'work'), outDir });
    const keep = Number(opt('--keep', '0'));
    if (keep > 0) { // retencao: remove so backups ANTIGOS irmaos, com manifesto, na mesma pasta pai
      const parent = path.dirname(outDir);
      const old = fs.readdirSync(parent).map((n) => path.join(parent, n)).filter((d) => fs.existsSync(path.join(d, 'manifest.json'))).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs).slice(keep);
      for (const d of old) fs.rmSync(d, { recursive: true });
      r.pruned = old.length;
    }
    console.log(JSON.stringify(r, null, 1));
  } else if (cmd === 'restore') {
    const r = restoreBackup({ backupDir: path.resolve(args[1]), targetDir: path.resolve(args[2]), ledgerFile: path.join(home, 'revocations.jsonl') });
    console.log(JSON.stringify(r, null, 1));
  } else if (cmd === 'grant') {
    // ATO EXPLICITO do operador: autoriza os perfis candidatos a rodar para uma organizacao/projetos (dados sinteticos).
    const projects = opt('--projects', 'PRJ-LOCAL').split(',');
    engine.grantPilot({ ...OWNER, orgId: opt('--org', OWNER.orgId) }, { orgId: opt('--org', OWNER.orgId), projects });
    console.log(`grant registrado: org=${opt('--org', OWNER.orgId)} projetos=${projects.join(',')}`);
  } else if (cmd === 'serve') {
    const port = Number(opt('--port', '8787'));
    const origins = (process.env.TDC_ALLOWED_ORIGINS ?? '').split(',').filter(Boolean);
    reconcileRuntimes(engine); // apps de uma execucao anterior nao ficam marcados como rodando
    reconcileCloudTerm(engine); reconcileMissions(engine); // comandos de terminal em andamento viram "interrompido"
    if (process.env.TDC_ENV_BASE_DOMAIN) { engine.envBaseDomain = process.env.TDC_ENV_BASE_DOMAIN; createEnvProxy(engine, { base: process.env.TDC_ENV_BASE_DOMAIN }).listen(Number(process.env.TDC_ENV_PROXY_PORT ?? 8788), '127.0.0.1'); }
    if (process.env.TDC_COLLECTOR !== '0') startCollector(engine, { intervalMs: Number(process.env.TDC_COLLECTOR_MS ?? 30000) });
    const server = createServer({ engine, allowedOrigins: origins, https: process.env.TDC_HTTPS === '1', background: !flag('--no-inline-worker') });
    const bind = process.env.TDC_BIND ?? '127.0.0.1'; // em contêiner defina TDC_BIND=0.0.0.0 (a rede interna/Traefik isola); fora dele, mantenha loopback
    server.listen(port, bind, () => {
      console.log(`Sala de Trabalho (piloto privado) em http://${bind}:${port}`);
      console.log('Crie usuarios com: node src/cli.js user:add --id <id> --roles owner|member --projects PRJ-LOCAL');
    });
    return; // mantem o processo vivo
  } else {
    console.log('Comandos: demo | serve [--no-inline-worker] | worker | team:create | board <sessao> | approve <tarefa> | run | grant | user:add | org:add | tests:run | vault:key | backup [--keep N] | restore');
  }
}

main().then(() => { if (cmd !== 'serve' && cmd !== 'worker') process.exit(0); }).catch((e) => { console.error(`Erro: ${e.message}`); process.exit(1); });

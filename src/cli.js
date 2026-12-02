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
import { handlers } from './pipeline.js';
import { SimulatedProvider } from './provider.js';
import { SCRIPTS, SYNTHETIC_BRIEFING } from './simulated/scripts.js';
import { boardProjection } from './state.js';
import { createServer } from './server.js';
import { createUser, setLedger } from './identity.js';
import { createBackup, restoreBackup } from './backup.js';
import { totpAt } from './totp.js';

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

function boot() {
  const db = openDb(path.join(home, 'pilot.db'));
  setLedger(db, path.join(home, 'revocations.jsonl')); // ledger de revogacoes FORA do banco (sobrevive a restauracoes)
  const provider = new SimulatedProvider({ scripts: SCRIPTS });
  const engine = new Engine({ db, provider, handlers, workRoot: path.join(home, 'work'), skeletonDir: path.join(root, 'fixtures/target-skeleton'), harnessPath: path.join(root, 'scripts/acceptance-harness.mjs') });
  if (flag('--grant-pilot')) engine.grantPilot(OWNER, { orgId: OWNER.orgId, projects: ['PRJ-LOCAL'] }); // ato do operador local no terminal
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
  } else if (cmd === 'user:add') {
    const id = opt('--id'); const org = opt('--org', 'org-local'); const roles = opt('--roles', 'member').split(','); const projects = opt('--projects', 'PRJ-LOCAL').split(',');
    const password = crypto.randomBytes(12).toString('base64url');
    const u = createUser(db, { id, orgId: org, roles, projects, password, synthetic: flag('--synthetic') });
    console.log(`Usuario ${u.id} criado.\nSenha (exibida uma unica vez): ${password}\nSegredo TOTP (cadastre no autenticador; exibido uma unica vez): ${u.totpSecret}`);
  } else if (cmd === 'totp') {
    console.log(totpAt(args[1], Date.now())); // utilitario de teste local com segredos SINTETICOS
  } else if (cmd === 'backup') {
    const r = createBackup(db, { workRoot: path.join(home, 'work'), outDir: path.resolve(args[1] ?? path.join(home, 'backups', String(Date.now()))) });
    console.log(JSON.stringify(r, null, 1));
  } else if (cmd === 'restore') {
    const r = restoreBackup({ backupDir: path.resolve(args[1]), targetDir: path.resolve(args[2]), ledgerFile: path.join(home, 'revocations.jsonl') });
    console.log(JSON.stringify(r, null, 1));
  } else if (cmd === 'serve') {
    if (!flag('--grant-pilot')) return console.error('Recusado: passe --grant-pilot para autorizar os perfis candidatos neste piloto (dados sinteticos).');
    const port = Number(opt('--port', '8787'));
    const origins = (process.env.TDC_ALLOWED_ORIGINS ?? '').split(',').filter(Boolean);
    const server = createServer({ engine, allowedOrigins: origins, https: process.env.TDC_HTTPS === '1' });
    server.listen(port, '127.0.0.1', () => {
      console.log(`Sala de Trabalho (piloto privado) em http://127.0.0.1:${port}`);
      console.log('Crie usuarios com: node src/cli.js user:add --id <id> --roles owner|member --projects PRJ-LOCAL');
    });
    return; // mantem o processo vivo
  } else {
    console.log('Comandos: demo | serve | board <sessao> | approve <tarefa> | run   (use --grant-pilot)');
  }
}

main().then(() => { if (cmd !== 'serve') process.exit(0); }).catch((e) => { console.error(`Erro: ${e.message}`); process.exit(1); });

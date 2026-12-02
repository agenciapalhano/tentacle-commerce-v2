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

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const home = path.resolve(process.env.TDC_PILOT_HOME ?? '.tdc-pilot');
fs.mkdirSync(home, { recursive: true });

const OWNER = { id: 'human:operador-local', kind: 'human', orgId: 'org-local', roles: ['owner'], projects: '*' };
const MEMBER = { id: 'human:membro-local', kind: 'human', orgId: 'org-local', roles: ['member'], projects: ['PRJ-LOCAL'] };
const SYNTHETIC_OWNER = { ...OWNER, id: 'human:aprovador-sintetico (teste)', synthetic: true };

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (n) => args.includes(n);
const opt = (n, d) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : d; };

function boot() {
  const db = openDb(path.join(home, 'pilot.db'));
  const provider = new SimulatedProvider({ scripts: SCRIPTS });
  const engine = new Engine({ db, provider, handlers, workRoot: path.join(home, 'work'), skeletonDir: path.join(root, 'fixtures/target-skeleton'), harnessPath: path.join(root, 'scripts/acceptance-harness.mjs') });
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
  } else if (cmd === 'serve') {
    if (!flag('--grant-pilot')) return console.error('Recusado: passe --grant-pilot para autorizar os perfis candidatos neste piloto (dados sinteticos).');
    const tokens = new Map();
    const t1 = crypto.randomBytes(24).toString('hex'); const t2 = crypto.randomBytes(24).toString('hex');
    const syn = flag('--synthetic-principals'); // atores marcados como sinteticos de teste (nao sao o proprietario real)
    const mark = (p) => (syn ? { ...p, id: `${p.id} (teste sintetico)`, synthetic: true } : p);
    tokens.set(t1, mark(OWNER)); tokens.set(t2, mark(MEMBER));
    const port = Number(opt('--port', '8787'));
    const server = createServer({ engine, tokens });
    server.listen(port, '127.0.0.1', () => {
      console.log(`Sala de Trabalho (piloto privado) em http://127.0.0.1:${port}`);
      console.log(`Credencial do proprietario (aprova decisoes): ${t1}`);
      console.log(`Credencial de membro (cria sessoes):          ${t2}`);
    });
    return; // mantem o processo vivo
  } else {
    console.log('Comandos: demo | serve | board <sessao> | approve <tarefa> | run   (use --grant-pilot)');
  }
}

main().then(() => { if (cmd !== 'serve') process.exit(0); }).catch((e) => { console.error(`Erro: ${e.message}`); process.exit(1); });

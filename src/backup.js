// Backup verificavel e restauracao em ambiente ISOLADO.
// Garantias: (1) copia consistente do banco; (2) manifesto com SHA-256 de cada arquivo; (3) a restauracao
// verifica integridade, reaplica o ledger de revogacoes (que vive FORA do banco), encerra todas as
// sessoes (reautenticacao obrigatoria) e BLOQUEIA jobs ate reconciliacao humana (MFA).
import fs from 'node:fs';
import path from 'node:path';
import { openDb, sha256 } from './db.js';
import { applyLedger } from './identity.js';

function walk(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(abs, base)); else out.push(path.relative(base, abs));
  }
  return out.sort();
}

export function createBackup(db, { workRoot, outDir }) {
  const t0 = Date.now();
  fs.mkdirSync(outDir, { recursive: true });
  fs.rmSync(path.join(outDir, 'pilot.db'), { force: true });
  db.exec(`VACUUM INTO '${path.join(outDir, 'pilot.db').replace(/'/g, "''")}'`);
  if (fs.existsSync(workRoot)) fs.cpSync(workRoot, path.join(outDir, 'work'), { recursive: true });
  const files = walk(outDir).filter((f) => f !== 'manifest.json').map((f) => ({ path: f, sha256: sha256(fs.readFileSync(path.join(outDir, f))) }));
  const count = (sql) => db.prepare(sql).get().c;
  const manifest = {
    createdAtMs: t0, files,
    counts: { sessions: count('SELECT COUNT(*) c FROM sessions'), tasks: count('SELECT COUNT(*) c FROM tasks'), artifacts: count('SELECT COUNT(*) c FROM artifacts'), approvals: count('SELECT COUNT(*) c FROM approvals'), users: count('SELECT COUNT(*) c FROM users') },
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return { outDir, files: files.length, counts: manifest.counts, durationMs: Date.now() - t0 };
}

export function restoreBackup({ backupDir, targetDir, ledgerFile }) {
  const t0 = Date.now();
  const manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8'));
  for (const f of manifest.files) { // integridade ANTES de tocar o destino
    const got = sha256(fs.readFileSync(path.join(backupDir, f.path)));
    if (got !== f.sha256) throw Object.assign(new Error(`integridade: ${f.path}`), { code: 'BACKUP_CORRUPT' });
  }
  if (fs.existsSync(targetDir) && fs.readdirSync(targetDir).length) throw Object.assign(new Error('destino nao vazio'), { code: 'TARGET_NOT_EMPTY' });
  fs.mkdirSync(targetDir, { recursive: true });
  fs.cpSync(backupDir, targetDir, { recursive: true });
  fs.rmSync(path.join(targetDir, 'manifest.json'), { force: true });

  const db = openDb(path.join(targetDir, 'pilot.db'));
  const integrity = db.prepare('PRAGMA integrity_check').get().integrity_check;
  const fkViolations = db.prepare('PRAGMA foreign_key_check').all().length;
  if (integrity !== 'ok' || fkViolations) throw Object.assign(new Error('banco restaurado invalido'), { code: 'RESTORE_INVALID' });

  const ledgerApplied = ledgerFile ? applyLedger(db, ledgerFile) : 0;
  const now = Date.now();
  // credenciais: nenhuma sessao anterior continua valida (reautenticacao obrigatoria)
  const sessionsRevoked = db.prepare('UPDATE auth_sessions SET revoked_at=COALESCE(revoked_at,?), revoked_by=COALESCE(revoked_by,?)').run(now, 'restore').changes;
  db.prepare('UPDATE links SET revoked_at=COALESCE(revoked_at,?)').run(now);
  // jobs: nada reinicia sem reconciliacao
  const held = db.prepare("UPDATE tasks SET status='blocked', error_code='RESTORE_RECONCILIATION_REQUIRED', error_public='Restaurado de backup: aguarda reconciliacao pelo operador.', lease_until=NULL, updated_at=? WHERE status IN ('running','ready') AND kind!='gate'").run(new Date(now).toISOString()).changes;
  db.prepare("INSERT OR REPLACE INTO meta(k,v) VALUES ('restore_pending','1')").run();
  db.prepare("INSERT OR REPLACE INTO meta(k,v) VALUES ('restored_from_backup_ms',?)").run(String(manifest.createdAtMs));
  const counts = {
    sessions: db.prepare('SELECT COUNT(*) c FROM sessions').get().c, tasks: db.prepare('SELECT COUNT(*) c FROM tasks').get().c,
    artifacts: db.prepare('SELECT COUNT(*) c FROM artifacts').get().c, approvals: db.prepare('SELECT COUNT(*) c FROM approvals').get().c, users: db.prepare('SELECT COUNT(*) c FROM users').get().c,
  };
  db.close();
  return { targetDir, integrity, fkViolations, counts, expectedCounts: manifest.counts, ledgerApplied, sessionsRevoked, jobsHeld: held, rpoMs: now - manifest.createdAtMs, rtoMs: Date.now() - t0 };
}

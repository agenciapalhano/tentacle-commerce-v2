// Backup verificavel e restauracao em ambiente ISOLADO.
// Garantias: (1) copia consistente do banco; (2) manifesto com SHA-256 de cada arquivo; (3) a restauracao
// verifica integridade, reaplica o ledger de revogacoes (que vive FORA do banco), encerra todas as
// sessoes (reautenticacao obrigatoria) e BLOQUEIA jobs ate reconciliacao humana (MFA).
import fs from 'node:fs';
import path from 'node:path';
import { openDb, sha256 } from './db.js';
import { applyLedger } from './identity.js';
import {listBackupFiles,verifyBackupManifest,assertSeparatePaths} from './backup-contract.js';

export function createBackup(db, { workRoot, outDir }) {
  const t0 = Date.now();
  assertSeparatePaths(workRoot,outDir);
  if(fs.existsSync(outDir)&&(fs.lstatSync(outDir).isSymbolicLink()||fs.readdirSync(outDir).length))throw Object.assign(new Error('destino nao vazio'),{code:'TARGET_NOT_EMPTY'});
  if(fs.existsSync(workRoot))listBackupFiles(workRoot);
  fs.mkdirSync(outDir,{recursive:true,mode:0o700});fs.chmodSync(outDir,0o700);
  db.exec(`VACUUM INTO '${path.join(outDir, 'pilot.db').replace(/'/g, "''")}'`);
  if (fs.existsSync(workRoot)) fs.cpSync(workRoot, path.join(outDir, 'work'), { recursive: true });
  const files = listBackupFiles(outDir).filter((f) => f !== 'manifest.json').map((f) => ({ path: f, sha256: sha256(fs.readFileSync(path.join(outDir, f))) }));
  const count = (sql) => db.prepare(sql).get().c;
  const manifest = {
    createdAtMs: t0, files,
    counts: { sessions: count('SELECT COUNT(*) c FROM sessions'), tasks: count('SELECT COUNT(*) c FROM tasks'), artifacts: count('SELECT COUNT(*) c FROM artifacts'), approvals: count('SELECT COUNT(*) c FROM approvals'), users: count('SELECT COUNT(*) c FROM users') },
  };
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2),{mode:0o600});
  verifyBackupManifest(outDir,manifest);
  return { outDir, files: files.length, counts: manifest.counts, durationMs: Date.now() - t0 };
}

export function restoreBackup({ backupDir, targetDir, ledgerFile }) {
  const t0 = Date.now();
  assertSeparatePaths(backupDir,targetDir);
  listBackupFiles(backupDir);
  const manifest=JSON.parse(fs.readFileSync(path.join(backupDir,'manifest.json'),'utf8'));
  const files=verifyBackupManifest(backupDir,manifest);
  if(fs.existsSync(targetDir)&&(fs.lstatSync(targetDir).isSymbolicLink()||fs.readdirSync(targetDir).length))throw Object.assign(new Error('destino nao vazio'),{code:'TARGET_NOT_EMPTY'});
  fs.mkdirSync(path.dirname(path.resolve(targetDir)),{recursive:true});
  const stage=fs.mkdtempSync(path.join(path.dirname(path.resolve(targetDir)),'.commerce-restore-'));
  let db;
  try{
   for(const name of files){const dest=path.join(stage,name);fs.mkdirSync(path.dirname(dest),{recursive:true,mode:0o700});fs.copyFileSync(path.join(backupDir,name),dest,fs.constants.COPYFILE_EXCL);fs.chmodSync(dest,0o600);}
   verifyBackupManifest(stage,manifest);
   db=openDb(path.join(stage,'pilot.db'));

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
  db.close();db=null;
  if(fs.existsSync(targetDir))fs.rmdirSync(targetDir); // somente diretório vazio
  fs.renameSync(stage,targetDir);
  return { targetDir, integrity, fkViolations, counts, expectedCounts: manifest.counts, ledgerApplied, sessionsRevoked, jobsHeld: held, rpoMs: now - manifest.createdAtMs, rtoMs: Date.now() - t0 };
  }finally{if(db)db.close();if(fs.existsSync(stage))fs.rmSync(stage,{recursive:true,force:true});}
}

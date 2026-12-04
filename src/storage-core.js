// Q34 - medicao efetiva de armazenamento por loja e aplicacao da cota oficial (500 MB / 3 / 10 / 25 / 50 / 100 GB). Mede, em bytes, o que a plataforma realmente guarda da loja:
// arquivos enviados (store_assets), arquivos de codigo versionados (code_files) e versoes do tema (theme_versions). Ao atingir o limite BLOQUEIA UPLOAD/GRAVACAO DE CONTEUDO, nunca vendas.
// Backups ficam em area separada e NAO consomem a cota da loja.
import { limitOf } from './entitlements.js';
import { audit } from './audit.js';
export const MB = 1024 * 1024;
export function storageBreakdown(db, storeId) {
  const n = (sql) => db.prepare(sql).get(storeId).n;
  const assets = n('SELECT COALESCE(SUM(size),0) n FROM store_assets WHERE store_id=?'); const code = n('SELECT COALESCE(SUM(LENGTH(CAST(content AS BLOB))),0) n FROM code_files WHERE store_id=?'); const themes = n('SELECT COALESCE(SUM(LENGTH(CAST(data AS BLOB))),0) n FROM theme_versions WHERE store_id=?');
  return { assetsBytes: assets, codeBytes: code, themeBytes: themes, totalBytes: assets + code + themes };
}
export const storageUsedBytes = (db, storeId) => storageBreakdown(db, storeId).totalBytes;
export function storageReport(db, store) { const b = storageBreakdown(db, store.id); const lim = limitOf(store, 'storageMb'); const unlimited = lim === Infinity; const limBytes = unlimited ? null : lim * MB; const pct = unlimited ? 0 : Math.min(100, Math.floor((b.totalBytes / limBytes) * 100));
  return { ...b, usedMb: Math.round((b.totalBytes / MB) * 1000) / 1000, limitMb: unlimited ? 'ilimitado' : lim, percent: pct, level: unlimited ? null : [100, 95, 85, 70].find((l) => pct >= l) ?? null, blocksUploads: !unlimited && b.totalBytes >= limBytes, salesBlocked: false, backupCountedInQuota: false }; }
export function assertStorageRoom(engine, principal, store, addBytes) {
  const lim = limitOf(store, 'storageMb'); if (lim === Infinity) return; const used = storageUsedBytes(engine.db, store.id);
  if (used + addBytes > lim * MB) { audit(engine.db, { actor: principal.id, orgId: store.org_id, action: 'storage.quota', resource: store.id, decision: 'deny', reason: 'QUOTA_EXCEEDED', now: engine.now() }); throw Object.assign(new Error('QUOTA_EXCEEDED'), { code: 'QUOTA_EXCEEDED', detail: { quota: 'storageMb', limitMb: lim, usedBytes: used, requestedBytes: addBytes, note: 'o limite bloqueia envio de arquivos e conteudo; vendas e pedidos nao sao bloqueados' } }); }
}

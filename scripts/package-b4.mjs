// Gera o pacote consolidado de implantacao privada (Bloco 4, item 08). NAO implanta nada, NAO acessa rede, NAO inclui segredos.
// Saida: dist/tdc-private-deploy-<commit>/ + .tar.gz + .sha256 do tarball. Conteudo: codigo-fonte completo (arquivos versionados),
// deploy/, scripts, docs, esquema SQL real, manuais, plano de rollback, roteiro de homologacao e MANIFEST.sha256 de cada arquivo.
// Uso: node scripts/package-b4.mjs
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { scanText } from './scan-secrets.mjs';
import { openDb } from '../src/db.js';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const commit = git('rev-parse', '--short=12', 'HEAD'); const name = `tdc-private-deploy-${commit}`; const outRoot = path.join(root, 'dist'); const dir = path.join(outRoot, name);
fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// 1. codigo-fonte: somente arquivos versionados (nunca .env reais, .db, node_modules)
const files = git('ls-files', '-z').split('\0').filter(Boolean).filter((f) => !/^evidencias\//.test(f) && !/^deploy\/env\/[^/]+\.env$/.test(f) && !/\.(db|db-wal|db-shm|pem|key)$/.test(f));
for (const f of files) { const d = path.join(dir, f); fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(path.join(root, f), d); }
// 2. manuais e roteiro de homologacao na raiz do pacote
for (const f of fs.readdirSync(path.join(root, 'deploy/package'))) fs.copyFileSync(path.join(root, 'deploy/package', f), path.join(dir, f));
fs.chmodSync(path.join(dir, 'homologar.sh'), 0o755);
// 3. esquema SQL real de um banco novo desta versao
const db = openDb(':memory:'); const ddl = db.prepare("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY type DESC, name").all();
fs.mkdirSync(path.join(dir, 'migrations'), { recursive: true });
fs.writeFileSync(path.join(dir, 'migrations/schema-snapshot.sql'), `-- DDL de um banco novo (commit ${commit}); aplicado de forma idempotente por src/db.js e src/schema3.js\n${ddl.map((r) => `${r.sql};`).join('\n')}\n`);
// 4. varredura de segredos sobre o que vai no pacote
const hits = []; for (const f of fs.readdirSync(dir, { recursive: true })) { const p = path.join(dir, f); if (fs.statSync(p).isFile() && /\.(js|mjs|json|md|sh|sql|yml|yaml|html|css|txt|example)$/.test(f) && !/^test[\\/]/.test(f)) { const r = scanText(fs.readFileSync(p, 'utf8'), f); if (r?.length) hits.push({ f, r: r.length }); } }
if (hits.length) { console.error('SEGREDO POSSIVEL NO PACOTE', hits); process.exit(1); }
// 5. manifesto SHA-256 de todos os arquivos
const all = fs.readdirSync(dir, { recursive: true }).filter((f) => fs.statSync(path.join(dir, f)).isFile() && f !== 'MANIFEST.sha256').sort();
fs.writeFileSync(path.join(dir, 'MANIFEST.sha256'), `${all.map((f) => `${sha(fs.readFileSync(path.join(dir, f)))}  ${f}`).join('\n')}\n`);
// 6. tarball + hash
const tgz = path.join(outRoot, `${name}.tar.gz`); execFileSync('tar', ['--sort=name', '--mtime=@0', '--owner=0', '--group=0', '-czf', tgz, '-C', outRoot, name]);
const h = sha(fs.readFileSync(tgz)); fs.writeFileSync(`${tgz}.sha256`, `${h}  ${path.basename(tgz)}\n`);
// 7. verificacao efetiva: extrai em diretorio novo e confere o manifesto
const chk = fs.mkdtempSync(path.join(outRoot, 'verify-')); execFileSync('tar', ['-xzf', tgz, '-C', chk]); const r = execFileSync('sha256sum', ['-c', 'MANIFEST.sha256', '--quiet'], { cwd: path.join(chk, name), encoding: 'utf8' }); fs.rmSync(chk, { recursive: true, force: true });
console.log(JSON.stringify({ pacote: path.relative(root, tgz), commit, arquivos: all.length, tarballSha256: h, bytes: fs.statSync(tgz).size, tabelasEIndices: ddl.length, verificacaoDoManifesto: r === '' ? 'OK (todos os arquivos conferem após extrair)' : r }, null, 1));

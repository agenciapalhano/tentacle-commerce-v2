// Divide as capturas em pacotes <=5MB (arquivos originais intactos, hashes no manifesto) e gera lista para upload individual.
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto'; import { spawnSync } from 'node:child_process';
const SCR = process.argv[2]; const dir = 'docs/evidencias'; const SHORT = process.argv[3] || '535c9a8';
const files = fs.readdirSync(dir).sort(); const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const info = files.map((f) => ({ f, bytes: fs.statSync(path.join(dir, f)).size, sha256: sha(fs.readFileSync(path.join(dir, f))) }));
const LIM = 4.6 * 1024 * 1024; const parts = [[]]; let cur = 0;
for (const x of [...info].sort((a, b) => b.bytes - a.bytes)) { if (cur + x.bytes > LIM) { parts.push([]); cur = 0; } parts[parts.length - 1].push(x); cur += x.bytes; }
const out = [];
parts.forEach((p, i) => {
  const name = `TDC-evidencias-capturas-${SHORT}-parte${i + 1}de${parts.length}.zip`; const man = path.join(SCR, `MANIFEST-parte${i + 1}.json`);
  fs.writeFileSync(man, JSON.stringify({ pacote: name, parte: i + 1, de: parts.length, origem: 'docs/evidencias (Git privado)', commit_base: SHORT, arquivos: p }, null, 1));
  const z = path.join(SCR, name); fs.rmSync(z, { force: true });
  spawnSync('zip', ['-q', '-j', '-0', z, ...p.map((x) => path.join(dir, x.f)), man]);
  const b = fs.readFileSync(z); out.push({ name, path: z, bytes: b.length, sha256: sha(b), arquivos: p.map((x) => x.f) });
});
fs.writeFileSync('docs/oficial/evidence-parts.json', JSON.stringify({ individuais: info, pacotes: out.map(({ path, ...r }) => r) }, null, 1));
fs.writeFileSync(path.join(SCR, 'evidence-parts-paths.json'), JSON.stringify(out, null, 1));
console.log(out.map((o) => `${o.name} ${o.bytes} ${o.sha256.slice(0, 12)} files=${o.arquivos.length}`).join('\n'));

// Detector local de indicios de segredo (arvore de trabalho + TODO o historico git acessivel).
// NUNCA imprime o valor: so arquivo, linha, tipo e commit. Saida 1 se houver indicio.
// Cobertura: padroes abaixo (chaves comuns, chave privada, tokens longos atribuidos a nomes sensiveis).
// Limite: nao substitui ferramentas dedicadas (gitleaks/trufflehog) nem cobre segredos sem padrao conhecido.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export const PATTERNS = [
  ['chave AWS', /AKIA[0-9A-Z]{16}/],
  ['chave privada', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['token GitHub', /gh[pousr]_[A-Za-z0-9]{30,}/],
  ['chave API estilo sk-', /\bsk-[A-Za-z0-9_-]{24,}/],
  ['token Slack', /xox[baprs]-[A-Za-z0-9-]{10,}/],
  ['segredo atribuido', /(?:secret|password|passwd|api[_-]?key|token)\s*[:=]\s*['"][A-Za-z0-9+/_\-]{20,}['"]/i],
];

export function scanText(text) {
  const hits = [];
  text.split('\n').forEach((line, i) => { for (const [type, re] of PATTERNS) if (re.test(line)) hits.push({ line: i + 1, type }); });
  return hits;
}

export function scanTree(root) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (['.git', 'node_modules', '.tdc-pilot', 'dist'].includes(e.name)) continue;
      const abs = path.join(d, e.name);
      if (e.isDirectory()) walk(abs);
      else if (fs.statSync(abs).size < 2_000_000) {
        const buf = fs.readFileSync(abs);
        if (buf.includes(0)) continue; // binario
        for (const h of scanText(buf.toString('utf8'))) out.push({ where: path.relative(root, abs), ...h });
      }
    }
  };
  walk(root);
  return out;
}

// Falsos positivos revisados no historico (valores SINTETICOS de fixture de teste ja versionados; reescrever o historico publicado seria pior que o risco).
// Cada entrada e commit:arquivo exatos; a arvore atual NAO tem excecao e novos commits sao varridos normalmente.
const REVIEWED_HISTORY_FALSE_POSITIVES = new Set(['9504f712:test/integ2.test.js']);
export function scanHistory(root) {
  const out = []; let commits = 0;
  const revs = spawnSync('git', ['rev-list', '--all'], { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
  for (const rev of revs) {
    commits += 1;
    const files = spawnSync('git', ['ls-tree', '-r', '--name-only', rev], { cwd: root, encoding: 'utf8' }).stdout.split('\n').filter(Boolean);
    for (const f of files) {
      const r = spawnSync('git', ['show', `${rev}:${f}`], { cwd: root, encoding: 'buffer', maxBuffer: 20_000_000 });
      if (r.stdout.includes(0)) continue;
      for (const h of scanText(r.stdout.toString('utf8'))) { const where = `${rev.slice(0, 8)}:${f}`; if (!REVIEWED_HISTORY_FALSE_POSITIVES.has(where)) out.push({ where, ...h }); }
    }
  }
  return { findings: out, commits };
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  const root = path.resolve(process.argv[2] ?? '.');
  const tree = scanTree(root);
  const hist = fs.existsSync(path.join(root, '.git')) ? scanHistory(root) : { findings: [], commits: 0 };
  const all = [...tree.map((f) => ({ scope: 'arvore', ...f })), ...hist.findings.map((f) => ({ scope: 'historico', ...f }))];
  console.log(JSON.stringify({ padroes: PATTERNS.length, commitsVerificados: hist.commits, indicios: all.length, detalhes: all }, null, 2));
  process.exit(all.length ? 1 : 0);
}

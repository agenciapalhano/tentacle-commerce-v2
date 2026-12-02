// Checagens ESTATICAS e regras deterministicas da revisao. O veredito do modelo nunca prevalece
// sobre estas evidencias.
import fs from 'node:fs';
import path from 'node:path';

const FORBIDDEN = [
  [/from\s+['"]node:(net|http|https|http2|child_process|dgram|dns|tls|worker_threads|vm|cluster)['"]/, 'importa modulo de rede/processo/vm'],
  [/\brequire\s*\(/, 'usa require()'],
  [/\beval\s*\(/, 'usa eval()'],
  [/new\s+Function\s*\(/, 'usa new Function()'],
  [/\bprocess\.env\b/, 'le variaveis de ambiente (possivel segredo)'],
  [/\bfetch\s*\(/, 'usa fetch() (rede)'],
  [/\bchild_process\b/, 'referencia child_process'],
];

export function staticChecks(root) {
  const checks = [];
  for (const dir of ['src', 'test']) {
    const abs = path.join(root, dir);
    if (!fs.existsSync(abs)) continue;
    for (const f of fs.readdirSync(abs).filter((x) => x.endsWith('.js')).sort()) {
      const code = fs.readFileSync(path.join(abs, f), 'utf8');
      for (const [re, text] of FORBIDDEN) {
        checks.push({ id: `static:${dir}/${f}:${re.source.slice(0, 18)}`, file: `${dir}/${f}`, pass: !re.test(code), text: `${dir}/${f} ${text}` });
      }
    }
  }
  return checks;
}

// Resultado por criterio, derivado SOMENTE dos testes executados (nomes "AC-n: ...").
export function criteriaFromTests(criteria, tests) {
  return criteria.map((c) => {
    const t = tests.filter((x) => x.name.startsWith(`${c.id}:`));
    if (!t.length) return { criterion_id: c.id, result: 'not_verified', evidence: 'nenhum teste referencia este criterio' };
    const bad = t.find((x) => !x.pass);
    return bad
      ? { criterion_id: c.id, result: 'fail', evidence: `teste "${bad.name}" falhou` }
      : { criterion_id: c.id, result: 'pass', evidence: `teste "${t[0].name}" passou` };
  });
}

// Rastreabilidade complementar NAV-01..29 e KRA-01..10 (nao altera a matriz de 163). Uso: node scripts/traceability-nav-kra.mjs
import fs from 'node:fs';
const D = 'docs/commerce-v01/matriz'; const j = JSON.parse(fs.readFileSync(`${D}/complementar-nav-kra.json`, 'utf8'));
const NOME = { EV: 'EXISTENTE-VERIFICADO', PA: 'PARCIAL', AU: 'AUSENTE', BL: 'BLOQUEADO', IN: 'IMPLEMENTADO-NÃO-HOMOLOGADO' };
const tags = new Set(); for (const f of fs.readdirSync('test').filter((x) => x.endsWith('.test.js'))) for (const m of fs.readFileSync(`test/${f}`, 'utf8').matchAll(/test\('\[([A-Z]+-\d+)\]/g)) tags.add(m[1]);
const ids = new Set(JSON.parse(fs.readFileSync(`${D}/MATRIZ-RASTREABILIDADE.json`, 'utf8')).itens?.map((x) => x.id) ?? []);
const err = []; const seen = new Set();
for (const [id, , s, t, refs] of j.itens) { if (seen.has(id)) err.push(`duplicado ${id}`); seen.add(id); if (!NOME[s]) err.push(`status ${id}`); for (const x of t ? t.split(',') : []) if (!tags.has(x)) err.push(`teste inexistente ${id}:${x}`); if (ids.size) for (const r of refs ? refs.split(',') : []) if (!ids.has(r)) err.push(`ref inexistente ${id}:${r}`); }
if (j.itens.length !== 39) err.push(`esperado 39, achei ${j.itens.length}`);
if (err.length) { console.error(err.join('\n')); process.exit(1); }
const md = ['# Rastreabilidade complementar — NAV-01..29 e KRA-01..10', '', j.nota, '', '| ID | Item | Status | Testes | Refs na matriz de 163 | Observação |', '|---|---|---|---|---|---|', ...j.itens.map(([id, n, s, t, r, o]) => `| ${id} | ${n} | ${NOME[s]} | ${t || '—'} | ${r || '—'} | ${o} |`), ''].join('\n');
fs.writeFileSync(`${D}/RASTREABILIDADE-COMPLEMENTAR.md`, md); console.log('complementar ok: 39 itens');

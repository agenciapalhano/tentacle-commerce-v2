// Matriz integral de rastreabilidade (R01): 50 Q + 35 NUV + 17 ADM + 61 artigos.
// Uso: node scripts/traceability.mjs [--check]   (--check apenas valida, nao grava)
import fs from 'node:fs';
import path from 'node:path';
const DIR = 'docs/commerce-v01/matriz';
const NOME = { EV: 'EXISTENTE-VERIFICADO', PA: 'PARCIAL', AU: 'AUSENTE', BL: 'BLOQUEADO', IN: 'IMPLEMENTADO-NÃO-HOMOLOGADO', HP: 'HOMOLOGADO-PRIVADO' };
const fonte = JSON.parse(fs.readFileSync(path.join(DIR, 'requisitos-fonte.json'), 'utf8'));
const testes = new Set();
for (const f of fs.readdirSync('test').filter(x => x.endsWith('.test.js')))
  for (const m of fs.readFileSync(path.join('test', f), 'utf8').matchAll(/test\('\[([A-Z]+-\d+)\]/g)) testes.add(m[1]);
const st = new Map();
for (const l of fs.readFileSync(path.join(DIR, 'status.txt'), 'utf8').split(/\r?\n/)) {
  if (!l || l.startsWith('#')) continue;
  const [id, s, t, nota] = l.split('|');
  if (st.has(id)) throw new Error('duplicado: ' + id);
  st.set(id, { s, t: t ? t.split(',') : [], nota: nota || '' });
}
const itens = [
  ...fonte.Q.map(x => ({ ...x, grupo: 'Q', titulo: x.criterio })),
  ...fonte.NUV.map(x => ({ ...x, grupo: 'NUV' })),
  ...fonte.ADM.map(x => ({ ...x, grupo: 'ADM' })),
  ...fonte.ART.map(x => ({ ...x, grupo: 'ARTIGO' })),
];
const erros = [];
if (itens.length !== 163) erros.push(`esperado 163 itens, achei ${itens.length}`);
const linhas = itens.map(i => {
  const e = st.get(i.id);
  if (!e) { erros.push('sem status: ' + i.id); return null; }
  if (!NOME[e.s]) erros.push(`status invalido ${i.id}: ${e.s}`);
  for (const t of e.t) if (!testes.has(t)) erros.push(`teste inexistente ${i.id}: ${t}`);
  if (['EV', 'IN', 'HP'].includes(e.s) && !e.t.length) erros.push(`${i.id}: ${NOME[e.s]} exige teste`);
  if (e.s === 'HP') erros.push(`${i.id}: HOMOLOGADO-PRIVADO nao concedido nesta fase`);
  return { id: i.id, grupo: i.grupo, titulo: i.titulo, status: NOME[e.s], testes: e.t, nota: e.nota };
}).filter(Boolean);
for (const id of st.keys()) if (!itens.find(i => i.id === id)) erros.push('status orfao: ' + id);
if (erros.length) { console.error(erros.join('\n')); process.exit(1); }
const cont = {};
for (const l of linhas) { cont[l.grupo] ??= {}; cont[l.grupo][l.status] = (cont[l.grupo][l.status] || 0) + 1; }
console.log('matriz ok:', linhas.length, 'itens', JSON.stringify(cont));
if (process.argv.includes('--check')) process.exit(0);
fs.writeFileSync(path.join(DIR, 'MATRIZ-RASTREABILIDADE.json'), JSON.stringify({ total: linhas.length, contagem: cont, itens: linhas }, null, 1));
let md = '# Matriz de rastreabilidade — Tentacle Full Commerce V01\n\nGerada por `scripts/traceability.mjs` a partir de `requisitos-fonte.json` e `status.txt`. Nenhum item está HOMOLOGADO-PRIVADO; Q50 permanece NO-GO comercial.\n\n## Resumo\n\n| Grupo | ' + Object.values(NOME).join(' | ') + ' |\n|---|' + '---|'.repeat(6) + '\n';
for (const g of Object.keys(cont)) md += `| ${g} | ` + Object.values(NOME).map(n => cont[g][n] || 0).join(' | ') + ' |\n';
for (const g of Object.keys(cont)) {
  md += `\n## ${g}\n\n| ID | Requisito | Status | Testes | Observação |\n|---|---|---|---|---|\n`;
  for (const l of linhas.filter(x => x.grupo === g)) md += `| ${l.id} | ${l.titulo.replace(/\|/g, '/').slice(0, 110)} | ${l.status} | ${l.testes.join(', ') || '—'} | ${l.nota} |\n`;
}
fs.writeFileSync(path.join(DIR, 'MATRIZ-RASTREABILIDADE.md'), md);

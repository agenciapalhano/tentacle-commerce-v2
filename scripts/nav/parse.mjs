// Converte o ANEXO R01 (404 entradas) e o DET R02 (832 controles) em backlog/nav-canonical.json
import fs from 'node:fs';
const A = fs.readFileSync('scripts/nav/anexo.txt', 'utf8').replace(/^﻿/, '').split(/\r?\n/);
const D = fs.readFileSync('scripts/nav/det.txt', 'utf8').replace(/^﻿/, '').split(/\r?\n/);
const caps = {}; const entries = []; let fam = '', cap = null;
const field = (s, a, b) => { const i = s.indexOf(a); if (i < 0) return ''; const j = b ? s.indexOf(b, i + a.length) : -1; return s.slice(i + a.length, j < 0 ? undefined : j).trim().replace(/\.$/, ''); };
for (const l of A) {
  let m;
  if ((m = /^(F\d\d) — (.+)$/.exec(l))) { fam = m[1]; continue; }
  if ((m = /^(TDC-CAP-\d\d-\d\d) — (.+)$/.exec(l))) { cap = m[1]; caps[cap] = { id: cap, name: m[2], family: fam, host: '', entries: [] }; continue; }
  if (cap && l.startsWith('Entrada/hospedagem:')) { caps[cap].host = field(l, 'Entrada/hospedagem:', 'Proveni'); continue; }
  if ((m = /^(NAV-\d\d-\d\d-\d\d) \| Clique: (.*)$/.exec(l))) {
    const rest = m[2]; const label = rest.slice(0, rest.indexOf('. Origem:'));
    const e = { navId: m[1], cap, label, origem: field(rest, 'Origem:', '. Ação:'), acao: field(rest, 'Ação:', '. Destino/entrega:'), destino: field(rest, 'Destino/entrega:', '. Estado reportado'), estadoHeuristico: field(rest, 'Estado reportado (não verificado):', '. Caminho atual'), caminhoAtual: field(rest, 'Caminho atual informado:', '. Aceite:') };
    entries.push(e); caps[cap].entries.push(e.navId);
  }
}
const controls = [];
for (const l of D) {
  const m = /^(NAV-\d\d-\d\d-\d\d-\d\d) \| (.+?) → (.+?)\. Efeito: (.*?)\. Retorno: (.*?)\. Aceite:/.exec(l);
  if (m) controls.push({ id: m[1], parent: m[1].slice(0, 12), label: m[2], destino: m[3], efeito: m[4], retorno: m[5] });
}
const out = { fonte: { anexo: 'TDC-NAV-ANEXO R01', det: 'TDC-NAV-DET R02', master: 'TDC-NAV-MASTER R01' }, caps: Object.values(caps), entries, controls };
fs.writeFileSync('backlog/nav-canonical.json', JSON.stringify(out, null, 1));
console.log('caps', out.caps.length, 'entries', entries.length, 'controls', controls.length, 'parents sem controle', entries.filter((e) => !controls.some((c) => c.parent === e.navId)).length);

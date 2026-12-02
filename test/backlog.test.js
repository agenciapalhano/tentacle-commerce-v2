import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CAPABILITIES } from '../scripts/backlog.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('[BKL-01] backlog: 94 capacidades unicas do mapa, por familia, com estado valido', () => {
  assert.equal(CAPABILITIES.length, 94);
  assert.equal(new Set(CAPABILITIES.map((c) => c.id)).size, 94);
  const fam = Object.fromEntries(Object.entries(CAPABILITIES.reduce((a, c) => ({ ...a, [c.family]: (a[c.family] ?? 0) + 1 }), {})));
  assert.deepEqual(fam, { Core: 9, Desenvolvimento: 13, Profissionais: 8, 'Integrações': 9, Infraestrutura: 12, 'Custódia e conhecimento': 7, 'Gestão e qualidade': 8, 'Criação': 15, 'Sites e comércio': 6, Marketing: 7 });
  for (const c of CAPABILITIES) { assert.match(c.id, /^TDC-CAP-\d\d-\d\d$/); assert.ok(['funcional', 'parcial', 'ausente', 'nao_verificado'].includes(c.as_is)); assert.ok(['P1', 'P2', 'P3'].includes(c.priority)); }
});

test('[BKL-02] honestidade do backlog: "parcial" so com arquivo real como evidencia; nada "funcional" sem homologacao; JSON versionado confere', () => {
  for (const c of CAPABILITIES.filter((x) => x.as_is === 'parcial')) assert.ok(c.evidence && fs.existsSync(path.join(root, c.evidence)), `${c.id} cita ${c.evidence}`);
  for (const c of CAPABILITIES.filter((x) => x.as_is === 'ausente')) assert.equal(c.evidence, '', `${c.id} ausente nao cita evidencia`);
  assert.equal(CAPABILITIES.filter((c) => c.as_is === 'funcional').length, 0, 'nenhuma capacidade foi homologada com modelo real e em servidor');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'backlog/capabilities.json'), 'utf8')), CAPABILITIES, 'backlog/capabilities.json esta atualizado (rode node scripts/backlog.mjs)');
  const p1 = CAPABILITIES.filter((c) => c.priority === 'P1');
  assert.ok(p1.length > 10 && p1.every((c) => c.next_increment), 'todo item P1 tem proximo incremento definido');
});

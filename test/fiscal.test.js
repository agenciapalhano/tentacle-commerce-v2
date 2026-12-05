// Q40 Central Fiscal - cadastro, NCM, NF-e/NFC-e simuladas, XML/DANFE, cancelamento, CC-e, devolucao, lote, multiestabelecimento, contabil. Tags FIS-xx.
import test from 'node:test';
import assert from 'node:assert/strict';
import { xsetup, CNPJ, CPF } from './xworld.js';
import { validCnpj, validCpf, accessKey } from '../src/mod/fiscal.js';

test('[FIS-01] validacao de CNPJ/CPF e chave de acesso de 44 digitos com DV modulo 11', () => {
  assert.ok(validCnpj(CNPJ)); assert.ok(!validCnpj('11222333000180')); assert.ok(!validCnpj('11111111111111')); assert.ok(validCpf(CPF)); assert.ok(!validCpf('52998224726'));
  const k = accessKey({ uf: 'SP', at: new Date('2026-12-04T10:00:00Z'), cnpj: CNPJ, model: 55, series: 1, number: 7, id: 'x1' }); assert.equal(k.length, 44); assert.ok(k.startsWith('352612' + CNPJ + '55001000000007'));
  assert.equal(k, accessKey({ uf: 'SP', at: new Date('2026-12-04T10:00:00Z'), cnpj: CNPJ, model: 55, series: 1, number: 7, id: 'x1' }), 'deterministica');
});
test('[FIS-02] progressao por plano: Free so cadastro; Essential NF-e; Plus NFC-e/cancelamento/CC-e; Business regras/devolucao/lote/contabil; Corporate multi; Enterprise ERP', async () => {
  const w = await xsetup('free'); const { C, T, mk, paid } = w;
  const est = { cnpj: CNPJ, legalName: 'Empresa X Ltda', ie: '123', regime: 'simples', uf: 'SP' };
  assert.equal((await C('POST', 'fiscal/establishments', est)).status, 201); assert.equal((await C('PUT', 'fiscal/products/P1-A', { ncm: '61091000', origin: 0 })).status, 200);
  assert.equal((await C('GET', 'fiscal/products/export.csv')).status, 200); const o = paid(); assert.equal((await C('POST', 'fiscal/docs', { orderId: o })).status, 403, 'Free sem NF-e');
  const ess = await mk('E', 'essential'); await C('POST', 'fiscal/establishments', est, T, ess); await C('PUT', 'fiscal/products/P1-A', { ncm: '61091000' }, T, ess).catch(() => {});
  assert.equal((await C('GET', 'fiscal/rules', undefined, T, ess)).status, 403, 'regras so Business'); assert.equal((await C('POST', 'fiscal/establishments', { ...est, cnpj: '45723174000110' }, T, ess)).status, 403, 'multiestab so Corporate');
  const plus = await mk('P', 'plus'); const biz = await mk('B', 'business'); const corp = await mk('C', 'corporate'); const ent = await mk('N', 'enterprise');
  assert.equal((await C('PUT', 'fiscal/settings', { autoIssue: true }, T, plus)).status, 200); assert.equal((await C('POST', 'fiscal/batch', { orderIds: ['x'] }, T, plus)).status, 403);
  assert.equal((await C('GET', 'fiscal/accounting/export.csv', undefined, T, biz)).status, 200); assert.equal((await C('GET', 'fiscal/erp/docs', undefined, T, corp)).status, 403); assert.equal((await C('GET', 'fiscal/erp/docs', undefined, T, ent)).status, 200);
  assert.equal((await C('POST', 'fiscal/establishments', est, T, corp)).status, 201); assert.equal((await C('POST', 'fiscal/establishments', { ...est, cnpj: '45723174000110' }, T, corp)).status, 201, 'Corporate: multiestabelecimento');
});
test('[FIS-03] emissao simulada: exige NCM, aplica regra, numeracao sequencial, XML/DANFE sem valor fiscal, idempotente por pedido, transmissao real 423', async () => {
  const w = await xsetup('business', 2); const { C, T, sid, paid } = w; const J = w.J;
  assert.equal((await C('POST', 'fiscal/docs', { orderId: paid() })).status, 422, 'sem estabelecimento');
  await C('POST', 'fiscal/establishments', { cnpj: CNPJ, legalName: 'Empresa X', ie: '1', regime: 'presumido', uf: 'SP' });
  const o = paid('P1-A', 2, 5000); let r = await C('POST', 'fiscal/docs', { orderId: o }); assert.equal(r.status, 422); assert.deepEqual(r.json.error.detail.missing, ['P1-A'], 'NCM ausente');
  await C('PUT', 'fiscal/products/P1-A', { ncm: '61091000', cfop: '5102' }); await C('POST', 'fiscal/rules', { name: 'Camisetas SP', ncmPrefix: '6109', icmsBps: 1800, pisBps: 165, cofinsBps: 760 });
  r = await C('POST', 'fiscal/docs', { orderId: o, recipient: { name: 'Cliente', doc: CPF, uf: 'SP' } }); assert.equal(r.status, 201, JSON.stringify(r.json)); const d = r.json; assert.equal(d.number, 1); assert.equal(d.status, 'simulada'); assert.equal(d.legalValue, false); assert.equal(d.accessKey.length, 44);
  const full = J(await C('GET', `fiscal/docs/${d.id}`)); assert.equal(full.taxes.icms, 1800, '18% de 10000'); assert.equal(full.taxes.pis, 165 + 0 && 165); assert.equal(full.taxes.cofins, 760);
  const xml = await C('GET', `fiscal/docs/${d.id}/xml`); assert.equal(xml.status, 200); assert.match(xml.text ?? JSON.stringify(xml.json), /DOCUMENTO SIMULADO/);
  const dan = J(await C('GET', `fiscal/docs/${d.id}/danfe`)); assert.match(dan.warning, /SEM VALOR FISCAL/); assert.equal(dan.items[0].totalCents, 10000);
  const again = await C('POST', 'fiscal/docs', { orderId: o }); assert.equal(again.json.replayed, true); assert.equal(again.json.id, d.id);
  const o2 = paid('P1-A', 1, 1000); const d2 = J(await C('POST', 'fiscal/docs', { orderId: o2 })); assert.equal(d2.number, 2, 'sequencial');
  const tr = await C('POST', `fiscal/docs/${d.id}/transmit`, {}); assert.equal(tr.status, 423); assert.equal(tr.json.error.code, 'EXTERNAL_BLOCKED');
  assert.equal((await C('GET', `fiscal/docs/${d.id}`, undefined, w.U, sid)).status, 404, 'isolamento entre organizacoes');
});
test('[FIS-04] cancelamento, carta de correcao, devolucao parcial (limite), lote e exportacao contabil', async () => {
  const w = await xsetup('business', 3); const { C, paid, J } = w;
  await C('POST', 'fiscal/establishments', { cnpj: CNPJ, legalName: 'Empresa X', regime: 'simples', uf: 'SP' }); await C('PUT', 'fiscal/products/P1-A', { ncm: '61091000' }); await C('PUT', 'fiscal/products/P2-A', { ncm: '62034200' });
  const o = paid('P1-A', 3, 1000); const d = J(await C('POST', 'fiscal/docs', { orderId: o }));
  assert.equal((await C('POST', `fiscal/docs/${d.id}/correction`, { text: 'curto' })).status, 400); assert.equal((await C('POST', `fiscal/docs/${d.id}/correction`, { text: 'Corrigir endereco de entrega do destinatario' })).json.seq, 1);
  const rt = await C('POST', `fiscal/docs/${d.id}/return`, { items: [{ sku: 'P1-A', qty: 2 }], reason: 'devolucao do cliente' }); assert.equal(rt.status, 201); assert.equal(rt.json.kind, 'devolucao'); assert.equal(rt.json.totalCents, 2000);
  assert.equal((await C('POST', `fiscal/docs/${d.id}/return`, { items: [{ sku: 'P1-A', qty: 2 }] })).status, 409, 'excede a quantidade vendida');
  assert.equal((await C('POST', `fiscal/docs/${d.id}/cancel`, { reason: 'erro' })).status, 400); const cx = await C('POST', `fiscal/docs/${d.id}/cancel`, { reason: 'Pedido cancelado a pedido do cliente' }); assert.equal(cx.json.status, 'cancelada');
  assert.equal((await C('POST', `fiscal/docs/${d.id}/cancel`, { reason: 'Pedido cancelado a pedido do cliente' })).status, 409);
  const b = await C('POST', 'fiscal/batch', { orderIds: [paid('P1-A'), paid('P2-A'), 'inexistente'] }); assert.equal(b.status, 201); assert.equal(b.json.ok, 2); assert.equal(b.json.failed, 1);
  await C('PUT', 'fiscal/settings', { autoIssue: true }); const o3 = paid('P2-A'); const run = J(await C('POST', 'fiscal/auto/run', {})); assert.ok(run.issued >= 1); assert.ok((await C('GET', 'fiscal/docs')).json.items.some((x) => x.orderId === o3));
  const csv = await C('GET', 'fiscal/accounting/export.csv'); assert.equal(csv.status, 200); assert.match(csv.text, /access_key/);
});

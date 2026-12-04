// Q49 - digitais (revogacao, validade, ativacoes, log), servicos/agendamentos, recorrencia, cursos e area de membros. Tags DGT-xx.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { world, J } from './world.js';
import { signRecurringEvent } from '../src/mod/q49.js';

const DAY = 86_400_000;
async function setup(plan = 'free') {
  const w = await world(); const { a, M, org, store, prod } = w; const T = await org('org-q', 'own-q'); const U = await org('org-qu', 'own-qu'); const sid = await store(T, 'Loja Q49', plan);
  await a.call('PUT', `/api/stores/${sid}/site`, { token: T, body: { slug: 'loja-q', title: 'Loja Q49', preview: true } }).catch(() => {});
  a.db.prepare("INSERT OR REPLACE INTO store_site(store_id,slug,title,description,language,preview_enabled,preferences,updated_at) VALUES (?,?,?,?,?,1,'{}',?)").run(sid, 'loja-q', 'Loja', '', 'pt-BR', new Date().toISOString());
  const C = (m, p, b, t = T, id = sid, h) => a.call(m, `/api/stores/${id}/${p}`, { token: t, body: b, headers: h });
  const P = (m, p, b, h) => a.call(m, `/api/public/shop/loja-q/${p}`, { body: b, headers: h });
  const allow = async (ids, min = 0) => { for (const id of ids) { const d = J(await a.call('POST', '/api/master/commercial/params', { token: M, body: { source: 'features', kind: 'feature_min_plan', variant: id, value: min } })); assert.ok(d.id, JSON.stringify(d)); assert.equal((await a.call('POST', `/api/master/commercial/params/${d.id}/approve`, { token: M, body: { ownerDecisionRef: 'decisao do proprietario (fixture de teste)' } })).status, 200); } };
  // pedido pago "direto no banco": equivale a uma captura aprovada (o checkout publico completo e testado em outros arquivos)
  const paid = (email, sku, qty = 1, id = `ord_${crypto.randomBytes(4).toString('hex')}`) => { a.db.prepare("INSERT INTO orders(id,store_id,idem_key,status,total_cents,items,created_by,created_at,updated_at) VALUES (?,?,?,'paid',?,?,?,?,?)").run(id, sid, id, 1000, JSON.stringify([{ sku, qty }]), 'sys', new Date().toISOString(), new Date().toISOString());
    a.db.prepare("INSERT INTO checkout_sessions(id,store_id,state,lines,customer,cart_hash,order_id,created_by,created_at,expires_at) VALUES (?,?,'paid','[]',?, 'h', ?, 'sys', 1, 9999999999999)").run(`cs_${id}`, sid, JSON.stringify({ email }), id); return id; };
  return { ...w, T, U, sid, C, P, allow, paid };
}
const FEATS = ['q49.digital', 'q49.protection', 'q49.services', 'q49.recurring', 'q49.members'];

test('[DGT-01] liberacao por plano e parametro: padrao R03; aprovado pelo proprietario sobrepoe por plano minimo; Master irrestrito; isolamento', async () => {
  const { a, C, T, U, sid, allow, M, store } = await setup('plus');
  try {
    for (const p of ['services', 'recurring/plans', 'digital/licenses']) assert.equal((await C('GET', p)).status, 200, `R03: ${p} liberado no Plus`); const cr = await C('GET', 'courses'); assert.equal(cr.status, 403, 'R03: cursos/membros so a partir do Business'); assert.equal(cr.json.error.detail.minPlan, 'business');
    await allow(['q49.services'], 3); assert.equal((await C('GET', 'services')).status, 403, 'plus < business'); assert.equal((await C('GET', 'services')).json.error.detail.minPlan, 'business');
    const biz = await store(T, 'Loja Biz', 'business'); assert.equal((await C('GET', 'services', undefined, T, biz)).status, 200);
    await allow(['q49.members'], 2); assert.equal((await C('GET', 'courses')).status, 200, 'override do Master abaixo do padrao R03'); assert.equal((await C('GET', 'courses', undefined, U)).status, 404, 'isolamento');
    const mp = J(await a.call('POST', '/api/stores', { token: M, body: { name: 'Projeto Master', environment: 'sandbox' } })); a.db.prepare('UPDATE stores SET master=1 WHERE id=?').run(mp.id); assert.equal((await C('GET', 'recurring/plans', undefined, M, mp.id)).status, 200, 'Master sem limite comercial');
    assert.equal((await a.call('POST', '/api/master/commercial/params', { token: T, body: { source: 'features', kind: 'feature_min_plan', variant: 'q49.digital', value: 0 } })).status, 403, 'lojista nao libera recurso');
    assert.equal((await a.call('POST', '/api/master/commercial/params', { token: M, body: { source: 'features', kind: 'feature_min_plan', variant: 'inexistente', value: 0 } })).status, 400);
    assert.ok(sid);
  } finally { await a.close(); }
});

test('[DGT-02] digitais: politica de validade/ativacoes, licenca validada por dispositivo, limite de ativacoes, revogacao, renovacao e registro de acessos', async () => {
  const { a, C, P, sid, T, allow, prod, paid } = await setup('plus');
  try {
    await allow(FEATS); await prod(T, sid, 'EB1'); assert.equal((await C('PUT', 'digital/EB1-A', { kind: 'license' })).status, 200);
    assert.equal((await C('PUT', 'digital/EB1-A/policy', { licenseValidDays: 30, maxActivations: 2 })).status, 200);
    await C('POST', 'digital/EB1-A/licenses', { keys: ['AAAA-BBBB-CCCC-0001', 'AAAA-BBBB-CCCC-0002'] });
    const oid = paid('c@x.com', 'EB1-A'); const lk = a.db.prepare("SELECT * FROM license_keys WHERE key_value='AAAA-BBBB-CCCC-0001'").get(); a.db.prepare('UPDATE license_keys SET order_id=?, assigned_at=? WHERE id=?').run(oid, new Date().toISOString(), lk.id);
    const v = (device, key = 'AAAA-BBBB-CCCC-0001') => P('POST', 'licenses/validate', { key, device }); const r1 = await v('notebook-1'); assert.equal(r1.json.valid, true); assert.equal(r1.json.maxActivations, 2); assert.equal((await v('notebook-1')).json.activations, 1, 'mesma maquina nao conta duas vezes');
    assert.equal((await v('desktop-2')).json.valid, true); const lim = await v('phone-3'); assert.equal(lim.json.valid, false); assert.equal(lim.json.status, 'activation_limit');
    assert.equal((await v('x', 'NAO-EXISTE')).json.status, 'unknown'); assert.equal((await v('ab', 'AAAA-BBBB-CCCC-0002')).json.status, 'unknown', 'chave nao vendida nao e valida'); assert.equal((await P('POST', 'licenses/validate', { key: 'AAAA-BBBB-CCCC-0001' })).json.status, 'device_required');
    // listagem mascarada
    const li = J(await C('GET', 'digital/licenses?sku=EB1-A')).items; assert.ok(li.every((l) => !l.key.includes('BBBB-CCCC')), 'chave mascarada'); assert.equal(li.find((l) => l.orderId === oid).status, 'active');
    // expiracao e renovacao
    a.db.prepare('UPDATE license_state SET expires_ms=? WHERE license_id=?').run(Date.now() - 1000, lk.id); assert.equal((await v('notebook-1')).json.status, 'expired'); assert.equal((await C('POST', `digital/licenses/${lk.id}/renew`, { days: 10 })).status, 200); assert.equal((await v('notebook-1')).json.valid, true);
    // revogacao
    assert.equal((await C('POST', 'digital/revoke', { orderId: oid, sku: 'EB1-A', reason: 'x' })).status, 400); const rv = J(await C('POST', 'digital/revoke', { orderId: oid, sku: 'EB1-A', reason: 'reembolso concedido ao cliente' })); assert.equal(rv.licenseRevoked, true);
    assert.equal((await v('notebook-1')).json.status, 'revoked'); assert.equal((await C('POST', `digital/licenses/${lk.id}/renew`, { days: 5 })).status, 409, 'revogada nao renova'); assert.equal((await C('POST', 'digital/revoke', { orderId: 'ord_inexistente', sku: 'EB1-A', reason: 'qualquer motivo' })).status, 404);
    const log = J(await C('GET', 'digital/access-log?sku=EB1-A')).items.map((l) => l.outcome); for (const o of ['ok', 'activation_limit', 'expired', 'revoked', 'renewed']) assert.ok(log.includes(o), o);
  } finally { await a.close(); }
});

test('[DGT-03] servicos e agendamentos: disponibilidade, folga, antecedencia, bloqueio de dia, reserva paga com retencao, concorrencia sem dupla reserva, cancelamento e baixa', async () => {
  const { a, C, P, sid, T, allow, prod, paid } = await setup('plus');
  try {
    await allow(FEATS); await prod(T, sid, 'AULA'); assert.equal((await C('POST', 'services', { name: 'X', durationMin: 4 })).status, 400);
    const free = J(await C('POST', 'services', { name: 'Consulta gratis', durationMin: 30, bufferMin: 10, capacity: 1, mode: 'online', location: 'https://meet.example.com/sala', minNoticeMin: 0, hours: [{ weekday: 1, start: '09:00', end: '11:00' }, { weekday: 3, start: '14:00', end: '15:00' }] }));
    const monday = (() => { const d = new Date(Date.now() + 3 * DAY); while (d.getUTCDay() !== 1) d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); })();
    let sl = J(await P('GET', `services/${free.id}/slots?date=${monday}`)).slots; assert.deepEqual(sl.map((s) => s.time), ['09:00', '09:40', '10:20'], 'duracao + folga'); assert.equal(J(await P('GET', `services/${free.id}/slots?date=2020-01-06`)).slots.length, 0, 'passado');
    const book = (time, email = 'a@x.com', svc = free.id, date = monday) => P('POST', `services/${svc}/bookings`, { date, time, email, name: 'Fulano' });
    const rs = await Promise.all([book('09:00', 'a@x.com'), book('09:00', 'b@x.com'), book('09:00', 'c@x.com')]); assert.equal(rs.filter((r) => r.status === 201).length, 1, 'uma unica reserva vence'); assert.equal(rs.filter((r) => r.status === 409).length, 2);
    const okb = rs.find((r) => r.status === 201).json; assert.equal(okb.status, 'confirmed'); assert.ok(okb.manageToken); sl = J(await P('GET', `services/${free.id}/slots?date=${monday}`)).slots; assert.equal(sl.find((s) => s.time === '09:00').remaining, 0); assert.equal((await book('09:00', 'z@x.com')).status, 409);
    assert.equal((await P('POST', `bookings/${okb.id}/cancel`, { token: 'bkt_errado' })).status, 404); assert.equal((await P('POST', `bookings/${okb.id}/cancel`, { token: okb.manageToken })).json.status, 'cancelled'); assert.equal((await book('09:00', 'd@x.com')).status, 201, 'liberado apos cancelar');
    await C('POST', `services/${free.id}/blackouts`, { day: monday }); assert.equal(J(await P('GET', `services/${free.id}/slots?date=${monday}`)).slots.length, 0); assert.equal((await book('10:20')).status, 409);
    // servico pago: retencao + pedido pago
    const sv = J(await C('POST', 'services', { name: 'Aula particular', sku: 'AULA-A', durationMin: 60, mode: 'in_person', location: 'Rua A, 1', capacity: 2, hours: [{ weekday: 1, start: '08:00', end: '12:00' }] }));
    const h = J(await book('08:00', 'p@x.com', sv.id, monday)); assert.equal(h.status, 'held'); assert.ok(h.payment.includes('AULA-A')); assert.equal((await P('POST', `bookings/${h.id}/confirm`, { token: h.manageToken })).status, 409, 'sem pedido pago');
    const wrong = paid('outro@x.com', 'AULA-A'); assert.equal((await P('POST', `bookings/${h.id}/confirm`, { token: h.manageToken, orderId: wrong })).status, 409, 'e-mail diferente'); const o = paid('p@x.com', 'AULA-A');
    const cf = await P('POST', `bookings/${h.id}/confirm`, { token: h.manageToken, orderId: o }); assert.equal(cf.json.status, 'confirmed'); const h2 = J(await book('08:00', 'q@x.com', sv.id, monday)); assert.equal((await P('POST', `bookings/${h2.id}/confirm`, { token: h2.manageToken, orderId: o })).status, 409, 'pedido ja usado');
    // retencao expira
    a.db.prepare("UPDATE bookings SET hold_until_ms=? WHERE id=?").run(Date.now() - 1, h2.id); assert.equal((await P('POST', `bookings/${h2.id}/confirm`, { token: h2.manageToken, orderId: paid('q@x.com', 'AULA-A') })).status, 409, 'retencao expirada');
    assert.equal((await book('08:00', 'r@x.com', sv.id, monday)).status, 201, 'vaga liberada pela expiracao');
    assert.equal((await C('POST', `bookings/${h.id}/complete`)).status, 409, 'ainda nao terminou'); a.db.prepare('UPDATE bookings SET end_ms=? WHERE id=?').run(Date.now() - 1000, h.id); assert.equal((await C('POST', `bookings/${h.id}/complete`)).json.status, 'completed');
    assert.equal(J(await C('GET', 'bookings?status=confirmed')).items.length >= 1, true); assert.ok(a.db.prepare("SELECT 1 FROM notify_outbox WHERE kind='booking.created' AND status='queued'").get(), 'notificacao so enfileirada');
    assert.equal((await P('GET', 'services')).json.items.length, 2);
  } finally { await a.close(); }
});

test('[DGT-04] recorrencia: ciclos, fatura aberta, carencia, expiracao, cancelamento, pausa, ciclos maximos; pagamento so por evento autenticado idempotente (423 sem segredo)', async () => {
  const { a, C, P, sid, T, allow, prod, paid } = await setup('plus');
  try {
    await allow(FEATS); await prod(T, sid, 'CLUBE'); const pl = J(await C('POST', 'recurring/plans', { sku: 'CLUBE-A', name: 'Clube mensal', interval: 'monthly', graceDays: 2, maxCycles: 3 })); assert.equal(pl.interval, 'monthly');
    assert.equal((await C('POST', 'recurring/subscriptions', { planId: pl.id, email: 'c@x.com' })).status, 409, 'sem pedido pago nao ativa (nada e cobrado)');
    const o = paid('c@x.com', 'CLUBE-A'); const sb = J(await C('POST', 'recurring/subscriptions', { planId: pl.id, email: 'c@x.com', orderId: o })); assert.equal(sb.state, 'active'); assert.equal(sb.cyclesPaid, 1); assert.equal((await C('POST', 'recurring/subscriptions', { planId: pl.id, email: 'c@x.com', orderId: paid('c@x.com', 'CLUBE-A') })).status, 409, 'assinatura vigente');
    assert.equal(J(await C('POST', 'recurring/run')).invoicesOpened, 0, 'periodo vigente'); a.db.prepare('UPDATE recurring_subs SET period_end_ms=? WHERE id=?').run(Date.now() - 1000, sb.id);
    const r1 = J(await C('POST', 'recurring/run')); assert.equal(r1.invoicesOpened, 1); assert.equal(r1.pastDue, 1); assert.equal(J(await C('POST', 'recurring/run')).invoicesOpened, 0, 'idempotente'); const cur = J(await C('GET', 'recurring/subscriptions')).items[0]; assert.equal(cur.state, 'past_due'); assert.equal(cur.openInvoice.cycle, 2);
    // evento de pagamento: sem segredo 423; assinatura invalida 401; valor divergente rejeitado; valido aplica; repetido = duplicado
    const ev = (o = {}) => ({ eventId: 'evt1', storeId: sid, invoiceId: cur.openInvoice.id, type: 'invoice.paid', amountCents: cur.openInvoice.amountCents, ts: Date.now(), ...o });
    assert.equal((await a.call('POST', '/api/public/recurring/events/gw', { body: ev() })).status, 423); a.engine.recurringSecrets = { gw: ['seg', 'redo', 'teste'].join('-') }; const sign = (e) => ({ ...e, signature: signRecurringEvent(a.engine.recurringSecrets.gw, 'gw', e) });
    assert.equal((await a.call('POST', '/api/public/recurring/events/gw', { body: { ...ev(), signature: 'f'.repeat(64) } })).status, 401); assert.equal((await a.call('POST', '/api/public/recurring/events/gw', { body: sign(ev({ ts: Date.now() - 3_600_000 })) })).status, 400, 'evento antigo');
    assert.equal((await a.call('POST', '/api/public/recurring/events/gw', { body: sign(ev({ eventId: 'evt-x', amountCents: 1 })) })).status, 409, 'valor divergente'); assert.equal(J(await C('GET', 'recurring/subscriptions')).items[0].state, 'past_due');
    const good = sign(ev()); const ok1 = await a.call('POST', '/api/public/recurring/events/gw', { body: good }); assert.equal(ok1.status, 200); assert.equal(ok1.json.applied, true); const ok2 = await a.call('POST', '/api/public/recurring/events/gw', { body: good }); assert.equal(ok2.status, 200); assert.equal(ok2.json.duplicate, true);
    const after = J(await C('GET', 'recurring/subscriptions')).items[0]; assert.equal(after.state, 'active'); assert.equal(after.cyclesPaid, 2); assert.equal(a.db.prepare("SELECT COUNT(*) n FROM recurring_invoices WHERE sub_id=? AND state='paid'").get(sb.id).n, 2, 'um unico pagamento aplicado');
    // carencia/expiracao
    a.db.prepare('UPDATE recurring_subs SET period_end_ms=? WHERE id=?').run(Date.now() - 1000, sb.id); await C('POST', 'recurring/run'); a.db.prepare('UPDATE recurring_subs SET period_end_ms=? WHERE id=?').run(Date.now() - 3 * DAY, sb.id); const r2 = J(await C('POST', 'recurring/run')); assert.equal(r2.expired, 1);
    assert.equal(J(await C('GET', 'recurring/subscriptions')).items[0].state, 'expired');
    // nova assinatura: cancelar ao fim do periodo; pausar/retomar; marcar fatura paga manualmente exige motivo
    const sb2 = J(await C('POST', 'recurring/subscriptions', { planId: pl.id, email: 'd@x.com', orderId: paid('d@x.com', 'CLUBE-A') })); assert.equal(J(await C('POST', `recurring/subscriptions/${sb2.id}/cancel`)).cancelAtPeriodEnd, true); a.db.prepare('UPDATE recurring_subs SET period_end_ms=? WHERE id=?').run(Date.now() - 1000, sb2.id); assert.equal(J(await C('POST', 'recurring/run')).cancelled, 1);
    const sb3 = J(await C('POST', 'recurring/subscriptions', { planId: pl.id, email: 'e@x.com', orderId: paid('e@x.com', 'CLUBE-A') })); assert.equal(J(await C('POST', `recurring/subscriptions/${sb3.id}/pause`)).state, 'paused'); assert.equal(J(await C('POST', `recurring/subscriptions/${sb3.id}/resume`)).state, 'active'); assert.equal((await C('POST', `recurring/subscriptions/${sb3.id}/resume`)).status, 409);
    a.db.prepare('UPDATE recurring_subs SET period_end_ms=? WHERE id=?').run(Date.now() - 1000, sb3.id); await C('POST', 'recurring/run'); const inv = a.db.prepare("SELECT id FROM recurring_invoices WHERE sub_id=? AND state='open'").get(sb3.id); assert.equal((await C('POST', `recurring/invoices/${inv.id}/mark-paid`, { reason: 'x' })).status, 400); assert.equal(J(await C('POST', `recurring/invoices/${inv.id}/mark-paid`, { reason: 'pix recebido fora do gateway' })).state, 'active');
    // ciclos maximos
    a.db.prepare('UPDATE recurring_subs SET cycles_paid=3, period_end_ms=? WHERE id=?').run(Date.now() - 1000, sb3.id); assert.equal(J(await C('POST', 'recurring/run')).ended, 1);
    assert.equal((await P('GET', 'services')).status, 200); assert.ok(P);
  } finally { await a.close(); }
});

test('[DGT-05] cursos e area de membros: acesso por compra/assinatura/gratuito, liberacao gradual, quiz, progresso, certificado verificavel, revogacao e rotacao de token; conteudo so por URL https do lojista', async () => {
  const { a, C, P, sid, T, allow, prod, paid } = await setup('plus');
  try {
    await allow(FEATS); await prod(T, sid, 'CURSO'); await prod(T, sid, 'CLUBE'); const pl = J(await C('POST', 'recurring/plans', { sku: 'CLUBE-A', name: 'Clube', interval: 'monthly' }));
    const buy = J(await C('POST', 'courses', { slug: 'node-basico', title: 'Node basico', access: 'purchase', sku: 'CURSO-A' })); const mod = J(await C('POST', `courses/${buy.id}/modules`, { title: 'Modulo 1' }));
    assert.equal((await C('POST', `courses/${buy.id}/lessons`, { moduleId: mod.id, title: 'Aula', kind: 'video_link', content: 'http://insegura.example.com/v' })).status, 400, 'somente https'); assert.equal((await C('POST', `courses/${buy.id}/lessons`, { moduleId: mod.id, title: 'Aula', kind: 'video_link', content: 'https://10.0.0.1/v' })).status, 400);
    assert.equal((await C('POST', `courses/${buy.id}/publish`)).status, 409, 'sem aulas');
    const l1 = J(await C('POST', `courses/${buy.id}/lessons`, { moduleId: mod.id, title: 'Introducao', kind: 'video_link', content: 'https://videos.example.com/intro' })); const l2 = J(await C('POST', `courses/${buy.id}/lessons`, { moduleId: mod.id, title: 'Leitura', kind: 'text', content: 'Texto da aula', dripDays: 7 }));
    const l3 = J(await C('POST', `courses/${buy.id}/lessons`, { moduleId: mod.id, title: 'Prova', kind: 'quiz', content: { questions: [{ q: '1+1?', options: ['1', '2'], answer: 1 }, { q: '2+2?', options: ['4', '5'], answer: 0 }], passPercent: 100 } }));
    assert.equal((await C('POST', `courses/${buy.id}/enroll`, { email: 'al@x.com', orderId: 'x' })).status, 409, 'nao publicado'); await C('POST', `courses/${buy.id}/publish`);
    assert.equal((await C('POST', `courses/${buy.id}/enroll`, { email: 'al@x.com' })).status, 409, 'sem compra'); assert.equal((await C('POST', `courses/${buy.id}/enroll`, { email: 'al@x.com', orderId: paid('outro@x.com', 'CURSO-A') })).status, 409);
    const en = J(await C('POST', `courses/${buy.id}/enroll`, { email: 'al@x.com', orderId: paid('al@x.com', 'CURSO-A') })); assert.match(en.memberToken, /^mbr_[0-9a-f]{48}$/); assert.equal(J(await C('POST', `courses/${buy.id}/enroll`, { email: 'al@x.com' })).replayed, true);
    const H = { authorization: `Bearer ${en.memberToken}` }; const view = J(await P('GET', 'members/node-basico', undefined, H)); const ls = view.modules[0].lessons; assert.equal(ls[0].content, 'https://videos.example.com/intro'); assert.equal(ls[1].locked, true); assert.equal(ls[1].content, undefined, 'drip: conteudo nao vaza'); assert.ok(ls[2].content.questions[0].options && ls[2].content.questions[0].answer === undefined, 'gabarito nao vaza');
    assert.equal((await P('GET', 'members/node-basico', undefined, { authorization: `Bearer mbr_${'0'.repeat(48)}` })).status, 404); assert.equal((await P('GET', 'members/node-basico')).status, 404);
    assert.equal((await P('POST', `members/node-basico/lessons/${l2.id}/complete`, {}, H)).status, 409, 'aula bloqueada'); const bad = J(await P('POST', `members/node-basico/lessons/${l3.id}/complete`, { answers: [1, 1] }, H)); assert.equal(bad.passed, false); assert.equal(bad.score, 50);
    assert.equal(J(await P('POST', `members/node-basico/lessons/${l1.id}/complete`, {}, H)).progress.completed, 1); assert.equal(J(await P('POST', `members/node-basico/lessons/${l3.id}/complete`, { answers: [1, 0] }, H)).passed, true);
    a.db.prepare('UPDATE course_enrollments SET starts_ms=? WHERE id=?').run(Date.now() - 8 * DAY, en.id); const fin = J(await P('POST', `members/node-basico/lessons/${l2.id}/complete`, {}, H)); assert.equal(fin.progress.completed, 3); assert.match(fin.certificate, /^CRT-[0-9A-F]{16}$/);
    const vc = J(await P('GET', `certificates/${fin.certificate}`)); assert.equal(vc.valid, true); assert.equal(vc.holder, 'al***@x.com'); assert.equal((await P('GET', 'certificates/CRT-INEXISTENTE')).status, 404);
    // rotacao e revogacao
    const rot = J(await C('POST', `enrollments/${en.id}/rotate`)); assert.equal((await P('GET', 'members/node-basico', undefined, H)).status, 404, 'token anterior invalido'); assert.equal((await P('GET', 'members/node-basico', undefined, { authorization: `Bearer ${rot.memberToken}` })).status, 200);
    await C('POST', `enrollments/${en.id}/revoke`); assert.equal((await P('GET', 'members/node-basico', undefined, { authorization: `Bearer ${rot.memberToken}` })).status, 404);
    // curso por assinatura: acesso acompanha o estado da assinatura
    const sc = J(await C('POST', 'courses', { slug: 'clube-vip', title: 'Clube VIP', access: 'subscription', planId: pl.id })); const m2 = J(await C('POST', `courses/${sc.id}/modules`, { title: 'M' })); await C('POST', `courses/${sc.id}/lessons`, { moduleId: m2.id, title: 'A', kind: 'text', content: 'conteudo vip' }); await C('POST', `courses/${sc.id}/publish`);
    assert.equal((await C('POST', `courses/${sc.id}/enroll`, { email: 'v@x.com' })).status, 409, 'sem assinatura'); const sb = J(await C('POST', 'recurring/subscriptions', { planId: pl.id, email: 'v@x.com', orderId: paid('v@x.com', 'CLUBE-A') })); const e2 = J(await C('POST', `courses/${sc.id}/enroll`, { email: 'v@x.com' })); const H2 = { authorization: `Bearer ${e2.memberToken}` };
    assert.equal((await P('GET', 'members/clube-vip', undefined, H2)).status, 200); await C('POST', `recurring/subscriptions/${sb.id}/cancel`, { immediate: true }); assert.equal((await P('GET', 'members/clube-vip', undefined, H2)).status, 404, 'cancelou: perde o acesso');
    // gratuito e manual
    const fr = J(await C('POST', 'courses', { slug: 'gratis', title: 'Gratis', access: 'free' })); const m3 = J(await C('POST', `courses/${fr.id}/modules`, { title: 'M' })); await C('POST', `courses/${fr.id}/lessons`, { moduleId: m3.id, title: 'A', kind: 'file_link', content: 'https://arquivos.example.com/guia.pdf' }); await C('POST', `courses/${fr.id}/publish`);
    assert.equal((await C('POST', `courses/${fr.id}/enroll`, { email: 'g@x.com' })).status, 201); assert.equal((await C('POST', `courses/${buy.id}/enroll`, { email: 'm@x.com', manual: true, reason: 'x' })).status, 400); assert.equal((await C('POST', `courses/${buy.id}/enroll`, { email: 'm@x.com', manual: true, reason: 'cortesia aprovada pelo lojista' })).status, 201);
    assert.equal(J(await C('GET', `courses/${buy.id}/enrollments`)).items.length, 2);
  } finally { await a.close(); }
});

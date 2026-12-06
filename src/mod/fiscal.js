// Central Fiscal (Q40, reincluida por decisao do proprietario em 04/12/2026). Cadastro fiscal (estabelecimentos, NCM/origem/CFOP), regras de tributacao, NF-e/NFC-e,
// XML e DANFE, cancelamento, carta de correcao, devolucao, emissao em lote, multiestabelecimento e exportacao contabil/ERP.
// LIMITE REAL: nenhum documento e transmitido a SEFAZ. Todo documento sai com status `simulada` (sem assinatura digital, sem protocolo, sem valor fiscal) ate haver certificado,
// fornecedor fiscal homologado e regras vigentes; `transmit` responde 423 EXTERNAL_BLOCKED. Aliquotas NAO tem padrao: so valem as regras cadastradas pelo lojista/contador.
import crypto from 'node:crypto';
import { register } from './router.js';
import { S, rec, bad, int, oneOf, txt, newId, nowIso, tx, json, paging, csvOut, toCsv } from './kit.js';
import { requireCap } from '../entitlements.js';

const cap = (c, s, k) => requireCap(c.engine, c.principal, s, k);
const UF = { RO: 11, AC: 12, AM: 13, RR: 14, PA: 15, AP: 16, TO: 17, MA: 21, PI: 22, CE: 23, RN: 24, PB: 25, PE: 26, AL: 27, SE: 28, BA: 29, MG: 31, ES: 32, RJ: 33, SP: 35, PR: 41, SC: 42, RS: 43, MS: 50, MT: 51, GO: 52, DF: 53 };
const uf = (v, f) => { const u = String(v ?? '').toUpperCase(); if (!UF[u]) throw bad('BAD_REQUEST', f); return u; };
const digits = (v) => String(v ?? '').replace(/\D/g, '');
export function validCnpj(v) {
  const d = digits(v); if (d.length !== 14 || /^(\d)\1+$/.test(d)) return false;
  const calc = (n) => { let s = 0; let w = n - 7; for (let i = 0; i < n; i++) { s += Number(d[i]) * w--; if (w < 2) w = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13]);
}
export function validCpf(v) {
  const d = digits(v); if (d.length !== 11 || /^(\d)\1+$/.test(d)) return false;
  const calc = (n) => { let s = 0; for (let i = 0; i < n; i++) s += Number(d[i]) * (n + 1 - i); const r = (s * 10) % 11; return r === 10 ? 0 : r; };
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10]);
}
const esc = (x) => String(x ?? '').replace(/[<>&"']/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[ch]));
// Chave de acesso de 44 digitos (layout NF-e) com digito verificador modulo 11; cNF deterministico a partir do id do documento.
export function accessKey({ uf: u, at, cnpj, model, series, number, id }) {
  const aamm = `${String(at.getUTCFullYear()).slice(2)}${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
  const cnf = String(parseInt(crypto.createHash('sha256').update(id).digest('hex').slice(0, 7), 16) % 100000000).padStart(8, '0');
  const base = `${UF[u]}${aamm}${digits(cnpj)}${model}${String(series).padStart(3, '0')}${String(number).padStart(9, '0')}1${cnf}`;
  let s = 0; let w = 2; for (let i = base.length - 1; i >= 0; i--) { s += Number(base[i]) * w; w = w === 9 ? 2 : w + 1; } const r = s % 11; return `${base}${r < 2 ? 0 : 11 - r}`;
}
const settings = (db, sid) => db.prepare('SELECT * FROM fiscal_settings WHERE store_id=?').get(sid) ?? { store_id: sid, auto_issue: 0 };
const estView = (r) => ({ id: r.id, cnpj: r.cnpj, legalName: r.legal_name, tradeName: r.trade_name, ie: r.ie, regime: r.regime, uf: r.uf, city: r.city, isDefault: Boolean(r.is_default), active: Boolean(r.active) });
const docView = (r, full = false) => ({ id: r.id, establishmentId: r.establishment_id, orderId: r.order_id, kind: r.kind, series: r.series, number: r.number, accessKey: r.access_key, status: r.status, totalCents: r.total_cents, refDocId: r.ref_doc_id, reason: r.reason, batchId: r.batch_id, createdAt: r.created_at, simulated: true, legalValue: false, ...(full ? { recipient: json(r.recipient, {}), items: json(r.items, []), taxes: json(r.taxes, {}) } : {}) });
const ruleView = (r) => ({ id: r.id, name: r.name, ncmPrefix: r.ncm_prefix, ufDest: r.uf_dest, cfop: r.cfop, csosnCst: r.csosn_cst, icmsBps: r.icms_bps, ipiBps: r.ipi_bps, pisBps: r.pis_bps, cofinsBps: r.cofins_bps, priority: r.priority, active: Boolean(r.active) });
const bps = (v, f) => int(v ?? 0, f, { min: 0, max: 10000 });

function pickEstablishment(db, s, id) {
  const e = id ? db.prepare('SELECT * FROM fiscal_establishments WHERE store_id=? AND id=? AND active=1').get(s.id, String(id)) : db.prepare('SELECT * FROM fiscal_establishments WHERE store_id=? AND active=1 ORDER BY is_default DESC, created_at LIMIT 1').get(s.id);
  if (!e) throw bad('UNPROCESSABLE', 'cadastre um estabelecimento fiscal ativo antes de emitir'); return e;
}
function taxFor(db, s, est, item, fp, ufDest) {
  const assigned=new Set(db.prepare('SELECT rule_id FROM fiscal_product_rule_links WHERE store_id=? AND sku=?').all(s.id,item.sku).map(x=>x.rule_id));
  const rules = db.prepare('SELECT * FROM fiscal_rules WHERE store_id=? AND active=1 ORDER BY priority DESC, created_at').all(s.id).filter(r=>!assigned.size||assigned.has(r.id));
  const r = rules.find((x) => (!x.ncm_prefix || fp.ncm.startsWith(x.ncm_prefix)) && (!x.uf_dest || x.uf_dest === ufDest));
  const base = item.unitCents * item.qty; const pct = (b) => Math.round(base * (b ?? 0) / 10000);
  return { base, cfop: r?.cfop || fp.cfop, csosnCst: r?.csosn_cst || '', ruleId: r?.id ?? null, ruleWarning: r ? null : 'sem regra de tributacao: aliquotas zeradas, revisar com o contador', icms: est.regime === 'mei' || est.regime === 'simples' && !r ? 0 : pct(r?.icms_bps), ipi: pct(r?.ipi_bps), pis: pct(r?.pis_bps), cofins: pct(r?.cofins_bps) };
}
function buildXml(d) {
  const det = d.items.map((it, i) => `<det nItem="${i + 1}"><prod><cProd>${esc(it.sku)}</cProd><xProd>${esc(it.title)}</xProd><NCM>${esc(it.ncm)}</NCM><CFOP>${esc(it.tax.cfop)}</CFOP><uCom>${esc(it.unit)}</uCom><qCom>${it.qty}</qCom><vUnCom>${(it.unitCents / 100).toFixed(2)}</vUnCom><vProd>${(it.tax.base / 100).toFixed(2)}</vProd></prod><imposto><ICMS>${(it.tax.icms / 100).toFixed(2)}</ICMS><IPI>${(it.tax.ipi / 100).toFixed(2)}</IPI><PIS>${(it.tax.pis / 100).toFixed(2)}</PIS><COFINS>${(it.tax.cofins / 100).toFixed(2)}</COFINS></imposto></det>`).join('');
  const t = d.taxes;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!-- DOCUMENTO SIMULADO: sem assinatura digital, sem autorizacao da SEFAZ, sem valor fiscal -->\n<NFe><infNFe Id="NFe${d.key}" versao="4.00"><ide><mod>${d.kind === 'nfce' ? 65 : 55}</mod><serie>${d.series}</serie><nNF>${d.number}</nNF><tpAmb>2</tpAmb><finNFe>${d.kind === 'devolucao' ? 4 : 1}</finNFe><dhEmi>${d.at}</dhEmi>${d.ref ? `<NFref><refNFe>${esc(d.ref)}</refNFe></NFref>` : ''}</ide><emit><CNPJ>${d.est.cnpj}</CNPJ><xNome>${esc(d.est.legal_name)}</xNome><IE>${esc(d.est.ie)}</IE><UF>${d.est.uf}</UF></emit><dest><doc>${esc(d.recipient.doc ?? '')}</doc><xNome>${esc(d.recipient.name ?? '')}</xNome><UF>${esc(d.recipient.uf ?? '')}</UF></dest>${det}<total><vNF>${(d.total / 100).toFixed(2)}</vNF><vICMS>${(t.icms / 100).toFixed(2)}</vICMS><vIPI>${(t.ipi / 100).toFixed(2)}</vIPI><vPIS>${(t.pis / 100).toFixed(2)}</vPIS><vCOFINS>${(t.cofins / 100).toFixed(2)}</vCOFINS></total></infNFe></NFe>`;
}
function emit(c, s, { order, kind, estId, recipient, ref = null, refDocId = null, items: override = null, reason = null, batchId = null }) {
  const db = c.engine.db; const est = pickEstablishment(db, s, estId); const lines = override ?? json(order.items, []);
  const missing = []; const items = lines.map((l) => {
    const fp = db.prepare('SELECT * FROM fiscal_products WHERE store_id=? AND sku=?').get(s.id, l.sku); if (!fp) { missing.push(l.sku); return null; }
    const v = db.prepare('SELECT p.title FROM variants v JOIN products p ON p.id=v.product_id WHERE v.store_id=? AND v.sku=?').get(s.id, l.sku);
    return { sku: l.sku, title: v?.title ?? l.sku, qty: l.qty, unitCents: l.unitCents, ncm: fp.ncm, unit: fp.unit, tax: taxFor(db, s, est, l, fp, recipient.uf ?? est.uf) };
  });
  if (missing.length) throw bad('UNPROCESSABLE', 'cadastro fiscal ausente (NCM) para os SKUs', { missing });
  const taxes = items.reduce((a, i) => ({ icms: a.icms + i.tax.icms, ipi: a.ipi + i.tax.ipi, pis: a.pis + i.tax.pis, cofins: a.cofins + i.tax.cofins }), { icms: 0, ipi: 0, pis: 0, cofins: 0 });
  const total = items.reduce((a, i) => a + i.tax.base, 0); const id = newId('fdoc'); const at = new Date(c.engine.now());
  return tx(db, () => {
    const series = 1; const number = (db.prepare('SELECT COALESCE(MAX(number),0) n FROM fiscal_docs WHERE store_id=? AND establishment_id=? AND kind=? AND series=?').get(s.id, est.id, kind, series).n) + 1;
    const key = accessKey({ uf: est.uf, at, cnpj: est.cnpj, model: kind === 'nfce' ? 65 : 55, series, number, id });
    const xml = buildXml({ key, kind, series, number, at: at.toISOString(), est, recipient, items, taxes, total, ref });
    db.prepare("INSERT INTO fiscal_docs(id,store_id,establishment_id,order_id,kind,series,number,access_key,status,recipient,items,total_cents,taxes,xml,ref_doc_id,reason,batch_id,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,'simulada',?,?,?,?,?,?,?,?,?,?)")
      .run(id, s.id, est.id, order?.id ?? null, kind, series, number, key, JSON.stringify(recipient), JSON.stringify(items), total, JSON.stringify(taxes), xml, refDocId, reason, batchId, c.principal.id, nowIso());
    rec(c, s, `fiscal.${kind}.issue`, id, { number, simulated: true }); return db.prepare('SELECT * FROM fiscal_docs WHERE id=?').get(id);
  });
}
const recipientOf = (b) => { const r = b ?? {}; const doc = digits(r.doc); if (doc && !(doc.length === 11 ? validCpf(doc) : doc.length === 14 ? validCnpj(doc) : false)) throw bad('BAD_REQUEST', 'doc do destinatario (CPF/CNPJ invalido)'); return { name: txt(r.name ?? 'CONSUMIDOR', 120, 'recipient.name'), doc, uf: r.uf ? uf(r.uf, 'recipient.uf') : null }; };
const orderOf = (db, s, id) => { const o = db.prepare("SELECT * FROM orders WHERE id=? AND store_id=?").get(String(id), s.id); if (!o) throw bad('NOT_FOUND', 'pedido'); if (!['paid', 'refunded'].includes(o.status)) throw bad('CONFLICT', 'so pedido pago gera documento fiscal'); return o; };
const docOf = (db, s, id) => { const d = db.prepare('SELECT * FROM fiscal_docs WHERE id=? AND store_id=?').get(String(id), s.id); if (!d) throw bad('NOT_FOUND', 'documento'); return d; };

register([
  // ---- cadastro fiscal (Free) ----
  ['GET', '/api/stores/:sid/fiscal/overview', (c) => { const s = S(c, 'commerce.read', 'settings'); cap(c, s, 'fiscal.registry'); const db = c.engine.db; const n = (t, w = '') => db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE store_id=? ${w}`).get(s.id).n;
    return { establishments: n('fiscal_establishments', 'AND active=1'), products: n('fiscal_products'), rules: n('fiscal_rules', 'AND active=1'), docs: n('fiscal_docs'), simulatedOnly: true, autoIssue: Boolean(settings(db, s.id).auto_issue),
      blockers: ['certificado digital A1/A3 do emitente (nao carregado)', 'fornecedor fiscal homologado (nao contratado)', 'regras tributarias vigentes validadas por contador', 'autorizacao e homologacao especifica do proprietario'] }; }],
  ['POST', '/api/stores/:sid/fiscal/establishments', (c) => { const s = S(c, 'commerce.write', 'settings'); cap(c, s, 'fiscal.registry'); const db = c.engine.db; const b = c.body ?? {};
    const n = db.prepare('SELECT COUNT(*) n FROM fiscal_establishments WHERE store_id=? AND active=1').get(s.id).n; if (n >= 1) cap(c, s, 'fiscal.multi');
    const cnpj = digits(b.cnpj); if (!validCnpj(cnpj)) throw bad('BAD_REQUEST', 'cnpj invalido'); const id = newId('fest');
    try { db.prepare('INSERT INTO fiscal_establishments(id,store_id,cnpj,legal_name,trade_name,ie,regime,uf,city,is_default,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,1,?)').run(id, s.id, cnpj, txt(b.legalName, 120, 'legalName'), txt(b.tradeName ?? '', 120, 'tradeName', { empty: true }), txt(b.ie ?? '', 20, 'ie', { empty: true }), oneOf(b.regime, ['mei', 'simples', 'presumido', 'real'], 'regime'), uf(b.uf, 'uf'), txt(b.city ?? '', 80, 'city', { empty: true }), n === 0 ? 1 : 0, nowIso()); }
    catch (e) { if (String(e.message).includes('UNIQUE')) throw bad('CONFLICT', 'CNPJ ja cadastrado'); throw e; }
    rec(c, s, 'fiscal.establishment.create', id, { cnpj: `***${cnpj.slice(-4)}` }); return estView(db.prepare('SELECT * FROM fiscal_establishments WHERE id=?').get(id)); }],
  ['GET', '/api/stores/:sid/fiscal/establishments', (c) => { const s = S(c, 'commerce.read', 'settings'); cap(c, s, 'fiscal.registry'); return { items: c.engine.db.prepare('SELECT * FROM fiscal_establishments WHERE store_id=? ORDER BY created_at').all(s.id).map(estView), authorizedCnpjs: c.engine.db.prepare('SELECT COUNT(*) n FROM fiscal_establishments WHERE store_id=? AND active=1').get(s.id).n }; }],
  ['PUT', '/api/stores/:sid/fiscal/products/:sku', (c) => { const s = S(c, 'commerce.write', 'catalog'); cap(c, s, 'fiscal.registry'); const db = c.engine.db; const b = c.body ?? {};
    if (!db.prepare('SELECT 1 FROM variants WHERE store_id=? AND sku=?').get(s.id, c.params.sku)) throw bad('NOT_FOUND', 'sku'); const ncm = digits(b.ncm); if (ncm.length !== 8) throw bad('BAD_REQUEST', 'ncm (8 digitos)');
    const cfop = String(b.cfop ?? '5102'); if (!/^\d{4}$/.test(cfop)) throw bad('BAD_REQUEST', 'cfop');
    db.prepare('INSERT INTO fiscal_products(store_id,sku,ncm,cest,origin,unit,gtin,cfop,exportable,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(store_id,sku) DO UPDATE SET ncm=excluded.ncm,cest=excluded.cest,origin=excluded.origin,unit=excluded.unit,gtin=excluded.gtin,cfop=excluded.cfop,exportable=excluded.exportable,updated_at=excluded.updated_at')
      .run(s.id, c.params.sku, ncm, txt(b.cest ?? '', 7, 'cest', { empty: true }), int(b.origin ?? 0, 'origin', { min: 0, max: 8 }), txt(b.unit ?? 'UN', 6, 'unit'), digits(b.gtin).slice(0, 14), cfop, b.exportable ? 1 : 0, nowIso()); rec(c, s, 'fiscal.product.set', c.params.sku); return { sku: c.params.sku, ncm, cfop }; }],
  ['GET', '/api/stores/:sid/fiscal/products', (c) => { const s = S(c, 'commerce.read', 'catalog'); cap(c, s, 'fiscal.registry'); const db = c.engine.db;
    return { items: db.prepare('SELECT v.sku, p.title, f.ncm, f.cest, f.origin, f.unit, f.gtin, f.cfop, f.exportable FROM variants v JOIN products p ON p.id=v.product_id LEFT JOIN fiscal_products f ON f.store_id=v.store_id AND f.sku=v.sku WHERE v.store_id=? ORDER BY v.sku').all(s.id).map((r) => ({ sku: r.sku, title: r.title, ncm: r.ncm ?? null, cest: r.cest ?? '', origin: r.origin ?? null, unit: r.unit ?? null, gtin: r.gtin ?? '', cfop: r.cfop ?? null, exportable: Boolean(r.exportable), complete: Boolean(r.ncm) })) }; }],
  ['GET', '/api/stores/:sid/fiscal/products/export.csv', (c) => { const s = S(c, 'commerce.read', 'catalog'); cap(c, s, 'fiscal.registry'); const rows = c.engine.db.prepare('SELECT sku,ncm,cest,origin,unit,gtin,cfop,exportable FROM fiscal_products WHERE store_id=? ORDER BY sku').all(s.id); rec(c, s, 'fiscal.products.export', s.id, { rows: rows.length }); return csvOut(`cadastro-fiscal-${s.id}.csv`, toCsv(rows, ['sku', 'ncm', 'cest', 'origin', 'unit', 'gtin', 'cfop', 'exportable'])); }],
  // ---- regras de tributacao (Business) ----
  ['POST', '/api/stores/:sid/fiscal/rules', (c) => { const s = S(c, 'commerce.write', 'settings'); cap(c, s, 'fiscal.advanced'); const b = c.body ?? {}; const id = newId('frul');
    c.engine.db.prepare('INSERT INTO fiscal_rules(id,store_id,name,ncm_prefix,uf_dest,cfop,csosn_cst,icms_bps,ipi_bps,pis_bps,cofins_bps,priority,active,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?)')
      .run(id, s.id, txt(b.name, 80, 'name'), digits(b.ncmPrefix).slice(0, 8), b.ufDest ? uf(b.ufDest, 'ufDest') : '', b.cfop ? (/^\d{4}$/.test(String(b.cfop)) ? String(b.cfop) : (() => { throw bad('BAD_REQUEST', 'cfop'); })()) : '', txt(b.csosnCst ?? '', 4, 'csosnCst', { empty: true }), bps(b.icmsBps, 'icmsBps'), bps(b.ipiBps, 'ipiBps'), bps(b.pisBps, 'pisBps'), bps(b.cofinsBps, 'cofinsBps'), int(b.priority ?? 0, 'priority', { min: 0, max: 1000 }), nowIso());
    rec(c, s, 'fiscal.rule.create', id); return ruleView(c.engine.db.prepare('SELECT * FROM fiscal_rules WHERE id=?').get(id)); }],
  ['GET', '/api/stores/:sid/fiscal/rules', (c) => { const s = S(c, 'commerce.read', 'settings'); cap(c, s, 'fiscal.advanced'); return { items: c.engine.db.prepare('SELECT * FROM fiscal_rules WHERE store_id=? ORDER BY priority DESC, created_at').all(s.id).map(ruleView), note: 'Aliquotas sao informadas pelo lojista/contador; o sistema nao as presume.' }; }],
  ['POST', '/api/stores/:sid/fiscal/rules/:id/toggle', (c) => { const s = S(c, 'commerce.write', 'settings'); cap(c, s, 'fiscal.advanced'); const r = c.engine.db.prepare('UPDATE fiscal_rules SET active=1-active WHERE id=? AND store_id=?').run(c.params.id, s.id); if (!r.changes) throw bad('NOT_FOUND'); rec(c, s, 'fiscal.rule.toggle', c.params.id); return { ok: true }; }],
  // ---- documentos ----
  ['POST', '/api/stores/:sid/fiscal/docs', (c) => { const s = S(c, 'commerce.write', 'orders'); cap(c, s, 'fiscal.nfe'); const db = c.engine.db; const b = c.body ?? {}; const kind = oneOf(b.kind ?? 'nfe', ['nfe', 'nfce'], 'kind'); if (kind === 'nfce') cap(c, s, 'fiscal.auto');
    const o = orderOf(db, s, b.orderId); const ex = db.prepare("SELECT * FROM fiscal_docs WHERE store_id=? AND order_id=? AND kind=? AND status<>'cancelada'").get(s.id, o.id, kind); if (ex) return { ...docView(ex), replayed: true };
    return { __status: 201, body: docView(emit(c, s, { order: o, kind, estId: b.establishmentId, recipient: recipientOf(b.recipient) })) }; }],
  ['GET', '/api/stores/:sid/fiscal/docs', (c) => { const s = S(c, 'commerce.read', 'orders'); cap(c, s, 'fiscal.nfe'); const { limit, offset } = paging(c.q); const st = c.q.status ? String(c.q.status) : null; return { items: c.engine.db.prepare(`SELECT * FROM fiscal_docs WHERE store_id=? ${st ? 'AND status=?' : ''} ORDER BY created_at DESC, number DESC LIMIT ? OFFSET ?`).all(...[s.id, ...(st ? [st] : []), limit, offset]).map((r) => docView(r)) }; }],
  ['GET', '/api/stores/:sid/fiscal/docs/:id', (c) => { const s = S(c, 'commerce.read', 'orders'); cap(c, s, 'fiscal.nfe'); const d = docOf(c.engine.db, s, c.params.id); return { ...docView(d, true), events: c.engine.db.prepare('SELECT kind,seq,text,at FROM fiscal_events WHERE doc_id=? ORDER BY at, seq').all(d.id) }; }],
  ['GET', '/api/stores/:sid/fiscal/docs/:id/xml', (c) => { const s = S(c, 'commerce.read', 'orders'); cap(c, s, 'fiscal.nfe'); const d = docOf(c.engine.db, s, c.params.id); return { __text: d.xml, __type: 'application/xml' }; }],
  ['GET', '/api/stores/:sid/fiscal/docs/:id/danfe', (c) => { const s = S(c, 'commerce.read', 'orders'); cap(c, s, 'fiscal.nfe'); const db = c.engine.db; const d = docOf(db, s, c.params.id); const e = db.prepare('SELECT * FROM fiscal_establishments WHERE id=?').get(d.establishment_id);
    return { title: d.kind === 'nfce' ? 'DANFCE (simulado)' : 'DANFE (simulado)', warning: 'SEM VALOR FISCAL — documento simulado, nao transmitido a SEFAZ', status: d.status, number: d.number, series: d.series, accessKey: d.access_key, emitter: { name: e.legal_name, cnpj: e.cnpj, ie: e.ie, uf: e.uf }, recipient: json(d.recipient, {}), items: json(d.items, []).map((i) => ({ sku: i.sku, title: i.title, ncm: i.ncm, cfop: i.tax.cfop, qty: i.qty, unitCents: i.unitCents, totalCents: i.tax.base })), taxes: json(d.taxes, {}), totalCents: d.total_cents }; }],
  ['POST', '/api/stores/:sid/fiscal/docs/:id/cancel', (c) => { const s = S(c, 'commerce.write', 'orders'); cap(c, s, 'fiscal.auto'); const db = c.engine.db; const d = docOf(db, s, c.params.id); if (d.status !== 'simulada') throw bad('CONFLICT', 'documento nao esta ativo');
    const reason = txt(c.body?.reason, 255, 'reason'); if (reason.length < 15) throw bad('BAD_REQUEST', 'justificativa deve ter ao menos 15 caracteres'); tx(db, () => { db.prepare("UPDATE fiscal_docs SET status='cancelada', reason=? WHERE id=?").run(reason, d.id); db.prepare("INSERT INTO fiscal_events(id,store_id,doc_id,kind,seq,text,at,actor) VALUES (?,?,?,'cancelamento',1,?,?,?)").run(newId('fev'), s.id, d.id, reason, nowIso(), c.principal.id); });
    rec(c, s, 'fiscal.doc.cancel', d.id); return docView(docOf(db, s, d.id)); }],
  ['POST', '/api/stores/:sid/fiscal/docs/:id/correction', (c) => { const s = S(c, 'commerce.write', 'orders'); cap(c, s, 'fiscal.auto'); const db = c.engine.db; const d = docOf(db, s, c.params.id); if (d.status !== 'simulada' || d.kind !== 'nfe') throw bad('CONFLICT', 'carta de correcao so em NF-e ativa');
    const text = txt(c.body?.text, 1000, 'text'); if (text.length < 15) throw bad('BAD_REQUEST', 'texto deve ter ao menos 15 caracteres'); const seq = db.prepare("SELECT COALESCE(MAX(seq),0) n FROM fiscal_events WHERE doc_id=? AND kind='carta_correcao'").get(d.id).n + 1; if (seq > 20) throw bad('CONFLICT', 'limite de 20 cartas de correcao');
    db.prepare("INSERT INTO fiscal_events(id,store_id,doc_id,kind,seq,text,at,actor) VALUES (?,?,?,'carta_correcao',?,?,?,?)").run(newId('fev'), s.id, d.id, seq, text, nowIso(), c.principal.id); rec(c, s, 'fiscal.doc.correction', d.id, { seq }); return { docId: d.id, seq }; }],
  ['POST', '/api/stores/:sid/fiscal/docs/:id/return', (c) => { const s = S(c, 'commerce.write', 'orders'); cap(c, s, 'fiscal.advanced'); const db = c.engine.db; const d = docOf(db, s, c.params.id); if (d.status !== 'simulada' || d.kind === 'devolucao') throw bad('CONFLICT', 'documento nao admite devolucao');
    const orig = json(d.items, []); const prev = db.prepare("SELECT items FROM fiscal_docs WHERE ref_doc_id=? AND kind='devolucao' AND status<>'cancelada'").all(d.id).flatMap((r) => json(r.items, [])); const want = Array.isArray(c.body?.items) && c.body.items.length ? c.body.items : orig.map((i) => ({ sku: i.sku, qty: i.qty }));
    const lines = want.map((w) => { const o = orig.find((i) => i.sku === w.sku); if (!o) throw bad('BAD_REQUEST', `sku ${w.sku} nao consta no documento`); const done = prev.filter((p) => p.sku === w.sku).reduce((a, p) => a + p.qty, 0); const q = int(w.qty, 'qty', { min: 1 }); if (q + done > o.qty) throw bad('CONFLICT', `devolucao excede a quantidade vendida de ${w.sku}`); return { sku: o.sku, qty: q, unitCents: o.unitCents }; });
    return { __status: 201, body: docView(emit(c, s, { order: null, kind: 'devolucao', estId: d.establishment_id, recipient: json(d.recipient, {}), ref: d.access_key, refDocId: d.id, items: lines, reason: txt(c.body?.reason ?? 'devolucao', 255, 'reason') }) ) }; }],
  ['POST', '/api/stores/:sid/fiscal/docs/:id/transmit', (c) => { const s = S(c, 'commerce.write', 'orders'); cap(c, s, 'fiscal.nfe'); docOf(c.engine.db, s, c.params.id); rec(c, s, 'fiscal.transmit.denied', c.params.id);
    return { __status: 423, body: { error: { code: 'EXTERNAL_BLOCKED', message: 'Transmissao fiscal real bloqueada.', detail: { missing: ['certificado digital', 'fornecedor fiscal homologado', 'regras vigentes validadas', 'autorizacao do proprietario'] } } } }; }],
  // ---- automacao, lote, contabilidade (Plus/Business) ----
  ['PUT', '/api/stores/:sid/fiscal/settings', (c) => { const s = S(c, 'commerce.write', 'settings'); cap(c, s, 'fiscal.auto'); c.engine.db.prepare('INSERT INTO fiscal_settings(store_id,auto_issue,updated_at) VALUES (?,?,?) ON CONFLICT(store_id) DO UPDATE SET auto_issue=excluded.auto_issue, updated_at=excluded.updated_at').run(s.id, c.body?.autoIssue ? 1 : 0, nowIso()); rec(c, s, 'fiscal.settings', s.id); return { autoIssue: Boolean(c.body?.autoIssue) }; }],
  ['POST', '/api/stores/:sid/fiscal/auto/run', (c) => { const s = S(c, 'commerce.write', 'orders'); cap(c, s, 'fiscal.auto'); const db = c.engine.db; if (!settings(db, s.id).auto_issue) throw bad('CONFLICT', 'emissao automatica desativada');
    const pend = db.prepare("SELECT o.* FROM orders o WHERE o.store_id=? AND o.status='paid' AND NOT EXISTS (SELECT 1 FROM fiscal_docs f WHERE f.store_id=o.store_id AND f.order_id=o.id AND f.kind='nfe' AND f.status<>'cancelada') ORDER BY o.created_at LIMIT 100").all(s.id); const out = { issued: 0, skipped: [] };
    for (const o of pend) { try { emit(c, s, { order: o, kind: 'nfe', recipient: { name: 'CONSUMIDOR', doc: '', uf: null } }); out.issued++; } catch (e) { out.skipped.push({ orderId: o.id, reason: e.message }); } } return out; }],
  ['POST', '/api/stores/:sid/fiscal/batch', (c) => { const s = S(c, 'commerce.write', 'orders'); cap(c, s, 'fiscal.advanced'); const db = c.engine.db; const ids = c.body?.orderIds; if (!Array.isArray(ids) || !ids.length || ids.length > 200) throw bad('BAD_REQUEST', 'orderIds (1 a 200)');
    const kind = oneOf(c.body?.kind ?? 'nfe', ['nfe', 'nfce'], 'kind'); const bid = newId('fbat'); const detail = []; let ok = 0;
    for (const oid of ids) { try { const o = orderOf(db, s, oid); const ex = db.prepare("SELECT id FROM fiscal_docs WHERE store_id=? AND order_id=? AND kind=? AND status<>'cancelada'").get(s.id, o.id, kind); if (ex) { detail.push({ orderId: oid, ok: true, docId: ex.id, replayed: true }); ok++; continue; } const d = emit(c, s, { order: o, kind, estId: c.body?.establishmentId, recipient: recipientOf(c.body?.recipient), batchId: bid }); detail.push({ orderId: oid, ok: true, docId: d.id }); ok++; } catch (e) { detail.push({ orderId: oid, ok: false, error: e.message }); } }
    db.prepare('INSERT INTO fiscal_batches(id,store_id,kind,total,ok,failed,detail,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(bid, s.id, kind, ids.length, ok, ids.length - ok, JSON.stringify(detail), c.principal.id, nowIso()); rec(c, s, 'fiscal.batch', bid, { total: ids.length, ok }); return { __status: 201, body: { id: bid, total: ids.length, ok, failed: ids.length - ok, detail } }; }],
  ['GET', '/api/stores/:sid/fiscal/batches', (c) => { const s = S(c, 'commerce.read', 'orders'); cap(c, s, 'fiscal.advanced'); return { items: c.engine.db.prepare('SELECT id,kind,total,ok,failed,created_at FROM fiscal_batches WHERE store_id=? ORDER BY created_at DESC LIMIT 50').all(s.id).map((r) => ({ id: r.id, kind: r.kind, total: r.total, ok: r.ok, failed: r.failed, createdAt: r.created_at })) }; }],
  ['GET', '/api/stores/:sid/fiscal/accounting/export.csv', (c) => { const s = S(c, 'commerce.read', 'orders'); cap(c, s, 'fiscal.advanced'); const from = String(c.q.from ?? '0000'); const to = String(c.q.to ?? '9999');
    const rows = c.engine.db.prepare("SELECT d.kind,d.series,d.number,d.access_key,d.status,d.total_cents,d.taxes,d.created_at,e.cnpj FROM fiscal_docs d JOIN fiscal_establishments e ON e.id=d.establishment_id WHERE d.store_id=? AND substr(d.created_at,1,10)>=? AND substr(d.created_at,1,10)<=? ORDER BY d.created_at").all(s.id, from, to).map((r) => { const t = json(r.taxes, {}); return { cnpj: r.cnpj, kind: r.kind, series: r.series, number: r.number, access_key: r.access_key, status: r.status, issued_at: r.created_at, total: (r.total_cents / 100).toFixed(2), icms: ((t.icms ?? 0) / 100).toFixed(2), ipi: ((t.ipi ?? 0) / 100).toFixed(2), pis: ((t.pis ?? 0) / 100).toFixed(2), cofins: ((t.cofins ?? 0) / 100).toFixed(2), simulated: 'sim' }; });
    rec(c, s, 'fiscal.accounting.export', s.id, { rows: rows.length }); return csvOut(`contabil-${s.id}.csv`, toCsv(rows, ['cnpj', 'kind', 'series', 'number', 'access_key', 'status', 'issued_at', 'total', 'icms', 'ipi', 'pis', 'cofins', 'simulated'])); }],
  ['GET', '/api/stores/:sid/fiscal/erp/docs', (c) => { const s = S(c, 'commerce.read', 'orders'); cap(c, s, 'fiscal.api'); const after = String(c.q.after ?? ''); const { limit } = paging(c.q, 100); const rows = c.engine.db.prepare('SELECT * FROM fiscal_docs WHERE store_id=? AND id>? ORDER BY id LIMIT ?').all(s.id, after, limit); return { items: rows.map((r) => ({ ...docView(r, true), xml: r.xml })), next: rows.length === limit ? rows[rows.length - 1].id : null, simulated: true }; }],
]);

// Opcoes de pagamento por loja (parcelamento, desconto Pix), regras de carrinho e entrega digital. Funcoes puras/auxiliares usadas pelo checkout e pelos modulos.
// HONESTIDADE: calculo e registro. A liquidacao real de parcelas/juros depende do PSP (bloqueado sem credenciais/contrato). Juros e descontos sao configuracao
// do LOJISTA (nao e preco/comissao da plataforma); o padrao e sem juros e sem desconto.
export const OPT_DEFAULT = { max_installments: 1, min_installment_cents: 500, monthly_rate_bps: 0, pix_discount_bps: 0 };
export const optionsOf = (db, storeId) => ({ ...OPT_DEFAULT, ...(db.prepare('SELECT * FROM pay_options WHERE store_id=?').get(storeId) ?? {}) });

// Tabela de parcelas. Sem juros: soma exata (centavos restantes nas primeiras parcelas). Com juros (Tabela Price): parcela arredondada, total financiado = parcela x n.
export function installmentPlan(totalCents, cfg) {
  if (!Number.isInteger(totalCents) || totalCents < 0) throw Object.assign(new Error('total'), { code: 'BAD_REQUEST' });
  const byMin = Math.max(1, Math.floor(totalCents / Math.max(1, cfg.min_installment_cents)));
  const max = Math.max(1, Math.min(cfg.max_installments, byMin, 12)); const r = cfg.monthly_rate_bps / 10000; const out = [];
  for (let n = 1; n <= max; n += 1) {
    if (n === 1 || r === 0) { const base = Math.floor(totalCents / n); const rem = totalCents - base * n; out.push({ installments: n, installmentCents: base + (rem ? 1 : 0), schedule: Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0)), financedTotalCents: totalCents, interestCents: 0, interestFree: true }); }
    else { const pmt = Math.round((totalCents * r) / (1 - (1 + r) ** -n)); out.push({ installments: n, installmentCents: pmt, schedule: Array(n).fill(pmt), financedTotalCents: pmt * n, interestCents: pmt * n - totalCents, interestFree: false }); }
  }
  return out;
}
export function installmentFor(db, storeId, totalCents, n) {
  const p = installmentPlan(totalCents, optionsOf(db, storeId)).find((x) => x.installments === n);
  if (!p) throw Object.assign(new Error('INSTALLMENTS_NOT_ALLOWED'), { code: 'CONFLICT' }); return p;
}

// Regras de carrinho (preferencias da loja): pedido minimo, maximo de itens, maximo por item.
export function cartRules(db, storeId) { const r = db.prepare('SELECT preferences FROM store_site WHERE store_id=?').get(storeId); try { return JSON.parse(r?.preferences ?? '{}'); } catch { return {}; } }
export function enforceCart(db, storeId, lines, subtotalAfterDiscount) {
  const p = cartRules(db, storeId); const real = lines.filter((l) => !l.gift); const fail = (m) => { throw Object.assign(new Error(m), { code: 'CONFLICT' }); };
  if (p.maxQtyPerItem && real.some((l) => l.qty > p.maxQtyPerItem && !l.bump)) fail('MAX_QTY_PER_ITEM_EXCEEDED');
  if (p.maxItemsPerOrder && real.reduce((a, l) => a + l.qty, 0) > p.maxItemsPerOrder) fail('MAX_ITEMS_PER_ORDER_EXCEEDED');
  if (p.minOrderCents && subtotalAfterDiscount < p.minOrderCents) fail('MIN_ORDER_NOT_MET');
}

// Digital
export const isDigital = (db, storeId, sku) => {const explicit=db.prepare('SELECT pe.kind FROM variants v JOIN product_editor_details pe ON pe.store_id=v.store_id AND pe.product_id=v.product_id WHERE v.store_id=? AND v.sku=?').get(storeId,sku)?.kind;if(explicit)return explicit==='digital';return Boolean(db.prepare('SELECT 1 FROM digital_products WHERE store_id=? AND sku=?').get(storeId,sku));};
export const digitalOnly = (db, storeId, lines) => { const real = lines.filter((l) => !l.gift); return real.length > 0 && real.every((l) => isDigital(db, storeId, l.sku)); };
// Apos a captura: reserva a chave de licenca do pedido (links de download sao emitidos sob demanda, verificados pelo e-mail da compra).
export function prepareDigital(db, storeId, orderId, items, nowIso, newId) {
  const out = [];
  for (const it of items) {
    const d = db.prepare('SELECT * FROM digital_products WHERE store_id=? AND sku=?').get(storeId, it.sku); if (!d) continue;
    if (d.kind === 'license') {
      if (db.prepare('SELECT 1 FROM license_keys WHERE store_id=? AND order_id=? AND sku=?').get(storeId, orderId, it.sku)) { out.push({ sku: it.sku, kind: 'license', status: 'reserved' }); continue; }
      const l = db.prepare('SELECT id FROM license_keys WHERE store_id=? AND sku=? AND order_id IS NULL LIMIT 1').get(storeId, it.sku);
      if (l) { db.prepare('UPDATE license_keys SET order_id=?, assigned_at=? WHERE id=? AND order_id IS NULL').run(orderId, nowIso, l.id); out.push({ sku: it.sku, kind: 'license', status: 'reserved' }); }
      else { db.prepare('INSERT OR IGNORE INTO store_alerts(id,store_id,kind,ref,message,at) VALUES (?,?,?,?,?,?)').run(newId('alr'), storeId, 'digital.no_license', `${orderId}:${it.sku}`, `Pedido ${orderId}: sem chave de licenca disponivel para ${it.sku}`, nowIso); out.push({ sku: it.sku, kind: 'license', status: 'no_stock' }); }
    } else out.push({ sku: it.sku, kind: d.kind, status: 'on_demand' });
  }
  return out;
}

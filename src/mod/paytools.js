// Pagamentos complementares (NUV-024, PG-04, NUV-006, CHK-01): parcelamento, desconto Pix, alertas de Pix pendente/expirando e entrega digital pos-pagamento.
// Tudo calculado e registrado localmente; nenhuma cobranca real. Entrega digital: licenca reservada na captura; download so por link temporario emitido apos
// verificar numero do pedido + e-mail da compra (resposta generica quando nao confere).
import crypto from 'node:crypto';
import { register, registerPublic } from './router.js';
import { S, rec, bad, int, newId, nowIso, json, norm } from './kit.js';
import { optionsOf, installmentPlan } from '../payopts.js';

const cfgView = (o) => ({ maxInstallments: o.max_installments, minInstallmentCents: o.min_installment_cents, monthlyRateBps: o.monthly_rate_bps, pixDiscountBps: o.pix_discount_bps });
register([
  ['GET', '/api/stores/:sid/checkout/pay-options', (c) => { const s = S(c, 'commerce.read', 'payments'); return { ...cfgView(optionsOf(c.engine.db, s.id)), note: 'juros e desconto sao configuracao do lojista; padrao sem juros e sem desconto; a liquidacao real depende do PSP (bloqueado sem credenciais)' }; }],
  ['PUT', '/api/stores/:sid/checkout/pay-options', (c) => { const s = S(c, 'commerce.write', 'payments'); const b = c.body; const cur = optionsOf(c.engine.db, s.id);
    const v = { max: int(b.maxInstallments ?? cur.max_installments, 'maxInstallments', { min: 1, max: 12 }), min: int(b.minInstallmentCents ?? cur.min_installment_cents, 'minInstallmentCents', { min: 100, max: 10_000_000 }), rate: int(b.monthlyRateBps ?? cur.monthly_rate_bps, 'monthlyRateBps', { min: 0, max: 1000 }), pix: int(b.pixDiscountBps ?? cur.pix_discount_bps, 'pixDiscountBps', { min: 0, max: 3000 }) };
    c.engine.db.prepare('INSERT INTO pay_options(store_id,max_installments,min_installment_cents,monthly_rate_bps,pix_discount_bps,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(store_id) DO UPDATE SET max_installments=excluded.max_installments,min_installment_cents=excluded.min_installment_cents,monthly_rate_bps=excluded.monthly_rate_bps,pix_discount_bps=excluded.pix_discount_bps,updated_at=excluded.updated_at').run(s.id, v.max, v.min, v.rate, v.pix, nowIso());
    rec(c, s, 'checkout.pay_options', s.id, v); return cfgView(optionsOf(c.engine.db, s.id)); }],
  ['GET', '/api/stores/:sid/checkout/installments', (c) => { const s = S(c, 'commerce.read', 'payments'); const amount = Number(c.q.amountCents); if (!Number.isInteger(amount) || amount < 0 || amount > 1e9) throw bad('BAD_REQUEST', 'amountCents'); const o = optionsOf(c.engine.db, s.id);
    const pixCents = amount - Math.floor((amount * o.pix_discount_bps) / 10_000); return { amountCents: amount, card: installmentPlan(amount, o).map(({ schedule, ...r }) => r), pix: { totalCents: pixCents, discountCents: amount - pixCents, discountBps: o.pix_discount_bps } }; }],
  ['GET', '/api/stores/:sid/checkout/attempt-installments/:id', (c) => { const s = S(c, 'commerce.read', 'payments'); const m = c.engine.db.prepare('SELECT * FROM attempt_meta WHERE store_id=? AND attempt_id=?').get(s.id, c.params.id); if (!m) throw bad('NOT_FOUND'); return { attemptId: m.attempt_id, installments: m.installments, installmentCents: m.installment_cents, financedTotalCents: m.financed_total_cents, interestCents: m.interest_cents, settlement: 'registro local; liquidacao real depende do PSP' }; }],
  // arquivo do produto digital: o lojista informa a URL https do arquivo (hospedagem propria/CDN); a plataforma nao armazena binarios nem baixa a URL
  ['PUT', '/api/stores/:sid/digital/:sku/file-url', (c) => { const s = S(c, 'commerce.write', 'catalog'); const db = c.engine.db; if (!db.prepare("SELECT 1 FROM digital_products WHERE store_id=? AND sku=? AND kind='download'").get(s.id, c.params.sku)) throw bad('NOT_FOUND', 'produto digital do tipo download'); const url = String(c.body.url ?? '');
    if (!/^https:\/\/[^\s/]+\.[^\s/]+\/[^\s]{0,400}$|^https:\/\/[^\s/]+\.[^\s/]+$/.test(url) || /^https:\/\/(localhost|127\.|10\.|192\.168\.|169\.254\.)/.test(url)) throw bad('BAD_REQUEST', 'url https publica'); db.prepare('INSERT INTO digital_file_urls(store_id,sku,url,updated_at) VALUES (?,?,?,?) ON CONFLICT(store_id,sku) DO UPDATE SET url=excluded.url,updated_at=excluded.updated_at').run(s.id, c.params.sku, url, nowIso()); rec(c, s, 'digital.file_url', c.params.sku); return { sku: c.params.sku, url }; }],
  // PG-04: alertas de Pix pendente/expirando/expirado (idempotentes por tentativa)
  ['POST', '/api/stores/:sid/checkout/pix/scan', (c) => { const s = S(c, 'commerce.write', 'payments'); const db = c.engine.db; const now = c.engine.now(); const lead = int(c.body.leadMin ?? 10, 'leadMin', { min: 1, max: 1440 }) * 60_000; let created = 0;
    for (const a of db.prepare("SELECT id, amount_cents, expires_at FROM payment_attempts WHERE store_id=? AND method='pix' AND status='pending'").all(s.id)) {
      const kind = a.expires_at <= now ? 'pix.expired' : a.expires_at - now <= lead ? 'pix.expiring' : null; if (!kind) continue;
      created += db.prepare('INSERT OR IGNORE INTO store_alerts(id,store_id,kind,ref,message,at) VALUES (?,?,?,?,?,?)').run(newId('alr'), s.id, kind, a.id, kind === 'pix.expired' ? `Pix ${a.id} expirou sem pagamento` : `Pix ${a.id} expira em ate ${Math.ceil((a.expires_at - now) / 60_000)} min`, nowIso()).changes; }
    rec(c, s, 'checkout.pix_scan', s.id, { created }); return { created }; }],
  ['GET', '/api/stores/:sid/alerts', (c) => { const s = S(c, 'commerce.read', 'orders'); return c.engine.db.prepare('SELECT id,kind,ref,message,at,seen FROM store_alerts WHERE store_id=? ORDER BY at DESC, id LIMIT 100').all(s.id); }],
  ['POST', '/api/stores/:sid/alerts/:id/seen', (c) => { const s = S(c, 'commerce.write', 'orders'); const r = c.engine.db.prepare('UPDATE store_alerts SET seen=1 WHERE store_id=? AND id=?').run(s.id, c.params.id); if (!r.changes) throw bad('NOT_FOUND'); return { id: c.params.id, seen: true }; }],
]);

registerPublic([
  ['POST', '/api/public/shop/:slug/orders/:oid/digital', (c) => { // area de compras: so pedido PAGO + e-mail da compra; erro generico
    const st = c.db.prepare('SELECT * FROM store_site WHERE slug=? AND preview_enabled=1').get(c.params.slug); if (!st) return { __notFound: true };
    const none = { __status: 404, body: { error: { code: 'NOT_FOUND', message: 'Pedido nao encontrado para este e-mail.' } } };
    const o = c.db.prepare("SELECT * FROM orders WHERE store_id=? AND id=? AND status='paid'").get(st.store_id, c.params.oid); if (!o) return none;
    const sess = c.db.prepare('SELECT customer FROM checkout_sessions WHERE store_id=? AND order_id=?').get(st.store_id, o.id); if (!sess || !c.body.email || norm(json(sess.customer, {}).email) !== norm(c.body.email)) return none;
    const items = []; const now = c.engine.now();
    for (const it of json(o.items, [])) {
      const d = c.db.prepare('SELECT * FROM digital_products WHERE store_id=? AND sku=?').get(st.store_id, it.sku); if (!d) continue;
      if (d.kind === 'license') { const l = c.db.prepare('SELECT key_value FROM license_keys WHERE store_id=? AND order_id=? AND sku=?').get(st.store_id, o.id, it.sku); items.push(l ? { sku: it.sku, kind: 'license', licenseKey: l.key_value } : { sku: it.sku, kind: 'license', status: 'pendente: o lojista foi avisado' }); }
      else if (d.kind === 'download') { c.db.prepare('UPDATE download_grants SET revoked=1 WHERE store_id=? AND order_id=? AND sku=?').run(st.store_id, o.id, it.sku); const token = crypto.randomBytes(24).toString('base64url');
        c.db.prepare('INSERT INTO download_grants(token_hash,store_id,order_id,sku,expires_ms,remaining,created_at) VALUES (?,?,?,?,?,?,?)').run(crypto.createHash('sha256').update(token).digest('hex'), st.store_id, o.id, it.sku, now + d.link_ttl_min * 60_000, d.max_downloads, nowIso()); items.push({ sku: it.sku, kind: 'download', url: `/api/public/downloads/${token}`, expiresInMin: d.link_ttl_min, maxDownloads: d.max_downloads }); }
      else items.push({ sku: it.sku, kind: 'service', status: 'o lojista entrara em contato' });
    }
    return { orderId: o.id, items, note: 'cada consulta emite novo link e revoga o anterior' }; }],
]);

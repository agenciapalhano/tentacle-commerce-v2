// Efí (ex-Gerencianet). Dois mundos: API Pix (mTLS obrigatório em todas as chamadas, inclusive token) e API Cobranças (boleto/cartão, sem mTLS).
// Docs: dev.efipay.com.br. Confirmação de pagamento SEMPRE por consulta autenticada; webhook/notificação é apenas aviso.
import { timingSafeEqual } from 'node:crypto';
import { bad, need, digits, request, failure, basic, cents2dec, dec2cents } from './http.js';
export const HOSTS = Object.freeze({
  pix: { sandbox: 'https://pix-h.api.efipay.com.br', production: 'https://pix.api.efipay.com.br' },
  cobrancas: { sandbox: 'https://cobrancas-h.api.efipay.com.br', production: 'https://cobrancas.api.efipay.com.br' },
});
export const WEBHOOK_SENDER_IP = '34.193.116.226'; // IP de origem dos webhooks Pix documentado pela Efí
export const PIX_SCOPES = Object.freeze(['cob.write', 'cob.read', 'pix.write', 'pix.read', 'webhook.write', 'webhook.read', 'payloadlocation.write', 'payloadlocation.read']);
const TXID = /^[a-zA-Z0-9]{26,35}$/;
const PIX_STATE = { ATIVA: 'pending', CONCLUIDA: 'paid', REMOVIDA_PELO_USUARIO_RECEBEDOR: 'canceled', REMOVIDA_PELO_PSP: 'canceled' };
const CHARGE_STATE = { new: 'pending', waiting: 'pending', identified: 'pending', approved: 'pending', paid: 'paid', unpaid: 'denied', refunded: 'refunded', contested: 'unknown', canceled: 'canceled', settled: 'paid', link: 'pending', expired: 'canceled' };

function tokenCache(fetchToken, clock) {
  let tok = null, exp = 0;
  return async () => { const now = clock(); if (tok && now < exp - 60000) return tok; const t = await fetchToken(); tok = t.access_token; exp = now + (Number(t.expires_in) || 3600) * 1000; return tok; };
}
export function createEfiPix({ environment, clientId, clientSecret, pixKey, transport, clock = Date.now } = {}) {
  need(HOSTS.pix[environment], 'BAD_REQUEST', 'ambiente deve ser sandbox ou production');
  need(typeof clientId === 'string' && clientId && typeof clientSecret === 'string' && clientSecret, 'EXTERNAL_BLOCKED', 'credenciais Efí ausentes no cofre');
  need(typeof pixKey === 'string' && pixKey.length >= 5 && pixKey.length <= 77, 'EXTERNAL_BLOCKED', 'chave Pix da conta Efí não configurada');
  const base = HOSTS.pix[environment];
  const getToken = tokenCache(async () => { const r = await request(transport, base + '/oauth/token', { method: 'POST', headers: { Authorization: basic(clientId, clientSecret), 'Content-Type': 'application/json' }, body: { grant_type: 'client_credentials' } }); if (!r.ok || !r.json?.access_token) throw failure(r, 'autenticação Efí Pix (certificado mTLS e credenciais)'); return r.json; }, clock);
  const call = async (method, path, body, what, extra = {}) => { const t = await getToken(); const r = await request(transport, base + path, { method, headers: { Authorization: `Bearer ${t}`, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...extra }, body }); if (!r.ok) throw failure(r, what); return r.json; };

  const norm = (j) => {
    const received = (j.pix ?? []).reduce((s, p) => s + dec2cents(p.valor), 0), original = dec2cents(j.valor?.original);
    const state = PIX_STATE[j.status] ?? 'unknown';
    return { txid: j.txid, state, providerStatus: j.status, amountCents: original, receivedCents: received, paid: state === 'paid' && received >= original, copyPaste: j.pixCopiaECola ?? null, locId: j.loc?.id ?? null, endToEndIds: (j.pix ?? []).map((p) => p.endToEndId), expiresInSeconds: j.calendario?.expiracao ?? null };
  };
  // txid é a nossa chave de idempotência: PUT com o mesmo txid não duplica a cobrança.
  async function createCharge({ txid, amountCents, payer, expirationSeconds = 3600, message }) {
    need(TXID.test(txid ?? ''), 'BAD_REQUEST', 'txid deve ter 26 a 35 caracteres alfanuméricos');
    need(Number.isSafeInteger(amountCents) && amountCents >= 1 && amountCents <= 99999999999, 'BAD_REQUEST', 'valor inválido');
    need(Number.isInteger(expirationSeconds) && expirationSeconds >= 60 && expirationSeconds <= 2592000, 'BAD_REQUEST', 'expiração inválida');
    const body = { calendario: { expiracao: expirationSeconds }, valor: { original: cents2dec(amountCents) }, chave: pixKey };
    if (payer?.name) { const d = digits(payer.document); need(d.length === 11 || d.length === 14, 'BAD_REQUEST', 'CPF/CNPJ do pagador inválido'); body.devedor = { [d.length === 11 ? 'cpf' : 'cnpj']: d, nome: String(payer.name).slice(0, 200) }; }
    if (message) body.solicitacaoPagador = String(message).slice(0, 140);
    const j = await call('PUT', `/v2/cob/${txid}`, body, 'criar cobrança Pix');
    need(j?.txid === txid && j.pixCopiaECola, 'EXTERNAL_RESULT_UNKNOWN', 'cobrança sem copia-e-cola: consulte por txid antes de repetir', { unknown: true });
    return norm(j);
  }
  const getCharge = async (txid) => { need(TXID.test(txid ?? ''), 'BAD_REQUEST', 'txid inválido'); return norm(await call('GET', `/v2/cob/${txid}`, undefined, 'consultar cobrança Pix')); };
  const qrCode = async (locId) => { need(Number.isInteger(locId), 'BAD_REQUEST', 'loc inválido'); const j = await call('GET', `/v2/loc/${locId}/qrcode`, undefined, 'gerar QR Code'); return { copyPaste: j.qrcode ?? null, imageDataUrl: j.imagemQrcode ?? null }; };
  async function refund({ endToEndId, refundId, amountCents }) {
    need(/^[A-Za-z0-9]{32}$/.test(endToEndId ?? ''), 'BAD_REQUEST', 'endToEndId inválido'); need(/^[a-zA-Z0-9]{1,35}$/.test(refundId ?? ''), 'BAD_REQUEST', 'id da devolução inválido');
    const j = await call('PUT', `/v2/pix/${endToEndId}/devolucao/${refundId}`, { valor: cents2dec(amountCents) }, 'devolver Pix');
    return { refundId: j.id ?? refundId, status: j.status ?? 'EM_PROCESSAMENTO', amountCents: dec2cents(j.valor ?? cents2dec(amountCents)) };
  }
  // webhookUrl DEVE ser https e conter ?hmac=<segredo>&ignorar= ; skipMtls só se o servidor não validar o certificado da Efí.
  async function configureWebhook({ webhookUrl, skipMtls = false }) {
    need(/^https:\/\/[^\s]+$/.test(webhookUrl ?? ''), 'BAD_REQUEST', 'webhook exige https'); need(/[?&]hmac=[A-Za-z0-9_-]{16,}/.test(webhookUrl), 'BAD_REQUEST', 'inclua ?hmac=<segredo>&ignorar= na URL');
    await call('PUT', `/v2/webhook/${encodeURIComponent(pixKey)}`, { webhookUrl }, 'registrar webhook Pix', { 'x-skip-mtls-checking': String(Boolean(skipMtls)) }); return { registered: true, skipMtls: Boolean(skipMtls) };
  }
  const ping = async () => { await getToken(); return { authenticated: true }; };
  return { provider: 'efi-pix', environment, ping, createCharge, getCharge, qrCode, refund, configureWebhook };
}
// Webhook Pix: validação em duas camadas (IP de origem + hmac na URL, comparação em tempo constante). O resultado é só um AVISO: confirme com getCharge.
export function verifyPixWebhook({ query, sourceIp }, secret, { requireIp = true } = {}) {
  if (typeof secret !== 'string' || !secret) return false;
  const given = String(query?.hmac ?? ''), a = Buffer.from(given), b = Buffer.from(secret);
  const okHmac = a.length === b.length && timingSafeEqual(a, b);
  return okHmac && (!requireIp || sourceIp === WEBHOOK_SENDER_IP);
}
export function parsePixWebhook(raw) {
  let j; try { j = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { throw bad('BAD_REQUEST', 'webhook inválido'); }
  need(Array.isArray(j?.pix), 'BAD_REQUEST', 'webhook sem lista pix');
  return j.pix.map((p) => ({ endToEndId: p.endToEndId, txid: p.txid ?? null, amountCents: dec2cents(p.valor), at: p.horario ?? null, dedupeKey: `pix:${p.endToEndId}`, needsConfirmation: true }));
}
export function createEfiCobrancas({ environment, clientId, clientSecret, transport, clock = Date.now } = {}) {
  need(HOSTS.cobrancas[environment], 'BAD_REQUEST', 'ambiente deve ser sandbox ou production');
  need(typeof clientId === 'string' && clientId && typeof clientSecret === 'string' && clientSecret, 'EXTERNAL_BLOCKED', 'credenciais Efí ausentes no cofre');
  const base = HOSTS.cobrancas[environment];
  const getToken = tokenCache(async () => { const r = await request(transport, base + '/v1/authorize', { method: 'POST', headers: { Authorization: basic(clientId, clientSecret), 'Content-Type': 'application/json' }, body: { grant_type: 'client_credentials' } }); if (!r.ok || !r.json?.access_token) throw failure(r, 'autenticação Efí Cobranças'); return r.json; }, clock);
  const call = async (method, path, body, what) => { const t = await getToken(); const r = await request(transport, base + path, { method, headers: { Authorization: `Bearer ${t}`, Accept: 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) }, body }); if (!r.ok) throw failure(r, what); return r.json; };
  const items = (list) => { need(Array.isArray(list) && list.length > 0, 'BAD_REQUEST', 'itens obrigatórios'); return list.map((i, k) => { need(i.name && Number.isInteger(i.amount) && i.amount >= 1 && Number.isInteger(i.valueCents) && i.valueCents >= 1, 'BAD_REQUEST', `item ${k + 1} inválido`); return { name: String(i.name).slice(0, 255), value: i.valueCents, amount: i.amount }; }); };
  const meta = (customId, notificationUrl) => { const m = {}; if (customId) m.custom_id = String(customId).slice(0, 36); if (notificationUrl) { need(/^https:\/\//.test(notificationUrl), 'BAD_REQUEST', 'notification_url exige https'); m.notification_url = notificationUrl; } return Object.keys(m).length ? { metadata: m } : {}; };
  const customer = (c) => { const d = digits(c?.document); need(c?.name && d.length === 11, 'BAD_REQUEST', 'cliente: nome e CPF obrigatórios'); const p = digits(c.phone); return { name: String(c.name).slice(0, 255), cpf: d, ...(c.email ? { email: String(c.email).slice(0, 255) } : {}), ...(p.length >= 10 ? { phone_number: p } : {}) }; };
  const normCharge = (d) => ({ chargeId: d.charge_id, state: CHARGE_STATE[d.status] ?? 'unknown', providerStatus: d.status, totalCents: d.total ?? null, barcode: d.barcode ?? null, link: d.link ?? d.billet_link ?? null, pdf: d.pdf?.charge ?? null, expireAt: d.expire_at ?? null, installments: d.installments ?? null });
  async function createBoleto({ items: it, customer: c, expireAt, message, customId, notificationUrl, shippingCents }) {
    need(/^\d{4}-\d{2}-\d{2}$/.test(expireAt ?? ''), 'BAD_REQUEST', 'vencimento AAAA-MM-DD obrigatório');
    const body = { items: items(it), ...(shippingCents ? { shippings: [{ name: 'Frete', value: shippingCents }] } : {}), ...meta(customId, notificationUrl), payment: { banking_billet: { customer: customer(c), expire_at: expireAt, ...(message ? { message: String(message).slice(0, 80) } : {}) } } };
    const j = await call('POST', '/v1/charge/one-step', body, 'criar boleto'); need(j?.data?.charge_id, 'EXTERNAL_RESULT_UNKNOWN', 'boleto sem charge_id: confira no painel antes de repetir', { unknown: true }); return normCharge(j.data);
  }
  // payment_token é gerado no NAVEGADOR pelo script da Efí; o servidor nunca vê número de cartão.
  async function createCardCharge({ items: it, customer: c, paymentToken, installments = 1, billingAddress, customId, notificationUrl, shippingCents }) {
    need(typeof paymentToken === 'string' && paymentToken.length >= 16, 'BAD_REQUEST', 'payment_token do navegador obrigatório'); need(Number.isInteger(installments) && installments >= 1 && installments <= 12, 'BAD_REQUEST', 'parcelas inválidas');
    const a = billingAddress; need(a?.street && a.number && a.neighborhood && /^\d{8}$/.test(digits(a.zipcode)) && a.city && /^[A-Z]{2}$/.test(String(a.state ?? '').toUpperCase()), 'BAD_REQUEST', 'endereço de cobrança incompleto');
    const body = { items: items(it), ...(shippingCents ? { shippings: [{ name: 'Frete', value: shippingCents }] } : {}), ...meta(customId, notificationUrl), payment: { credit_card: { installments, payment_token: paymentToken, billing_address: { street: a.street, number: String(a.number), neighborhood: a.neighborhood, zipcode: digits(a.zipcode), city: a.city, state: String(a.state).toUpperCase() }, customer: customer(c) } } };
    const j = await call('POST', '/v1/charge/one-step', body, 'cobrar cartão'); need(j?.data?.charge_id, 'EXTERNAL_RESULT_UNKNOWN', 'cobrança sem charge_id: confira no painel antes de repetir', { unknown: true }); return normCharge(j.data);
  }
  const getCharge = async (id) => { need(Number.isInteger(id), 'BAD_REQUEST', 'charge_id inválido'); const j = await call('GET', `/v1/charge/${id}`, undefined, 'consultar cobrança'); return normCharge({ ...j.data, charge_id: j.data?.charge_id }); };
  const cancelCharge = async (id) => { need(Number.isInteger(id), 'BAD_REQUEST', 'charge_id inválido'); await call('PUT', `/v1/charge/${id}/cancel`, undefined, 'cancelar cobrança'); return { chargeId: id, canceled: true }; };
  // Notificação = POST com token (campo "notification"). Consultamos o token; só o resultado dessa consulta vale.
  async function resolveNotification(token) {
    need(/^[A-Za-z0-9-]{10,80}$/.test(token ?? ''), 'BAD_REQUEST', 'token de notificação inválido');
    const j = await call('GET', `/v1/notification/${encodeURIComponent(token)}`, undefined, 'consultar notificação'); need(Array.isArray(j?.data), 'EXTERNAL_REJECTED', 'notificação sem dados');
    const byCharge = new Map(); for (const e of j.data) { const id = e.identifiers?.charge_id; if (id == null) continue; const prev = byCharge.get(id); if (!prev || (e.created_at ?? '') >= (prev.createdAt ?? '')) byCharge.set(id, { chargeId: id, customId: e.custom_id ?? null, state: CHARGE_STATE[e.status?.current] ?? 'unknown', providerStatus: e.status?.current, previous: e.status?.previous ?? null, createdAt: e.created_at ?? '', valueCents: e.value ?? null }); }
    return [...byCharge.values()]; // percorre todo o array: a última posição não é garantidamente a mais recente
  }
  const ping = async () => { await getToken(); return { authenticated: true }; };
  return { provider: 'efi-cobrancas', environment, ping, createBoleto, createCardCharge, getCharge, cancelCharge, resolveNotification };
}

// Getnet (Santander) — API e-commerce v1 (Plataforma Digital): token OAuth, vault de cartão, crédito (autorização/captura), Pix, boleto, cancelamento e consulta.
// ATENÇÃO HOMOLOGAÇÃO: os campos de corpo e os status seguem os SDKs oficiais/abertos (seller_id, amount, order, customer, credit{...}; PENDING/APPROVED/AUTHORIZED/CONFIRMED/DENIED/CANCELED/WAITING).
// A documentação oficial da Getnet é renderizada por JavaScript e não pôde ser lida integralmente: por isso TODOS os caminhos ficam em `paths` e podem ser corrigidos
// por configuração na homologação (sandbox com credenciais reais) sem nova versão do código. Nada daqui é considerado homologado.
import { bad, need, digits, request, failure, form, basic } from './http.js';
export const HOSTS = Object.freeze({ sandbox: 'https://api-sandbox.getnet.com.br', homologacao: 'https://api-homologacao.getnet.com.br', production: 'https://api.getnet.com.br' });
export const DEFAULT_PATHS = Object.freeze({
  auth: '/auth/oauth/v2/token', cardToken: '/v1/tokens/card', credit: '/v1/payments/credit', capture: '/v1/payments/credit/{payment_id}/confirm',
  cancel: '/v1/payments/cancel/request', pix: '/v1/payments/qrcode/pix', boleto: '/v1/payments/boleto', get: '/v1/payments/{payment_id}',
});
const STATE = { PENDING: 'pending', WAITING: 'pending', AUTHORIZED: 'authorized', APPROVED: 'paid', CONFIRMED: 'paid', DENIED: 'denied', CANCELED: 'canceled', CANCELLED: 'canceled', ERROR: 'denied' };
export const stateOf = (s) => STATE[String(s ?? '').toUpperCase()] ?? 'unknown';
const cut = (s, n) => String(s ?? '').trim().slice(0, n);
const fill = (p, id) => p.replace('{payment_id}', encodeURIComponent(id));

export function createGetnet({ environment, clientId, clientSecret, sellerId, transport, paths = {}, clock = Date.now } = {}) {
  need(HOSTS[environment], 'BAD_REQUEST', 'ambiente deve ser sandbox, homologacao ou production');
  need(clientId && clientSecret && sellerId, 'EXTERNAL_BLOCKED', 'client_id, client_secret e seller_id da Getnet ausentes no cofre');
  need(/^[0-9a-f-]{20,40}$/i.test(sellerId), 'BAD_REQUEST', 'seller_id inválido');
  const P = { ...DEFAULT_PATHS, ...paths }; for (const [k, v] of Object.entries(P)) need(/^\/[A-Za-z0-9/_{}.-]+$/.test(v), 'BAD_REQUEST', `caminho inválido: ${k}`);
  const base = HOSTS[environment]; let tok = null, exp = 0;
  const token = async () => {
    if (tok && clock() < exp - 60000) return tok;
    const r = await request(transport, base + P.auth, { method: 'POST', headers: { Authorization: basic(clientId, clientSecret), 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form({ scope: 'oob', grant_type: 'client_credentials' }) });
    if (!r.ok || !r.json?.access_token) throw failure(r, 'autenticação Getnet'); tok = r.json.access_token; exp = clock() + (Number(r.json.expires_in) || 3600) * 1000; return tok;
  };
  // seller_id vai no cabeçalho E no corpo, como nos SDKs. Idempotência: o order_id do pedido é a chave de reconciliação.
  const call = async (method, path, body, what, { allow = [] } = {}) => { const t = await token(); const r = await request(transport, base + path, { method, headers: { Authorization: `Bearer ${t}`, seller_id: sellerId, 'Content-Type': 'application/json; charset=utf-8', Accept: 'application/json' }, body }); if (!r.ok && !allow.includes(r.status)) throw failure(r, what); return r; };
  const amount = (c) => { need(Number.isSafeInteger(c) && c >= 100 && c <= 99999999, 'BAD_REQUEST', 'valor em centavos inválido (mínimo R$ 1,00)'); return c; };
  const orderId = (id) => { need(/^[A-Za-z0-9_-]{1,36}$/.test(id ?? ''), 'BAD_REQUEST', 'order_id inválido (até 36 caracteres)'); return id; };
  const addr = (a) => { need(a?.street && a.city && /^[A-Za-z]{2}$/.test(a.state ?? '') && /^\d{8}$/.test(digits(a.postalCode)), 'BAD_REQUEST', 'endereço incompleto'); return { street: cut(a.street, 100), number: cut(a.number || 'S/N', 10), complement: cut(a.complement ?? '', 100), district: cut(a.district || 'NA', 100), city: cut(a.city, 80), state: a.state.toUpperCase(), country: 'Brasil', postal_code: digits(a.postalCode) }; };
  const customer = (c, { withAddress = true } = {}) => { const d = digits(c?.document); need(c?.id && c.firstName && c.lastName && c.email && (d.length === 11 || d.length === 14), 'BAD_REQUEST', 'cliente: id, nome, sobrenome, e-mail e CPF/CNPJ são obrigatórios');
    return { customer_id: cut(c.id, 100), first_name: cut(c.firstName, 100), last_name: cut(c.lastName, 100), name: cut(`${c.firstName} ${c.lastName}`, 100), email: cut(c.email, 100), document_type: d.length === 11 ? 'CPF' : 'CNPJ', document_number: d, ...(digits(c.phone) ? { phone_number: digits(c.phone) } : {}), ...(withAddress && c.address ? { billing_address: addr(c.address) } : {}) }; };
  const result = (j) => ({ paymentId: j.payment_id ?? null, orderId: j.order_id ?? null, state: stateOf(j.status), providerStatus: j.status ?? null, amountCents: j.amount ?? null, authorizationCode: j.credit?.authorization_code ?? null, reason: j.credit?.reason_message ?? null, receivedAt: j.received_at ?? null });

  // O número do cartão só passa aqui para virar token (PCI: tokenização na hora, nunca persistido). Prefira tokenizar no cliente quando a Getnet liberar.
  async function tokenizeCard({ cardNumber, customerId }) { need(/^\d{13,19}$/.test(digits(cardNumber)), 'BAD_REQUEST', 'número de cartão inválido'); const r = await call('POST', P.cardToken, { card_number: digits(cardNumber), customer_id: cut(customerId, 100) }, 'tokenizar cartão'); need(r.json?.number_token, 'EXTERNAL_REJECTED', 'sem token de cartão'); return { numberToken: r.json.number_token }; }
  async function authorizeCredit({ orderId: oid, amountCents, installments = 1, customer: c, card, capture = true, softDescriptor, device }) {
    need(Number.isInteger(installments) && installments >= 1 && installments <= 12, 'BAD_REQUEST', 'parcelas inválidas');
    need(card?.numberToken && card.holderName && card.securityCode && card.brand && /^\d{2}$/.test(card.expirationMonth ?? '') && /^\d{2}$/.test(card.expirationYear ?? ''), 'BAD_REQUEST', 'cartão incompleto (token, nome, CVV, bandeira, mês e ano AA)');
    const body = { seller_id: sellerId, amount: amount(amountCents), currency: 'BRL', order: { order_id: orderId(oid), sales_tax: 0, product_type: 'physical_goods' }, customer: customer(c),
      ...(device?.ip ? { device: { ip_address: device.ip, ...(device.id ? { device_id: cut(device.id, 80) } : {}) } } : {}),
      credit: { delayed: !capture, save_card_data: false, transaction_type: 'FULL', number_installments: installments, ...(softDescriptor ? { soft_descriptor: cut(softDescriptor, 22) } : {}), card: { number_token: card.numberToken, cardholder_name: cut(card.holderName, 26), security_code: card.securityCode, brand: card.brand, expiration_month: card.expirationMonth, expiration_year: card.expirationYear } } };
    const r = await call('POST', P.credit, body, 'autorizar crédito', { allow: [402] }); const out = result(r.json ?? {});
    if (!r.ok) return { ...out, state: out.state === 'unknown' ? 'denied' : out.state, declined: true };
    need(out.paymentId, 'EXTERNAL_RESULT_UNKNOWN', 'sem payment_id: consulte pelo order_id antes de repetir', { unknown: true }); return out;
  }
  const captureCredit = async (paymentId, amountCents) => { need(paymentId, 'BAD_REQUEST', 'payment_id obrigatório'); return result((await call('POST', fill(P.capture, paymentId), { amount: amount(amountCents) }, 'capturar crédito')).json ?? {}); };
  async function createPix({ orderId: oid, amountCents, customerId }) { const r = await call('POST', P.pix, { amount: amount(amountCents), currency: 'BRL', order_id: orderId(oid), customer_id: cut(customerId, 100) }, 'gerar Pix'); const j = r.json ?? {}; const qr = j.additional_data?.qr_code ?? j.qr_code ?? j.pix?.qr_code ?? null; need(j.payment_id && qr, 'EXTERNAL_RESULT_UNKNOWN', 'Pix sem payment_id/QR: consulte pelo order_id antes de repetir', { unknown: true }); return { ...result(j), copyPaste: qr, transactionId: j.additional_data?.transaction_id ?? null }; }
  async function createBoleto({ orderId: oid, amountCents, customer: c, expirationDate, documentNumber, instructions, provider = 'santander' }) {
    need(/^\d{2}\/\d{2}\/\d{4}$/.test(expirationDate ?? ''), 'BAD_REQUEST', 'vencimento DD/MM/AAAA obrigatório');
    const body = { seller_id: sellerId, amount: amount(amountCents), currency: 'BRL', order: { order_id: orderId(oid), sales_tax: 0, product_type: 'physical_goods' }, customer: customer(c), boleto: { document_number: cut(documentNumber ?? oid, 15), expiration_date: expirationDate, instructions: cut(instructions ?? 'Não receber após o vencimento', 200), provider } };
    const j = (await call('POST', P.boleto, body, 'gerar boleto')).json ?? {}; need(j.payment_id, 'EXTERNAL_RESULT_UNKNOWN', 'boleto sem payment_id: confira antes de repetir', { unknown: true });
    return { ...result(j), barcode: j.boleto?.barcode ?? null, typefulLine: j.boleto?.typeful_line ?? null, link: j.boleto?.boleto_html ?? j.boleto?._links?.[0]?.href ?? null };
  }
  const cancel = async (paymentId, amountCents) => { need(paymentId, 'BAD_REQUEST', 'payment_id obrigatório'); const j = (await call('POST', P.cancel, { payment_id: paymentId, cancel_amount: amount(amountCents) }, 'cancelar/estornar')).json ?? {}; return { paymentId, state: stateOf(j.status), providerStatus: j.status ?? null, cancelRequestId: j.cancel_request_id ?? null }; };
  // Confirmação de pagamento = consulta autenticada. Callback da Getnet NÃO credita nada por si.
  const status = async (paymentId) => { need(paymentId, 'BAD_REQUEST', 'payment_id obrigatório'); const j = (await call('GET', fill(P.get, paymentId), undefined, 'consultar pagamento')).json ?? {}; return result({ payment_id: paymentId, ...j, status: j.status ?? j.payment?.status }); };
  const ping = async () => { await token(); return { authenticated: true }; };
  return { provider: 'getnet', environment, ping, tokenizeCard, authorizeCredit, captureCredit, createPix, createBoleto, cancel, status };
}
// Callback da Getnet: sem assinatura publicada que tenhamos conseguido confirmar. Tratamos como AVISO e exigimos consulta (status) antes de qualquer efeito.
export function parseCallback(raw) {
  let j; try { j = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { throw bad('BAD_REQUEST', 'callback inválido'); }
  need(j && typeof j === 'object' && (j.payment_id || j.order_id), 'BAD_REQUEST', 'callback sem identificador');
  return { paymentId: j.payment_id ?? null, orderId: j.order_id ?? null, hintedState: stateOf(j.status), needsConfirmation: true, dedupeKey: `getnet:${j.payment_id ?? j.order_id}:${j.status ?? ''}` };
}

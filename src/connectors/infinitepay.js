// InfinitePay (CloudWalk) — Checkout Integrado: o NOSSO checkout monta o pedido; a InfinitePay só recebe o pagamento numa página dela e aplica as regras da conta.
// Fonte: https://www.infinitepay.io/checkout-documentacao (POST /links e POST /payment_check). Não existe ambiente sandbox público: criar link não cobra ninguém,
// mas é uma chamada real; por isso o registro exige aprovação explícita de produção. O webhook NÃO tem assinatura: "pago" só sai do /payment_check.
import { bad, need, digits, request, failure } from './http.js';
export const BASE = 'https://api.checkout.infinitepay.io';
const cut = (s, n) => String(s ?? '').trim().slice(0, n);
const NSU = /^[A-Za-z0-9_.-]{1,64}$/;

export function createInfinitePay({ handle, apiKey, transport } = {}) {
  need(/^[A-Za-z0-9_.-]{2,40}$/.test(String(handle ?? '')), 'EXTERNAL_BLOCKED', 'handle (InfiniteTag, sem "$") da InfinitePay ausente ou inválido');
  need(apiKey === undefined || /^inchk_[A-Za-z0-9_-]{8,200}$/.test(apiKey), 'BAD_REQUEST', 'chave de API deve começar com inchk_');
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json', ...(apiKey ? { 'X-Api-Key': apiKey } : {}) };

  // Somente leitura: a raiz responde 200 "OK". Não autentica nada e não cria link.
  async function ping() { const r = await request(transport, BASE + '/', { method: 'GET' }); return { reachable: r.ok, authenticated: null, hasApiKey: Boolean(apiKey) }; }

  async function createLink({ orderNsu, items, redirectUrl, webhookUrl, customer, address, options } = {}) {
    need(NSU.test(orderNsu ?? ''), 'BAD_REQUEST', 'order_nsu inválido (letras, números, _ . -, até 64)');
    need(Array.isArray(items) && items.length >= 1 && items.length <= 100, 'BAD_REQUEST', 'informe de 1 a 100 itens');
    const its = items.map((i) => { need(Number.isInteger(i?.quantity) && i.quantity >= 1 && Number.isSafeInteger(i.priceCents) && i.priceCents >= 1 && cut(i.description, 200), 'BAD_REQUEST', 'item inválido (quantidade, preço em centavos, descrição)'); return { quantity: i.quantity, price: i.priceCents, description: cut(i.description, 200) }; });
    for (const [k, u] of [['redirectUrl', redirectUrl], ['webhookUrl', webhookUrl]]) if (u !== undefined) need(/^https:\/\/[^\s]+$/.test(u), 'BAD_REQUEST', `${k} deve ser https`);
    const body = { handle, order_nsu: orderNsu, items: its, ...(redirectUrl ? { redirect_url: redirectUrl } : {}), ...(webhookUrl ? { webhook_url: webhookUrl } : {}) };
    if (customer) body.customer = { ...(customer.name ? { name: cut(customer.name, 100) } : {}), ...(customer.email ? { email: cut(customer.email, 100) } : {}), ...(digits(customer.phone) ? { phone_number: '+' + (digits(customer.phone).startsWith('55') ? '' : '55') + digits(customer.phone) } : {}) };
    if (address) body.address = { cep: digits(address.postalCode), street: cut(address.street, 100), number: cut(address.number, 10), neighborhood: cut(address.district, 100), city: cut(address.city, 80), state: cut(address.state, 2).toUpperCase(), ...(address.complement ? { complement: cut(address.complement, 100) } : {}) };
    if (options) { need(apiKey, 'EXTERNAL_BLOCKED', 'opções avançadas exigem a chave de API (inchk_) no cofre'); body.options = options; }
    const r = await request(transport, BASE + '/links', { method: 'POST', headers, body });
    if (!r.ok) throw failure(r, 'criar link InfinitePay');
    const url = [r.json?.url, r.json?.checkout_url, r.json?.link, r.json?.checkoutUrl, r.json?.data?.url].find((u) => typeof u === 'string');
    // A resposta de /links não é documentada por inteiro: sem URL https da InfinitePay, o resultado é incerto (o link pode ter sido criado).
    if (!url || !/^https:\/\/([a-z0-9-]+\.)*infinitepay\.io\//i.test(url)) throw bad('EXTERNAL_RESULT_UNKNOWN', 'resposta sem URL de checkout reconhecida: confira no painel da InfinitePay antes de repetir', { unknown: true });
    return { orderNsu, checkoutUrl: url };
  }

  // Única fonte de "pago". Exige os quatro identificadores (order_nsu sozinho não basta, segundo a documentação).
  async function checkPayment({ orderNsu, transactionNsu, slug, expectedCents } = {}) {
    need(NSU.test(orderNsu ?? '') && NSU.test(transactionNsu ?? '') && NSU.test(slug ?? ''), 'BAD_REQUEST', 'order_nsu, transaction_nsu e slug são obrigatórios');
    const r = await request(transport, BASE + '/payment_check', { method: 'POST', headers, body: { handle, order_nsu: orderNsu, transaction_nsu: transactionNsu, slug } });
    if (!r.ok) throw failure(r, 'consultar pagamento InfinitePay');
    const j = r.json ?? {};
    const amountOk = expectedCents === undefined || (Number.isSafeInteger(j.paid_amount) && j.paid_amount >= expectedCents);
    const paid = j.success === true && j.paid === true && amountOk;
    return { state: paid ? 'paid' : 'pending', paid, amountCents: j.amount ?? null, paidAmountCents: j.paid_amount ?? null, installments: j.installments ?? null, captureMethod: j.capture_method ?? null, amountMismatch: j.paid === true && !amountOk };
  }
  return { provider: 'infinitepay', ping, createLink, checkPayment };
}

export const WEBHOOK_EVENTS = Object.freeze(['created', 'paid', 'settled', 'canceled', 'refunded', 'payment_failed']);
const HINT = { paid: 'paid', settled: 'paid', created: 'pending', canceled: 'canceled', refunded: 'refunded', payment_failed: 'denied' };
// Sem assinatura: o conteúdo é só um aviso. Nunca marcar como pago a partir daqui — confirmar com checkPayment.
export function parseWebhook(raw) {
  let j; try { j = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { throw bad('BAD_REQUEST', 'webhook InfinitePay não é JSON'); }
  need(j && typeof j === 'object' && j.order_nsu, 'BAD_REQUEST', 'webhook InfinitePay sem order_nsu');
  const ev = String(j.event ?? j.status ?? 'paid').toLowerCase();
  return { orderNsu: String(j.order_nsu), transactionNsu: j.transaction_nsu ?? null, slug: j.invoice_slug ?? j.slug ?? null, amountCents: j.amount ?? null, paidAmountCents: j.paid_amount ?? null, installments: j.installments ?? null, captureMethod: j.capture_method ?? null, receiptUrl: j.receipt_url ?? null, event: ev, hintedState: HINT[ev] ?? 'unknown', needsConfirmation: true, dedupeKey: `infinitepay:${j.order_nsu}:${j.transaction_nsu ?? '-'}:${ev}` };
}
// Retorno do comprador (redirect_url): também é só dica; traz os identificadores para o /payment_check.
export function parseRedirect(query) {
  const q = query instanceof URLSearchParams ? Object.fromEntries(query) : { ...(query ?? {}) };
  need(q.order_nsu, 'BAD_REQUEST', 'retorno sem order_nsu');
  return { orderNsu: String(q.order_nsu), transactionNsu: q.transaction_nsu ?? null, slug: q.slug ?? null, captureMethod: q.capture_method ?? null, receiptUrl: q.receipt_url ?? null, needsConfirmation: true };
}

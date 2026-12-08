// SuperFrete — API v0 (https://developers.superfrete.com). Cotação, etiqueta, pagamento com saldo, impressão, consulta, cancelamento e webhook.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { bad, need, digits, request, failure } from './http.js';
export const BASES = Object.freeze({ sandbox: 'https://sandbox.superfrete.com', production: 'https://api.superfrete.com' });
export const SERVICES = Object.freeze({ 1: 'PAC', 2: 'SEDEX', 17: 'Mini Envios', 3: 'Jadlog', 31: 'Loggi', 33: 'J&T' });
export const WEBHOOK_EVENTS = Object.freeze(['order.created', 'order.released', 'order.generated', 'order.posted', 'order.delivered', 'order.cancelled', 'tracking.updated']);
const PRIVATE = [3, 31, 33]; // exigem >=1cm por lado e documento do destinatário
const cut = (s, n) => String(s ?? '').trim().slice(0, n);
const dim = (p, label) => { need(p && ['height', 'width', 'length', 'weight'].every((k) => typeof p[k] === 'number' && Number.isFinite(p[k]) && p[k] > 0 && p[k] <= 300), 'BAD_REQUEST', `${label}: altura, largura, comprimento (cm) e peso (kg) positivos são obrigatórios`); return { height: p.height, width: p.width, length: p.length, weight: p.weight }; };
const cep8 = (x, l) => { const d = digits(x); need(d.length === 8, 'BAD_REQUEST', `${l}: CEP deve ter 8 dígitos`); return d; };
const codes = (s) => { const a = (Array.isArray(s) ? s : String(s ?? '').split(',')).map((x) => Number(String(x).trim())); need(a.length > 0 && a.every((x) => SERVICES[x]), 'BAD_REQUEST', 'serviços válidos: 1,2,17,3,31,33'); return a; };

export function createSuperFrete({ environment, token, userAgent, transport, platform = 'Tentacle Commerce' } = {}) {
  need(BASES[environment], 'BAD_REQUEST', 'ambiente deve ser sandbox ou production');
  need(typeof token === 'string' && token.length >= 8, 'EXTERNAL_BLOCKED', 'token SuperFrete ausente no cofre');
  need(/^[^()]+ \([^()@\s]+@[^()@\s]+\)$/.test(userAgent ?? ''), 'BAD_REQUEST', 'User-Agent deve seguir "App (email)"');
  const base = BASES[environment];
  const H = (json = true) => ({ Authorization: `Bearer ${token}`, 'User-Agent': userAgent, Accept: 'application/json', ...(json ? { 'Content-Type': 'application/json' } : {}) });
  const call = async (method, path, body, what) => { const r = await request(transport, base + path, { method, headers: H(body !== undefined), body }); if (!r.ok) throw Object.assign(failure(r, what), { providerMessage: r.json?.message ?? null }); return r; };

  async function quote({ fromCep, toCep, services, package: pkg, products, insuranceValue }) {
    const svc = codes(services); const body = { from: { postal_code: cep8(fromCep, 'origem') }, to: { postal_code: cep8(toCep, 'destino') }, services: svc.join(',') };
    if (pkg) body.package = dim(pkg, 'pacote');
    else { need(Array.isArray(products) && products.length > 0, 'BAD_REQUEST', 'informe package ou products'); body.products = products.map((p, i) => ({ quantity: (need(Number.isInteger(p.quantity) && p.quantity >= 1, 'BAD_REQUEST', `produto ${i + 1}: quantidade inválida`), p.quantity), ...dim(p, `produto ${i + 1}`) })); }
    if (svc.some((c) => PRIVATE.includes(c))) for (const d of [body.package ?? {}, ...(body.products ?? [])]) for (const k of ['height', 'width', 'length']) if (k in d) need(d[k] >= 1, 'BAD_REQUEST', 'Jadlog/Loggi/J&T exigem pelo menos 1 cm por lado');
    if (insuranceValue != null) { need(typeof insuranceValue === 'number' && insuranceValue > 0, 'BAD_REQUEST', 'valor declarado inválido'); body.options = { insurance_value: insuranceValue, use_insurance_value: true }; }
    const rates = (await call('POST', '/api/v0/calculator', body, 'cotação SuperFrete')).json;
    need(Array.isArray(rates), 'EXTERNAL_REJECTED', 'resposta de cotação inválida');
    const options = [], skipped = [];
    for (const x of rates) {
      const price = String(x?.price ?? ''), days = Number(x?.delivery_time);
      if (!x || x.error || x.has_error || x.id == null || typeof x.name !== 'string' || !/^\d+(\.\d{1,2})?$/.test(price) || !Number.isInteger(days) || days < 0) { skipped.push({ id: x?.id ?? null, reason: String(x?.error ?? 'cotação incompleta').slice(0, 120) }); continue; }
      options.push({ service: Number(x.id), name: x.name, carrier: x.company?.name ?? null, cents: Math.round(Number(price) * 100), days, source: 'superfrete' });
    }
    return { provider: 'superfrete', environment, options: options.sort((a, b) => a.cents - b.cents), skipped };
  }
  const party = (x, role, svc) => {
    need(x && typeof x === 'object', 'BAD_REQUEST', `${role}: dados obrigatórios`);
    let name = cut(x.name, 200); if (role === 'remetente' && name.split(/\s+/).length < 2) name += ' Loja';
    const o = { name: cut(name, 32), address: cut(x.address, 50), number: cut(x.number ?? '', 10), complement: cut(x.complement ?? '', 20), district: cut(x.district || 'NA', role === 'remetente' ? 60 : 50), city: cut(x.city, 50), state_abbr: String(x.state_abbr ?? x.state ?? '').toUpperCase(), postal_code: cep8(x.postal_code, role) };
    need(o.name && o.address && o.city && /^[A-Z]{2}$/.test(o.state_abbr), 'BAD_REQUEST', `${role}: nome, endereço, cidade e UF (2 letras) são obrigatórios`);
    if (x.email) o.email = cut(x.email, 100); if (x.phone) { const p = digits(x.phone); need(p.length === 10 || p.length === 11, 'BAD_REQUEST', `${role}: telefone deve ter 10 ou 11 dígitos`); o.phone = p; }
    if (role === 'destinatário' && x.document) { const d = digits(x.document); need(d.length === 11 || d.length === 14, 'BAD_REQUEST', 'CPF/CNPJ do destinatário inválido'); o.document = d; }
    return o;
  };
  // Cria a etiqueta (status pending, ainda não paga). Se a resposta se perder, NÃO repetir: aguarde o webhook order.created (ecoa as tags) ou confira no painel.
  async function createLabel({ service, from, to, volumes, products, invoiceAccessKey, invoiceNumber, tags = [], insuranceValue, receipt = false, ownHand = false }) {
    need(SERVICES[service], 'BAD_REQUEST', 'serviço inválido');
    const f = party(from, 'remetente', service), t = party(to, 'destinatário', service);
    if (PRIVATE.includes(service) || (products?.length)) need(t.document, 'BAD_REQUEST', 'CPF/CNPJ do destinatário é obrigatório para este serviço/declaração');
    if (service === 31) need(f.email, 'BAD_REQUEST', 'Loggi exige e-mail do remetente');
    if (service === 33) need(t.phone, 'BAD_REQUEST', 'J&T exige telefone do destinatário');
    const vol = dim(Array.isArray(volumes) ? volumes[0] : volumes, 'volume');
    if (PRIVATE.includes(service)) for (const k of ['height', 'width', 'length']) need(vol[k] >= 1, 'BAD_REQUEST', 'mínimo de 1 cm por lado');
    const options = { use_insurance_value: insuranceValue != null, receipt: Boolean(receipt), own_hand: Boolean(ownHand), tags: tags.map((x) => ({ tag: cut(x.tag, 60), ...(x.url ? { url: cut(x.url, 300) } : {}) })) };
    if (insuranceValue != null) { need(typeof insuranceValue === 'number' && insuranceValue > 0, 'BAD_REQUEST', 'valor declarado inválido'); options.insurance_value = insuranceValue; }
    const body = { from: f, to: t, service, volumes: vol, options, platform };
    if (products?.length) { need(!invoiceAccessKey, 'BAD_REQUEST', 'use declaração de conteúdo OU nota fiscal, não ambas'); body.products = products.map((p, i) => ({ name: cut(p.name, 120), quantity: (need(Number.isInteger(p.quantity) && p.quantity >= 1, 'BAD_REQUEST', `item ${i + 1}: quantidade inválida`), p.quantity), unitary_value: (need(typeof p.unitaryValue === 'number' && p.unitaryValue > 0, 'BAD_REQUEST', `item ${i + 1}: valor inválido`), p.unitaryValue) })); }
    else { need(service !== 3, 'BAD_REQUEST', 'Jadlog não aceita NF-e: use declaração de conteúdo'); need(/^\d{44}$/.test(invoiceAccessKey ?? ''), 'BAD_REQUEST', 'informe products (declaração) ou a chave de 44 dígitos da NF-e'); options.invoice = { number: invoiceAccessKey, ...(invoiceNumber ? { key: String(invoiceNumber) } : {}) }; }
    const r = (await call('POST', '/api/v0/cart', body, 'criar etiqueta SuperFrete')).json;
    need(r && typeof r.id === 'string' && r.id, 'EXTERNAL_RESULT_UNKNOWN', 'resposta sem id de etiqueta: confira no painel antes de repetir', { unknown: true });
    return { id: r.id, protocol: r.protocol ?? null, priceCents: typeof r.price === 'number' ? Math.round(r.price * 100) : null, status: r.status ?? 'pending' };
  }
  // Paga com saldo da carteira. "Pedido já comprado." é sucesso idempotente. Saldo insuficiente é erro de negócio (recarregar por Pix no painel).
  async function pay(orderId) {
    need(typeof orderId === 'string' && orderId, 'BAD_REQUEST', 'id da etiqueta obrigatório');
    const r = await request(transport, base + '/api/v0/checkout', { method: 'POST', headers: H(), body: { orders: [orderId] } });
    if (r.status === 409) { const m = String(r.json?.message ?? r.json?.error ?? ''); if (/j[aá] comprado/i.test(m)) return { id: orderId, alreadyPaid: true }; throw bad(/saldo/i.test(m) ? 'INSUFFICIENT_BALANCE' : 'EXTERNAL_CONFLICT', m || 'conflito no pagamento', { http: 409 }); }
    if (!r.ok) throw failure(r, 'pagar etiqueta SuperFrete');
    const o = r.json?.purchase?.orders?.[0]; need(r.json?.success !== false && o, 'EXTERNAL_RESULT_UNKNOWN', 'pagamento sem confirmação: consulte a etiqueta antes de repetir', { unknown: true });
    return { id: o.id, alreadyPaid: false, purchaseId: r.json.purchase.id, status: r.json.purchase.status, priceCents: Math.round(Number(o.price) * 100), discountCents: Math.round(Number(o.discount ?? 0) * 100), tracking: o.tracking || null, printUrl: o.print?.url ?? null };
  }
  const printUrl = async (ids) => { need(Array.isArray(ids) && ids.length > 0, 'BAD_REQUEST', 'ids obrigatórios'); const j = (await call('POST', '/api/v0/tag/print', { orders: ids }, 'imprimir etiqueta')).json; need(j?.url, 'EXTERNAL_REJECTED', 'sem URL de impressão (a etiqueta precisa estar released)'); return { url: j.url }; };
  const order = async (id) => { const j = (await call('GET', `/api/v0/order/info/${encodeURIComponent(id)}`, undefined, 'consultar etiqueta')).json; return { id: j.id, status: j.status, tracking: j.tracking || null, priceCents: j.price == null ? null : Math.round(Number(j.price) * 100), printUrl: j.print?.url ?? null, postedAt: j.posted_at ?? null, tags: j.tags ?? [], raw: undefined }; };
  const list = async ({ status, page = 1, perPage = 20 } = {}) => { const q = new URLSearchParams({ page: String(page), per_page: String(perPage), ...(status ? { status } : {}) }); return (await call('GET', `/api/v0/me/orders?${q}`, undefined, 'listar etiquetas')).json; };
  async function cancel(id, description) { need(typeof description === 'string' && description.trim(), 'BAD_REQUEST', 'motivo obrigatório'); const r = await request(transport, base + '/api/v0/order/cancel', { method: 'POST', headers: H(), body: { order: { id, description: cut(description, 200) } } }); if (r.status === 409) throw bad('NOT_CANCELABLE', 'etiqueta já postada, entregue ou cancelada', { http: 409 }); if (!r.ok) throw failure(r, 'cancelar etiqueta'); return { id, canceled: r.json?.[id]?.canceled === true, refund: 'assíncrono, volta para a carteira' }; }
  const account = async () => { const j = (await call('GET', '/api/v0/user', undefined, 'consultar conta')).json; return { balance: j.balance, shipmentsAvailable: j.limits?.shipments_available ?? null }; };
  const servicesInfo = async () => (await call('GET', '/api/v0/services/info', undefined, 'regras dos serviços')).json;
  const webhooks = {
    create: async ({ name, url, events }) => { need(/^https?:\/\//.test(url ?? '') && events?.every((e) => WEBHOOK_EVENTS.includes(e)) && events.length > 0, 'BAD_REQUEST', 'url pública e eventos válidos são obrigatórios'); const j = (await call('POST', '/api/v0/webhook', { name: cut(name, 60), url, events }, 'criar webhook')).json; return { id: j.id, secretToken: j.secret_token }; /* secret_token só aparece aqui: grave no cofre */ },
    list: async () => (await call('GET', '/api/v0/webhook', undefined, 'listar webhooks')).json,
    remove: async (id) => { await call('DELETE', `/api/v0/webhook/${encodeURIComponent(id)}`, undefined, 'remover webhook'); return { id, removed: true }; },
  };
  const ping = async () => { const a = await account(); return { authenticated: true, balance: a.balance }; };
  return { provider: 'superfrete', environment, ping, quote, createLabel, pay, printUrl, order, list, cancel, account, servicesInfo, webhooks };
}
// Webhook: HMAC-SHA256 em hex sobre o CORPO BRUTO, chave = secret_token do app. Comparação em tempo constante.
export function verifyWebhook(rawBody, signature, secret) {
  if (typeof secret !== 'string' || !secret || typeof signature !== 'string') return false;
  const a = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('hex')), b = Buffer.from(signature.trim().toLowerCase());
  return a.length === b.length && timingSafeEqual(a, b);
}
const STATUS = { created: 'pending', released: 'released', generated: 'released', posted: 'posted', delivered: 'delivered', cancelled: 'canceled', canceled: 'canceled' };
export function parseWebhook(rawBody) {
  let j; try { j = JSON.parse(rawBody); } catch { throw bad('BAD_REQUEST', 'webhook inválido'); }
  need(WEBHOOK_EVENTS.includes(j?.event) && j.data, 'BAD_REQUEST', 'evento desconhecido');
  if (j.event === 'tracking.updated') return { event: j.event, orderId: String(j.data.order_id), trackingCode: j.data.code ?? null, carrierStatus: j.data.status ?? null, dedupeKey: `${j.event}:${j.data.order_id}:${j.data.code}:${j.data.status}` };
  const d = j.data;
  return { event: j.event, orderId: String(d.order_id ?? d.id), status: STATUS[d.status] ?? 'unknown', tracking: d.tracking ?? null, trackingUrl: d.tracking_url ?? null, tags: (d.tags ?? []).map((t) => ({ name: t.name, value: t.value })), dedupeKey: `${j.event}:${d.id}` };
}

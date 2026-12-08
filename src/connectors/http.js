// Base comum dos conectores de pagamento/frete. Nenhum conector abre rede sozinho: o chamador injeta `transport`
// (compatível com fetch). Sem transporte = EXTERNAL_BLOCKED. Credenciais chegam por parâmetro (vêm do cofre), nunca de entrada de usuário.
import https from 'node:https';
export const bad = (code, message, detail = {}) => Object.assign(new Error(message), { code, detail });
export const need = (cond, code, message, detail) => { if (!cond) throw bad(code, message, detail); };
export const digits = (x) => String(x ?? '').replace(/\D/g, '');
export const cents2dec = (c) => { need(Number.isSafeInteger(c) && c >= 0, 'BAD_REQUEST', 'valor em centavos inválido'); return `${Math.floor(c / 100)}.${String(c % 100).padStart(2, '0')}`; };
export const dec2cents = (v) => { const s = String(v ?? '').trim(); need(/^\d+(\.\d{1,2})?$/.test(s), 'BAD_REQUEST', 'valor decimal inválido'); const [i, f = ''] = s.split('.'); return Number(i) * 100 + Number(f.padEnd(2, '0')); };
export const form = (o) => new URLSearchParams(o).toString();
export const basic = (id, secret) => 'Basic ' + Buffer.from(`${id}:${secret}`).toString('base64');

// Chamada única, sem redirecionamento, com tempo limite. Resultado ambíguo (timeout/rede) NUNCA é tratado como falha definitiva.
export async function request(transport, url, { method = 'GET', headers = {}, body, timeoutMs = 20000 } = {}) {
  need(typeof transport === 'function', 'EXTERNAL_BLOCKED', 'transporte externo não configurado');
  let res;
  try {
    res = await transport(url, { method, headers, body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw bad('EXTERNAL_RESULT_UNKNOWN', e?.name === 'TimeoutError' ? 'tempo esgotado: resultado desconhecido, não repita automaticamente' : 'rede indisponível', { unknown: true });
  }
  const text = await res.text(); let json = null; try { json = text ? JSON.parse(text) : null; } catch { /* corpo não-JSON */ }
  return { status: res.status, ok: res.status >= 200 && res.status < 300, json, text, headers: res.headers };
}
export function failure(res, what) {
  const j = res.json ?? {};
  const msg = j.message ?? j.mensagem ?? j.error_description ?? j.error ?? j.nome ?? `HTTP ${res.status}`;
  const code = res.status === 401 || res.status === 403 ? 'EXTERNAL_UNAUTHORIZED' : res.status === 429 ? 'EXTERNAL_RATE_LIMITED' : res.status >= 500 ? 'EXTERNAL_UNAVAILABLE' : res.status === 409 ? 'EXTERNAL_CONFLICT' : 'EXTERNAL_REJECTED';
  return bad(code, `${what}: ${String(msg).slice(0, 200)}`, { http: res.status, retryable: res.status === 429 || res.status >= 500, fields: j.errors ?? j.details ?? null });
}

// Transporte mTLS (Efí Pix exige certificado cliente em TODAS as chamadas, inclusive o token). Sem dependências externas.
export function mtlsTransport({ pfx, passphrase = '', cert, key, ca } = {}) {
  need(pfx || (cert && key), 'EXTERNAL_BLOCKED', 'certificado cliente ausente');
  const agent = new https.Agent({ pfx, passphrase, cert, key, ca, minVersion: 'TLSv1.2', keepAlive: false });
  return (url, init = {}) => new Promise((resolve, reject) => {
    const u = new URL(url); need(u.protocol === 'https:', 'BAD_REQUEST', 'mTLS exige https');
    const req = https.request(u, { method: init.method ?? 'GET', headers: init.headers ?? {}, agent, signal: init.signal }, (r) => {
      const chunks = []; r.on('data', (c) => chunks.push(c));
      r.on('end', () => { const status = r.statusCode; const h = new Headers(); for (const [k, v] of Object.entries(r.headers)) if (typeof v === 'string') h.set(k, v); resolve(new Response([204, 205, 304].includes(status) ? null : Buffer.concat(chunks), { status, headers: h })); });
    });
    req.on('error', reject); if (init.body) req.write(init.body); req.end();
  });
}
// Estado interno único, independente do provedor. "paid" só sai de consulta autenticada ao provedor, nunca de callback.
export const PAY_STATES = Object.freeze(['pending', 'authorized', 'paid', 'denied', 'canceled', 'refunded', 'unknown']);

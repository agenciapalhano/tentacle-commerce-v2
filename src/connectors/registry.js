// Registro dos conectores preparados de pagamento e frete (SuperFrete, Efí, Getnet, InfinitePay).
// Regras: credenciais SOMENTE do cofre (nome fixo abaixo); configuração em rec 'pconn'; ambiente padrão = sandbox; produção só com `productionApproved`
// definido pelo titular; sem credencial/config = EXTERNAL_BLOCKED. Estado máximo = ready_unproven: homologação real é decisão do proprietário.
import { useCredential } from '../vault.js';
import { recGet, recPut, aud, bad, need } from '../kit.js';
import { mtlsTransport } from './http.js';
import { createSuperFrete } from './superfrete.js';
import { createEfiPix, createEfiCobrancas } from './efi.js';
import { createGetnet } from './getnet.js';
import { createInfinitePay } from './infinitepay.js';

export const PREPARED = Object.freeze({
  superfrete: { name: 'SuperFrete (frete)', kind: 'shipping', capabilities: ['cotar', 'criar etiqueta', 'pagar com saldo', 'imprimir', 'rastrear', 'cancelar', 'webhook'], required: ['superfrete.token'], optional: ['superfrete.webhook-secret'], config: ['environment', 'originCep', 'userAgent'], envs: ['sandbox', 'production'] },
  efi: { name: 'Efí (Pix, boleto e cartão)', kind: 'payment', capabilities: ['pix cobrança imediata', 'pix devolução', 'pix webhook', 'boleto', 'cartão (token do navegador)', 'notificações'], required: ['efi.client-id', 'efi.client-secret'], optional: ['efi.certificate-p12', 'efi.certificate-pass', 'efi.pix-webhook-hmac'], config: ['environment', 'pixKey'], envs: ['sandbox', 'production'], note: 'Pix exige certificado .p12 (em base64 no cofre); boleto e cartão não.' },
  getnet: { name: 'Getnet (cartão, Pix e boleto)', kind: 'payment', capabilities: ['token de cartão', 'crédito', 'captura', 'Pix', 'boleto', 'cancelamento', 'consulta'], required: ['getnet.client-id', 'getnet.client-secret', 'getnet.seller-id'], optional: [], config: ['environment'], envs: ['sandbox', 'homologacao', 'production'], note: 'Contrato e-commerce com a Getnet é necessário (a maquininha sozinha não dá acesso à API).' },
  infinitepay: { name: 'InfinitePay (checkout hospedado)', kind: 'payment', capabilities: ['criar link de pagamento', 'confirmar pagamento', 'webhook (aviso)'], required: [], optional: ['infinitepay.api-key'], config: ['environment', 'handle'], envs: ['production'], hidden: true, note: 'Sem sandbox público: só "production", que exige aprovação do titular. Fica oculto (não aparece no checkout) até ser ativado. O handle é a InfiniteTag sem "$"; a chave inchk_ é opcional e vai no cofre.' },
});
const KIND = 'pconn';
const has = (e, orgId, name) => Boolean(e.db.prepare('SELECT 1 FROM credentials WHERE org_id=? AND name=? AND revoked_at IS NULL LIMIT 1').get(orgId, name));
const spec = (id) => { const s = PREPARED[id]; if (!s) throw bad('NOT_FOUND', 'conector desconhecido'); return s; };

export function putPreparedConfig(e, p, id, d = {}) {
  const s = spec(id); const cur = recGet(e, p, KIND, id) ?? {};
  const env = d.environment ?? cur.environment ?? (s.envs.includes('sandbox') ? 'sandbox' : s.envs[0]); need(s.envs.includes(env), 'BAD_REQUEST', `ambiente deve ser: ${s.envs.join(', ')}`);
  const data = { environment: env, productionApproved: cur.productionApproved === true && env === 'production' };
  if (id === 'superfrete') { const cep = String(d.originCep ?? cur.originCep ?? '').replace(/\D/g, ''); need(cep.length === 8, 'BAD_REQUEST', 'CEP de origem (8 dígitos) obrigatório'); const ua = String(d.userAgent ?? cur.userAgent ?? ''); need(/^[^()]+ \([^()@\s]+@[^()@\s]+\)$/.test(ua), 'BAD_REQUEST', 'userAgent no formato "App (email)"'); data.originCep = cep; data.userAgent = ua; }
  if (id === 'infinitepay') { const h = String(d.handle ?? cur.handle ?? '').replace(/^\$/, '').trim(); need(/^[A-Za-z0-9_.-]{2,40}$/.test(h), 'BAD_REQUEST', 'handle (InfiniteTag, sem "$") obrigatório'); data.handle = h; }
  if (id === 'efi') { const k = String(d.pixKey ?? cur.pixKey ?? '').trim(); need(k.length >= 5 && k.length <= 77, 'BAD_REQUEST', 'chave Pix da conta Efí obrigatória'); data.pixKey = k; }
  return recPut(e, p, KIND, id, data, { status: 'configured', auditAction: 'pconn.config' });
}
// Somente o titular aprova produção, de forma explícita e auditada. Homologar (testar de verdade) vem antes e é por conta do proprietário.
export function approveProduction(e, p, id, approved) {
  spec(id); const cur = recGet(e, p, KIND, id); need(cur, 'CONFLICT', 'configure o conector antes'); need(cur.environment === 'production', 'CONFLICT', 'ambiente atual não é production');
  const { id: _i, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = cur; void [_i, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt];
  return recPut(e, p, KIND, id, { ...rest, productionApproved: approved === true }, { status: 'configured', auditAction: approved ? 'pconn.production.approve' : 'pconn.production.revoke' });
}
export function preparedStatus(e, p) {
  return Object.entries(PREPARED).map(([id, s]) => {
    const cfg = recGet(e, p, KIND, id); const slots = [...s.required, ...s.optional].map((n) => ({ name: n, required: s.required.includes(n), present: has(e, p.orgId, n) }));
    const missing = slots.filter((x) => x.required && !x.present).map((x) => x.name);
    const state = !cfg ? 'needs_config' : missing.length ? 'needs_credential' : cfg.environment === 'production' && !cfg.productionApproved ? 'production_not_approved' : 'ready_unproven';
    return { id, name: s.name, kind: s.kind, hidden: s.hidden === true, capabilities: s.capabilities, note: s.note ?? null, state, homologated: false, environment: cfg?.environment ?? null, config: cfg ? Object.fromEntries(s.config.map((k) => [k, cfg[k] ?? null])) : null, credentials: slots, missing };
  });
}
const gate = (e, p, id, names) => { for (const n of names) if (!has(e, p.orgId, n)) { aud(e, p, 'pconn.blocked', n, 'deny', 'CREDENTIAL_UNAVAILABLE'); throw bad('EXTERNAL_BLOCKED', 'operação externa bloqueada: credencial ausente no cofre', { reason: 'EXTERNAL_BLOCKED', missing: n }); } };
// Monta o adaptador com credenciais do cofre. Nunca devolve segredo; o chamador só recebe o adaptador.
export function build(e, p, id, { part } = {}) {
  const s = spec(id); const cfg = recGet(e, p, KIND, id);
  if (!cfg) throw bad('EXTERNAL_BLOCKED', 'conector não configurado', { reason: 'EXTERNAL_BLOCKED', missing: 'config' });
  if (cfg.environment === 'production' && !cfg.productionApproved) throw bad('EXTERNAL_BLOCKED', 'produção não aprovada pelo titular', { reason: 'PRODUCTION_NOT_APPROVED' });
  gate(e, p, id, s.required); const use = (n) => useCredential(e, p.orgId, n, `pconn.${id}`); const transport = e.fetchImpl ?? fetch;
  if (id === 'superfrete') return createSuperFrete({ environment: cfg.environment, token: use('superfrete.token'), userAgent: cfg.userAgent, transport });
  if (id === 'infinitepay') return createInfinitePay({ handle: cfg.handle, apiKey: has(e, p.orgId, 'infinitepay.api-key') ? use('infinitepay.api-key') : undefined, transport });
  if (id === 'getnet') return createGetnet({ environment: cfg.environment, clientId: use('getnet.client-id'), clientSecret: use('getnet.client-secret'), sellerId: use('getnet.seller-id'), transport, paths: cfg.paths });
  const base = { environment: cfg.environment, clientId: use('efi.client-id'), clientSecret: use('efi.client-secret') };
  if (part === 'cobrancas') return createEfiCobrancas({ ...base, transport });
  gate(e, p, id, ['efi.certificate-p12']);
  const pass = has(e, p.orgId, 'efi.certificate-pass') ? use('efi.certificate-pass') : '';
  const t = (e.mtlsFactory ?? mtlsTransport)({ pfx: Buffer.from(use('efi.certificate-p12'), 'base64'), passphrase: pass });
  return createEfiPix({ ...base, pixKey: cfg.pixKey, transport: t });
}
// Diagnóstico somente leitura: autentica e (SuperFrete) lê o saldo. Não cria cobrança, etiqueta nem move dinheiro.
export async function ping(e, p, id) { const parts = id === 'efi' ? ['pix', 'cobrancas'] : [null]; const out = {}; for (const part of parts) { try { out[part ?? id] = await build(e, p, id, { part }).ping(); } catch (x) { out[part ?? id] = { authenticated: false, code: x.code ?? 'ERROR', message: String(x.message).slice(0, 200) }; } } return out; }

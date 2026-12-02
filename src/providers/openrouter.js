// Adaptador OpenRouter (chamado SOMENTE pelo backend). Contrato de provedor do TDC:
//   { name, kind:'real', modelVersion, costClass, complete(request,{signal}) -> { text, usage:{in,out} } }
//
// Regras de custo (orcamento zero):
//  - so chama modelos VERIFICADOS como gratuitos no catalogo (preco de prompt e de completion = 0);
//  - cada papel usa um modelo explicito; NUNCA envia lista de fallback ("models") nem "route: fallback";
//  - 402 (exige creditos) => BudgetBlocked, sem retry; custo reportado > 0 => trava o provedor;
//  - a chave vem do ambiente do servidor (OPENROUTER_API_KEY); nunca e logada nem devolvida em erros.
import { ProviderError, BudgetBlocked } from '../provider.js';

const stripFence = (t) => { const m = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/.exec(t); return m ? m[1] : t; };

export class OpenRouterProvider {
  constructor({ baseUrl = 'https://openrouter.ai/api/v1', apiKey = process.env.OPENROUTER_API_KEY, models = {}, defaultModel, freeOnly = true, timeoutMs = 90_000, maxOutputTokens = 3000, fetchImpl = globalThis.fetch, keyResolver = null, catalogTtlMs = 10 * 60_000, now = Date.now } = {}) {
    if (!defaultModel && !Object.keys(models).length) throw new Error('defina defaultModel ou models por papel');
    Object.assign(this, { name: 'openrouter', kind: 'real', baseUrl, models, defaultModel, freeOnly, timeoutMs, maxOutputTokens, fetchImpl, catalogTtlMs, now });
    this.costClass = freeOnly ? 'zero' : 'paid';
    this.modelVersion = defaultModel ?? 'por-papel';
    this._apiKey = apiKey; // privado: nunca serializado
    this._keyResolver = keyResolver; Object.defineProperty(this, '_keyResolver', { enumerable: false }); // (request) => chave do cofre da organizacao
    this._catalog = null; this._catalogAt = 0; this._tripped = false;
    Object.defineProperty(this, '_apiKey', { enumerable: false });
  }

  modelFor(role) { return this.models[role] ?? this.defaultModel; }
  headers(key = this._apiKey) { return { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}), 'X-Title': 'Tentacle Development Center' }; }

  async catalog(signal) {
    if (this._catalog && this.now() - this._catalogAt < this.catalogTtlMs) return this._catalog;
    const r = await this.fetchImpl(`${this.baseUrl}/models`, { headers: this.headers(), signal });
    if (!r.ok) throw new ProviderError('PROVIDER_CATALOG_UNAVAILABLE', `catalogo ${r.status}`);
    const body = await r.json();
    this._catalog = new Map((body.data ?? []).map((m) => [m.id, { free: String(m.pricing?.prompt) === '0' && String(m.pricing?.completion) === '0', params: m.supported_parameters ?? [] }]));
    this._catalogAt = this.now();
    return this._catalog;
  }

  async complete(request, { signal } = {}) {
    if (this._tripped) throw new BudgetBlocked('PROVIDER_COST_TRIPPED');
    const model = this.modelFor(request.role);
    if (!model) throw new BudgetBlocked('NO_MODEL_FOR_ROLE');
    const ac = new AbortController();
    const onAbort = () => ac.abort(); signal?.addEventListener('abort', onAbort, { once: true });
    const timer = setTimeout(() => ac.abort(), this.timeoutMs);
    try {
      const cat = await this.catalog(ac.signal);
      const info = cat.get(model);
      if (!info) throw new BudgetBlocked('MODEL_NOT_IN_CATALOG');
      if (this.freeOnly && !info.free) throw new BudgetBlocked('MODEL_NOT_FREE'); // sem fallback pago
      const body = {
        model,
        messages: [{ role: 'system', content: request.system }, { role: 'user', content: request.user }],
        temperature: 0.2, max_tokens: this.maxOutputTokens,
        ...(info.params.includes('response_format') || info.params.includes('structured_outputs') ? { response_format: { type: 'json_object' } } : {}),
        provider: { allow_fallbacks: false },
      };
      const r = await this.fetchImpl(`${this.baseUrl}/chat/completions`, { method: 'POST', headers: this.headers(this._keyResolver?.(request) ?? this._apiKey), body: JSON.stringify(body), signal: ac.signal });
      if (r.status === 402) throw new BudgetBlocked('PROVIDER_REQUIRES_CREDITS');
      if (r.status === 401 || r.status === 403) throw new ProviderError('PROVIDER_AUTH', 'credencial recusada pelo provedor');
      if (r.status === 429) throw new ProviderError('PROVIDER_RATE_LIMITED', 'limite de taxa do provedor');
      if (!r.ok) throw new ProviderError('PROVIDER_HTTP', `status ${r.status}`);
      const j = await r.json();
      if (j.error) throw new ProviderError('PROVIDER_ERROR_BODY', String(j.error.code ?? 'erro'));
      if (Number(j.usage?.cost ?? 0) > 0) { this._tripped = true; throw new BudgetBlocked('UNEXPECTED_COST'); }
      const text = j.choices?.[0]?.message?.content;
      if (typeof text !== 'string') throw new ProviderError('PROVIDER_EMPTY', 'resposta sem conteudo');
      return { text: stripFence(text), usage: { in: j.usage?.prompt_tokens ?? 0, out: j.usage?.completion_tokens ?? 0 }, model };
    } catch (e) {
      if (e instanceof ProviderError || e instanceof BudgetBlocked) throw e;
      throw new ProviderError(signal?.aborted ? 'ABORTED' : 'PROVIDER_NETWORK', signal?.aborted ? 'abortado' : 'falha de rede ou tempo limite');
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  }
}

// Adaptador Ollama (modelos LOCAIS na VPS). Custo zero por construcao: roda na propria infraestrutura, sem chave e sem terceiros.
// Contrato do TDC: { name, kind:'real', local:true, costClass:'zero', modelVersion, complete(request,{signal}) -> { text, usage:{in,out}, model } }.
// So fala com enderecos LOCAIS/PRIVADOS (loopback, rede privada, *.internal, host.docker.internal): um nome publico e recusado (nada de SSRF
// nem de envio de contexto do projeto a um servidor externo por engano).
import net from 'node:net';
import { ProviderError } from '../provider.js';

const PRIVATE_V4 = [/^127\./, /^10\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^169\.254\./];
export function isPrivateHost(host) {
  const h = String(host).toLowerCase().replace(/^\[|\]$/g, '');
  if (h === 'localhost' || h === 'host.docker.internal' || h.endsWith('.internal') || h.endsWith('.local')) return true;
  if (net.isIPv4(h)) return PRIVATE_V4.some((r) => r.test(h));
  if (net.isIPv6(h)) return h === '::1' || /^f[cd]/.test(h);
  return false;
}
export function validateBaseUrl(url) {
  let u; try { u = new URL(url); } catch { throw new ProviderError('OLLAMA_URL_INVALID', 'URL inválida'); }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || !isPrivateHost(u.hostname)) throw new ProviderError('OLLAMA_URL_NOT_LOCAL', 'o Ollama precisa estar em endereço local/privado (sem credenciais na URL)');
  return u.origin;
}
export class OllamaProvider {
  constructor({ baseUrl = 'http://127.0.0.1:11434', models = {}, defaultModel, timeoutMs = 120_000, maxOutputTokens = 1500, fetchImpl = globalThis.fetch } = {}) {
    Object.assign(this, { name: 'ollama', kind: 'real', local: true, costClass: 'zero', baseUrl: validateBaseUrl(baseUrl), models, defaultModel, timeoutMs, maxOutputTokens, fetchImpl });
    this.modelVersion = defaultModel ?? 'por-papel';
  }
  modelFor(role) { return this.models[role] ?? this.defaultModel; }
  async tags(signal) {
    const r = await this.fetchImpl(`${this.baseUrl}/api/tags`, { signal }); if (!r.ok) throw new ProviderError('PROVIDER_HTTP', `status ${r.status}`);
    const j = await r.json(); return (j.models ?? []).map((m) => ({ name: m.name, size: m.size ?? null, modified: m.modified_at ?? null }));
  }
  async probe(timeoutMs = 2000) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), timeoutMs);
    try { const models = await this.tags(ac.signal); return { reachable: true, models }; } catch { return { reachable: false, models: [] }; } finally { clearTimeout(t); }
  }
  async complete(request, { signal } = {}) {
    const model = this.modelFor(request.role); if (!model) throw new ProviderError('NO_MODEL_FOR_ROLE', 'sem modelo local para a tarefa');
    const ac = new AbortController(); const onAbort = () => ac.abort(); signal?.addEventListener('abort', onAbort, { once: true }); const timer = setTimeout(() => ac.abort(), this.timeoutMs);
    try {
      const r = await this.fetchImpl(`${this.baseUrl}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ac.signal, body: JSON.stringify({ model, stream: false, messages: [{ role: 'system', content: request.system }, { role: 'user', content: request.user }], options: { temperature: 0.2, num_predict: this.maxOutputTokens } }) });
      if (r.status === 404) throw new ProviderError('PROVIDER_MODEL_MISSING', `modelo ${model} não instalado no Ollama`);
      if (!r.ok) throw new ProviderError('PROVIDER_HTTP', `status ${r.status}`);
      const j = await r.json(); const text = j.message?.content; if (typeof text !== 'string' || !text) throw new ProviderError('PROVIDER_EMPTY', 'resposta sem conteúdo');
      return { text: text.replace(/^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/, '$1'), usage: { in: j.prompt_eval_count ?? 0, out: j.eval_count ?? 0 }, model };
    } catch (e) {
      if (e instanceof ProviderError) throw e;
      throw new ProviderError(signal?.aborted ? 'ABORTED' : 'PROVIDER_NETWORK', signal?.aborted ? 'abortado' : 'falha de rede ou tempo limite');
    } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
  }
}

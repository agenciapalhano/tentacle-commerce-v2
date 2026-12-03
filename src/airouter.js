// Roteador de IA (TDC-CAP-03-08 AI Orchestrator): escolhe, POR TAREFA, entre provedores de custo ZERO: Ollama local (VPS) e OpenRouter (so modelos gratuitos).
// Ordem configuravel (padrao: local primeiro); failover so entre provedores de custo zero; provedor pago NAO existe neste roteador (nao ha chave nem opcao
// para habilita-lo: ativar provedor pago e decisao externa, fora do sistema). Configuracao versionada (rec). Nunca devolve chaves.
import { OllamaProvider, validateBaseUrl } from './providers/ollama.js';
import { OpenRouterProvider } from './providers/openrouter.js';
import { bad, need, str, oneOf, recGet, recPut } from './kit.js';
import { useCredential } from './vault.js';

export const TASKS = Object.freeze(['chat', 'code', 'review', 'plan', 'summarize']);
const KIND = 'airouter'; const KEYN = 'openrouter.key';
const DEFAULT = Object.freeze({ order: ['ollama', 'openrouter'], ollama: { url: null, defaultModel: null, models: {} } });
export const cfg = (engine, principal) => { const r = recGet(engine, principal, KIND, 'config'); return { order: r?.order ?? DEFAULT.order, ollama: { ...DEFAULT.ollama, ...(r?.ollama ?? {}) }, version: r?.ver ?? 0 }; };
const ollamaUrl = (engine, c) => c.ollama.url ?? engine.ollamaUrl ?? process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434';
const fetchOf = (engine) => engine.fetchImpl ?? globalThis.fetch;

export function putConfig(engine, principal, b = {}) {
  engine._assert(principal, 'ai.admin', { orgId: principal.orgId }); const cur = cfg(engine, principal); const n = { order: cur.order, ollama: { ...cur.ollama } };
  if (b.order !== undefined) { need(Array.isArray(b.order) && b.order.length >= 1 && b.order.length <= 2 && b.order.every((x) => ['ollama', 'openrouter'].includes(x)) && new Set(b.order).size === b.order.length, 'BAD_REQUEST', 'order: ollama e/ou openrouter, sem repetição'); n.order = b.order; }
  if (b.ollama) {
    if (b.ollama.url !== undefined) { if (b.ollama.url === null) n.ollama.url = null; else { try { n.ollama.url = validateBaseUrl(b.ollama.url); } catch (e) { throw bad('BAD_REQUEST', e.message); } } }
    if (b.ollama.defaultModel !== undefined) n.ollama.defaultModel = b.ollama.defaultModel === null ? null : str(b.ollama.defaultModel, 'defaultModel', { max: 80 });
    if (b.ollama.models !== undefined) { need(b.ollama.models && typeof b.ollama.models === 'object' && !Array.isArray(b.ollama.models), 'BAD_REQUEST', 'models'); const m = {}; for (const [t, v] of Object.entries(b.ollama.models)) { oneOf(t, TASKS, 'tarefa'); m[t] = str(v, `modelo de ${t}`, { max: 80 }); } n.ollama.models = m; }
  }
  recPut(engine, principal, KIND, 'config', n, { note: 'roteador de IA', auditAction: 'ai.router.config' }); return cfg(engine, principal);
}
const orHasKey = (engine, orgId) => Boolean(engine.db.prepare('SELECT 1 FROM credentials WHERE org_id=? AND name=? AND revoked_at IS NULL LIMIT 1').get(orgId, KEYN)) || Boolean(process.env.OPENROUTER_API_KEY);
export function ollamaProvider(engine, principal) { const c = cfg(engine, principal); return new OllamaProvider({ baseUrl: ollamaUrl(engine, c), models: c.ollama.models, defaultModel: c.ollama.defaultModel ?? undefined, fetchImpl: fetchOf(engine) }); }
// Estado do roteador: o que esta ao alcance AGORA (sonda real do Ollama; chave do OpenRouter so presente/ausente).
export async function status(engine, principal) {
  engine._assert(principal, 'agent.read', { orgId: principal.orgId }); const c = cfg(engine, principal); let ol; let err = null;
  try { ol = ollamaProvider(engine, principal); } catch (e) { err = e.message; }
  const pr = ol ? await ol.probe() : { reachable: false, models: [] };
  const missing = ol ? Object.entries({ ...(c.ollama.defaultModel ? { padrão: c.ollama.defaultModel } : {}), ...c.ollama.models }).filter(([, m]) => pr.reachable && !pr.models.some((x) => x.name === m || x.name === `${m}:latest`)).map(([t, m]) => `${t}=${m}`) : [];
  return { order: c.order, version: c.version, costPolicy: 'somente custo zero: Ollama local e OpenRouter com modelo gratuito; provedor pago não existe neste roteador', ollama: { url: ol?.baseUrl ?? null, error: err, reachable: pr.reachable, installedModels: pr.models.map((m) => m.name), configuredModels: { default: c.ollama.defaultModel, ...c.ollama.models }, missingModels: missing }, openrouter: { keyConfigured: orHasKey(engine, principal.orgId), note: orHasKey(engine, principal.orgId) ? 'chave presente (valor nunca exibido)' : 'sem chave: provedor indisponível, sem bloquear o Ollama local' } };
}
// Candidatos para uma tarefa, na ordem configurada. So entram os que podem responder agora.
export async function candidates(engine, principal, task, { openrouter }) {
  const c = cfg(engine, principal); const out = [];
  for (const name of c.order) {
    if (name === 'ollama') {
      let p; try { p = ollamaProvider(engine, principal); } catch { continue; } if (!(p.modelFor(task))) continue;
      if (!(await p.probe()).reachable) continue; out.push(p);
    } else if (name === 'openrouter') { try { const p = openrouter(); if (p) out.push(p); } catch { /* sem chave/rota: segue */ } }
  }
  return out.filter((p) => p.costClass === 'zero');
}
export { OpenRouterProvider, useCredential };

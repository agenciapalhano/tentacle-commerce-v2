// Chamada REAL minima (modelo gratuito, via backend/OpenRouter) para provar o adaptador de ponta a ponta.
// Evidencia: docs/evidencias/real-provider-smoke.json (sem chave, sem prompt privado). Uso: node scripts/real-provider-smoke.mjs [modelo]
import fs from 'node:fs';
import { OpenRouterProvider } from '../src/providers/openrouter.js';
import { validate } from '../src/schemas.js';

const model = process.argv[2] ?? 'google/gemma-4-31b-it:free';
const p = new OpenRouterProvider({ defaultModel: model, apiKey: process.env.OPENROUTER_API_KEY ?? 'proxy-injected' });
const ev = { geradoEm: new Date().toISOString(), provider: 'openrouter', kind: 'real', modelo: model, custo: 'zero (modelo gratuito verificado no catalogo)' };
const t0 = Date.now();
try {
  const r = await p.complete({ role: 'smoke', system: 'Responda SOMENTE com um objeto JSON, sem cercas de codigo.', user: 'Retorne {"ok": true, "papel": "qa", "itens": ["a","b"]}.' });
  let parsed = null; try { parsed = JSON.parse(r.text); } catch { /* fora do schema */ }
  const errors = parsed ? validate({ type: 'object', required: ['ok', 'itens'], properties: { ok: { type: 'boolean' }, itens: { type: 'array', items: { type: 'string' } } } }, parsed) : ['nao e JSON'];
  Object.assign(ev, { latenciaMs: Date.now() - t0, tokens: r.usage, jsonValido: Boolean(parsed), schemaOk: errors.length === 0, errosSchema: errors.slice(0, 3), resultado: errors.length === 0 ? 'PASS' : 'PARCIAL' });
} catch (e) { Object.assign(ev, { latenciaMs: Date.now() - t0, resultado: 'FALHOU', erro: `${e.code ?? e.name}: ${String(e.message).slice(0, 120)}` }); }
fs.writeFileSync(new URL('../docs/evidencias/real-provider-smoke.json', import.meta.url), JSON.stringify(ev, null, 2));
console.log(JSON.stringify(ev, null, 2));
process.exit(ev.resultado === 'FALHOU' ? 1 : 0);

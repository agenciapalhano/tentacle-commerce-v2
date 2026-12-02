// Rascunho no navegador: MINIMO (somente o texto do briefing), com validade curta,
// amarrado ao usuario e limpo na saida e na troca de conta.
export function createDraftStore(storage, { ttlMs = 15 * 60 * 1000, maxChars = 2000, clock = Date.now, key = 'tdc.draft' } = {}) {
  const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
  return {
    save(userId, text) {
      const value = JSON.stringify({ u: userId, t: String(text).slice(0, maxChars), at: clock() });
      safe(() => storage.setItem(key, value));
    },
    load(userId) {
      const raw = safe(() => storage.getItem(key), null);
      if (!raw) return '';
      const d = safe(() => JSON.parse(raw), null);
      if (!d || d.u !== userId || clock() - d.at > ttlMs) { safe(() => storage.removeItem(key)); return ''; }
      return d.t;
    },
    clear() { safe(() => storage.removeItem(key)); },
  };
}

// Registro unico de rotas dos modulos comerciais. Cada modulo exporta ROUTES = [[metodo, 'caminho/:param', handler, {max?}]].
// O servidor casa o caminho, le o corpo (limite por rota) e chama handler(ctx). Retorno {__status}, {__csv,__name} ou JSON.
const MODULES = [];
const PUBLIC = [];
export const register = (routes) => { for (const [method, pat, fn, opts = {}] of routes) MODULES.push({ method, re: new RegExp(`^${pat.replace(/:(\w+)/g, '(?<$1>[\\w.\\-]+)')}$`), fn, opts, pat }); };
export const match = (method, path) => { for (const r of MODULES) { if (r.method !== method) continue; const m = r.re.exec(path); if (m) return { fn: r.fn, params: m.groups ?? {}, max: r.opts.max ?? 200_000, opts: r.opts }; } return null; };
export const listRoutes = () => [...MODULES.map((r) => `${r.method} ${r.pat}`), ...PUBLIC.map((r) => `${r.method} ${r.pat}`)];
// Rotas PUBLICAS (sem sessao): somente leitura de conteudo publicado ou resgate de token de uso limitado. Cada handler valida por conta propria.
export const registerPublic = (routes) => { for (const [method, pat, fn, opts = {}] of routes) PUBLIC.push({ method, pat, re: new RegExp(`^${pat.replace(/:(\w+)/g, '(?<$1>[\\w.\\-]+)')}$`), fn, opts }); };
export const matchPublic = (method, path) => { for (const r of PUBLIC) { if (r.method !== method) continue; const m = r.re.exec(path); if (m) return { fn: r.fn, params: m.groups ?? {}, max: r.opts.max ?? 50_000, opts: r.opts }; } return null; };

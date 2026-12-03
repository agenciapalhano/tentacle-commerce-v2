// Registro canonico de navegacao: Capacidade -> NAV-ID -> controle -> rota -> destino -> componente -> API -> permissao -> retorno.
// Fonte de dados: backlog/route-registry.json (gerado por scripts/nav/build-registry.mjs a partir do ANEXO R01, DET R02 e rotas reais).
// O servidor decide `allowed` por requisicao (autorizacao nunca vem do cliente); o cliente so desenha o que o servidor permite.
import fs from 'node:fs';
import { authorize } from './authz.js';

const FILE = new URL('../backlog/route-registry.json', import.meta.url);
let REG = null;
export const registry = () => (REG ??= JSON.parse(fs.readFileSync(FILE, 'utf8')));
const norm = (p) => { const t = String(p ?? '').split(/[?#]/)[0].replace(/\/+$/, ''); return t === '' ? '/' : t; };

export function resolvePath(path) {
  const p = norm(path); const r = registry();
  if (!/^\/tdc(\/[a-z0-9][a-z0-9._-]*)*$/i.test(p)) return null; // so caminhos de navegacao; nada de traversal ou esquema
  const exact = r.routes.find((x) => x.path === p);
  if (exact) return { route: exact, rest: [] };
  // rotas de detalhe: o prefixo registrado mais longo e a pagina dona; o restante e o identificador do recurso (nao autoriza nada)
  const cands = r.routes.filter((x) => x.detail && p.startsWith(`${x.path}/`)).sort((a, b) => b.path.length - a.path.length);
  return cands[0] ? { route: cands[0], rest: p.slice(cands[0].path.length + 1).split('/') } : null;
}

const allowedFor = (principal, route) => authorize(principal, route.perm ?? 'overview.read', { orgId: principal.orgId }, { enforceMfa: false });

export function navigationFor(principal) {
  const r = registry();
  return { schema: r.schema, centrals: r.centrals, aliases: r.aliases, coverage: r.coverage,
    routes: r.routes.map((x) => ({ ...x, entries: undefined, allowed: allowedFor(principal, x).allowed })) };
}

export function capabilityNav(principal, capId) {
  const r = registry(); const id = /^TDC-CAP-\d\d-\d\d$/.test(capId) ? capId : null; if (!id) return null;
  const route = r.routes.find((x) => x.routeKey === `cap.${id.slice(8)}`); if (!route) return null;
  const entries = r.entries.filter((e) => e.capabilityId === id);
  const controls = r.controls.filter((c) => entries.some((e) => e.navId === c.parent));
  return { route: { ...route, allowed: allowedFor(principal, route).allowed }, entries, controls };
}

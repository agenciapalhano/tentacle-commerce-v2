// Conectores preparados de pagamento e frete (SuperFrete, Efí, Getnet). Tudo DESLIGADO por padrão: sem credencial no cofre, sem configuração
// e (para produção) sem aprovação explícita do titular, qualquer chamada é EXTERNAL_BLOCKED. Credenciais entram só pelo cofre, nunca por estas rotas.
import { register } from './router.js';
import { S, rec, bad } from './kit.js';
import { PREPARED, putPreparedConfig, approveProduction, preparedStatus, ping } from '../connectors/registry.js';
const own = (c, s) => { if (c.principal.apiKey) throw bad('FORBIDDEN', 'chave de API não pode alterar conectores'); c.engine._assert(c.principal, 'commerce.write', { orgId: s.org_id, critical: true }); };
const id = (c) => { if (!PREPARED[c.params.cid]) throw bad('NOT_FOUND', 'conector desconhecido'); return c.params.cid; };
register([
  ['GET', '/api/stores/:sid/payship/connectors', (c) => { const s = S(c, 'commerce.read', 'payments'); return { items: preparedStatus(c.engine, { ...c.principal, orgId: s.org_id }), note: 'Credenciais ficam no cofre (nomes em "credentials"). Nenhum conector está homologado: isso exige teste real com as suas credenciais.' }; }],
  ['PUT', '/api/stores/:sid/payship/connectors/:cid/config', (c) => { const s = S(c, 'commerce.write', 'payments'); own(c, s); const r = putPreparedConfig(c.engine, { ...c.principal, orgId: s.org_id }, id(c), c.body ?? {}); rec(c, s, 'payship.config', c.params.cid, { environment: r.environment }); return { id: c.params.cid, environment: r.environment, state: 'configured' }; }],
  ['POST', '/api/stores/:sid/payship/connectors/:cid/production', (c) => { const s = S(c, 'commerce.write', 'payments'); own(c, s); if (c.body?.confirmProduction !== true) throw bad('FORBIDDEN', 'confirmação explícita obrigatória'); const r = approveProduction(c.engine, { ...c.principal, orgId: s.org_id }, id(c), c.body.approved === true); rec(c, s, 'payship.production', c.params.cid, { approved: r.productionApproved }); return { id: c.params.cid, productionApproved: r.productionApproved }; }],
  ['POST', '/api/stores/:sid/payship/connectors/:cid/ping', async (c) => { const s = S(c, 'commerce.write', 'payments'); own(c, s); if (c.body?.confirm !== true) throw bad('FORBIDDEN', 'confirmação explícita obrigatória'); const r = await ping(c.engine, { ...c.principal, orgId: s.org_id }, id(c)); rec(c, s, 'payship.ping', c.params.cid); return { id: c.params.cid, results: r, note: 'Somente autenticação/leitura; nenhuma cobrança ou etiqueta foi criada.' }; }],
]);

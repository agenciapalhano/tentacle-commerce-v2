// Q04/Q05: modalidades de venda configuraveis conferidas contra o criterio Q05. Cada modalidade tem estado REAL (implementado, parcial, dependente de decisao,
// bloqueado por terceiros ou fora do escopo) e evidencia. A loja so pode DECLARAR modalidades implementadas ou parciais; as demais sao bloqueadas (sem declaracao indevida).
import { register } from './router.js';
import { S, rec, bad, nowIso, tx } from './kit.js';

export const MODALITIES = [
  { id: 'b2c', title: 'B2C (venda ao consumidor)', state: 'implemented', evidence: 'checkout público, pedidos e pagamentos sandbox (journey-full.test.js [JRN-01])' },
  { id: 'd2c', title: 'D2C (marca própria direto ao consumidor)', state: 'implemented', evidence: 'vitrine própria por loja + temas (themeengine.test.js)' },
  { id: 'b2b', title: 'B2B / atacado', state: 'partial', evidence: 'seções b2b-price-table e b2b-quote-form na vitrine; sem validação de CNPJ nem tabela de preço por cliente no servidor' },
  { id: 'fisicos', title: 'Produtos físicos', state: 'implemented', evidence: 'catálogo, estoque, frete, fulfillments (commerce-ops.test.js)' },
  { id: 'digitais', title: 'Produtos digitais', state: 'partial', evidence: 'modelo de checkout digital e URL do arquivo hospedado pelo lojista; sem hospedagem de binários nem links temporários (Q49 depende de decisão)' },
  { id: 'dropshipping_nacional', title: 'Dropshipping nacional', state: 'partial', evidence: 'módulo Drop com fornecedores/importação em fixture; conexão real com fornecedores exige contrato' },
  { id: 'dropshipping_internacional', title: 'Dropshipping internacional', state: 'blocked', evidence: 'depende de fornecedores, câmbio, tributos e frete internacional (terceiros)' },
  { id: 'omnichannel', title: 'Omnichannel (vitrine + links de carrinho + pedidos importados)', state: 'partial', evidence: 'links de carrinho, migração de pedidos; sem integração com canais externos' },
  { id: 'encomendas', title: 'Encomendas (pré-venda)', state: 'decision', evidence: 'sem módulo; regras de reserva/prazo dependem de decisão do proprietário' },
  { id: 'orcamentos', title: 'Orçamentos', state: 'partial', evidence: 'seção b2b-quote-form (formulário); sem fluxo de proposta/aprovação no servidor' },
  { id: 'marketplace_proprio', title: 'Marketplace próprio', state: 'decision', evidence: 'apenas limite de vendedores por plano (Q48); estrutura multivendedor depende de decisão' },
  { id: 'servicos', title: 'Serviços e agendamentos', state: 'decision', evidence: 'Q49 depende de decisão do proprietário; nenhum módulo estrutural criado' },
  { id: 'assinaturas', title: 'Assinaturas e recorrência', state: 'decision', evidence: 'Q49 depende de decisão; cobrança recorrente real é bloqueada (PSP)' },
  { id: 'pdv', title: 'PDV (ponto de venda físico)', state: 'decision', evidence: 'apenas limite de PDVs por plano (Q47); sem módulo' },
  { id: 'internacional', title: 'Venda internacional (moedas, impostos, frete)', state: 'blocked', evidence: 'depende de gateway, câmbio, tributos e transportadoras internacionais (terceiros)' },
];
const DECLARABLE = ['implemented', 'partial'];
const view = (db, s) => { const on = new Set(db.prepare('SELECT modality FROM store_modalities WHERE store_id=?').all(s.id).map((r) => r.modality)); return { modalities: MODALITIES.map((m) => ({ ...m, declarable: DECLARABLE.includes(m.state), declared: on.has(m.id) })), source: 'Q05', note: 'Somente modalidades implementadas ou parciais podem ser declaradas; as demais ficam bloqueadas até decisão do proprietário ou contratação de terceiros.' }; };
register([
  ['GET', '/api/stores/:sid/modalities', (c) => view(c.engine.db, S(c, 'commerce.read', 'settings'))],
  ['PUT', '/api/stores/:sid/modalities', (c) => { const s = S(c, 'commerce.write', 'settings'); const db = c.engine.db; const want = c.body?.declared; if (!Array.isArray(want) || want.length > MODALITIES.length) throw bad('BAD_REQUEST', 'declared');
    const ids = [...new Set(want.map(String))]; for (const id of ids) { const m = MODALITIES.find((x) => x.id === id); if (!m) throw bad('BAD_REQUEST', `modalidade desconhecida: ${id}`); if (!DECLARABLE.includes(m.state)) throw bad('CONFLICT', `modalidade nao aprovada para declaracao: ${id} (${m.state})`); }
    tx(db, () => { db.prepare('DELETE FROM store_modalities WHERE store_id=?').run(s.id); for (const id of ids) db.prepare('INSERT INTO store_modalities(store_id,modality,declared_by,at) VALUES (?,?,?,?)').run(s.id, id, c.principal.id, nowIso()); });
    rec(c, s, 'store.modalities.declare', s.id, { count: ids.length }); return { __status: 200, body: view(db, s) }; }],
]);

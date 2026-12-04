// Classificacao final dos 202 requisitos (163 principais + 39 complementares) em seis categorias, item a item, com evidencia efetiva (tags de teste que EXISTEM nos arquivos de teste).
// Categorias: IMPLEMENTADO-E-TESTADO | PARCIALMENTE-IMPLEMENTADO | DEPENDENTE-DE-DECISAO | BLOQUEADO-POR-TERCEIROS | FORA-DO-ESCOPO-APROVADO | HOMOLOGADO.
// HOMOLOGADO so existe com aceite do proprietario: nenhum item foi homologado. Menu, contrato, fixture ou endpoint sozinhos NAO contam como implementacao integral:
// um item so e "implementado e testado" se o status da matriz for IN/EV, houver teste com a tag E o motivo nao declarar parte essencial pendente.
// Uso: node scripts/classify-final.mjs
import fs from 'node:fs'; import path from 'node:path';
const D = 'docs/commerce-v01/matriz'; const fonte = JSON.parse(fs.readFileSync(`${D}/requisitos-fonte.json`, 'utf8'));
const comp = JSON.parse(fs.readFileSync(`${D}/complementar-nav-kra.json`, 'utf8')).itens;
const st = new Map(); for (const l of fs.readFileSync(`${D}/status.txt`, 'utf8').split(/\r?\n/)) { if (!l || l.startsWith('#')) continue; const [id, s, t, n] = l.split('|'); st.set(id, { s, t: t ? t.split(',') : [], n: n ?? '' }); }
const tagFile = new Map(); for (const f of fs.readdirSync('test').filter((x) => x.endsWith('.test.js'))) for (const m of fs.readFileSync(`test/${f}`, 'utf8').matchAll(/test\('\[([A-Z]+-\d+)\]/g)) { if (!tagFile.has(m[1])) tagFile.set(m[1], new Set()); tagFile.get(m[1]).add(f); }
const I = 'IMPLEMENTADO-E-TESTADO'; const P = 'PARCIALMENTE-IMPLEMENTADO'; const DD = 'DEPENDENTE-DE-DECISAO'; const B = 'BLOQUEADO-POR-TERCEIROS'; const F = 'FORA-DO-ESCOPO-APROVADO';
// Revisao manual item a item dos 72 itens nao integralmente implementados (04/12/2026). [categoria, o que existe | o que falta]
const M = {
  Q01: [DD, 'catalogo de planos aplicado no backend | comparacao com a R03 depende de aceite do proprietario'], Q03: [P, 'jornadas individual/corporativa com permissoes | SSO e metas de escala nao definidos'],
  Q05: [P, '15 modalidades listadas e conferidas (Q04); B2C/D2C/fisicos implementados | B2B, digitais, dropshipping, omnichannel, orcamentos parciais; marketplace, servicos, assinaturas, PDV, encomendas dependem de decisao'],
  Q06: [P, 'loja BR em BRL/pt-BR | configuracao regional adicional nao homologada (nao habilita outros paises)'], Q07: [DD, 'catalogo de planos | receitas segregadas dependem de Q08 e precos'], Q08: [DD, 'fontes de receita listadas | conciliacao das 17 fontes depende de precos/comissoes'],
  Q09: [P, 'nenhuma cobranca automatica existe | consentimento de contratacao paga depende de Q10/Q12'], Q10: [DD, 'Free/sandbox, sem demo publica, reativacao preservada (testado) | demo visual distinta e regra de acesso a esclarecer'],
  Q11: [DD, 'nenhuma comissao Free e aplicada | confirmacao de que Q12 prevalece e dos percentuais e do proprietario'], Q12: [DD, 'Free sem mensalidade/comissao | dominio Cloud/externo e precos dependem de decisao'],
  Q13: [B, 'PSP real exige contrato/credencial'], Q14: [B, 'transportadora real exige contrato/credencial'], Q15: [B, 'Cloud/DNS/SSL reais exigem contrato; simulacao existe'],
  Q18: [P, 'periodicidade e faturas simuladas | cobranca real exige PSP e precos'], Q19: [DD, 'descontos dependem de custos/margens e aprovacao'], Q20: [DD, 'percentuais de comissao pendentes'], Q21: [DD, 'percentuais pendentes'],
  Q24: [DD, 'beneficios do Hub nao aprovados (integracao real e de terceiros)'], Q26: [DD, 'biblioteca de temas R05 | venda avulsa pendente'], Q28: [DD, 'apps em teste | comissao e cobranca pendentes'],
  Q33: [P, 'limite mensal e replay idempotente (testado) | adicional pago e contagem independente do Hub dependem de decisao'], Q35: [P, 'feeds, sitemap, robots, canonical e redirects locais | GSC/Merchant reais exigem contas'],
  Q36: [B, 'provedor de IA nao autorizado (401); custo/validade de creditos indefinidos'], Q37: [P, 'jornadas e recuperacao com envio simulado | e-mail/WhatsApp reais exigem contrato'], Q39: [P, 'funil, atribuicao e relatorios internos | GA4/BI externos'],
  Q40: [F, 'modulo fiscal fora do escopo aprovado ate confirmacao expressa'], Q41: [DD, 'chamados, prioridade e escalonamento | SLA numerico e canais externos pendentes'], Q42: [P, 'MFA, auditoria, isolamento, backup | SSO, restauracao isolada comprovada, retencao/RPO/RTO'],
  Q44: [DD, 'movimentos idempotentes | locais/transferencias/lotes: ver PROPOSTA-Q44-Q49.md'], Q45: [F, 'B2B/atacado fora do escopo aprovado ate confirmacao'], Q46: [F, 'multi-idioma/moeda fora do escopo aprovado ate confirmacao'], Q47: [F, 'PDV fora do escopo aprovado ate confirmacao'], Q48: [F, 'marketplace proprio fora do escopo aprovado ate confirmacao'],
  Q49: [DD, 'digitais com URL do lojista, licenca e link temporario | servicos, assinaturas, membros e hospedagem: ver PROPOSTA-Q44-Q49.md'], Q50: [DD, 'NO-GO comercial mantido; piloto/publicacao exigem autorizacao do proprietario'],
  'NUV-001': [B, 'exige API oficial autorizada'], 'NUV-002': [B, 'formato/direitos do importador nao verificados'], 'NUV-003': [DD, 'extensao de navegador nao construida: termos da plataforma de referencia restringem raspagem; decisao do proprietario'],
  'NUV-010': [P, 'jornadas e consentimento | envio real ausente'], 'NUV-011': [B, 'WhatsApp real sem autorizacao'], 'NUV-017': [B, 'fornecedor/CJ sujeito a contrato'], 'NUV-020': [B, 'pagamento de fornecedor exige autorizacao'],
  'NUV-025': [P, 'contratos, ferramentas tipadas, permissoes e testes | inferencia real bloqueada (sem modelo autorizado)'], 'NUV-031': [DD, 'faturamento simulado | comissao por venda depende de percentuais'],
  'ADM-15': [P, 'dominios/DNS/SSL como contrato simulado | infraestrutura real ausente'], 'PG-01': [B, 'logica Pix local (desconto, expiracao, alerta) | Pix real exige PSP'], 'PG-03': [B, 'gateway real'], 'PG-07': [B, 'conexoes reais'],
  'PG-08': [P, 'retentativa e contingencia em fixture | reprocessamento real exige PSP'], 'PRO-03': [B, 'fornecedor real'], 'MA-01': [B, 'GA4 real'], 'MA-02': [B, 'Meta real'], 'MA-03': [B, 'pixels reais'], 'MA-05': [B, 'catalogos reais'], 'MA-06': [B, 'Pinterest real'],
  'MA-07': [B, 'conversao paga exige contas de anuncios'], 'MA-08': [B, 'Merchant/Meta reais'], 'PED-06': [B, 'Melhor Envio real'], 'PED-07': [P, 'conciliacao com fixture | Pix real ausente'], 'LOJ-01': [B, 'DNS real'],
  'LOJ-10': [DD, 'especificacao funcional nao definida'], 'LOJ-11': [DD, 'especificacao funcional nao definida'], 'ACC-03': [P, 'cobranca SaaS simulada | cobranca real exige PSP e precos'], 'ACC-07': [B, 'atendimento humano real'], 'ACC-09': [DD, 'taxa Pix depende de precos (Q12/Q28)'], 'COM-03': [B, 'WhatsApp real'],
  'NAV-15': [P, 'contrato DNS/SSL simulado | DNS real bloqueado'], 'NAV-21': [P, 'configuracao e manifesto | nenhum pixel real ativado'], 'NAV-22': [P, 'contrato, saude, regras, contingencia, high-ticket, parcelamento/Pix | gateways reais bloqueados'],
  'NAV-24': [DD, 'simulado | valores e taxas dependem de decisao; nada e cobrado'], 'NAV-26': [P, 'templates com variaveis permitidas | envio simulado'], 'KRA-03': [P, 'criar/editar produto por proposta, rascunho por texto, auditoria de imagem/ALT | geracao/edicao de imagem por IA bloqueada (sem modelo autorizado)'],
};
const itens = [...fonte.Q.map((x) => ({ id: x.id, g: 'Q', t: x.criterio })), ...fonte.NUV.map((x) => ({ id: x.id, g: 'NUV', t: x.titulo })), ...fonte.ADM.map((x) => ({ id: x.id, g: 'ADM', t: x.titulo })), ...fonte.ART.map((x) => ({ id: x.id, g: 'ARTIGO', t: x.titulo })), ...comp.map((r) => ({ id: r[0], g: 'COMPLEMENTAR', t: r[1] }))];
const erros = []; const rows = [];
for (const it of itens) {
  const e = it.g === 'COMPLEMENTAR' ? (() => { const r = comp.find((x) => x[0] === it.id); return { s: r[2], t: r[3] ? r[3].split(',') : [], n: r[5] }; })() : st.get(it.id);
  if (!e) { erros.push(`sem status: ${it.id}`); continue; }
  const files = [...new Set(e.t.flatMap((t) => [...(tagFile.get(t) ?? [])]))]; for (const t of e.t) if (!tagFile.has(t)) erros.push(`${it.id}: tag sem teste ${t}`);
  let cat; let reason;
  if (['IN', 'EV'].includes(e.s)) { cat = I; reason = e.n; if (!files.length) erros.push(`${it.id}: implementado sem teste`); if (M[it.id]) erros.push(`${it.id}: implementado mas listado como pendente`); }
  else { const m = M[it.id]; if (!m) { erros.push(`sem classificacao manual: ${it.id} (${e.s})`); continue; } [cat, reason] = m; }
  rows.push({ id: it.id, grupo: it.g, titulo: String(it.t ?? '').slice(0, 120), categoria: cat, statusMatriz: e.s, tags: e.t, arquivosDeTeste: files, motivo: reason, homologado: false });
}
for (const k of Object.keys(M)) if (!rows.find((r) => r.id === k)) erros.push(`classificacao orfa: ${k}`);
if (erros.length) { console.error(erros.join('\n')); process.exit(1); }
const cont = rows.reduce((a, r) => { a[r.categoria] = (a[r.categoria] ?? 0) + 1; return a; }, {}); cont.HOMOLOGADO = 0;
fs.writeFileSync(`${D}/CLASSIFICACAO-FINAL.json`, JSON.stringify({ geradoEm: new Date().toISOString().slice(0, 10), total: rows.length, contagem: cont, observacao: 'Nenhum item foi homologado (depende de aceite do proprietario). Q50 NO-GO comercial mantido.', itens: rows }, null, 1));
const md = ['# Classificação final dos 202 requisitos', '', `Gerada por \`node scripts/classify-final.mjs\` (${new Date().toISOString().slice(0, 10)}). Menu, contrato, fixture ou endpoint isolados **não** contam como implementação integral: "implementado e testado" exige teste com a tag do requisito. **Homologado: 0** (exige aceite do proprietário). Q50 NO-GO comercial mantido.`, '',
  '| Categoria | Itens |', '|---|---:|', ...Object.entries(cont).map(([k, v]) => `| ${k} | ${v} |`), `| **Total** | **${rows.length}** |`, '', '| ID | Grupo | Categoria | Evidência (testes) | O que existe / o que falta |', '|---|---|---|---|---|', ...rows.map((r) => `| ${r.id} | ${r.grupo} | ${r.categoria} | ${r.arquivosDeTeste.join(', ') || '—'} | ${String(r.motivo).replace(/\|/g, '/').slice(0, 220)} |`), ''];
fs.writeFileSync(`${D}/CLASSIFICACAO-FINAL.md`, md.join('\n')); console.log(JSON.stringify({ total: rows.length, contagem: cont }));

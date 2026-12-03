// Marketing Factory (10-01..10-07) conforme TDC-MKT-AD13: estacao operacional de agencia dentro do TDC. Nada aqui publica, envia, gasta ou ativa
// conector: campanha rascunho != programada != publicada; proposta de orcamento != autorizacao de gasto; efeito externo fica BLOQUEADO e registrado.
// Dado ausente/denominador zero = "indisponivel", nunca zero. Consentimento e opt-out bloqueiam comunicacao. Tudo por organizacao (sem vazamento).
import crypto from 'node:crypto';
import { newId, nowIso, tx } from './db.js';
import { bad, j, parse, aud, need, str, num, oneOf, uniq, recGet, recMust, recList, recPut, recHistory, KEY } from './kit.js';

const R = (e, p, a) => e._assert(p, a, { orgId: p.orgId });
const strip = (r) => { const { id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = r; void [id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return rest; };
const arr = (v, name, max = 50) => { need(Array.isArray(v) && v.length <= max, 'BAD_REQUEST', `${name} inválido`); return v.map((x) => str(x, name, { max: 200 })); };
const meta = (r) => ({ key: r.key, status: r.status, ver: r.ver, updatedAt: r.updatedAt });
const kindList = (kind) => (e, p, o) => { R(e, p, 'mkt.read'); return recList(e, p, kind, o); };

// ================= MKT-01 Marketing Factory: clientes, briefing, estrategia, plano, calendario =================
export const BRIEF_FLOW = Object.freeze({ rascunho: ['aguardando_aprovacao'], aguardando_aprovacao: ['aprovado', 'rascunho'], aprovado: ['em_execucao'], em_execucao: ['concluido'], concluido: [] });
export function putClient(e, p, key, { name, notes = '' }) { R(e, p, 'mkt.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); return recPut(e, p, 'mclient', key, { name: str(name, 'nome'), notes: String(notes).slice(0, 500) }, { auditAction: 'mkt.client' }); }
export const clients = kindList('mclient');
export function putBrief(e, p, key, d) {
  R(e, p, 'mkt.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const cur = recGet(e, p, 'mbrief', key); need(!cur || cur.status === 'rascunho', 'CONFLICT', 'briefing em aprovação ou aprovado é imutável; peça revisão');
  recMust(e, p, 'mclient', str(d.client, 'cliente', { max: 48 })); if (d.brand) recMust(e, p, 'mbrand', d.brand);
  const objectives = (d.objectives ?? []).map((o) => ({ text: str(o.text, 'objetivo', { max: 300 }), metric: oneOf(o.metric, ['ctr', 'cpc', 'cpa', 'roas', 'roi', 'conversions', 'sessions', 'revenue'], 'métrica'), target: num(o.target, 'meta', { min: 0 }), by: str(o.by, 'prazo', { max: 40 }) })); need(objectives.length > 0, 'BAD_REQUEST', 'o briefing precisa de ao menos um objetivo mensurável');
  return recPut(e, p, 'mbrief', key, { title: str(d.title, 'título'), client: d.client, brand: d.brand ?? null, scope: str(d.scope, 'escopo', { max: 1500 }), objectives, channels: arr(d.channels ?? [], 'canais', 20), personas: (d.personas ?? []).map((x) => ({ name: str(x.name, 'persona', { max: 80 }), source: str(x.source, 'fonte da persona (obrigatória)', { max: 300 }) })), deliverables: arr(d.deliverables ?? [], 'entregáveis', 40), kpis: arr(d.kpis ?? [], 'KPIs', 20) }, { status: 'rascunho', auditAction: 'mkt.brief' });
}
export function advanceBrief(e, p, key, to) {
  const b = recMust(e, p, 'mbrief', key); need(BRIEF_FLOW[b.status]?.includes(to), 'CONFLICT', `transição ${b.status} → ${to} não permitida`);
  if (to === 'aprovado') { R(e, p, 'mkt.approve'); need(b.createdBy !== p.id, 'SEPARATION_OF_DUTIES', 'Separação de funções: outra pessoa precisa aprovar.'); } else R(e, p, 'mkt.write');
  return recPut(e, p, 'mbrief', key, strip(b), { status: to, auditAction: `mkt.brief.${to}` });
}
export const briefs = kindList('mbrief');
export function putStrategy(e, p, key, d) {
  R(e, p, 'mkt.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const b = recMust(e, p, 'mbrief', str(d.brief, 'briefing', { max: 48 })); need(['aprovado', 'em_execucao'].includes(b.status), 'CONFLICT', 'a estratégia exige briefing aprovado');
  return recPut(e, p, 'mstrategy', key, { brief: d.brief, summary: str(d.summary, 'resumo', { max: 1500 }), channels: arr(d.channels ?? b.channels, 'canais', 20), targets: (d.targets ?? []).map((t) => ({ metric: str(t.metric, 'métrica', { max: 30 }), target: num(t.target, 'meta', { min: 0 }) })), research: (d.research ?? []).map((r) => ({ finding: str(r.finding, 'achado', { max: 300 }), source: str(r.source, 'fonte (obrigatória)', { max: 300 }), kind: oneOf(r.kind ?? 'hipotese', ['fato', 'hipotese'], 'tipo') })), decisions: arr(d.decisions ?? [], 'decisões', 30) }, { auditAction: 'mkt.strategy' });
}
export const strategies = kindList('mstrategy');
// ---- campanha: maquina de estados com gates (efeito externo sempre bloqueado nesta versao) ----
export const CAMPAIGN_FLOW = Object.freeze({ rascunho: ['aguardando_aprovacao'], aguardando_aprovacao: ['aprovada', 'rascunho'], aprovada: ['programada', 'rascunho'], programada: ['rascunho'], publicada: [] });
export function putCampaign(e, p, key, d) {
  R(e, p, 'mkt.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const cur = recGet(e, p, 'mcampaign', key); need(!cur || cur.status === 'rascunho', 'CONFLICT', 'só campanha em rascunho pode ser editada'); if (d.strategy) recMust(e, p, 'mstrategy', d.strategy);
  return recPut(e, p, 'mcampaign', key, { name: str(d.name, 'nome'), strategy: d.strategy ?? null, brand: d.brand ?? null, objective: str(d.objective, 'objetivo', { max: 300 }), channels: arr(d.channels ?? [], 'canais', 20), assets: arr(d.assets ?? [], 'ativos', 60), calendar: [], budgetProposal: cur?.budgetProposal ?? null, utm: cur?.utm ?? null }, { status: 'rascunho', auditAction: 'mkt.campaign' });
}
export function advanceCampaign(e, p, key, to) {
  const c = recMust(e, p, 'mcampaign', key); need(CAMPAIGN_FLOW[c.status]?.includes(to), 'CONFLICT', `transição ${c.status} → ${to} não permitida`);
  if (to === 'aprovada') { R(e, p, 'mkt.approve'); need(c.updatedBy !== p.id && c.createdBy !== p.id, 'SEPARATION_OF_DUTIES', 'Separação de funções: outra pessoa precisa aprovar.'); for (const a of c.assets) { const as = recGet(e, p, 'mcontent', a); need(as, 'NOT_FOUND', `ativo ${a} não existe`); need(as.rights !== 'desconhecido', 'RIGHTS_UNVERIFIED', `direitos do ativo ${a} não verificados`); need(Object.values(as.approvals ?? {}).length > 0 || as.status === 'aprovado', 'CONFLICT', `ativo ${a} sem aprovação`); } }
  else if (to === 'programada') { R(e, p, 'mkt.approve'); need(c.channels.length > 0 && c.calendar.length > 0, 'CONFLICT', 'programação exige canais e itens de calendário'); need(c.budgetProposal === null || c.budgetProposal.authorization, 'SPEND_BLOCKED', 'orçamento proposto não está autorizado: proposta não é autorização de gasto'); }
  else R(e, p, 'mkt.write');
  return recPut(e, p, 'mcampaign', key, strip(c), { status: to, auditAction: `mkt.campaign.${to}` });
}
export function scheduleItem(e, p, key, { at, channel, title, assetKey }) {
  R(e, p, 'mkt.write'); const c = recMust(e, p, 'mcampaign', key); need(c.status === 'rascunho', 'CONFLICT', 'calendário só muda em rascunho'); need(Number.isFinite(Date.parse(at)), 'BAD_REQUEST', 'data inválida'); need(c.channels.includes(channel), 'BAD_REQUEST', 'canal fora da campanha');
  const d = strip(c); d.calendar = [...d.calendar, { id: `i${d.calendar.length + 1}`, at: new Date(at).toISOString(), channel, title: str(title, 'título', { max: 200 }), assetKey: assetKey ?? null }].sort((x, y) => (x.at < y.at ? -1 : 1)); return recPut(e, p, 'mcampaign', key, d, { auditAction: 'mkt.calendar' });
}
// Publicar: nunca ha efeito externo. Registra ExecutionIntent bloqueada com a causa; sucesso so existiria com retorno comprovado do provedor.
export function publishIntent(e, p, key, { channel }) {
  R(e, p, 'mkt.approve'); const c = recMust(e, p, 'mcampaign', key); need(c.status === 'programada', 'CONFLICT', 'publicação exige campanha programada'); const conn = e.db.prepare("SELECT 1 FROM integrations WHERE org_id=? AND status='active' AND kind LIKE ?").get(p.orgId, `%${String(channel).replace(/[^a-z0-9_-]/gi, '').slice(0, 20)}%`);
  const reason = conn ? 'integração ativa encontrada, mas a execução externa permanece desativada nesta etapa (N0/N1)' : 'sem conector ativo e autorizado para o canal'; const k = `int-${newId('i').slice(2, 10)}`;
  recPut(e, p, 'mintent', k, { campaign: key, channel, state: 'blocked', reason, level: 'N1' }, { status: 'blocked', auditAction: 'mkt.publish.blocked' }); aud(e, p, 'mkt.publish', `campaign:${key}`, 'deny', reason);
  throw bad('EXTERNAL_BLOCKED', reason, { reason, intent: k, state: 'blocked' });
}
// ---- orcamento: proposta (rascunho) != autorizacao; autorizacao e decisao humana critica e separada
export function proposeBudget(e, p, key, { amount, currency = 'BRL', period, rationale }) {
  R(e, p, 'mkt.write'); const c = recMust(e, p, 'mcampaign', key); need(c.status === 'rascunho', 'CONFLICT', 'orçamento só muda em rascunho'); const d = strip(c); d.budgetProposal = { amount: num(amount, 'valor', { min: 0, max: 1e9 }), currency: oneOf(currency, ['BRL', 'USD', 'EUR'], 'moeda'), period: str(period, 'período', { max: 60 }), rationale: str(rationale, 'justificativa', { max: 500 }), authorization: null, proposedBy: p.id };
  return recPut(e, p, 'mcampaign', key, d, { auditAction: 'mkt.budget.propose' });
}
export function authorizeBudget(e, p, key, { note = '' }) {
  e._assert(p, 'mkt.approve', { orgId: p.orgId, critical: true }); const c = recMust(e, p, 'mcampaign', key); need(c.budgetProposal, 'CONFLICT', 'não há proposta de orçamento'); need(c.budgetProposal.proposedBy !== p.id, 'SEPARATION_OF_DUTIES', 'Separação de funções: outra pessoa precisa autorizar.');
  const d = strip(c); d.budgetProposal = { ...d.budgetProposal, authorization: { by: p.id, at: nowIso(), note: String(note).slice(0, 300), recorded: 'autorização registrada; nenhum gasto é executado pelo TDC nesta etapa' } }; return recPut(e, p, 'mcampaign', key, d, { status: c.status, auditAction: 'mkt.budget.authorize' });
}
export function trySpend(e, p, key, { amount }) {
  R(e, p, 'mkt.approve'); const c = recMust(e, p, 'mcampaign', key); const bp = c.budgetProposal; num(amount, 'valor', { min: 0.01 });
  const reason = !bp ? 'sem proposta de orçamento' : !bp.authorization ? 'orçamento R$0 sem autorização distinta: gasto bloqueado' : amount > bp.amount ? 'valor acima do autorizado' : 'autorizado, porém a execução externa de gasto está desativada nesta etapa';
  aud(e, p, 'mkt.spend', `campaign:${key}`, 'deny', reason); throw bad('SPEND_BLOCKED', reason, { reason });
}
export const campaigns = kindList('mcampaign');
export const campaignHistory = (e, p, key) => { R(e, p, 'mkt.read'); return recHistory(e, p, 'mcampaign', key); };

// ================= MKT-02 Brand Center: marca, kit versionado, aprovacao, distribuicao =================
export function putBrand(e, p, key, { name, voice = '' }) { R(e, p, 'mkt.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); return recPut(e, p, 'mbrand', key, { name: str(name, 'nome'), voice: String(voice).slice(0, 500) }, { auditAction: 'mkt.brand' }); }
export const brands = kindList('mbrand');
const HEX = /^#[0-9a-fA-F]{6}$/;
export function newKit(e, p, brand, d) {
  R(e, p, 'mkt.write'); recMust(e, p, 'mbrand', brand); const n = recList(e, p, 'mkit').filter((k) => k.brand === brand).length + 1; const key = `${brand}-v${n}`;
  const colors = d.colors ?? {}; need(Object.keys(colors).length > 0 && Object.values(colors).every((c) => HEX.test(c)), 'BAD_REQUEST', 'cores devem ser #RRGGBB'); const rights = arr(d.assets ?? [], 'ativos', 40);
  return recPut(e, p, 'mkit', key, { brand, version: n, colors, fonts: arr(d.fonts ?? [], 'fontes', 10), logoRefs: arr(d.logoRefs ?? [], 'logos', 20), voice: String(d.voice ?? '').slice(0, 800), restrictions: arr(d.restrictions ?? [], 'restrições', 30), licensedAssets: rights, guidelines: String(d.guidelines ?? '').slice(0, 2000), distributedTo: [] }, { status: 'rascunho', auditAction: 'mkt.kit' });
}
export function approveKit(e, p, key) {
  R(e, p, 'mkt.approve'); const k = recMust(e, p, 'mkit', key); need(k.status === 'rascunho', 'CONFLICT', 'kit já decidido'); need(k.createdBy !== p.id, 'SEPARATION_OF_DUTIES', 'Separação de funções: outra pessoa precisa aprovar.');
  for (const o of recList(e, p, 'mkit', { status: 'aprovado' }).filter((x) => x.brand === k.brand)) recPut(e, p, 'mkit', o.key, strip(o), { status: 'substituido', auditAction: 'mkt.kit.supersede' });
  return recPut(e, p, 'mkit', key, strip(k), { status: 'aprovado', auditAction: 'mkt.kit.approve' });
}
export function distributeKit(e, p, key, consumer) {
  R(e, p, 'mkt.write'); const k = recMust(e, p, 'mkit', key); need(k.status === 'aprovado', 'CONFLICT', 'só kit aprovado é distribuído'); oneOf(consumer, ['agentes', 'commerce', 'design', 'site', 'campaign-studio'], 'consumidor'); const d = strip(k); d.distributedTo = uniq([...d.distributedTo, consumer]);
  return recPut(e, p, 'mkit', key, d, { status: 'aprovado', auditAction: 'mkt.kit.distribute' });
}
export const currentKit = (e, p, brand) => { R(e, p, 'mkt.read'); return recList(e, p, 'mkit', { status: 'aprovado' }).find((k) => k.brand === brand) ?? null; };
export const kits = (e, p) => { R(e, p, 'mkt.read'); return recList(e, p, 'mkit'); };

// ================= MKT-03 Creative Studio: conteudo, revisoes, direitos, aprovacao por canal =================
export function putContent(e, p, key, d) {
  R(e, p, 'mkt.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const cur = recGet(e, p, 'mcontent', key); const type = oneOf(d.type, ['copy', 'roteiro', 'imagem', 'video', 'social', 'anuncio', 'landing'], 'tipo'); const rights = oneOf(d.rights ?? 'desconhecido', ['proprio', 'licenciado', 'desconhecido'], 'direitos'); if (d.brand) recMust(e, p, 'mbrand', d.brand);
  const rev = { n: (cur?.revisions?.length ?? 0) + 1, body: str(d.body, 'conteúdo', { max: 8000 }), by: p.id, at: nowIso() }; return recPut(e, p, 'mcontent', key, { title: str(d.title, 'título'), type, brand: d.brand ?? cur?.brand ?? null, rights, license: d.license ?? cur?.license ?? null, channels: arr(d.channels ?? cur?.channels ?? [], 'canais', 20), body: rev.body, revisions: [...(cur?.revisions ?? []), rev], approvals: {}, variants: cur?.variants ?? [] }, { status: 'rascunho', auditAction: 'mkt.content' });
}
export function addVariant(e, p, key, { label, body }) { R(e, p, 'mkt.write'); const c = recMust(e, p, 'mcontent', key); const d = strip(c); need(d.variants.length < 10, 'LIMIT_EXCEEDED', 'máximo de 10 variações'); d.variants = [...d.variants, { label: str(label, 'rótulo', { max: 40 }), body: str(body, 'conteúdo', { max: 8000 }), by: p.id }]; return recPut(e, p, 'mcontent', key, d, { auditAction: 'mkt.variant' }); }
export function approveContent(e, p, key, channel) {
  R(e, p, 'mkt.approve'); const c = recMust(e, p, 'mcontent', key); need(c.channels.includes(channel), 'BAD_REQUEST', 'canal fora do conteúdo'); need(c.rights !== 'desconhecido', 'RIGHTS_UNVERIFIED', 'direitos não verificados'); need(c.createdBy !== p.id && c.updatedBy !== p.id, 'SEPARATION_OF_DUTIES', 'Separação de funções: outra pessoa precisa aprovar.');
  if (c.brand) { const kit = currentKit(e, p, c.brand); need(kit, 'CONFLICT', 'a marca não tem kit aprovado'); }
  const d = strip(c); d.approvals = { ...d.approvals, [channel]: { by: p.id, at: nowIso(), rev: c.revisions.length } }; return recPut(e, p, 'mcontent', key, d, { status: Object.keys(d.approvals).length === c.channels.length ? 'aprovado' : 'rascunho', auditAction: 'mkt.content.approve' });
}
export const contents = kindList('mcontent');

// ================= MKT-04 Analytics: datasets, ingestao idempotente, metricas deterministicas, reconciliacao =================
const COLS = ['day', 'brand', 'channel', 'campaign', 'currency', 'impressions', 'clicks', 'spend', 'conversions', 'revenue', 'sessions'];
export function parseCsv(text) { const rows = []; let cur = []; let f = ''; let q = false; for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"' && text[i + 1] === '"') { f += '"'; i++; } else if (c === '"') q = false; else f += c; } else if (c === '"') q = true; else if (c === ',') { cur.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; cur.push(f); f = ''; if (cur.some((x) => x !== '')) rows.push(cur); cur = []; } else f += c; } cur.push(f); if (cur.some((x) => x !== '')) rows.push(cur); return rows; }
export function putDataset(e, p, key, { name, source, timezone = 'America/Sao_Paulo', currency = 'BRL' }) { R(e, p, 'mkt.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); return recPut(e, p, 'mdataset', key, { name: str(name, 'nome'), source: str(source, 'fonte (obrigatória)', { max: 200 }), timezone, currency: oneOf(currency, ['BRL', 'USD', 'EUR'], 'moeda'), importedRows: 0, lastImportAt: null }, { auditAction: 'mkt.dataset' }); }
export function importCsv(e, p, key, csv) {
  R(e, p, 'mkt.write'); const ds = recMust(e, p, 'mdataset', key); need(typeof csv === 'string' && csv.length > 0 && csv.length <= 2_000_000, 'BAD_REQUEST', 'CSV inválido'); const rows = parseCsv(csv); const head = rows.shift()?.map((h) => h.trim().toLowerCase()) ?? []; need(head.includes('day'), 'BAD_REQUEST', 'o CSV precisa da coluna day'); const unknown = head.filter((h) => !COLS.includes(h)); need(unknown.length === 0, 'BAD_REQUEST', `colunas desconhecidas: ${unknown.join(', ')}`);
  let inserted = 0; let dup = 0; const rejected = []; const NUM = ['impressions', 'clicks', 'spend', 'conversions', 'revenue', 'sessions'];
  tx(e.db, () => { rows.forEach((r, i) => { const o = Object.fromEntries(head.map((h, k) => [h, (r[k] ?? '').trim()])); if (!/^\d{4}-\d{2}-\d{2}$/.test(o.day)) { rejected.push({ line: i + 2, reason: 'day inválido' }); return; } const nums = {}; for (const c of NUM) { if (o[c] === undefined || o[c] === '') nums[c] = null; else { const v = Number(o[c]); if (!Number.isFinite(v) || v < 0) { rejected.push({ line: i + 2, reason: `${c} inválido` }); return; } nums[c] = v; } } const cur = o.currency || ds.currency; if (!['BRL', 'USD', 'EUR'].includes(cur)) { rejected.push({ line: i + 2, reason: 'moeda inválida' }); return; }
    const rk = crypto.createHash('sha256').update([o.day, o.brand ?? '', o.channel ?? '', o.campaign ?? '', cur].join('|')).digest('hex').slice(0, 24); const res = e.db.prepare('INSERT OR IGNORE INTO mkt_obs(id,org_id,dataset_id,row_key,day,brand,channel,campaign,currency,impressions,clicks,spend,conversions,revenue,sessions) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(newId('obs'), p.orgId, key, rk, o.day, o.brand ?? '', o.channel ?? '', o.campaign ?? '', cur, nums.impressions, nums.clicks, nums.spend, nums.conversions, nums.revenue, nums.sessions); if (res.changes) inserted++; else dup++; }); });
  const total = e.db.prepare('SELECT COUNT(*) n FROM mkt_obs WHERE org_id=? AND dataset_id=?').get(p.orgId, key).n; recPut(e, p, 'mdataset', key, { ...strip(ds), importedRows: total, lastImportAt: nowIso() }, { auditAction: 'mkt.dataset.import' }); return { inserted, duplicates: dup, rejected: rejected.slice(0, 20), rejectedCount: rejected.length, total };
}
const ratio = (a, b) => (a === null || b === null || b === 0 ? null : a / b); const sumN = (rows, c) => { const v = rows.map((r) => r[c]).filter((x) => x !== null && x !== undefined); return v.length ? v.reduce((a, b) => a + b, 0) : null; };
export const METRICS = Object.freeze({ ctr: 'cliques / impressões', cpc: 'gasto / cliques', cpa: 'gasto / conversões', roas: 'receita atribuída / gasto', roi: '(receita − gasto) / gasto', cvr: 'conversões / cliques' });
export function metrics(e, p, { dataset, from, to, brand, channel, campaign, groupBy = 'channel' } = {}) {
  R(e, p, 'mkt.read'); oneOf(groupBy, ['channel', 'campaign', 'brand', 'day', 'currency'], 'agrupamento'); const w = ['org_id=?']; const a = [p.orgId]; if (dataset) { w.push('dataset_id=?'); a.push(dataset); } if (from) { w.push('day>=?'); a.push(from); } if (to) { w.push('day<=?'); a.push(to); } if (brand) { w.push('brand=?'); a.push(brand); } if (channel) { w.push('channel=?'); a.push(channel); } if (campaign) { w.push('campaign=?'); a.push(campaign); }
  const rows = e.db.prepare(`SELECT * FROM mkt_obs WHERE ${w.join(' AND ')}`).all(...a); const currencies = uniq(rows.map((r) => r.currency)); const grp = new Map(); for (const r of rows) { const k = `${groupBy === 'currency' ? '' : r.currency}|${r[groupBy] ?? ''}`; (grp.get(k) ?? grp.set(k, []).get(k)).push(r); }
  const calc = (rs) => { const im = sumN(rs, 'impressions'); const cl = sumN(rs, 'clicks'); const sp = sumN(rs, 'spend'); const cv = sumN(rs, 'conversions'); const rv = sumN(rs, 'revenue'); const ss = sumN(rs, 'sessions'); const roas = ratio(rv, sp); return { impressions: im, clicks: cl, spend: sp, conversions: cv, revenue: rv, sessions: ss, ctr: ratio(cl, im), cpc: ratio(sp, cl), cpa: ratio(sp, cv), roas, roi: sp === null || rv === null || sp === 0 ? null : (rv - sp) / sp, cvr: ratio(cv, cl), rows: rs.length }; };
  return { groups: [...grp.entries()].map(([k, rs]) => ({ currency: rs[0].currency, group: k.split('|')[1], ...calc(rs) })).sort((x, y) => (x.group < y.group ? -1 : 1)), currencies, mixedCurrency: currencies.length > 1, definitions: METRICS, rows: rows.length, note: 'Denominador zero ou dado faltante = indisponível (null), nunca zero. Moedas não são somadas entre si. Não soma alcance/usuários únicos de fontes sobrepostas.', attribution: 'plataforma (modelo e janela dependem da fonte); não é receita reconciliada' };
}
export function reconcile(e, p, key, declared) {
  R(e, p, 'mkt.read'); recMust(e, p, 'mdataset', key); const m = metrics(e, p, { dataset: key, groupBy: 'currency' }); need(declared && typeof declared === 'object', 'BAD_REQUEST', 'informe os totais declarados pela origem'); const out = [];
  for (const g of m.groups) for (const c of ['spend', 'revenue', 'clicks', 'impressions', 'conversions']) { if (declared[c] === undefined) continue; const d = num(declared[c], c, { min: 0 }); const got = g[c]; out.push({ currency: g.currency, metric: c, declared: d, observed: got, diff: got === null ? null : got - d, ok: got !== null && Math.abs(got - d) < 0.005 }); }
  return { dataset: key, checks: out, reconciled: out.length > 0 && out.every((c) => c.ok), note: 'Reconciliação compara com totais declarados pela fonte; sem totais não há reconciliação.' };
}
export const datasets = kindList('mdataset');

// ================= MKT-05 SEO e conteudo: auditoria tecnica de fixture local, robots, sitemap, clusters =================
const tag = (html, re) => [...html.matchAll(re)];
export function seoAudit(e, p, { url = 'fixture://local', html, robots = null }) {
  R(e, p, 'mkt.read'); need(typeof html === 'string' && html.length > 0 && html.length <= 500_000, 'BAD_REQUEST', 'HTML inválido (use um arquivo/fixture local; o TDC não faz crawl de propriedade sem autorização)'); const f = []; const add = (level, code, msg) => f.push({ level, code, message: msg });
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1]?.trim() ?? null; const desc = /<meta\s+[^>]*name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] ?? null; const canon = /<link\s+[^>]*rel=["']canonical["'][^>]*href=["']([^"']*)["']/i.exec(html)?.[1] ?? null; const robotsMeta = /<meta\s+[^>]*name=["']robots["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] ?? null; const lang = /<html[^>]*\slang=["']([^"']+)["']/i.exec(html)?.[1] ?? null;
  const h1 = tag(html, /<h1[\s>]/gi).length; const heads = tag(html, /<h([1-6])[\s>]/gi).map((m) => Number(m[1])); const imgs = tag(html, /<img\b[^>]*>/gi).map((m) => m[0]); const noAlt = imgs.filter((i) => !/\salt=["'][^"']+["']/i.test(i)).length; const links = tag(html, /<a\s+[^>]*href=["']([^"']+)["']/gi).map((m) => m[1]); const ext = links.filter((l) => /^https?:\/\//i.test(l)).length; const ld = tag(html, /<script[^>]*application\/ld\+json[^>]*>/gi).length; const viewport = /<meta\s+[^>]*name=["']viewport["']/i.test(html);
  if (!title) add('error', 'title.missing', 'Falta <title>'); else if (title.length < 15 || title.length > 70) add('warn', 'title.length', `<title> com ${title.length} caracteres (recomendado 15–70)`);
  if (!desc) add('warn', 'meta.description.missing', 'Falta meta description'); else if (desc.length > 170) add('warn', 'meta.description.length', `meta description com ${desc.length} caracteres`);
  if (!canon) add('warn', 'canonical.missing', 'Falta link canonical'); if (/noindex/i.test(robotsMeta ?? '')) add('error', 'robots.noindex', 'A página está marcada como noindex');
  if (h1 === 0) add('error', 'h1.missing', 'Falta <h1>'); else if (h1 > 1) add('warn', 'h1.multiple', `${h1} elementos <h1>`); for (let i = 1; i < heads.length; i++) if (heads[i] - heads[i - 1] > 1) { add('warn', 'headings.skip', `Salto de nível de título (h${heads[i - 1]} → h${heads[i]})`); break; }
  if (noAlt) add('warn', 'img.alt', `${noAlt} imagem(ns) sem texto alternativo`); if (!lang) add('warn', 'lang.missing', 'Falta atributo lang em <html>'); if (!viewport) add('warn', 'viewport.missing', 'Falta meta viewport'); if (!ld) add('info', 'schema.missing', 'Sem dados estruturados JSON-LD');
  let robotsRes = null; if (robots !== null) { const dis = [...robots.matchAll(/^\s*disallow:\s*(\S*)/gim)].map((m) => m[1]); robotsRes = { blocksAll: dis.includes('/'), disallow: dis.filter(Boolean).slice(0, 20), sitemaps: [...robots.matchAll(/^\s*sitemap:\s*(\S+)/gim)].map((m) => m[1]) }; if (robotsRes.blocksAll) add('error', 'robots.blocks-all', 'robots.txt bloqueia todo o site'); }
  const score = Math.max(0, 100 - f.filter((x) => x.level === 'error').length * 20 - f.filter((x) => x.level === 'warn').length * 6);
  return { source: 'fixture local (HTML fornecido)', url, facts: { title, titleLength: title?.length ?? null, metaDescriptionLength: desc?.length ?? null, canonical: canon, robotsMeta, lang, h1Count: h1, headings: heads.length, images: imgs.length, imagesWithoutAlt: noAlt, links: links.length, externalLinks: ext, jsonLd: ld }, robots: robotsRes, findings: f, score, limits: ['sem medição de velocidade (Lighthouse exige navegador e rede)', 'sem posição no Google: não se promete ranqueamento', 'chamadas dinâmicas/JS não são executadas'] };
}
export function parseSitemap(xml) { need(typeof xml === 'string' && xml.length <= 1_000_000, 'BAD_REQUEST', 'sitemap inválido'); const urls = [...xml.matchAll(/<url>[\s\S]*?<loc>([^<]+)<\/loc>[\s\S]*?<\/url>/g)].map((m) => m[1].trim()); const dup = urls.length - new Set(urls).size; const bad2 = urls.filter((u) => !/^https?:\/\//i.test(u)); return { urls: urls.length, duplicates: dup, invalid: bad2.slice(0, 10), findings: [...(dup ? [{ level: 'warn', message: `${dup} URL(s) duplicada(s)` }] : []), ...(bad2.length ? [{ level: 'error', message: `${bad2.length} URL(s) inválida(s)` }] : [])] }; }
const STOP = new Set(['de', 'da', 'do', 'para', 'com', 'em', 'o', 'a', 'os', 'as', 'um', 'uma', 'e', 'the', 'of', 'for', 'and']);
export function keywordClusters(e, p, keywords) {
  R(e, p, 'mkt.read'); const ks = arr(keywords, 'palavras-chave', 300).map((k) => k.toLowerCase()); const tok = (k) => k.split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 2 && !STOP.has(t)); const freq = new Map(); for (const k of ks) for (const t of new Set(tok(k))) freq.set(t, (freq.get(t) ?? 0) + 1);
  const cl = new Map(); const un = []; for (const k of ks) { const ts = tok(k).sort((a, b) => (freq.get(b) - freq.get(a)) || (a < b ? -1 : 1)); const head = ts.find((t) => freq.get(t) > 1); if (head) (cl.get(head) ?? cl.set(head, []).get(head)).push(k); else un.push(k); }
  return { clusters: [...cl.entries()].map(([head, items]) => ({ head, items })).sort((x, y) => y.items.length - x.items.length), unclustered: un, kind: 'hipótese', note: 'Agrupamento por termo comum; intenção, volume e concorrência são hipóteses e não são inferidos.' };
}
export function putEditorial(e, p, key, { title, keyword, dueDate, status = 'ideia' }) { R(e, p, 'mkt.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); oneOf(status, ['ideia', 'briefing', 'rascunho', 'revisao', 'aprovado'], 'estado'); return recPut(e, p, 'meditorial', key, { title: str(title, 'título'), keyword: str(keyword, 'palavra-chave', { max: 100 }), dueDate: dueDate ?? null }, { status, auditAction: 'mkt.editorial' }); }
export const editorial = kindList('meditorial');

// ================= MKT-06 CRM: contatos, consentimento, opt-out, segmentos, pipeline, envio simulado =================
const normEmail = (s) => String(s ?? '').trim().toLowerCase(); const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/; const normPhone = (s) => String(s ?? '').replace(/\D+/g, '');
const ckey = (email) => `ct-${crypto.createHash('sha256').update(email).digest('hex').slice(0, 14)}`;
export const PURPOSES = Object.freeze(['marketing', 'transacional', 'pesquisa']); export const CHANNELS = Object.freeze(['email', 'whatsapp', 'sms']);
export function putContact(e, p, { name, email, phone, source, tags = [] }) {
  R(e, p, 'mkt.write'); const em = normEmail(email); need(EMAIL.test(em), 'BAD_REQUEST', 'e-mail inválido'); const key = ckey(em); const cur = recGet(e, p, 'mcontact', key);
  const ph = phone ? normPhone(phone) : (cur?.phone ?? null); const dupPhone = ph ? recList(e, p, 'mcontact').find((c) => c.phone === ph && c.key !== key) : null; const r = recPut(e, p, 'mcontact', key, { name: str(name, 'nome', { max: 120 }), email: em, phone: ph, source: str(source, 'origem do contato (obrigatória)', { max: 200 }), tags: arr(tags, 'tags', 20), possibleDuplicateOf: dupPhone?.key ?? null, erased: false }, { auditAction: 'mkt.contact' });
  return { ...r, created: !cur, possibleDuplicateOf: dupPhone?.key ?? null };
}
const consentRow = (e, p, key, channel, purpose) => recGet(e, p, 'mconsent', `${key}.${channel}.${purpose}`);
export function setConsent(e, p, contactKey, { channel, purpose, granted, evidence }) {
  R(e, p, 'mkt.write'); recMust(e, p, 'mcontact', contactKey); oneOf(channel, CHANNELS, 'canal'); oneOf(purpose, PURPOSES, 'finalidade'); need(typeof granted === 'boolean', 'BAD_REQUEST', 'granted deve ser booleano'); if (granted) str(evidence, 'evidência do consentimento (obrigatória)', { max: 300 });
  const cur = consentRow(e, p, contactKey, channel, purpose); return recPut(e, p, 'mconsent', `${contactKey}.${channel}.${purpose}`, { contact: contactKey, channel, purpose, granted, evidence: evidence ?? null, history: [...(cur?.history ?? []), { granted, at: nowIso(), by: p.id }] }, { status: granted ? 'granted' : 'revoked', auditAction: granted ? 'mkt.consent.grant' : 'mkt.consent.revoke' });
}
export function optOutAll(e, p, contactKey, channel) { R(e, p, 'mkt.write'); recMust(e, p, 'mcontact', contactKey); oneOf(channel, CHANNELS, 'canal'); for (const pu of PURPOSES) setConsent(e, p, contactKey, { channel, purpose: pu, granted: false }); return { contact: contactKey, channel, optedOut: true }; }
export function canContact(e, p, contactKey, channel, purpose) { const c = consentRow(e, p, contactKey, channel, purpose); return !!c && c.granted === true && c.status === 'granted'; }
export function simulateSend(e, p, { contact, channel, purpose, template }) {
  R(e, p, 'mkt.write'); const c = recMust(e, p, 'mcontact', contact); oneOf(channel, CHANNELS, 'canal'); oneOf(purpose, PURPOSES, 'finalidade'); str(template, 'modelo', { max: 100 }); const id = `msg-${newId('m').slice(2, 12)}`;
  if (c.erased) { recPut(e, p, 'moutbox', id, { contact, channel, purpose, template, reason: 'contato apagado' }, { status: 'blocked', auditAction: 'mkt.send.blocked' }); throw bad('CONSENT_REQUIRED', 'contato apagado', { reason: 'contato apagado', outbox: id }); }
  if (purpose !== 'transacional' && !canContact(e, p, contact, channel, purpose)) { const reason = consentRow(e, p, contact, channel, purpose)?.granted === false ? 'opt-out/revogação: envio bloqueado' : 'sem consentimento registrado para o canal e a finalidade'; recPut(e, p, 'moutbox', id, { contact, channel, purpose, template, reason }, { status: 'blocked', auditAction: 'mkt.send.blocked' }); aud(e, p, 'mkt.send', `contact:${contact}`, 'deny', reason); throw bad('CONSENT_REQUIRED', reason, { reason, outbox: id }); }
  return recPut(e, p, 'moutbox', id, { contact, channel, purpose, template, reason: 'fixture local: nenhuma mensagem real foi enviada' }, { status: 'simulated', auditAction: 'mkt.send.simulated' });
}
export function segment(e, p, key, { name, filter }) { R(e, p, 'mkt.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); need(filter && typeof filter === 'object', 'BAD_REQUEST', 'filtro inválido'); const f = { tag: filter.tag ?? null, consent: filter.consent ?? null }; if (f.consent) { oneOf(f.consent.channel, CHANNELS, 'canal'); oneOf(f.consent.purpose, PURPOSES, 'finalidade'); } return recPut(e, p, 'msegment', key, { name: str(name, 'nome'), filter: f }, { auditAction: 'mkt.segment' }); }
export function segmentMembers(e, p, key) { R(e, p, 'mkt.read'); const s = recMust(e, p, 'msegment', key); const members = recList(e, p, 'mcontact').filter((c) => !c.erased && (!s.filter.tag || c.tags.includes(s.filter.tag)) && (!s.filter.consent || canContact(e, p, c.key, s.filter.consent.channel, s.filter.consent.purpose))); return { segment: key, count: members.length, members: members.map((c) => ({ key: c.key, name: c.name })) }; }
export const STAGES = Object.freeze(['lead', 'qualificado', 'proposta', 'negociacao', 'ganho', 'perdido']);
export function putOpportunity(e, p, key, { contact, title, value = null, stage = 'lead' }) { R(e, p, 'mkt.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); recMust(e, p, 'mcontact', contact); oneOf(stage, STAGES, 'estágio'); const cur = recGet(e, p, 'mopp', key); if (cur) need(!['ganho', 'perdido'].includes(cur.stage), 'CONFLICT', 'negócio encerrado'); return recPut(e, p, 'mopp', key, { contact, title: str(title, 'título'), value: value === null ? null : num(value, 'valor', { min: 0 }), stage, activities: cur?.activities ?? [] }, { status: stage, auditAction: 'mkt.opportunity' }); }
export function addActivity(e, p, key, { text }) { R(e, p, 'mkt.write'); const o = recMust(e, p, 'mopp', key); const d = strip(o); d.activities = [...d.activities, { text: str(text, 'atividade', { max: 300 }), by: p.id, at: nowIso() }]; return recPut(e, p, 'mopp', key, d, { status: o.status, auditAction: 'mkt.activity' }); }
export function funnel(e, p) { R(e, p, 'mkt.read'); const os = recList(e, p, 'mopp'); const by = Object.fromEntries(STAGES.map((s) => [s, os.filter((o) => o.stage === s).length])); const closed = by.ganho + by.perdido; return { stages: by, total: os.length, winRate: closed ? by.ganho / closed : null, note: 'Taxa de ganho indisponível sem negócios encerrados.' }; }
export function exportContact(e, p, key) { R(e, p, 'mkt.read'); const c = recMust(e, p, 'mcontact', key); const cons = recList(e, p, 'mconsent').filter((x) => x.contact === key); return { contact: { key: c.key, name: c.name, email: c.email, phone: c.phone, source: c.source, tags: c.tags }, consents: cons.map((x) => ({ channel: x.channel, purpose: x.purpose, granted: x.granted, history: x.history })), exportedAt: nowIso() }; }
export function eraseContact(e, p, key) { e._assert(p, 'mkt.approve', { orgId: p.orgId, critical: true }); const c = recMust(e, p, 'mcontact', key); recPut(e, p, 'mcontact', key, { name: '[apagado]', email: null, phone: null, source: c.source, tags: [], possibleDuplicateOf: null, erased: true }, { status: 'erased', auditAction: 'mkt.contact.erase' }); return { contact: key, erased: true, kept: 'registro de consentimento e auditoria (obrigação de prova)' }; }
export const contacts = (e, p) => { R(e, p, 'mkt.read'); return recList(e, p, 'mcontact').map((c) => ({ key: c.key, name: c.name, email: c.email, tags: c.tags, status: c.status, possibleDuplicateOf: c.possibleDuplicateOf })); };
export const opportunities = kindList('mopp'); export const outbox = kindList('moutbox'); export const segments = kindList('msegment');

// ================= MKT-07 Midia e publicidade: contas (leitura), UTM, teste A/B, gates =================
export function putAdAccount(e, p, key, { provider, label, access = 'leitura' }) { R(e, p, 'mkt.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); oneOf(access, ['leitura'], 'acesso'); return recPut(e, p, 'madaccount', key, { provider: oneOf(provider, ['google-ads', 'meta', 'tiktok', 'microsoft', 'pinterest', 'linkedin', 'amazon-ads'], 'provedor'), label: str(label, 'rótulo'), access, connection: 'não conectada', note: 'Registro de referência: o catálogo de fornecedores não é conexão; escrita é desativada.' }, { auditAction: 'mkt.adaccount' }); }
export const adAccounts = kindList('madaccount');
export function buildUtm(e, p, { url, source, medium, campaign, content, term }) { R(e, p, 'mkt.read'); let u; try { u = new URL(url); } catch { throw bad('BAD_REQUEST', 'URL inválida'); } need(['http:', 'https:'].includes(u.protocol), 'BAD_REQUEST', 'esquema inválido'); const sl = (v, n) => str(v, n, { max: 80 }).toLowerCase().replace(/[^a-z0-9_.-]+/g, '-'); u.searchParams.set('utm_source', sl(source, 'source')); u.searchParams.set('utm_medium', sl(medium, 'medium')); u.searchParams.set('utm_campaign', sl(campaign, 'campaign')); if (content) u.searchParams.set('utm_content', sl(content, 'content')); if (term) u.searchParams.set('utm_term', sl(term, 'term')); return { url: u.toString() }; }
export function abAssign(e, p, test, unit, variants = ['A', 'B']) { R(e, p, 'mkt.read'); need(Array.isArray(variants) && variants.length >= 2 && variants.length <= 6, 'BAD_REQUEST', 'variações inválidas'); const h = crypto.createHash('sha256').update(`${p.orgId}|${test}|${unit}`).digest(); return { test, unit, variant: variants[h.readUInt32BE(0) % variants.length] }; }
export function abAnalyze(e, p, { control, variant, minSample = 100 }) {
  R(e, p, 'mkt.read'); for (const g of [control, variant]) { need(g && Number.isInteger(g.n) && Number.isInteger(g.conversions) && g.n > 0 && g.conversions >= 0 && g.conversions <= g.n, 'BAD_REQUEST', 'dados do grupo inválidos'); }
  const p1 = control.conversions / control.n; const p2 = variant.conversions / variant.n; const pp = (control.conversions + variant.conversions) / (control.n + variant.n); const se = Math.sqrt(pp * (1 - pp) * (1 / control.n + 1 / variant.n)); const z = se === 0 ? null : (p2 - p1) / se;
  const erf = (x) => { const t = 1 / (1 + 0.3275911 * Math.abs(x)); const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return x >= 0 ? y : -y; }; const pval = z === null ? null : 2 * (1 - 0.5 * (1 + erf(Math.abs(z) / Math.SQRT2)));
  const enough = control.n >= minSample && variant.n >= minSample; const significant = enough && pval !== null && pval < 0.05;
  return { controlRate: p1, variantRate: p2, z, pValue: pval, sampleSufficient: enough, minSample, verdict: !enough ? 'amostra insuficiente: sem vencedor' : significant ? (p2 > p1 ? 'variação superior (p<0,05)' : 'controle superior (p<0,05)') : 'sem diferença estatisticamente significativa', note: 'Teste z de duas proporções; não declara vencedor sem amostra mínima e significância.' };
}
export function mediaOverview(e, p) { R(e, p, 'mkt.read'); const cs = recList(e, p, 'mcampaign'); return { campaigns: cs.map((c) => ({ key: c.key, name: c.name, status: c.status, channels: c.channels, budget: c.budgetProposal ? { amount: c.budgetProposal.amount, currency: c.budgetProposal.currency, authorized: !!c.budgetProposal.authorization } : null })), intents: recList(e, p, 'mintent').map((i) => ({ key: i.key, campaign: i.campaign, channel: i.channel, state: i.state, reason: i.reason })), accounts: recList(e, p, 'madaccount').length, note: 'Estados: rascunho / aguardando aprovação / programada / bloqueada. “Publicada” só existiria com retorno comprovado do provedor.' }; }

// ================= visao geral (10-01) =================
export function overview(e, p) {
  R(e, p, 'mkt.read'); const cnt = (k, st) => recList(e, p, k, st ? { status: st } : {}).length; const ds = e.db.prepare('SELECT COUNT(*) n FROM mkt_obs WHERE org_id=?').get(p.orgId).n;
  return { clients: cnt('mclient'), brands: cnt('mbrand'), approvedKits: cnt('mkit', 'aprovado'), briefs: cnt('mbrief'), campaigns: cnt('mcampaign'), contents: cnt('mcontent'), datasets: cnt('mdataset'), observations: ds, contacts: cnt('mcontact'), opportunities: cnt('mopp'), blockedIntents: cnt('mintent', 'blocked'), autonomy: 'N1 (leitura e preparação): nenhuma execução externa, gasto ou envio real é feito pelo TDC', note: 'Contagens vêm do cadastro real; sem dados, nada é exibido como exemplo.' };
}
void j; void parse;

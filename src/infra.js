// Infraestrutura (05-01, 05-02, 05-04, 05-07, 05-08, 05-09, 05-12) + monitoramento/observabilidade. Tudo e LEITURA do que existe de fato (processo, banco,
// disco, ledger) ou REGISTRO/VALIDACAO sem efeito externo: nenhum servidor, dominio, DNS ou e-mail e provisionado, e nada e dado como verificado sem prova.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { nowIso } from './db.js';
import { bad, aud, need, str, num, oneOf, uniq, recGet, recMust, recList, recPut, KEY } from './kit.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (e, p, a, crit = false) => e._assert(p, a, { orgId: p.orgId, critical: crit });
const strip = (r) => { const { id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = r; void [id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return rest; };
const dirSize = (d) => { let n = 0; try { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const a = path.join(d, f.name); n += f.isDirectory() ? dirSize(a) : fs.statSync(a).size; } } catch { /* ausente */ } return n; };

// ---------- 05-01 painel + monitoramento ----------
export function snapshot(e) {
  const m = process.memoryUsage(); const t0 = process.hrtime.bigint(); const lagStart = Date.now(); void lagStart;
  const dbPath = e.db.prepare('PRAGMA database_list').all().find((x) => x.name === 'main')?.file || null; let disk = null; try { const s = fs.statfsSync(e.workRoot ?? os.tmpdir()); disk = { totalBytes: s.blocks * s.bsize, freeBytes: s.bavail * s.bsize }; } catch { /* sem statfs */ }
  const pc = e.db.prepare('PRAGMA page_count').get().page_count; const ps = e.db.prepare('PRAGMA page_size').get().page_size;
  return { at: nowIso(), node: process.version, pid: process.pid, uptimeSec: Math.round(process.uptime()), platform: `${process.platform}/${process.arch}`, cpus: os.cpus().length, loadAvg1m: os.loadavg()[0], rssBytes: m.rss, heapUsedBytes: m.heapUsed, dbBytes: pc * ps, dbFile: dbPath ? path.basename(dbPath) : 'memória', workBytes: e.workRoot ? dirSize(e.workRoot) : null, disk, hrtimeNs: Number(process.hrtime.bigint() - t0) };
}
export function sample(e, p) {
  R(e, p, 'infra.write'); const s = snapshot(e); const at = e.now(); const ins = e.db.prepare('INSERT INTO metrics(org_id,name,value,labels,at_ms) VALUES (?,?,?,?,?)');
  for (const [n, v] of [['proc.rss_bytes', s.rssBytes], ['proc.heap_bytes', s.heapUsedBytes], ['db.bytes', s.dbBytes], ['sys.load1', s.loadAvg1m], ['disk.free_bytes', s.disk?.freeBytes]]) if (v != null) ins.run('system', n, v, '{}', at);
  aud(e, p, 'infra.sample', 'system'); return { sampled: true, at: s.at };
}
export function series(e, p, name, { sinceMs = 3600000, bucketMs = 60000 } = {}) {
  R(e, p, 'infra.read'); need(/^[a-z][a-z0-9._-]{1,60}$/.test(name), 'BAD_REQUEST', 'nome de métrica inválido'); num(sinceMs, 'janela', { min: 1000, max: 30 * 86400000 }); num(bucketMs, 'intervalo', { min: 1000, max: 86400000 });
  const org = name.startsWith('proc.') || name.startsWith('db.') || name.startsWith('sys.') || name.startsWith('disk.') ? 'system' : p.orgId;
  const rows = e.db.prepare('SELECT at_ms, value FROM metrics WHERE org_id=? AND name=? AND at_ms>=? ORDER BY at_ms').all(org, name, e.now() - sinceMs); const b = new Map();
  for (const r of rows) { const k = Math.floor(r.at_ms / bucketMs) * bucketMs; const x = b.get(k) ?? { at: new Date(k).toISOString(), n: 0, sum: 0, min: Infinity, max: -Infinity }; x.n += 1; x.sum += r.value; x.min = Math.min(x.min, r.value); x.max = Math.max(x.max, r.value); b.set(k, x); }
  return { name, points: [...b.values()].map((x) => ({ at: x.at, n: x.n, avg: x.sum / x.n, min: x.min, max: x.max })), note: rows.length ? undefined : 'Sem amostras na janela: indisponível, não zero.' };
}
const OPS = { '>': (a, b) => a > b, '<': (a, b) => a < b };
export function putAlert(e, p, key, d) {
  R(e, p, 'infra.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida');
  return recPut(e, p, 'ialert', key, { metric: str(d.metric, 'métrica', { max: 60 }), op: oneOf(d.op, ['>', '<'], 'operador'), threshold: num(d.threshold, 'limite'), windowMs: num(d.windowMs ?? 300000, 'janela', { min: 1000, max: 86400000 }), minSamples: num(d.minSamples ?? 1, 'amostras mínimas', { min: 1, max: 1000, int: true }), state: 'sem dados' }, { auditAction: 'infra.alert' });
}
export function evaluateAlerts(e, p, { record = false } = {}) {
  R(e, p, record ? 'infra.write' : 'infra.read'); const out = [];
  for (const r of recList(e, p, 'ialert')) {
    const s = series(e, p, r.metric, { sinceMs: r.windowMs, bucketMs: r.windowMs }); const n = s.points.reduce((a, x) => a + x.n, 0); const avg = n ? s.points.reduce((a, x) => a + x.avg * x.n, 0) / n : null;
    const state = n < r.minSamples ? 'sem dados' : OPS[r.op](avg, r.threshold) ? 'disparado' : 'normal';
    if (record && state !== r.state) { recPut(e, p, 'ialertev', `${r.key}-${e.now()}`.slice(0, 60).toLowerCase().replace(/[^a-z0-9-]/g, '-'), { alert: r.key, from: r.state, to: state, value: avg }, { auditAction: 'infra.alert.event' }); recPut(e, p, 'ialert', r.key, { ...strip(r), state }, { auditAction: 'infra.alert.state' }); }
    out.push({ key: r.key, metric: r.metric, previous: r.state, state, value: avg, samples: n, rule: `${r.op} ${r.threshold} em ${r.windowMs / 1000}s` });
  }
  return out;
}
export const alertEvents = (e, p) => { R(e, p, 'infra.read'); return recList(e, p, 'ialertev', { limit: 100 }); };
export function health(e, p) {
  R(e, p, 'infra.read'); const c = [];
  try { const r = e.db.prepare('PRAGMA quick_check').get().quick_check; c.push({ id: 'db', title: 'Banco de dados (quick_check)', status: r === 'ok' ? 'ok' : 'falha', evidence: r }); } catch (x) { c.push({ id: 'db', title: 'Banco de dados', status: 'falha', evidence: x.message }); }
  c.push({ id: 'workroot', title: 'Diretório de trabalho gravável', status: (() => { try { fs.accessSync(e.workRoot, fs.constants.W_OK); return 'ok'; } catch { return 'falha'; } })(), evidence: e.workRoot ? path.basename(e.workRoot) : 'não configurado' });
  const rt = e.db.prepare("SELECT COUNT(*) n FROM tasks WHERE status='running'").get().n; c.push({ id: 'tasks', title: 'Tarefas em execução', status: 'ok', evidence: `${rt} em execução` });
  const s = snapshot(e); c.push({ id: 'disk', title: 'Espaço livre em disco', status: s.disk ? (s.disk.freeBytes / s.disk.totalBytes > 0.1 ? 'ok' : 'falha') : 'desconhecido', evidence: s.disk ? `${Math.round((s.disk.freeBytes / s.disk.totalBytes) * 100)}% livre` : 'statfs indisponível' });
  return { status: c.some((x) => x.status === 'falha') ? 'degradado' : 'ok', checks: c, at: nowIso() };
}
// ---------- 05-02 hosting (stack preparada em deploy/) + 05-04 Data Center ----------
export function hosting(e, p) {
  R(e, p, 'infra.read'); const dir = path.join(root, 'deploy'); let files = []; try { files = fs.readdirSync(dir); } catch { /* sem deploy */ }
  const stack = []; for (const f of files.filter((x) => /compose.*\.ya?ml$/.test(x))) { const t = fs.readFileSync(path.join(dir, f), 'utf8'); const sec = /^services:\s*$([\s\S]*?)(?=^\S|\Z)/m.exec(t)?.[1] ?? ''; for (const m of sec.matchAll(/^ {2}([a-z0-9_-]+):\s*$/gm)) stack.push({ file: f, service: m[1] }); }
  return { prepared: files.length > 0, files, stack, applied: false, note: 'Configuração preparada em deploy/ e NUNCA aplicada por este produto: não há servidor, domínio nem execução remota provisionados.' };
}
export function dataCenter(e, p) {
  R(e, p, 'infra.read'); const tabs = e.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name); const out = [];
  for (const t of tabs) { const cols = e.db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name); const scoped = cols.includes('org_id'); out.push({ table: t, columns: cols.length, scope: scoped ? 'por organização' : 'sistema', rows: scoped ? e.db.prepare(`SELECT COUNT(*) n FROM ${t} WHERE org_id=?`).get(p.orgId).n : null }); }
  const s = snapshot(e); return { engine: 'SQLite (node:sqlite)', dbBytes: s.dbBytes, tables: out, note: 'Contagens só da sua organização; tabelas de sistema não expõem linhas.' };
}
export function integrity(e, p) { R(e, p, 'infra.write'); const ic = e.db.prepare('PRAGMA integrity_check').get().integrity_check; const fk = e.db.prepare('PRAGMA foreign_key_check').all().length; aud(e, p, 'infra.integrity', 'db', ic === 'ok' && !fk ? 'allow' : 'deny'); return { integrity: ic, foreignKeyViolations: fk, ok: ic === 'ok' && fk === 0 }; }
export function hosts(e, p) { R(e, p, 'infra.read'); return recList(e, p, 'ihost'); }
export function putHost(e, p, key, d) {
  R(e, p, 'infra.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const addr = str(d.address, 'endereço', { max: 120 }); need(/^[a-z0-9]([a-z0-9.-]{0,110}[a-z0-9])?$/i.test(addr), 'BAD_REQUEST', 'endereço inválido (host ou IP, sem esquema)');
  return recPut(e, p, 'ihost', key, { name: str(d.name, 'nome', { max: 80 }), hostKind: oneOf(d.kind, ['servidor', 'container', 'servico'], 'tipo'), address: addr, env: oneOf(d.env ?? 'teste', ['teste', 'homologacao', 'producao'], 'ambiente'), role: String(d.role ?? '').slice(0, 120), provisioned: false, reachability: 'não verificada' }, { auditAction: 'infra.host' });
}
// ---------- 05-07 Domain Center (modelo; sem DNS/TLS reais) ----------
const DOMAIN = /^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;
export function putDomain(e, p, key, d) { R(e, p, 'infra.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const name = String(d.name ?? '').toLowerCase(); need(DOMAIN.test(name), 'BAD_REQUEST', 'domínio inválido'); const t = str(d.target, 'destino', { max: 120 }); return recPut(e, p, 'idomain', key, { domain: name, target: t, env: oneOf(d.env ?? 'teste', ['teste', 'homologacao', 'producao'], 'ambiente'), tls: 'não emitido', dns: 'não verificado', authorization: 'pendente' }, { auditAction: 'infra.domain' }); }
export function dnsPlan(e, p, key) {
  R(e, p, 'infra.read'); const d = recMust(e, p, 'idomain', key); const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(d.target); const token = crypto.createHash('sha256').update(`${p.orgId}|${d.domain}`).digest('hex').slice(0, 24);
  const recs = [{ type: isIp ? 'A' : 'CNAME', name: d.domain, value: d.target }, { type: 'TXT', name: `_tdc-verify.${d.domain}`, value: `tdc-verification=${token}` }, { type: 'CAA', name: d.domain, value: '0 issue "letsencrypt.org"' }];
  return { domain: d.domain, records: recs, tls: 'Emissão automática (ACME) só ocorre no servidor real, após o DNS apontar; aqui permanece “não emitido”.', verified: false };
}
export function checkDns(e, p, key, observed) {
  const plan = dnsPlan(e, p, key); need(Array.isArray(observed) && observed.length <= 50, 'BAD_REQUEST', 'informe os registros observados (lista)'); const norm = (v) => String(v ?? '').trim().toLowerCase().replace(/\.$/, '');
  const checks = plan.records.map((r) => ({ ...r, found: observed.some((o) => String(o.type).toUpperCase() === r.type && norm(o.name) === norm(r.name) && norm(o.value) === norm(r.value)) }));
  return { checks, matched: checks.filter((c) => c.found).length, total: checks.length, ok: checks.every((c) => c.found), note: 'Comparação com registros que VOCÊ colou; o TDC não consulta DNS externo nesta versão.' };
}
// ---------- 05-08 Mail Center (validador de registros; sem envio/leitura de e-mail) ----------
export function mailCheck({ spf, dkim, dmarc }) {
  const f = []; const add = (record, level, msg) => f.push({ record, level, msg });
  if (!spf) add('SPF', 'falha', 'ausente'); else { if (!/^v=spf1\s/i.test(spf)) add('SPF', 'falha', 'deve começar com v=spf1'); if (/\+all\b/i.test(spf) || /(^|\s)all(\s|$)/i.test(spf)) add('SPF', 'falha', '“+all” libera qualquer remetente'); if (!/[-~]all\s*$/i.test(spf.trim())) add('SPF', 'aviso', 'termine com -all ou ~all'); const lookups = (spf.match(/\b(include:|a(?=[\s:/])|mx|ptr|exists:|redirect=)/gi) ?? []).length; if (lookups > 10) add('SPF', 'falha', `${lookups} consultas DNS: o limite é 10`); }
  if (!dkim) add('DKIM', 'falha', 'ausente'); else { if (!/v=DKIM1/i.test(dkim)) add('DKIM', 'aviso', 'sem v=DKIM1'); const k = /p=([A-Za-z0-9+/=]*)/.exec(dkim)?.[1]; if (!k) add('DKIM', 'falha', 'sem chave pública (p=)'); else if (k.length < 200) add('DKIM', 'aviso', 'chave curta: prefira RSA 2048 bits'); }
  if (!dmarc) add('DMARC', 'falha', 'ausente'); else { if (!/^v=DMARC1/i.test(dmarc)) add('DMARC', 'falha', 'deve começar com v=DMARC1'); const pol = /(?:^|;)\s*p=(\w+)/i.exec(dmarc)?.[1]?.toLowerCase(); if (!pol) add('DMARC', 'falha', 'sem política p='); else if (pol === 'none') add('DMARC', 'aviso', 'p=none só monitora'); if (!/rua=mailto:/i.test(dmarc)) add('DMARC', 'aviso', 'sem rua= para relatórios'); }
  const fails = f.filter((x) => x.level === 'falha').length; return { findings: f, grade: fails ? 'reprovado' : f.length ? 'aprovado com avisos' : 'aprovado', note: 'Avaliação textual dos registros informados; não consulta DNS nem envia e-mail.' };
}
// ---------- 05-09 Migration Center ----------
const MIG_FLOW = { plano: ['validado'], validado: ['aprovado', 'plano'], aprovado: ['executado'], executado: ['verificado'] };
export function putMigration(e, p, key, d) {
  R(e, p, 'infra.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const steps = (d.steps ?? []).map((s) => ({ id: str(s.id, 'id do passo', { max: 30 }), title: str(s.title, 'título do passo', { max: 120 }), verify: String(s.verify ?? ''), rollback: String(s.rollback ?? '') }));
  need(steps.length > 0 && steps.length <= 60 && uniq(steps.map((s) => s.id)).length === steps.length, 'BAD_REQUEST', 'passos: de 1 a 60, ids únicos'); const cur = recGet(e, p, 'imig', key); need(!cur || cur.status === 'plano', 'CONFLICT', 'só o plano em rascunho é editável');
  return recPut(e, p, 'imig', key, { name: str(d.name, 'nome', { max: 120 }), from: str(d.from, 'origem', { max: 120 }), to: str(d.to, 'destino', { max: 120 }), steps, backupRef: String(d.backupRef ?? ''), evidence: [] }, { status: 'plano', auditAction: 'infra.migration' });
}
export function advanceMigration(e, p, key, to, { evidence } = {}) {
  R(e, p, 'infra.write'); const m = recMust(e, p, 'imig', key); need((MIG_FLOW[m.status] ?? []).includes(to), 'CONFLICT', `transição inválida: ${m.status} → ${to}`);
  if (to === 'validado') { const miss = m.steps.filter((s) => !s.verify || !s.rollback).map((s) => s.id); need(miss.length === 0, 'CONFLICT', 'todo passo precisa de verificação e reversão', { reason: `incompletos: ${miss.join(', ')}` }); need(m.backupRef, 'CONFLICT', 'informe a referência do backup verificado antes de validar'); }
  if (to === 'aprovado') need(m.createdBy !== p.id && m.updatedBy !== p.id, 'SEPARATION_OF_DUTIES', 'quem escreveu o plano não o aprova', { reason: 'separação de funções' });
  if (to === 'executado' || to === 'verificado') need(typeof evidence === 'string' && evidence.trim().length >= 5, 'EVIDENCE_REQUIRED', 'registre a evidência (o TDC não executa a migração)');
  const d = { ...strip(m), evidence: [...m.evidence, ...(evidence ? [{ to, text: String(evidence).slice(0, 500), by: p.id, at: nowIso() }] : [])] }; return recPut(e, p, 'imig', key, d, { status: to, auditAction: `infra.migration.${to}` });
}
export const migrations = (e, p) => { R(e, p, 'infra.read'); return recList(e, p, 'imig'); };
// ---------- 05-12 FinOps de IA ----------
export function finops(e, p) {
  R(e, p, 'infra.read'); const rows = e.db.prepare("SELECT project_id, COUNT(*) calls, COALESCE(SUM(CASE WHEN status='reserved' THEN reserved ELSE confirmed END),0) tokens FROM usage_ledger WHERE org_id=? AND status!='released' GROUP BY project_id").all(p.orgId); const bud = new Map(e.db.prepare('SELECT project_id, token_ceiling FROM budgets WHERE org_id=?').all(p.orgId).map((b) => [b.project_id, b.token_ceiling]));
  const projects = uniq([...rows.map((r) => r.project_id), ...bud.keys()]).map((id) => { const u = rows.find((r) => r.project_id === id); const c = bud.get(id) ?? null; const t = u?.tokens ?? 0; return { project: id, calls: u?.calls ?? 0, tokens: t, ceiling: c, usedPct: c ? Math.round((t / c) * 1000) / 10 : null, state: c ? (t >= c ? 'esgotado' : t >= 0.8 * c ? 'alerta' : 'normal') : 'sem teto' }; });
  return { projects, totalTokens: projects.reduce((a, x) => a + x.tokens, 0), costBRL: 0, costNote: 'R$ 0,00: somente modelos gratuitos (OpenRouter free). Qualquer modelo pago exigiria autorização e não é usado.' };
}
export function setBudget(e, p, projectId, ceiling) { R(e, p, 'infra.write'); const pid = str(projectId, 'projeto', { max: 60 }); const c = num(ceiling, 'teto de tokens', { min: 1000, max: 1e10, int: true }); e.db.prepare('INSERT INTO budgets(org_id,project_id,token_ceiling) VALUES (?,?,?) ON CONFLICT(org_id,project_id) DO UPDATE SET token_ceiling=excluded.token_ceiling').run(p.orgId, pid, c); aud(e, p, 'infra.budget', `${pid}=${c}`); return { project: pid, ceiling: c }; }
export const domains = (e, p) => { R(e, p, 'infra.read'); return recList(e, p, 'idomain'); };
void bad;

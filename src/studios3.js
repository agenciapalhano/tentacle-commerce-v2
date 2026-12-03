// Estudios restantes: Database Studio (02-11), Plugin Studio (02-08), System Builder (02-05), Manual Development Studio (02-03), AI Workspace (02-01),
// Design System (01-07), Painel executivo (07-02) e Publish Center (07-08). Cada um e funcional e verificavel; limites declarados em `note`.
// Execucao de codigo do usuario so em processo separado com --permission (sem fs/child/worker), timeout e memoria limitada: sandbox de TESTE, nao fronteira para codigo hostil.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { nowIso } from './db.js';
import { bad, aud, need, str, num, oneOf, uniq, recGet, recMust, recList, recPut, recHistory, KEY } from './kit.js';
import { emit } from './evcore.js';
import * as SC from './secops.js';
import * as IF from './infra.js';
import * as IG from './integ3.js';
import * as MK from './marketing.js';
import * as ARC from './arch.js';
import * as CU from './custody.js';
import * as EV from './events.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (e, p, a, crit = false) => e._assert(p, a, { orgId: p.orgId, critical: crit });
const strip = (r) => { const { id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = r; void [id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return rest; };
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex'); const canon = (o) => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));
const sepOk = (r, p) => r.createdBy !== p.id && r.updatedBy !== p.id;

// ================= 02-11 Database Studio =================
const IDENT = /^[a-z][a-z0-9_]{0,40}$/; const RESERVED = new Set(['select', 'table', 'from', 'where', 'order', 'group', 'index', 'drop', 'create', 'insert', 'update', 'delete', 'user', 'primary', 'foreign', 'key', 'references', 'null', 'default', 'check']);
const TYPES = { sqlite: { text: 'TEXT', integer: 'INTEGER', real: 'REAL', boolean: 'INTEGER', date: 'TEXT', json: 'TEXT' }, postgres: { text: 'TEXT', integer: 'BIGINT', real: 'DOUBLE PRECISION', boolean: 'BOOLEAN', date: 'TIMESTAMPTZ', json: 'JSONB' } };
export function validateModel(m) {
  const errs = []; const tabs = m.tables ?? []; if (!tabs.length || tabs.length > 40) errs.push('declare de 1 a 40 tabelas'); const names = new Set();
  for (const t of tabs) {
    if (!IDENT.test(t.name ?? '') || RESERVED.has(t.name)) errs.push(`tabela inválida: ${t.name}`); if (names.has(t.name)) errs.push(`tabela duplicada: ${t.name}`); names.add(t.name); const cols = t.columns ?? []; if (!cols.length || cols.length > 60) errs.push(`${t.name}: de 1 a 60 colunas`); const cn = new Set();
    for (const c of cols) { if (!IDENT.test(c.name ?? '') || RESERVED.has(c.name)) errs.push(`${t.name}.${c.name}: nome inválido`); if (cn.has(c.name)) errs.push(`${t.name}.${c.name}: duplicada`); cn.add(c.name); if (!TYPES.sqlite[c.type]) errs.push(`${t.name}.${c.name}: tipo deve ser ${Object.keys(TYPES.sqlite).join('|')}`); }
    if (!cols.some((c) => c.pk)) errs.push(`${t.name}: falta chave primária`);
    for (const ix of t.indexes ?? []) { if (!IDENT.test(ix.name ?? '')) errs.push(`${t.name}: índice inválido`); for (const c of ix.columns ?? []) if (!cn.has(c)) errs.push(`${t.name}.${ix.name}: coluna inexistente ${c}`); }
  }
  for (const t of tabs) for (const c of t.columns ?? []) if (c.references) { const tt = tabs.find((x) => x.name === c.references.table); const tc = tt?.columns?.find((x) => x.name === c.references.column); if (!tc) errs.push(`${t.name}.${c.name}: referência inexistente`); else if (!tc.pk && !tc.unique) errs.push(`${t.name}.${c.name}: a coluna referenciada precisa ser PK ou única`); else if (tc.type !== c.type) errs.push(`${t.name}.${c.name}: tipo diferente da coluna referenciada`); }
  return errs;
}
const order = (m) => { const out = []; const seen = new Set(); const temp = new Set(); const by = Object.fromEntries(m.tables.map((t) => [t.name, t])); const visit = (n) => { if (seen.has(n)) return; if (temp.has(n)) throw bad('BAD_REQUEST', `dependência circular entre tabelas (${n}): quebre o ciclo com coluna sem FK ou tabela de ligação`); temp.add(n); for (const c of by[n].columns) if (c.references && c.references.table !== n) visit(c.references.table); temp.delete(n); seen.add(n); out.push(by[n]); }; m.tables.forEach((t) => visit(t.name)); return out; };
export function ddl(m, dialect = 'sqlite') {
  need(TYPES[dialect], 'BAD_REQUEST', 'dialeto: sqlite ou postgres'); const T = TYPES[dialect]; const out = [];
  for (const t of order(m)) {
    const pks = t.columns.filter((c) => c.pk).map((c) => c.name); const lines = t.columns.map((c) => { let l = `  ${c.name} ${T[c.type]}`; if (pks.length === 1 && c.pk) l += ' PRIMARY KEY'; if (c.notNull && !(pks.length === 1 && c.pk)) l += ' NOT NULL'; if (c.unique && !c.pk) l += ' UNIQUE'; if (c.default !== undefined && c.default !== null) l += ` DEFAULT ${typeof c.default === 'number' ? c.default : typeof c.default === 'boolean' ? (dialect === 'sqlite' ? (c.default ? 1 : 0) : String(c.default).toUpperCase()) : `'${String(c.default).replace(/'/g, "''")}'`}`; if (dialect === 'sqlite' && c.type === 'boolean') l += ` CHECK(${c.name} IN (0,1))`; if (dialect === 'sqlite' && c.type === 'json') l += ` CHECK(${c.name} IS NULL OR json_valid(${c.name}))`; return l; });
    if (pks.length > 1) lines.push(`  PRIMARY KEY (${pks.join(', ')})`); for (const c of t.columns.filter((x) => x.references)) lines.push(`  FOREIGN KEY (${c.name}) REFERENCES ${c.references.table}(${c.references.column})${c.onDelete ? ` ON DELETE ${oneOf(c.onDelete, ['CASCADE', 'SET NULL', 'RESTRICT'], 'onDelete')}` : ''}`);
    out.push(`CREATE TABLE ${t.name} (\n${lines.join(',\n')}\n);`); for (const ix of t.indexes ?? []) out.push(`CREATE ${ix.unique ? 'UNIQUE ' : ''}INDEX ${ix.name} ON ${t.name} (${ix.columns.join(', ')});`);
  }
  return out.join('\n');
}
function seed(db, m) {
  const ids = {}; const counts = {}; for (const t of order(m)) { counts[t.name] = 0; for (let i = 1; i <= 3; i++) { const cols = []; const vals = []; for (const c of t.columns) { cols.push(c.name); let v; if (c.references) v = ids[c.references.table]?.[(i - 1) % (ids[c.references.table]?.length || 1)] ?? null; else if (c.type === 'integer') v = i; else if (c.type === 'real') v = i * 1.5; else if (c.type === 'boolean') v = i % 2; else if (c.type === 'date') v = `2026-01-0${i}T00:00:00Z`; else if (c.type === 'json') v = '{"i":' + i + '}'; else v = `${t.name}_${c.name}_${i}`; vals.push(v); } db.prepare(`INSERT INTO ${t.name} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...vals); counts[t.name] += 1; const pk = t.columns.find((c) => c.pk); (ids[t.name] ??= []).push(vals[cols.indexOf(pk.name)]); } } return counts;
}
const SELECT_ONLY = /^\s*(select|with)\b/i; const FORBIDDEN = /\b(insert|update|delete|drop|alter|create|attach|detach|pragma|vacuum|replace|reindex|load_extension)\b/i;
const build = (m) => { const db = new DatabaseSync(':memory:'); db.exec('PRAGMA foreign_keys=ON'); db.exec(ddl(m, 'sqlite')); const counts = seed(db, m); return { db, counts }; };
export function putModel(e, p, key, d) { R(e, p, 'stu.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const m = { name: str(d.name, 'nome', { max: 120 }), tables: d.tables ?? [] }; const errs = validateModel(m); need(errs.length === 0, 'BAD_REQUEST', `modelo inválido: ${errs.slice(0, 3).join('; ')}`, { reason: errs.join('; ') }); order(m); return recPut(e, p, 'dbmodel', key, { ...m, verified: null }, { status: 'rascunho', auditAction: 'dbs.model' }); }
export function verifyModel(e, p, key) {
  R(e, p, 'stu.write'); const m = recMust(e, p, 'dbmodel', key); let res; try { const { db, counts } = build(m); const fk = db.prepare('PRAGMA foreign_key_check').all().length; const ic = db.prepare('PRAGMA integrity_check').get().integrity_check; db.close(); res = { ok: fk === 0 && ic === 'ok', tables: Object.keys(counts).length, rows: counts, at: nowIso() }; } catch (x) { res = { ok: false, error: String(x.message).slice(0, 200), at: nowIso() }; }
  recPut(e, p, 'dbmodel', key, { ...strip(m), verified: res }, { status: res.ok ? 'verificado' : 'rascunho', auditAction: 'dbs.verify' }); return res;
}
export function queryModel(e, p, key, sql) {
  R(e, p, 'stu.read'); const m = recMust(e, p, 'dbmodel', key); const q = String(sql ?? '').trim().replace(/;\s*$/, ''); need(q.length > 0 && q.length <= 2000 && SELECT_ONLY.test(q) && !q.includes(';') && !FORBIDDEN.test(q), 'BAD_REQUEST', 'somente uma consulta SELECT (sem ;, sem DDL/DML)'); const { db } = build(m);
  try { const rows = db.prepare(q).all().slice(0, 100); return { rows, count: rows.length, note: 'Executado em banco temporário em memória gerado do modelo, com dados de exemplo; nada persiste.' }; } catch (x) { throw bad('BAD_REQUEST', `consulta inválida: ${String(x.message).slice(0, 160)}`); } finally { db.close(); }
}
export function modelDiff(e, p, key, from, to) {
  R(e, p, 'stu.read'); const h = recHistory(e, p, 'dbmodel', key); const g = (n) => { const v = h.find((x) => Number(x.ver) === Number(n)); need(v, 'NOT_FOUND', `versão ${n} inexistente`); return v.data; }; const a = g(from); const b = g(to); const ch = []; const warn = [];
  const ta = Object.fromEntries(a.tables.map((t) => [t.name, t])); const tb = Object.fromEntries(b.tables.map((t) => [t.name, t]));
  for (const n of Object.keys(tb)) if (!ta[n]) ch.push({ op: 'add_table', table: n, sql: ddl({ tables: [tb[n]] }).split('\n)')[0] + '\n);' }); for (const n of Object.keys(ta)) if (!tb[n]) { ch.push({ op: 'drop_table', table: n, sql: `DROP TABLE ${n};`, destructive: true }); warn.push(`remover ${n} apaga dados`); }
  for (const n of Object.keys(tb).filter((x) => ta[x])) { const ca = Object.fromEntries(ta[n].columns.map((c) => [c.name, c])); const cb = Object.fromEntries(tb[n].columns.map((c) => [c.name, c])); for (const c of Object.keys(cb)) { if (!ca[c]) { const risky = cb[c].notNull && (cb[c].default === undefined || cb[c].default === null); ch.push({ op: 'add_column', table: n, column: c, sql: `ALTER TABLE ${n} ADD COLUMN ${c} ${TYPES.sqlite[cb[c].type]}${cb[c].notNull ? ' NOT NULL' : ''}${cb[c].default != null ? ` DEFAULT ${typeof cb[c].default === 'number' ? cb[c].default : `'${cb[c].default}'`}` : ''};`, destructive: false, blocked: risky }); if (risky) warn.push(`${n}.${c}: NOT NULL sem DEFAULT falha em tabelas com dados`); } else if (ca[c].type !== cb[c].type) { ch.push({ op: 'change_type', table: n, column: c, from: ca[c].type, to: cb[c].type, destructive: true }); warn.push(`${n}.${c}: mudar tipo exige migração de dados`); } } for (const c of Object.keys(ca)) if (!cb[c]) { ch.push({ op: 'drop_column', table: n, column: c, destructive: true }); warn.push(`${n}.${c}: remover coluna apaga dados`); } }
  return { from: Number(from), to: Number(to), changes: ch, destructive: ch.filter((x) => x.destructive).length, warnings: warn, note: 'Sugestões de migração: revise e execute só após backup verificado (Migration Center).' };
}
export const models = (e, p) => { R(e, p, 'stu.read'); return recList(e, p, 'dbmodel'); };
export function modelDdl(e, p, key, dialect) { R(e, p, 'stu.read'); return { dialect, sql: ddl(recMust(e, p, 'dbmodel', key), dialect) }; }

// ================= 02-08 Plugin Studio =================
const PERMS = ['log', 'emit']; const HOOKS = ['transform', 'onEvent']; const FORBID = /\b(require|import|process|child_process|eval|Function|fetch|XMLHttpRequest|globalThis|constructor|__proto__|prototype|Reflect|Proxy|WebAssembly|Buffer|setTimeout|setInterval)\b/;
const RUNNER = `const vm=require('node:vm');let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{const {code,hook,input}=JSON.parse(d);const logs=[];const ctx=Object.create(null);ctx.log=(m)=>{if(logs.length<20)logs.push(String(m).slice(0,200));};ctx.input=JSON.parse(JSON.stringify(input??null));vm.createContext(ctx,{codeGeneration:{strings:false,wasm:false}});try{vm.runInContext(code,ctx,{timeout:300});const r=vm.runInContext('typeof '+hook+'==="function"?JSON.stringify('+hook+'(input)):"__nohook__"',ctx,{timeout:300});process.stdout.write(JSON.stringify({ok:true,result:r==='__nohook__'?undefined:(r===undefined?null:JSON.parse(r)),noHook:r==='__nohook__',logs}));}catch(e){process.stdout.write(JSON.stringify({ok:false,error:String(e&&e.message||e).slice(0,200),logs}));}});`;
export function runInSandbox(code, hook, input) {
  const r = spawnSync(process.execPath, ['--permission', '--max-old-space-size=48', '-e', RUNNER], { input: JSON.stringify({ code, hook, input }), encoding: 'utf8', timeout: 4000, maxBuffer: 200000, env: {} });
  if (r.error) return { ok: false, error: r.error.code === 'ETIMEDOUT' ? 'tempo limite excedido (4 s)' : String(r.error.message).slice(0, 120) }; try { return JSON.parse(r.stdout || '{}'); } catch { return { ok: false, error: `saída inválida (código ${r.status})` }; }
}
export function putPlugin(e, p, key, d) {
  R(e, p, 'stu.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const code = str(d.code, 'código', { max: 20000 }); const hit = FORBID.exec(code); need(!hit, 'BAD_REQUEST', `API proibida no plugin: ${hit?.[1]}`, { reason: 'o plugin só pode usar o contexto (input, log) e funções puras' });
  const perms = (d.permissions ?? []).map((x) => oneOf(x, PERMS, 'permissão')); const hooks = (d.hooks ?? ['transform']).map((x) => oneOf(x, HOOKS, 'hook')); need(/^\d+\.\d+\.\d+$/.test(d.version ?? '1.0.0'), 'BAD_REQUEST', 'versão semântica x.y.z'); const cur = recGet(e, p, 'plugin', key); need(!cur || cur.status === 'rascunho' || cur.status === 'testado', 'CONFLICT', 'plugin aprovado é imutável: volte a rascunho');
  const tests = (d.tests ?? []).slice(0, 20).map((t) => ({ hook: oneOf(t.hook ?? 'transform', HOOKS, 'hook do teste'), input: t.input ?? null, expect: t.expect })); const body = { name: str(d.name, 'nome', { max: 120 }), version: d.version ?? '1.0.0', permissions: perms, hooks, code, tests, lastTest: null };
  return recPut(e, p, 'plugin', key, { ...body, packageId: sha(canon({ ...body, tests: undefined, lastTest: undefined })) }, { status: 'rascunho', auditAction: 'plug.def' });
}
export function testPlugin(e, p, key) {
  R(e, p, 'stu.write'); const pl = recMust(e, p, 'plugin', key); need(pl.tests.length > 0, 'CONFLICT', 'declare ao menos um teste'); const results = pl.tests.map((t) => { const r = runInSandbox(pl.code, t.hook, t.input); const pass = r.ok && !r.noHook && JSON.stringify(r.result) === JSON.stringify(t.expect); return { hook: t.hook, pass, got: r.ok ? r.result : undefined, error: r.error, logs: r.logs }; }); const ok = results.every((x) => x.pass);
  recPut(e, p, 'plugin', key, { ...strip(pl), lastTest: { ok, at: nowIso(), results: results.map(({ got, ...x }) => x) } }, { status: ok ? 'testado' : 'rascunho', auditAction: 'plug.test' }); return { ok, results, note: 'Sandbox de teste: processo separado com --permission, sem rede de código do plugin, sem fs/child, timeout e memória limitados. Não é fronteira para código hostil: revisão humana obrigatória antes de aprovar.' };
}
export function advancePlugin(e, p, key, to) { R(e, p, to === 'aprovado' ? 'stu.decide' : 'stu.write'); const pl = recMust(e, p, 'plugin', key); const flow = { testado: ['aprovado', 'rascunho'], aprovado: ['rascunho'], rascunho: [] }; need((flow[pl.status] ?? []).includes(to), 'CONFLICT', `transição inválida: ${pl.status} → ${to}`); if (to === 'aprovado') { need(sepOk(pl, p), 'SEPARATION_OF_DUTIES', 'quem escreveu o plugin não o aprova', { reason: 'separação de funções' }); need(pl.lastTest?.ok, 'CONFLICT', 'plugin sem teste aprovado'); } return recPut(e, p, 'plugin', key, strip(pl), { status: to, auditAction: `plug.${to}` }); }
export function runPlugin(e, p, key, hook, input) { R(e, p, 'stu.read'); const pl = recMust(e, p, 'plugin', key); need(pl.status === 'aprovado', 'CONFLICT', 'só plugins aprovados executam'); need(pl.hooks.includes(hook), 'BAD_REQUEST', 'hook não declarado'); const r = runInSandbox(pl.code, hook, input); aud(e, p, 'plug.run', key, r.ok ? 'allow' : 'deny', r.error ?? null); if (pl.permissions.includes('emit') && r.ok) emit(e.db, p.orgId, `wf.plugin.${key}`.slice(0, 60), { hook }, { source: 'plugin', now: e.now() }); return r; }
export const plugins = (e, p) => { R(e, p, 'stu.read'); return recList(e, p, 'plugin'); };

// ================= 02-05 System Builder =================
const COMP = { dbmodel: ['dbmodel', ['verificado']], workflow: ['wfdef', ['ativo']], plugin: ['plugin', ['aprovado']], automation: ['auto', ['ativa']], api: ['iapi', ['ativa']], doc: ['idoc', ['aprovado']], prompt: ['iprompt', ['aprovado']] };
const ORDER = ['dbmodel', 'plugin', 'workflow', 'automation', 'api', 'doc', 'prompt'];
export function putSystem(e, p, key, d) { R(e, p, 'stu.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const comps = (d.components ?? []).map((c) => ({ type: oneOf(c.type, Object.keys(COMP), 'tipo'), ref: str(c.ref, 'referência', { max: 48 }) })); need(comps.length > 0 && comps.length <= 60 && uniq(comps.map((c) => `${c.type}:${c.ref}`)).length === comps.length, 'BAD_REQUEST', 'componentes: de 1 a 60, sem repetição'); return recPut(e, p, 'sysdef', key, { name: str(d.name, 'nome', { max: 120 }), components: comps }, { auditAction: 'sysb.def' }); }
export function readiness(e, p, key) {
  R(e, p, 'stu.read'); const s = recMust(e, p, 'sysdef', key); const items = s.components.map((c) => { const [kind, okSt] = COMP[c.type]; const r = recGet(e, p, kind, c.ref); const st = r?.status ?? null; return { ...c, exists: !!r, status: st, ver: r?.ver ?? null, ready: !!r && okSt.includes(st), needs: okSt.join('|') }; }).sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));
  return { system: key, ready: items.every((i) => i.ready), items, blockers: items.filter((i) => !i.ready).map((i) => `${i.type}:${i.ref} ${i.exists ? `está “${i.status}”, precisa “${i.needs}”` : 'não existe'}`), buildOrder: items.map((i, n) => `${n + 1}. ${i.type}:${i.ref}`) };
}
export function bundle(e, p, key) {
  R(e, p, 'stu.write'); const rd = readiness(e, p, key); need(rd.ready, 'CONFLICT', 'sistema não está pronto', { reason: rd.blockers.join('; ') }); const files = [];
  for (const c of rd.items) { const [kind] = COMP[c.type]; const r = recMust(e, p, kind, c.ref); if (c.type === 'dbmodel') files.push({ path: `db/${c.ref}.sqlite.sql`, content: ddl(r, 'sqlite') }, { path: `db/${c.ref}.postgres.sql`, content: ddl(r, 'postgres') }); else if (c.type === 'plugin') files.push({ path: `plugins/${c.ref}.js`, content: r.code }); else if (c.type === 'workflow') files.push({ path: `workflows/${c.ref}.json`, content: JSON.stringify({ name: r.name, start: r.start, steps: r.steps }, null, 2) }); else if (c.type === 'automation') files.push({ path: `automations/${c.ref}.json`, content: JSON.stringify({ name: r.name, trigger: r.trigger, workflow: r.workflow }, null, 2) }); else if (c.type === 'api') files.push({ path: `openapi/${c.ref}.json`, content: JSON.stringify(IG.openapi(e, p, c.ref), null, 2) }); else if (c.type === 'doc') files.push({ path: `docs/${c.ref}.md`, content: `# ${r.title}\n\n${r.body}\n` }); else files.push({ path: `prompts/${c.ref}.txt`, content: r.template }); }
  const manifest = { system: key, generatedAt: nowIso(), components: rd.items.map((i) => ({ type: i.type, ref: i.ref, ver: i.ver })), files: files.map((f) => ({ path: f.path, sha256: sha(f.content) })) }; const out = [...files.map((f) => ({ ...f, sha256: sha(f.content) })), { path: 'manifest.json', content: JSON.stringify(manifest, null, 2) }]; aud(e, p, 'sysb.bundle', key);
  return { files: out, bundleSha256: sha(canon(manifest.files)), note: 'Pacote gerado a partir dos componentes aprovados; o TDC não o implanta nem o executa.' };
}
export const systems = (e, p) => { R(e, p, 'stu.read'); return recList(e, p, 'sysdef'); };

// ================= 02-03 Manual Development Studio =================
const FILE_OK = /^[\w./-]{1,120}\.(js|mjs|json|css|html|md|sql|txt)$/;
export function putTicket(e, p, key, d) {
  R(e, p, 'stu.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const cur = recGet(e, p, 'mdev', key); need(!cur || ['aberto', 'em_desenvolvimento'].includes(cur.status), 'CONFLICT', 'ticket em revisão ou concluído não é editável');
  const crit = (d.criteria ?? []).slice(0, 20).map((c, i) => ({ id: `c${i + 1}`, text: str(c.text ?? c, 'critério', { max: 200 }), done: cur?.criteria?.[i]?.done ?? false, evidence: cur?.criteria?.[i]?.evidence ?? null })); need(crit.length > 0, 'BAD_REQUEST', 'defina ao menos um critério de aceite');
  const files = (d.files ?? []).slice(0, 20).map((f) => { need(FILE_OK.test(f.path ?? '') && !f.path.includes('..') && !f.path.startsWith('/'), 'BAD_REQUEST', `caminho de arquivo inválido: ${f.path}`); return { path: f.path, content: String(f.content ?? '').slice(0, 100000) }; });
  return recPut(e, p, 'mdev', key, { title: str(d.title, 'título', { max: 160 }), spec: String(d.spec ?? '').slice(0, 4000), branch: `feat/${key}`, criteria: crit, files, lastCheck: cur?.lastCheck ?? null }, { status: cur?.status ?? 'aberto', auditAction: 'mdev.ticket' });
}
export function checkTicket(e, p, key) {
  R(e, p, 'stu.write'); const t = recMust(e, p, 'mdev', key); const res = t.files.map((f) => { const issues = []; let syntax = 'n/a'; if (/\.(js|mjs)$/.test(f.path)) { const r = spawnSync(process.execPath, ['--check', '--input-type=module', '-'], { input: f.content, encoding: 'utf8', timeout: 5000, env: {} }); syntax = r.status === 0 ? 'ok' : 'erro'; if (r.status !== 0) issues.push({ level: 'erro', msg: (r.stderr.split('\n').find((l) => /Error/.test(l)) ?? 'erro de sintaxe').slice(0, 160) }); } else if (f.path.endsWith('.json')) { try { JSON.parse(f.content); syntax = 'ok'; } catch (x) { syntax = 'erro'; issues.push({ level: 'erro', msg: `JSON inválido: ${x.message.slice(0, 100)}` }); } }
    const lines = f.content.split('\n'); const tw = lines.filter((l) => /[ \t]+$/.test(l)).length; if (tw) issues.push({ level: 'aviso', msg: `${tw} linha(s) com espaço no fim` }); if (lines.some((l) => /^\t/.test(l)) && lines.some((l) => /^ {2,}/.test(l))) issues.push({ level: 'aviso', msg: 'mistura de tabs e espaços' }); if (lines.length > 400) issues.push({ level: 'aviso', msg: `arquivo longo (${lines.length} linhas)` }); const todo = (f.content.match(/\b(TODO|FIXME)\b/g) ?? []).length; if (todo) issues.push({ level: 'aviso', msg: `${todo} TODO/FIXME` }); if (/console\.log/.test(f.content)) issues.push({ level: 'aviso', msg: 'console.log no código' }); return { path: f.path, syntax, issues }; });
  const ok = res.every((r) => r.syntax !== 'erro'); recPut(e, p, 'mdev', key, { ...strip(t), lastCheck: { ok, at: nowIso(), results: res } }, { status: t.status, auditAction: 'mdev.check' }); return { ok, results: res, note: 'Verificação de sintaxe e estilo; não executa o código nem roda testes.' };
}
export function setCriterion(e, p, key, id, { done, evidence }) { R(e, p, 'stu.write'); const t = recMust(e, p, 'mdev', key); need(['aberto', 'em_desenvolvimento'].includes(t.status), 'CONFLICT', 'ticket fechado para edição'); const c = t.criteria.find((x) => x.id === id); need(c, 'NOT_FOUND', 'critério inexistente'); if (done) need(typeof evidence === 'string' && evidence.trim().length >= 5, 'EVIDENCE_REQUIRED', 'marcar como cumprido exige evidência'); c.done = !!done; c.evidence = done ? evidence.trim().slice(0, 300) : null; return recPut(e, p, 'mdev', key, strip(t), { status: t.status, auditAction: 'mdev.criterion' }); }
export function advanceTicket(e, p, key, to) {
  R(e, p, to === 'aprovado' || to === 'concluido' ? 'stu.decide' : 'stu.write'); const t = recMust(e, p, 'mdev', key); const flow = { aberto: ['em_desenvolvimento'], em_desenvolvimento: ['em_revisao'], em_revisao: ['aprovado', 'em_desenvolvimento'], aprovado: ['concluido'], concluido: [] }; need((flow[t.status] ?? []).includes(to), 'CONFLICT', `transição inválida: ${t.status} → ${to}`);
  if (to === 'em_revisao') { need(t.lastCheck?.ok, 'CONFLICT', 'rode a verificação sem erros antes de pedir revisão'); need(t.criteria.every((c) => c.done), 'CONFLICT', 'todos os critérios precisam estar cumpridos com evidência'); } if (to === 'aprovado') { need(sepOk(t, p), 'SEPARATION_OF_DUTIES', 'quem desenvolveu não aprova a própria entrega', { reason: 'separação de funções' }); }
  return recPut(e, p, 'mdev', key, strip(t), { status: to, auditAction: `mdev.${to}` });
}
export const tickets = (e, p) => { R(e, p, 'stu.read'); return recList(e, p, 'mdev'); };

// ================= 02-01 AI Workspace =================
export function putContext(e, p, key, d) { R(e, p, 'stu.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const srcs = (d.sources ?? []).slice(0, 30).map((s) => { const type = oneOf(s.type, ['doc', 'prompt', 'library', 'text'], 'tipo'); return type === 'text' ? { type, text: str(s.text, 'texto', { max: 8000 }) } : { type, ref: str(s.ref, 'referência', { max: 48 }) }; }); need(srcs.length > 0, 'BAD_REQUEST', 'informe ao menos uma fonte'); return recPut(e, p, 'aictx', key, { name: str(d.name, 'nome', { max: 120 }), sources: srcs, budgetTokens: num(d.budgetTokens ?? 4000, 'orçamento de tokens', { min: 200, max: 200000, int: true }) }, { auditAction: 'aiws.ctx' }); }
export function assemble(e, p, key) {
  R(e, p, 'stu.read'); const c = recMust(e, p, 'aictx', key); const parts = []; const seen = new Set(); const warnings = [];
  for (const s of c.sources) { let title; let body; let cite; if (s.type === 'text') { title = 'Texto'; body = s.text; cite = '[texto]'; } else { const kind = { doc: 'idoc', prompt: 'iprompt', library: 'ilib' }[s.type]; const r = recGet(e, p, kind, s.ref); if (!r) { warnings.push(`${s.type}:${s.ref} não existe`); continue; } if (s.type === 'prompt' && r.status !== 'aprovado') { warnings.push(`prompt ${s.ref} não aprovado: ignorado`); continue; } if (s.type === 'doc' && r.status !== 'aprovado') warnings.push(`documento ${s.ref} está “${r.status}”: conteúdo não aprovado`); title = r.title; body = s.type === 'prompt' ? r.template : s.type === 'doc' ? r.body : r.content; cite = `[${s.type}:${s.ref} v${r.ver}]`; } const h = sha(body); if (seen.has(h)) { warnings.push(`${cite} duplicado: ignorado`); continue; } seen.add(h); parts.push({ cite, title, body }); }
  const est = (t) => Math.ceil(t.length / 4); let used = 0; const kept = []; const dropped = []; for (const x of parts) { const t = est(x.body) + est(x.title) + 8; if (used + t <= c.budgetTokens) { kept.push(x); used += t; } else dropped.push(x.cite); }
  const text = kept.map((x) => `## ${x.title} ${x.cite}\n${x.body}`).join('\n\n'); let providerKey = false; try { providerKey = !!e.db.prepare("SELECT 1 FROM credentials WHERE org_id=? AND name LIKE 'openrouter%' AND revoked_at IS NULL").get(p.orgId); } catch { /* sem cofre */ }
  return { context: text, tokensEstimated: used, budgetTokens: c.budgetTokens, included: kept.map((x) => x.cite), droppedForBudget: dropped, warnings, execution: { models: 'somente gratuitos via OpenRouter (backend)', providerKeyConfigured: providerKey, state: providerKey ? 'pronto para uso no Chat Studio' : 'sem chave nesta instalação: o contexto é montado, a execução está desativada' }, note: 'Tokens estimados por caracteres ÷ 4; o provedor pode contar diferente.' };
}
export const contexts = (e, p) => { R(e, p, 'stu.read'); return recList(e, p, 'aictx'); };

// ================= 01-07 Design System =================
const hexRgb = (h) => { const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(h.trim()); if (!m) return null; const x = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1]; return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)); };
const lum = ([r, g, b]) => { const f = (v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
export const contrast = (a, b) => { const A = hexRgb(a); const B = hexRgb(b); if (!A || !B) return null; const [hi, lo] = [lum(A), lum(B)].sort((x, y) => y - x); return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100; };
export function designSystem(e, p) {
  R(e, p, 'stu.read'); const css = fs.readFileSync(path.join(root, 'src/web/style.css'), 'utf8'); const blocks = [...css.matchAll(/(:root(?:[^{]*)|@media[^{]*\{\s*:root[^{]*)\{([^}]*)\}/g)]; const tokens = {}; for (const b of blocks) for (const m of b[2].matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) (tokens[m[1]] ??= new Set()).add(m[2].trim());
  const list = Object.entries(tokens).map(([n, v]) => ({ token: n, values: [...v], kind: [...v].every((x) => hexRgb(x)) ? 'cor' : /px|rem|em|%/.test([...v][0]) ? 'medida' : 'outro' })); const colors = list.filter((t) => t.kind === 'cor');
  const bgs = colors.filter((t) => /^(bg|panel|surface|card)/.test(t.token)); const fgs = colors.filter((t) => /^(fg|text|ink|muted)/.test(t.token)); const pairs = []; for (const f of fgs) for (const b of bgs) { const fv = f.values[0]; const bv = b.values[0]; const c = contrast(fv, bv); if (c !== null) pairs.push({ text: f.token, background: b.token, ratio: c, aa: c >= 4.5, aaLarge: c >= 3 }); }
  const defined = uniq([...css.matchAll(/\.([a-z][\w-]*)/g)].map((m) => m[1])); const web = fs.readdirSync(path.join(root, 'src/web')).filter((f) => /\.(js|html)$/.test(f)).map((f) => fs.readFileSync(path.join(root, 'src/web', f), 'utf8')).join('\n'); const used = defined.filter((c) => web.includes(c)); const GENERATED = new Set(['builder.js']); const appWeb = fs.readdirSync(path.join(root, 'src/web')).filter((f) => /\.js$/.test(f) && !GENERATED.has(f)).map((f) => fs.readFileSync(path.join(root, 'src/web', f), 'utf8')).join('\n'); const inlineStyle = (appWeb.match(/setAttribute\(\s*['"]style['"]|\.style\.cssText\s*=|\bstyle=["'`]/g) ?? []).length;
  return { tokens: list, contrast: { pairs, failingAA: pairs.filter((x) => !x.aa).length }, components: { defined: defined.length, used: used.length, unused: defined.filter((c) => !used.includes(c)).slice(0, 60) }, csp: { inlineStyleAttributes: inlineStyle, ok: inlineStyle === 0, excluded: [...GENERATED], why: 'builder.js produz HTML dos sites gerados, não a interface do TDC; propriedades via CSSOM (el.style.x) são permitidas pela CSP e não contam' }, note: 'Extraído do style.css real. Os originais visuais aprovados não estão anexados a este repositório: a comparação visual com eles continua pendente.' };
}

// ================= 07-02 Painel executivo =================
const safeSec = (fn) => { try { return { ok: true, ...fn() }; } catch (x) { return { ok: false, error: String(x.message ?? x).slice(0, 120), note: 'indisponível' }; } };
export function executive(e, p) {
  R(e, p, 'stu.read'); let backlog = null; try { const c = JSON.parse(fs.readFileSync(path.join(root, 'backlog/capabilities.json'), 'utf8')); const caps = c.capabilities ?? c; const by = {}; for (const k of caps) { const s = k.as_is ?? 'desconhecido'; by[s] = (by[s] ?? 0) + 1; } backlog = { total: caps.length, byStatus: by }; } catch { /* sem backlog */ }
  const arc = safeSec(() => { const s = ARC.schedule(e, p); return { criticalPath: s.criticalPath ?? null, totalHours: s.totalHours ?? null, note: s.note }; }); const risks = safeSec(() => ({ open: ARC.risks(e, p).risks.filter((r) => r.status !== 'fechado').length }));
  return { at: nowIso(), backlog, marketing: safeSec(() => MK.overview(e, p)), integration: safeSec(() => IG.overview(e, p)), security: safeSec(() => SC.overview(e, p)), posture: safeSec(() => SC.posture(e, p).summary), health: safeSec(() => ({ status: IF.health(e, p).status })), finops: safeSec(() => ({ totalTokens: IF.finops(e, p).totalTokens, costBRL: 0 })), architecture: arc, risks, note: 'Cada bloco vem do módulo correspondente; falha em um bloco aparece como “indisponível” e nunca como zero. Previsão de prazo e estimativa por capacidade dependem de tarefas registradas no Architecture Center.' };
}

// ================= 07-08 Publish Center =================
function latestEvidence() {
  const dir = path.join(root, 'docs/evidencias'); let best = null; try { for (const d of fs.readdirSync(dir)) { const f = path.join(dir, d, 'browser-b3.json'); if (fs.existsSync(f)) { const j = JSON.parse(fs.readFileSync(f, 'utf8')); if (!best || j.generatedAt > best.at) best = { dir: d, at: j.generatedAt, total: j.checks.length, failed: j.checks.filter((c) => !c.pass).length }; } } } catch { /* sem evidência */ } return best;
}
export function gates(e, p) {
  R(e, p, 'stu.read'); const g = []; const add = (id, title, status, evidence) => g.push({ id, title, status, evidence }); const ev = latestEvidence(); add('evidencia-navegador', 'Evidência de navegador sem falhas', ev ? (ev.failed ? 'falha' : 'ok') : 'desconhecido', ev ? `${ev.total - ev.failed}/${ev.total} verificações em ${ev.dir} (${ev.at})` : 'nenhuma evidência encontrada');
  const po = safeSec(() => SC.posture(e, p)); add('postura-seguranca', 'Postura de segurança sem falhas medidas', !po.ok ? 'desconhecido' : po.summary.falha ? 'falha' : 'ok', po.ok ? `ok ${po.summary.ok} · falha ${po.summary.falha} · desconhecido ${po.summary.desconhecido}` : po.error);
  const f = safeSec(() => ({ n: SC.findings(e, p).filter((x) => x.severity === 'critica' && !['corrigido', 'aceito'].includes(x.status)).length })); add('achados-criticos', 'Sem achados críticos abertos', f.ok ? (f.n ? 'falha' : 'ok') : 'desconhecido', f.ok ? `${f.n} aberto(s)` : f.error);
  const d = safeSec(() => ({ n: SC.dsrs(e, p).filter((x) => x.overdue).length })); add('lgpd-prazos', 'Sem solicitações de titulares vencidas', d.ok ? (d.n ? 'falha' : 'ok') : 'desconhecido', d.ok ? `${d.n} vencida(s)` : d.error);
  const h = safeSec(() => ({ s: IF.health(e, p).status })); add('saude-infra', 'Saúde da infraestrutura', h.ok ? (h.s === 'ok' ? 'ok' : 'falha') : 'desconhecido', h.ok ? h.s : h.error);
  const bk = po.ok ? po.checks.find((c) => c.id === 'backup-recente') : null; add('backup-recente', 'Backup recente', bk ? bk.status : 'desconhecido', bk?.evidence ?? 'indisponível');
  return g;
}
export function proposeRelease(e, p, key, d) { R(e, p, 'stu.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); need(/^\d+\.\d+\.\d+$/.test(d.version ?? ''), 'BAD_REQUEST', 'versão x.y.z'); return recPut(e, p, 'pubrel', key, { version: d.version, env: oneOf(d.env ?? 'teste', ['teste', 'homologacao', 'producao'], 'ambiente'), notes: String(d.notes ?? '').slice(0, 800), gates: null }, { status: 'proposta', auditAction: 'pub.propose' }); }
export function approveRelease(e, p, key) {
  R(e, p, 'stu.decide', true); const r = recMust(e, p, 'pubrel', key); need(r.status === 'proposta', 'CONFLICT', 'já decidida'); need(sepOk(r, p), 'SEPARATION_OF_DUTIES', 'quem propôs não aprova', { reason: 'separação de funções' }); const gs = gates(e, p); const blockers = gs.filter((x) => x.status !== 'ok');
  if (r.env === 'producao') { recPut(e, p, 'pubrel', key, { ...strip(r), gates: gs }, { status: 'bloqueada', auditAction: 'pub.blocked' }); throw bad('EXTERNAL_BLOCKED', 'publicação em produção bloqueada', { reason: 'Q50 permanece NO-GO comercial: sem publicação externa sem autorização humana explícita fora do TDC' }); }
  if (blockers.length) { recPut(e, p, 'pubrel', key, { ...strip(r), gates: gs }, { status: 'proposta', auditAction: 'pub.gate-fail' }); throw bad('CONFLICT', 'gates não satisfeitos', { reason: blockers.map((b) => `${b.title}: ${b.status} (${b.evidence})`).join(' | ') }); }
  const out = recPut(e, p, 'pubrel', key, { ...strip(r), gates: gs }, { status: 'liberada', auditAction: 'pub.release' }); emit(e.db, p.orgId, 'wf.release.authorized', { release: key, version: r.version, env: r.env }, { source: 'publish', now: e.now() }); return out;
}
export const releases = (e, p) => { R(e, p, 'stu.read'); return recList(e, p, 'pubrel'); };

// ================= Ferramentas de agente (MCP) sobre as novas centrais: somente leitura =================
Object.assign(IG.HANDLERS, {
  'security.posture': (e, p) => SC.posture(e, p).summary,
  'infra.health': (e, p) => IF.health(e, p),
  'infra.finops': (e, p) => IF.finops(e, p),
  'custody.recall': (e, p, a) => CU.recall(e, p, String(a?.q ?? ''), { limit: Math.min(Number(a?.limit ?? 5), 10) }),
  'events.stats': (e, p) => EV.stats(e, p),
  'exec.overview': (e, p) => executive(e, p),
  'publish.gates': (e, p) => gates(e, p),
});
const AGENT_TOOLS = [
  ['security-posture', 'security.posture', 'Resumo da postura de segurança (ok/falha/desconhecido)', {}],
  ['infra-health', 'infra.health', 'Saúde da infraestrutura medida', {}],
  ['infra-finops', 'infra.finops', 'Consumo de tokens e custo (sempre R$ 0, modelos gratuitos)', {}],
  ['custody-recall', 'custody.recall', 'Busca na memória e documentos da organização', { q: { type: 'string', maxLength: 200 }, limit: { type: 'number', maximum: 10 } }, ['q']],
  ['events-stats', 'events.stats', 'Contagem de eventos e entregas', {}],
  ['exec-overview', 'exec.overview', 'Painel executivo consolidado', {}],
  ['publish-gates', 'publish.gates', 'Gates de liberação e sua evidência', {}],
];
export function seedAgentTools(e, p) {
  R(e, p, 'int.write'); const out = []; for (const [key, handler, description, props, req] of AGENT_TOOLS) { const cur = recGet(e, p, 'mcptool', key); if (cur) { out.push({ key, state: 'existente' }); continue; } IG.putTool(e, p, key, { description, handler: `internal:${handler}`, inputSchema: { type: 'object', properties: props, required: req ?? [] } }); out.push({ key, state: 'criada' }); } return out;
}

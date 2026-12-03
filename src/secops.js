// Seguranca e privacidade (01-01 identidade, 01-02 politicas, 01-03 Privacy & Compliance/LGPD, 01-09 auditoria, 07-04 Security Center).
// Postura = checagens com EVIDENCIA real do banco/repositorio; o que nao pode ser medido aparece como "desconhecido", nunca como aprovado.
// Politicas sao SIMULADAS (decisao + motivo) e nao substituem o RBAC de authz.js. Prazos LGPD sao calculados, nao garantidos.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PROTECTED } from './policyenf.js';
import { nowIso } from './db.js';
import { ACTION_ROLES } from './authz.js';
import { audit as auditRow, evaluateAlerts as authAlerts } from './audit.js';
import { revokeSession } from './identity.js';
import { exportContact, eraseContact } from './marketing.js';
import { bad, aud, need, str, num, oneOf, uniq, recGet, recMust, recList, recPut, KEY } from './kit.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = (e, p, a, crit = false) => e._assert(p, a, { orgId: p.orgId, critical: crit });
const strip = (r) => { const { id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = r; void [id, kind, key, status, ver, createdBy, createdAt, updatedBy, updatedAt]; return rest; };
const DAY = 86400000;

// ================= 01-01 Identidade (leitura + revogacao de sessoes) =================
export function identity(e, p) {
  R(e, p, 'sec.read'); const users = e.db.prepare('SELECT id,kind,roles,projects,totp_secret,disabled,synthetic,created_at FROM users WHERE org_id=? ORDER BY id').all(p.orgId); const now = e.now();
  return users.map((u) => { const s = e.db.prepare('SELECT COUNT(*) n, MAX(last_seen) last FROM auth_sessions WHERE user_id=? AND revoked_at IS NULL AND expires_at>?').get(u.id, now); return { id: u.id, kind: u.kind, roles: JSON.parse(u.roles), scope: u.projects === '*' ? 'todos os projetos' : JSON.parse(u.projects), mfa: u.totp_secret ? 'ativo' : 'não configurado', disabled: !!u.disabled, activeSessions: s.n, lastSeen: s.last ? new Date(s.last).toISOString() : null }; });
}
export function revokeUserSessions(e, p, userId) {
  R(e, p, 'session.revoke', true); const u = e.db.prepare('SELECT id FROM users WHERE id=? AND org_id=?').get(String(userId), p.orgId); need(u, 'NOT_FOUND', 'usuário não encontrado nesta organização'); const ids = e.db.prepare('SELECT id FROM auth_sessions WHERE user_id=? AND revoked_at IS NULL').all(u.id); let n = 0;
  for (const s of ids) if (revokeSession(e.db, s.id, p.id, e.now())) n += 1; aud(e, p, 'sec.sessions.revoke', `${u.id}:${n}`); return { user: u.id, revoked: n };
}
export function accessMatrix(e, p) { R(e, p, 'sec.read'); const roles = ['owner', 'member', 'viewer', 'approver']; return { roles, actions: Object.entries(ACTION_ROLES).map(([a, r]) => ({ action: a, roles: roles.filter((x) => r.includes(x)) })).sort((a, b) => a.action.localeCompare(b.action)) }; }
// ================= 01-02 Politicas simuladas =================
export function putPolicy(e, p, key, d) {
  R(e, p, 'sec.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const actions = (d.actions ?? []).map((a) => oneOf(a, Object.keys(ACTION_ROLES), 'ação')); need(actions.length > 0, 'BAD_REQUEST', 'informe ao menos uma ação');
  return recPut(e, p, 'spol', key, { name: str(d.name, 'nome', { max: 120 }), effect: oneOf(d.effect, ['permitir', 'negar'], 'efeito'), actions, roles: (d.roles ?? []).map((r) => oneOf(r, ['owner', 'member', 'viewer', 'approver'], 'papel')), requireFreshMfa: d.requireFreshMfa === true, enforced: false, note: 'rascunho: só vale após ser aplicada (enforce); aplicada, restringe o RBAC, nunca amplia' }, { status: 'active', auditAction: 'sec.policy' });
}
export function simulate(e, p, { action, roles, mfaFresh = false }) {
  R(e, p, 'sec.read'); const base = ACTION_ROLES[action]; need(base, 'BAD_REQUEST', 'ação desconhecida'); need(Array.isArray(roles) && roles.every((r) => typeof r === 'string'), 'BAD_REQUEST', 'papéis inválidos'); const rbac = roles.some((r) => base.includes(r)); const trace = [{ step: 'RBAC (authz.js)', result: rbac ? 'permitido' : 'negado', detail: `papéis exigidos: ${base.join(', ')}` }]; let decision = rbac;
  for (const pol of recList(e, p, 'spol').filter((x) => x.actions.includes(action))) { const applies = !pol.roles.length || pol.roles.some((r) => roles.includes(r)); if (!applies) { trace.push({ step: `política ${pol.key}`, result: 'não se aplica' }); continue; } if (pol.effect === 'negar') { decision = false; trace.push({ step: `política ${pol.key}`, result: 'negado (política)' }); } else if (pol.requireFreshMfa && !mfaFresh) { decision = false; trace.push({ step: `política ${pol.key}`, result: 'negado: exige MFA recente' }); } else trace.push({ step: `política ${pol.key}`, result: 'permitido' }); }
  return { action, decision: decision ? 'permitido' : 'negado', trace, enforced: false, note: 'Simulação do RBAC + políticas (as aplicadas já valem no motor; rascunhos não).' };
}
export function enforcePolicy(e, p, key, on) {
  R(e, p, 'sec.write', true); const pol = recMust(e, p, 'spol', key); const { id, kind, key: k0, status, ver, createdBy, createdAt, updatedBy, updatedAt, ...rest } = pol; void [id, kind, k0, status, ver, createdBy, createdAt, updatedBy, updatedAt];
  if (on) { const blocked = pol.actions.filter((a) => PROTECTED.includes(a)); need(!(pol.effect === 'negar' && blocked.length), 'BAD_REQUEST', `ação protegida contra auto-bloqueio: ${blocked.join(', ')}`); need(pol.effect === 'negar' || pol.requireFreshMfa, 'BAD_REQUEST', 'política "permitir" sem MFA não restringe nada e não pode ser aplicada (o RBAC é o piso)'); }
  return recPut(e, p, 'spol', key, { ...rest, enforced: !!on, note: on ? 'APLICADA: o motor de autorização nega/exige MFA conforme esta política' : 'rascunho: não aplicada' }, { status: on ? 'enforced' : 'active', auditAction: on ? 'sec.policy.enforce' : 'sec.policy.release' });
}
export const policies = (e, p) => { R(e, p, 'sec.read'); return recList(e, p, 'spol'); };
// ================= 07-04 Security Center =================
const SECRET_RES = [/-----BEGIN [A-Z ]*PRIVATE KEY-----/, /sk-or-v1-[A-Za-z0-9]{20,}/, /ghp_[A-Za-z0-9]{30,}/, /AKIA[0-9A-Z]{16}/, /xox[bap]-[A-Za-z0-9-]{20,}/];
function repoSecretScan() {
  let hits = 0; let scanned = 0; const files = []; const walk = (d, depth = 0) => { if (depth > 5 || files.length > 600) return; for (const f of fs.readdirSync(d, { withFileTypes: true })) { if (['node_modules', '.git', 'evidencias'].includes(f.name)) continue; const a = path.join(d, f.name); if (f.isDirectory()) walk(a, depth + 1); else if (/\.(js|mjs|json|md|html|css|sh|yml|yaml|env|txt)$/.test(f.name)) files.push(a); } };
  walk(root); const where = []; for (const f of files) { let t; try { if (fs.statSync(f).size > 600000) continue; t = fs.readFileSync(f, 'utf8'); } catch { continue; } scanned += 1; if (/test[\\/]/.test(f)) continue; for (const r of SECRET_RES) if (r.test(t)) { hits += 1; where.push(path.relative(root, f)); break; } }
  return { scanned, hits, where: where.slice(0, 10) };
}
export function posture(e, p) {
  R(e, p, 'sec.read'); const c = []; const add = (id, title, status, evidence) => c.push({ id, title, status, evidence }); const now = e.now();
  const hum = e.db.prepare("SELECT roles, totp_secret FROM users WHERE org_id=? AND kind='human' AND disabled=0").all(p.orgId); const priv = hum.filter((u) => /owner|approver/.test(u.roles)); const noMfa = priv.filter((u) => !u.totp_secret).length;
  add('mfa-privilegiados', 'MFA em contas privilegiadas (owner/approver)', priv.length ? (noMfa ? 'falha' : 'ok') : 'desconhecido', priv.length ? `${priv.length - noMfa}/${priv.length} com MFA configurado` : 'sem contas privilegiadas humanas');
  const owners = hum.filter((u) => /owner/.test(u.roles)).length; add('mais-de-um-owner', 'Mais de um owner (continuidade)', owners >= 2 ? 'ok' : 'falha', `${owners} owner(s) ativo(s)`);
  const old = e.db.prepare('SELECT name, created_at FROM credentials WHERE org_id=? AND revoked_at IS NULL').all(p.orgId).filter((x) => now - Date.parse(x.created_at) > 90 * DAY); add('credenciais-rotacao', 'Credenciais do cofre com menos de 90 dias', e.db.prepare('SELECT COUNT(*) n FROM credentials WHERE org_id=? AND revoked_at IS NULL').get(p.orgId).n ? (old.length ? 'falha' : 'ok') : 'desconhecido', old.length ? `sem rotação há mais de 90 dias: ${old.map((x) => x.name).join(', ')}` : 'nenhuma credencial vencida (ou nenhuma cadastrada)');
  const keys = e.db.prepare('SELECT created_at, expires_at FROM gw_keys WHERE org_id=? AND revoked_at IS NULL').all(p.orgId); const long = keys.filter((k) => Date.parse(k.expires_at) - Date.parse(k.created_at) > 200 * DAY).length; add('chaves-gateway', 'Chaves do gateway com validade curta', keys.length ? (long ? 'falha' : 'ok') : 'desconhecido', keys.length ? `${keys.length} ativa(s), ${long} com validade acima de 200 dias` : 'nenhuma chave emitida');
  const al = authAlerts(e.db, p.orgId, { now }); add('alertas-de-acesso', 'Sem alertas de acesso na janela de 10 min', al.length ? 'falha' : 'ok', al.length ? al.map((a) => a.rule).join(', ') : 'nenhum alerta');
  const sc = repoSecretScan(); add('segredos-no-repositorio', 'Sem padrões de segredo no código-fonte', sc.hits ? 'falha' : 'ok', `${sc.scanned} arquivos varridos (fora de testes); ${sc.hits} com padrão suspeito${sc.where.length ? `: ${sc.where.join(', ')}` : ''}`);
  add('lockfile', 'Dependências travadas (package-lock.json)', fs.existsSync(path.join(root, 'package-lock.json')) ? 'ok' : 'desconhecido', fs.existsSync(path.join(root, 'package-lock.json')) ? 'lockfile presente' : 'sem lockfile (projeto sem dependências externas ou não gerado)');
  let backup = 'desconhecido'; let bev = 'nenhum backup encontrado no diretório de backups'; try { const bd = e.backupRoot ?? path.join(path.dirname(e.workRoot), `${path.basename(e.workRoot)}-backups`); const ms = fs.readdirSync(bd).filter((d) => d.startsWith('bk-')).map((d) => JSON.parse(fs.readFileSync(path.join(bd, d, 'manifest.json'), 'utf8')).createdAtMs); if (ms.length) { const age = (now - Math.max(...ms)) / DAY; backup = age <= 7 ? 'ok' : 'falha'; bev = `último backup há ${age.toFixed(1)} dia(s)`; } } catch { /* sem backups */ } add('backup-recente', 'Backup nos últimos 7 dias', backup, bev);
  const ok = c.filter((x) => x.status === 'ok').length; const fail = c.filter((x) => x.status === 'falha').length; return { checks: c, summary: { ok, falha: fail, desconhecido: c.length - ok - fail, score: ok + fail ? Math.round((ok / (ok + fail)) * 100) : null }, note: 'Pontuação considera só o que foi medido; “desconhecido” não conta como aprovado. Não há varredura de vulnerabilidades de dependências (sem base de avisos offline).' };
}
const SLA = { critica: 7, alta: 30, media: 90, baixa: 180 };
export function putFinding(e, p, key, d) {
  R(e, p, 'sec.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const cur = recGet(e, p, 'sfind', key); const sev = oneOf(d.severity, Object.keys(SLA), 'severidade');
  return recPut(e, p, 'sfind', key, { title: str(d.title, 'título', { max: 160 }), severity: sev, source: str(d.source ?? 'manual', 'fonte', { max: 80 }), owner: String(d.owner ?? p.id).slice(0, 80), evidence: String(d.evidence ?? '').slice(0, 500), dueAt: new Date((cur ? Date.parse(cur.createdAt) : e.now()) + SLA[sev] * DAY).toISOString(), acceptedUntil: cur?.acceptedUntil ?? null, justification: cur?.justification ?? null }, { status: cur?.status ?? 'aberto', auditAction: 'sec.finding' });
}
export function setFinding(e, p, key, to, { justification, until } = {}) {
  R(e, p, 'sec.write'); const f = recMust(e, p, 'sfind', key); oneOf(to, ['aberto', 'em_tratamento', 'corrigido', 'aceito'], 'estado'); let extra = {};
  if (to === 'aceito') { need(typeof justification === 'string' && justification.trim().length >= 10, 'EVIDENCE_REQUIRED', 'aceitar risco exige justificativa'); need(until && Date.parse(until) > e.now() && Date.parse(until) - e.now() <= 180 * DAY, 'BAD_REQUEST', 'aceite exige validade futura de até 180 dias'); need(f.createdBy !== p.id && f.updatedBy !== p.id, 'SEPARATION_OF_DUTIES', 'quem registrou o achado não aceita o risco', { reason: 'separação de funções' }); extra = { justification: justification.trim(), acceptedUntil: new Date(until).toISOString() }; }
  return recPut(e, p, 'sfind', key, { ...strip(f), ...extra }, { status: to, auditAction: `sec.finding.${to}` });
}
export const findings = (e, p) => { R(e, p, 'sec.read'); const now = e.now(); return recList(e, p, 'sfind').map((f) => ({ ...f, overdue: !['corrigido', 'aceito'].includes(f.status) && Date.parse(f.dueAt) < now, acceptanceExpired: f.status === 'aceito' && Date.parse(f.acceptedUntil) < now })); };
export function syncFindings(e, p) { R(e, p, 'sec.write'); let n = 0; for (const c of posture(e, p).checks.filter((x) => x.status === 'falha')) { const key = `posture-${c.id}`; if (!recGet(e, p, 'sfind', key)) { putFinding(e, p, key, { title: c.title, severity: c.id === 'segredos-no-repositorio' ? 'critica' : 'media', source: 'postura', evidence: c.evidence }); n += 1; } } return { created: n }; }
const INC_FLOW = { detectado: ['contido'], contido: ['erradicado'], erradicado: ['resolvido'], resolvido: ['postmortem'], postmortem: [] };
const addBizDays = (ms, n) => { let d = new Date(ms); let k = 0; while (k < n) { d = new Date(d.getTime() + DAY); if (![0, 6].includes(d.getUTCDay())) k += 1; } return d.toISOString(); };
export function openIncident(e, p, key, d) {
  R(e, p, 'sec.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const at = e.now(); const pd = d.personalData === true;
  return recPut(e, p, 'sinc', key, { title: str(d.title, 'título', { max: 160 }), severity: oneOf(d.severity, ['critica', 'alta', 'media', 'baixa'], 'severidade'), personalData: pd, detectedAt: new Date(at).toISOString(), notifyAnpdBy: pd ? addBizDays(at, 3) : null, timeline: [{ at: new Date(at).toISOString(), by: p.id, status: 'detectado', note: String(d.note ?? 'incidente aberto').slice(0, 400) }] }, { status: 'detectado', auditAction: 'sec.incident' });
}
export function advanceIncident(e, p, key, to, note) {
  R(e, p, 'sec.write'); const i = recMust(e, p, 'sinc', key); need((INC_FLOW[i.status] ?? []).includes(to), 'CONFLICT', `transição inválida: ${i.status} → ${to}`); need(typeof note === 'string' && note.trim().length >= 5, 'EVIDENCE_REQUIRED', 'registre a nota do que foi feito');
  return recPut(e, p, 'sinc', key, { ...strip(i), timeline: [...i.timeline, { at: nowIso(), by: p.id, status: to, note: note.trim().slice(0, 400) }] }, { status: to, auditAction: `sec.incident.${to}` });
}
export const incidents = (e, p) => { R(e, p, 'sec.read'); const now = e.now(); return recList(e, p, 'sinc').map((i) => ({ ...i, notifyOverdue: i.personalData && !['resolvido', 'postmortem'].includes(i.status) && Date.parse(i.notifyAnpdBy) < now })); };
// ================= 01-09 Auditoria =================
export function auditReport(e, p, { sinceMs = 7 * DAY } = {}) {
  R(e, p, 'audit.read'); const since = e.now() - num(sinceMs, 'janela', { min: 60000, max: 365 * DAY }); const by = (col) => e.db.prepare(`SELECT ${col} k, COUNT(*) n FROM audit_events WHERE org_id=? AND at_ms>=? GROUP BY ${col} ORDER BY n DESC LIMIT 15`).all(p.orgId, since);
  const total = e.db.prepare('SELECT COUNT(*) n FROM audit_events WHERE org_id=? AND at_ms>=?').get(p.orgId, since).n; return { windowDays: Math.round(sinceMs / DAY), total, byAction: by('action'), byDecision: by('decision'), topDeniedActors: e.db.prepare("SELECT actor k, COUNT(*) n FROM audit_events WHERE org_id=? AND at_ms>=? AND decision='deny' GROUP BY actor ORDER BY n DESC LIMIT 10").all(p.orgId, since) };
}
export function auditExport(e, p, { sinceMs = 7 * DAY, limit = 5000 } = {}) {
  R(e, p, 'audit.read', true); const since = e.now() - num(sinceMs, 'janela', { min: 60000, max: 365 * DAY }); const rows = e.db.prepare('SELECT at, actor, action, resource, decision, reason FROM audit_events WHERE org_id=? AND at_ms>=? ORDER BY at_ms LIMIT ?').all(p.orgId, since, num(limit, 'limite', { min: 1, max: 20000, int: true }));
  const q = (v) => `"${String(v ?? '').replace(/"/g, '""').replace(/^([=+\-@])/, "'$1")}"`; const csv = ['at,actor,action,resource,decision,reason', ...rows.map((r) => [r.at, r.actor, r.action, r.resource, r.decision, r.reason].map(q).join(','))].join('\n');
  aud(e, p, 'audit.export', `${rows.length} linhas`); return { rows: rows.length, sha256: crypto.createHash('sha256').update(csv).digest('hex'), csv, note: 'O SHA-256 permite provar que o arquivo exportado não foi alterado depois. Células com fórmula são neutralizadas.' };
}
export function putRetention(e, p, key, d) { R(e, p, 'sec.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); return recPut(e, p, 'pret', key, { target: oneOf(d.target, ['gw_calls', 'metrics'], 'alvo'), ttlDays: num(d.ttlDays, 'prazo (dias)', { min: 1, max: 3650, int: true }), reason: str(d.reason, 'justificativa', { max: 200 }) }, { auditAction: 'sec.retention' }); }
export function retentionRun(e, p, { dryRun = true } = {}) {
  R(e, p, dryRun === false ? 'sec.admin' : 'sec.read', dryRun === false); const out = []; for (const r of recList(e, p, 'pret')) { const cut = e.now() - r.ttlDays * DAY; const n = e.db.prepare(`SELECT COUNT(*) n FROM ${r.target} WHERE org_id=? AND at_ms<?`).get(p.orgId, cut).n; let del = 0; if (!dryRun && n) del = e.db.prepare(`DELETE FROM ${r.target} WHERE org_id=? AND at_ms<?`).run(p.orgId, cut).changes; out.push({ policy: r.key, target: r.target, ttlDays: r.ttlDays, expired: n, deleted: del }); }
  if (!dryRun) aud(e, p, 'sec.retention.run', JSON.stringify(out.map((x) => x.deleted))); return { dryRun, results: out, note: 'A auditoria de segurança (audit_events) não é apagada por política: é registro de prova.' };
}
// ================= 01-03 Privacy & Compliance (LGPD) =================
const BASES = ['consentimento', 'obrigacao-legal', 'politicas-publicas', 'estudos', 'execucao-contrato', 'exercicio-direitos', 'protecao-vida', 'tutela-saude', 'interesse-legitimo', 'protecao-credito'];
export function putActivity(e, p, key, d) {
  R(e, p, 'sec.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const sensitive = d.sensitive === true; const basis = oneOf(d.legalBasis, BASES, 'base legal'); need(!(sensitive && ['interesse-legitimo', 'protecao-credito', 'execucao-contrato'].includes(basis)), 'BAD_REQUEST', 'dado sensível não pode usar esta base legal (LGPD art. 11)');
  const intl = d.internationalTransfer === true; if (intl) need(typeof d.safeguard === 'string' && d.safeguard.trim().length >= 5, 'EVIDENCE_REQUIRED', 'transferência internacional exige a salvaguarda adotada');
  return recPut(e, p, 'pact', key, { name: str(d.name, 'atividade', { max: 160 }), purpose: str(d.purpose, 'finalidade', { max: 300 }), categories: (d.categories ?? []).map((x) => str(x, 'categoria', { max: 60 })).slice(0, 20), subjects: String(d.subjects ?? '').slice(0, 120), legalBasis: basis, sensitive, retentionDays: d.retentionDays == null ? null : num(d.retentionDays, 'retenção (dias)', { min: 1, max: 36500, int: true }), processors: (d.processors ?? []).map((x) => str(x, 'operador', { max: 80 })).slice(0, 20), internationalTransfer: intl, safeguard: intl ? String(d.safeguard).trim() : null }, { auditAction: 'sec.activity' });
}
export function ropa(e, p) {
  R(e, p, 'sec.read'); const acts = recList(e, p, 'pact'); const gaps = []; for (const a of acts) { if (!a.retentionDays) gaps.push({ activity: a.key, gap: 'sem prazo de retenção definido' }); if (!a.categories.length) gaps.push({ activity: a.key, gap: 'sem categorias de dados' }); if (a.legalBasis === 'consentimento' && !a.processors.length) gaps.push({ activity: a.key, gap: 'consentimento sem registro de operadores (confirme se há)' }); }
  return { activities: acts, gaps, note: 'Inventário de tratamento (modelo do art. 37 da LGPD). Preenchimento e adequação jurídica são responsabilidade do controlador; este registro não é parecer jurídico.' };
}
export function openDsr(e, p, key, d) {
  R(e, p, 'sec.write'); need(KEY.test(key), 'BAD_REQUEST', 'chave inválida'); const at = e.now(); return recPut(e, p, 'pdsr', key, { type: oneOf(d.type, ['acesso', 'correcao', 'eliminacao', 'portabilidade', 'revogacao-consentimento', 'informacao-compartilhamento'], 'tipo'), subject: str(d.subject, 'titular (identificação)', { max: 160 }), contact: d.contact ? str(d.contact, 'chave do contato', { max: 60 }) : null, dueAt: new Date(at + 15 * DAY).toISOString(), log: [{ at: new Date(at).toISOString(), by: p.id, note: 'solicitação recebida' }] }, { status: 'aberta', auditAction: 'sec.dsr' });
}
export function fulfilDsr(e, p, key, { refuse, reason } = {}) {
  R(e, p, 'sec.write'); const d = recMust(e, p, 'pdsr', key); need(d.status === 'aberta', 'CONFLICT', 'solicitação já encerrada'); let result = null; const log = [...d.log];
  if (refuse) { need(typeof reason === 'string' && reason.trim().length >= 10, 'EVIDENCE_REQUIRED', 'recusa exige justificativa'); log.push({ at: nowIso(), by: p.id, note: `recusada: ${reason.trim().slice(0, 300)}` }); return recPut(e, p, 'pdsr', key, { ...strip(d), log }, { status: 'recusada', auditAction: 'sec.dsr.refuse' }); }
  if (d.contact && ['acesso', 'portabilidade'].includes(d.type)) result = exportContact(e, p, d.contact); else if (d.contact && d.type === 'eliminacao') result = eraseContact(e, p, d.contact); else need(!d.contact, 'CONFLICT', 'este tipo exige atendimento manual: registre e encerre com evidência');
  log.push({ at: nowIso(), by: p.id, note: result ? `atendida automaticamente (${d.type})` : 'atendida manualmente' }); recPut(e, p, 'pdsr', key, { ...strip(d), log }, { status: 'atendida', auditAction: 'sec.dsr.fulfil' }); return { key, status: 'atendida', result: result && d.type !== 'eliminacao' ? result : result ? { erased: true } : null };
}
export const dsrs = (e, p) => { R(e, p, 'sec.read'); const now = e.now(); return recList(e, p, 'pdsr').map((d) => ({ ...d, overdue: d.status === 'aberta' && Date.parse(d.dueAt) < now, daysLeft: d.status === 'aberta' ? Math.ceil((Date.parse(d.dueAt) - now) / DAY) : null })); };
export function overview(e, p) { R(e, p, 'sec.read'); const f = findings(e, p); return { openFindings: f.filter((x) => !['corrigido', 'aceito'].includes(x.status)).length, overdueFindings: f.filter((x) => x.overdue).length, incidents: incidents(e, p).filter((i) => !['resolvido', 'postmortem'].includes(i.status)).length, policies: recList(e, p, 'spol').length, activities: recList(e, p, 'pact').length, dsrOpen: dsrs(e, p).filter((d) => d.status === 'aberta').length, dsrOverdue: dsrs(e, p).filter((d) => d.overdue).length }; }
void auditRow; void uniq; void bad;

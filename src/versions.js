// Version Center independente (TDC-CAP-06-03): visao da ORGANIZACAO sobre as versoes (commits imutaveis do workspace) de todos os projetos,
// com canais candidata -> homologada -> oficial, historico, comparacao e rollback. Um canal e um RÓTULO sobre um commit; rotular NAO promove ambiente.
// Regras: candidata exige integridade (verifyCommit); homologada exige candidata + evidencia de teste verde NO MESMO commit + aprovador diferente de quem
// propôs; oficial exige homologada + MFA recente + aprovador diferente de quem homologou. Rollback cria NOVO commit com o conteudo da versao escolhida.
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import * as WS from './workspace.js';

const bad = (code, m, detail) => Object.assign(new Error(m ?? code), { code, detail: detail ?? { reason: m ?? code } });
export const CHANNELS = Object.freeze(['candidate', 'homologated', 'official']);
const LABEL = /^[\w.\- ]{1,40}$/;
const proj = (engine, principal, id) => { const p = engine.db.prepare('SELECT id,org_id,name FROM projects WHERE id=?').get(id); if (!p || p.org_id !== principal.orgId) throw bad('NOT_FOUND'); return p; };
const shape = (r) => ({ id: r.id, projectId: r.project_id, commit: r.commit_id, channel: r.channel, label: r.label, note: r.note, createdBy: r.created_by, createdAt: r.created_at });

export function listLabels(engine, principal, projectId) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const p = proj(engine, principal, projectId);
  return engine.db.prepare('SELECT * FROM version_labels WHERE project_id=? ORDER BY created_at DESC, rowid DESC').all(p.id).map(shape);
}
export function label(engine, principal, projectId, { commit, channel, label: lb, note }) {
  const p = proj(engine, principal, projectId); const db = engine.db;
  if (!CHANNELS.includes(channel)) throw bad('BAD_REQUEST', 'canal: candidate, homologated ou official');
  if (typeof lb !== 'string' || !LABEL.test(lb)) throw bad('BAD_REQUEST', 'rótulo: até 40 caracteres simples (ex.: v1.2.0)');
  if (note !== undefined && (typeof note !== 'string' || note.length > 300)) throw bad('BAD_REQUEST', 'nota até 300 caracteres');
  engine._assert(principal, channel === 'candidate' ? 'ws.write' : 'version.approve', { orgId: p.org_id, critical: channel === 'official' });
  const c = WS.getCommit(engine, principal, p.id, commit); const v = WS.verifyCommit(engine, principal, p.id, c.id);
  if (!v.ok) throw bad('INTEGRITY', 'o commit não passou na verificação de integridade', { reason: 'integridade', problems: v.problems.slice(0, 5) });
  const has = (ch) => db.prepare('SELECT * FROM version_labels WHERE project_id=? AND commit_id=? AND channel=? ORDER BY created_at DESC').get(p.id, c.id, ch);
  if (has(channel)) return { ...shape(has(channel)), replayed: true };
  if (channel === 'homologated') {
    const cand = has('candidate'); if (!cand) throw bad('CONFLICT', 'homologar exige antes marcar o commit como candidata');
    const ev = db.prepare("SELECT id,command FROM ws_runs WHERE project_id=? AND commit_id=? AND status='ok' AND (command LIKE 'test%' OR command LIKE 'run %') ORDER BY created_at DESC LIMIT 1").get(p.id, c.id);
    if (!ev) throw bad('EVIDENCE_REQUIRED', 'sem evidência: rode os testes (terminal: test) neste commit e obtenha status ok antes de homologar', { reason: 'sem execução de teste com sucesso neste commit' });
    if (cand.created_by === principal.id) throw bad('SEPARATION_OF_DUTIES', 'quem propôs a candidata não pode homologá-la', { reason: 'separação de funções' });
    note = note ?? `evidência: ${ev.id}`;
  }
  if (channel === 'official') {
    const h = has('homologated'); if (!h) throw bad('CONFLICT', 'oficializar exige a versão homologada');
    if (h.created_by === principal.id) throw bad('SEPARATION_OF_DUTIES', 'quem homologou não pode oficializar', { reason: 'separação de funções' });
  }
  const id = newId('ver'); db.prepare('INSERT INTO version_labels(id,org_id,project_id,commit_id,channel,label,note,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?)').run(id, p.org_id, p.id, c.id, channel, lb, note ?? '', principal.id, nowIso());
  audit(db, { actor: principal.id, orgId: p.org_id, action: `version.${channel}`, resource: `${p.id}@${c.id}`, decision: 'allow', now: engine.now() });
  return { ...shape(db.prepare('SELECT * FROM version_labels WHERE id=?').get(id)), replayed: false };
}
export function overview(engine, principal) { // todos os projetos da organizacao, canal vigente de cada um e distancia do head
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const db = engine.db;
  return db.prepare('SELECT id,name FROM projects WHERE org_id=? ORDER BY created_at DESC').all(principal.orgId).map((p) => {
    const br = db.prepare("SELECT head FROM ws_branches WHERE project_id=? AND name='main'").get(p.id);
    const cur = Object.fromEntries(CHANNELS.map((ch) => [ch, (() => { const r = db.prepare('SELECT * FROM version_labels WHERE project_id=? AND channel=? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(p.id, ch); return r ? { label: r.label, commit: r.commit_id, at: r.created_at } : null; })()]));
    return { projectId: p.id, name: p.name, head: br?.head ?? null, commits: br ? db.prepare('SELECT COUNT(*) n FROM ws_commits WHERE project_id=?').get(p.id).n : 0, channels: cur, headIsOfficial: Boolean(br && cur.official?.commit === br.head) };
  });
}
export function compare(engine, principal, projectId, { from, to }) { proj(engine, principal, projectId); return WS.diff(engine, principal, projectId, { from, to }); }
export function rollbackTo(engine, principal, projectId, { channel = 'official', commit, branch = 'main', message }) {
  const p = proj(engine, principal, projectId); engine._assert(principal, 'version.approve', { orgId: p.org_id, critical: true });
  let target = commit; if (!target) { const r = engine.db.prepare('SELECT commit_id FROM version_labels WHERE project_id=? AND channel=? ORDER BY created_at DESC, rowid DESC LIMIT 1').get(p.id, channel); if (!r) throw bad('NOT_FOUND', `não há versão no canal ${channel}`); target = r.commit_id; }
  const out = WS.restore(engine, principal, p.id, { branch, commit: target, message: message || `Rollback para ${target.slice(0, 12)} (${channel})` });
  audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'version.rollback', resource: `${p.id}:${branch}->${target}`, decision: 'allow', now: engine.now() });
  return { restoredFrom: target, ...out };
}

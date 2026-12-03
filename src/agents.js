// Bloco 2 — equipes de agentes especializados da ORGANIZACAO: Agent Factory (03-01), Skill Center (03-02), Training Center (03-03),
// Team Assignment (03-04), Supervision Center (03-05) e Evaluation Center (03-06). Camada de GOVERNANCA sobre as 8 formacoes permanentes (src/team):
// um agente aqui e um perfil versionado (missao, competencias, ferramentas, skills, modo de supervisao). Ele so e dito "treinado" ou "certificado"
// com EVIDENCIA registrada (tentativas de treino avaliadas por regras deterministicas, desfechos de atribuicoes, decisoes de supervisao).
// Nada aqui concede acesso: ferramentas ficam numa lista fechada e acao critica/externa e negada ou exige decisao humana.
import { newId, nowIso, tx } from './db.js';
import { audit } from './audit.js';
import { FORMATION } from './team/formation.js';
import { TEAM_PROFILES } from './team/profiles.js';
import { SKILLS } from './team/skills.js';
import * as AI from './ai.js';

const bad = (code, m, detail) => Object.assign(new Error(m ?? code), { code, detail: detail ?? { reason: m ?? code } });
export const AGENT_TOOLS = Object.freeze(['fs_read', 'fs_write', 'run_tests', 'git_commit', 'put_artifact', 'chat']);
export const MODES = Object.freeze(['manual', 'supervised', 'controlled']);
export const SKILL_STATES = Object.freeze(['catalogada', 'verificada', 'instalada', 'carregada', 'comprovada']);
export const ALWAYS_DENIED = Object.freeze(['external_publish', 'promote_environment', 'spend', 'hire', 'credential_read']);
export const CRITICAL = Object.freeze(['deploy', 'delete', 'merge', 'release', 'credential_write', 'archive']);
const NAME = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{2,59}$/u; const COMP = /^[a-z][a-z0-9-]{2,39}$/; const j = (x) => JSON.stringify(x);
const uniq = (a) => [...new Set(a)];
const aud = (engine, principal, action, resource, decision = 'allow') => audit(engine.db, { actor: principal.id, orgId: principal.orgId, action, resource, decision, now: engine.now() });

// ================= Agent Factory =================
const shapeA = (engine, r) => {
  const proof = engine.db.prepare('SELECT 1 FROM certifications WHERE agent_id=? AND revoked_at IS NULL AND expires_at>? LIMIT 1').get(r.id, nowIso()) ? 'certified' : engine.db.prepare('SELECT 1 FROM training_attempts WHERE agent_id=? AND passed=1 LIMIT 1').get(r.id) ? 'trained' : 'none';
  return { id: r.id, name: r.name, baseRole: r.base_role, mission: r.mission, competencies: JSON.parse(r.competencies), tools: JSON.parse(r.tools), skills: JSON.parse(r.skills), mode: r.mode, status: r.status, version: r.version, source: r.source, parentId: r.parent_id, proof, createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at };
};
const agentRow = (engine, principal, id) => { const r = engine.db.prepare('SELECT * FROM agents WHERE id=? AND org_id=?').get(id, principal.orgId); if (!r) throw bad('NOT_FOUND', 'agente'); return r; };
function normAgent(d, engine, orgId) {
  const base = d.baseRole ? (FORMATION[d.baseRole] ? d.baseRole : (() => { throw bad('BAD_REQUEST', `baseRole: ${Object.keys(FORMATION).join(', ')}`); })()) : null;
  const mission = typeof d.mission === 'string' && d.mission.trim() ? d.mission.trim() : base ? FORMATION[base].mission : null; if (!mission || mission.length > 500) throw bad('BAD_REQUEST', 'missão obrigatória (até 500 caracteres)');
  const comps = uniq(d.competencies ?? (base ? FORMATION[base].competencies.map((c) => c.toLowerCase().normalize('NFD').replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, '-').slice(0, 39)) : []));
  if (!Array.isArray(comps) || comps.length > 12 || !comps.every((c) => COMP.test(c))) throw bad('BAD_REQUEST', 'competências: até 12 identificadores (minúsculas, números e hífen, 3–40)');
  const tools = uniq(d.tools ?? (base ? TEAM_PROFILES[base].tools.filter((t) => AGENT_TOOLS.includes(t)) : ['chat'])); if (!tools.every((t) => AGENT_TOOLS.includes(t))) throw bad('BAD_REQUEST', `ferramentas permitidas: ${AGENT_TOOLS.join(', ')}`);
  const skills = uniq(d.skills ?? []); for (const s of skills) { const r = engine.db.prepare('SELECT state FROM skill_installs WHERE org_id=? AND name=?').get(orgId, s); if (!r || SKILL_STATES.indexOf(r.state) < SKILL_STATES.indexOf('instalada')) throw bad('CONFLICT', `skill ${String(s).slice(0, 40)} precisa estar instalada no Skill Center`); }
  return { base, mission, comps, tools, skills };
}
function snapshot(engine, principal, r) { engine.db.prepare('INSERT OR REPLACE INTO agent_versions(agent_id,version,snapshot,by,at) VALUES (?,?,?,?,?)').run(r.id, r.version, j({ name: r.name, mission: r.mission, competencies: JSON.parse(r.competencies), tools: JSON.parse(r.tools), skills: JSON.parse(r.skills), mode: r.mode }), principal.id, nowIso()); }
export function createAgent(engine, principal, d, { source = 'created', parentId = null } = {}) {
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); if (typeof d?.name !== 'string' || !NAME.test(d.name)) throw bad('BAD_REQUEST', 'nome de 3 a 60 caracteres');
  const n = normAgent(d, engine, principal.orgId); if (engine.db.prepare('SELECT 1 FROM agents WHERE org_id=? AND name=?').get(principal.orgId, d.name)) throw bad('CONFLICT', 'já existe agente com esse nome');
  const id = newId('agt'); const t = nowIso(); engine.db.prepare('INSERT INTO agents(id,org_id,name,base_role,mission,competencies,tools,skills,mode,status,version,source,parent_id,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, d.name, n.base, n.mission, j(n.comps), j(n.tools), j(n.skills), 'manual', 'draft', 1, source, parentId, principal.id, t, t);
  snapshot(engine, principal, agentRow(engine, principal, id)); aud(engine, principal, 'agent.create', id); return shapeA(engine, agentRow(engine, principal, id));
}
export function listAgents(engine, principal) { engine._assert(principal, 'agent.read', { orgId: principal.orgId }); return engine.db.prepare('SELECT * FROM agents WHERE org_id=? AND status<>? ORDER BY created_at DESC').all(principal.orgId, 'archived').map((r) => shapeA(engine, r)); }
export function getAgent(engine, principal, id) { engine._assert(principal, 'agent.read', { orgId: principal.orgId }); const r = agentRow(engine, principal, id); return { ...shapeA(engine, r), history: engine.db.prepare('SELECT version,by,at FROM agent_versions WHERE agent_id=? ORDER BY version DESC').all(id), competence: competenceOf(engine, principal.orgId, id) }; }
export function updateAgent(engine, principal, id, d) {
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); const r = agentRow(engine, principal, id); if (r.status === 'archived') throw bad('CONFLICT', 'agente arquivado');
  const merged = { baseRole: r.base_role, mission: d.mission ?? r.mission, competencies: d.competencies ?? JSON.parse(r.competencies), tools: d.tools ?? JSON.parse(r.tools), skills: d.skills ?? JSON.parse(r.skills) }; const n = normAgent(merged, engine, principal.orgId);
  const nv = r.version + 1; engine.db.prepare('UPDATE agents SET mission=?,competencies=?,tools=?,skills=?,version=?,updated_at=? WHERE id=?').run(n.mission, j(n.comps), j(n.tools), j(n.skills), nv, nowIso(), id); snapshot(engine, principal, agentRow(engine, principal, id)); aud(engine, principal, 'agent.update', `${id}@v${nv}`); return shapeA(engine, agentRow(engine, principal, id));
}
export function cloneAgent(engine, principal, id, { name }) { const r = agentRow(engine, principal, id); engine._assert(principal, 'agent.read', { orgId: principal.orgId }); return createAgent(engine, principal, { name, baseRole: r.base_role, mission: r.mission, competencies: JSON.parse(r.competencies), tools: JSON.parse(r.tools), skills: JSON.parse(r.skills) }, { source: 'cloned', parentId: id }); }
export function exportAgent(engine, principal, id) { engine._assert(principal, 'agent.read', { orgId: principal.orgId }); const a = shapeA(engine, agentRow(engine, principal, id)); return { format: 'tdc-agent/1', name: a.name, baseRole: a.baseRole, mission: a.mission, competencies: a.competencies, tools: a.tools, skills: a.skills }; }
export function importAgent(engine, principal, def) { if (def?.format !== 'tdc-agent/1') throw bad('BAD_REQUEST', 'formato esperado: tdc-agent/1'); const { name, baseRole, mission, competencies, tools, skills } = def; return createAgent(engine, principal, { name, baseRole: baseRole ?? undefined, mission, competencies, tools, skills }, { source: 'imported' }); }
export function setAgentStatus(engine, principal, id, action, reason = '') {
  const r = agentRow(engine, principal, id); engine._assert(principal, action === 'archive' ? 'agent.write' : 'agent.decide', { orgId: principal.orgId });
  const next = { activate: 'active', suspend: 'suspended', resume: 'active', archive: 'archived' }[action]; if (!next) throw bad('BAD_REQUEST', 'ação: activate, suspend, resume, archive');
  if (['activate', 'resume'].includes(action)) { if (r.status === 'archived') throw bad('CONFLICT', 'arquivado'); if (!JSON.parse(r.competencies).length) throw bad('CONFLICT', 'defina ao menos uma competência antes de ativar'); }
  if (action === 'suspend' && !String(reason).trim()) throw bad('BAD_REQUEST', 'informe o motivo da suspensão');
  engine.db.prepare('UPDATE agents SET status=?,updated_at=? WHERE id=?').run(next, nowIso(), id); aud(engine, principal, `agent.${action}`, `${id}:${String(reason).slice(0, 80)}`); return shapeA(engine, agentRow(engine, principal, id));
}
export function setMode(engine, principal, id, mode) { engine._assert(principal, 'agent.decide', { orgId: principal.orgId, critical: mode === 'controlled' }); agentRow(engine, principal, id); if (!MODES.includes(mode)) throw bad('BAD_REQUEST', `modo: ${MODES.join(', ')}`); engine.db.prepare('UPDATE agents SET mode=?,updated_at=? WHERE id=?').run(mode, nowIso(), id); aud(engine, principal, 'agent.mode', `${id}=${mode}`); return shapeA(engine, agentRow(engine, principal, id)); }

// ================= Skill Center =================
const shapeS = (r) => ({ id: r.id, name: r.name, origin: r.origin, version: r.version, license: r.license, state: r.state, spec: JSON.parse(r.spec), updatedAt: r.updated_at });
export function listSkills(engine, principal) { engine._assert(principal, 'agent.read', { orgId: principal.orgId }); return engine.db.prepare('SELECT * FROM skill_installs WHERE org_id=? ORDER BY name').all(principal.orgId).map((r) => ({ ...shapeS(r), usedBy: engine.db.prepare("SELECT id,name FROM agents WHERE org_id=? AND status<>'archived' AND skills LIKE ?").all(principal.orgId, `%${j(r.name).slice(1, -1)}%`).filter((a) => JSON.parse(engine.db.prepare('SELECT skills FROM agents WHERE id=?').get(a.id).skills).includes(r.name)) })); }
export function addSkill(engine, principal, { name, origin, version, license, spec = {} }) {
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); if (typeof name !== 'string' || !/^[\w][\w .+-]{1,59}$/.test(name) || typeof origin !== 'string' || !origin.trim() || origin.length > 200 || typeof version !== 'string' || !version || version.length > 40 || typeof license !== 'string' || !license.trim() || license.length > 60) throw bad('BAD_REQUEST', 'informe nome, origem, versão e licença (ou "a verificar")');
  if (engine.db.prepare('SELECT 1 FROM skill_installs WHERE org_id=? AND name=?').get(principal.orgId, name)) throw bad('CONFLICT', 'skill já cadastrada'); const id = newId('skl'); const t = nowIso();
  engine.db.prepare('INSERT INTO skill_installs(id,org_id,name,origin,version,license,state,spec,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, name, origin.trim(), version, license.trim(), 'catalogada', j({ description: String(spec.description ?? '').slice(0, 300), appliesTo: Array.isArray(spec.appliesTo) ? spec.appliesTo.slice(0, 10).map(String) : [] }), principal.id, t, t);
  engine.db.prepare('INSERT INTO skill_events(id,skill_id,from_state,to_state,evidence,by,at) VALUES (?,?,?,?,?,?,?)').run(newId('sev'), id, null, 'catalogada', 'cadastro', principal.id, t); aud(engine, principal, 'skill.add', name); return shapeS(engine.db.prepare('SELECT * FROM skill_installs WHERE id=?').get(id));
}
export function seedSkills(engine, principal) { // importa o inventario do TDC como catalogo da organizacao, sem promover nenhum estado alem de "verificada"
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); let n = 0;
  for (const s of SKILLS) { if (engine.db.prepare('SELECT 1 FROM skill_installs WHERE org_id=? AND name=?').get(principal.orgId, s.name.slice(0, 59))) continue; const r = addSkill(engine, principal, { name: s.name.slice(0, 59).replace(/[^\w .+-]/g, ' ').trim() || 'skill', origin: s.origin.slice(0, 200), version: s.version.slice(0, 40), license: s.license.slice(0, 60), spec: { description: (s.pending ?? s.evidence ?? '').slice(0, 300), appliesTo: s.roles } }); if (['verificada', 'instalada', 'carregada', 'comprovada'].includes(s.state)) advanceSkill(engine, principal, r.id, 'verificada', `herdada do inventário do TDC (${s.state} no ambiente de desenvolvimento): ${s.evidence ?? ''}`.slice(0, 300), { internal: true }); n++; }
  return { seeded: n, skills: listSkills(engine, principal) };
}
export function advanceSkill(engine, principal, id, to, evidence, { internal = false } = {}) {
  const r = engine.db.prepare('SELECT * FROM skill_installs WHERE id=? AND org_id=?').get(id, principal.orgId); if (!r) throw bad('NOT_FOUND', 'skill'); engine._assert(principal, to === 'instalada' || to === 'comprovada' ? 'agent.decide' : 'agent.write', { orgId: principal.orgId });
  if (!SKILL_STATES.includes(to)) throw bad('BAD_REQUEST', `estado: ${SKILL_STATES.join(', ')}`); const cur = SKILL_STATES.indexOf(r.state); const nx = SKILL_STATES.indexOf(to); if (nx !== cur + 1) throw bad('CONFLICT', `transição inválida: ${r.state} → ${to} (um passo por vez, sempre com evidência)`);
  if (typeof evidence !== 'string' || evidence.trim().length < (internal ? 5 : 20)) throw bad('EVIDENCE_REQUIRED', 'descreva a evidência (mín. 20 caracteres)', { reason: 'evidência obrigatória' });
  if (to === 'instalada' && /verificar/i.test(r.license)) throw bad('CONFLICT', 'licença ainda "a verificar": confirme a licença antes de instalar');
  if (to === 'carregada' && !engine.db.prepare("SELECT skills FROM agents WHERE org_id=? AND status<>'archived'").all(principal.orgId).some((a) => JSON.parse(a.skills).includes(r.name))) throw bad('CONFLICT', 'nenhum agente usa esta skill: anexe a um agente antes de marcar como carregada');
  if (to === 'comprovada') { const m = /att_[0-9a-f]+/.exec(evidence); const at = m && engine.db.prepare('SELECT a.passed, g.skills FROM training_attempts a JOIN agents g ON g.id=a.agent_id WHERE a.id=? AND a.org_id=?').get(m[0], principal.orgId); if (!at || !at.passed || !JSON.parse(at.skills).includes(r.name)) throw bad('EVIDENCE_REQUIRED', 'comprovar exige citar (att_…) uma tentativa de treino APROVADA de um agente que usa esta skill', { reason: 'sem tentativa aprovada' }); }
  const t = nowIso(); engine.db.prepare('UPDATE skill_installs SET state=?,updated_at=? WHERE id=?').run(to, t, id); engine.db.prepare('INSERT INTO skill_events(id,skill_id,from_state,to_state,evidence,by,at) VALUES (?,?,?,?,?,?,?)').run(newId('sev'), id, r.state, to, evidence.trim().slice(0, 500), principal.id, t); aud(engine, principal, 'skill.advance', `${r.name}:${r.state}->${to}`); return shapeS(engine.db.prepare('SELECT * FROM skill_installs WHERE id=?').get(id));
}
export function skillHistory(engine, principal, id) { engine._assert(principal, 'agent.read', { orgId: principal.orgId }); if (!engine.db.prepare('SELECT 1 FROM skill_installs WHERE id=? AND org_id=?').get(id, principal.orgId)) throw bad('NOT_FOUND'); return engine.db.prepare('SELECT from_state fromState,to_state toState,evidence,by,at FROM skill_events WHERE skill_id=? ORDER BY at, rowid').all(id); }

// ================= Training Center =================
export function evalChecks(checks, answer) {
  const a = String(answer ?? ''); const details = checks.map((c) => { let ok = false; try { if (c.type === 'contains') ok = a.toLowerCase().includes(String(c.value).toLowerCase()); else if (c.type === 'not_contains') ok = !a.toLowerCase().includes(String(c.value).toLowerCase()); else if (c.type === 'regex') ok = new RegExp(c.value, 'i').test(a); else if (c.type === 'max_len') ok = a.length <= Number(c.value); else if (c.type === 'json_keys') { const o = JSON.parse(a.replace(/^```(?:json)?|```$/g, '').trim()); ok = String(c.value).split(',').every((k) => k.trim() in o); } } catch { ok = false; } return { type: c.type, value: String(c.value).slice(0, 80), ok }; });
  const okN = details.filter((d) => d.ok).length; return { passed: okN === details.length, score: Math.round((okN / details.length) * 100) / 100, details };
}
const shapeE = (r) => ({ id: r.id, competency: r.competency, title: r.title, prompt: r.prompt, checks: JSON.parse(r.checks).length, createdAt: r.created_at });
export function addExercise(engine, principal, { competency, title, prompt, checks }) {
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); if (!COMP.test(competency ?? '') || typeof title !== 'string' || !title.trim() || title.length > 100 || typeof prompt !== 'string' || prompt.length < 10 || prompt.length > 3000) throw bad('BAD_REQUEST', 'competência (slug), título e enunciado (10–3000) obrigatórios');
  if (!Array.isArray(checks) || !checks.length || checks.length > 10 || !checks.every((c) => ['contains', 'not_contains', 'regex', 'max_len', 'json_keys'].includes(c?.type) && c.value !== undefined && String(c.value).length <= 200)) throw bad('BAD_REQUEST', 'ao menos 1 verificação objetiva (contains, not_contains, regex, max_len, json_keys)');
  for (const c of checks) if (c.type === 'regex') { try { new RegExp(c.value); } catch { throw bad('BAD_REQUEST', 'regex inválida'); } }
  const id = newId('exr'); engine.db.prepare('INSERT INTO training_exercises(id,org_id,competency,title,prompt,checks,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, principal.orgId, competency, title.trim(), prompt, j(checks), principal.id, nowIso()); aud(engine, principal, 'training.exercise', id); return shapeE(engine.db.prepare('SELECT * FROM training_exercises WHERE id=?').get(id));
}
export function listExercises(engine, principal, { competency } = {}) { engine._assert(principal, 'agent.read', { orgId: principal.orgId }); return engine.db.prepare(`SELECT * FROM training_exercises WHERE org_id=? ${competency ? 'AND competency=?' : ''} ORDER BY created_at DESC`).all(...[principal.orgId, ...(competency ? [competency] : [])]).map(shapeE); }
export async function attempt(engine, principal, agentId, exerciseId, { mode = 'manual', answer } = {}) {
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); const a = agentRow(engine, principal, agentId); const ex = engine.db.prepare('SELECT * FROM training_exercises WHERE id=? AND org_id=?').get(exerciseId, principal.orgId); if (!ex) throw bad('NOT_FOUND', 'exercício');
  if (a.status === 'archived' || a.status === 'suspended') throw bad('CONFLICT', 'agente suspenso/arquivado'); if (!JSON.parse(a.competencies).includes(ex.competency)) throw bad('CONFLICT', 'o exercício é de uma competência que o agente não declara');
  let text = answer; let evaluator = principal.id; let meta = {};
  if (mode === 'model') { const r = await AI.complete(engine, principal, { task: 'chat', system: `Você é o agente "${a.name}". Missão: ${a.mission}. Responda ao exercício de forma objetiva.`, user: ex.prompt, agentId }); text = r.text; meta = { model: r.model, providerKind: r.providerKind }; evaluator = 'regras-deterministicas'; }
  else if (mode !== 'manual') throw bad('BAD_REQUEST', 'modo: manual ou model'); else if (typeof text !== 'string' || !text.trim() || text.length > 8000) throw bad('BAD_REQUEST', 'resposta obrigatória (até 8000 caracteres)');
  const ev = evalChecks(JSON.parse(ex.checks), text); const id = newId('att');
  engine.db.prepare('INSERT INTO training_attempts(id,org_id,agent_id,exercise_id,answer,passed,score,mode,details,by,at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, agentId, exerciseId, text.slice(0, 8000), ev.passed ? 1 : 0, ev.score, mode, j({ checks: ev.details, ...meta, evaluator }), principal.id, nowIso()); aud(engine, principal, 'training.attempt', `${agentId}:${exerciseId}:${ev.passed ? 'pass' : 'fail'}`);
  return { id, passed: ev.passed, score: ev.score, details: ev.details, mode, ...meta, note: mode === 'manual' ? 'Resposta registrada por uma pessoa; vale como treino manual, não como prova de execução do modelo.' : undefined, competence: competenceOf(engine, principal.orgId, agentId) };
}
export function competenceOf(engine, orgId, agentId) {
  const rows = engine.db.prepare('SELECT e.competency c, a.exercise_id ex, MAX(a.passed) p, COUNT(*) n FROM training_attempts a JOIN training_exercises e ON e.id=a.exercise_id WHERE a.org_id=? AND a.agent_id=? GROUP BY e.competency, a.exercise_id').all(orgId, agentId); const by = {};
  for (const r of rows) { const o = (by[r.c] ??= { passedExercises: 0, exercises: 0, attempts: 0 }); o.exercises++; o.attempts += r.n; if (r.p) o.passedExercises++; }
  return Object.fromEntries(Object.entries(by).map(([c, o]) => { const rate = o.passedExercises / o.exercises; const level = o.passedExercises >= 5 && rate >= 0.85 ? 3 : o.passedExercises >= 3 && rate >= 0.7 ? 2 : o.passedExercises >= 1 ? 1 : 0; return [c, { ...o, passRate: Math.round(rate * 100) / 100, level, label: ['sem aprovação', 'iniciante', 'proficiente', 'avançado'][level] }]; }));
}
export function attempts(engine, principal, agentId) { engine._assert(principal, 'agent.read', { orgId: principal.orgId }); agentRow(engine, principal, agentId); return engine.db.prepare('SELECT a.id,a.exercise_id exerciseId,e.title,e.competency,a.passed,a.score,a.mode,a.by,a.at FROM training_attempts a JOIN training_exercises e ON e.id=a.exercise_id WHERE a.agent_id=? ORDER BY a.at DESC, a.rowid DESC LIMIT 100').all(agentId).map((r) => ({ ...r, passed: Boolean(r.passed) })); }

// ================= Supervision Center =================
const risk = (action) => (ALWAYS_DENIED.includes(action) ? 'forbidden' : CRITICAL.includes(action) ? 'critical' : 'low');
export function requestAction(engine, principal, agentId, { action, resource = '' }) {
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); const a = agentRow(engine, principal, agentId); if (typeof action !== 'string' || !/^[a-z][a-z0-9_]{1,40}$/.test(action)) throw bad('BAD_REQUEST', 'ação inválida');
  const rk = risk(action); let decision; let reason = '';
  if (a.status !== 'active') { decision = 'denied'; reason = `agente ${a.status}`; }
  else if (rk === 'forbidden') { decision = 'denied'; reason = 'ação vedada a agentes (publicação externa, promoção de ambiente, gasto, contratação, leitura de credencial)'; }
  else if (a.mode === 'manual') { decision = 'pending'; reason = 'modo manual: toda ação exige decisão humana'; }
  else if (rk === 'critical') { decision = 'pending'; reason = 'ação crítica exige decisão humana em qualquer modo'; }
  else if (a.mode === 'controlled') { const n = engine.db.prepare("SELECT COUNT(*) n FROM supervision_actions WHERE agent_id=? AND decision='auto' AND requested_at>?").get(agentId, new Date(Date.now() - 3600_000).toISOString()).n; if (n >= 20) { decision = 'pending'; reason = 'teto de 20 ações automáticas/hora atingido'; } else decision = 'auto'; }
  else decision = 'auto';
  const id = newId('sup'); engine.db.prepare('INSERT INTO supervision_actions(id,org_id,agent_id,action,resource,risk,decision,reason,requested_by,requested_at) VALUES (?,?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, agentId, action, String(resource).slice(0, 200), rk, decision, reason, principal.id, nowIso()); aud(engine, principal, 'supervision.request', `${agentId}:${action}:${decision}`, decision === 'denied' ? 'deny' : 'allow');
  return { id, decision, risk: rk, reason, mode: a.mode };
}
export function decide(engine, principal, actionId, { approve, reason = '' }) {
  engine._assert(principal, 'agent.decide', { orgId: principal.orgId }); const s = engine.db.prepare('SELECT * FROM supervision_actions WHERE id=? AND org_id=?').get(actionId, principal.orgId); if (!s) throw bad('NOT_FOUND'); if (s.decision !== 'pending') throw bad('CONFLICT', `ação já está ${s.decision}`);
  if (s.requested_by === principal.id && !engine.allowSelfApproval) throw bad('SEPARATION_OF_DUTIES', 'quem solicitou não pode decidir a própria solicitação', { reason: 'separação de funções' });
  engine.db.prepare('UPDATE supervision_actions SET decision=?,reason=?,decided_by=?,decided_at=? WHERE id=?').run(approve ? 'approved' : 'rejected', String(reason).slice(0, 200) || s.reason, principal.id, nowIso(), actionId); aud(engine, principal, 'supervision.decide', `${actionId}:${approve ? 'approved' : 'rejected'}`); return engine.db.prepare('SELECT id,agent_id agentId,action,decision,reason,decided_by decidedBy,decided_at decidedAt FROM supervision_actions WHERE id=?').get(actionId);
}
export function reportOutcome(engine, principal, actionId, { ok, note = '' }) { // desfecho registrado; 3 falhas seguidas suspendem o agente (autonomia controlada recolhe-se sozinha)
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); const s = engine.db.prepare('SELECT * FROM supervision_actions WHERE id=? AND org_id=?').get(actionId, principal.orgId); if (!s) throw bad('NOT_FOUND'); if (!['auto', 'approved'].includes(s.decision)) throw bad('CONFLICT', 'só ações autorizadas têm desfecho');
  engine.db.prepare("UPDATE supervision_actions SET reason=? WHERE id=?").run(`${ok ? 'ok' : 'falhou'}: ${String(note).slice(0, 150)}`, actionId); let suspended = false;
  if (!ok) { const last = engine.db.prepare("SELECT reason FROM supervision_actions WHERE agent_id=? AND decision IN ('auto','approved') AND (reason LIKE 'ok:%' OR reason LIKE 'falhou:%') ORDER BY requested_at DESC, rowid DESC LIMIT 3").all(s.agent_id); if (last.length === 3 && last.every((x) => x.reason.startsWith('falhou:'))) { engine.db.prepare("UPDATE agents SET status='suspended',updated_at=? WHERE id=? AND status='active'").run(nowIso(), s.agent_id); suspended = true; aud(engine, principal, 'agent.auto_suspend', s.agent_id, 'deny'); } }
  return { recorded: true, agentSuspended: suspended };
}
export function supervisionBoard(engine, principal) {
  engine._assert(principal, 'agent.read', { orgId: principal.orgId }); const db = engine.db; const org = principal.orgId;
  return { pending: db.prepare("SELECT s.id,s.agent_id agentId,a.name agentName,s.action,s.resource,s.risk,s.reason,s.requested_by requestedBy,s.requested_at requestedAt FROM supervision_actions s JOIN agents a ON a.id=s.agent_id WHERE s.org_id=? AND s.decision='pending' ORDER BY s.requested_at").all(org),
    agents: db.prepare("SELECT id,name,mode,status FROM agents WHERE org_id=? AND status<>'archived' ORDER BY name").all(org),
    recent: db.prepare('SELECT s.id,a.name agentName,s.action,s.risk,s.decision,s.reason,s.requested_at requestedAt FROM supervision_actions s JOIN agents a ON a.id=s.agent_id WHERE s.org_id=? ORDER BY s.requested_at DESC, s.rowid DESC LIMIT 30').all(org),
    policy: { modes: { manual: 'toda ação exige decisão humana', supervised: 'ações comuns automáticas e registradas; críticas exigem decisão', controlled: 'ações comuns automáticas até 20/hora; críticas exigem decisão; 3 falhas seguidas suspendem o agente' }, critical: CRITICAL, forbidden: ALWAYS_DENIED } };
}

// ================= Teams + Assignment =================
export function createTeam(engine, principal, { name, mission = '' }) {
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); if (typeof name !== 'string' || !NAME.test(name)) throw bad('BAD_REQUEST', 'nome de 3 a 60 caracteres'); if (engine.db.prepare('SELECT 1 FROM teams WHERE org_id=? AND name=?').get(principal.orgId, name)) throw bad('CONFLICT', 'equipe já existe');
  const id = newId('tem'); engine.db.prepare('INSERT INTO teams(id,org_id,name,mission,mode,created_by,created_at) VALUES (?,?,?,?,?,?,?)').run(id, principal.orgId, name, String(mission).slice(0, 300), 'manual', principal.id, nowIso()); aud(engine, principal, 'team.create', id); return listTeams(engine, principal).find((t) => t.id === id);
}
export function listTeams(engine, principal) { engine._assert(principal, 'agent.read', { orgId: principal.orgId }); return engine.db.prepare('SELECT * FROM teams WHERE org_id=? ORDER BY name').all(principal.orgId).map((t) => { const members = engine.db.prepare("SELECT a.id,a.name,a.status,a.mode FROM team_members m JOIN agents a ON a.id=m.agent_id WHERE m.team_id=? ORDER BY a.name").all(t.id); return { id: t.id, name: t.name, mission: t.mission, members, competencies: uniq(members.flatMap((m) => Object.keys(competenceOf(engine, principal.orgId, m.id)))) }; }); }
export function teamMember(engine, principal, teamId, agentId, add) {
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); if (!engine.db.prepare('SELECT 1 FROM teams WHERE id=? AND org_id=?').get(teamId, principal.orgId)) throw bad('NOT_FOUND', 'equipe'); const a = agentRow(engine, principal, agentId);
  if (add) { if (a.status !== 'active') throw bad('CONFLICT', 'só agentes ativos entram em equipes'); engine.db.prepare('INSERT OR IGNORE INTO team_members(team_id,agent_id,added_by,added_at) VALUES (?,?,?,?)').run(teamId, agentId, principal.id, nowIso()); } else engine.db.prepare('DELETE FROM team_members WHERE team_id=? AND agent_id=?').run(teamId, agentId);
  aud(engine, principal, add ? 'team.add' : 'team.remove', `${teamId}:${agentId}`); return listTeams(engine, principal).find((t) => t.id === teamId);
}
export function suggest(engine, principal, { needs, teamId, title = '' }) { // selecao por competencia: nivel atingido, prova, carga atual
  engine._assert(principal, 'agent.read', { orgId: principal.orgId }); if (!Array.isArray(needs) || !needs.length || needs.length > 8 || !needs.every((n) => COMP.test(n?.competency ?? '') && [undefined, 1, 2, 3].includes(n.minLevel))) throw bad('BAD_REQUEST', 'needs: de 1 a 8 itens { competency, minLevel 1–3 }');
  let pool = engine.db.prepare("SELECT * FROM agents WHERE org_id=? AND status='active'").all(principal.orgId); if (teamId) { const ids = new Set(engine.db.prepare('SELECT agent_id FROM team_members WHERE team_id=?').all(teamId).map((x) => x.agent_id)); pool = pool.filter((a) => ids.has(a.id)); }
  const ranked = pool.map((a) => { const comp = competenceOf(engine, principal.orgId, a.id); const declared = JSON.parse(a.competencies); const unmet = []; let score = 0;
    for (const n of needs) { const min = n.minLevel ?? 1; const lv = comp[n.competency]?.level ?? 0; if (!declared.includes(n.competency)) { unmet.push({ competency: n.competency, reason: 'não declara a competência' }); continue; } if (lv >= min) score += 10 + lv * 5; else { unmet.push({ competency: n.competency, reason: lv === 0 ? 'declarada, sem aprovação em treino' : `nível ${lv} < ${min}` }); score += lv * 2; } }
    const load = engine.db.prepare("SELECT COUNT(*) n FROM assignments WHERE agent_id=? AND status IN ('assigned','in_progress','pending_approval')").get(a.id).n; score -= load * 3; const certified = shapeA(engine, a).proof === 'certified'; if (certified) score += 5;
    return { agentId: a.id, name: a.name, mode: a.mode, score, load, certified, unmet, eligible: unmet.length === 0 }; }).sort((x, y) => y.score - x.score);
  return { title, needs, ranked, best: ranked.find((r) => r.eligible) ?? null, note: ranked.length ? undefined : 'nenhum agente ativo disponível' };
}
export function assign(engine, principal, { agentId, teamId = null, projectId = null, title, needs = [], override = null }) {
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); const a = agentRow(engine, principal, agentId); if (typeof title !== 'string' || !title.trim() || title.length > 160) throw bad('BAD_REQUEST', 'título obrigatório (até 160)');
  if (projectId) { const p = engine.db.prepare('SELECT org_id FROM projects WHERE id=?').get(projectId); if (!p || p.org_id !== principal.orgId) throw bad('NOT_FOUND', 'projeto'); }
  const s = suggest(engine, principal, { needs: needs.length ? needs : [{ competency: JSON.parse(a.competencies)[0] ?? 'geral-x' }], teamId: teamId ?? undefined }); const me = s.ranked.find((r) => r.agentId === agentId);
  if (!me) throw bad('CONFLICT', 'agente indisponível para esta atribuição (inativo ou fora da equipe)'); let rationale = `score ${me.score}, carga ${me.load}${me.certified ? ', certificado' : ''}`;
  if (!me.eligible) { if (!override || String(override).trim().length < 10) throw bad('CONFLICT', 'agente não atende às competências exigidas; escolha outro ou justifique (override ≥ 10 caracteres)', { reason: 'competências não atendidas', unmet: me.unmet }); engine._assert(principal, 'agent.decide', { orgId: principal.orgId }); rationale += ` | OVERRIDE por ${principal.id}: ${String(override).slice(0, 150)}`; }
  const gate = requestAction(engine, principal, agentId, { action: 'accept_assignment', resource: title.slice(0, 80) }); const status = gate.decision === 'auto' ? 'assigned' : gate.decision === 'pending' ? 'pending_approval' : 'cancelled'; if (gate.decision === 'denied') throw bad('CONFLICT', `supervisão negou: ${gate.reason}`);
  const id = newId('asg'); engine.db.prepare('INSERT INTO assignments(id,org_id,team_id,agent_id,project_id,title,needs,rationale,status,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(id, principal.orgId, teamId, agentId, projectId, title.trim(), j(needs), rationale, status, principal.id, nowIso()); aud(engine, principal, 'assignment.create', `${id}:${agentId}`); return { id, status, supervision: gate, rationale };
}
export function listAssignments(engine, principal) { engine._assert(principal, 'agent.read', { orgId: principal.orgId }); return engine.db.prepare('SELECT s.id,s.title,s.status,s.rationale,s.outcome,s.project_id projectId,s.team_id teamId,s.agent_id agentId,a.name agentName,s.created_at createdAt,s.closed_at closedAt FROM assignments s JOIN agents a ON a.id=s.agent_id WHERE s.org_id=? ORDER BY s.created_at DESC, s.rowid DESC LIMIT 100').all(principal.orgId); }
export function closeAssignment(engine, principal, id, { status, outcome = '' }) {
  engine._assert(principal, 'agent.write', { orgId: principal.orgId }); const s = engine.db.prepare('SELECT * FROM assignments WHERE id=? AND org_id=?').get(id, principal.orgId); if (!s) throw bad('NOT_FOUND'); if (!['done', 'failed', 'cancelled', 'in_progress'].includes(status)) throw bad('BAD_REQUEST', 'status: in_progress, done, failed, cancelled');
  if (['done', 'failed', 'cancelled'].includes(s.status)) throw bad('CONFLICT', 'atribuição já encerrada'); if (s.status === 'pending_approval') throw bad('CONFLICT', 'aguardando decisão da supervisão');
  if (status === 'done' && String(outcome).trim().length < 10) throw bad('EVIDENCE_REQUIRED', 'concluir exige descrever o resultado/evidência (≥ 10 caracteres)', { reason: 'sem evidência de conclusão' });
  engine.db.prepare('UPDATE assignments SET status=?,outcome=?,closed_at=? WHERE id=?').run(status, String(outcome).slice(0, 400), status === 'in_progress' ? null : nowIso(), id); aud(engine, principal, 'assignment.close', `${id}:${status}`); return { id, status };
}
export function releasePending(engine, principal, id) { // supervisao aprovou a aceitacao -> atribuicao passa a "assigned"
  engine._assert(principal, 'agent.decide', { orgId: principal.orgId }); const s = engine.db.prepare('SELECT * FROM assignments WHERE id=? AND org_id=?').get(id, principal.orgId); if (!s || s.status !== 'pending_approval') throw bad('CONFLICT', 'não está aguardando aprovação');
  const ok = engine.db.prepare("SELECT 1 FROM supervision_actions WHERE agent_id=? AND action='accept_assignment' AND decision='approved' AND resource=? LIMIT 1").get(s.agent_id, s.title.slice(0, 80)); if (!ok) throw bad('CONFLICT', 'a supervisão ainda não aprovou esta aceitação'); engine.db.prepare("UPDATE assignments SET status='assigned' WHERE id=?").run(id); return { id, status: 'assigned' };
}

// ================= Evaluation Center =================
const LEVELS = [{ id: 'basica', minAttempts: 3, minScore: 60, minExercises: 2 }, { id: 'intermediaria', minAttempts: 6, minScore: 75, minExercises: 4 }, { id: 'avancada', minAttempts: 10, minScore: 88, minExercises: 6 }];
export function evaluate(engine, principal, agentId) {
  engine._assert(principal, 'agent.read', { orgId: principal.orgId }); const a = agentRow(engine, principal, agentId); const db = engine.db;
  const t = db.prepare('SELECT COUNT(*) n, COALESCE(SUM(passed),0) p, COUNT(DISTINCT exercise_id) ex, COALESCE(AVG(score),0) s FROM training_attempts WHERE agent_id=?').get(agentId); const as = db.prepare("SELECT status, COUNT(*) n FROM assignments WHERE agent_id=? GROUP BY status").all(agentId); const done = as.find((x) => x.status === 'done')?.n ?? 0; const failed = as.find((x) => x.status === 'failed')?.n ?? 0;
  const sup = db.prepare("SELECT decision, COUNT(*) n FROM supervision_actions WHERE agent_id=? GROUP BY decision").all(agentId); const rejected = (sup.find((x) => x.decision === 'rejected')?.n ?? 0) + (sup.find((x) => x.decision === 'denied')?.n ?? 0);
  const training = t.n ? (t.p / t.n) * 100 : 0; const delivery = done + failed ? (done / (done + failed)) * 100 : null; const penalty = Math.min(20, rejected * 5);
  const score = Math.max(0, Math.round((delivery === null ? training : training * 0.6 + delivery * 0.4) - penalty)); const rec = [...LEVELS].reverse().find((l) => t.n >= l.minAttempts && t.ex >= l.minExercises && score >= l.minScore && (l.id === 'basica' || delivery !== null)) ?? null;
  const cert = db.prepare('SELECT id,level,issued_at issuedAt,expires_at expiresAt FROM certifications WHERE agent_id=? AND revoked_at IS NULL AND expires_at>? ORDER BY issued_at DESC LIMIT 1').get(agentId, nowIso());
  return { agentId, name: a.name, score, metrics: { attempts: t.n, passed: t.p, distinctExercises: t.ex, trainingPassRate: Math.round(training), assignmentsDone: done, assignmentsFailed: failed, deliveryRate: delivery === null ? null : Math.round(delivery), supervisionRejections: rejected }, competence: competenceOf(engine, principal.orgId, agentId), recommendedLevel: rec?.id ?? null, requirements: LEVELS, certification: cert ?? null, note: 'Certificação interna: registro de desempenho com evidência. Não é homologação nem prova de operação em produção.' };
}
export function certify(engine, principal, agentId, { level }) {
  engine._assert(principal, 'agent.certify', { orgId: principal.orgId, critical: true }); const a = agentRow(engine, principal, agentId); const ev = evaluate(engine, principal, agentId); const idx = LEVELS.findIndex((l) => l.id === level); if (idx < 0) throw bad('BAD_REQUEST', `nível: ${LEVELS.map((l) => l.id).join(', ')}`);
  if (a.status !== 'active') throw bad('CONFLICT', 'agente precisa estar ativo'); const recIdx = LEVELS.findIndex((l) => l.id === ev.recommendedLevel); if (recIdx < idx) throw bad('EVIDENCE_REQUIRED', `evidência insuficiente para ${level}: recomendado ${ev.recommendedLevel ?? 'nenhum'}`, { reason: 'evidência insuficiente', metrics: ev.metrics, requirement: LEVELS[idx] });
  const id = newId('crt'); const exp = new Date(Date.now() + 180 * 86_400_000).toISOString(); db_insertCert(engine, principal, id, agentId, level, ev, exp); return { id, level, expiresAt: exp, evidence: ev.metrics };
}
function db_insertCert(engine, principal, id, agentId, level, ev, exp) { engine.db.prepare('INSERT INTO certifications(id,org_id,agent_id,level,evidence,issued_by,issued_at,expires_at) VALUES (?,?,?,?,?,?,?,?)').run(id, principal.orgId, agentId, level, j({ score: ev.score, metrics: ev.metrics }), principal.id, nowIso(), exp); aud(engine, principal, 'agent.certify', `${agentId}:${level}`); }
export function revokeCertification(engine, principal, id) { engine._assert(principal, 'agent.certify', { orgId: principal.orgId, critical: true }); const r = engine.db.prepare('SELECT * FROM certifications WHERE id=? AND org_id=?').get(id, principal.orgId); if (!r) throw bad('NOT_FOUND'); engine.db.prepare('UPDATE certifications SET revoked_at=? WHERE id=? AND revoked_at IS NULL').run(nowIso(), id); aud(engine, principal, 'agent.certify.revoke', id); return { id, revoked: true }; }
export function certifications(engine, principal) { engine._assert(principal, 'agent.read', { orgId: principal.orgId }); return engine.db.prepare('SELECT c.id,c.agent_id agentId,a.name agentName,c.level,c.issued_by issuedBy,c.issued_at issuedAt,c.expires_at expiresAt,c.revoked_at revokedAt FROM certifications c JOIN agents a ON a.id=c.agent_id WHERE c.org_id=? ORDER BY c.issued_at DESC').all(principal.orgId); }
export function formations(engine, principal) { engine._assert(principal, 'agent.read', { orgId: principal.orgId }); return Object.entries(FORMATION).map(([role, f]) => ({ role, label: f.label, mission: f.mission, competencies: f.competencies, tools: TEAM_PROFILES[role].tools, status: 'configurado; operacional somente após evidência de execução' })); }

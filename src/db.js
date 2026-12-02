import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';

export const nowIso = () => new Date().toISOString();
export const newId = (prefix) => `${prefix}_${crypto.randomBytes(6).toString('hex')}`;
export const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions(
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT NOT NULL, title TEXT NOT NULL,
  briefing TEXT NOT NULL, target_env TEXT NOT NULL, scenario TEXT NOT NULL DEFAULT '{}',
  created_by TEXT NOT NULL, idem_key TEXT NOT NULL, created_at TEXT NOT NULL,
  provider_name TEXT NOT NULL, provider_kind TEXT NOT NULL,
  UNIQUE(org_id, idem_key));

CREATE TABLE IF NOT EXISTS state_items(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id),
  kind TEXT NOT NULL CHECK(kind IN ('fact','requirement','constraint','decision','pending','criterion')),
  text TEXT NOT NULL, status TEXT NOT NULL, source TEXT NOT NULL, ref TEXT,
  created_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT,
  UNIQUE(session_id, kind, text));

CREATE TABLE IF NOT EXISTS tasks(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), key TEXT NOT NULL,
  seq INTEGER NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('agent','gate','system')),
  owner TEXT NOT NULL, status TEXT NOT NULL,
  attempt INTEGER NOT NULL DEFAULT 0, max_attempts INTEGER NOT NULL,
  error_code TEXT, error_public TEXT, incident_id TEXT,
  lease_until INTEGER, cancel_requested INTEGER NOT NULL DEFAULT 0,
  produced_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
  UNIQUE(session_id, key));

CREATE TABLE IF NOT EXISTS task_deps(
  task_id TEXT NOT NULL REFERENCES tasks(id), dep_id TEXT NOT NULL REFERENCES tasks(id),
  PRIMARY KEY(task_id, dep_id));

CREATE TABLE IF NOT EXISTS transitions(
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, from_status TEXT, to_status TEXT NOT NULL,
  at TEXT NOT NULL, actor TEXT NOT NULL, attempt INTEGER NOT NULL, note TEXT);

CREATE TABLE IF NOT EXISTS artifacts(
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL, session_id TEXT NOT NULL, kind TEXT NOT NULL,
  name TEXT NOT NULL, sha256 TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL,
  UNIQUE(task_id, kind, name, sha256));

CREATE TABLE IF NOT EXISTS approvals(
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, decision TEXT NOT NULL,
  actor TEXT NOT NULL, synthetic INTEGER NOT NULL, at TEXT NOT NULL, note TEXT);

-- Log OPERACIONAL: sem conteudo privado (somente ids e codigos).
CREATE TABLE IF NOT EXISTS ops_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, correlation_id TEXT, event TEXT NOT NULL,
  org_id TEXT, session_id TEXT, task_id TEXT, code TEXT);

-- Diagnostico interno: acessivel so por incident_id e por papel owner.
CREATE TABLE IF NOT EXISTS restricted_log(
  id INTEGER PRIMARY KEY AUTOINCREMENT, incident_id TEXT NOT NULL, at TEXT NOT NULL, detail TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS provider_calls(
  id INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL, attempt INTEGER NOT NULL,
  provider TEXT NOT NULL, provider_kind TEXT NOT NULL, model_version TEXT NOT NULL,
  prompt_version TEXT NOT NULL, tokens_in INTEGER NOT NULL, tokens_out INTEGER NOT NULL,
  outcome TEXT NOT NULL, error_code TEXT, at TEXT NOT NULL);

-- Grant de piloto: unico meio de os perfis CANDIDATOS rodarem; escopo org+projetos; so dados sinteticos.
CREATE TABLE IF NOT EXISTS pilot_grants(
  org_id TEXT PRIMARY KEY, projects TEXT NOT NULL, granted_by TEXT NOT NULL, at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS deliveries(
  delivery_key TEXT PRIMARY KEY, session_id TEXT NOT NULL, task_id TEXT NOT NULL,
  manifest_sha256 TEXT NOT NULL, created_at TEXT NOT NULL);
`;

export function openDb(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

export function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (e) {
    try { db.exec('ROLLBACK'); } catch { /* ja revertido */ }
    throw e;
  }
}

// Tabelas do Bloco 3 (Architecture Center, centrais de marketing, Integration Center, custodia, infraestrutura, seguranca, estudios).
// Registro generico versionado (rec) para entidades de dominio com maquina de estados propria; tabelas proprias onde ha consulta/agregacao.
export const SCHEMA3 = `
CREATE TABLE IF NOT EXISTS rec(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', ver INTEGER NOT NULL DEFAULT 1, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(org_id, kind, key));
CREATE INDEX IF NOT EXISTS rec_kind ON rec(org_id, kind, status);
CREATE TABLE IF NOT EXISTS rec_ver(rec_id TEXT NOT NULL, ver INTEGER NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', PRIMARY KEY(rec_id, ver));
CREATE TABLE IF NOT EXISTS arch_entities(entity_id TEXT PRIMARY KEY, org_id TEXT NOT NULL, type TEXT NOT NULL, layer TEXT NOT NULL, canonical_ref TEXT NOT NULL, name TEXT NOT NULL, owner TEXT, status TEXT NOT NULL DEFAULT 'active', classification TEXT NOT NULL DEFAULT 'interno', version TEXT, source_ref TEXT NOT NULL, evidence_ref TEXT, confidence TEXT NOT NULL DEFAULT 'alta', attributes TEXT NOT NULL DEFAULT '{}', project_id TEXT, env TEXT, discovered_at TEXT NOT NULL, UNIQUE(org_id, layer, canonical_ref));
CREATE INDEX IF NOT EXISTS arch_ent_type ON arch_entities(org_id, type, layer);
CREATE TABLE IF NOT EXISTS arch_edges(edge_id TEXT PRIMARY KEY, org_id TEXT NOT NULL, from_id TEXT NOT NULL, to_id TEXT NOT NULL, relation TEXT NOT NULL, direction TEXT NOT NULL DEFAULT 'forward', contract_ref TEXT, version TEXT, environment TEXT, layer TEXT NOT NULL, evidence_ref TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, UNIQUE(org_id, from_id, to_id, relation, layer));
CREATE INDEX IF NOT EXISTS arch_edge_from ON arch_edges(org_id, from_id);
CREATE INDEX IF NOT EXISTS arch_edge_to ON arch_edges(org_id, to_id);
CREATE TABLE IF NOT EXISTS arch_snapshots(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, scope TEXT NOT NULL, version INTEGER NOT NULL, graph_hash TEXT NOT NULL, source_versions TEXT NOT NULL, entities TEXT NOT NULL, edges TEXT NOT NULL, approval TEXT, evidence TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(org_id, scope, version));
CREATE TABLE IF NOT EXISTS arch_time(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, correlation_id TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, actor TEXT NOT NULL, started_at TEXT NOT NULL, ended_at TEXT, tz TEXT NOT NULL DEFAULT 'UTC', source TEXT NOT NULL DEFAULT 'manual', UNIQUE(org_id, correlation_id));
CREATE TABLE IF NOT EXISTS mkt_obs(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, dataset_id TEXT NOT NULL, row_key TEXT NOT NULL, day TEXT NOT NULL, brand TEXT NOT NULL DEFAULT '', channel TEXT NOT NULL DEFAULT '', campaign TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'BRL', impressions REAL, clicks REAL, spend REAL, conversions REAL, revenue REAL, sessions REAL, UNIQUE(org_id, dataset_id, row_key));
CREATE TABLE IF NOT EXISTS gw_keys(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, api_id TEXT NOT NULL, consumer TEXT NOT NULL, env TEXT NOT NULL, scopes TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT, revoked_at TEXT, last_used_at TEXT, uses INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS gw_calls(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, api_id TEXT NOT NULL, key_id TEXT, route TEXT NOT NULL, status INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '', ms INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, at_ms INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS gw_calls_k ON gw_calls(key_id, at_ms);
CREATE TABLE IF NOT EXISTS metrics(id INTEGER PRIMARY KEY AUTOINCREMENT, org_id TEXT, name TEXT NOT NULL, value REAL NOT NULL, labels TEXT NOT NULL DEFAULT '{}', at_ms INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS metrics_n ON metrics(name, at_ms);
CREATE TABLE IF NOT EXISTS ev_events(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, topic TEXT NOT NULL, payload TEXT NOT NULL, idem_key TEXT, depth INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'api', at_ms INTEGER NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS ev_idem ON ev_events(org_id, idem_key) WHERE idem_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS ev_topic ON ev_events(org_id, topic, at_ms);
CREATE TABLE IF NOT EXISTS ev_deliveries(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, event_id TEXT NOT NULL, sub_key TEXT NOT NULL, status TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, next_at_ms INTEGER NOT NULL, last_error TEXT, updated_ms INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS ev_del_s ON ev_deliveries(org_id, status, next_at_ms);
`;

export const SCHEMA4 = `
CREATE TABLE IF NOT EXISTS org_profile(org_id TEXT PRIMARY KEY, kind TEXT NOT NULL DEFAULT 'merchant' CHECK(kind IN ('merchant','operator')), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','suspended')), strict INTEGER NOT NULL DEFAULT 0, store_limit INTEGER NOT NULL DEFAULT 10, reason TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS store_state(store_id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('active','blocked')), reason TEXT NOT NULL DEFAULT '', by TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS store_members(store_id TEXT NOT NULL, user_id TEXT NOT NULL, profile TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('active','suspended','revoked')), added_by TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(store_id, user_id));
CREATE INDEX IF NOT EXISTS store_members_u ON store_members(user_id);
CREATE TABLE IF NOT EXISTS store_profiles(org_id TEXT NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, permissions TEXT NOT NULL, PRIMARY KEY(org_id, id));
CREATE TABLE IF NOT EXISTS staff_invites(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, store_ids TEXT NOT NULL, profile TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', token_hash TEXT NOT NULL UNIQUE, status TEXT NOT NULL CHECK(status IN ('pending','accepted','revoked')), expires_ms INTEGER NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, accepted_by TEXT, accepted_ms INTEGER);
CREATE TABLE IF NOT EXISTS store_settings(store_id TEXT PRIMARY KEY, data TEXT NOT NULL, version INTEGER NOT NULL, updated_at TEXT NOT NULL, updated_by TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS store_onboarding(store_id TEXT PRIMARY KEY, data TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('in_progress','provisioned')), updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_lifecycle(order_id TEXT PRIMARY KEY, store_id TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('payment_review','picking','invoiced','shipped','delivered')), updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS order_timeline(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, order_id TEXT NOT NULL, at TEXT NOT NULL, actor TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('manual','gateway','tracking','note','system')), from_state TEXT NOT NULL, to_state TEXT NOT NULL, note TEXT NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS order_timeline_o ON order_timeline(order_id);
CREATE TABLE IF NOT EXISTS order_tracking(id INTEGER PRIMARY KEY AUTOINCREMENT, order_id TEXT NOT NULL, store_id TEXT NOT NULL, code TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', carrier TEXT NOT NULL DEFAULT '', at TEXT NOT NULL, actor TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ct_sessions(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT NOT NULL, branch TEXT NOT NULL, status TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, last_at TEXT NOT NULL, closed_at TEXT);
CREATE TABLE IF NOT EXISTS ct_cmds(id TEXT PRIMARY KEY, session_id TEXT NOT NULL, org_id TEXT NOT NULL, seq INTEGER NOT NULL, command TEXT NOT NULL, status TEXT NOT NULL, exit_code INTEGER, pid INTEGER, queued_at TEXT NOT NULL, started_at TEXT, ended_at TEXT, created_by TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ct_cmds_s ON ct_cmds(session_id, seq);
CREATE TABLE IF NOT EXISTS ct_chunks(id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, cmd_id TEXT NOT NULL, stream TEXT NOT NULL, text TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ct_chunks_s ON ct_chunks(session_id, id);
`;

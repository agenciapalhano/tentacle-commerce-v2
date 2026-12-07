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

-- ===== Identidade, sessoes, auditoria, contencao, orcamento (hardening) =====
CREATE TABLE IF NOT EXISTS users(
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('human','service')),
  roles TEXT NOT NULL, projects TEXT NOT NULL, pw_hash TEXT NOT NULL, totp_secret TEXT,
  totp_last INTEGER NOT NULL DEFAULT 0, disabled INTEGER NOT NULL DEFAULT 0,
  synthetic INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);

-- id = sha256 do token (o token em claro nunca e gravado)
CREATE TABLE IF NOT EXISTS auth_sessions(
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL, expires_at INTEGER NOT NULL, idle_ttl INTEGER NOT NULL,
  mfa_at INTEGER, revoked_at INTEGER, revoked_by TEXT);

CREATE TABLE IF NOT EXISTS audit_events(
  id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, at_ms INTEGER NOT NULL, correlation_id TEXT,
  actor TEXT NOT NULL, org_id TEXT, action TEXT NOT NULL, resource TEXT,
  decision TEXT NOT NULL CHECK(decision IN ('allow','deny','info')), reason TEXT);

CREATE TABLE IF NOT EXISTS suspensions(
  id INTEGER PRIMARY KEY AUTOINCREMENT, scope TEXT NOT NULL CHECK(scope IN ('agent','org','session')),
  target TEXT NOT NULL, org_id TEXT NOT NULL, by TEXT NOT NULL, at_ms INTEGER NOT NULL,
  lifted_at_ms INTEGER, lifted_by TEXT);

CREATE TABLE IF NOT EXISTS budgets(
  org_id TEXT NOT NULL, project_id TEXT NOT NULL, token_ceiling INTEGER NOT NULL, PRIMARY KEY(org_id, project_id));

-- Reserva/contabilizacao IDEMPOTENTE: a chave identifica a chamada (tarefa:tentativa:sequencia).
CREATE TABLE IF NOT EXISTS usage_ledger(
  key TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT NOT NULL, session_id TEXT NOT NULL, task_id TEXT NOT NULL,
  reserved INTEGER NOT NULL, confirmed INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN ('reserved','confirmed','estimated','released')), at_ms INTEGER NOT NULL);

CREATE TABLE IF NOT EXISTS links(
  id TEXT PRIMARY KEY, artifact_id TEXT NOT NULL, user_id TEXT NOT NULL, auth_session TEXT NOT NULL,
  issued_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, revoked_at INTEGER);

CREATE TABLE IF NOT EXISTS attachments(
  id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES sessions(id), name TEXT NOT NULL, mime TEXT NOT NULL,
  size INTEGER NOT NULL, sha256 TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT NOT NULL);

CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);

-- Project Registry (TDC-CAP-01-05): projetos, modulos, ferramentas, plugins, integracoes e tecnologias proprias sao tipos DISTINTOS.
CREATE TABLE IF NOT EXISTS projects(
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK(kind IN ('project','module','tool','plugin','integration','own_technology')),
  origin TEXT NOT NULL DEFAULT 'criado no TDC', synthetic INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(org_id, name));
-- Ambientes INDEPENDENTES: uma linha por (projeto, ambiente).
CREATE TABLE IF NOT EXISTS placements(
  project_id TEXT NOT NULL REFERENCES projects(id), environment TEXT NOT NULL CHECK(environment IN ('sandbox','testing','staging')),
  version TEXT NOT NULL, promoted_by TEXT NOT NULL, promoted_at TEXT NOT NULL, operation_id TEXT NOT NULL,
  PRIMARY KEY(project_id, environment));
CREATE TABLE IF NOT EXISTS promotions(
  id INTEGER PRIMARY KEY AUTOINCREMENT, operation_id TEXT NOT NULL, org_id TEXT NOT NULL, project_id TEXT NOT NULL,
  environment TEXT NOT NULL, version TEXT NOT NULL, actor TEXT NOT NULL, at TEXT NOT NULL, result TEXT NOT NULL,
  UNIQUE(org_id, operation_id));

-- Memoria de trabalho PERSISTENTE, isolada por organizacao + projeto + papel (nao vaza entre projetos).
CREATE TABLE IF NOT EXISTS memory(
  id INTEGER PRIMARY KEY AUTOINCREMENT, org_id TEXT NOT NULL, project_id TEXT NOT NULL, role TEXT NOT NULL,
  kind TEXT NOT NULL, content TEXT NOT NULL, task_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS memory_task ON memory(task_id, kind);

-- Organization Registry (01-04), Credential Engine (04-05), Repository Center (06-02), Integration Center (04-01).
CREATE TABLE IF NOT EXISTS orgs(id TEXT PRIMARY KEY, name TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
-- O valor do segredo existe SOMENTE cifrado (AES-256-GCM); nenhuma rota devolve o valor.
CREATE TABLE IF NOT EXISTS credentials(
  id INTEGER PRIMARY KEY AUTOINCREMENT, org_id TEXT NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL,
  iv TEXT NOT NULL, tag TEXT NOT NULL, ct TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, revoked_at TEXT,
  UNIQUE(org_id, name, version));
CREATE TABLE IF NOT EXISTS repositories(
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT, name TEXT NOT NULL, url TEXT NOT NULL,
  visibility TEXT NOT NULL CHECK(visibility IN ('private')), created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(org_id, url));
CREATE TABLE IF NOT EXISTS integrations(
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL, scopes TEXT NOT NULL, credential_name TEXT,
  status TEXT NOT NULL CHECK(status IN ('pending','active','disabled')), created_by TEXT NOT NULL, created_at TEXT NOT NULL, changed_at TEXT NOT NULL,
  UNIQUE(org_id, name));

-- Testing Center (07-07): casos por projeto e execucoes APPEND-ONLY por ambiente/versao (historico nunca sobrescrito).
CREATE TABLE IF NOT EXISTS test_cases(
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id), key TEXT NOT NULL, title TEXT NOT NULL,
  area TEXT NOT NULL, action TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(project_id, key));
CREATE TABLE IF NOT EXISTS test_runs(
  id INTEGER PRIMARY KEY AUTOINCREMENT, org_id TEXT NOT NULL, case_id TEXT NOT NULL REFERENCES test_cases(id), environment TEXT NOT NULL CHECK(environment IN ('sandbox','testing','staging')),
  version TEXT NOT NULL, result TEXT NOT NULL CHECK(result IN ('pass','fail','blocked')), executor TEXT NOT NULL, executor_kind TEXT NOT NULL CHECK(executor_kind IN ('human','automated')),
  evidence TEXT NOT NULL, operation_id TEXT NOT NULL, at TEXT NOT NULL, UNIQUE(org_id, operation_id));

-- Runtime (07-05 Sandbox, 07-06 Staging): releases imutaveis por (projeto, versao) e instancia em execucao por (projeto, ambiente).
CREATE TABLE IF NOT EXISTS releases(
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT NOT NULL REFERENCES projects(id), version TEXT NOT NULL, entry TEXT NOT NULL,
  sha256 TEXT NOT NULL, files INTEGER NOT NULL, bytes INTEGER NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(project_id, version));
CREATE TABLE IF NOT EXISTS runtimes(
  project_id TEXT NOT NULL REFERENCES projects(id), environment TEXT NOT NULL CHECK(environment IN ('sandbox','testing','staging')),
  version TEXT, status TEXT NOT NULL CHECK(status IN ('stopped','running','failed')), port INTEGER, pid INTEGER, started_at TEXT, stopped_at TEXT, last_error TEXT,
  PRIMARY KEY(project_id, environment));

-- Commerce Studio (09-02): lojas, catalogo, estoque, pedidos, eventos de pagamento idempotentes e temas versionados.
CREATE TABLE IF NOT EXISTS stores(
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment IN ('sandbox','testing','staging')),
  currency TEXT NOT NULL DEFAULT 'BRL', created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(org_id, name));
CREATE TABLE IF NOT EXISTS products(
  id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id), sku TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  seo_title TEXT NOT NULL DEFAULT '', category TEXT NOT NULL DEFAULT '', price_cents INTEGER NOT NULL CHECK(price_cents >= 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active')), ai_draft TEXT, updated_at TEXT NOT NULL, UNIQUE(store_id, sku));
CREATE TABLE IF NOT EXISTS variants(
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id TEXT NOT NULL REFERENCES products(id), store_id TEXT NOT NULL, sku TEXT NOT NULL, option TEXT NOT NULL DEFAULT '',
  price_cents INTEGER NOT NULL CHECK(price_cents >= 0), stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0), UNIQUE(store_id, sku));
CREATE TABLE IF NOT EXISTS stock_events(
  store_id TEXT NOT NULL, event_id TEXT NOT NULL, sku TEXT NOT NULL, delta INTEGER NOT NULL, reason TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(store_id, event_id, sku));
CREATE TABLE IF NOT EXISTS orders(
  id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id), idem_key TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','paid','payment_failed','blocked_stock','refunded','cancelled')),
  total_cents INTEGER NOT NULL, items TEXT NOT NULL, provider TEXT NOT NULL DEFAULT 'sandbox-simulado', created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(store_id, idem_key));
CREATE TABLE IF NOT EXISTS payment_events(
  store_id TEXT NOT NULL, event_id TEXT NOT NULL, order_id TEXT NOT NULL, kind TEXT NOT NULL, applied INTEGER NOT NULL, note TEXT, at TEXT NOT NULL, PRIMARY KEY(store_id, event_id));
CREATE TABLE IF NOT EXISTS theme_versions(
  store_id TEXT NOT NULL REFERENCES stores(id), version INTEGER NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(store_id, version));
CREATE TABLE IF NOT EXISTS builds(
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('site','store')), name TEXT NOT NULL, platform TEXT NOT NULL, store_id TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS build_versions(
  build_id TEXT NOT NULL REFERENCES builds(id), version INTEGER NOT NULL, name TEXT NOT NULL, data TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(build_id, version));
CREATE TABLE IF NOT EXISTS build_active(build_id TEXT PRIMARY KEY REFERENCES builds(id), version INTEGER NOT NULL, previous INTEGER, changed_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS studio_themes(
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('own','instance')), parent_id TEXT, store_id TEXT, name TEXT NOT NULL, platform TEXT NOT NULL, segment TEXT NOT NULL DEFAULT '',
  visual_status TEXT NOT NULL DEFAULT 'proposta' CHECK(visual_status IN ('proposta','aprovado','reprovado')), tech_status TEXT NOT NULL DEFAULT 'nao_homologado' CHECK(tech_status IN ('nao_homologado','homologado_local','reprovado')),
  license_ref TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(org_id, name));
CREATE TABLE IF NOT EXISTS studio_theme_versions(
  theme_id TEXT NOT NULL REFERENCES studio_themes(id), version INTEGER NOT NULL, data TEXT NOT NULL, hash TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(theme_id, version));
CREATE TABLE IF NOT EXISTS conversion_jobs(
  id TEXT PRIMARY KEY, org_id TEXT NOT NULL, theme_id TEXT NOT NULL, version INTEGER NOT NULL, target TEXT NOT NULL, report TEXT NOT NULL, exportable INTEGER NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS theme_active(store_id TEXT PRIMARY KEY REFERENCES stores(id), version INTEGER NOT NULL, previous INTEGER, changed_at TEXT NOT NULL);

-- Checkout Studio (R01 CHECK-04..12): sessoes, cotacoes imutaveis, reservas com TTL, tentativas de pagamento idempotentes, inbox de webhook, ledger.
CREATE TABLE IF NOT EXISTS coupons(store_id TEXT NOT NULL, code TEXT NOT NULL, kind TEXT NOT NULL, value INTEGER NOT NULL, min_cents INTEGER NOT NULL DEFAULT 0, max_uses INTEGER, used INTEGER NOT NULL DEFAULT 0, expires_at TEXT, active INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(store_id, code));
CREATE TABLE IF NOT EXISTS checkout_sessions(id TEXT PRIMARY KEY, store_id TEXT NOT NULL REFERENCES stores(id), state TEXT NOT NULL, lines TEXT NOT NULL, customer TEXT NOT NULL, cart_hash TEXT NOT NULL, quote_id TEXT, order_id TEXT, created_by TEXT NOT NULL, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS checkout_quotes(id TEXT PRIMARY KEY, session_id TEXT NOT NULL REFERENCES checkout_sessions(id), version INTEGER NOT NULL, cart_hash TEXT NOT NULL, body TEXT NOT NULL, expires_at INTEGER NOT NULL, created_at INTEGER NOT NULL, UNIQUE(session_id, version));
CREATE TABLE IF NOT EXISTS inventory_reservations(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, session_id TEXT NOT NULL, sku TEXT NOT NULL, qty INTEGER NOT NULL, expires_at INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('active','released','consumed')));
CREATE TABLE IF NOT EXISTS checkout_sandbox_evidence(store_id TEXT NOT NULL REFERENCES stores(id),session_id TEXT NOT NULL REFERENCES checkout_sessions(id),quote_id TEXT NOT NULL REFERENCES checkout_quotes(id),reference TEXT NOT NULL,customer_ref TEXT NOT NULL,amount_cents INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN ('submitting','unverified','unknown')),provider_order_id TEXT,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(store_id,session_id,quote_id),UNIQUE(store_id,reference));
CREATE TABLE IF NOT EXISTS payment_attempts(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, session_id TEXT NOT NULL, quote_id TEXT NOT NULL, idem_key TEXT NOT NULL, method TEXT NOT NULL, status TEXT NOT NULL, amount_cents INTEGER NOT NULL, psp_ref TEXT NOT NULL, expires_at INTEGER, error TEXT, ghost TEXT, last_seq INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL, UNIQUE(store_id, idem_key));
CREATE TABLE IF NOT EXISTS webhook_inbox(store_id TEXT NOT NULL, event_id TEXT NOT NULL, attempt_id TEXT, kind TEXT NOT NULL, seq INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL, applied INTEGER NOT NULL, note TEXT, at TEXT NOT NULL, PRIMARY KEY(store_id, event_id));
CREATE TABLE IF NOT EXISTS ledger(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, order_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('capture','refund')), amount_cents INTEGER NOT NULL, ref TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS experiment_assignments(store_id TEXT NOT NULL, experiment TEXT NOT NULL, subject TEXT NOT NULL, variant TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(store_id, experiment, subject));
CREATE TABLE IF NOT EXISTS app_installs(store_id TEXT NOT NULL, app_id TEXT NOT NULL, version TEXT NOT NULL, prev_version TEXT, prev_config TEXT, status TEXT NOT NULL CHECK(status IN ('enabled','disabled','revoked')), config TEXT NOT NULL, scopes TEXT NOT NULL, installed_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(store_id, app_id));
CREATE TABLE IF NOT EXISTS app_logs(store_id TEXT NOT NULL, app_id TEXT NOT NULL, event TEXT NOT NULL, detail TEXT, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS rewards_ledger(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, customer TEXT NOT NULL, program TEXT NOT NULL CHECK(program IN ('cashback','points')), kind TEXT NOT NULL CHECK(kind IN ('earn','redeem','reverse')), amount INTEGER NOT NULL CHECK(amount > 0), order_id TEXT, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, order_id TEXT NOT NULL, sku TEXT NOT NULL, rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), body TEXT NOT NULL, author TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected')), at TEXT NOT NULL, UNIQUE(store_id, order_id, sku));
CREATE TABLE IF NOT EXISTS restock_subs(store_id TEXT NOT NULL, sku TEXT NOT NULL, email TEXT NOT NULL, status TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(store_id, sku, email));
CREATE TABLE IF NOT EXISTS notify_outbox(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, kind TEXT NOT NULL, target TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS offer_events(store_id TEXT NOT NULL, order_id TEXT NOT NULL, kind TEXT NOT NULL, decision TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(store_id, order_id, kind));
-- Design Studio (R01 secao 8): documentos versionados por ambiente DS-02..15, marca, ativos com licenca/hash, revisao, render com checkpoint.
CREATE TABLE IF NOT EXISTS brand_kits(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL, tokens TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(org_id, name));
CREATE TABLE IF NOT EXISTS brand_versions(brand_id TEXT NOT NULL REFERENCES brand_kits(id), version INTEGER NOT NULL, tokens TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(brand_id, version));
CREATE TABLE IF NOT EXISTS design_assets(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, hash TEXT NOT NULL, size INTEGER NOT NULL, license TEXT NOT NULL, owner TEXT NOT NULL DEFAULT '', ref TEXT NOT NULL DEFAULT '', bytes BLOB NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(org_id, hash));
CREATE TABLE IF NOT EXISTS design_briefs(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, title TEXT NOT NULL, env TEXT NOT NULL, brand_id TEXT, requirements TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, delivered_at TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS design_docs(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, env TEXT NOT NULL, title TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','in_review','approved','rejected')), head INTEGER NOT NULL, cursor INTEGER NOT NULL, redo TEXT NOT NULL DEFAULT '[]', approved_version INTEGER, brand_id TEXT, brief_id TEXT, source_doc_id TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS design_versions(doc_id TEXT NOT NULL REFERENCES design_docs(id), version INTEGER NOT NULL, parent INTEGER, data TEXT NOT NULL, hash TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(doc_id, version));
CREATE TABLE IF NOT EXISTS design_comments(id TEXT PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES design_docs(id), version INTEGER NOT NULL, object_id TEXT, body TEXT NOT NULL, status TEXT NOT NULL, author TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS design_reviews(doc_id TEXT NOT NULL REFERENCES design_docs(id), version INTEGER NOT NULL, decision TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', reviewer TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS design_renders(id TEXT PRIMARY KEY, doc_id TEXT NOT NULL REFERENCES design_docs(id), org_id TEXT NOT NULL, version INTEGER NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('queued','running','succeeded','failed','canceled','blocked')), progress INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL, error TEXT, result_hash TEXT, result BLOB, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS theme_import_files(import_id TEXT NOT NULL, path TEXT NOT NULL, content TEXT NOT NULL, PRIMARY KEY(import_id,path));
CREATE TABLE IF NOT EXISTS theme_analyses(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, label TEXT NOT NULL, origin TEXT NOT NULL, rights TEXT NOT NULL, report TEXT NOT NULL, hash TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS theme_conversions2(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, import_id TEXT NOT NULL, adapter TEXT NOT NULL, status TEXT NOT NULL, theme_id TEXT, report TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS code_files(store_id TEXT NOT NULL, path TEXT NOT NULL, version INTEGER NOT NULL, content TEXT NOT NULL, hash TEXT NOT NULL, diagnostics TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(store_id,path,version));
CREATE TABLE IF NOT EXISTS code_active(store_id TEXT NOT NULL, path TEXT NOT NULL, version INTEGER NOT NULL, previous INTEGER, PRIMARY KEY(store_id,path));
CREATE TABLE IF NOT EXISTS integration_state(integration_id TEXT PRIMARY KEY, params TEXT NOT NULL, contract_version TEXT NOT NULL, last_test TEXT, last_mode TEXT, last_ok INTEGER, failures INTEGER NOT NULL DEFAULT 0, breaker_until INTEGER, revoked_at TEXT);
CREATE TABLE IF NOT EXISTS integration_logs(id TEXT PRIMARY KEY, integration_id TEXT NOT NULL, at TEXT NOT NULL, event TEXT NOT NULL, outcome TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS integration_bindings(integration_id TEXT NOT NULL, scope_type TEXT NOT NULL, scope_id TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(integration_id,scope_type,scope_id));
CREATE TABLE IF NOT EXISTS integration_oauth(state_hash TEXT PRIMARY KEY, integration_id TEXT NOT NULL, org_id TEXT NOT NULL, verifier TEXT NOT NULL, expires_ms INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS pdp_versions(store_id TEXT NOT NULL, scope_type TEXT NOT NULL, scope_key TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, hash TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(store_id,scope_type,scope_key,version));
CREATE TABLE IF NOT EXISTS pdp_active(store_id TEXT NOT NULL, scope_type TEXT NOT NULL, scope_key TEXT NOT NULL, version INTEGER NOT NULL, previous INTEGER, PRIMARY KEY(store_id,scope_type,scope_key));
CREATE TABLE IF NOT EXISTS mobile_versions(store_id TEXT NOT NULL, version INTEGER NOT NULL, data TEXT NOT NULL, hash TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(store_id,version));
CREATE TABLE IF NOT EXISTS mobile_active(store_id TEXT PRIMARY KEY, version INTEGER NOT NULL, previous INTEGER);
CREATE TABLE IF NOT EXISTS theme_imports(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL, sha256 TEXT NOT NULL, platform TEXT NOT NULL, license_status TEXT NOT NULL, verdict TEXT NOT NULL, report TEXT NOT NULL, license_ref TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(org_id, sha256));
CREATE TABLE IF NOT EXISTS design_render_frames(render_id TEXT NOT NULL REFERENCES design_renders(id), n INTEGER NOT NULL, png BLOB NOT NULL, PRIMARY KEY(render_id, n));
CREATE TABLE IF NOT EXISTS checkout_layouts(store_id TEXT NOT NULL REFERENCES stores(id), version INTEGER NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','approved')), created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(store_id, version));
CREATE TABLE IF NOT EXISTS checkout_layout_active(store_id TEXT PRIMARY KEY REFERENCES stores(id), version INTEGER NOT NULL, previous INTEGER, changed_at TEXT NOT NULL);
-- Product Tree (TDC-CAP-01-06): classificacao LOGICA (empresa > familia > produto > projeto/modulo). Mover nos nao move arquivos nem projetos.
CREATE TABLE IF NOT EXISTS product_nodes(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, parent_id TEXT, kind TEXT NOT NULL CHECK(kind IN ('company','family','product','project','module')), name TEXT NOT NULL, project_id TEXT, position INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS ux_product_nodes_name ON product_nodes(org_id, COALESCE(parent_id,''), name);
-- Importador universal (TDC-CAP-07-01 / 06-01): preflight -> fila -> job com progresso real. Arquivos importados nunca sao executados.
CREATE TABLE IF NOT EXISTS imports(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, source TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('previewed','queued','running','done','failed','cancelled')), label TEXT NOT NULL, manifest TEXT NOT NULL, classification TEXT NOT NULL, dest TEXT, progress INTEGER NOT NULL DEFAULT 0, total INTEGER NOT NULL DEFAULT 0, bytes INTEGER NOT NULL DEFAULT 0, error TEXT, result TEXT, idem TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS ux_imports_idem ON imports(org_id, idem) WHERE idem IS NOT NULL;
CREATE TABLE IF NOT EXISTS import_files(import_id TEXT NOT NULL, path TEXT NOT NULL, sha256 TEXT NOT NULL, size INTEGER NOT NULL, class TEXT NOT NULL, content BLOB NOT NULL, PRIMARY KEY(import_id,path));
CREATE TABLE IF NOT EXISTS ws_blobs(sha256 TEXT PRIMARY KEY, size INTEGER NOT NULL, content BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS ws_commits(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT NOT NULL, parent_id TEXT, parent2_id TEXT, tree TEXT NOT NULL, tree_hash TEXT NOT NULL, message TEXT NOT NULL, author TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_ws_commits_project ON ws_commits(project_id, created_at);
CREATE TABLE IF NOT EXISTS ws_branches(project_id TEXT NOT NULL, org_id TEXT NOT NULL, name TEXT NOT NULL, head TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(project_id, name));
CREATE TABLE IF NOT EXISTS ws_tasks(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT NOT NULL, name TEXT NOT NULL, command TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(project_id, name));
CREATE TABLE IF NOT EXISTS ws_runs(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT NOT NULL, command TEXT NOT NULL, branch TEXT NOT NULL, commit_id TEXT, status TEXT NOT NULL, exit_code INTEGER, output TEXT NOT NULL DEFAULT '', truncated INTEGER NOT NULL DEFAULT 0, duration_ms INTEGER, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_ws_runs_project ON ws_runs(project_id, created_at);
CREATE TABLE IF NOT EXISTS project_meta(project_id TEXT PRIMARY KEY, org_id TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', archived_at TEXT, archived_by TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS project_links(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, label TEXT NOT NULL, meta TEXT NOT NULL DEFAULT '{}', created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(project_id, kind, ref));
CREATE TABLE IF NOT EXISTS ai_routes(org_id TEXT NOT NULL, task TEXT NOT NULL, model TEXT NOT NULL, free_verified INTEGER NOT NULL DEFAULT 0, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(org_id, task));
CREATE TABLE IF NOT EXISTS ai_calls(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, task TEXT NOT NULL, provider TEXT NOT NULL, provider_kind TEXT NOT NULL, model TEXT, ok INTEGER NOT NULL, tokens_in INTEGER NOT NULL DEFAULT 0, tokens_out INTEGER NOT NULL DEFAULT 0, error_code TEXT, agent_id TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_ai_calls_org ON ai_calls(org_id, created_at);
CREATE TABLE IF NOT EXISTS conversations(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT, agent_id TEXT, title TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS conv_messages(id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, model TEXT, tokens INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ix_conv_messages ON conv_messages(conversation_id, created_at);
CREATE TABLE IF NOT EXISTS agents(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL, base_role TEXT, mission TEXT NOT NULL, competencies TEXT NOT NULL DEFAULT '[]', tools TEXT NOT NULL DEFAULT '[]', skills TEXT NOT NULL DEFAULT '[]', mode TEXT NOT NULL DEFAULT 'manual', status TEXT NOT NULL DEFAULT 'draft', version INTEGER NOT NULL DEFAULT 1, source TEXT NOT NULL DEFAULT 'created', parent_id TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(org_id, name));
CREATE TABLE IF NOT EXISTS agent_versions(agent_id TEXT NOT NULL, version INTEGER NOT NULL, snapshot TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(agent_id, version));
CREATE TABLE IF NOT EXISTS skill_installs(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL, origin TEXT NOT NULL, version TEXT NOT NULL, license TEXT NOT NULL, state TEXT NOT NULL, spec TEXT NOT NULL DEFAULT '{}', created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(org_id, name));
CREATE TABLE IF NOT EXISTS skill_events(id TEXT PRIMARY KEY, skill_id TEXT NOT NULL, from_state TEXT, to_state TEXT NOT NULL, evidence TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS training_exercises(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, competency TEXT NOT NULL, title TEXT NOT NULL, prompt TEXT NOT NULL, checks TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS training_attempts(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, agent_id TEXT NOT NULL, exercise_id TEXT NOT NULL, answer TEXT NOT NULL, passed INTEGER NOT NULL, score REAL NOT NULL, mode TEXT NOT NULL, details TEXT NOT NULL, by TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, name TEXT NOT NULL, mission TEXT NOT NULL DEFAULT '', mode TEXT NOT NULL DEFAULT 'manual', created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(org_id, name));
CREATE TABLE IF NOT EXISTS team_members(team_id TEXT NOT NULL, agent_id TEXT NOT NULL, added_by TEXT NOT NULL, added_at TEXT NOT NULL, PRIMARY KEY(team_id, agent_id));
CREATE TABLE IF NOT EXISTS assignments(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, team_id TEXT, agent_id TEXT NOT NULL, project_id TEXT, title TEXT NOT NULL, needs TEXT NOT NULL, rationale TEXT NOT NULL, status TEXT NOT NULL, outcome TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, closed_at TEXT);
CREATE TABLE IF NOT EXISTS supervision_actions(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, agent_id TEXT NOT NULL, action TEXT NOT NULL, resource TEXT NOT NULL DEFAULT '', risk TEXT NOT NULL, decision TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', requested_by TEXT NOT NULL, requested_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT);
CREATE TABLE IF NOT EXISTS certifications(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, agent_id TEXT NOT NULL, level TEXT NOT NULL, evidence TEXT NOT NULL, issued_by TEXT NOT NULL, issued_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT);
CREATE TABLE IF NOT EXISTS version_labels(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT NOT NULL, commit_id TEXT NOT NULL, channel TEXT NOT NULL, label TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(project_id, commit_id, channel));
CREATE TABLE IF NOT EXISTS distributions(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, project_id TEXT NOT NULL, commit_id TEXT NOT NULL, target_env TEXT NOT NULL, label TEXT NOT NULL, manifest TEXT NOT NULL, signature TEXT NOT NULL, token_hash TEXT NOT NULL, expires_at TEXT NOT NULL, max_downloads INTEGER NOT NULL, downloads INTEGER NOT NULL DEFAULT 0, revoked_at TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS distribution_events(id TEXT PRIMARY KEY, distribution_id TEXT NOT NULL, kind TEXT NOT NULL, ok INTEGER NOT NULL, detail TEXT NOT NULL DEFAULT '', at TEXT NOT NULL);
`;

import { SCHEMA3, SCHEMA4 } from './schema3.js';
import { SCHEMA5, SCHEMA5B, SCHEMA5C, SCHEMA5D, SCHEMA5E, SCHEMA5F, SCHEMA5G, SCHEMA5H, SCHEMA5I, SCHEMA5J, SCHEMA5K, SCHEMA5L, SCHEMA5M, SCHEMA5N, SCHEMA5O, SCHEMA5P, SCHEMA5Q, SCHEMA5R, SCHEMA5S } from './schema5.js';
import * as SCHEMA6 from './schema6.js';
import * as SCHEMA7 from './schema7.js';
export function openDb(file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  db.exec(SCHEMA3); db.exec(SCHEMA4); db.exec(SCHEMA5); db.exec(SCHEMA5B); db.exec(SCHEMA5C); db.exec(SCHEMA5D); db.exec(SCHEMA5E); db.exec(SCHEMA5F); db.exec(SCHEMA5G); db.exec(SCHEMA5H); db.exec(SCHEMA5I); db.exec(SCHEMA5J); db.exec(SCHEMA5K); db.exec(SCHEMA5L); db.exec(SCHEMA5M); db.exec(SCHEMA5N); db.exec(SCHEMA5O); db.exec(SCHEMA5P); db.exec(SCHEMA5Q); db.exec(SCHEMA5R); db.exec(SCHEMA5S); for (const k of Object.keys(SCHEMA6)) db.exec(SCHEMA6[k]); for (const k of Object.keys(SCHEMA7)) db.exec(SCHEMA7[k]);

  db.exec(`CREATE TABLE IF NOT EXISTS product_editor_details(
    store_id TEXT NOT NULL, product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE, brand TEXT,
    PRIMARY KEY(store_id,product_id));
  CREATE TABLE IF NOT EXISTS variant_editor_details(
    store_id TEXT NOT NULL, sku TEXT NOT NULL, cost_cents INTEGER CHECK(cost_cents IS NULL OR cost_cents>=0),
    barcode TEXT, mpn TEXT, age_group TEXT, gender TEXT,
    PRIMARY KEY(store_id,sku), FOREIGN KEY(store_id,sku) REFERENCES variants(store_id,sku) ON DELETE CASCADE);`);
  const addEditorColumn=(table,name,definition)=>{if(!db.prepare('PRAGMA table_info('+table+')').all().some(c=>c.name===name))db.exec('ALTER TABLE '+table+' ADD COLUMN '+name+' '+definition);};
  for(const [name,definition] of Object.entries({visibility:"TEXT CHECK(visibility IN ('visible','unlisted','hidden'))",kind:"TEXT CHECK(kind IN ('physical','digital'))",free_shipping:"INTEGER CHECK(free_shipping IN (0,1))",production_mode:"TEXT CHECK(production_mode IN ('own','resale'))"}))addEditorColumn('product_editor_details',name,definition);
  for(const [name,definition] of Object.entries({promotional_price_cents:"INTEGER CHECK(promotional_price_cents IS NULL OR promotional_price_cents>=0)",contact_only:"INTEGER CHECK(contact_only IN (0,1))",image_id:"TEXT",option_values:"TEXT",stock_unlimited:"INTEGER CHECK(stock_unlimited IN (0,1))"}))addEditorColumn('variant_editor_details',name,definition);
  db.exec(`CREATE TABLE IF NOT EXISTS migration_customer_source(store_id TEXT NOT NULL,customer_id TEXT NOT NULL REFERENCES customers(id) ON DELETE CASCADE,run_id TEXT NOT NULL,source_json TEXT NOT NULL,PRIMARY KEY(store_id,customer_id));
    CREATE TABLE IF NOT EXISTS migration_order_source(store_id TEXT NOT NULL,order_id TEXT NOT NULL REFERENCES migrated_orders(id) ON DELETE CASCADE,source_json TEXT NOT NULL,PRIMARY KEY(store_id,order_id));
    CREATE TABLE IF NOT EXISTS migration_product_source(store_id TEXT NOT NULL,product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,run_id TEXT NOT NULL,source_json TEXT NOT NULL,PRIMARY KEY(store_id,product_id));
    CREATE TABLE IF NOT EXISTS product_editor_attributes(store_id TEXT NOT NULL,product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,attributes TEXT NOT NULL,PRIMARY KEY(store_id,product_id));
    CREATE TABLE IF NOT EXISTS product_editor_relations(store_id TEXT NOT NULL,product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,target_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,kind TEXT NOT NULL CHECK(kind IN ('alternative','similar')),PRIMARY KEY(store_id,product_id,target_id,kind));
    CREATE TABLE IF NOT EXISTS catalog_custom_definitions(id TEXT PRIMARY KEY,store_id TEXT NOT NULL,name TEXT NOT NULL,type TEXT NOT NULL CHECK(type IN ('text','number','date','list')),options TEXT NOT NULL DEFAULT '[]',UNIQUE(store_id,name));
    CREATE TABLE IF NOT EXISTS fiscal_product_rule_links(store_id TEXT NOT NULL,sku TEXT NOT NULL,rule_id TEXT NOT NULL REFERENCES fiscal_rules(id) ON DELETE CASCADE,PRIMARY KEY(store_id,sku,rule_id),FOREIGN KEY(store_id,sku) REFERENCES variants(store_id,sku) ON DELETE CASCADE);
    CREATE TABLE IF NOT EXISTS catalog_custom_values(store_id TEXT NOT NULL,product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,scope TEXT NOT NULL,field_id TEXT NOT NULL REFERENCES catalog_custom_definitions(id) ON DELETE CASCADE,value TEXT NOT NULL,PRIMARY KEY(store_id,product_id,scope,field_id));`);
  for(const name of ['complement','neighborhood','country'])addEditorColumn('customer_addresses',name,"TEXT NOT NULL DEFAULT ''");
  const cols = db.prepare('PRAGMA table_info(sessions)').all().map((c) => c.name);
  if (!cols.includes('flow')) db.exec("ALTER TABLE sessions ADD COLUMN flow TEXT NOT NULL DEFAULT 'pilot'");
  if (!cols.includes('backlog_item')) db.exec("ALTER TABLE sessions ADD COLUMN backlog_item TEXT NOT NULL DEFAULT '{}'");
  const sc = db.prepare('PRAGMA table_info(stores)').all().map((c) => c.name);
  if (!sc.includes('plan')) db.exec("ALTER TABLE stores ADD COLUMN plan TEXT NOT NULL DEFAULT 'free'");
  if (!sc.includes('master')) db.exec('ALTER TABLE stores ADD COLUMN master INTEGER NOT NULL DEFAULT 0');
  if (!sc.includes('realm')) db.exec("ALTER TABLE stores ADD COLUMN realm TEXT NOT NULL DEFAULT 'test' CHECK(realm IN ('test','demo','production'))");
  if (!sc.includes('limit_overrides')) db.exec("ALTER TABLE stores ADD COLUMN limit_overrides TEXT NOT NULL DEFAULT '{}'");
  return db;
}

let spN = 0;
export function tx(db, fn) {
  if (db.isTransaction) { // aninhado: ponto de salvamento, para que fabrica/importador componham motores que ja usam transacao
    const sp = `sp_${++spN}`; db.exec(`SAVEPOINT ${sp}`);
    try { const out = fn(); db.exec(`RELEASE ${sp}`); return out; } catch (e) { try { db.exec(`ROLLBACK TO ${sp}; RELEASE ${sp}`); } catch { /* ja revertido */ } throw e; }
  }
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

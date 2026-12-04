// Fechamento funcional (Q44 estoque avancado/WMS, Q49 digitais-servicos-assinaturas-cursos, Q34 armazenamento, Q26/Q28 comercializacao, LOJ-10/11, NUV-003,
// parametros comerciais e fontes de receita). Tudo aditivo e idempotente (CREATE IF NOT EXISTS).
export const SCHEMA6A = `
CREATE TABLE IF NOT EXISTS stock_locations(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('main','store','warehouse','dc','pdv')), is_default INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, UNIQUE(store_id, code));
CREATE TABLE IF NOT EXISTS location_stock(store_id TEXT NOT NULL, location_id TEXT NOT NULL, sku TEXT NOT NULL, qty INTEGER NOT NULL CHECK(qty >= 0), PRIMARY KEY(store_id, location_id, sku));
CREATE TABLE IF NOT EXISTS stock_movements(id INTEGER PRIMARY KEY AUTOINCREMENT, store_id TEXT NOT NULL, event_id TEXT NOT NULL, sku TEXT NOT NULL, location_id TEXT NOT NULL, delta INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT, lot_id TEXT, actor TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', at TEXT NOT NULL, UNIQUE(store_id, event_id, sku, location_id));
CREATE INDEX IF NOT EXISTS idx_stock_mov_sku ON stock_movements(store_id, sku, id);
CREATE TABLE IF NOT EXISTS stock_sku_config(store_id TEXT NOT NULL, sku TEXT NOT NULL, track_lots INTEGER NOT NULL DEFAULT 0, track_expiry INTEGER NOT NULL DEFAULT 0, reorder_point INTEGER NOT NULL DEFAULT 0, reorder_qty INTEGER NOT NULL DEFAULT 0, preferred_supplier TEXT, PRIMARY KEY(store_id, sku));
CREATE TABLE IF NOT EXISTS stock_lots(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, sku TEXT NOT NULL, location_id TEXT NOT NULL, lot_code TEXT NOT NULL, expires_on TEXT, qty INTEGER NOT NULL CHECK(qty >= 0), status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','quarantine','blocked','expired')), supplier_id TEXT, received_at TEXT NOT NULL, UNIQUE(store_id, sku, location_id, lot_code));
CREATE TABLE IF NOT EXISTS location_levels(store_id TEXT NOT NULL, location_id TEXT NOT NULL, sku TEXT NOT NULL, min_qty INTEGER NOT NULL, max_qty INTEGER NOT NULL, PRIMARY KEY(store_id, location_id, sku));
CREATE TABLE IF NOT EXISTS stock_transfers(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, from_location TEXT NOT NULL, to_location TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','in_transit','received','cancelled')), items TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL, shipped_at TEXT, received_at TEXT);
CREATE TABLE IF NOT EXISTS stock_suppliers(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, doc TEXT, email TEXT, phone TEXT, lead_time_days INTEGER NOT NULL DEFAULT 0, payment_terms TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, UNIQUE(store_id, name));
CREATE TABLE IF NOT EXISTS supplier_skus(store_id TEXT NOT NULL, supplier_id TEXT NOT NULL, sku TEXT NOT NULL, supplier_sku TEXT NOT NULL DEFAULT '', cost_cents INTEGER NOT NULL CHECK(cost_cents >= 0), moq INTEGER NOT NULL DEFAULT 1, pack_size INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(store_id, supplier_id, sku));
CREATE TABLE IF NOT EXISTS purchase_orders(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, supplier_id TEXT NOT NULL, location_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','sent','partial','received','cancelled')), items TEXT NOT NULL, total_cost_cents INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL, sent_at TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS po_receipts(store_id TEXT NOT NULL, po_id TEXT NOT NULL, receipt_id TEXT NOT NULL, items TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(store_id, po_id, receipt_id));
CREATE TABLE IF NOT EXISTS wms_bins(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, location_id TEXT NOT NULL, code TEXT NOT NULL, zone TEXT NOT NULL DEFAULT '', pick_order INTEGER NOT NULL DEFAULT 0, capacity INTEGER, active INTEGER NOT NULL DEFAULT 1, UNIQUE(store_id, location_id, code));
CREATE TABLE IF NOT EXISTS wms_bin_stock(store_id TEXT NOT NULL, bin_id TEXT NOT NULL, sku TEXT NOT NULL, qty INTEGER NOT NULL CHECK(qty >= 0), PRIMARY KEY(store_id, bin_id, sku));
CREATE TABLE IF NOT EXISTS wms_waves(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, location_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','released','done','cancelled')), created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS wms_picks(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, location_id TEXT NOT NULL, order_id TEXT NOT NULL, wave_id TEXT, status TEXT NOT NULL CHECK(status IN ('open','picking','picked','packed','cancelled')), lines TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(store_id, order_id));
CREATE TABLE IF NOT EXISTS wms_counts(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, location_id TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','applied','cancelled')), lines TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, applied_at TEXT);
`;

export const SCHEMA6B = `
CREATE TABLE IF NOT EXISTS commercial_params(id TEXT PRIMARY KEY, source TEXT NOT NULL, kind TEXT NOT NULL, plan TEXT, period TEXT, variant TEXT NOT NULL DEFAULT '', value INTEGER NOT NULL CHECK(value >= 0), version INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','approved','rejected','superseded')), note TEXT NOT NULL DEFAULT '', owner_ref TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT);
CREATE INDEX IF NOT EXISTS idx_commercial_params ON commercial_params(source, kind, plan, period, variant, status);
CREATE TABLE IF NOT EXISTS revenue_entries(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, source TEXT NOT NULL, ref TEXT NOT NULL, basis_cents INTEGER NOT NULL, amount_cents INTEGER NOT NULL, param_id TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'simulated' CHECK(state IN ('simulated')), detail TEXT NOT NULL DEFAULT '{}', at TEXT NOT NULL, UNIQUE(store_id, source, ref));
`;

export const SCHEMA6C = `
CREATE TABLE IF NOT EXISTS license_state(license_id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')), expires_ms INTEGER, max_activations INTEGER NOT NULL DEFAULT 1, revoked_reason TEXT, revoked_by TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS license_activations(license_id TEXT NOT NULL, fingerprint TEXT NOT NULL, first_at TEXT NOT NULL, last_at TEXT NOT NULL, PRIMARY KEY(license_id, fingerprint));
CREATE TABLE IF NOT EXISTS digital_policy(store_id TEXT NOT NULL, sku TEXT NOT NULL, license_valid_days INTEGER, max_activations INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(store_id, sku));
CREATE TABLE IF NOT EXISTS digital_access_log(id INTEGER PRIMARY KEY AUTOINCREMENT, store_id TEXT NOT NULL, sku TEXT NOT NULL, order_id TEXT, kind TEXT NOT NULL, outcome TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '', at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_digital_access_log ON digital_access_log(store_id, sku, id);
CREATE TABLE IF NOT EXISTS services(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, sku TEXT, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', duration_min INTEGER NOT NULL, buffer_min INTEGER NOT NULL DEFAULT 0, capacity INTEGER NOT NULL DEFAULT 1, mode TEXT NOT NULL CHECK(mode IN ('in_person','online')), location TEXT NOT NULL DEFAULT '', min_notice_min INTEGER NOT NULL DEFAULT 0, max_days_ahead INTEGER NOT NULL DEFAULT 60, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, UNIQUE(store_id, name));
CREATE TABLE IF NOT EXISTS service_hours(service_id TEXT NOT NULL, weekday INTEGER NOT NULL CHECK(weekday BETWEEN 0 AND 6), start_min INTEGER NOT NULL, end_min INTEGER NOT NULL, PRIMARY KEY(service_id, weekday, start_min));
CREATE TABLE IF NOT EXISTS service_blackouts(service_id TEXT NOT NULL, day TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', PRIMARY KEY(service_id, day));
CREATE TABLE IF NOT EXISTS bookings(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, service_id TEXT NOT NULL, customer_email TEXT NOT NULL, customer_name TEXT NOT NULL, start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('held','confirmed','cancelled','completed','no_show')), hold_until_ms INTEGER, order_id TEXT, manage_hash TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_bookings_slot ON bookings(service_id, start_ms, status);
CREATE TABLE IF NOT EXISTS recurring_plans(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, sku TEXT NOT NULL, name TEXT NOT NULL, interval TEXT NOT NULL CHECK(interval IN ('weekly','monthly','quarterly','semiannual','annual')), price_cents INTEGER NOT NULL CHECK(price_cents >= 0), trial_days INTEGER NOT NULL DEFAULT 0, max_cycles INTEGER, grace_days INTEGER NOT NULL DEFAULT 3, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, UNIQUE(store_id, name));
CREATE TABLE IF NOT EXISTS recurring_subs(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, plan_id TEXT NOT NULL, customer_email TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('trialing','active','past_due','paused','cancelled','expired')), period_start_ms INTEGER NOT NULL, period_end_ms INTEGER NOT NULL, cancel_at_period_end INTEGER NOT NULL DEFAULT 0, cycles_paid INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(store_id, plan_id, customer_email));
CREATE TABLE IF NOT EXISTS recurring_invoices(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, sub_id TEXT NOT NULL, cycle INTEGER NOT NULL, amount_cents INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('open','paid','void')), due_ms INTEGER NOT NULL, paid_at TEXT, gateway_ref TEXT, UNIQUE(sub_id, cycle));
CREATE TABLE IF NOT EXISTS recurring_events(source TEXT NOT NULL, event_id TEXT NOT NULL, store_id TEXT, outcome TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(source, event_id));
CREATE TABLE IF NOT EXISTS courses(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, slug TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')), access TEXT NOT NULL CHECK(access IN ('free','purchase','subscription')), sku TEXT, plan_id TEXT, certificate INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, UNIQUE(store_id, slug));
CREATE TABLE IF NOT EXISTS course_modules(id TEXT PRIMARY KEY, course_id TEXT NOT NULL, store_id TEXT NOT NULL, title TEXT NOT NULL, position INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS course_lessons(id TEXT PRIMARY KEY, course_id TEXT NOT NULL, module_id TEXT NOT NULL, store_id TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('video_link','text','file_link','quiz')), content TEXT NOT NULL, position INTEGER NOT NULL, drip_days INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS course_enrollments(id TEXT PRIMARY KEY, course_id TEXT NOT NULL, store_id TEXT NOT NULL, email TEXT NOT NULL, source TEXT NOT NULL CHECK(source IN ('order','subscription','manual','free')), ref TEXT, status TEXT NOT NULL CHECK(status IN ('active','revoked','expired')), token_hash TEXT NOT NULL, starts_ms INTEGER NOT NULL, expires_ms INTEGER, certificate_code TEXT, created_at TEXT NOT NULL, UNIQUE(course_id, email));
CREATE TABLE IF NOT EXISTS lesson_progress(enrollment_id TEXT NOT NULL, lesson_id TEXT NOT NULL, completed_at TEXT NOT NULL, score INTEGER, PRIMARY KEY(enrollment_id, lesson_id));
`;

export const SCHEMA6D = `
CREATE TABLE IF NOT EXISTS store_assets(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, sha256 TEXT NOT NULL, data BLOB NOT NULL, alt TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(store_id, name));
CREATE INDEX IF NOT EXISTS idx_store_assets_store ON store_assets(store_id);
`;

// Q10 - demonstracoes visuais autenticadas (somente leitura, token temporario, nunca libera recurso comercial pago).
export const SCHEMA6E = `
CREATE TABLE IF NOT EXISTS demo_accesses(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, label TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, expires_ms INTEGER NOT NULL, max_views INTEGER NOT NULL, views INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS demo_views(id INTEGER PRIMARY KEY AUTOINCREMENT, access_id TEXT NOT NULL, outcome TEXT NOT NULL, at TEXT NOT NULL);
`;

// Q26/Q28 - marketplace (temas/templates/apps de terceiros e proprios), LOJ-10 vitrines de midia, LOJ-11 widgets, NUV-003 importacao autorizada por extensao.
export const SCHEMA6F = `
CREATE TABLE IF NOT EXISTS market_listings(id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('theme','template','app')), slug TEXT NOT NULL, owner_org_id TEXT NOT NULL, owner_store_id TEXT, first_party INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', version TEXT NOT NULL, pricing TEXT NOT NULL CHECK(pricing IN ('free','paid')), author_price_cents INTEGER NOT NULL DEFAULT 0, manifest TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','submitted','approved','rejected','suspended')), review_note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(kind, slug));
CREATE TABLE IF NOT EXISTS market_licenses(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, listing_id TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('granted','pending_payment','revoked')), price_cents INTEGER NOT NULL DEFAULT 0, scopes TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, UNIQUE(store_id, listing_id));
CREATE TABLE IF NOT EXISTS market_app_installs(store_id TEXT NOT NULL, listing_id TEXT NOT NULL, config TEXT NOT NULL DEFAULT '{}', enabled INTEGER NOT NULL DEFAULT 1, installed_at TEXT NOT NULL, PRIMARY KEY(store_id, listing_id));
CREATE TABLE IF NOT EXISTS market_app_outbox(id INTEGER PRIMARY KEY AUTOINCREMENT, store_id TEXT NOT NULL, listing_id TEXT NOT NULL, event TEXT NOT NULL, payload TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'queued' CHECK(state IN ('queued')), at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS showcases(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('video','story','shoppable')), title TEXT NOT NULL, spec TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, published INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_showcases_store ON showcases(store_id);
CREATE TABLE IF NOT EXISTS store_widgets(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, type TEXT NOT NULL, name TEXT NOT NULL, placement TEXT NOT NULL, props TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, enabled INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_widgets_store ON store_widgets(store_id);
CREATE TABLE IF NOT EXISTS ext_pairings(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, token_hash TEXT NOT NULL UNIQUE, source_label TEXT NOT NULL, expires_ms INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, uses INTEGER NOT NULL DEFAULT 0, consent_by TEXT NOT NULL, consent_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ext_staging(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, pairing_id TEXT NOT NULL, source_url TEXT NOT NULL, product TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'staged' CHECK(state IN ('staged','imported','rejected','duplicate')), note TEXT NOT NULL DEFAULT '', at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ext_staging_store ON ext_staging(store_id);
`;

// Prontidao de conectores de terceiros: execucoes em dry-run (nenhuma chamada de rede).
export const SCHEMA6G = `
CREATE TABLE IF NOT EXISTS integration_runs(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, provider TEXT NOT NULL, capability TEXT NOT NULL, ok INTEGER NOT NULL, errors TEXT NOT NULL DEFAULT '[]', payload_sha TEXT NOT NULL, by_user TEXT NOT NULL, at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS idx_integration_runs ON integration_runs(store_id, provider);
`;

// R03: periodicidade/dominio da assinatura (Q12/Q18) e publicidade patrocinada interna (Q08).
export const SCHEMA6H = `
CREATE TABLE IF NOT EXISTS store_billing_terms(store_id TEXT PRIMARY KEY, period TEXT NOT NULL DEFAULT 'monthly' CHECK(period IN ('monthly','quarterly','semiannual','annual')), domain_mode TEXT NOT NULL DEFAULT 'none' CHECK(domain_mode IN ('none','cloud','external')), updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ad_campaigns(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, listing_id TEXT NOT NULL, surface TEXT NOT NULL CHECK(surface IN ('market_catalog')), max_clicks INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('submitted','active','paused','rejected','exhausted')), review_note TEXT NOT NULL DEFAULT '', impressions INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ad_events(id TEXT PRIMARY KEY, campaign_id TEXT NOT NULL, viewer_store_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('impression','click')), day TEXT NOT NULL, at TEXT NOT NULL, UNIQUE(campaign_id, viewer_store_id, kind, day));
`;

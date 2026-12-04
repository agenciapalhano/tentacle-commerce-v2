// Esquema aditivo da continuidade R01 (clientes, frete, catalogo, promocoes, loja virtual, comunicacao, pagamentos, Drop, Kraken, ADM).
// Toda tabela de loja carrega store_id e e acessada somente via loadStore. Migracao: IF NOT EXISTS (compativel com bancos existentes).
export const SCHEMA5 = `
CREATE TABLE IF NOT EXISTS customers(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, email TEXT NOT NULL, email_norm TEXT NOT NULL, name TEXT NOT NULL DEFAULT '', document TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', consent_marketing INTEGER NOT NULL DEFAULT 0, source TEXT NOT NULL DEFAULT 'manual', merged_into TEXT, erased INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(store_id,email_norm));
CREATE INDEX IF NOT EXISTS idx_customers_store ON customers(store_id, merged_into);
CREATE TABLE IF NOT EXISTS customer_orders(store_id TEXT NOT NULL, order_id TEXT NOT NULL, customer_id TEXT NOT NULL, PRIMARY KEY(store_id, order_id));
CREATE TABLE IF NOT EXISTS customer_messages(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, customer_id TEXT NOT NULL, channel TEXT NOT NULL, direction TEXT NOT NULL, subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, status TEXT NOT NULL, author TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS customer_addresses(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, customer_id TEXT NOT NULL, label TEXT NOT NULL DEFAULT '', cep TEXT NOT NULL, street TEXT NOT NULL, number TEXT NOT NULL DEFAULT '', city TEXT NOT NULL, uf TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS carriers(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('manual','fixture','external')), status TEXT NOT NULL DEFAULT 'sandbox', homologated INTEGER NOT NULL DEFAULT 0, config TEXT NOT NULL DEFAULT '{}', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, UNIQUE(store_id,name));
CREATE TABLE IF NOT EXISTS ship_zones(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, ufs TEXT NOT NULL DEFAULT '[]', cep_from TEXT, cep_to TEXT, active INTEGER NOT NULL DEFAULT 1, UNIQUE(store_id,name));
CREATE TABLE IF NOT EXISTS ship_rates(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, zone_id TEXT NOT NULL, carrier_id TEXT NOT NULL, name TEXT NOT NULL, base_cents INTEGER NOT NULL, per_kg_cents INTEGER NOT NULL DEFAULT 0, per_item_cents INTEGER NOT NULL DEFAULT 0, free_over_cents INTEGER, min_order_cents INTEGER NOT NULL DEFAULT 0, days_min INTEGER NOT NULL DEFAULT 1, days_max INTEGER NOT NULL DEFAULT 7, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS fulfillments(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, order_id TEXT NOT NULL, status TEXT NOT NULL, carrier_id TEXT, tracking_code TEXT, items TEXT NOT NULL DEFAULT '[]', location TEXT NOT NULL DEFAULT 'principal', created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tracking_events(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, fulfillment_id TEXT NOT NULL, status TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS bulk_jobs(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, kind TEXT NOT NULL, status TEXT NOT NULL, total INTEGER NOT NULL DEFAULT 0, ok INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, report TEXT NOT NULL DEFAULT '[]', created_by TEXT NOT NULL, created_at TEXT NOT NULL);
`;
export const SCHEMA5B = `
CREATE TABLE IF NOT EXISTS variant_attrs(store_id TEXT NOT NULL, sku TEXT NOT NULL, weight_g INTEGER, height_cm INTEGER, width_cm INTEGER, length_cm INTEGER, estimated INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(store_id,sku));
`;
export const SCHEMA5C = `
CREATE TABLE IF NOT EXISTS categories(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL, parent_id TEXT, position INTEGER NOT NULL DEFAULT 0, UNIQUE(store_id,slug));
CREATE TABLE IF NOT EXISTS product_categories(store_id TEXT NOT NULL, product_id TEXT NOT NULL, category_id TEXT NOT NULL, PRIMARY KEY(store_id,product_id,category_id));
CREATE TABLE IF NOT EXISTS collections(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, slug TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('manual','rule')), rule TEXT NOT NULL DEFAULT '{}', published INTEGER NOT NULL DEFAULT 0, UNIQUE(store_id,slug));
CREATE TABLE IF NOT EXISTS collection_products(store_id TEXT NOT NULL, collection_id TEXT NOT NULL, product_id TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(collection_id,product_id));
CREATE TABLE IF NOT EXISTS product_media(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, product_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('image','video')), url TEXT NOT NULL, alt TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS product_seo(store_id TEXT NOT NULL, product_id TEXT NOT NULL, slug TEXT NOT NULL, meta_title TEXT NOT NULL DEFAULT '', meta_description TEXT NOT NULL DEFAULT '', canonical TEXT NOT NULL DEFAULT '', noindex INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(store_id,product_id), UNIQUE(store_id,slug));
CREATE TABLE IF NOT EXISTS product_tags(store_id TEXT NOT NULL, product_id TEXT NOT NULL, tag TEXT NOT NULL, PRIMARY KEY(store_id,product_id,tag));
CREATE TABLE IF NOT EXISTS digital_products(store_id TEXT NOT NULL, sku TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('download','license','service')), file_name TEXT NOT NULL DEFAULT '', file_sha256 TEXT NOT NULL DEFAULT '', file_size INTEGER NOT NULL DEFAULT 0, max_downloads INTEGER NOT NULL DEFAULT 3, link_ttl_min INTEGER NOT NULL DEFAULT 60, PRIMARY KEY(store_id,sku));
CREATE TABLE IF NOT EXISTS license_keys(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, sku TEXT NOT NULL, key_value TEXT NOT NULL, order_id TEXT, assigned_at TEXT, UNIQUE(store_id,sku,key_value));
CREATE TABLE IF NOT EXISTS download_grants(token_hash TEXT PRIMARY KEY, store_id TEXT NOT NULL, order_id TEXT NOT NULL, sku TEXT NOT NULL, expires_ms INTEGER NOT NULL, remaining INTEGER NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS product_fields(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, product_id TEXT NOT NULL, fkey TEXT NOT NULL, label TEXT NOT NULL, ftype TEXT NOT NULL CHECK(ftype IN ('text','choice','number')), required INTEGER NOT NULL DEFAULT 0, max_len INTEGER NOT NULL DEFAULT 60, options TEXT NOT NULL DEFAULT '[]', price_delta_cents INTEGER NOT NULL DEFAULT 0, UNIQUE(store_id,product_id,fkey));
`;
export const SCHEMA5D = `
CREATE TABLE IF NOT EXISTS store_promos(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, code TEXT, kind TEXT NOT NULL, value INTEGER NOT NULL DEFAULT 0, conditions TEXT NOT NULL DEFAULT '{}', starts_at TEXT, ends_at TEXT, priority INTEGER NOT NULL DEFAULT 100, stackable INTEGER NOT NULL DEFAULT 0, max_uses INTEGER, per_customer_max INTEGER, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused')), created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, UNIQUE(store_id,code));
CREATE TABLE IF NOT EXISTS promo_uses(store_id TEXT NOT NULL, promo_id TEXT NOT NULL, ref TEXT NOT NULL, customer TEXT NOT NULL DEFAULT '', cents INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL, PRIMARY KEY(promo_id, ref));
CREATE TABLE IF NOT EXISTS offers(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('order_bump','upsell','downsell')), trigger_sku TEXT, offer_sku TEXT NOT NULL, discount_bps INTEGER NOT NULL DEFAULT 0, headline TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused')), shown INTEGER NOT NULL DEFAULT 0, accepted INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
`;
export const SCHEMA5E = `
CREATE TABLE IF NOT EXISTS pay_providers(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('fixture','external')), status TEXT NOT NULL, methods TEXT NOT NULL DEFAULT '[]', priority INTEGER NOT NULL DEFAULT 100, health TEXT NOT NULL DEFAULT 'up', active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, UNIQUE(store_id,name));
CREATE TABLE IF NOT EXISTS pay_rules(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, method TEXT, min_cents INTEGER NOT NULL DEFAULT 0, max_cents INTEGER, provider_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pay_policy(store_id TEXT PRIMARY KEY, max_retries INTEGER NOT NULL DEFAULT 2, retry_delay_min INTEGER NOT NULL DEFAULT 30, high_ticket_cents INTEGER, high_ticket_action TEXT NOT NULL DEFAULT 'review', updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS pay_routes(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, ref TEXT NOT NULL, provider_id TEXT, reason TEXT NOT NULL, amount_cents INTEGER NOT NULL, method TEXT NOT NULL, at TEXT NOT NULL, UNIQUE(store_id,ref));
CREATE TABLE IF NOT EXISTS webhook_endpoints(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, url TEXT NOT NULL, events TEXT NOT NULL DEFAULT '[]', fields TEXT NOT NULL DEFAULT '[]', secret_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS webhook_deliveries(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, endpoint_id TEXT NOT NULL, event TEXT NOT NULL, payload TEXT NOT NULL, signature TEXT NOT NULL, status TEXT NOT NULL, at TEXT NOT NULL);
`;
export const SCHEMA5F = `
CREATE TABLE IF NOT EXISTS store_site(store_id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, title TEXT NOT NULL DEFAULT '', description TEXT NOT NULL DEFAULT '', language TEXT NOT NULL DEFAULT 'pt-BR', preview_enabled INTEGER NOT NULL DEFAULT 0, preferences TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS site_pages(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, slug TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'institutional', published INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, UNIQUE(store_id,slug));
CREATE TABLE IF NOT EXISTS site_menus(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, items TEXT NOT NULL DEFAULT '[]', UNIQUE(store_id,name));
CREATE TABLE IF NOT EXISTS contact_messages(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, message TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new', at TEXT NOT NULL);
`;
export const SCHEMA5G = `
CREATE TABLE IF NOT EXISTS comm_templates(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, channel TEXT NOT NULL CHECK(channel IN ('email','push','whatsapp')), subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','approved')), version INTEGER NOT NULL DEFAULT 1, updated_at TEXT NOT NULL, UNIQUE(store_id,name));
CREATE TABLE IF NOT EXISTS comm_journeys(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, trigger_event TEXT NOT NULL, steps TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT 'transactional' CHECK(purpose IN ('transactional','marketing')), status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused')), created_at TEXT NOT NULL, UNIQUE(store_id,name));
CREATE TABLE IF NOT EXISTS comm_runs(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, journey_id TEXT NOT NULL, subject_key TEXT NOT NULL, email TEXT NOT NULL, ctx TEXT NOT NULL DEFAULT '{}', step_idx INTEGER NOT NULL, due_ms INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'pending', UNIQUE(journey_id,subject_key,step_idx));
CREATE TABLE IF NOT EXISTS comm_outbox(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, run_id TEXT, email TEXT NOT NULL, channel TEXT NOT NULL, template_id TEXT, subject TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS comm_optouts(store_id TEXT NOT NULL, email_norm TEXT NOT NULL, channel TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(store_id,email_norm,channel));
CREATE TABLE IF NOT EXISTS push_subscriptions(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, email_norm TEXT NOT NULL, endpoint TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(store_id,endpoint));
`;
export const SCHEMA5H = `
CREATE TABLE IF NOT EXISTS store_pixels(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, kind TEXT NOT NULL, pixel_id TEXT NOT NULL, events TEXT NOT NULL DEFAULT '[]', consent_required INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, UNIQUE(store_id,kind,pixel_id));
CREATE TABLE IF NOT EXISTS store_events(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, sid TEXT NOT NULL, type TEXT NOT NULL, sku TEXT NOT NULL DEFAULT '', value_cents INTEGER NOT NULL DEFAULT 0, utm_source TEXT NOT NULL DEFAULT '', utm_medium TEXT NOT NULL DEFAULT '', utm_campaign TEXT NOT NULL DEFAULT '', at_ms INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_store_events ON store_events(store_id, at_ms);
`;
export const SCHEMA5I = `
CREATE TABLE IF NOT EXISTS api_keys(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, store_id TEXT NOT NULL, name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL, scopes TEXT NOT NULL, expires_ms INTEGER, revoked INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at TEXT NOT NULL, last_used_ms INTEGER);
`;
export const SCHEMA5J = `
CREATE TABLE IF NOT EXISTS drop_suppliers(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('cj_fixture','cj_live')), status TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(store_id,name));
CREATE TABLE IF NOT EXISTS drop_map(store_id TEXT NOT NULL, sku TEXT NOT NULL, supplier_id TEXT NOT NULL, ext_id TEXT NOT NULL, ext_sku TEXT NOT NULL, cost_cents INTEGER NOT NULL, ship_cost_cents INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL, PRIMARY KEY(store_id,sku));
CREATE TABLE IF NOT EXISTS drop_policy(store_id TEXT PRIMARY KEY, min_margin_bps INTEGER NOT NULL DEFAULT 1500, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS drop_orders(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, order_id TEXT NOT NULL, supplier_id TEXT NOT NULL, status TEXT NOT NULL, items TEXT NOT NULL, cost_cents INTEGER NOT NULL, ext_ref TEXT, tracking TEXT, proposed_by TEXT NOT NULL, approved_by TEXT, at TEXT NOT NULL, UNIQUE(store_id,order_id,supplier_id));
`;
export const SCHEMA5K = `
CREATE TABLE IF NOT EXISTS kraken_settings(store_id TEXT PRIMARY KEY, retention_days INTEGER NOT NULL DEFAULT 30, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kraken_conversations(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, user_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, updated_ms INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS kraken_messages(id TEXT PRIMARY KEY, conv_id TEXT NOT NULL, store_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, tool TEXT, at_ms INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS kraken_proposals(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, conv_id TEXT, user_id TEXT NOT NULL, tool TEXT NOT NULL, input TEXT NOT NULL, preview TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','executed','rejected','failed')), result TEXT, created_ms INTEGER NOT NULL, decided_ms INTEGER);
`;
export const SCHEMA5L = `
CREATE TABLE IF NOT EXISTS plan_prices(id TEXT PRIMARY KEY, plan TEXT NOT NULL, version INTEGER NOT NULL, monthly_cents INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','approved','superseded')), owner_ref TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(plan,version));
CREATE TABLE IF NOT EXISTS billing_invoices(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, store_id TEXT NOT NULL, period TEXT NOT NULL, plan TEXT NOT NULL, amount_cents INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','paid','void')), due_ms INTEGER NOT NULL, paid_ms INTEGER, paid_ref TEXT, created_at TEXT NOT NULL, UNIQUE(store_id,period));
CREATE TABLE IF NOT EXISTS store_lifecycle(store_id TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('trial','active','past_due','grace','suspended','cancelled')), reason TEXT NOT NULL DEFAULT '', since_ms INTEGER NOT NULL, by TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS support_tickets(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, store_id TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('open','pending','resolved')), priority TEXT NOT NULL DEFAULT 'normal', created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS support_notes(id TEXT PRIMARY KEY, ticket_id TEXT NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL, internal INTEGER NOT NULL DEFAULT 0, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS op_announcements(id TEXT PRIMARY KEY, title TEXT NOT NULL, body TEXT NOT NULL, audience TEXT NOT NULL, status TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_governance(id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 1, credit_cap_ratio REAL NOT NULL DEFAULT 1, disabled_tools TEXT NOT NULL DEFAULT '[]', updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_usage(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, tool TEXT NOT NULL, credits INTEGER NOT NULL, at_ms INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS privacy_requests(id TEXT PRIMARY KEY, org_id TEXT NOT NULL, store_id TEXT NOT NULL, subject_email TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('export','erase')), status TEXT NOT NULL CHECK(status IN ('open','done','rejected')), created_by TEXT NOT NULL, created_at TEXT NOT NULL, done_at TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS privacy_settings(org_id TEXT PRIMARY KEY, dpo_contact TEXT NOT NULL DEFAULT '', log_retention_days INTEGER NOT NULL DEFAULT 365, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS checkout_library(id TEXT NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL, config TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','published')), min_plan TEXT NOT NULL DEFAULT 'corporate', created_by TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY(id,version));
CREATE TABLE IF NOT EXISTS store_domains(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, hostname TEXT NOT NULL UNIQUE, kind TEXT NOT NULL CHECK(kind IN ('subdomain','custom')), status TEXT NOT NULL CHECK(status IN ('pending_dns','verified','failed')), token TEXT NOT NULL, ssl_status TEXT NOT NULL DEFAULT 'none', created_at TEXT NOT NULL);
`;
export const SCHEMA5M = `
CREATE TABLE IF NOT EXISTS connector_instances(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, connector TEXT NOT NULL, status TEXT NOT NULL, scopes TEXT NOT NULL, secret_ref TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(store_id, connector));
CREATE TABLE IF NOT EXISTS connector_runs(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, instance_id TEXT NOT NULL, kind TEXT NOT NULL, event_id TEXT NOT NULL, status TEXT NOT NULL, payload_hash TEXT NOT NULL, report TEXT NOT NULL, at TEXT NOT NULL, UNIQUE(instance_id, event_id));
`;
export const SCHEMA5N = `
CREATE TABLE IF NOT EXISTS store_themes(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, family TEXT NOT NULL, preset TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS theme_pkg_versions(theme_id TEXT NOT NULL, version INTEGER NOT NULL, store_id TEXT NOT NULL, files TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('draft','saved','approved','published','archived')), note TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL, created_at TEXT NOT NULL, approved_by TEXT, approved_at TEXT, PRIMARY KEY(theme_id,version));
CREATE TABLE IF NOT EXISTS theme_active2(store_id TEXT PRIMARY KEY, theme_id TEXT NOT NULL, version INTEGER NOT NULL, prev_theme TEXT, prev_version INTEGER, changed_at TEXT NOT NULL, changed_by TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS theme_preview_tokens(token TEXT PRIMARY KEY, store_id TEXT NOT NULL, theme_id TEXT NOT NULL, version INTEGER NOT NULL, template TEXT NOT NULL, handle TEXT NOT NULL DEFAULT '', device TEXT NOT NULL, expires_ms INTEGER NOT NULL);
`;
export const SCHEMA5O = `
CREATE TABLE IF NOT EXISTS migration_runs(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, hash TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('dry_run','imported','rolled_back')), summary TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL, UNIQUE(store_id,hash,status));
CREATE TABLE IF NOT EXISTS migration_items(run_id TEXT NOT NULL, kind TEXT NOT NULL, ref_id TEXT NOT NULL, PRIMARY KEY(run_id,kind,ref_id));
CREATE TABLE IF NOT EXISTS store_redirects(store_id TEXT NOT NULL, from_path TEXT NOT NULL, to_path TEXT NOT NULL, code INTEGER NOT NULL DEFAULT 301, run_id TEXT, PRIMARY KEY(store_id,from_path));
CREATE TABLE IF NOT EXISTS migrated_orders(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, run_id TEXT NOT NULL, ext_id TEXT NOT NULL, email TEXT NOT NULL, total_cents INTEGER NOT NULL, status TEXT NOT NULL, placed_at TEXT NOT NULL, items TEXT NOT NULL, UNIQUE(store_id,ext_id));
`;
export const SCHEMA5P = `
CREATE TABLE IF NOT EXISTS referral_codes(org_id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, payout_key_hash TEXT, payout_key_hint TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS referral_rule(id INTEGER PRIMARY KEY CHECK(id=1), active INTEGER NOT NULL, bonus_cents INTEGER NOT NULL, hold_days INTEGER NOT NULL, owner_ref TEXT NOT NULL, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS referrals(id TEXT PRIMARY KEY, referrer_org TEXT NOT NULL, referred_org TEXT NOT NULL UNIQUE, status TEXT NOT NULL CHECK(status IN ('registered','qualified','released','paid','void')), bonus_cents INTEGER NOT NULL DEFAULT 0, qualified_ms INTEGER, release_ms INTEGER, paid_ref TEXT, created_at TEXT NOT NULL);
`;

// Pendencias integrais: opcoes de pagamento (parcelas/Pix), alertas, geografia do Live View, avaliacoes, biblioteca Master de temas,
// relatorios salvos, acesso protegido da vitrine, campanhas push (simuladas).
export const SCHEMA5Q = `
CREATE TABLE IF NOT EXISTS pay_options(store_id TEXT PRIMARY KEY, max_installments INTEGER NOT NULL DEFAULT 1, min_installment_cents INTEGER NOT NULL DEFAULT 500, monthly_rate_bps INTEGER NOT NULL DEFAULT 0, pix_discount_bps INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS attempt_meta(attempt_id TEXT PRIMARY KEY, store_id TEXT NOT NULL, installments INTEGER NOT NULL, installment_cents INTEGER NOT NULL, financed_total_cents INTEGER NOT NULL, interest_cents INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS store_alerts(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL, message TEXT NOT NULL, at TEXT NOT NULL, seen INTEGER NOT NULL DEFAULT 0, UNIQUE(store_id, kind, ref));
CREATE TABLE IF NOT EXISTS store_event_geo(event_id TEXT PRIMARY KEY, store_id TEXT NOT NULL, uf TEXT NOT NULL, at_ms INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_event_geo ON store_event_geo(store_id, at_ms);
CREATE TABLE IF NOT EXISTS review_meta(review_id TEXT PRIMARY KEY, store_id TEXT NOT NULL, source TEXT NOT NULL, origin TEXT NOT NULL DEFAULT '', origin_ref TEXT NOT NULL, run_id TEXT NOT NULL, verified INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL DEFAULT '', reviewed_at TEXT, UNIQUE(store_id, origin_ref));
CREATE TABLE IF NOT EXISTS review_imports(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, hash TEXT NOT NULL, summary TEXT NOT NULL, status TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS theme_library_admin(family TEXT NOT NULL, preset TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, min_plan TEXT NOT NULL DEFAULT 'free', featured INTEGER NOT NULL DEFAULT 0, note TEXT NOT NULL DEFAULT '', updated_by TEXT, updated_at TEXT, PRIMARY KEY(family, preset));
CREATE TABLE IF NOT EXISTS saved_reports(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL, config TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS store_access(store_id TEXT PRIMARY KEY, hash TEXT NOT NULL, salt TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS store_access_tokens(token_hash TEXT PRIMARY KEY, store_id TEXT NOT NULL, expires_ms INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS push_campaigns(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, url TEXT NOT NULL DEFAULT '', status TEXT NOT NULL, approved_by TEXT, created_by TEXT NOT NULL, created_at TEXT NOT NULL, result TEXT);
CREATE TABLE IF NOT EXISTS master_app_review(app_id TEXT PRIMARY KEY, status TEXT NOT NULL CHECK(status IN ('approved','suspended')), note TEXT NOT NULL DEFAULT '', updated_by TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS master_connector_switch(connector TEXT PRIMARY KEY, enabled INTEGER NOT NULL, note TEXT NOT NULL DEFAULT '', updated_by TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS oauth_clients(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, name TEXT NOT NULL, redirect_uris TEXT NOT NULL, scopes TEXT NOT NULL, revoked INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_codes(code_hash TEXT PRIMARY KEY, client_id TEXT NOT NULL, store_id TEXT NOT NULL, user_id TEXT NOT NULL, scopes TEXT NOT NULL, redirect_uri TEXT NOT NULL, challenge TEXT NOT NULL, expires_ms INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS oauth_tokens(key_id TEXT PRIMARY KEY, client_id TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS digital_file_urls(store_id TEXT NOT NULL, sku TEXT NOT NULL, url TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(store_id, sku));
CREATE TABLE IF NOT EXISTS cart_links(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, code TEXT NOT NULL UNIQUE, items TEXT NOT NULL, coupon TEXT, hits INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0, created_by TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS app_pins(store_id TEXT NOT NULL, app TEXT NOT NULL, position INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(store_id, app));
`;

export const SCHEMA5R = `
CREATE TABLE IF NOT EXISTS store_pay_messages(store_id TEXT PRIMARY KEY, decline_message TEXT NOT NULL DEFAULT '', review_message TEXT NOT NULL DEFAULT '', updated_by TEXT, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS credential_hints(org_id TEXT NOT NULL, name TEXT NOT NULL, version INTEGER NOT NULL, last4 TEXT NOT NULL, PRIMARY KEY(org_id, name, version));
CREATE TABLE IF NOT EXISTS account_recovery(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, issued_by TEXT NOT NULL, code_hash TEXT NOT NULL, expires_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, used_at INTEGER, created_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS idx_account_recovery_user ON account_recovery(user_id);
CREATE TABLE IF NOT EXISTS store_seat_grants(store_id TEXT PRIMARY KEY, extra INTEGER NOT NULL, note TEXT NOT NULL, granted_by TEXT NOT NULL, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS store_modalities(store_id TEXT NOT NULL, modality TEXT NOT NULL, declared_by TEXT NOT NULL, at TEXT NOT NULL, PRIMARY KEY(store_id, modality));
CREATE TABLE IF NOT EXISTS dashboard_prefs(store_id TEXT NOT NULL, user_id TEXT NOT NULL, guide_dismissed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(store_id, user_id));
`;

export const SCHEMA5S = `
CREATE TABLE IF NOT EXISTS store_subscriptions(store_id TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('free','awaiting_payment','active','trial','payment_pending','suspended','cancelled','expired')), plan TEXT NOT NULL DEFAULT 'free', demo_plan TEXT, demo_until_ms INTEGER, valid_until_ms INTEGER, authorization_ref TEXT, version INTEGER NOT NULL DEFAULT 1, updated_by TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS plan_requests(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, org_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('upgrade','downgrade')), from_plan TEXT NOT NULL, to_plan TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('requested','awaiting_payment','applied','rejected','cancelled')), reason TEXT NOT NULL DEFAULT '', idempotency_key TEXT, requested_by TEXT NOT NULL, created_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT, decision_reason TEXT, UNIQUE(store_id, idempotency_key));
CREATE INDEX IF NOT EXISTS idx_plan_requests_store ON plan_requests(store_id, created_at);
CREATE TABLE IF NOT EXISTS plan_changes(id TEXT PRIMARY KEY, at TEXT NOT NULL, actor TEXT NOT NULL, org_id TEXT NOT NULL, store_id TEXT NOT NULL, from_plan TEXT, to_plan TEXT, origin TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', request_id TEXT, prev_state TEXT, new_state TEXT, commercial INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS idx_plan_changes_store ON plan_changes(store_id, at);
CREATE TABLE IF NOT EXISTS commercial_grants(id TEXT PRIMARY KEY, store_id TEXT NOT NULL, org_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('promo','limit','exception')), plan TEXT, limits_json TEXT, reason TEXT NOT NULL, valid_from_ms INTEGER NOT NULL, valid_until_ms INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked')), granted_by TEXT NOT NULL, created_at TEXT NOT NULL, revoked_by TEXT, revoked_at TEXT);
CREATE TABLE IF NOT EXISTS billing_events(source TEXT NOT NULL, event_id TEXT NOT NULL, store_id TEXT, request_id TEXT, type TEXT, amount_cents INTEGER, outcome TEXT NOT NULL, received_at TEXT NOT NULL, PRIMARY KEY(source, event_id));
`;


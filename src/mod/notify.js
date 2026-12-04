// Notificacoes push, fixar aplicativos no menu e OAuth2 (codigo + PKCE) para aplicativos de terceiros (NAV-29, NUV-022, NUV-023, Q29).
// Push: campanha com aprovacao e confirmacao; envio SIMULADO (web push real exige chaves VAPID/servico: bloqueado). Respeita opt-out. OAuth: o token e uma
// chave de API de loja com escopos (mesmo modelo do modulo de chaves): nunca administrativa, expira em 1 h, revogavel por cliente.
import crypto from 'node:crypto';
import { register, registerPublic } from './router.js';
import { S, rec, bad, txt, int, oneOf, newId, nowIso, json, tx } from './kit.js';
import { PERMS, requireStorePerm } from '../tenancy.js';
import fs from 'node:fs';

const APPS = JSON.parse(fs.readFileSync(new URL('../../catalog/apps.json', import.meta.url), 'utf8')).apps;
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const b64u = (buf) => buf.toString('base64url');
const URL_OK = (u) => /^https:\/\/[^\s]{4,200}$/.test(u) || /^http:\/\/127\.0\.0\.1(:\d+)?\/[^\s]{0,200}$/.test(u) || /^\/[\w\-./]{0,198}$/.test(u);
const FORBIDDEN_SCOPES = ['staff.manage', 'finance.read', 'store.configure'];
const adminStore = (c) => { if (c.principal.apiKey) throw bad('FORBIDDEN'); return requireStorePerm(c.engine, c.principal, c.params.sid, 'staff.manage'); };

register([
  // ---- push (campanhas) ----
  ['POST', '/api/stores/:sid/push/campaigns', (c) => { const s = S(c, 'commerce.write', 'marketing'); const b = c.body; const url = b.url == null || b.url === '' ? '' : txt(b.url, 200, 'url'); if (url && !URL_OK(url)) throw bad('BAD_REQUEST', 'url');
    const id = newId('pcm'); c.engine.db.prepare("INSERT INTO push_campaigns(id,store_id,title,body,url,status,created_by,created_at) VALUES (?,?,?,?,?,'draft',?,?)").run(id, s.id, txt(b.title, 65, 'title'), txt(b.body, 240, 'body'), url, c.principal.id, nowIso()); rec(c, s, 'push.campaign.create', id); return { id, status: 'draft' }; }],
  ['GET', '/api/stores/:sid/push/campaigns', (c) => { const s = S(c, 'commerce.read', 'marketing'); const subs = c.engine.db.prepare('SELECT COUNT(*) n FROM push_subscriptions WHERE store_id=?').get(s.id).n;
    return { subscribers: subs, mode: 'simulado: web push real exige chaves VAPID e servico (bloqueado nesta fase)', items: c.engine.db.prepare('SELECT id,title,body,url,status,result,created_at createdAt FROM push_campaigns WHERE store_id=? ORDER BY created_at DESC').all(s.id).map((r) => ({ ...r, result: json(r.result, null) })) }; }],
  ['POST', '/api/stores/:sid/push/campaigns/:id/approve', (c) => { const s = S(c, 'commerce.write', 'marketing'); const r = c.engine.db.prepare('SELECT * FROM push_campaigns WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!r) throw bad('NOT_FOUND'); if (r.status !== 'draft') throw bad('CONFLICT', r.status);
    if (r.created_by === c.principal.id && !c.body.selfApprove) throw bad('FORBIDDEN', 'quem cria nao aprova'); c.engine.db.prepare("UPDATE push_campaigns SET status='approved', approved_by=? WHERE id=?").run(c.principal.id, r.id); rec(c, s, 'push.campaign.approve', r.id); return { id: r.id, status: 'approved' }; }],
  ['POST', '/api/stores/:sid/push/campaigns/:id/send', (c) => { const s = S(c, 'commerce.write', 'marketing'); const db = c.engine.db; const r = db.prepare('SELECT * FROM push_campaigns WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!r) throw bad('NOT_FOUND');
    if (r.status === 'sent') return { __status: 200, body: { id: r.id, status: 'sent', replayed: true, result: json(r.result, {}) } }; if (r.status !== 'approved') throw bad('CONFLICT', 'campanha precisa estar aprovada'); if (c.body.confirm !== true) throw bad('BAD_REQUEST', 'confirmacao explicita obrigatoria');
    let sent = 0; let optedOut = 0; for (const sub of db.prepare('SELECT * FROM push_subscriptions WHERE store_id=?').all(s.id)) { if (sub.email_norm && db.prepare("SELECT 1 FROM comm_optouts WHERE store_id=? AND email_norm=? AND channel IN ('push','all')").get(s.id, sub.email_norm)) { optedOut += 1; continue; } sent += 1; }
    const result = { recipients: sent, skippedOptOut: optedOut, delivery: 'queued_simulated', realDelivery: false, blocker: 'blocked_no_credentials (VAPID/servico de push)' }; db.prepare("UPDATE push_campaigns SET status='sent', result=? WHERE id=? AND status='approved'").run(JSON.stringify(result), r.id); rec(c, s, 'push.campaign.send', r.id, result); return { id: r.id, status: 'sent', result }; }],
  // ---- apps fixados no menu ----
  ['PUT', '/api/stores/:sid/apps-pins', (c) => { const s = S(c, 'commerce.write', 'apps'); const db = c.engine.db; const ids = Array.isArray(c.body.apps) ? c.body.apps : null; if (!ids || ids.length > 10) throw bad('BAD_REQUEST', 'apps (ate 10)');
    for (const a of ids) { if (!APPS.some((x) => x.id === a)) throw bad('BAD_REQUEST', `app desconhecido: ${a}`); if (!db.prepare("SELECT 1 FROM app_installs WHERE store_id=? AND app_id=? AND status IN ('enabled','disabled')").get(s.id, a)) throw bad('CONFLICT', `app nao instalado: ${a}`); }
    tx(db, () => { db.prepare('DELETE FROM app_pins WHERE store_id=?').run(s.id); ids.forEach((a, i) => db.prepare('INSERT INTO app_pins(store_id,app,position) VALUES (?,?,?)').run(s.id, a, i)); }); rec(c, s, 'apps.pins', s.id, { n: ids.length }); return { apps: ids }; }],
  ['GET', '/api/stores/:sid/apps-pins', (c) => { const s = S(c, 'commerce.read', 'apps'); return { apps: c.engine.db.prepare('SELECT app FROM app_pins WHERE store_id=? ORDER BY position').all(s.id).map((r) => ({ id: r.app, name: APPS.find((a) => a.id === r.app)?.name ?? r.app })) }; }],
  // ---- OAuth2 (codigo + PKCE S256) ----
  ['POST', '/api/stores/:sid/oauth/clients', (c) => { const s = adminStore(c); const b = c.body; const uris = (Array.isArray(b.redirectUris) ? b.redirectUris : []).slice(0, 5); if (!uris.length || uris.some((u) => typeof u !== 'string' || !/^(https:\/\/[^\s]{4,200}|http:\/\/127\.0\.0\.1(:\d+)?\/[^\s]{0,200})$/.test(u))) throw bad('BAD_REQUEST', 'redirectUris (https ou http://127.0.0.1)');
    const scopes = [...new Set((Array.isArray(b.scopes) ? b.scopes : []).map((x) => { if (!PERMS.includes(x) || FORBIDDEN_SCOPES.includes(x)) throw bad('BAD_REQUEST', `escopo nao permitido: ${x}`); return x; }))]; if (!scopes.length) throw bad('BAD_REQUEST', 'scopes');
    const id = `oc_${b64u(crypto.randomBytes(12))}`; c.engine.db.prepare('INSERT INTO oauth_clients(id,store_id,name,redirect_uris,scopes,created_by,created_at) VALUES (?,?,?,?,?,?,?)').run(id, s.id, txt(b.name, 60, 'name'), JSON.stringify(uris), JSON.stringify(scopes), c.principal.id, nowIso()); rec(c, s, 'oauth.client.create', id, { scopes }); return { clientId: id, redirectUris: uris, scopes, flow: 'authorization_code + PKCE (S256); cliente publico, sem segredo' }; }],
  ['GET', '/api/stores/:sid/oauth/clients', (c) => { const s = adminStore(c); return c.engine.db.prepare('SELECT id,name,redirect_uris,scopes,revoked,created_at FROM oauth_clients WHERE store_id=? ORDER BY created_at DESC').all(s.id).map((r) => ({ clientId: r.id, name: r.name, redirectUris: json(r.redirect_uris, []), scopes: json(r.scopes, []), revoked: Boolean(r.revoked), createdAt: r.created_at })); }],
  ['POST', '/api/stores/:sid/oauth/clients/:id/revoke', (c) => { const s = adminStore(c); const db = c.engine.db; const cl = db.prepare('SELECT * FROM oauth_clients WHERE store_id=? AND id=?').get(s.id, c.params.id); if (!cl) throw bad('NOT_FOUND');
    tx(db, () => { db.prepare('UPDATE oauth_clients SET revoked=1 WHERE id=?').run(cl.id); db.prepare('UPDATE api_keys SET revoked=1 WHERE id IN (SELECT key_id FROM oauth_tokens WHERE client_id=?)').run(cl.id); }); rec(c, s, 'oauth.client.revoke', cl.id); return { clientId: cl.id, revoked: true }; }],
  // consentimento do lojista (sessao + MFA no servidor): emite codigo de uso unico
  ['POST', '/api/stores/:sid/oauth/authorize', (c) => { const s = adminStore(c); const db = c.engine.db; const b = c.body; const cl = db.prepare('SELECT * FROM oauth_clients WHERE store_id=? AND id=? AND revoked=0').get(s.id, String(b.clientId)); if (!cl) throw bad('NOT_FOUND', 'cliente');
    if (!json(cl.redirect_uris, []).includes(b.redirectUri)) throw bad('BAD_REQUEST', 'redirectUri nao registrado'); const allowed = json(cl.scopes, []); const scopes = (Array.isArray(b.scopes) && b.scopes.length ? b.scopes : allowed); if (scopes.some((x) => !allowed.includes(x))) throw bad('BAD_REQUEST', 'escopo fora do registrado');
    if (typeof b.codeChallenge !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(b.codeChallenge)) throw bad('BAD_REQUEST', 'codeChallenge (S256, 43 caracteres)'); if (b.consent !== true) throw bad('BAD_REQUEST', 'consentimento explicito obrigatorio');
    const code = b64u(crypto.randomBytes(24)); db.prepare('INSERT INTO oauth_codes(code_hash,client_id,store_id,user_id,scopes,redirect_uri,challenge,expires_ms) VALUES (?,?,?,?,?,?,?,?)').run(sha(code), cl.id, s.id, c.principal.id, JSON.stringify(scopes), b.redirectUri, b.codeChallenge, c.engine.now() + 60_000); rec(c, s, 'oauth.authorize', cl.id, { scopes });
    return { code, state: b.state ?? null, redirectTo: `${b.redirectUri}${b.redirectUri.includes('?') ? '&' : '?'}code=${code}${b.state ? `&state=${encodeURIComponent(String(b.state))}` : ''}`, expiresInSeconds: 60 }; }],
]);
registerPublic([
  ['POST', '/api/oauth/token', (c) => { const b = c.body; const err = (code) => ({ __status: 400, body: { error: code } }); if (b.grant_type !== 'authorization_code') return err('unsupported_grant_type');
    const row = c.db.prepare('SELECT * FROM oauth_codes WHERE code_hash=?').get(sha(String(b.code ?? ''))); if (!row || row.used || row.expires_ms < c.engine.now() || row.client_id !== b.client_id || row.redirect_uri !== b.redirect_uri) return err('invalid_grant');
    if (b64u(crypto.createHash('sha256').update(String(b.code_verifier ?? '')).digest()) !== row.challenge) return err('invalid_grant');
    const cl = c.db.prepare('SELECT * FROM oauth_clients WHERE id=? AND revoked=0').get(row.client_id); if (!cl) return err('invalid_client'); if (!c.db.prepare('UPDATE oauth_codes SET used=1 WHERE code_hash=? AND used=0').run(row.code_hash).changes) return err('invalid_grant');
    const st = c.db.prepare('SELECT org_id FROM stores WHERE id=?').get(row.store_id); const token = `tck_${b64u(crypto.randomBytes(32))}`; const id = newId('key'); const ttl = 3600;
    c.db.prepare('INSERT INTO api_keys(id,org_id,store_id,name,key_hash,prefix,scopes,expires_ms,revoked,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,0,?,?)').run(id, st.org_id, row.store_id, `oauth:${cl.name}`.slice(0, 60), sha(token), token.slice(0, 10), row.scopes, c.engine.now() + ttl * 1000, row.user_id, nowIso());
    c.db.prepare('INSERT INTO oauth_tokens(key_id,client_id) VALUES (?,?)').run(id, cl.id); return { access_token: token, token_type: 'Bearer', expires_in: ttl, scope: json(row.scopes, []).join(' ') }; }],
]);
void int; void oneOf;

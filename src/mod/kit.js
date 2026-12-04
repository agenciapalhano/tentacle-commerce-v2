// Utilitarios comuns dos modulos comerciais (R01 continuidade): validacao, CSV, autorizacao por loja e auditoria.
// Toda rota de loja passa por loadStore (tenant + vinculo + permissao); permissoes extras (ex.: customers.export) via `extra`.
import { newId, nowIso } from '../db.js';
import { audit } from '../audit.js';
import { loadStore, needsMembership, profilePerms } from '../tenancy.js';

export const bad = (code, m, detail) => Object.assign(new Error(m ?? code), { code, ...(detail ? { detail } : {}) });
export { newId, nowIso };
export const txt = (v, max, f, { empty = false } = {}) => { if (typeof v !== 'string' || (!empty && !v.trim()) || v.length > max) throw bad('BAD_REQUEST', f); return v.trim(); };
export const int = (v, f, { min = 0, max = 1_000_000_000 } = {}) => { if (!Number.isInteger(v) || v < min || v > max) throw bad('BAD_REQUEST', f); return v; };
export const oneOf = (v, list, f) => { if (!list.includes(v)) throw bad('BAD_REQUEST', f); return v; };
export const slug = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80);
export const json = (v, d = null) => { try { return v == null ? d : JSON.parse(v); } catch { return d; } };
export const norm = (e) => String(e ?? '').trim().toLowerCase();
export const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

// area: catalog|orders|customers|shipping|payments|checkout|themes|marketing|settings ; action: commerce.read|commerce.write|commerce.refund
export const S = (c, action, area) => loadStore(c.engine, c.principal, c.params.sid, action, area);
// Permissao adicional de loja (ex.: customers.export): funcionario precisa tê-la no perfil; titular/membro legado passa ao ter passado em S().
export function extra(c, s, perm) {
  const db = c.engine.db;
  if (c.principal.apiKey) { if (!c.principal.apiKey.scopes.includes(perm)) throw Object.assign(new Error('forbidden:SCOPE_MISSING'), { code: 'FORBIDDEN' }); return; }
  if (!needsMembership(db, c.principal)) return;
  const m = db.prepare("SELECT profile FROM store_members WHERE store_id=? AND user_id=? AND status='active'").get(s.id, c.principal.id);
  if (!m || !profilePerms(db, s.org_id, m.profile).includes(perm)) { audit(db, { actor: c.principal.id, orgId: s.org_id, action: `perm.${perm}`, resource: s.id, decision: 'deny', reason: 'PERMISSION_MISSING', now: c.engine.now() }); throw Object.assign(new Error('forbidden:PERMISSION_MISSING'), { code: 'FORBIDDEN' }); }
}
export const rec = (c, s, action, resource, detail) => audit(c.engine.db, { actor: c.principal.id, orgId: s.org_id, action, resource: String(resource ?? s.id), decision: 'allow', ...(detail ? { detail } : {}), now: c.engine.now() });
export function tx(db, fn) { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch { /* ja encerrada */ } throw e; } }

// CSV: escape + neutralizacao de formulas (CSV injection) em celulas de texto.
export const csvCell = (v) => { let s = v == null ? '' : String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const toCsv = (rows, cols) => `${cols.join(',')}\n${rows.map((r) => cols.map((k) => csvCell(r[k])).join(',')).join('\n')}${rows.length ? '\n' : ''}`;
export function parseCsv(text, { max = 5000 } = {}) {
  const rows = []; let row = []; let cur = ''; let q = false; const s = String(text);
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some((x) => x !== '')) rows.push(row); row = []; if (rows.length > max + 1) throw bad('BAD_REQUEST', 'CSV_TOO_LARGE'); }
    else cur += ch;
  }
  row.push(cur); if (row.some((x) => x !== '')) rows.push(row);
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim()); return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}
export const csvOut = (name, text) => ({ __csv: text, __name: name });
export const paging = (q, def = 50) => ({ limit: Math.min(Math.max(parseInt(q.limit ?? def, 10) || def, 1), 200), offset: Math.max(parseInt(q.offset ?? 0, 10) || 0, 0) });

export const seoMeta = (preferences) => { let p = {}; try { p = typeof preferences === 'string' ? JSON.parse(preferences || '{}') : (preferences ?? {}); } catch { /* sem preferencias */ } const g = p.googleSiteVerification, i = p.seoImageUrl; return `${typeof g === 'string' && /^[A-Za-z0-9_-]{20,100}$/.test(g) ? `<meta name="google-site-verification" content="${g}">` : ''}${typeof i === 'string' && /^https:\/\/[^\s"'<>]+$/.test(i) && i.length <= 500 ? `<meta property="og:image" content="${i}">` : ''}`; };

// API HTTP + painel estatico. Autorizacao de servidor em toda rota; erros publicos sem diagnostico interno.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { authorize, assertAllowed } from './authz.js';
import { boardProjection } from './state.js';
import { newId } from './db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.join(here, 'web');
const MAX_BODY = 64 * 1024;

export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cache-Control': 'no-store',
});

const STATIC = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/draft.js': ['draft.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'] };

const STATUS = { BAD_REQUEST: 400, UNAUTHENTICATED: 401, FORBIDDEN: 403, NOT_FOUND: 404, CONFLICT: 409, LIMIT_EXCEEDED: 422 };
const MESSAGE = { BAD_REQUEST: 'Requisicao invalida.', UNAUTHENTICATED: 'Autenticacao necessaria.', FORBIDDEN: 'Acao nao autorizada.', NOT_FOUND: 'Recurso nao encontrado.', CONFLICT: 'Conflito com o estado atual do recurso.', LIMIT_EXCEEDED: 'Limite excedido.', INTERNAL: 'Erro interno. Informe o numero do incidente ao suporte.' };

export function createServer({ engine, tokens, background = true }) {
  let running = null;
  const kick = () => {
    if (running) return;
    running = engine.runUntilIdle().catch(() => {}).finally(() => { running = null; });
  };

  const send = (res, status, body, extra = {}) => {
    const data = typeof body === 'string' ? body : JSON.stringify(body);
    res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8', ...extra });
    res.end(data);
  };
  const fail = (res, code, corr, incidentId) => send(res, STATUS[code] ?? 500, { error: { code, message: MESSAGE[code] ?? MESSAGE.INTERNAL, correlation_id: corr, ...(incidentId ? { incident_id: incidentId } : {}) } });

  const readBody = (req) => new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error('too_large'), { code: 'BAD_REQUEST' })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(Object.assign(new Error('bad_json'), { code: 'BAD_REQUEST' })); } });
    req.on('error', reject);
  });

  const principalOf = (req) => {
    const m = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
    return m ? tokens.get(m[1]) ?? null : null;
  };

  // Recurso de outra organizacao e tratado como inexistente (sem enumeracao).
  const sessionFor = (principal, id, action = 'session.read') => {
    const s = engine.getSession(id);
    if (!s) throw Object.assign(new Error('nf'), { code: 'NOT_FOUND' });
    const a = authorize(principal, action, { orgId: s.org_id, projectId: s.project_id });
    if (!a.allowed) throw Object.assign(new Error(a.reason), { code: a.reason === 'CROSS_ORG' || a.reason === 'PROJECT_NOT_IN_SCOPE' ? 'NOT_FOUND' : 'FORBIDDEN' });
    return s;
  };
  const taskFor = (principal, taskId, action) => {
    const t = engine.getTask(taskId);
    if (!t) throw Object.assign(new Error('nf'), { code: 'NOT_FOUND' });
    sessionFor(principal, t.session_id, 'session.read');
    return t;
  };

  const handle = async (req, res) => {
    const corr = newId('corr');
    try {
      const url = new URL(req.url, 'http://localhost');
      const p = url.pathname;
      if (req.method === 'GET' && STATIC[p]) {
        const [file, type] = STATIC[p];
        res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': type });
        return res.end(fs.readFileSync(path.join(WEB, file)));
      }
      if (!p.startsWith('/api/')) return fail(res, 'NOT_FOUND', corr);
      const principal = principalOf(req);
      if (!principal) return fail(res, 'UNAUTHENTICATED', corr);

      if (req.method === 'GET' && p === '/api/me') return send(res, 200, { id: principal.id, orgId: principal.orgId, roles: principal.roles, kind: principal.kind, synthetic: Boolean(principal.synthetic) });

      if (req.method === 'GET' && p === '/api/sessions') {
        const rows = engine.db.prepare('SELECT id,project_id,title,target_env,provider_kind,created_at FROM sessions WHERE org_id=? ORDER BY created_at DESC').all(principal.orgId);
        return send(res, 200, rows.filter((r) => authorize(principal, 'session.read', { orgId: principal.orgId, projectId: r.project_id }).allowed));
      }

      if (req.method === 'POST' && p === '/api/sessions') {
        const b = await readBody(req);
        const out = engine.createSession({ principal, projectId: String(b.projectId ?? ''), title: typeof b.title === 'string' ? b.title.slice(0, 120) : 'Sessao', briefing: b.briefing, targetEnv: b.targetEnv, idempotencyKey: req.headers['idempotency-key'] });
        if (background) kick();
        return send(res, out.replayed ? 200 : 201, { ...out, correlation_id: corr });
      }

      let m = /^\/api\/sessions\/([\w]+)$/.exec(p);
      if (req.method === 'GET' && m) { sessionFor(principal, m[1]); return send(res, 200, boardProjection(engine.db, m[1])); }

      m = /^\/api\/sessions\/([\w]+)\/run$/.exec(p);
      if (req.method === 'POST' && m) {
        const s = sessionFor(principal, m[1]);
        assertAllowed(principal, 'engine.run', { orgId: s.org_id, projectId: s.project_id });
        if (background) kick();
        return send(res, 202, { accepted: true, correlation_id: corr });
      }

      m = /^\/api\/sessions\/([\w]+)\/cancel$/.exec(p);
      if (req.method === 'POST' && m) { sessionFor(principal, m[1]); engine.cancelSession(principal, m[1]); return send(res, 202, { accepted: true, correlation_id: corr }); }

      m = /^\/api\/tasks\/([\w:-]+)\/(approve|reject|reopen)$/.exec(p);
      if (req.method === 'POST' && m) {
        taskFor(principal, m[1]);
        const b = await readBody(req);
        const note = typeof b.note === 'string' ? b.note.slice(0, 500) : undefined;
        engine[m[2]](principal, m[1], { note });
        if (background) kick();
        return send(res, 200, { ok: true, correlation_id: corr });
      }

      m = /^\/api\/diagnostics\/([\w]+)$/.exec(p);
      if (req.method === 'GET' && m) {
        const d = engine.getDiagnostic(principal, m[1]);
        return d ? send(res, 200, d) : fail(res, 'NOT_FOUND', corr);
      }
      return fail(res, 'NOT_FOUND', corr);
    } catch (e) {
      if (STATUS[e.code]) return fail(res, e.code, corr);
      const incident = engine._restricted(`HTTP ${req.method} ${req.url} :: ${e.stack ?? e.message}`);
      return fail(res, 'INTERNAL', corr, incident);
    }
  };

  return http.createServer((req, res) => { handle(req, res); });
}

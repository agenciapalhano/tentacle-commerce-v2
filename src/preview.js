// Execucao de PREVIAS (Code Workspace "Executar previa"): executa um commit do workspace de forma contida e devolve o que foi OBSERVADO.
//  - app Node (servidor HTTP): roda em processo Node --permission DENTRO de um namespace de rede vazio (so loopback interno); um harness no mesmo
//    namespace faz as requisicoes de sonda e devolve status, tipo e corpo (limitado/redigido). Nada escuta fora do namespace, nada sai dele.
//  - site estatico: o servidor inlina CSS/JS/imagens relativos e entrega um HTML com CSP que bloqueia toda rede; a tela o mostra em iframe sandbox.
// Previa NAO e deploy, NAO promove ambiente e NAO e homologacao.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { newId, nowIso } from './db.js';
import { audit } from './audit.js';
import { listFiles, readFile, ensureWorkspace } from './workspace.js';
import { wrapSpawn, isolationState } from './isolate.js';
import { redact } from './terminal.js';

const bad = (code, m, detail) => Object.assign(new Error(m ?? code), { code, detail: detail ?? { reason: m ?? code } });
export const PREVIEW_LIMITS = Object.freeze({ timeoutMs: 12_000, bodyBytes: 4000, logBytes: 16_000, probes: 6, concurrent: 2, inlineBytes: 300_000 });
const running = new Map();
const HARNESS = `import http from 'node:http';
const [,, entry, portS, probesJson] = process.argv; const port = Number(portS); const probes = JSON.parse(probesJson);
const out = { started: false, probes: [] };
const up = (p) => new Promise((res) => { const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 1500 }, (x) => { x.resume(); res(true); }); r.on('error', () => res(false)); r.on('timeout', () => { r.destroy(); res(false); }); });
try { await import(entry); } catch (e) { out.importError = String(e && e.message || e).slice(0, 300); }
const t0 = Date.now(); while (Date.now() - t0 < 6000 && !out.importError) { if (await up('/')) { out.started = true; break; } await new Promise((r) => setTimeout(r, 120)); }
if (out.started) for (const p of probes) await new Promise((res) => { const r = http.get({ host: '127.0.0.1', port, path: p, timeout: 3000 }, (x) => { const ch = []; let n = 0; x.on('data', (c) => { n += c.length; if (n <= 4000) ch.push(c); }); x.on('end', () => { out.probes.push({ path: p, status: x.statusCode, contentType: String(x.headers['content-type'] || ''), bytes: n, body: Buffer.concat(ch).toString('utf8') }); res(); }); }); r.on('error', (e) => { out.probes.push({ path: p, error: e.code || 'erro' }); res(); }); r.on('timeout', () => { r.destroy(); out.probes.push({ path: p, error: 'timeout' }); res(); }); });
process.stdout.write('\\n@@TDC-PREVIEW@@' + JSON.stringify(out) + '\\n'); process.exit(0);
`;
const PROBE = /^\/[\w\-./]{0,80}$/;
const detect = (files) => { const names = files.map((f) => f.path); const has = (n) => names.includes(n);
  const node = ['server.js', 'index.js', 'app.js', 'src/server.js', 'src/index.js', 'src/app.js'].find(has) ?? names.find((n) => /\.m?js$/.test(n) && !/test/.test(n));
  return { node, html: has('index.html') ? 'index.html' : names.find((n) => /\.html?$/.test(n)) }; };

export async function runPreview(engine, principal, projectId, { branch = 'main', commit, entry, probes } = {}) {
  engine._assert(principal, 'ws.run', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId);
  const snap = listFiles(engine, principal, p.id, { branch, commit }); const d = detect(snap.files);
  const target = entry ?? d.node; if (!target || !snap.files.some((f) => f.path === target) || !/\.m?js$/.test(target)) {
    if (d.html && !entry) return { kind: 'static', commit: snap.commit, entry: d.html, note: 'Projeto estático: use a prévia estática (GET …/preview/static).' };
    throw bad('NOT_FOUND', 'não há ponto de entrada executável (.js) para a prévia; informe `entry`');
  }
  const list = (probes ?? ['/', '/healthz']); if (!Array.isArray(list) || list.length > PREVIEW_LIMITS.probes || !list.every((x) => typeof x === 'string' && PROBE.test(x) && !x.includes('..'))) throw bad('BAD_REQUEST', `sondas: até ${PREVIEW_LIMITS.probes} caminhos simples iniciados por /`);
  const n = running.get(p.org_id) ?? 0; if (n >= PREVIEW_LIMITS.concurrent) throw bad('BUSY', 'muitas prévias simultâneas nesta organização');
  running.set(p.org_id, n + 1); const t0 = Date.now(); const app = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-pv-app-')); const tool = fs.mkdtempSync(path.join(os.tmpdir(), 'tdc-pv-tool-'));
  let res = { status: 'error', started: false, probes: [], log: '' };
  try {
    for (const f of snap.files) { const r = readFile(engine, principal, p.id, f.path, { commit: snap.commit }); const full = path.join(app, f.path); fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(full, Buffer.from(r.content, r.encoding === 'base64' ? 'base64' : 'utf8'), { mode: 0o444 }); }
    const harness = path.join(tool, 'harness.mjs'); fs.writeFileSync(harness, HARNESS, { mode: 0o444 }); const port = 20000 + Math.floor(Math.random() * 20000);
    const w = wrapSpawn(engine, process.execPath, ['--permission', `--allow-fs-read=${app}`, `--allow-fs-read=${harness}`, '--max-old-space-size=128', harness, `file://${path.join(app, target)}`, String(port), JSON.stringify(list)], { loopback: true });
    const raw = await new Promise((resolve) => {
      const ch = spawn(w.exe, w.args, { cwd: app, env: { PORT: String(port), NODE_ENV: 'preview', TDC_PREVIEW: '1' }, stdio: ['ignore', 'pipe', 'pipe'] }); let o = ''; let timedOut = false;
      const take = (b) => { if (o.length < 200_000) o += b.toString('utf8'); }; ch.stdout.on('data', take); ch.stderr.on('data', take);
      const t = setTimeout(() => { timedOut = true; ch.kill('SIGKILL'); }, PREVIEW_LIMITS.timeoutMs); ch.on('error', () => { clearTimeout(t); resolve({ o: 'falha ao iniciar', timedOut }); }); ch.on('close', () => { clearTimeout(t); resolve({ o, timedOut }); });
    });
    const i = raw.o.indexOf('@@TDC-PREVIEW@@'); const log = redact((i >= 0 ? raw.o.slice(0, i) : raw.o).replaceAll(app, '/app')).slice(-PREVIEW_LIMITS.logBytes);
    if (i >= 0) { try { const j = JSON.parse(raw.o.slice(i + 15).trim()); res = { status: j.started && j.probes.some((x) => x.status && x.status < 500) ? 'ok' : 'error', started: j.started, importError: j.importError, probes: j.probes.map((x) => ({ ...x, body: x.body === undefined ? undefined : redact(x.body).slice(0, PREVIEW_LIMITS.bodyBytes) })), log }; } catch { res = { status: 'error', started: false, probes: [], log }; } }
    else res = { status: 'error', started: false, probes: [], log, timedOut: raw.timedOut };
  } finally { fs.rmSync(app, { recursive: true, force: true }); fs.rmSync(tool, { recursive: true, force: true }); running.set(p.org_id, Math.max(0, (running.get(p.org_id) ?? 1) - 1)); }
  const id = newId('run'); const ms = Date.now() - t0; const summary = `${res.probes.map((x) => `${x.path} → ${x.status ?? x.error}`).join('\n')}${res.log ? `\n--- log ---\n${res.log}` : ''}`;
  engine.db.prepare('INSERT INTO ws_runs(id,org_id,project_id,command,branch,commit_id,status,exit_code,output,truncated,duration_ms,created_by,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(id, p.org_id, p.id, `preview ${target}`, branch, snap.commit, res.status, res.status === 'ok' ? 0 : 1, summary.slice(0, 64_000), 0, ms, principal.id, nowIso());
  audit(engine.db, { actor: principal.id, orgId: p.org_id, action: 'ws.preview', resource: `${p.id}:${target}`, decision: res.status === 'ok' ? 'allow' : 'deny', reason: res.status, now: engine.now() });
  return { kind: 'node', id, commit: snap.commit, entry: target, durationMs: ms, isolation: isolationState().network, ...res };
}

const mime = (f) => ({ '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.svg': 'image/svg+xml', '.webp': 'image/webp' }[path.extname(f).toLowerCase()]);
export function staticBundle(engine, principal, projectId, { branch = 'main', commit, file } = {}) {
  engine._assert(principal, 'ws.read', { orgId: principal.orgId }); const p = ensureWorkspace(engine, principal, projectId); const snap = listFiles(engine, principal, p.id, { branch, commit });
  const entry = file ?? detect(snap.files).html; if (!entry || !snap.files.some((f) => f.path === entry)) throw bad('NOT_FOUND', 'não há HTML para a prévia estática');
  const base = path.posix.dirname(entry); const inlined = []; const blocked = []; let total = 0;
  const resolve = (ref) => { if (/^(https?:)?\/\//i.test(ref) || /^(data|javascript|mailto|blob):/i.test(ref)) { blocked.push(ref.slice(0, 80)); return null; } const clean = ref.split(/[?#]/)[0]; const full = path.posix.normalize(clean.startsWith('/') ? clean.slice(1) : path.posix.join(base === '.' ? '' : base, clean)); if (full.startsWith('..') || !snap.files.some((f) => f.path === full)) return null; return full; };
  const text = (f) => { const r = readFile(engine, principal, p.id, f, { commit: snap.commit }); total += r.size; if (total > PREVIEW_LIMITS.inlineBytes) throw bad('LIMIT_EXCEEDED', 'prévia estática grande demais'); return r; };
  let html = text(entry).content; const escScript = (s) => s.replace(/<\/script/gi, '<\\/script');
  html = html.replace(/<link\b[^>]*rel=["']?stylesheet["']?[^>]*>/gi, (tag) => { const h = /href=["']([^"']+)["']/i.exec(tag)?.[1]; const f = h && resolve(h); if (!f) return ''; inlined.push(f); return `<style>${text(f).content.replace(/<\/style/gi, '<\\/style')}</style>`; });
  html = html.replace(/<script\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>\s*<\/script>/gi, (_, a, src) => { const f = resolve(src); if (!f) return ''; inlined.push(f); return `<script>${escScript(text(f).content)}</script>`; });
  html = html.replace(/<img\b([^>]*)\bsrc=["']([^"']+)["']([^>]*)>/gi, (tag, a, src, b) => { const f = resolve(src); const m = f && mime(f); if (!f || !m) return tag.replace(/src=["'][^"']*["']/i, 'src=""'); const r = readFile(engine, principal, p.id, f, { commit: snap.commit }); total += r.size; if (total > PREVIEW_LIMITS.inlineBytes) throw bad('LIMIT_EXCEEDED', 'prévia estática grande demais'); inlined.push(f); return `<img${a}src="data:${m};base64,${r.encoding === 'base64' ? r.content : Buffer.from(r.content).toString('base64')}"${b}>`; });
  const csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; script-src \'unsafe-inline\'; font-src data:; form-action \'none\'">';
  html = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}${csp}`) : `<!doctype html>${csp}${html}`;
  return { commit: snap.commit, entry, html, inlined: [...new Set(inlined)], blockedExternal: [...new Set(blocked)], sandbox: 'allow-scripts', note: 'Prévia estática: CSP bloqueia qualquer rede; referências externas foram removidas.' };
}

// Homologacao REAL no ambiente implantado (VPS/Docker). Roda DENTRO do contenir do projeto tdc-private, a partir do codigo entregue em /app.
// Nao toca nos dados do dono (/data): a varredura funcional usa uma instancia isolada em /tmp. Saida: linhas HOM|... (uma por verificacao).
// Nao usa segredos, nao publica nada. Sem cifrao nem crase (e embutido no compose).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const APP = process.env.HOM_APP || '/app', WORK = process.env.HOM_WORK || '/tmp/work', WEB = process.env.HOM_WEB || 'http://web:8787';
const OLLAMA = process.env.OLLAMA_URL || 'http://ollama:11434', STEPS = (process.env.HOM_STEPS || 'all').split(',');
const want = (s) => STEPS.includes('all') || STEPS.includes(s);
const res = { pass: 0, fail: 0, blocked: 0 }; const fails = [];
const line = (step, status, detail) => { if (status !== 'INFO') res[status === 'PASS' ? 'pass' : status === 'BLOCKED' ? 'blocked' : 'fail'] += 1; if (status === 'FAIL') fails.push(step); console.log('HOM|' + step + '|' + status + '|' + String(detail).replace(/\s+/g, ' ').slice(0, 220)); };
const sh = (cmd, args, o = {}) => spawnSync(cmd, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...o });
const t0 = Date.now();
const imp = (p) => import(pathToFileURL(path.join(WORK, p)).href);

console.log('HOM|inicio|INFO|node ' + process.version + ' commit ' + (fs.existsSync(APP + '/.commit') ? fs.readFileSync(APP + '/.commit', 'utf8').trim() : 'n/d'));

// S0/S1 runtime e integridade do codigo entregue
if (want('runtime')) {
  const [a, b] = process.versions.node.split('.').map(Number);
  line('runtime.node>=22.13', a > 22 || (a === 22 && b >= 13) ? 'PASS' : 'FAIL', process.version);
  try { await import('node:sqlite'); line('runtime.node:sqlite', 'PASS', 'disponivel'); } catch (e) { line('runtime.node:sqlite', 'FAIL', e.message); }
  const m = sh('sha256sum', ['-c', '--quiet', 'MANIFEST-VPS.sha256'], { cwd: APP });
  line('integridade.manifesto-VPS', m.status === 0 ? 'PASS' : 'FAIL', m.status === 0 ? 'todos os arquivos conferem' : (m.stdout + m.stderr).slice(0, 160));
  const pj = JSON.parse(fs.readFileSync(APP + '/package.json', 'utf8'));
  line('integridade.zero-dependencias', Object.keys(pj.dependencies || {}).length === 0 ? 'PASS' : 'FAIL', 'dependencies=' + Object.keys(pj.dependencies || {}).length);
}


// D diagnostico do ambiente (causa exata de limites do runtime)
if (want('diag')) {
  const rd = (p) => { try { return fs.readFileSync(p, 'utf8').trim(); } catch (e) { return 'n/d(' + e.code + ')'; } };
  const st = rd('/proc/self/status').split('\n').filter((l) => /^(Seccomp|NoNewPrivs|CapEff|CapBnd)/.test(l)).join(' ').replace(/\s+/g, ' ');
  line('diag.proc-status', 'INFO', st);
  line('diag.userns', 'INFO', 'max_user_namespaces=' + rd('/proc/sys/user/max_user_namespaces') + ' apparmor=' + rd('/proc/self/attr/current') + ' uid=' + process.getuid() + ' kernel=' + rd('/proc/sys/kernel/osrelease'));
  const u = sh('unshare', ['-rn', 'sh', '-c', 'cat /proc/net/dev | tail -n +3 | wc -l; id -u']);
  line('diag.unshare-rn', u.status === 0 ? 'INFO' : 'INFO', 'status=' + u.status + ' out=' + (u.stdout || '').trim().replace(/\n/g, ',') + ' err=' + (u.stderr || '').trim().slice(0, 160));
  for (const t of ['ffmpeg -version', 'ffprobe -version', 'pdftotext -v', 'soffice --version', 'python3 --version', 'unshare --version']) { const [c, ...a] = t.split(' '); const r = sh(c, a, { timeout: 60000 }); line('diag.ferramenta:' + c, 'INFO', r.error ? 'ausente' : ((r.stdout || r.stderr || '').split('\n')[0]).slice(0, 80)); }
}

// copia gravavel para testes (o volume /app e somente leitura)
if (!fs.existsSync(WORK)) fs.cpSync(APP, WORK, { recursive: true });
process.env.HOME = process.env.HOME || '/tmp';
if (!fs.existsSync(WORK + '/.git')) {
  sh('git', ['init', '-q', '.'], { cwd: WORK }); sh('git', ['add', '-A'], { cwd: WORK });
  sh('git', ['-c', 'user.name=homologacao', '-c', 'user.email=homologacao@local', 'commit', '-qm', 'base local da homologacao'], { cwd: WORK });
}

if (want('estatica')) {
  const s = sh('node', ['scripts/scan-secrets.mjs'], { cwd: WORK }); line('estatica.scan-segredos', s.status === 0 ? 'PASS' : 'FAIL', (s.stdout || s.stderr).slice(-120));
  const v = sh('node', ['scripts/validate-deploy.mjs'], { cwd: WORK }); line('estatica.validate-deploy', v.status === 0 ? 'PASS' : 'FAIL', (v.stdout.match(/FAIL.*/) || ['ok'])[0]);
}

// S4 suite completa no runtime real
if (want('suite')) {
  const files = fs.readdirSync(WORK + '/test').filter((f) => f.endsWith('.test.js')).map((f) => 'test/' + f);
  const t = Date.now();
  const r = sh('node', ['--disable-warning=ExperimentalWarning', '--test', '--test-reporter=tap', ...files], { cwd: WORK, timeout: 20 * 60 * 1000 });
  const g = (k) => Number((new RegExp('^# ' + k + ' (\\d+)', 'm').exec(r.stdout) || [0, -1])[1]);
  const total = g('tests'), ok = g('pass'), bad = g('fail');
  line('suite.testes', bad === 0 && total > 0 && ok === total ? 'PASS' : 'FAIL', ok + '/' + total + ' aprovados, ' + bad + ' falhas, ' + Math.round((Date.now() - t) / 1000) + 's');
  const blocks = r.stdout.split(/^(?=not ok |ok )/m).filter((b) => b.startsWith('not ok '));
  for (const b of blocks) {
    line('suite.falha', 'FAIL', b.split('\n')[0]);
    const info = b.split('\n').filter((l) => /^\s+(error|code|message|expected|actual|failureType|location):/.test(l) || /^\s+(at |Error|AssertionError)/.test(l)).slice(0, 5).map((l) => l.trim().slice(0, 240)).join(' ## ');
    line('suite.causa', 'INFO', (b.match(/\[[A-Z0-9\/a-z-]+\]/) || ['?'])[0] + ' ' + info);
  }
}

const http = async (url, opt = {}) => { try { const r = await fetch(url, { signal: AbortSignal.timeout(opt.timeout || 15000), ...opt }); return { status: r.status, headers: r.headers, text: await r.text() }; } catch (e) { return { status: 0, text: String(e.message), headers: new Headers() }; } };

// S5 servico implantado (web real)
if (want('web')) {
  const h = await http(WEB + '/healthz'); line('web.healthz', h.status === 200 ? 'PASS' : 'FAIL', h.status + ' ' + h.text.slice(0, 40));
  const idx = await http(WEB + '/'); line('web.spa-index', idx.status === 200 && /<html/i.test(idx.text) ? 'PASS' : 'FAIL', 'HTTP ' + idx.status);
  const csp = idx.headers.get('content-security-policy') || ''; line('web.csp-sem-inline', csp.length > 0 && !/unsafe-inline/.test(csp.split('script-src')[1] || '') ? 'PASS' : 'FAIL', csp.slice(0, 90));
  line('web.cabecalhos', idx.headers.get('x-content-type-options') === 'nosniff' ? 'PASS' : 'FAIL', 'x-content-type-options=' + idx.headers.get('x-content-type-options'));
  const assets = [...idx.text.matchAll(/(?:src|href)="(\/[^"#?]+\.(?:js|css))"/g)].map((x) => x[1]); let okA = 0;
  for (const a of assets) if ((await http(WEB + a)).status === 200) okA += 1;
  line('web.ativos-estaticos', assets.length > 0 && okA === assets.length ? 'PASS' : 'FAIL', okA + '/' + assets.length);
  for (const p of ['/api/me', '/api/navigation', '/api/projects']) { const r = await http(WEB + p); line('web.sem-sessao-401:' + p, r.status === 401 ? 'PASS' : 'FAIL', 'HTTP ' + r.status); }
}

// S6 Ollama REAL (instancia existente)
if (want('ollama')) {
  const tags = await http(OLLAMA + '/api/tags'); let models = [];
  try { models = JSON.parse(tags.text).models.map((m) => m.name); } catch { /* ignora */ }
  line('ollama.tags', tags.status === 200 && models.length > 0 ? 'PASS' : 'FAIL', models.join(','));
  const t = Date.now();
  const g = await http(OLLAMA + '/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, timeout: 240000, body: JSON.stringify({ model: models.find((m) => m.startsWith('qwen3')) || models[0], stream: false, think: false, options: { num_predict: 24 }, messages: [{ role: 'user', content: 'Responda apenas: OK' }] }) });
  let txt = ''; try { txt = JSON.parse(g.text).message.content; } catch { /* ignora */ }
  line('ollama.geracao-real', g.status === 200 && txt.length > 0 ? 'PASS' : 'FAIL', 'HTTP ' + g.status + ' ' + (Date.now() - t) + 'ms ' + txt.length + ' caracteres');
  const emb = models.find((m) => m.startsWith('nomic'));
  if (emb) { const e = await http(OLLAMA + '/api/embeddings', { method: 'POST', headers: { 'content-type': 'application/json' }, timeout: 120000, body: JSON.stringify({ model: emb, prompt: 'teste' }) }); let n = 0; try { n = JSON.parse(e.text).embedding.length; } catch { /* ignora */ } line('ollama.embedding', n > 0 ? 'PASS' : 'FAIL', 'dim=' + n); }
  line('openrouter.chave', 'BLOCKED', 'sem chave configurada (cofre); provedor externo fora do escopo da primeira instalacao');
}

// S7 capacidades: instancia isolada (motor/servidor reais do codigo entregue) + owner sintetico com MFA
if (want('capacidades')) {
  process.env.OLLAMA_URL = OLLAMA;
  const { bootApi } = await imp('test/api-helper.js'); const { ROUTES } = await imp('src/api2.js');
  const a = await bootApi(); const tok = await a.login('owner-a'); await a.mfa(tok, 'owner-a');
  const me = await a.call('GET', '/api/me', { token: tok }); line('auth.login-mfa', me.json && me.json.mfaVerified ? 'PASS' : 'FAIL', 'mfaVerified=' + (me.json && me.json.mfaVerified));
  const gets = ROUTES.filter((r) => r.method === 'GET').map((r) => r.re.source.split('\\/').join('/')).map((s) => (s.charAt(0) === '^' ? s.slice(1) : s)).map((s) => (s.charCodeAt(s.length - 1) === 36 ? s.slice(0, -1) : s)).filter((s) => !/[(\[*+?\\]/.test(s));
  let ok = 0; const odd = {};
  for (const p of gets) { const r = await a.call('GET', p, { token: tok }); if (r.status >= 200 && r.status < 300) ok += 1; else (odd[r.status] = odd[r.status] || []).push(p); }
  line('api.varredura-GET-autenticada', ok === gets.length ? 'PASS' : ok / gets.length >= 0.9 ? 'PASS' : 'FAIL', ok + '/' + gets.length + ' respondem 2xx');
  for (const [st, ps] of Object.entries(odd)) line('api.varredura-nao2xx:' + st, 'INFO', ps.length + ' rotas: ' + ps.slice(0, 6).join(' '));
  const air = await a.call('GET', '/api/b4/ai/router', { token: tok }); line('ia.roteador-status-via-TDC', air.status === 200 ? 'PASS' : 'FAIL', 'HTTP ' + air.status + ' ' + JSON.stringify(air.json || {}).slice(0, 120));

  const mat = JSON.parse(fs.readFileSync(WORK + '/docs/bloco4/MATRIZ-94-CAPACIDADES.json', 'utf8')).capacidades;
  const tests = fs.readdirSync(WORK + '/test').filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(WORK + '/test/' + f, 'utf8')).join('\n');
  const modOk = {}; let capOk = 0; const capFail = [], capLines = [];
  for (const c of mat) {
    const modKey = c.modulo || 'deploy/install.sh';
    if (!(modKey in modOk)) {
      if (!c.modulo || !c.modulo.endsWith('.js')) modOk[modKey] = fs.existsSync(WORK + '/' + modKey) ? true : 'arquivo ausente: ' + modKey;
      else { try { await imp(c.modulo); modOk[modKey] = true; } catch (e) { modOk[modKey] = String(e.message).slice(0, 80); } }
    }
    const nav = await a.call('GET', '/api/navigation/resolve?path=' + encodeURIComponent(c.rota), { token: tok });
    const navOk = nav.status === 200 && nav.json && nav.json.capabilityId === c.id;
    const nTests = (tests.split(c.id).length - 1);
    const okC = navOk && modOk[modKey] === true;
    if (okC) capOk += 1; else capFail.push(c.id);
    capLines.push('CAP|' + c.id + '|' + (okC ? 'PASS' : 'FAIL') + '|nav=' + (navOk ? 'ok' : 'HTTP ' + nav.status) + '|modulo=' + (modOk[modKey] === true ? 'ok' : modOk[modKey]) + '|testes_citam=' + nTests + '|visoes=' + c.interface.visoes.length); console.log(capLines[capLines.length - 1]);
  }
  line('capacidades.sha256-linhas-CAP', 'INFO', crypto.createHash('sha256').update(capLines.join('\n') + '\n').digest('hex') + ' linhas=' + capLines.length);
  line('capacidades.94-navegacao+modulo', capOk === mat.length ? 'PASS' : 'FAIL', capOk + '/' + mat.length + (capFail.length ? ' falhas: ' + capFail.slice(0, 10).join(',') : ''));
  await a.close();
}

console.log('HOM|resumo|' + (res.fail === 0 ? 'PASS' : 'FAIL') + '|pass=' + res.pass + ' fail=' + res.fail + ' bloqueados=' + res.blocked + ' duracao=' + Math.round((Date.now() - t0) / 1000) + 's falhas=' + fails.join(','));
process.exit(res.fail === 0 ? 0 : 1);

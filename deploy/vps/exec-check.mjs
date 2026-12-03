// Autoverificacao do componente em execucao (mesmo uid, capabilities, seccomp e AppArmor do servico real). Saida: uma linha EXEC| por verificacao.
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
const svc = process.env.TDC_SERVICE || 'servico';
const rd = (p) => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
const st = Object.fromEntries(rd('/proc/self/status').split('\n').map((l) => l.split(':\t')).filter((a) => a.length === 2).map(([k, v]) => [k, v.trim()]));
const tools = {};
for (const [n, a] of [['ffmpeg', ['-version']], ['ffprobe', ['-version']], ['pdftotext', ['-v']], ['soffice', ['--version']], ['python3', ['--version']], ['unshare', ['--version']]]) {
  const r = spawnSync(n, a, { encoding: 'utf8', timeout: 60000 }); tools[n] = r.error ? 'AUSENTE' : ((r.stdout || r.stderr || '').split('\n')[0].replace(/ Copyright.*/, '').slice(0, 60));
}
const iso = await import('/app/src/isolate.js').then((m) => m.isolationState({ refresh: true })).catch((e) => ({ ok: false, note: String(e.message) }));
const ok = st.Seccomp === '2' && st.NoNewPrivs === '1' && /^0+$/.test(st.CapEff || 'x') && iso.ok === true && Object.values(tools).every((v) => v !== 'AUSENTE');
console.log('EXEC|' + svc + '|seguranca|' + (ok ? 'OK' : 'ATENCAO') + '|uid=' + process.getuid() + ' Seccomp=' + st.Seccomp + ' NoNewPrivs=' + st.NoNewPrivs + ' CapEff=' + st.CapEff + ' CapBnd=' + st.CapBnd + ' apparmor=' + rd('/proc/self/attr/current').trim());
console.log('EXEC|' + svc + '|isolamento-rede|' + (iso.ok ? 'OK' : 'FALHA') + '|' + iso.network + ' ' + (iso.method || '') + ' | ' + iso.note);
console.log('EXEC|' + svc + '|ferramentas|' + Object.entries(tools).map(([k, v]) => k + '=' + v).join('; '));

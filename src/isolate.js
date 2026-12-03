// Isolamento de rede REAL para processos de usuario (terminal, previas): namespace de rede proprio via `unshare -rn` (sem interfaces, sem DNS, sem rota).
// Falha FECHADO: se o kernel/ambiente nao permitir o namespace, a execucao e recusada (ISOLATION_UNAVAILABLE) a menos que o servidor configure
// explicitamente `isolation: 'best_effort'` (nesse caso o estado reportado diz "none"). `loopback:true` sobe apenas a interface lo DENTRO do namespace
// (necessario para a previa conversar com o app que ela mesma executa); nada sai do namespace.
import { spawnSync } from 'node:child_process';

const which = (n) => { const r = spawnSync('sh', ['-c', `command -v ${n}`], { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim() : n; };
const BIN = { unshare: which('unshare'), python3: which('python3') }; // caminhos absolutos: o processo filho roda com ambiente VAZIO (sem PATH)

const LO_UP = 'import os,sys,socket,fcntl,struct\ns=socket.socket(socket.AF_INET,socket.SOCK_DGRAM)\nf=struct.unpack("16sH14s",fcntl.ioctl(s,0x8913,struct.pack("16sH14s",b"lo",0,b"")))[1]\nfcntl.ioctl(s,0x8914,struct.pack("16sH14s",b"lo",f|1,b""))\nos.execvp(sys.argv[1],sys.argv[1:])';
let cached = null;
export function isolationState({ refresh = false } = {}) {
  if (cached && !refresh) return cached;
  const r = spawnSync(BIN.unshare, ['-rn', 'sh', '-c', 'test "$(cat /proc/net/dev | tail -n +3 | wc -l)" -le 1'], { timeout: 5000 });
  cached = r.status === 0 ? { ok: true, network: 'netns', method: 'unshare -rn', note: 'processo executado em namespace de rede vazio: sem interfaces externas, sem DNS, sem saída' } : { ok: false, network: 'none', method: null, note: 'namespace de rede indisponível neste ambiente (unshare -rn falhou)' };
  return cached;
}
export function wrapSpawn(engine, exe, args, { loopback = false } = {}) {
  const mode = engine?.isolation ?? 'required'; const st = isolationState();
  if (!st.ok) { if (mode === 'required') throw Object.assign(new Error('ISOLATION_UNAVAILABLE'), { code: 'ISOLATION_UNAVAILABLE', detail: { reason: 'o isolamento de rede não está disponível neste ambiente; a execução foi recusada (fail-closed)' } }); return { exe, args, isolated: false }; }
  return loopback ? { exe: BIN.unshare, args: ['-rn', BIN.python3, '-c', LO_UP, exe, ...args], isolated: true } : { exe: BIN.unshare, args: ['-rn', exe, ...args], isolated: true };
}

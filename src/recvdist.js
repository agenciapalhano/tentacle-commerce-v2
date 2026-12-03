// Recebimento de distribuicao privada (Bloco 4, item 03): fecha o ciclo distribuicao -> release -> promocao -> execucao no ambiente de destino.
// Valida assinatura HMAC do manifesto, SHA-256 de cada arquivo, destino coerente e limites; so entao cria o release imutavel,
// promove (regras de staging/janela/MFA do registry) e inicia o app contido. Nada e executado antes de todas as verificacoes.
import crypto from 'node:crypto';
import { readZip } from './themezip.js';
import { verifyManifest } from './distribution.js';
import { createRelease, startRuntime } from './runtime.js';
import { promote } from './registry.js';
import { bad, aud, need } from './kit.js';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
function storedData(buf, e) {
  need(e.method === 0, 'BAD_REQUEST', 'distribuição deve usar entradas sem compressão'); need(buf.readUInt32LE(e.lho) === 0x04034b50, 'BAD_REQUEST', 'ZIP inválido');
  const start = e.lho + 30 + buf.readUInt16LE(e.lho + 26) + buf.readUInt16LE(e.lho + 28); need(start + e.csize <= buf.length, 'BAD_REQUEST', 'ZIP truncado'); return buf.subarray(start, start + e.csize);
}
export async function receiveDistribution(engine, principal, { zipBase64, entry, operationId } = {}) {
  need(typeof zipBase64 === 'string' && /^[A-Za-z0-9+/]*={0,2}$/.test(zipBase64), 'BAD_REQUEST', 'pacote deve ser base64'); const buf = Buffer.from(zipBase64, 'base64');
  const entries = readZip(buf); const meta = entries.find((x) => x.name === 'TDC-DISTRIBUTION.json'); need(meta, 'BAD_REQUEST', 'pacote sem TDC-DISTRIBUTION.json');
  let doc; try { doc = JSON.parse(storedData(buf, meta).toString('utf8')); } catch (e) { if (e.code) throw e; throw bad('BAD_REQUEST', 'metadados ilegíveis'); }
  if (!verifyManifest(engine, doc.manifest, doc.signature)) { aud(engine, principal, 'dist.receive', 'assinatura', 'deny', 'SIGNATURE_INVALID'); throw bad('DIST_INTEGRITY', 'assinatura do manifesto inválida: pacote adulterado ou de outra instalação'); }
  const man = JSON.parse(doc.manifest); need(man.format === 'tdc-distribution/1', 'BAD_REQUEST', 'formato desconhecido');
  const pr = engine.db.prepare('SELECT id, org_id FROM projects WHERE id=?').get(man.projectId); need(pr && pr.org_id === principal.orgId, 'NOT_FOUND', 'projeto de destino não encontrado');
  const files = {}; const byName = new Map(entries.map((x) => [x.name, x]));
  for (const f of man.files) {
    const e = byName.get(`files/${f.path}`); if (!e) { aud(engine, principal, 'dist.receive', f.path, 'deny', 'FILE_MISSING'); throw bad('DIST_INTEGRITY', `arquivo ausente no pacote: ${f.path}`); }
    const d = storedData(buf, e); if (sha(d) !== f.sha256) { aud(engine, principal, 'dist.receive', f.path, 'deny', 'FILE_HASH'); throw bad('DIST_INTEGRITY', `SHA-256 divergente: ${f.path}`); }
    const t = d.toString('utf8'); need(Buffer.from(t, 'utf8').equals(d), 'UNSAFE_INPUT', `arquivo binário não suportado no runtime: ${f.path}`); files[f.path] = t;
  }
  const main = entry ?? ['server.mjs', 'index.mjs', 'app.mjs', 'index.js', 'server.js'].find((n) => n in files); need(main && main in files, 'BAD_REQUEST', 'informe o arquivo de entrada (entry)');
  const environment = man.targetEnv; const version = `dist-${String(man.commit).slice(0, 12)}`;
  let rel; try { rel = createRelease(engine, principal, pr.id, { version, entry: main, files }); } catch (e) { if (e.code !== 'CONFLICT') throw e; rel = { version, replayed: true }; }
  promote(engine, principal, { projectId: pr.id, environment, version, operationId: operationId ?? `recv-${man.commit.slice(0, 12)}-${environment}` });
  const rt = await startRuntime(engine, principal, pr.id, environment);
  aud(engine, principal, 'dist.receive', `${pr.id}@${version}->${environment}`); return { projectId: pr.id, environment, version, files: man.files.length, replayed: !!rel.replayed, runtime: rt };
}

'use strict';
// Loader de uso unico: recebe UM pacote por HTTPS (certificado autoassinado, chave publica fixada pelo emissor),
// autentica por segredo descartavel, confere SHA-256 + manifesto e so entao extrai no volume. Sem download, sem token.
// Sem dependencias npm. Nao usa cifrao nem crase (e embutido no compose).
const https = require('https'), fs = require('fs'), crypto = require('crypto'), cp = require('child_process');
const APP = process.env.APP_DIR || '/app', DATA = process.env.DATA_DIR || '/data', TMP = process.env.TMP_DIR || '/tmp';
const PORT = Number(process.env.LOADER_PORT || 8799), TTL_MIN = Number(process.env.LOADER_TTL_MIN || 40);
const SEC = process.env.RECV_SECRET || '', WANT = (process.env.TDC_PKG_SHA256 || '').toLowerCase(), COMMIT = process.env.TDC_COMMIT || '';
const MARK = APP + '/.commit', UPATH = process.env.LOADER_PATH || '/upload', TLS = process.env.LOADER_TLS !== '0';
if (typeof process.getuid === 'function' && process.getuid() === 0) { try { fs.chownSync(DATA, 1000, 1000); } catch (e) { console.log('chown ' + DATA + ': ' + e.message); } }
if (fs.existsSync(MARK) && fs.readFileSync(MARK, 'utf8').trim() === COMMIT) { console.log('codigo ja carregado: ' + COMMIT + ' (sem novo envio)'); process.exit(0); }
if (SEC.length < 32 || WANT.length !== 64 || /[^0-9a-f]/.test(WANT) || !COMMIT) { console.log('configuracao ausente (RECV_SECRET/TDC_PKG_SHA256/TDC_COMMIT)'); process.exit(1); }
let key, cert, pin = 'n/a';
if (TLS) {
  cp.execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', TMP + '/k.pem', '-out', TMP + '/c.pem', '-days', '2', '-subj', '/CN=tdc-loader'], { stdio: 'ignore' });
  key = fs.readFileSync(TMP + '/k.pem'); cert = fs.readFileSync(TMP + '/c.pem');
  pin = crypto.createHash('sha256').update(new crypto.X509Certificate(cert).publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
}
const secH = crypto.createHash('sha256').update(SEC).digest();
let attempts = 0;
const handler = (req, res) => {
  const reply = (c, o) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const auth = String(req.headers.authorization || '');
  const given = crypto.createHash('sha256').update(auth.startsWith('Bearer ') ? auth.slice(7) : '').digest();
  if (!crypto.timingSafeEqual(given, secH)) { req.resume(); return reply(401, { erro: 'nao autorizado' }); }
  if (req.method !== 'PUT' || req.url !== UPATH) { req.resume(); return reply(404, { erro: 'rota' }); }
  const len = Number(req.headers['content-length'] || 0);
  if (!len || len > 128 * 1024 * 1024) { req.resume(); return reply(413, { erro: 'tamanho' }); }
  if (++attempts > 5) { req.resume(); reply(429, { erro: 'tentativas esgotadas' }); return setTimeout(() => process.exit(1), 200); }
  const out = fs.createWriteStream(TMP + '/pkg.tgz'), h = crypto.createHash('sha256'); let n = 0;
  req.on('data', (c) => { n += c.length; h.update(c); }); req.pipe(out);
  out.on('finish', () => {
    const got = h.digest('hex');
    if (got !== WANT) return reply(422, { erro: 'sha256 divergente', recebido: got });
    try {
      const list = cp.execFileSync('tar', ['-tzf', TMP + '/pkg.tgz'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\n').filter(Boolean);
      if (list.some((p) => p.startsWith('/') || p.split('/').includes('..'))) throw new Error('caminho inseguro no pacote');
      cp.execFileSync('tar', ['-xzf', TMP + '/pkg.tgz', '-C', APP, '--no-same-owner']);
      cp.execFileSync('sha256sum', ['-c', '--quiet', 'MANIFEST-VPS.sha256'], { cwd: APP });
      const pj = JSON.parse(fs.readFileSync(APP + '/package.json', 'utf8'));
      if (Object.keys(pj.dependencies || {}).length) throw new Error('dependencias npm presentes');
      fs.writeFileSync(MARK, COMMIT + '\n');
      reply(200, { ok: true, sha256: got, bytes: n, arquivos: list.length });
      console.log('PACOTE_RECEBIDO_E_VERIFICADO sha256=' + got + ' bytes=' + n + ' entradas=' + list.length);
      setTimeout(() => process.exit(0), 300);
    } catch (e) { reply(500, { erro: String(e.message).slice(0, 200) }); }
  });
};
const srv = TLS ? https.createServer({ key, cert }, handler) : require('http').createServer(handler);
srv.listen(PORT, '0.0.0.0', () => console.log('LOADER_PRONTO tls=' + TLS + ' pin=' + pin + ' porta=' + PORT + ' validade_min=' + TTL_MIN));
setTimeout(() => { console.log('loader expirou sem pacote'); process.exit(1); }, TTL_MIN * 60 * 1000);

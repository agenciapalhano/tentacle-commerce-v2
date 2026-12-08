import test from 'node:test';import assert from 'node:assert/strict';import https from 'node:https';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {execFileSync} from 'node:child_process';
import {mtlsTransport} from '../src/connectors/http.js';
const hasOpenssl=(()=>{try{execFileSync('openssl',['version']);return true;}catch{return false;}})();
test('mTLS: o transporte apresenta o certificado cliente; sem certificado o servidor recusa',{skip:!hasOpenssl},async()=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'mtls-'));const sh=(...a)=>execFileSync('openssl',a,{cwd:d,stdio:'pipe'});
 sh('req','-x509','-newkey','rsa:2048','-nodes','-keyout','s.key','-out','s.crt','-days','1','-subj','/CN=localhost','-addext','subjectAltName=DNS:localhost,IP:127.0.0.1');
 sh('req','-x509','-newkey','rsa:2048','-nodes','-keyout','c.key','-out','c.crt','-days','1','-subj','/CN=cliente');
 sh('pkcs12','-export','-inkey','c.key','-in','c.crt','-out','c.p12','-passout','pass:');
 const srv=https.createServer({key:fs.readFileSync(path.join(d,'s.key')),cert:fs.readFileSync(path.join(d,'s.crt')),ca:fs.readFileSync(path.join(d,'c.crt')),requestCert:true,rejectUnauthorized:true},(q,r)=>{let b='';q.on('data',c=>b+=c);q.on('end',()=>{r.setHeader('content-type','application/json');r.end(JSON.stringify({cn:q.socket.getPeerCertificate().subject.CN,method:q.method,echo:b,auth:q.headers.authorization}));});});
 await new Promise(r=>srv.listen(0,'127.0.0.1',r));const url=`https://localhost:${srv.address().port}/oauth/token`;const ca=fs.readFileSync(path.join(d,'s.crt'));
 try{
  const t=mtlsTransport({pfx:fs.readFileSync(path.join(d,'c.p12')),passphrase:'',ca});const res=await t(url,{method:'POST',headers:{Authorization:'Basic x','Content-Type':'application/json'},body:'{"grant_type":"client_credentials"}'});
  const j=await res.json();assert.equal(res.status,200);assert.deepEqual([j.cn,j.method,j.echo,j.auth],['cliente','POST','{"grant_type":"client_credentials"}','Basic x']);
  const anon=https.request(url,{ca,method:'GET'});await assert.rejects(new Promise((ok,no)=>{anon.on('response',ok);anon.on('error',no);anon.end();}));
  assert.throws(()=>mtlsTransport({}),{code:'EXTERNAL_BLOCKED'});
  await assert.rejects(mtlsTransport({pfx:fs.readFileSync(path.join(d,'c.p12')),ca})('http://localhost/x',{}),{code:'BAD_REQUEST'});
 }finally{srv.close();fs.rmSync(d,{recursive:true,force:true});}
});

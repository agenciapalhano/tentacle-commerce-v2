import test from 'node:test';import assert from 'node:assert/strict';
import {originalImageUrl,verifyWebp,fetchOriginalWebp} from '../src/source-media-r13.js';
const u='https://dcdn-us.mitiendanube.com/stores/006/846/847/products/img-1024-1024.webp';
const bytes=Buffer.from('5249464612000000574542505650384c050000002f0000000000','hex');
test('R13 mídia: somente origem e resolução inventariadas',()=>{assert.equal(originalImageUrl(u).href,u);for(const x of [u+'?a=1',u.replace('006/846/847','000/000/000'),u.replace('dcdn-us.mitiendanube.com','example.com'),u.replace('1024-1024','480-0')])assert.throws(()=>originalImageUrl(x),{code:'BAD_REQUEST'});});
test('R13 mídia: hash, contêiner e limite de dados',()=>{assert.equal(verifyWebp(bytes).size,26);assert.throws(()=>verifyWebp(bytes,'0'.repeat(64)),{code:'BAD_REQUEST'});assert.throws(()=>verifyWebp(bytes.subarray(0,-1)),{code:'BAD_REQUEST'});});
test('R13 mídia: transporte recebe URL original, rejeita HTML e não segue redirect',async()=>{let seen=0;const got=await fetchOriginalWebp(u,async(url,opt)=>{seen++;assert.equal(url,u);assert.equal(opt.redirect,'error');return new Response(bytes,{headers:{'content-type':'image/webp'}});});assert.equal(seen,1);assert.deepEqual(got.bytes,bytes);await assert.rejects(fetchOriginalWebp(u,async()=>new Response('<html>',{headers:{'content-type':'text/html'}})),{code:'BAD_REQUEST'});});

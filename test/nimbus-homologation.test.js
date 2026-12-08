import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {bootApi} from './api-helper.js';
import {permFor,BUILTIN_PROFILES} from '../src/tenancy.js';
import {productDraft,pricePayload,couponDraft} from '../admin-nimbus/operations-contracts.mjs';
test('R06: marketing usa capacidade existente, sem conceder a catálogo ou suporte',()=>{
 assert.equal(permFor('marketing','commerce.read'),'marketing.write');
 assert.equal(permFor('marketing','commerce.write'),'marketing.write');
 assert.ok(BUILTIN_PROFILES.admin.permissions.includes('marketing.write'));
 assert.ok(!BUILTIN_PROFILES.catalog.permissions.includes('marketing.write'));
 assert.ok(!BUILTIN_PROFILES.support.permissions.includes('marketing.write'));
});
test('R06: 14 centrais, operações, isolamento e prévia; banco em memória',async()=>{
 const a=await bootApi({envOpts:{dbFile:':memory:'}});
 const prev=process.env.COMMERCE_NIMBUS_PREVIEW, env=process.env.TDC_ENV;
 try{
  const token=await a.login('owner-a'),other=await a.login('owner-b'),viewer=await a.login('viewer-a');
  assert.ok(token&&other&&viewer);
  assert.equal((await a.mfa(token,'owner-a')).status,200);
  const call=async(method,url,body,expected=200,t=token)=>{
   const r=await a.call(method,url,{token:t,body});assert.equal(r.status,expected,method+' '+url);return r.json;
  };
  const s=await call('POST','/api/stores',{name:'Homologação R06 sintética',environment:'sandbox'},201),base='/api/stores/'+s.id;
  const resources=['dashboard','orders?limit=50&offset=0','products','customers?limit=50&offset=0','theme-engine/themes','payments/providers','shipping/carriers','checkout/layouts','promotions','reports/sales','connectors/catalog','settings','kraken/conversations','migration/runs','theme-engine/library','shipping/zones','me'];
  for(const p of resources)await call('GET',base+'/'+p);
  for(const p of resources){await call('GET',base+'/'+p,undefined,404,other);assert.equal((await a.call('GET',base+'/'+p)).status,401);}
  const p=await call('POST',base+'/products',productDraft({sku:'QA-R06',title:'Produto sintético',price:'12,34',stock:'3'}),201);
  assert.equal(p.status,'draft');assert.equal(p.priceCents,1234);
  const patch=pricePayload(p,'15,00',{[p.variants[0].sku]:'15,00'});
  await call('PUT',base+'/products/'+p.id+'/prices',patch);
  await call('PUT',base+'/products/'+p.id+'/prices',patch,409);
  await call('PUT',base+'/products/'+p.id+'/prices',patch,403,viewer);
  const saved=await call('GET',base+'/products/'+p.id);
  assert.equal(saved.priceCents,1500);assert.equal(saved.variants[0].stock,3);assert.equal(saved.status,'draft');
  const promo=await a.call('POST',base+'/promotions',{token,body:couponDraft({name:'Cupom sintético',code:'QA-R06',kind:'percent',value:'10'})});
  assert.ok([200,201].includes(promo.status),String(promo.status));assert.equal(promo.json.status,'draft');
  assert.equal((await call('GET',base+'/promotions'))[0].status,'draft');
  const site=await call('GET',base+'/site');assert.ok(!site||site.published===false);
  assert.equal((await call('GET',base+'/orders?limit=50')).total,0);
  process.env.COMMERCE_NIMBUS_PREVIEW='1';process.env.TDC_ENV='production';
  assert.notEqual((await a.call('GET','/loja-nimbus')).status,200);
  process.env.TDC_ENV='sandbox';process.env.COMMERCE_NIMBUS_PREVIEW='0';
  assert.notEqual((await a.call('GET','/loja-nimbus')).status,200);
  if(process.env.COMMERCE_REQUIRE_NIMBUS_BUILD==='1'){
   process.env.COMMERCE_NIMBUS_PREVIEW='1';
   for(const p of ['/loja-nimbus','/loja-nimbus/app.js','/loja-nimbus/app.css']){
    const r=await a.call('GET',p);assert.equal(r.status,200,p);assert.match(r.headers.get('x-robots-tag')??'',/noindex/);assert.ok(r.text.length>0);
   }
  }
 }finally{
  if(prev===undefined)delete process.env.COMMERCE_NIMBUS_PREVIEW;else process.env.COMMERCE_NIMBUS_PREVIEW=prev;
  if(env===undefined)delete process.env.TDC_ENV;else process.env.TDC_ENV=env;
  await a.close();a.db.close();fs.rmSync(a.workRoot,{recursive:true,force:true});
 }
});

test('R19: Nimbus privado tem entrada unica e bloqueia ativos administrativos antigos',async()=>{const prev=process.env.COMMERCE_NIMBUS_PREVIEW,env=process.env.TDC_ENV;const a=await bootApi({envOpts:{dbFile:':memory:'}});const nd=(await import('node:url')).fileURLToPath(new URL('../src/web/nimbus-admin/',import.meta.url)),stub=nd+'index.html',had=fs.existsSync(stub);try{process.env.COMMERCE_NIMBUS_PREVIEW='1';process.env.TDC_ENV='sandbox';if(!had){assert.equal((await a.call('GET','/loja')).status,200,'sem bundle compilado o painel anterior continua acessivel');fs.mkdirSync(nd,{recursive:true});fs.writeFileSync(stub,'<!doctype html>');}for(const p of ['/','/loja','/loja/produtos','/loja.html','/painel','/v2/painel.html','/tdc','/index.html']){const r=await fetch(a.base+p,{redirect:'manual'});assert.equal(r.status,302,p);assert.equal(r.headers.get('location'),'/loja-nimbus',p);}for(const p of ['/loja.js','/loja-ext6.js','/loja.css','/v2/core.js','/v2/visual-main.js','/parceiros.html'])assert.equal((await a.call('GET',p)).status,404,p);assert.equal((await a.call('GET','/healthz')).status,200);process.env.COMMERCE_NIMBUS_PREVIEW='0';assert.equal((await a.call('GET','/loja')).status,200);}finally{if(!had){fs.rmSync(stub,{force:true});try{fs.rmdirSync(nd)}catch{}}if(prev===undefined)delete process.env.COMMERCE_NIMBUS_PREVIEW;else process.env.COMMERCE_NIMBUS_PREVIEW=prev;if(env===undefined)delete process.env.TDC_ENV;else process.env.TDC_ENV=env;await a.close();a.db.close();fs.rmSync(a.workRoot,{recursive:true,force:true});}});

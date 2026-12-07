import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {bootApi} from './api-helper.js';
import {createApi} from '../admin-nimbus/api.mjs';
test('R07: adaptador Nimbus sobre HTTP real, dados sintéticos, rastreio não muda estado e pré-análise não importa',async()=>{
 const a=await bootApi({envOpts:{dbFile:':memory:'}});
 try{
  const api=createApi((p,o)=>fetch(a.base+p,o));await api.login('owner-a',a.pw);
  const token=await a.login('owner-a');await a.mfa(token,'owner-a');
  const s=await a.call('POST','/api/stores',{token,body:{name:'R07 sintética',environment:'sandbox'}});assert.equal(s.status,201);
  const sid=s.json.id,b='/api/stores/'+sid;
  assert.equal(await api.get(b+'/site'),null);
  await api.write('POST',b+'/products',{sku:'QA-R07',title:'Produto teste',priceCents:1000,status:'draft',variants:[{sku:'QA-R07-A',option:'A',priceCents:1000,stock:10}]});
  const p=(await api.get(b+'/products'))[0];assert.equal(p.status,'draft');
  // Ativação e pagamento EXCLUSIVAMENTE de fixture neste banco sintético, para testar o estado do pedido.
  assert.equal((await a.call('PUT',b+'/products/'+p.id,{token,body:{...p,status:'active',editor:{...p.editor,visibility:'visible'}}})).status,200);
  const order=await a.call('POST',b+'/orders',{token,headers:{'Idempotency-Key':'qa-r07'},body:{items:[{sku:'QA-R07-A',qty:1}]}});
  assert.equal(order.status,201);
  const oid=order.json.id;
  assert.equal((await a.call('POST',b+'/orders/'+oid+'/payment-events',{token,headers:{'Idempotency-Key':'qa-r07-payment'},body:{kind:'approved'}})).status,201);
  const old=await api.get(b+'/orders/'+oid);
  assert.equal(old.state,'approved');
  await api.write('POST',b+'/orders/'+oid+'/notes',{note:'Nota sintética'});
  await api.write('POST',b+'/orders/'+oid+'/tracking',{code:'QA123456BR',carrier:'Transportadora QA',promote:false});
  const current=await api.get(b+'/orders/'+oid);
  assert.equal(current.state,old.state);assert.equal(current.paymentStatus,old.paymentStatus);
  assert.equal(current.tracking[0].code,'QA123456BR');assert.ok(current.timeline.some(x=>x.note==='Nota sintética'));
  assert.equal((await a.call('GET',b+'/orders/'+oid,{token:await a.login('owner-b')})).status,404);
  const before=(await api.get(b+'/products')).length;
  const pkg={format:'tentacle-migration/1',platform:'Nuvemshop',products:[],categories:[],redirects:[]};
  assert.equal((await api.write('POST',b+'/migration/dry-run',{package:pkg})).errors,0);
  assert.equal((await api.write('POST',b+'/migration/loss-report',{package:pkg})).counts.error,0);
  assert.equal((await api.get(b+'/products')).length,before);
  assert.equal((await api.get(b+'/migration/runs')).length,0);
  await api.logout();
 }finally{await a.close();a.db.close();fs.rmSync(a.workRoot,{recursive:true,force:true});}
});

import test from 'node:test';import assert from 'node:assert/strict';
import {seed} from './pend-helper.js';
test('R13 HTTP: Pix sandbox usa valor do checkout, replay não duplica chamada, outro tenant não acessa, sem pedido pago',async()=>{
 const {a,sid,P,call,org}=await seed('business');let calls=0;
 try{
  await P('R13P');
  const session=(await call('POST','checkout/sessions',{items:[{sku:'R13P-A',qty:1}],customer:{email:'synthetic@example.com'}})).json;
  const quote=(await call('POST',`checkout/sessions/${session.id}/quote`,{cep:'01310100',shippingId:'pac-fixture',method:'pix'})).json;
  assert.ok(quote.quoteId);
  const endpoint=`checkout/sessions/${session.id}/sandbox-pix`,body={quoteId:quote.quoteId,confirmSandbox:true};
  a.engine.commerceSandboxConnectors.set(sid,{pay:{approved:true,environment:'sandbox',testKey:'sk_test_synthetic_key',customerId:'cus_synthetic',transport:async(url,o)=>{calls++;assert.equal(JSON.parse(o.body).items[0].amount,quote.totalCents);return Response.json({id:'or_synthetic'});}}});
  const first=await call('POST',endpoint,body);assert.ok(first.status===200||first.status===201,first.text);assert.equal(first.json.confirmed,false);
  const second=await call('POST',endpoint,body);assert.equal(second.json.replayed,true);assert.equal(calls,1);
  const outsider=await org('org-r13-other','owner-r13-other');const denied=await a.call('POST',`/api/stores/${sid}/${endpoint}`,{token:outsider,body});assert.equal(denied.status,404);assert.equal(calls,1);
  assert.equal(a.db.prepare('SELECT COUNT(*) n FROM orders WHERE store_id=?').get(sid).n,0);
 }finally{await a.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { seed } from './pend-helper.js';
import { J } from './world.js';
test('V13: abandono real, filtros, isolamento, opções independentes por tipo',async()=>{
 const {a,call,P,sid,org}=await seed();try{
  await P('V13');const s=J(await call('POST','checkout/sessions',{items:[{sku:'V13-A',qty:2}],customer:{name:'Cliente Sintético'}}));
  assert.equal(J(await call('GET','checkout/abandoned')).total,0);
  a.db.prepare('UPDATE checkout_sessions SET created_at=? WHERE id=?').run(a.clock.t-3600001,s.id);
  const r=J(await call('GET','checkout/abandoned'));assert.equal(r.total,1);assert.equal(r.potentialCents,10000);assert.equal(r.items[0].id,s.id);assert.equal(r.items[0].customer,'Cliente Sintético');assert.equal(r.items[0].document,undefined);
  assert.equal(J(await call('GET','checkout/abandoned?q=outro')).total,0);assert.equal(J(await call('GET','checkout/abandoned?offset=1')).items.length,0);assert.equal((await call('GET','checkout/abandoned?limit=10000')).status,400);
  const other=await org('org-q','owner-q');assert.equal((await a.call('GET',`/api/stores/${sid}/checkout/abandoned`,{token:other})).status,404);assert.equal((await a.call('GET',`/api/stores/${sid}/checkout/abandoned`)).status,401);
  for(const kind of ['order_bump','upsell','downsell'])assert.ok(J(await call('POST','offers',{offerSku:'V13-A',kind,headline:'Oferta '+kind,discountBps:100})).id);
  assert.equal(J(await call('GET','offers')).length,3);
  assert.equal((await call('GET','site/contact-messages')).status,200);
 }finally{await a.close();}
});

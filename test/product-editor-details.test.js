import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
test('Editor de produto: persistência por variante, rollback e isolamento',async()=>{
 const a=await bootApi();
 try{
  const owner=await a.login('owner-a'),other=await a.login('owner-b'),viewer=await a.login('viewer-a');
  await a.mfa(owner,'owner-a');await a.mfa(other,'owner-b');
  const s=await a.call('POST','/api/stores',{token:owner,body:{name:'Editor catálogo sintético',environment:'sandbox'}});
  assert.equal(s.status,201);
  const path='/api/stores/'+s.json.id+'/products';
  const body={sku:'EDIT-1',title:'Produto teste',priceCents:10000,variants:[{sku:'EDIT-P',option:'P',priceCents:10000,stock:5},{sku:'EDIT-M',option:'M',priceCents:11000,stock:7}],editor:{brand:'Marca teste',variants:[{sku:'EDIT-P',costCents:4500,barcode:'0123456789012',mpn:'MPN-P',ageGroup:'adult',gender:'unisex',weightG:300,heightCm:5,widthCm:10,lengthCm:20},{sku:'EDIT-M',costCents:5000}]}};
  const create=await a.call('POST',path,{token:owner,body});
  assert.equal(create.status,201);const id=create.json.id;
  const read=await a.call('GET',path+'/'+id,{token:owner});
  assert.equal(read.json.editor.brand,'Marca teste');
  assert.equal(read.json.editor.variants[0].barcode,'0123456789012');assert.equal(read.json.editor.variants[0].weightG,300);
  assert.equal(read.json.editor.variants[1].costCents,5000);
  const change=await a.call('PUT',path+'/'+id,{token:owner,body:{...body,title:'Alterado',editor:{brand:'Outra marca',variants:[{sku:'EDIT-P',costCents:4000}]}}});
  assert.equal(change.status,200);assert.equal(change.json.editor.variants[0].weightG,300);assert.equal(change.json.variants[0].stock,5);
  const fail=await a.call('PUT',path+'/'+id,{token:owner,body:{...body,title:'Não gravar',editor:{brand:'Não gravar',variants:[{sku:'EDIT-P',costCents:-1}]}}});
  assert.equal(fail.status,400);
  const after=await a.call('GET',path+'/'+id,{token:owner});
  assert.equal(after.json.title,'Alterado');assert.equal(after.json.editor.brand,'Outra marca');
  assert.equal((await a.call('GET',path+'/'+id,{token:other})).status,404);
  assert.equal((await a.call('PUT',path+'/'+id,{token:viewer,body})).status,403);
 }finally{await a.close();}
});

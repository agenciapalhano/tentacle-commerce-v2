import test from 'node:test';
import assert from 'node:assert/strict';
import { bootApi } from './api-helper.js';
import { combinations } from '../src/mod/catalog-editor-extra.js';
import { descriptionHtml } from '../src/catalog-description.js';
import { fillMaskedPixels } from '../src/web/v2/photo-inpaint.js';
test('Combinações, formatação segura e preenchimento local',()=>{
 assert.equal(combinations([{name:'Cor',values:['Azul','Preto']},{name:'Tamanho',values:['P','M']}]).combos.length,4);
 assert.throws(()=>combinations([{name:'Cor',values:['Azul','azul']}]));
 assert.throws(()=>combinations([{name:'A',values:Array.from({length:11},(_,i)=>String(i))},{name:'B',values:Array.from({length:10},(_,i)=>String(i))}]));
 const html=descriptionHtml('## Título\n- **item**\n<script>alert(1)</script>');
 assert.match(html,/<strong>item<\/strong>/);assert.ok(!html.includes('<script>'));
 const pixels=new Uint8ClampedArray([50,100,150,255,0,0,0,0,50,100,150,255]);
 fillMaskedPixels(pixels,3,1,new Uint8Array([0,1,0]));assert.deepEqual(Array.from(pixels.slice(4,8)),[50,100,150,255]);
});
test('Painel: módulos servidos, políticas comerciais persistidas, isolamento e validação de preço',async()=>{
 const a=await bootApi();
 try{
  const owner=await a.login('owner-a'),other=await a.login('owner-b');await a.mfa(owner,'owner-a');await a.mfa(other,'owner-b');
  for(const file of ['catalog-extension.js','photo-inpaint.js'])assert.equal((await a.call('GET','/v2/'+file,{})).status,200);
  const s=await a.call('POST','/api/stores',{token:owner,body:{name:'Catálogo teste privado',environment:'sandbox'}});assert.equal(s.status,201);
  const path='/api/stores/'+s.json.id+'/products';
  const body={sku:'PANEL-1',title:'Teste',priceCents:10000,status:'active',variants:[{sku:'PANEL-1',option:'Padrão',priceCents:10000,stock:0}],editor:{visibility:'unlisted',kind:'physical',freeShipping:true,variants:[{sku:'PANEL-1',promotionalPriceCents:7500,stockUnlimited:true}]}};
  const r=await a.call('POST',path,{token:owner,body});assert.equal(r.status,201);
  const p=path+'/'+r.json.id;
  const g=await a.call('GET',p,{token:owner});assert.equal(g.json.editor.visibility,'unlisted');assert.equal(g.json.editor.freeShipping,true);assert.equal(g.json.editor.variants[0].promotionalPriceCents,7500);assert.equal(g.json.editor.variants[0].stockUnlimited,true);assert.equal(g.json.variants[0].stock,0);
  const invalid=await a.call('PUT',p+'/prices',{token:owner,body:{expectedPriceCents:10000,priceCents:5000,variants:[{sku:'PANEL-1',expectedPriceCents:10000,priceCents:5000}]}});assert.equal(invalid.status,400);
  const after=await a.call('GET',p,{token:owner});assert.equal(after.json.priceCents,10000);
  assert.equal((await a.call('GET',p,{token:other})).status,404);
 }finally{await a.close();}
});

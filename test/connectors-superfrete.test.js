import test from 'node:test';import assert from 'node:assert/strict';import {createHmac} from 'node:crypto';
import {createSuperFrete,verifyWebhook,parseWebhook} from '../src/connectors/superfrete.js';
const UA='Tentacle/1.0 (contato@loja.com.br)';
const mk=(handler,env='sandbox')=>{const calls=[];const transport=async(url,o)=>{calls.push({url,o,body:o.body?JSON.parse(o.body):null});return handler(url,o,calls.length);};return {sf:createSuperFrete({environment:env,token:'tok_synthetic_1',userAgent:UA,transport}),calls};};
const from={name:'Sabedoria',address:'Rua A',number:'10',district:'Centro',city:'Maringa',state_abbr:'pr',postal_code:'87010-000',email:'a@b.com'};
const to={name:'Maria Silva',address:'Rua B',number:'',district:'',city:'Sao Paulo',state_abbr:'SP',postal_code:'01001000',phone:'(11) 99999-0000',document:'123.456.789-09'};
test('SF: ambiente, token e User-Agent são validados antes de qualquer rede',()=>{assert.throws(()=>createSuperFrete({environment:'x',token:'tok_synthetic_1',userAgent:UA}),{code:'BAD_REQUEST'});assert.throws(()=>createSuperFrete({environment:'sandbox',token:'',userAgent:UA}),{code:'EXTERNAL_BLOCKED'});assert.throws(()=>createSuperFrete({environment:'sandbox',token:'tok_synthetic_1',userAgent:'ruim'}),{code:'BAD_REQUEST'});});
test('SF: sem transporte = EXTERNAL_BLOCKED',async()=>{const sf=createSuperFrete({environment:'sandbox',token:'tok_synthetic_1',userAgent:UA});await assert.rejects(sf.quote({fromCep:'87010000',toCep:'01001000',services:'1',package:{height:2,width:11,length:16,weight:.3}}),{code:'EXTERNAL_BLOCKED'});});
test('SF: cotação usa host do ambiente, Bearer + User-Agent, ordena por preço e descarta cotação com erro',async()=>{
 const {sf,calls}=mk(()=>Response.json([{id:2,name:'SEDEX',price:'30.10',delivery_time:2,company:{name:'Correios'}},{id:1,name:'PAC',price:'12.34',delivery_time:5,company:{name:'Correios'}},{id:31,name:'Loggi',error:'sem ponto'}]));
 const r=await sf.quote({fromCep:'87010-000',toCep:'01001-000',services:[1,2,31],package:{height:2,width:11,length:16,weight:.3}});
 assert.equal(calls[0].url,'https://sandbox.superfrete.com/api/v0/calculator');assert.equal(calls[0].o.headers.Authorization,'Bearer tok_synthetic_1');assert.equal(calls[0].o.headers['User-Agent'],UA);assert.equal(calls[0].o.redirect,'error');
 assert.equal(calls[0].body.services,'1,2,31');assert.equal(calls[0].body.from.postal_code,'87010000');
 assert.deepEqual(r.options.map(o=>[o.service,o.cents]),[[1,1234],[2,3010]]);assert.equal(r.skipped.length,1);});
test('SF: produção usa api.superfrete.com; quote rejeita pacote zerado e <1cm para transportadoras privadas',async()=>{
 const {sf,calls}=mk(()=>Response.json([]),'production');await sf.quote({fromCep:'87010000',toCep:'01001000',services:'1',package:{height:2,width:11,length:16,weight:.3}});assert.equal(calls[0].url,'https://api.superfrete.com/api/v0/calculator');
 await assert.rejects(sf.quote({fromCep:'87010000',toCep:'01001000',services:'1',package:{height:0,width:11,length:16,weight:.3}}),{code:'BAD_REQUEST'});
 await assert.rejects(sf.quote({fromCep:'87010000',toCep:'01001000',services:'3',package:{height:.5,width:11,length:16,weight:.3}}),{code:'BAD_REQUEST'});
 await assert.rejects(sf.quote({fromCep:'8701',toCep:'01001000',services:'1',package:{height:2,width:11,length:16,weight:.3}}),{code:'BAD_REQUEST'});});
test('SF: cotação por produtos envia quantity e dimensões',async()=>{const {sf,calls}=mk(()=>Response.json([]));await sf.quote({fromCep:'87010000',toCep:'01001000',services:'1',products:[{quantity:2,height:2,width:11,length:16,weight:.3}]});assert.equal(calls[0].body.products[0].quantity,2);assert.equal(calls[0].body.package,undefined);});
test('SF: criar etiqueta normaliza endereço, exige platform/options e declaração de conteúdo',async()=>{
 const {sf,calls}=mk(()=>Response.json({id:'ord_1',protocol:'P1',price:12.34,status:'pending'}));
 const r=await sf.createLabel({service:1,from,to,volumes:[{height:2,width:11,length:16,weight:.3}],products:[{name:'Incenso',quantity:1,unitaryValue:25}],tags:[{tag:'pedido-1001'}]});
 const b=calls[0].body;assert.equal(calls[0].url,'https://sandbox.superfrete.com/api/v0/cart');assert.equal(b.from.state_abbr,'PR');assert.equal(b.from.postal_code,'87010000');assert.equal(b.to.district,'NA');assert.equal(b.to.number,'');assert.equal(b.to.phone,'11999990000');assert.equal(b.to.document,'12345678909');
 assert.equal(b.from.name,'Sabedoria Loja');assert.equal(b.platform,'Tentacle Commerce');assert.deepEqual(b.options.tags,[{tag:'pedido-1001'}]);assert.equal(b.options.invoice,undefined);assert.deepEqual(b.volumes,{height:2,width:11,length:16,weight:.3});
 assert.deepEqual(r,{id:'ord_1',protocol:'P1',priceCents:1234,status:'pending'});});
test('SF: regras por transportadora (Loggi e-mail, J&T telefone, Jadlog sem NF-e, documento obrigatório, NF-e 44 dígitos)',async()=>{
 const {sf}=mk(()=>Response.json({id:'x'}));const v=[{height:2,width:11,length:16,weight:.3}],prods=[{name:'a',quantity:1,unitaryValue:5}];
 await assert.rejects(sf.createLabel({service:31,from:{...from,email:''},to,volumes:v,products:prods}),/Loggi/);
 await assert.rejects(sf.createLabel({service:33,from,to:{...to,phone:''},volumes:v,products:prods}),/J&T/);
 await assert.rejects(sf.createLabel({service:3,from,to,volumes:v,invoiceAccessKey:'1'.repeat(44)}),/Jadlog/);
 await assert.rejects(sf.createLabel({service:1,from,to:{...to,document:''},volumes:v,products:prods}),/CPF/);
 await assert.rejects(sf.createLabel({service:1,from,to,volumes:v,invoiceAccessKey:'123'}),/44/);
 await assert.rejects(sf.createLabel({service:1,from,to,volumes:v,products:prods,invoiceAccessKey:'1'.repeat(44)}),/OU/);
 await assert.rejects(sf.createLabel({service:1,from,to:{...to,phone:'123'},volumes:v,products:prods}),/telefone/);});
test('SF: NF-e vai em options.invoice e nunca junto de products',async()=>{const {sf,calls}=mk(()=>Response.json({id:'ord_2',price:9}));await sf.createLabel({service:2,from,to,volumes:{height:2,width:11,length:16,weight:.3},invoiceAccessKey:'3'.repeat(44),invoiceNumber:'123'});assert.equal(calls[0].body.options.invoice.number,'3'.repeat(44));assert.equal(calls[0].body.products,undefined);});
test('SF: resposta perdida ao criar etiqueta não vira falha definitiva nem repete sozinha',async()=>{
 let n=0;const {sf}=mk(()=>{n++;throw Object.assign(new Error('t'),{name:'TimeoutError'});});
 await assert.rejects(sf.createLabel({service:1,from,to,volumes:{height:2,width:11,length:16,weight:.3},products:[{name:'a',quantity:1,unitaryValue:5}]}),e=>e.code==='EXTERNAL_RESULT_UNKNOWN'&&e.detail.unknown===true);assert.equal(n,1);
 const m=mk(()=>Response.json({price:1}));await assert.rejects(m.sf.createLabel({service:1,from,to,volumes:{height:2,width:11,length:16,weight:.3},products:[{name:'a',quantity:1,unitaryValue:5}]}),{code:'EXTERNAL_RESULT_UNKNOWN'});});
test('SF: pagamento com saldo; já comprado é idempotente; saldo insuficiente é erro de negócio',async()=>{
 let h=()=>Response.json({success:true,purchase:{id:'pur1',status:'paid',orders:[{id:'ord_1',price:12.34,discount:3,tracking:'',print:{url:'https://x/p.pdf'}}]}});
 const {sf,calls}=mk((...a)=>h(...a));const r=await sf.pay('ord_1');assert.equal(calls[0].url,'https://sandbox.superfrete.com/api/v0/checkout');assert.deepEqual(calls[0].body,{orders:['ord_1']});assert.equal(r.priceCents,1234);assert.equal(r.discountCents,300);assert.equal(r.tracking,null);assert.equal(r.status,'paid');
 h=()=>Response.json({message:'Pedido já comprado.',error:'Pedido já comprado.'},{status:409});assert.deepEqual(await sf.pay('ord_1'),{id:'ord_1',alreadyPaid:true});
 h=()=>Response.json({message:'Saldo insuficiente',error:'Saldo insuficiente'},{status:409});await assert.rejects(sf.pay('ord_1'),{code:'INSUFFICIENT_BALANCE'});
 h=()=>Response.json({message:'x'},{status:500});await assert.rejects(sf.pay('ord_1'),{code:'EXTERNAL_UNAVAILABLE'});
 h=()=>Response.json({success:true,purchase:{id:'p',status:'paid',orders:[]}});await assert.rejects(sf.pay('ord_1'),{code:'EXTERNAL_RESULT_UNKNOWN'});});
test('SF: imprimir, consultar, listar, cancelar, conta',async()=>{
 const {sf,calls}=mk((url)=>url.endsWith('/tag/print')?Response.json({url:'https://x/l.pdf'}):url.includes('/order/info/')?Response.json({id:'ord_1',status:'released',tracking:'AA123',price:'12.34',print:{url:'u'},tags:[]}):url.includes('/me/orders')?Response.json({data:[],meta:{total:0}}):url.endsWith('/order/cancel')?Response.json({ord_1:{canceled:true}}):Response.json({balance:50,limits:{shipments_available:9}}));
 assert.equal((await sf.printUrl(['ord_1'])).url,'https://x/l.pdf');assert.deepEqual(calls[0].body,{orders:['ord_1']});
 const o=await sf.order('ord_1');assert.equal(o.tracking,'AA123');assert.equal(o.priceCents,1234);assert.equal(calls[1].url,'https://sandbox.superfrete.com/api/v0/order/info/ord_1');
 await sf.list({status:'released',perPage:5});assert.match(calls[2].url,/status=released/);assert.match(calls[2].url,/per_page=5/);
 assert.equal((await sf.cancel('ord_1','cliente desistiu')).canceled,true);assert.deepEqual(calls[3].body,{order:{id:'ord_1',description:'cliente desistiu'}});
 assert.equal((await sf.account()).balance,50);await assert.rejects(sf.cancel('ord_1',''),{code:'BAD_REQUEST'});});
test('SF: cancelamento de etiqueta já postada vira NOT_CANCELABLE',async()=>{const {sf}=mk(()=>Response.json({message:'Esse pedido não pode mais ser cancelado!'},{status:409}));await assert.rejects(sf.cancel('o','x'),{code:'NOT_CANCELABLE'});});
test('SF: 401 e 429 mapeiam para códigos próprios',async()=>{let s=401;const {sf}=mk(()=>Response.json({message:'Token inválida!'},{status:s}));await assert.rejects(sf.account(),{code:'EXTERNAL_UNAUTHORIZED'});s=429;await assert.rejects(sf.account(),e=>e.code==='EXTERNAL_RATE_LIMITED'&&e.detail.retryable===true);});
test('SF: webhook — cria app (segredo só na criação), valida eventos',async()=>{const {sf,calls}=mk(()=>Response.json({id:'w1',secret_token:'sec_synthetic'}));const r=await sf.webhooks.create({name:'TC',url:'https://loja.example/hook',events:['order.created','tracking.updated']});assert.equal(r.secretToken,'sec_synthetic');assert.deepEqual(calls[0].body.events,['order.created','tracking.updated']);await assert.rejects(sf.webhooks.create({name:'x',url:'https://a.b',events:['order.criada']}),{code:'BAD_REQUEST'});});
test('SF: assinatura do webhook HMAC-SHA256 hex sobre o corpo bruto; adulterado falha',()=>{
 const raw='{"event":"order.generated","data":{"id":"ord_1","order_id":"ord_1","status":"generated","tracking":"AA1","tags":[{"name":"order_id","value":"1001"}]}}';const sig=createHmac('sha256','sec').update(raw).digest('hex');
 assert.equal(verifyWebhook(raw,sig,'sec'),true);assert.equal(verifyWebhook(raw+' ',sig,'sec'),false);assert.equal(verifyWebhook(raw,sig,'outro'),false);assert.equal(verifyWebhook(raw,'',''),false);assert.equal(verifyWebhook(raw,undefined,'sec'),false);
 const p=parseWebhook(raw);assert.equal(p.status,'released');assert.equal(p.tracking,'AA1');assert.equal(p.tags[0].value,'1001');assert.equal(p.dedupeKey,'order.generated:ord_1');});
test('SF: webhook cancelled (dois L) vira canceled; tracking.updated preserva status bruto da transportadora; evento desconhecido recusado',()=>{
 assert.equal(parseWebhook('{"event":"order.cancelled","data":{"id":"o","status":"cancelled"}}').status,'canceled');
 const t=parseWebhook('{"event":"tracking.updated","data":{"order_id":"o","code":"AA1","status":"01"}}');assert.equal(t.carrierStatus,'01');assert.equal(t.trackingCode,'AA1');
 assert.throws(()=>parseWebhook('{"event":"x","data":{}}'),{code:'BAD_REQUEST'});assert.throws(()=>parseWebhook('nao-json'),{code:'BAD_REQUEST'});});

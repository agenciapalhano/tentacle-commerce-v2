import test from 'node:test';import assert from 'node:assert/strict';import crypto from 'node:crypto';
import {seed} from './pend-helper.js';
const UA='Tentacle/1.0 (contato@loja.com.br)';
test('Conectores de pagamento/frete: bloqueados sem config/credencial/aprovação; segredo nunca sai; produção só com titular; ping só autentica',async()=>{
 const {a,sid,T,call,org}=await seed('business');const calls=[];
 try{
  a.engine.vaultKey=crypto.randomBytes(32).toString('base64');
  a.engine.fetchImpl=async(url,o)=>{calls.push({url,o});if(url.includes('/api/v0/user'))return Response.json({balance:42,limits:{shipments_available:5}});if(url.endsWith('/v1/authorize'))return Response.json({access_token:'AT',expires_in:3600});if(url.endsWith('/auth/oauth/v2/token'))return Response.json({access_token:'AT',expires_in:3600});return Response.json({message:'x'},{status:404});};
  a.engine.mtlsFactory=({pfx})=>{assert.ok(Buffer.isBuffer(pfx)&&pfx.length>0);return async(url,o)=>{calls.push({url,o,mtls:true});return Response.json({access_token:'ATPIX',expires_in:3600});};};
  const st=async()=>(await call('GET','payship/connectors')).json.items;
  let items=await st();assert.deepEqual(items.map(i=>[i.id,i.state,i.homologated]),[['superfrete','needs_config',false],['efi','needs_config',false],['getnet','needs_config',false],['infinitepay','needs_config',false]]);
  // ping sem config/credencial: bloqueado e sem rede
  const p0=await call('POST','payship/connectors/superfrete/ping',{confirm:true});assert.equal(p0.json.results.superfrete.code,'EXTERNAL_BLOCKED');assert.equal(calls.length,0);
  assert.equal((await call('POST','payship/connectors/superfrete/ping',{})).status,403,'confirmação explícita');
  assert.equal((await call('POST','payship/connectors/inexistente/ping',{confirm:true})).status,404);
  // configuração validada
  assert.equal((await call('PUT','payship/connectors/superfrete/config',{environment:'production',originCep:'123',userAgent:UA})).status,400);
  assert.equal((await call('PUT','payship/connectors/superfrete/config',{environment:'sandbox',originCep:'87010-000',userAgent:'ruim'})).status,400);
  assert.ok((await call('PUT','payship/connectors/superfrete/config',{environment:'sandbox',originCep:'87010-000',userAgent:UA})).status<300);
  assert.ok((await call('PUT','payship/connectors/efi/config',{environment:'sandbox',pixKey:'chave-pix-sintetica'})).status<300);
  assert.ok((await call('PUT','payship/connectors/getnet/config',{environment:'sandbox'})).status<300);
  assert.equal((await call('PUT','payship/connectors/infinitepay/config',{environment:'production',handle:'x y'})).status,400);
  assert.ok((await call('PUT','payship/connectors/infinitepay/config',{environment:'production',handle:'$sabedoria'})).status<300);
  items=await st();assert.deepEqual(items.map(i=>i.state),['needs_credential','needs_credential','needs_credential','production_not_approved']);
  // credenciais pelo cofre (nunca por estas rotas)
  const TOK='sf_token_sintetico_123456',CS='efi_secret_sintetico_123456';
  const cred=(name,value)=>a.call('PUT','/api/credentials',{token:T,body:{name,value}});
  assert.equal((await cred('superfrete.token',TOK)).status,201);
  items=await st();assert.equal(items[0].state,'ready_unproven');assert.equal(items[0].homologated,false);
  const p1=await call('POST','payship/connectors/superfrete/ping',{confirm:true});assert.equal(p1.json.results.superfrete.authenticated,true);assert.equal(p1.json.results.superfrete.balance,42);
  const sfCall=calls.find(c=>c.url.startsWith('https://sandbox.superfrete.com/'));assert.equal(sfCall.o.headers.Authorization,'Bearer '+TOK);assert.equal(sfCall.o.headers['User-Agent'],UA);assert.equal(sfCall.o.method,'GET');
  // Efí: Pix exige certificado; cobranças funciona só com client id/secret
  await cred('efi.client-id','Client_Id_sintetico_123');await cred('efi.client-secret',CS);
  const pe=await call('POST','payship/connectors/efi/ping',{confirm:true});assert.equal(pe.json.results.cobrancas.authenticated,true);assert.equal(pe.json.results.pix.authenticated,false);assert.equal(pe.json.results.pix.code,'EXTERNAL_BLOCKED');
  await cred('efi.certificate-p12',Buffer.from('p12-sintetico-'.repeat(20)).toString('base64'));
  const pe2=await call('POST','payship/connectors/efi/ping',{confirm:true});assert.equal(pe2.json.results.pix.authenticated,true);assert.ok(calls.some(c=>c.mtls&&c.url==='https://pix-h.api.efipay.com.br/oauth/token'));
  // Getnet: três credenciais
  await cred('getnet.client-id','getnet_client_sintetico_1');await cred('getnet.client-secret','getnet_secret_sintetico_1');
  assert.equal((await call('POST','payship/connectors/getnet/ping',{confirm:true})).json.results.getnet.code,'EXTERNAL_BLOCKED');
  await cred('getnet.seller-id','11111111-2222-3333-4444-555555555555');
  assert.equal((await call('POST','payship/connectors/getnet/ping',{confirm:true})).json.results.getnet.authenticated,true);
  // produção exige aprovação explícita e separada do titular
  assert.ok((await call('PUT','payship/connectors/superfrete/config',{environment:'production'})).status<300);
  items=await st();assert.equal(items[0].state,'production_not_approved');const n=calls.length;
  const pp=await call('POST','payship/connectors/superfrete/ping',{confirm:true});assert.equal(pp.json.results.superfrete.code,'EXTERNAL_BLOCKED');assert.equal(calls.length,n,'produção não aprovada não abre rede');
  assert.equal((await call('POST','payship/connectors/superfrete/production',{approved:true})).status,403,'precisa confirmProduction');
  assert.ok((await call('POST','payship/connectors/superfrete/production',{approved:true,confirmProduction:true})).status<300);
  assert.equal((await st())[0].state,'ready_unproven');
  await call('POST','payship/connectors/superfrete/ping',{confirm:true});assert.ok(calls.at(-1).url.startsWith('https://api.superfrete.com/'));
  // mudar o ambiente de volta limpa a aprovação de produção
  await call('PUT','payship/connectors/superfrete/config',{environment:'sandbox'});await call('PUT','payship/connectors/superfrete/config',{environment:'production'});assert.equal((await st())[0].state,'production_not_approved');
  // nenhum segredo em respostas, auditoria ou registros
  const all=JSON.stringify([(await call('GET','payship/connectors')).json,a.db.prepare('SELECT * FROM audit_events').all(),a.db.prepare('SELECT data FROM rec').all()]);
  for(const s of [TOK,CS,'getnet_secret_sintetico_1'])assert.equal(all.includes(s),false,'vazou '+s.slice(0,6));
  // outra organização não vê nada
  const outsider=await org('org-conn-other','owner-conn-other');assert.equal((await a.call('GET',`/api/stores/${sid}/payship/connectors`,{token:outsider})).status,404);
 }finally{await a.close();}
});

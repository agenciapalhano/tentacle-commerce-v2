// R13 — fronteira de sandbox: Pay V07 R18 / Envios R21. Nenhuma liquidação real.
import {createHash} from 'node:crypto';
const bad=(code,m)=>Object.assign(new Error(m),{code});
const safe=(x,max=100)=>typeof x==='string'&&x.length>0&&x.length<=max&&/^[A-Za-z0-9_-]+$/.test(x);
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max;
export function sandboxStore(s,config){
 if(s?.realm!=='test'||!config||config.approved!==true||config.environment!=='sandbox'||typeof config.transport!=='function')throw bad('CONFLICT','SANDBOX_CONNECTOR_NOT_APPROVED');
 return config;
}
export function pixPayload({reference,amountCents,customerId}){
 if(!safe(reference,52)||!safe(customerId)||!int(amountCents,100,100000000))throw bad('BAD_REQUEST','PIX_PAYLOAD_INVALID');
 return {code:reference,customer_id:customerId,closed:true,items:[{code:'order',amount:amountCents,description:'Pedido de homologação',quantity:1}],payments:[{payment_method:'pix',pix:{expires_in:3600}}]};
}
export async function submitSandboxPix(s,config,{reference,amountCents,customerId,idempotencyKey}){
 sandboxStore(s,config);
 if(!/^sk_test_[A-Za-z0-9_-]{8,}$/.test(config.testKey??'')||!safe(idempotencyKey))throw bad('CONFLICT','SANDBOX_PAY_CREDENTIAL_REQUIRED');
 const payload=pixPayload({reference,amountCents,customerId});
 const res=await config.transport('https://api.pagar.me/core/v5/orders',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Basic '+Buffer.from(config.testKey+':').toString('base64'),'Content-Type':'application/json',Accept:'application/json','Idempotency-Key':idempotencyKey},body:JSON.stringify(payload)});
 if(!res.ok)throw bad('CONFLICT','SANDBOX_PROVIDER_REJECTED');
 const data=await res.json();
 if(!safe(data?.id,160))throw bad('CONFLICT','SANDBOX_PROVIDER_RESPONSE_INVALID');
 return {provider:'pagarme',environment:'sandbox',providerOrderId:data.id,reference,confirmed:false};
}
export async function reconcileSandboxPix(s,config,expected){
 sandboxStore(s,config);
 if(!/^sk_test_[A-Za-z0-9_-]{8,}$/.test(config.testKey??'')||!safe(expected.providerOrderId,160))throw bad('CONFLICT','SANDBOX_RECONCILIATION_INVALID');
 const res=await config.transport('https://api.pagar.me/core/v5/orders/'+encodeURIComponent(expected.providerOrderId),{method:'GET',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Basic '+Buffer.from(config.testKey+':').toString('base64'),Accept:'application/json'}});
 if(!res.ok)throw bad('CONFLICT','SANDBOX_QUERY_FAILED');
 const d=await res.json(),ch=Array.isArray(d?.charges)&&d.charges.length===1?d.charges[0]:null;
 const matches=d?.id===expected.providerOrderId&&d?.code===expected.reference&&d?.amount===expected.amountCents&&d?.currency==='BRL'&&d?.customer?.id===expected.customerId&&ch?.payment_method==='pix'&&ch?.amount===expected.amountCents;
 const status=['pending','paid','canceled','failed','processing'].includes(d?.status)?d.status:'unknown';
 return {provider:'pagarme',environment:'sandbox',matches:matches&&status!=='unknown',providerStatus:status,confirmed:false,requiresRealHomologation:true};
}
const cep=x=>typeof x==='string'&&/^\d{5}-?\d{3}$/.test(x)?x.replace('-',''):null;
export async function quoteSandboxShipping(s,config,{destinationCep,parcel}){
 sandboxStore(s,config);
 const origin=cep(config.originCep),destination=cep(destinationCep);
 if(!origin||!destination||!/^\d+(,\d+)*$/.test(config.services??'')||typeof config.accessToken!=='string'||!config.accessToken||typeof config.userAgent!=='string'||!config.userAgent)throw bad('CONFLICT','SANDBOX_SHIPPING_CONFIG_INVALID');
 if(!parcel||!['height','width','length','weight'].every(k=>typeof parcel[k]==='number'&&Number.isFinite(parcel[k])&&parcel[k]>0&&parcel[k]<=300))throw bad('BAD_REQUEST','PARCEL_DIMENSIONS_REQUIRED');
 const {height,width,length,weight}=parcel;
 const res=await config.transport('https://sandbox.superfrete.com/api/v0/calculator',{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Bearer '+config.accessToken,'User-Agent':config.userAgent,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({from:{postal_code:origin},to:{postal_code:destination},services:config.services,package:{height,width,length,weight}})});
 if(!res.ok)throw bad('CONFLICT','SANDBOX_SHIPPING_UNAVAILABLE');
 const rates=await res.json();if(!Array.isArray(rates))throw bad('CONFLICT','SANDBOX_SHIPPING_RESPONSE_INVALID');
 const options=rates.flatMap(x=>{if(!x||x.error||x.has_error||x.id==null||typeof x.name!=='string'||!['number','string'].includes(typeof x.price)||String(x.price).trim()===''||!/^\d+(\.\d{1,2})?$/.test(String(x.price)))return [];const cents=Math.round(Number(x.price)*100),days=Number(x.delivery_time);if(!int(cents,0,100000000)||!int(days,0,365)||x.delivery_time==null||x.delivery_time==='')return [];return [{id:String(x.id),name:x.name,carrier:typeof x.company?.name==='string'?x.company.name:null,cents,days,source:'superfrete-sandbox'}]});
 return {provider:'superfrete',environment:'sandbox',options,commerciallyApproved:false};
}
export const sandboxReference=(storeId,sessionId,quoteId)=>'tc_'+createHash('sha256').update(JSON.stringify([storeId,sessionId,quoteId])).digest('hex').slice(0,40);

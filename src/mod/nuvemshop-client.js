// Port of Kraken R25 read-only contract to Commerce (Node 22+). No automatic requests.
import { createHash } from 'node:crypto';
const HOST = 'https://api.tiendanube.com';
export const VERSION = '2025-03';
export const RESOURCES = Object.freeze({store:'store',products:'products',categories:'categories',pages:'pages'});
const MAX_PAGE=100, MAX_PAGES=20, MAX_PAGE_BYTES=4_000_000, MAX_TOTAL_BYTES=16_000_000;
const err = (message,code='CONFLICT') => Object.assign(new Error(message),{code});
const id = x => {if ((typeof x==='number'&&!Number.isSafeInteger(x))||!(/^[1-9][0-9]{0,19}$/.test(String(x)))) throw err('ID remoto inválido'); return String(x);};
const validHeader=(s,max)=>typeof s==='string'&&s.length>0&&s.length<=max&&/^[\x21-\x7e]+$/.test(s);
export function configFor(sid,env=process.env){
 if(!/^sto_[a-zA-Z0-9]+$/.test(sid))throw err('ID de loja inválido','BAD_REQUEST');
 const prefix='COMMERCE_NUVEMSHOP_'+sid.toUpperCase()+'_';
 const remote=env[prefix+'STORE_ID']??'',token=env[prefix+'TOKEN']??'',ua=env.COMMERCE_NUVEMSHOP_USER_AGENT??'';
 const configured=/^[1-9][0-9]{0,19}$/.test(remote)&&validHeader(token,4096)&&ua.length>0&&ua.length<=250&&/^[\x20-\x7e]+$/.test(ua)&&ua.trim().length>0;
 return {configured,enabled:env[prefix+'ENABLED']==='true',remote,token,ua};
}
function checkedUrl(value,basePath){
 const u=new URL(value);if(u.origin!==HOST||u.pathname!==basePath||u.username||u.password||u.hash)throw err('Link de paginação fora do recurso autorizado');
 for(const [k,v] of u.searchParams)if(!['page','per_page'].includes(k)||!/^\d+$/.test(v))throw err('Parâmetro de paginação inválido');return u;
}
async function readJson(response){
 if(!response.ok)throw err('Nuvemshop retornou HTTP '+response.status);
 if(!/application\/json/i.test(response.headers.get('content-type')??''))throw err('Resposta não JSON da Nuvemshop');
 const length=Number(response.headers.get('content-length')??0);if(length>MAX_PAGE_BYTES)throw err('Página acima do limite');
 if(!response.body)throw err('Resposta sem corpo');
 const reader=response.body.getReader();let total=0;const chunks=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_PAGE_BYTES){await reader.cancel();throw err('Página acima do limite');}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
 try{return {data:JSON.parse(Buffer.concat(chunks).toString('utf8')),bytes:total};}catch{throw err('JSON inválido da Nuvemshop');}
}
export async function readResource(cfg,resource,{transport=fetch,pause=ms=>new Promise(r=>setTimeout(r,ms))}={}){
 if(!cfg.configured||!cfg.enabled)throw err('Conector desabilitado ou sem credencial');
 if(!Object.hasOwn(RESOURCES,resource))throw err('Recurso não autorizado','BAD_REQUEST');
 const basePath='/'+VERSION+'/'+id(cfg.remote)+'/'+RESOURCES[resource];
 let u=new URL(HOST+basePath);if(resource!=='store'){u.searchParams.set('page','1');u.searchParams.set('per_page',String(MAX_PAGE));}
 const seen=new Set(),ids=new Set(),items=[];let total=0;
 for(let page=1;page<=MAX_PAGES;page++){
  if(seen.has(u.href))throw err('Ciclo de paginação');seen.add(u.href);
  if(page>1)await pause(550);
  let response;try{response=await transport(u.href,{method:'GET',redirect:'error',headers:{Authorization:'Bearer '+cfg.token,'User-Agent':cfg.ua,Accept:'application/json'},signal:AbortSignal.timeout(15000)});}catch{throw err('Falha de transporte Nuvemshop');}
  let payload;try{payload=await readJson(response);}catch(e){if(e.code)throw e;throw err('Falha de leitura Nuvemshop');}const {data,bytes}=payload;total+=bytes;if(total>MAX_TOTAL_BYTES)throw err('Recurso acima do limite de leitura');
  if(resource==='store'){if(!data||typeof data!=='object'||Array.isArray(data)||id(data.id)!==cfg.remote)throw err('Loja remota divergente');return data;}
  if(!Array.isArray(data)||data.length>MAX_PAGE)throw err('Página inválida');
  for(const row of data){if(!row||typeof row!=='object'||Array.isArray(row))throw err('Registro inválido');const key=id(row.id);if(ids.has(key))throw err('Registro duplicado entre páginas');ids.add(key);items.push(row);}
  const links=response.headers.get('link')??'';const next=links.match(/<([^>]+)>\s*;\s*rel\s*=\s*"?next"?/i);
  const countText=response.headers.get('x-total-count');const count=countText!==null&&/^\d+$/.test(countText)?Number(countText):null;
  if(next){u=checkedUrl(next[1],basePath);continue;}
  if(count!==null){if(items.length===count)return items;if(items.length>count||data.length===0)throw err('Contagem remota divergente');}
  else if(data.length<MAX_PAGE)return items;
  u=new URL(HOST+basePath);u.searchParams.set('page',String(Number(new URL([...seen].at(-1)).searchParams.get('page')??1)+1));u.searchParams.set('per_page',String(MAX_PAGE));
 }
 throw err('Limite de páginas atingido; leitura incompleta recusada');
}
const localized=v=>typeof v==='string'?v:(v?.pt??v?.es??v?.en??null);
const money=v=>{if(v==null||v==='')return null;const s=String(v);if(!/^\d{1,10}(?:\.\d{1,2})?$/.test(s))throw err('Preço remoto inválido');const [a,b='']=s.split('.');return Number(a)*100+Number(b.padEnd(2,'0'));};
export function normalizeProduct(p){
 const pid=id(p.id);if(!Array.isArray(p.variants))throw err('Variantes ausentes');const seen=new Set();
 const variants=p.variants.map(v=>{const vid=id(v.id);if(seen.has(vid))throw err('Variante duplicada');seen.add(vid);const stock=v.stock_management===false?null:(v.stock??null);if(stock!==null&&(!Number.isSafeInteger(stock)||stock<0))throw err('Estoque inválido');return {id:vid,sku:v.sku??null,priceCents:money(v.price),promotionalPriceCents:money(v.promotional_price),costCents:money(v.cost),stock,stockManagement:v.stock_management??null,weight:v.weight??null,width:v.width??null,height:v.height??null,depth:v.depth??null,barcode:v.barcode??null,mpn:v.mpn??null,values:v.values??null,inventoryLevels:v.inventory_levels??null};});
 return {id:pid,title:localized(p.name),description:localized(p.description),handle:localized(p.handle),seoTitle:localized(p.seo_title),seoDescription:localized(p.seo_description),tags:p.tags??null,brand:p.brand??null,visibility:p.visibility??(typeof p.published==='boolean'?(p.published?'visible':null):null),published:p.published??null,freeShipping:p.free_shipping??null,requiresShipping:p.requires_shipping??null,videoUrl:p.video_url??null,categories:p.categories??null,images:p.images??null,variants,source:p};
}
export function snapshot(resource,data){const normalized=resource==='products'?data.map(normalizeProduct):data;const sha256=createHash('sha256').update(JSON.stringify(data)).digest('hex');return {provider:'nuvemshop',version:VERSION,resource,receivedAt:new Date().toISOString(),sha256,records:Array.isArray(data)?data.length:1,data:normalized,externalWrites:false,localCatalogWrites:false,untrusted:true};}

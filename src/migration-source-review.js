// R12: revisão da origem e confrontação de URLs/ativos, sem importar ou publicar.
import {internalPath} from './migration-contract.js';
const bad=m=>Object.assign(new Error(m),{code:'BAD_REQUEST'});
const unique=(xs,label)=>{const s=new Set(xs);if(s.size!==xs.length)throw bad('duplicidade: '+label);return s;};
export function validateSourceReview(e){
 if(e?.schema!=='tentacle-migration-source-review/1'||!Array.isArray(e.sourceInventory)||!Array.isArray(e.products)||!Array.isArray(e.remoteImages)||e.sourceInventory.length>5000||e.products.length>2000||e.remoteImages.length>10000)throw bad('evidência inválida');
 const sourcePaths=new Map(),imageUrls=new Set(),local=new Set(),originSet=new Set();
 for(const row of e.sourceInventory){
  if(!row||!internalPath(row.path)||!['product','category','other'].includes(row.type)||!Array.isArray(row.images)||sourcePaths.has(row.path))throw bad('URL de origem inválida ou duplicada');
  let u;try{u=new URL(row.url)}catch{throw bad('URL inválida')}
  if(u.protocol!=='https:'||u.username||u.password||u.pathname!==row.path||u.search||u.hash)throw bad('URL original não confere com caminho');
  originSet.add(u.origin);sourcePaths.set(row.path,row);
  for(const im of row.images){let v;try{v=new URL(im.url)}catch{throw bad('imagem inválida')}if(v.protocol!=='https:'||v.username||v.password)throw bad('imagem inválida');imageUrls.add(im.url);if(Array.isArray(im.zip_exact)&&im.zip_exact.length||Array.isArray(im.zip_size_variants)&&im.zip_size_variants.length)local.add(im.url);}
 }
 if(originSet.size!==1)throw bad('origem inconsistente');
 const seen=unique(e.products.map(p=>p?.originalPath),'produtos capturados');
 for(const p of e.products){if(sourcePaths.get(p.originalPath)?.type!=='product'||typeof p.title!=='string'||!p.title.trim()||!Number.isSafeInteger(p.observedPriceCents)||p.observedPriceCents<0||(p.observedStock!==null&&(!Number.isSafeInteger(p.observedStock)||p.observedStock<0))||p.commercialReviewRequired!==true)throw bad('produto capturado inválido');}
 const remote=unique(e.remoteImages.map(im=>im?.url),'imagens remotas');for(const im of e.remoteImages){if(!imageUrls.has(im.url)||im.remote_status!=='url_confirmada_sem_erro')throw bad('imagem remota fora da origem ou sem evidência');}
 const missing=[...sourcePaths.values()].filter(p=>p.type==='product'&&!seen.has(p.path)).map(p=>p.path);
 return {origin:[...originSet][0],paths:sourcePaths.size,productPaths:[...sourcePaths.values()].filter(p=>p.type==='product').length,capturedProducts:e.products.length,observedSkus:e.products.filter(p=>typeof p.observedSku==='string'&&p.observedSku.trim()).length,observedStock:e.products.filter(p=>Number.isSafeInteger(p.observedStock)).length,missingProducts:missing,images:imageUrls.size,localReferences:local.size,remoteReferences:remote.size,unlocatedReferences:[...imageUrls].filter(u=>!local.has(u)&&!remote.has(u)),requiresCommercialReview:true,imported:false};
}
export function sourcePathsReport(e,match){
 const summary=validateSourceReview(e);
 const paths=e.sourceInventory.map(row=>{const result=match(row);return {path:row.path,type:row.type,match:result??null,needsRouteValidation:true};});
 return {...summary,paths,matched:paths.filter(p=>p.match).length,unmatched:paths.filter(p=>!p.match).length,readyToPublish:false};
}

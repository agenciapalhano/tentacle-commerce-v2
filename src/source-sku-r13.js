// R13 — conserva a distinção entre SKU de origem vazio e SKU não observado.
import {validateSourceReview} from './migration-source-review.js';
const bad=m=>Object.assign(new Error(m),{code:'BAD_REQUEST'});
const id=x=>typeof x==='string'&&/^\d{1,24}$/.test(x);
export function auditSourceSku(e){
 validateSourceReview(e);const pids=new Set(),vids=new Set(),rows=[];
 for(const p of e.products){
  if(!['present','explicit_empty','not_observed'].includes(p.skuState)||!Array.isArray(p.originalVariants))throw bad('estado de SKU inválido');
  if(p.skuState==='not_observed'){if(p.originalProductId!=null||p.originalVariants.length)throw bad('origem inconsistente');rows.push({path:p.originalPath,state:p.skuState,variants:[],requiresOfficialExport:true});continue;}
  if(!id(p.originalProductId)||pids.has(p.originalProductId)||!p.originalVariants.length)throw bad('ID de produto ausente/duplicado');
  pids.add(p.originalProductId);const variants=p.originalVariants.map(v=>{
   if(!id(v.originalVariantId)||vids.has(v.originalVariantId)||!['present','explicit_empty'].includes(v.skuState)||((typeof v.sourceSkuRaw==='string'&&v.sourceSkuRaw.length>0)!==(v.skuState==='present')))throw bad('ID ou SKU de variante inconsistente');
   vids.add(v.originalVariantId);
   return {originalVariantId:v.originalVariantId,sourceSkuRaw:v.sourceSkuRaw??null,state:v.skuState,proposedInternalReference:v.skuState==='explicit_empty'?'NS-V-'+v.originalVariantId:null,requiresApproval:v.skuState==='explicit_empty'};
  });
  if((p.skuState==='present')!==variants.some(v=>v.state==='present'))throw bad('estado de SKU de produto inconsistente');
  rows.push({path:p.originalPath,originalProductId:p.originalProductId,state:p.skuState,variants,requiresOfficialExport:true});
 }
 return {products:rows.length,originalProductIds:pids.size,originalVariantIds:vids.size,present:rows.filter(x=>x.state==='present').length,explicitEmpty:rows.filter(x=>x.state==='explicit_empty').length,notObserved:rows.filter(x=>x.state==='not_observed').length,rows,commercialImportApproved:false};
}

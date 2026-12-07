// R15 — metadados de proveniência do CSV Nuvemshop; sem mudar o SKU comercial original.
const bad=m=>Object.assign(new Error(m),{code:'BAD_REQUEST'});
const record=x=>x&&typeof x==='object'&&!Array.isArray(x);
export function assertMigrationSource(p){
 if(p.source==null&&p.editor==null)return;
 const variants=p.variants??[],ids=new Set(variants.map(x=>x.sku));
 if(p.editor!=null){
  const e=p.editor;if(!record(e)||Object.keys(e).some(k=>!['brand','visibility','kind','freeShipping','attributes','variants'].includes(k)))throw bad('editor de migração inválido');
  if(e.variants!=null&&(!Array.isArray(e.variants)||e.variants.length!==variants.length||new Set(e.variants.map(v=>v?.sku)).size!==ids.size||e.variants.some(v=>!record(v)||!ids.has(v.sku))))throw bad('editor de variantes divergente');
 }
 if(p.source==null)return;
 const s=p.source;
 if(!record(s)||s.platform!=='nuvemshop'||p.status!=='draft'||p.editor?.visibility!=='hidden'||s.originalPath!==p.originalPath||s.originalPath!=='/produtos/'+p.handle+'/'||!Array.isArray(s.variants)||!Array.isArray(s.rawRows)||s.variants.length!==variants.length||s.rawRows.length!==variants.length||JSON.stringify(s).length>100000)throw bad('proveniência Nuvemshop inválida');
 if(typeof s.sourcePublished!=='boolean'||!['Visível','Oculto','Não listado'].includes(s.sourceVisibility))throw bad('visibilidade da origem inválida');
 const seen=new Set();
 for(const [i,v] of s.variants.entries()){
  if(!record(v)||!ids.has(v.internalSku)||seen.has(v.internalSku)||v.internalSku!==variants[i].sku||!record(s.rawRows[i])||Object.values(s.rawRows[i]).some(x=>typeof x!=='string')||s.rawRows[i]['Identificador URL']!==p.handle||!Object.hasOwn(s.rawRows[i],'SKU'))throw bad('proveniência de variante divergente');
  const raw=s.rawRows[i].SKU;
  if(raw){if(v.sourceSku!==raw||v.internalSku!==raw||v.skuOrigin!=='original')throw bad('SKU de origem alterado');}
  else if(v.sourceSku!==null||v.skuOrigin!=='generated_internal'||!/^NS-V-[a-f0-9]{24}$/.test(v.internalSku))throw bad('referência interna inválida');
  seen.add(v.internalSku);
 }
}

// Contratos independentes de UI e de rede; validação compartilhada pelas rotas de migração.
import {assertMigrationSource} from './migration-source-r15.js';
import {validateHistory} from './migration-history-r16.js';
const bad=message=>Object.assign(new Error(message),{code:'BAD_REQUEST'});
const record=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const sku=x=>typeof x==='string'&&/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(x);
const amount=x=>Number.isSafeInteger(x)&&x>=0&&x<=100000000;
export function internalPath(x){
 if(typeof x!=='string'||x.length>301||!x.startsWith('/'))return false;
 let p=x;
 for(let i=0;i<4;i++){
  if(!p.startsWith('/')||p.startsWith('//')||/[\\\s"'<>\x00-\x1f\x7f]/.test(p)||p.split(/[?#]/,1)[0].split('/').some(s=>s==='.'||s==='..'))return false;
  let decoded;try{decoded=decodeURIComponent(p)}catch{return false}
  if(decoded===p)return true;
  p=decoded;
 }
 return false;
}
export function migrationShape(pkg){
 if(!record(pkg)||pkg.format!=='tentacle-migration/1')throw bad('Formato esperado: tentacle-migration/1');
 const sections=['products','categories','collections','customers','orders','pages','menus','redirects'];
 for(const k of sections)if(pkg[k]!=null&&(!Array.isArray(pkg[k])||pkg[k].some(x=>!record(x))))throw bad('Seção inválida: '+k);
 for(const p of pkg.products??[]){
  for(const k of ['variants','images'])if(p[k]!=null&&(!Array.isArray(p[k])||p[k].some(x=>!record(x))))throw bad('Produto: '+k+' inválido');
  for(const k of ['tags','categories'])if(p[k]!=null&&(!Array.isArray(p[k])||p[k].some(x=>typeof x!=='string')))throw bad('Produto: '+k+' inválido');
  if(p.seo!=null&&!record(p.seo))throw bad('SEO inválido');
 }
 for(const c of pkg.collections??[])if(c.products!=null&&(!Array.isArray(c.products)||c.products.some(x=>typeof x!=='string')))throw bad('Coleção inválida');
 for(const k of ['orders','menus'])for(const x of pkg[k]??[])if(x.items!=null&&(!Array.isArray(x.items)||x.items.some(v=>!record(v))))throw bad('Itens inválidos: '+k);
 return pkg;
}
export function migrationIssues(pkg){
 migrationShape(pkg);const issues=[],seen=new Set();
 const add=(kind,ref,msg)=>issues.push({level:'error',kind,ref:String(ref??''),msg});
 try{validateHistory(pkg)}catch(e){add('historico','source',e.message);}
 for(const p of pkg.products??[]){
  try{assertMigrationSource(p)}catch(e){add('produto',p.sku,e.message);}
  if(!sku(p.sku)||typeof p.title!=='string'||!p.title.trim()||p.title.length>160||!amount(p.priceCents))add('produto',p.sku,'SKU, título ou preço inválido');
  if(p.variants?.length>100)add('produto',p.sku,'Máximo 100 variantes');
  if(typeof p.description==='string'&&p.description.length>4000)add('produto',p.sku,'Descrição acima do limite');
  if(p.description!=null&&typeof p.description!=='string')add('produto',p.sku,'Descrição inválida');
  if(p.seo?.title!=null&&(typeof p.seo.title!=='string'||p.seo.title.length>70))add('seo',p.sku,'Título SEO inválido');
  const variants=p.variants?.length?p.variants:[{sku:p.sku+'-U',priceCents:p.priceCents}];
  for(const v of variants){
   if(!sku(v.sku)||!amount(v.priceCents)||(v.stock!=null&&(!Number.isSafeInteger(v.stock)||v.stock<0||v.stock>1000000))||(v.option!=null&&(typeof v.option!=='string'||v.option.length>60)))add('variante',v.sku,'SKU, preço, saldo ou opção inválido');
   if(seen.has(v.sku))add('variante',v.sku,'SKU de variante duplicado no pacote');
   seen.add(v.sku);
  }
 }
 for(const o of pkg.orders??[])if(!Number.isSafeInteger(o.totalCents)||o.totalCents<0)add('pedido',o.id,'Total inválido');
 for(const k of ['categories','collections','pages']){
  const ids=new Set();
  for(const x of pkg[k]??[]){if(typeof x.slug!=='string'||!x.slug.trim()||typeof (x.name??x.title)!=='string')add(k,x.slug,'Slug ou nome inválido');if(ids.has(x.slug))add(k,x.slug,'Slug duplicado');ids.add(x.slug);}
 }
 const edges=new Map();
 const edge=(from,to)=>{if(!internalPath(from)||!internalPath(to)){add('redirect',from,'Caminho local inválido');return}if(from===to){add('redirect',from,'Redirecionamento para si mesmo');return}if(edges.has(from)&&edges.get(from)!==to)add('redirect',from,'Destinos conflitantes');edges.set(from,to)};
 for(const x of pkg.redirects??[])edge(x.from,x.to);
 for(const x of [...(pkg.products??[]),...(pkg.collections??[]),...(pkg.pages??[])])if(x.originalPath!=null&&!internalPath(x.originalPath))add('redirect',x.originalPath,'Caminho original inválido');
 for(const start of edges.keys()){let cur=start;const visited=new Set();while(edges.has(cur)){if(visited.has(cur)){add('redirect',start,'Ciclo de redirecionamentos');break}visited.add(cur);cur=edges.get(cur);}}
 return issues;
}

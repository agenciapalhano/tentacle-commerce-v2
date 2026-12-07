// R16: histórico Nuvemshop, somente consulta. Nunca cria pedidos operacionais.
const bad=m=>Object.assign(new Error(m),{code:'BAD_REQUEST'});
const obj=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const text=(x,n)=>typeof x==='string'&&x.length<=n;
const cents=x=>Number.isSafeInteger(x)&&x>=0&&x<=10000000000;
const dt=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2})?$/.test(x)&&Number.isFinite(Date.parse(x));
const keys=(x,a)=>obj(x)&&Object.keys(x).every(k=>a.includes(k));
const nullable=(x,v)=>x==null||v(x);
const addressKeys=['cep','street','number','complement','neighborhood','city','uf','country'];
function address(x,delivery=false){
 if(x===null)return;
 const k=delivery?['recipient','phone','street','number','complement','neighborhood','city','cep','state','country']:addressKeys;
 if(!keys(x,k)||k.some(y=>!text(x[y],180))||!(delivery?(/^\d{5}-?\d{3}$/.test(x.cep)||x.cep==='Não informado'):/^\d{8}$/.test(x.cep))||!x.street.trim()||!x.city.trim()||(!delivery&&!/^[A-Z]{2}$/.test(x.uf)))throw bad('endereço de origem inválido');
}
export function validateHistory(pkg){
 const emails=new Set(),ids=new Set();
 for(const c of pkg.customers??[]){
  if(c.source==null)continue;
  const s=c.source,email=String(c.email??'').trim().toLowerCase();
  if(emails.has(email)||!keys(s,['platform','createdAt','registered','address','reportedSpentCents','reportedPurchases','lastPurchase','marketingRecorded','marketingUpdatedAt','newsletterRecorded'])||s.platform!=='nuvemshop'||!dt(s.createdAt)||!nullable(s.lastPurchase,dt)||!nullable(s.marketingUpdatedAt,dt)||typeof s.registered!=='boolean'||typeof s.newsletterRecorded!=='boolean'||!text(s.marketingRecorded,50)||!cents(s.reportedSpentCents)||!Number.isSafeInteger(s.reportedPurchases)||s.reportedPurchases<0||!text(c.name,120)||!text(c.document,20)||!text(c.phone,30))throw bad('cliente de origem inválido ou duplicado');
  emails.add(email);address(s.address);
 }
 for(const o of pkg.orders??[]){
  if(o.source==null)continue;
  const s=o.source,items=o.items??[];
  if(!keys(s,['platform','number','currency','paymentStatus','shippingStatus','subtotalCents','discountCents','shippingCents','paymentMethod','shippingMethod','paidAt','shippedAt','tracking','channel','feeCents','netCents','interestCents','installments','deliveryAddress'])||s.platform!=='nuvemshop'||s.currency!=='BRL'||!text(o.id,80)||!o.id||ids.has(o.id)||!dt(o.placedAt)||!text(o.status,30)||!text(s.number,40)||!text(s.paymentStatus,60)||!nullable(s.shippingStatus,x=>text(x,60))||!text(s.paymentMethod,120)||!nullable(s.shippingMethod,x=>text(x,200))||!nullable(s.tracking,x=>text(x,160))||!nullable(s.channel,x=>text(x,80))||!nullable(s.paidAt,dt)||!nullable(s.shippedAt,dt)||!['subtotalCents','discountCents','shippingCents'].every(k=>cents(s[k]))||!['feeCents','netCents','interestCents'].every(k=>nullable(s[k],cents))||!nullable(s.installments,x=>Number.isSafeInteger(x)&&x>0&&x<=120)||!Array.isArray(items)||!items.length||items.length>100)throw bad('pedido histórico inválido ou duplicado');
  ids.add(o.id);address(s.deliveryAddress,true);
  for(const i of items)if(!keys(i,['title','sourceSku','catalogSku','catalogHandle','matchMethod','unitCents','qty','physical'])||!text(i.title,300)||!i.title||!nullable(i.sourceSku,x=>text(x,100))||!text(i.catalogSku,40)||!text(i.catalogHandle,300)||!['original_sku','exact_title','exact_title_option'].includes(i.matchMethod)||!cents(i.unitCents)||!Number.isSafeInteger(i.qty)||i.qty<1||i.qty>1000000||typeof i.physical!=='boolean')throw bad('item histórico inválido');
  if(items.reduce((n,i)=>n+i.unitCents*i.qty,0)!==s.subtotalCents||s.subtotalCents-s.discountCents+s.shippingCents!==o.totalCents)throw bad('valores históricos não conciliados');
 }
 return true;
}
export function historicalStats(db,storeId,email){
 const rows=db.prepare('SELECT o.ext_id,o.total_cents,o.placed_at,h.source_json FROM migrated_orders o JOIN migration_order_source h ON h.store_id=o.store_id AND h.order_id=o.id WHERE o.store_id=? AND o.email=? ORDER BY o.placed_at DESC').all(storeId,email);
 const history=rows.map(x=>{const s=JSON.parse(x.source_json);return {extId:x.ext_id,number:s.number,paymentStatus:s.paymentStatus,shippingStatus:s.shippingStatus,totalCents:x.total_cents,placedAt:x.placed_at};});
 const confirmed=history.filter(x=>x.paymentStatus==='Confirmado');
 return {historicalOrders:history.length,historicalConfirmedOrders:confirmed.length,historicalConfirmedCents:confirmed.reduce((a,x)=>a+x.totalCents,0),historicalHistory:history.slice(0,100)};
}

// Informações do editor de produtos, persistidas no catálogo local.
// Referência: central oficial Nuvemshop, cadastro e edição de produto.
// Dados ausentes permanecem nulos. Não dispara sincronização, publicação ou IA.
const bad=(field)=>Object.assign(new Error('Campo inválido: '+field),{code:'BAD_REQUEST'});
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const obj=(v,f)=>{if(!v||typeof v!=='object'||Array.isArray(v))throw bad(f);return v;};
const str=(v,f,max)=>{if(v==null||v==='')return null;if(typeof v!=='string'||v.length>max)throw bad(f);return v.trim()||null;};
const number=(v,f,max)=>{if(v==null||v==='')return null;if(!Number.isSafeInteger(v)||v<0||v>max)throw bad(f);return v;};
const choice=(v,f,allowed)=>{if(v==null||v==='')return null;if(!allowed.includes(v))throw bad(f);return v;};
const flag=(v,f)=>{if(v==null)return null;if(typeof v!=='boolean')throw bad(f);return v?1:0;};
export function variantCommerce(db,storeId,sku){
 const row=db.prepare(`SELECT v.sku,v.price_cents AS normalCents,v.stock,p.status,pe.visibility,pe.kind,pe.free_shipping AS freeShipping,ve.promotional_price_cents AS promotionalPriceCents,ve.contact_only AS contactOnly,ve.stock_unlimited AS stockUnlimited FROM variants v JOIN products p ON p.id=v.product_id AND p.store_id=v.store_id LEFT JOIN product_editor_details pe ON pe.store_id=v.store_id AND pe.product_id=p.id LEFT JOIN variant_editor_details ve ON ve.store_id=v.store_id AND ve.sku=v.sku WHERE v.store_id=? AND v.sku=?`).get(storeId,sku);
 if(!row)return null;
 const promo=row.promotionalPriceCents;return {...row,price_cents:promo!=null&&promo<row.normalCents?promo:row.normalCents};
}
export function isPurchasable(v){return !!v&&!v.contactOnly&&v.visibility!=='hidden';}
export function effectiveProductPrice(db,p){const vs=db.prepare('SELECT sku FROM variants WHERE store_id=? AND product_id=?').all(p.store_id,p.id).map(v=>variantCommerce(db,p.store_id,v.sku));const eligible=vs.filter(v=>!v.contactOnly);return eligible.length?Math.min(...eligible.map(v=>v.price_cents)):null;}
export function productVisibility(db,p){return db.prepare('SELECT visibility FROM product_editor_details WHERE store_id=? AND product_id=?').get(p.store_id,p.id)?.visibility??(p.status==='active'?'visible':'hidden');}
export function allFreeShipping(db,storeId,lines){return lines.length>0&&lines.every(l=>{const v=variantCommerce(db,storeId,l.sku);return v&&(v.kind==='digital'||v.freeShipping===1);});}
export function readProductEditor(db,storeId,productId){
 const product=db.prepare('SELECT brand,visibility,kind,free_shipping AS freeShipping FROM product_editor_details WHERE store_id=? AND product_id=?').get(storeId,productId);
 const variants=db.prepare(`SELECT v.sku,d.cost_cents AS costCents,d.barcode,d.mpn,d.age_group AS ageGroup,d.gender,d.promotional_price_cents AS promotionalPriceCents,d.contact_only AS contactOnly,d.image_id AS imageId,d.option_values AS optionValues,d.stock_unlimited AS stockUnlimited,
   a.weight_g AS weightG,a.height_cm AS heightCm,a.width_cm AS widthCm,a.length_cm AS lengthCm
   FROM variants v LEFT JOIN variant_editor_details d ON d.store_id=v.store_id AND d.sku=v.sku
   LEFT JOIN variant_attrs a ON a.store_id=v.store_id AND a.sku=v.sku
   WHERE v.store_id=? AND v.product_id=? ORDER BY v.id`).all(storeId,productId);
 const p=db.prepare('SELECT status FROM products WHERE id=? AND store_id=?').get(productId,storeId);
 const attrs=db.prepare('SELECT attributes FROM product_editor_attributes WHERE store_id=? AND product_id=?').get(storeId,productId);
 return {brand:product?.brand??null,visibility:product?.visibility??(p?.status==='active'?'visible':'hidden'),kind:product?.kind??null,freeShipping:product?.freeShipping==null?null:!!product.freeShipping,attributes:attrs?JSON.parse(attrs.attributes):[],variants:variants.map(v=>({...v,contactOnly:!!v.contactOnly,stockUnlimited:!!v.stockUnlimited,optionValues:v.optionValues?JSON.parse(v.optionValues):[]}))};
}
export function writeProductEditor(db,storeId,productId,patch){
 obj(patch,'editor');
 for(const key of Object.keys(patch))if(!['brand','variants','visibility','kind','freeShipping','attributes'].includes(key))throw bad(key);
 if(own(patch,'brand'))db.prepare('INSERT INTO product_editor_details(store_id,product_id,brand) VALUES (?,?,?) ON CONFLICT(store_id,product_id) DO UPDATE SET brand=excluded.brand').run(storeId,productId,str(patch.brand,'brand',120));
 const productFields={visibility:['visibility',x=>choice(x,'visibility',['visible','unlisted','hidden'])],kind:['kind',x=>choice(x,'kind',['physical','digital'])],freeShipping:['free_shipping',x=>flag(x,'freeShipping')]};
 for(const [key,[col,validate]] of Object.entries(productFields))if(own(patch,key)){
   const value=validate(patch[key]);db.prepare('INSERT INTO product_editor_details(store_id,product_id,'+col+') VALUES (?,?,?) ON CONFLICT(store_id,product_id) DO UPDATE SET '+col+'=excluded.'+col).run(storeId,productId,value);
 }
 if(own(patch,'attributes')){
  if(!Array.isArray(patch.attributes)||patch.attributes.length>3)throw bad('attributes');
  const list=patch.attributes.map(a=>str(a,'attribute',60));if(list.some(a=>!a)||new Set(list.map(a=>a.toLowerCase())).size!==list.length)throw bad('attributes');
  db.prepare('INSERT INTO product_editor_attributes(store_id,product_id,attributes) VALUES (?,?,?) ON CONFLICT(store_id,product_id) DO UPDATE SET attributes=excluded.attributes').run(storeId,productId,JSON.stringify(list));
 }
 if(!own(patch,'variants'))return;
 if(!Array.isArray(patch.variants)||patch.variants.length>100)throw bad('variants');
 const seen=new Set();
 for(const input of patch.variants){
  const v=obj(input,'variant');
  if(typeof v.sku!=='string'||seen.has(v.sku)||!db.prepare('SELECT 1 FROM variants WHERE store_id=? AND product_id=? AND sku=?').get(storeId,productId,v.sku))throw bad('variant sku');
  seen.add(v.sku);
  const existing=readVariant(db,storeId,v.sku);
  const allowed=['sku','costCents','barcode','mpn','ageGroup','gender','weightG','heightCm','widthCm','lengthCm','promotionalPriceCents','contactOnly','imageId','optionValues','stockUnlimited'];
  for(const key of Object.keys(v))if(!allowed.includes(key))throw bad(key);
  const get=(k,validate)=>own(v,k)?validate(v[k]):existing[k]??null;
  const cost=get('costCents',x=>number(x,'costCents',100000000));
  const barcode=get('barcode',x=>{const y=str(x,'barcode',14);if(y&&!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(y))throw bad('barcode');return y;});
  const mpn=get('mpn',x=>str(x,'mpn',100));
  const age=get('ageGroup',x=>choice(x,'ageGroup',['newborn','infant','toddler','kids','adult']));
  const gender=get('gender',x=>choice(x,'gender',['female','male','unisex']));
  if(['costCents','barcode','mpn','ageGroup','gender'].some(k=>own(v,k)))db.prepare(`INSERT INTO variant_editor_details(store_id,sku,cost_cents,barcode,mpn,age_group,gender) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(store_id,sku) DO UPDATE SET cost_cents=excluded.cost_cents,barcode=excluded.barcode,mpn=excluded.mpn,age_group=excluded.age_group,gender=excluded.gender`).run(storeId,v.sku,cost,barcode,mpn,age,gender);
  for(const [key,col,validate] of [
   ['promotionalPriceCents','promotional_price_cents',x=>{const n=number(x,'promotionalPriceCents',100000000),price=db.prepare('SELECT price_cents FROM variants WHERE store_id=? AND sku=?').get(storeId,v.sku).price_cents;if(n!==null&&(n<=0||n>=price))throw bad('preço promocional deve ser positivo e menor que preço normal');return n;}],
   ['contactOnly','contact_only',x=>flag(x,'contactOnly')],
   ['stockUnlimited','stock_unlimited',x=>{const val=flag(x,'stockUnlimited'),current=db.prepare('SELECT stock_unlimited FROM variant_editor_details WHERE store_id=? AND sku=?').get(storeId,v.sku)?.stock_unlimited??0;if((val??0)===current)return val;
     if(db.prepare("SELECT 1 FROM inventory_reservations WHERE store_id=? AND sku=? AND status='active' AND expires_at>? LIMIT 1").get(storeId,v.sku,Date.now()))throw Object.assign(new Error('Há reservas ativas; não é possível mudar o controle de estoque.'),{code:'CONFLICT'});
     if(db.prepare("SELECT 1 FROM orders o,json_each(o.items) j WHERE o.store_id=? AND o.status IN ('pending','payment_failed') AND json_extract(j.value,'$.sku')=? LIMIT 1").get(storeId,v.sku))throw Object.assign(new Error('Há pedidos pendentes para esta variante.'),{code:'CONFLICT'});
     if(val&&db.prepare('SELECT track_lots FROM stock_sku_config WHERE store_id=? AND sku=?').get(storeId,v.sku)?.track_lots)throw Object.assign(new Error('Estoque por lote não pode ser ilimitado.'),{code:'CONFLICT'});return val;}],
   ['imageId','image_id',x=>{if(x==null||x==='')return null;if(typeof x!=='string'||!db.prepare("SELECT 1 FROM product_media WHERE store_id=? AND product_id=? AND id=? AND kind='image'").get(storeId,productId,x))throw bad('imageId');return x;}],
   ['optionValues','option_values',x=>{if(!Array.isArray(x)||x.length>3)throw bad('optionValues');const vals=x.map(y=>str(y,'optionValue',60));if(vals.some(y=>!y))throw bad('optionValues');const attrs=db.prepare('SELECT attributes FROM product_editor_attributes WHERE store_id=? AND product_id=?').get(storeId,productId);if(vals.length!==JSON.parse(attrs?.attributes??'[]').length)throw bad('optionValues');return JSON.stringify(vals);}]
  ])if(own(v,key))db.prepare('INSERT INTO variant_editor_details(store_id,sku,'+col+') VALUES (?,?,?) ON CONFLICT(store_id,sku) DO UPDATE SET '+col+'=excluded.'+col).run(storeId,v.sku,validate(v[key]));

  if(['weightG','heightCm','widthCm','lengthCm'].some(k=>own(v,k))){
   const weight=get('weightG',x=>number(x,'weightG',100000));
   const height=get('heightCm',x=>number(x,'heightCm',300));
   const width=get('widthCm',x=>number(x,'widthCm',300));
   const length=get('lengthCm',x=>number(x,'lengthCm',300));
   db.prepare(`INSERT INTO variant_attrs(store_id,sku,weight_g,height_cm,width_cm,length_cm,estimated) VALUES (?,?,?,?,?,?,0)
     ON CONFLICT(store_id,sku) DO UPDATE SET weight_g=excluded.weight_g,height_cm=excluded.height_cm,width_cm=excluded.width_cm,length_cm=excluded.length_cm,estimated=0`).run(storeId,v.sku,weight,height,width,length);
  }
 }
 if(db.prepare('SELECT 1 FROM variants v JOIN variant_editor_details d ON d.store_id=v.store_id AND d.sku=v.sku WHERE v.store_id=? AND v.product_id=? AND d.promotional_price_cents IS NOT NULL AND d.promotional_price_cents>=v.price_cents LIMIT 1').get(storeId,productId))throw bad('ajuste ou remova o preço promocional antes de reduzir o preço normal');
 const structured=readProductEditor(db,storeId,productId);const combos=new Set();for(const v of structured.variants){if(!v.optionValues.length)continue;if(v.optionValues.length!==structured.attributes.length)throw bad('atributos incompatíveis com variante existente');const key=JSON.stringify(v.optionValues.map(x=>x.toLowerCase()));if(combos.has(key))throw bad('combinação de variante repetida');combos.add(key);}
}
function readVariant(db,storeId,sku){
 return {...db.prepare('SELECT cost_cents AS costCents,barcode,mpn,age_group AS ageGroup,gender FROM variant_editor_details WHERE store_id=? AND sku=?').get(storeId,sku),
 ...db.prepare('SELECT weight_g AS weightG,height_cm AS heightCm,width_cm AS widthCm,length_cm AS lengthCm FROM variant_attrs WHERE store_id=? AND sku=?').get(storeId,sku)};
}

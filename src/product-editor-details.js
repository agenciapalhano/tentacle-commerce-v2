// Informações do editor de produtos, persistidas no catálogo local.
// Referência: central oficial Nuvemshop, cadastro e edição de produto.
// Dados ausentes permanecem nulos. Não dispara sincronização, publicação ou IA.
const bad=(field)=>Object.assign(new Error('Campo inválido: '+field),{code:'BAD_REQUEST'});
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const obj=(v,f)=>{if(!v||typeof v!=='object'||Array.isArray(v))throw bad(f);return v;};
const str=(v,f,max)=>{if(v==null||v==='')return null;if(typeof v!=='string'||v.length>max)throw bad(f);return v.trim()||null;};
const number=(v,f,max)=>{if(v==null||v==='')return null;if(!Number.isSafeInteger(v)||v<0||v>max)throw bad(f);return v;};
const choice=(v,f,allowed)=>{if(v==null||v==='')return null;if(!allowed.includes(v))throw bad(f);return v;};
export function readProductEditor(db,storeId,productId){
 const product=db.prepare('SELECT brand FROM product_editor_details WHERE store_id=? AND product_id=?').get(storeId,productId);
 const variants=db.prepare(`SELECT v.sku,d.cost_cents AS costCents,d.barcode,d.mpn,d.age_group AS ageGroup,d.gender,
   a.weight_g AS weightG,a.height_cm AS heightCm,a.width_cm AS widthCm,a.length_cm AS lengthCm
   FROM variants v LEFT JOIN variant_editor_details d ON d.store_id=v.store_id AND d.sku=v.sku
   LEFT JOIN variant_attrs a ON a.store_id=v.store_id AND a.sku=v.sku
   WHERE v.store_id=? AND v.product_id=? ORDER BY v.id`).all(storeId,productId);
 return {brand:product?.brand??null,variants};
}
export function writeProductEditor(db,storeId,productId,patch){
 obj(patch,'editor');
 for(const key of Object.keys(patch))if(!['brand','variants'].includes(key))throw bad(key);
 if(own(patch,'brand'))db.prepare('INSERT INTO product_editor_details(store_id,product_id,brand) VALUES (?,?,?) ON CONFLICT(store_id,product_id) DO UPDATE SET brand=excluded.brand').run(storeId,productId,str(patch.brand,'brand',120));
 if(!own(patch,'variants'))return;
 if(!Array.isArray(patch.variants)||patch.variants.length>100)throw bad('variants');
 const seen=new Set();
 for(const input of patch.variants){
  const v=obj(input,'variant');
  if(typeof v.sku!=='string'||seen.has(v.sku)||!db.prepare('SELECT 1 FROM variants WHERE store_id=? AND product_id=? AND sku=?').get(storeId,productId,v.sku))throw bad('variant sku');
  seen.add(v.sku);
  const existing=readVariant(db,storeId,v.sku);
  const allowed=['sku','costCents','barcode','mpn','ageGroup','gender','weightG','heightCm','widthCm','lengthCm'];
  for(const key of Object.keys(v))if(!allowed.includes(key))throw bad(key);
  const get=(k,validate)=>own(v,k)?validate(v[k]):existing[k]??null;
  const cost=get('costCents',x=>number(x,'costCents',100000000));
  const barcode=get('barcode',x=>{const y=str(x,'barcode',14);if(y&&!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(y))throw bad('barcode');return y;});
  const mpn=get('mpn',x=>str(x,'mpn',100));
  const age=get('ageGroup',x=>choice(x,'ageGroup',['newborn','infant','toddler','kids','adult']));
  const gender=get('gender',x=>choice(x,'gender',['female','male','unisex']));
  if(['costCents','barcode','mpn','ageGroup','gender'].some(k=>own(v,k)))db.prepare(`INSERT INTO variant_editor_details(store_id,sku,cost_cents,barcode,mpn,age_group,gender) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(store_id,sku) DO UPDATE SET cost_cents=excluded.cost_cents,barcode=excluded.barcode,mpn=excluded.mpn,age_group=excluded.age_group,gender=excluded.gender`).run(storeId,v.sku,cost,barcode,mpn,age,gender);
  if(['weightG','heightCm','widthCm','lengthCm'].some(k=>own(v,k))){
   const weight=get('weightG',x=>number(x,'weightG',100000));
   const height=get('heightCm',x=>number(x,'heightCm',300));
   const width=get('widthCm',x=>number(x,'widthCm',300));
   const length=get('lengthCm',x=>number(x,'lengthCm',300));
   db.prepare(`INSERT INTO variant_attrs(store_id,sku,weight_g,height_cm,width_cm,length_cm,estimated) VALUES (?,?,?,?,?,?,0)
     ON CONFLICT(store_id,sku) DO UPDATE SET weight_g=excluded.weight_g,height_cm=excluded.height_cm,width_cm=excluded.width_cm,length_cm=excluded.length_cm,estimated=0`).run(storeId,v.sku,weight,height,width,length);
  }
 }
}
function readVariant(db,storeId,sku){
 return {...db.prepare('SELECT cost_cents AS costCents,barcode,mpn,age_group AS ageGroup,gender FROM variant_editor_details WHERE store_id=? AND sku=?').get(storeId,sku),
 ...db.prepare('SELECT weight_g AS weightG,height_cm AS heightCm,width_cm AS widthCm,length_cm AS lengthCm FROM variant_attrs WHERE store_id=? AND sku=?').get(storeId,sku)};
}

// R14: vincula bytes verificados à mídia existente, sem publicar nem duplicar.
import {register} from './router.js';
import {S,bad,newId,nowIso,tx,rec} from './kit.js';
import {assertStorageRoom} from '../storage-core.js';
import {originalImageUrl,verifyWebp,maxMediaBytes} from '../source-media-r13.js';
register([['POST','/api/stores/:sid/products/:pid/media/:mid/recover-original',c=>{
 const s=S(c,'commerce.write','catalog'),db=c.engine.db,b=c.body??{};
 if(b.confirm!==true||c.principal.apiKey)throw bad('FORBIDDEN','confirmação obrigatória');
 const u=originalImageUrl(b.originalUrl);
 if(typeof b.dataBase64!=='string'||b.dataBase64.length>Math.ceil(maxMediaBytes/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(b.dataBase64)||typeof b.sha256!=='string')throw bad('BAD_REQUEST','bytes e hash obrigatórios');
 const bytes=Buffer.from(b.dataBase64,'base64'),meta=verifyWebp(bytes,b.sha256);
 const result=tx(db,()=>{
  const p=db.prepare('SELECT id,status FROM products WHERE store_id=? AND id=?').get(s.id,c.params.pid);
  if(!p)throw bad('NOT_FOUND');if(p.status!=='draft')throw bad('CONFLICT','recuperação somente em rascunho');
  const m=db.prepare("SELECT id,url,alt,position FROM product_media WHERE store_id=? AND product_id=? AND id=? AND kind='image'").get(s.id,p.id,c.params.mid);if(!m)throw bad('NOT_FOUND');
  if(m.url.startsWith('asset:')){const prior=db.prepare('SELECT sha256 FROM store_assets WHERE store_id=? AND id=?').get(s.id,m.url.slice(6));if(prior?.sha256===meta.sha256)return {mediaId:m.id,assetId:m.url.slice(6),replayed:true};throw bad('CONFLICT','mídia já substituída');}
  if(m.url!==u.href)throw bad('CONFLICT','URL original divergente');
  let aid=db.prepare('SELECT id FROM store_assets WHERE store_id=? AND sha256=? AND mime=? LIMIT 1').get(s.id,meta.sha256,meta.mime)?.id;
  if(!aid){assertStorageRoom(c.engine,c.principal,s,bytes.length);aid=newId('ast');db.prepare('INSERT INTO store_assets(id,store_id,name,mime,size,sha256,data,alt,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(aid,s.id,aid+'.webp',meta.mime,meta.size,meta.sha256,bytes,m.alt??'',c.principal.id,nowIso());}
  if(!db.prepare('UPDATE product_media SET url=? WHERE store_id=? AND product_id=? AND id=? AND url=?').run('asset:'+aid,s.id,p.id,m.id,u.href).changes)throw bad('CONFLICT','mídia mudou');
  return {mediaId:m.id,assetId:aid,replayed:false};
 });rec(c,s,'migration.media.recover',result.mediaId,{originalUrl:u.href,sha256:meta.sha256});return {...result,...meta};
},{max:3200000}]]);

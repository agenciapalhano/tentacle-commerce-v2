// R17: entrega somente de imagens associadas a produtos ativos, dentro da mesma loja.
const types=new Set(['image/webp','image/jpeg','image/png','image/gif']);
export function mediaHref(base,url){
 return typeof url==='string'&&/^asset:[\w.-]+$/.test(url)?base+'/media/'+encodeURIComponent(url.slice(6)):url;
}
export function visibleProductAsset(db,storeId,assetId){
 const a=db.prepare("SELECT a.mime,a.data FROM store_assets a JOIN product_media m ON m.store_id=a.store_id AND m.url='asset:'||a.id JOIN products p ON p.id=m.product_id AND p.store_id=m.store_id LEFT JOIN product_editor_details e ON e.store_id=p.store_id AND e.product_id=p.id WHERE a.store_id=? AND a.id=? AND m.kind='image' AND p.status='active' AND COALESCE(e.visibility,'visible') IN ('visible','unlisted') LIMIT 1").get(storeId,assetId);
 if(!a||!types.has(a.mime)||!a.data||!a.data.length)return null;
 return {__binary:Buffer.from(a.data),__type:a.mime,__headers:{'X-Robots-Tag':'noindex, nofollow','Cache-Control':'private, no-store'}};
}

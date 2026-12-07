// R12: endpoint privado, leitura e auditoria. Não carrega mídia, não importa produtos, não altera SEO.
import {register} from './router.js';
import {S,rec} from './kit.js';
import {sourcePathsReport} from '../migration-source-review.js';
register([['POST','/api/stores/:sid/migration/source-review',c=>{
 const s=S(c,'commerce.read','settings');S(c,'commerce.read','catalog');const db=c.engine.db;
 const report=sourcePathsReport(c.body.evidence,row=>{
  const slug=row.path.split('/').filter(Boolean).at(-1);
  if(row.type==='product'){const p=db.prepare('SELECT p.id,p.status,x.slug,x.canonical FROM product_seo x JOIN products p ON p.id=x.product_id AND p.store_id=x.store_id WHERE x.store_id=? AND x.slug=?').get(s.id,slug);return p?{kind:'product',id:p.id,status:p.status,canonical:p.canonical,previewPath:'/produtos/'+p.slug+'/'}:null;}
  if(row.type==='category'){
   let p=db.prepare('SELECT id,slug,parent_id FROM categories WHERE store_id=? AND slug=?').get(s.id,slug);if(!p)return null;const id=p.id,parts=[],visited=new Set();while(p){if(visited.has(p.id))return null;visited.add(p.id);parts.unshift(p.slug);p=p.parent_id?db.prepare('SELECT id,slug,parent_id FROM categories WHERE store_id=? AND id=?').get(s.id,p.parent_id):null;}
   return '/'+parts.join('/')+'/'===row.path?{kind:'category',id,requiresPublicRoute:true}:null;
  }
  if(row.path==='/'){const site=db.prepare('SELECT slug FROM store_site WHERE store_id=?').get(s.id);return site?{kind:'home',siteSlug:site.slug}:null;}
  const p=db.prepare('SELECT id,published FROM site_pages WHERE store_id=? AND slug=?').get(s.id,slug);return p?{kind:'page',id:p.id,published:Boolean(p.published),requiresPublicRoute:true}:null;
 });rec(c,s,'migration.source_review',s.id,{matched:report.matched,unmatched:report.unmatched});return report;
},{max:2_000_000}]]);

// R14: auditoria de CSV oficial, sem importar nem publicar. Preserva valores brutos.
import {createHash} from 'node:crypto';
const err=m=>Object.assign(new Error(m),{code:'BAD_REQUEST'});
const key=x=>x.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
function csv(text,sep){
 const rows=[];let row=[],v='',quoted=false,closed=false;
 const field=()=>{row.push(v);v='';closed=false;};
 const line=()=>{field();if(row.some(x=>x!==''))rows.push(row);row=[];if(rows.length>200001)throw err('CSV excede limite');};
 for(let i=0;i<text.length;i++){const ch=text[i];if(quoted){if(ch==='"'){if(text[i+1]==='"'){v+='"';i++;}else{quoted=false;closed=true;}}else v+=ch;}
 else if(ch===sep)field();else if(ch==='\n'||ch==='\r'){if(ch==='\r'&&text[i+1]==='\n')i++;line();}
 else if(ch==='"'&&!v&&!closed)quoted=true;else if(closed||ch==='"')throw err('CSV malformado');else v+=ch;}
 if(quoted)throw err('aspas CSV não encerradas');line();return rows;
}
const required=['identificador url','nome','sku','preco','estoque'];
export function readNuvemshopExport(text){
 if(typeof text!=='string'||!text.length||text.length>50_000_000)throw err('CSV inválido');
 text=text.replace(/^\uFEFF/,'');
 const options=[',',';'].flatMap(sep=>{try{const rows=csv(text,sep),h=(rows[0]??[]).map(key);return required.every(k=>h.includes(k))?[{rows,h}]:[];}catch{return [];}});
 if(options.length!==1)throw err('Cabeçalhos obrigatórios ou separador CSV inválido');
 const {rows,h}=options[0];if(new Set(h).size!==h.length||h.some(x=>!x))throw err('Cabeçalho repetido ou vazio');
 if(rows.length<2)throw err('Exportação sem produtos');
 return rows.slice(1).map((row,i)=>{if(row.length!==h.length)throw err('Quantidade de colunas divergente na linha '+(i+2));return Object.fromEntries(h.map((k,j)=>[k,row[j]]));});
}
export function decodeNuvemshopExport(bytes){try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{return new TextDecoder('windows-1252').decode(bytes)}}
const money=x=>{let s=x.trim();if(/^\d{1,3}(,\d{3})+\.\d{2}$/.test(s))s=s.replace(/,/g,'');if(!/^\d{1,7}(?:[.,]\d{1,2})?$/.test(s))return null;const [a,b='']=s.replace(',','.').split('.');const n=Number(a)*100+Number(b.padEnd(2,'0'));return n<=100000000?n:null;};
const stock=x=>{const s=x.trim();return s==='-'?{kind:'unlimited',quantity:null}:/^\d{1,7}$/.test(s)&&Number(s)<=1000000?{kind:'finite',quantity:Number(s)}:{kind:'unknown',quantity:null};};
export function reviewNuvemshopExport(text,expectedPaths){
 if(!Array.isArray(expectedPaths)||expectedPaths.some(x=>typeof x!=='string'||!/^\/produtos\/[a-z0-9_-]+\/$/.test(x))||new Set(expectedPaths).size!==expectedPaths.length)throw err('Inventário de URLs inválido');
 const rows=readNuvemshopExport(text),groups=new Map(),skus=new Map(),issues=[];
 const add=(line,code,detail)=>issues.push({line,code,detail});
 for(const [i,row] of rows.entries()){
  const line=i+2,handle=row['identificador url'].trim(),path='/produtos/'+handle+'/',rawSku=row.sku,trimmed=rawSku.trim();
  if(!/^[a-z0-9_-]+$/.test(handle)||(!row.nome.trim()&&!groups.has(path)))add(line,'INVALID_PRODUCT',handle);
  const price=money(row.preco),balance=stock(row.estoque);if(price===null)add(line,'INVALID_PRICE',handle);if(balance.kind==='unknown')add(line,'UNKNOWN_STOCK',handle);
  const options=[];for(let j=1;j<=3;j++){const name=(row['nome da variacao '+j]??'').trim(),value=(row['valor da variacao '+j]??'').trim();if(Boolean(name)!==Boolean(value))add(line,'INCOMPLETE_OPTION',String(j));if(name&&value)options.push({name,value});}
  const identity=JSON.stringify([handle,options]);const group=groups.get(path)??{path,handle,variants:[],identities:new Set()};
  if(group.identities.has(identity))add(line,'DUPLICATE_VARIANT',handle);group.identities.add(identity);
  if(trimmed){const norm=trimmed.toUpperCase();if(skus.has(norm))add(line,'DUPLICATE_SKU',trimmed);skus.set(norm,line);if(rawSku!==trimmed||!/^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/.test(trimmed))add(line,'SKU_REQUIRES_MAPPING',trimmed);}
  const proposedInternalReference=trimmed?null:'NS-V-'+createHash('sha256').update(identity).digest('hex').slice(0,24);
  group.variants.push({line,sourceSkuRaw:rawSku,skuState:trimmed?'present':'explicit_empty',proposedInternalReference,priceCents:price,stock:balance,options,sourceRow:row});groups.set(path,group);
 }
 const products=[...groups.values()].map(({identities,...p})=>p),expected=new Set(expectedPaths),missing=expectedPaths.filter(x=>!groups.has(x)),extra=products.filter(p=>!expected.has(p.path)).map(p=>p.path);
 return {source:'nuvemshop-official-csv-supplied-by-operator',sourceSha256:createHash('sha256').update(text).digest('hex'),products,counts:{products:products.length,variants:rows.length,skuPresent:rows.filter(r=>r.sku.trim()).length,skuEmpty:rows.filter(r=>!r.sku.trim()).length},missing,extra,issues,requiresInternalReferenceApproval:rows.some(r=>!r.sku.trim()),readyForMappingReview:!issues.length&&!missing.length,commercialImportApproved:false};
}

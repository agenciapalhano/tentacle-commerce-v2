// Input and payload contracts: the server remains the authority for prices and permissions.
export function centsFromInput(value,{positive=false}={}) {
 const s=String(value).trim().replace(',','.');
 if(!/^\d{1,8}(?:\.\d{1,2})?$/.test(s))throw Error('Informe um valor válido com até duas casas decimais.');
 const [whole,fraction='']=s.split('.');
 const n=Number(whole)*100+Number(fraction.padEnd(2,'0'));
 if(!Number.isSafeInteger(n)||n>1000000000||(positive&&n===0))throw Error('Valor fora do limite permitido.');
 return n;
}
export const inputMoney=c=>Number.isInteger(c)&&c>=0?(c/100).toFixed(2):'';
export function pricePayload(p,price,variants){
 if(!p||!Number.isInteger(p.priceCents)||!Array.isArray(p.variants)||!p.variants.length||p.variants.some(v=>!Number.isInteger(v.priceCents)||typeof v.sku!=='string'))throw Error('Produto não possui um conjunto completo de preços.');
 if(new Set(p.variants.map(v=>v.sku)).size!==p.variants.length)throw Error('Variantes duplicadas.');
 return {priceCents:centsFromInput(price),expectedPriceCents:p.priceCents,variants:p.variants.map(v=>({sku:v.sku,expectedPriceCents:v.priceCents,priceCents:centsFromInput(variants[v.sku])}))};
}
export function productDraft({sku,title,price,description,stock}){
 sku=String(sku).trim();title=String(title).trim();description=String(description??'').trim();
 if(!/^[A-Za-z0-9][A-Za-z0-9._\-]{0,39}$/.test(sku)||!title||title.length>160||description.length>4000||!/^\d{1,7}$/.test(String(stock))||Number(stock)>1000000)throw Error('Confira SKU, nome, descrição e estoque.');
 const priceCents=centsFromInput(price);
 if(priceCents>100000000)throw Error('Preço fora do limite do cadastro.');
 return {sku,title,description,priceCents,stock:Number(stock),status:'draft'};
}
export function couponDraft({name,code,kind,value}){
 name=String(name).trim();code=String(code).trim().toUpperCase();
 if(!name||name.length>80||!/^[A-Z0-9_-]{3,30}$/.test(code)||!['percent','fixed'].includes(kind))throw Error('Nome, código ou tipo inválido.');
 const n=centsFromInput(value,{positive:true});if(kind==='percent'&&n>10000)throw Error('Percentual não pode ultrapassar 100%.');
 return {name,code,kind,value:n,conditions:{},stackable:false};
}

export function catalogStock(p){
 const vs=p?.variants,extra=p?.editor?.variants;
 if(!Array.isArray(vs)||!vs.length||vs.some(v=>!Number.isSafeInteger(v.stock)||v.stock<0)||!Array.isArray(extra))return '—';
 const by=new Map(extra.map(v=>[v.sku,v]));
 if(vs.some(v=>!by.has(v.sku)))return '—';
 const unlimited=vs.filter(v=>by.get(v.sku).stockUnlimited===true).length;
 if(unlimited===vs.length)return 'Ilimitado';
 const qty=vs.filter(v=>by.get(v.sku).stockUnlimited!==true).reduce((a,v)=>a+v.stock,0);
 return unlimited?qty+' + ilimitado':qty;
}
export function catalogPromotion(p,format){
 const vs=p?.variants,extra=p?.editor?.variants;
 if(!Array.isArray(vs)||!vs.length||!Array.isArray(extra))return '—';
 const by=new Map(extra.map(v=>[v.sku,v]));
 if(vs.some(v=>!by.has(v.sku)))return '—';
 const prices=vs.map(v=>by.get(v.sku).promotionalPriceCents).filter(v=>Number.isSafeInteger(v)&&v>=0);
 if(!prices.length)return '—';
 const min=Math.min(...prices),max=Math.max(...prices);
 const value=min===max?format(min):format(min)+' – '+format(max);
 return prices.length<vs.length?value+' (parcial)':value;
}

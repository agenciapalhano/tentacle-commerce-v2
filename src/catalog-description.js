// Renderização segura de texto formatado: não interpreta HTML recebido do catálogo.
const escape=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
export function descriptionHtml(value){
 const inline=t=>escape(t).replace(/\*\*([^*\n]+)\*\*/g,'<strong>$1</strong>').replace(/\*([^*\n]+)\*/g,'<em>$1</em>');
 let out='',list=false;
 for(const line of String(value??'').split('\n')){
  if(line.startsWith('- ')){if(!list){out+='<ul>';list=true;}out+='<li>'+inline(line.slice(2))+'</li>';continue;}
  if(list){out+='</ul>';list=false;}
  if(line.startsWith('## '))out+='<h3>'+inline(line.slice(3))+'</h3>';else if(line.trim())out+='<p>'+inline(line)+'</p>';
 }
 if(list)out+='</ul>';return out;
}

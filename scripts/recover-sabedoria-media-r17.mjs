// R17: cópia retomável das 61 mídias pendentes. Nunca inicia servidor ou altera banco.
import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {fetchOriginalWebp,verifyWebp,originalImageUrl} from '../src/source-media-r13.js';
const list=await fs.readFile(new URL('./sabedoria-media-pending-r17.txt',import.meta.url),'utf8');
if(createHash('sha256').update(list).digest('hex')!=='765b50f1daaa3ae0b0b7e78e1faa9288bb8cd0686c519fd351c9f44a8eee4e0e')throw Error('inventário divergente');
const names=list.trim().split('\n');
if(names.length!==61||new Set(names).size!==61)throw Error('inventário inválido');
const base='https://dcdn-us.mitiendanube.com/stores/006/846/847/products/';
for(const n of names)originalImageUrl(base+n);
if(process.argv[2]==='--check-list'){console.log('61 URLs originais conferidas');process.exit(0);}
const [out,flag]=process.argv.slice(2);
if(!out||!['--fetch-approved','--audit-only'].includes(flag))throw Error('Uso: node scripts/recover-sabedoria-media-r17.mjs DIRETORIO --fetch-approved (ou --audit-only)');
await fs.mkdir(out,{recursive:true,mode:0o700});const root=await fs.realpath(out);
if((await fs.lstat(out)).isSymbolicLink())throw Error('diretório simbólico proibido');
const report=[];
for(const name of names){
 const url=base+name, dest=path.join(root,name);
 try{
  let exists=false;try{const st=await fs.lstat(dest);if(!st.isFile()||st.isSymbolicLink())throw Error('arquivo não regular');exists=true;}catch(e){if(e.code!=='ENOENT')throw e;}
  if(exists){const info=verifyWebp(await fs.readFile(dest));report.push({url,name,state:'verified_existing',...info});continue;}
  if(flag==='--audit-only'){report.push({url,name,state:'missing'});continue;}
  let got,last;for(let i=0;i<2;i++){try{got=await fetchOriginalWebp(url);break;}catch(e){last=e;}}
  if(!got)throw last;
  const tmp=path.join(root,'.partial-'+randomUUID());
  try{await fs.writeFile(tmp,got.bytes,{flag:'wx',mode:0o600});verifyWebp(await fs.readFile(tmp),got.sha256);await fs.link(tmp,dest);}finally{await fs.unlink(tmp).catch(()=>{});}
  report.push({url,name,state:'downloaded',sha256:got.sha256,size:got.size,mime:got.mime});
 }catch(e){report.push({url,name,state:'failed',reason:String(e.message).slice(0,160)});}
 console.log(name+': '+report.at(-1).state);
}
const recovered=report.filter(r=>['verified_existing','downloaded'].includes(r.state)).length;
await fs.writeFile(path.join(root,'report-r17-'+randomUUID()+'.json'),JSON.stringify({total:names.length,recovered,results:report},null,2),{flag:'wx',mode:0o600});
console.log(JSON.stringify({total:61,recovered,pending:61-recovered}));if(recovered!==61)process.exitCode=1;

// Recupera arquivos binários em diretório isolado. Não importa, não altera DNS nem inicia servidor.
import fs from 'node:fs/promises';import path from 'node:path';
import {fetchOriginalWebp,originalImageUrl,verifyWebp} from '../src/source-media-r13.js';
const [evidenceFile,outDir,flag]=process.argv.slice(2);
if(!evidenceFile||!outDir||flag!=='--fetch-approved')throw Error('Uso: node scripts/recover-source-media-r13.mjs evidencias.json diretorio-novo --fetch-approved');
const evidence=JSON.parse(await fs.readFile(evidenceFile,'utf8'));
if(!Array.isArray(evidence.remoteImages)||!evidence.remoteImages.length||evidence.remoteImages.length>500)throw Error('inventário inválido');
const rows=evidence.remoteImages.map(row=>{const u=originalImageUrl(row.url);return {url:u.href,productUrl:row.product_url,name:path.posix.basename(u.pathname)}});
if(new Set(rows.map(x=>x.name)).size!==rows.length)throw Error('nomes duplicados');
await fs.mkdir(outDir,{recursive:false,mode:0o700});
const results=[];
for(const row of rows){try{const r=await fetchOriginalWebp(row.url);await fs.writeFile(path.join(outDir,row.name),r.bytes,{flag:'wx',mode:0o600});verifyWebp(await fs.readFile(path.join(outDir,row.name)),r.sha256);results.push({...row,state:'verified_binary',sha256:r.sha256,size:r.size});}catch(e){results.push({...row,state:'failed',reason:String(e.message).slice(0,180)});}}
const report={source:evidenceFile,total:rows.length,recovered:results.filter(x=>x.state==='verified_binary').length,results};
await fs.writeFile(path.join(outDir,'manifest.json'),JSON.stringify(report,null,2),{flag:'wx',mode:0o600});console.log(JSON.stringify({total:report.total,recovered:report.recovered}));if(report.recovered!==report.total)process.exitCode=1;

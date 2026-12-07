import {readFileSync,existsSync,lstatSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const inventory=JSON.parse(readFileSync(path.join(root,'deploy/commerce-nimbus/source-manifest.json'),'utf8'));
const digest=b=>createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const fail=[];const known=new Set(inventory.files.map(x=>x.path));
for(const f of inventory.files){const p=path.join(root,f.path);if(!existsSync(p)){fail.push('AUSENTE '+f.path);continue;}if(!lstatSync(p).isFile()){fail.push('TIPO INVÁLIDO '+f.path);continue;}if(digest(readFileSync(p))!==f.sha)fail.push('ALTERADO '+f.path);}
const allowedExtra=new Set(['admin-nimbus/package-lock.json','src/web/nimbus-admin/index.html','src/web/nimbus-admin/app.js','src/web/nimbus-admin/app.css']);
function scan(rel){const p=path.join(root,rel);if(!existsSync(p))return;for(const e of readdirSync(p,{withFileTypes:true})){const f=rel+'/'+e.name;if(f==='admin-nimbus/node_modules')continue;if(e.isDirectory())scan(f);else if(!known.has(f)&&!allowedExtra.has(f))fail.push('NÃO INVENTARIADO '+f);}}
for(const dir of inventory.requiredRoots)scan(dir);
if(process.argv.includes('--compiled'))for(const f of ['admin-nimbus/package-lock.json','src/web/nimbus-admin/index.html','src/web/nimbus-admin/app.js','src/web/nimbus-admin/app.css']){const p=path.join(root,f);if(!existsSync(p)||!lstatSync(p).isFile()||!lstatSync(p).size)fail.push('BUILD/LOCK AUSENTE '+f);}
if(fail.length){console.error(fail.join('\n'));process.exit(1);}
console.log('OK: '+inventory.files.length+' arquivos comerciais e auxiliares preservados'+(process.argv.includes('--compiled')?'; lockfile e três artefatos Nimbus presentes (não é homologação funcional)':'')+'.');

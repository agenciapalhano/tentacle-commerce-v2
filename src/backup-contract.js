// R12: validação de integridade e isolamento antes da restauração.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const corrupt=m=>Object.assign(new Error(m),{code:'BACKUP_CORRUPT'});
export function listBackupFiles(root){
 if(!fs.lstatSync(root).isDirectory()||fs.lstatSync(root).isSymbolicLink())throw corrupt('diretório inválido');
 const out=[];
 function visit(dir){
  for(const e of fs.readdirSync(dir,{withFileTypes:true})){
   const abs=path.join(dir,e.name);
   if(e.isSymbolicLink())throw corrupt('link simbólico não permitido');
   if(e.isDirectory())visit(abs);else if(e.isFile())out.push(path.relative(root,abs).split(path.sep).join('/'));else throw corrupt('arquivo especial não permitido');
  }
 }
 visit(root);return out.sort();
}
export function verifyBackupManifest(root,manifest){
 if(!manifest||!Array.isArray(manifest.files)||!manifest.files.length||!Number.isFinite(manifest.createdAtMs))throw corrupt('manifesto inválido');
 const actual=listBackupFiles(root).filter(x=>x!=='manifest.json'),seen=new Set();
 for(const f of manifest.files){
  const p=f?.path;
  if(typeof p!=='string'||p==='manifest.json'||p.includes('\\')||p.split('/').some(x=>!x||x==='.'||x==='..')||seen.has(p)||!/^[a-f0-9]{64}$/.test(f.sha256??''))throw corrupt('entrada inválida no manifesto');
  seen.add(p);
 }
 if(!seen.has('pilot.db')||actual.length!==seen.size||actual.some(x=>!seen.has(x)))throw corrupt('arquivo ausente ou não inventariado');
 for(const f of manifest.files){const hash=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,f.path))).digest('hex');if(hash!==f.sha256)throw corrupt('integridade: '+f.path);}
 return actual;
}
export function assertSeparatePaths(a,b){
 const canonical=p=>{const abs=path.resolve(p);if(fs.existsSync(abs))return fs.realpathSync(abs);const parent=path.dirname(abs);return parent===abs?abs:path.join(canonical(parent),path.basename(abs));};
 const x=canonical(a),y=canonical(b);
 if(x===y||x.startsWith(y+path.sep)||y.startsWith(x+path.sep))throw corrupt('origem e destino sobrepostos');
}

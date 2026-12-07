import fs from 'node:fs';
import {reviewNuvemshopExport,decodeNuvemshopExport} from '../src/nuvemshop-export-r14.js';
const [csv,evidence,out]=process.argv.slice(2);
if(!csv||!evidence||!out)throw Error('Uso: node scripts/review-nuvemshop-export-r14.mjs exportacao.csv evidencia.json relatorio-novo.json');
const e=JSON.parse(fs.readFileSync(evidence,'utf8')),report=reviewNuvemshopExport(decodeNuvemshopExport(fs.readFileSync(csv)),e.sourceInventory.filter(x=>x.type==='product').map(x=>x.path));
fs.writeFileSync(out,JSON.stringify(report,null,2),{flag:'wx',mode:0o600});console.log(JSON.stringify({counts:report.counts,missing:report.missing.length,extra:report.extra.length,issues:report.issues.length,readyForMappingReview:report.readyForMappingReview}));if(!report.readyForMappingReview)process.exitCode=1;

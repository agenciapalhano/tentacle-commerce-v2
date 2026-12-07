// Uso: node scripts/review-migration-source.mjs /caminho/evidencias.json
import fs from 'node:fs';
import {validateSourceReview} from '../src/migration-source-review.js';
try{const e=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));console.log(JSON.stringify(validateSourceReview(e),null,2));}catch(e){console.error(e.message);process.exitCode=1;}

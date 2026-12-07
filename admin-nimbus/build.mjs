import {build} from 'esbuild';
import {mkdir,copyFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const dir=path.dirname(fileURLToPath(import.meta.url));
const out=path.resolve(dir,'../src/web/nimbus-admin');
await mkdir(out,{recursive:true});
await build({absWorkingDir:dir,entryPoints:['app.jsx'],outfile:path.join(out,'app.js'),bundle:true,platform:'browser',format:'esm',minify:true,sourcemap:false,loader:{'.woff':'dataurl','.woff2':'dataurl','.ttf':'dataurl','.svg':'dataurl','.png':'dataurl'},define:{'process.env.NODE_ENV':'"production"','global':'globalThis'}});
await copyFile(path.join(dir,'index.html'),path.join(out,'index.html'));

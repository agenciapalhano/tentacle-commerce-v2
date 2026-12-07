// R13 — recuperação estritamente das imagens originais da Sabedoria Africana.
import {createHash} from 'node:crypto';
const bad=m=>Object.assign(new Error(m),{code:'BAD_REQUEST'});
export const maxMediaBytes=2097152;
export function originalImageUrl(value){
 let u;try{u=new URL(value)}catch{throw bad('URL original inválida')}
 if(u.origin!=='https://dcdn-us.mitiendanube.com'||u.username||u.password||u.search||u.hash||!/^\/stores\/006\/846\/847\/products\/[A-Za-z0-9_.-]+-1024-1024\.webp$/.test(u.pathname)||u.href!==value)throw bad('URL fora da origem autorizada');
 return u;
}
export function verifyWebp(bytes,expectedHash){
 if(!Buffer.isBuffer(bytes)||bytes.length<20||bytes.length>maxMediaBytes||bytes.toString('ascii',0,4)!=='RIFF'||bytes.toString('ascii',8,12)!=='WEBP'||bytes.readUInt32LE(4)+8!==bytes.length)throw bad('WebP inválido ou fora do limite');
 let offset=12,frames=0;while(offset<bytes.length){if(offset+8>bytes.length)throw bad('chunk WebP truncado');const kind=bytes.toString('ascii',offset,offset+4),len=bytes.readUInt32LE(offset+4);offset+=8+len+(len%2);if(offset>bytes.length)throw bad('chunk WebP truncado');if(['VP8 ','VP8L','ANMF'].includes(kind)&&len>0)frames++;}
 if(offset!==bytes.length||!frames)throw bad('WebP sem quadro de imagem');
 const sha256=createHash('sha256').update(bytes).digest('hex');
 if(expectedHash!==undefined&&(!/^[a-f0-9]{64}$/.test(expectedHash)||sha256!==expectedHash))throw bad('hash divergente');
 return {sha256,size:bytes.length,mime:'image/webp'};
}
export async function fetchOriginalWebp(url,transport=fetch){
 originalImageUrl(url);
 const r=await transport(url,{redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!r.ok||!r.body||!/^image\/webp(?:;|$)/i.test(r.headers.get('content-type')??''))throw bad('CDN não entregou WebP');
 const chunks=[];let n=0;const reader=r.body.getReader();
 try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.byteLength;if(n>maxMediaBytes){await reader.cancel();throw bad('mídia acima de 2 MiB');}chunks.push(Buffer.from(value));}}finally{reader.releaseLock();}
 const bytes=Buffer.concat(chunks);return {bytes,...verifyWebp(bytes)};
}

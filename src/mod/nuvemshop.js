import { register } from './router.js';
import { S, rec, bad } from './kit.js';
import { configFor,readResource,snapshot,RESOURCES,VERSION } from './nuvemshop-client.js';
const inFlight=new Set();
function owner(c,action){const s=S(c,action,'settings');if(c.principal.apiKey||!c.principal.roles.includes('owner'))throw bad('FORBIDDEN','Apenas titular autenticado');return s;}
register([
 ['GET','/api/stores/:sid/nuvemshop/status',c=>{const s=owner(c,'commerce.read'),cfg=configFor(s.id);return {provider:'nuvemshop',version:VERSION,configured:cfg.configured,enabled:cfg.enabled,resources:Object.keys(RESOURCES),mode:'read_only',networkCall:false};}],
 ['POST','/api/stores/:sid/nuvemshop/read',async c=>{const s=owner(c,'commerce.write');if(c.body?.confirm!==true)throw bad('BAD_REQUEST','Confirme a leitura externa');const resource=c.body.resource;if(!Object.hasOwn(RESOURCES,resource))throw bad('BAD_REQUEST','Recurso não permitido');const cfg=configFor(s.id);if(!cfg.configured||!cfg.enabled)throw bad('CONFLICT','Conector não autorizado/configurado');if(inFlight.has(s.id))throw bad('CONFLICT','Leitura em andamento');inFlight.add(s.id);try{const data=await readResource(cfg,resource);owner(c,'commerce.write');const result=snapshot(resource,data);rec(c,s,'nuvemshop.read',resource,{records:result.records,sha256:result.sha256});return {__status:200,body:result};}finally{inFlight.delete(s.id);}}]
]);

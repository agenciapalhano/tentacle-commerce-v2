// Same-origin contract only; bearer is kept in closure memory. No storage, no fixtures.
export function createApi(transport = fetch) {
  let token = null;
  async function request(method, pathname, body, signal) {
    if (!/^\/api\/(?:login|logout|me|stores(?:\/[\w-]+(?:\/[\w./-]+)?)?)(?:\?[^#]*)?$/.test(pathname) ||
        pathname.split('?')[0].split('/').some(x => x === '..' || x === '.')) throw new Error('Rota não autorizada pelo cliente.');
    const r = await transport(pathname, { method, redirect: 'error', cache: 'no-store', credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(token ? { Authorization: 'Bearer '+token } : {}), ...(body === undefined ? {} : {'Content-Type':'application/json'}) },
      ...(body === undefined ? {} : {body: JSON.stringify(body)}), signal });
    let j; try { j = await r.json(); } catch { j = null; }
    if (!r.ok) { if(r.status===401)token=null; const e = new Error(r.status===401?'Sessão inválida ou expirada.':r.status===403?'Sem permissão para esta área.':'Não foi possível concluir a consulta ('+r.status+').'); e.status=r.status; e.code=j?.error?.code; if(r.status===409)e.message='Os dados mudaram ou o estado atual impede a ação. Recarregue antes de tentar novamente.'; if(e.code==='MFA_REQUIRED')e.message='A ação exige confirmação MFA. Use o administrador completo para esta operação.'; throw e; }
    if(j===null)throw new Error('Resposta inválida do servidor.');
    return j;
  }
  return {
    async login(userId,password){ if(token)throw Error('Encerre a sessão anterior.'); const r=await request('POST','/api/login',{userId,password});if(typeof r.token!=='string'||!r.token)throw Error('Sessão inválida.');token=r.token; },
    get(path,signal){return request('GET',path,undefined,signal);},
    write(method,path,body){
      const allow={POST:/^\/api\/stores\/\w+\/(?:products|promotions)$/,PUT:/^\/api\/stores\/\w+\/products\/[\w.-]+\/prices$/};
      if(!Object.hasOwn(allow,method)||!allow[method].test(path))throw Error('Operação não autorizada pelo cliente.');
      return request(method,path,body);
    },
    async logout(){try{if(token)await request('POST','/api/logout');}finally{token=null;}},
    store(id,resource,query={}){if(!/^[\w-]+$/.test(id)||!/^[-\w]+(?:\/[-\w.]+)*$/.test(resource)||resource.split('/').some(x=>x==='..'||x==='.'))throw Error('Recurso inválido.');const q=new URLSearchParams(query).toString();return '/api/stores/'+id+'/'+resource+(q?'?'+q:'');}
  };
}
export const money = v => Number.isFinite(v) ? new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(v/100) : '—';
export const date = v => v && Number.isFinite(Date.parse(v)) ? new Date(v).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}) : '—';
export const stock = variants => !Array.isArray(variants)||!variants.length||variants.some(v=>!Number.isFinite(v.stock))?null:variants.reduce((sum,v)=>sum+v.stock,0);

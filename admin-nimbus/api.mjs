// Same-origin contract only; bearer is kept in closure memory. No storage, no fixtures.
export function createApi(transport = fetch) {
  let token = null; let sessionEpoch=0; let loggingIn=false;
  const stale=()=>Object.assign(new Error('Resposta de sessão anterior descartada.'),{name:'AbortError'});
  async function request(method, pathname, body, signal) {
    if (!/^\/api\/(?:login|logout|mfa|me|stores(?:\/[\w-]+(?:\/[\w./-]+)?)?)(?:\?[^#]*)?$/.test(pathname) ||
        pathname.split('?')[0].split('/').some(x => x === '..' || x === '.')) throw new Error('Rota não autorizada pelo cliente.');
    const requestEpoch=sessionEpoch;
    const r = await transport(pathname, { method, redirect: 'error', cache: 'no-store', credentials: 'same-origin',
      headers: { Accept: 'application/json', ...(token ? { Authorization: 'Bearer '+token } : {}), ...(body === undefined ? {} : {'Content-Type':'application/json'}) },
      ...(body === undefined ? {} : {body: JSON.stringify(body)}), signal });
    let j, validJson=true; try { j = await r.json(); } catch { j = null; validJson=false; }
    if(requestEpoch!==sessionEpoch||signal?.aborted)throw stale();
    if (!r.ok) { if(r.status===401&&pathname!=='/api/mfa'&&requestEpoch===sessionEpoch){token=null;sessionEpoch++;} const e = new Error(r.status===401?'Sessão inválida ou expirada.':r.status===403?'Sem permissão para esta área.':'Não foi possível concluir a consulta ('+r.status+').'); e.status=r.status; e.code=j?.error?.code; if(r.status===409)e.message='Os dados mudaram ou o estado atual impede a ação. Recarregue antes de tentar novamente.'; if(pathname==='/api/mfa'&&r.status===401)e.message='Código inválido ou expirado. Confira o autenticador.'; if(e.code==='MFA_REQUIRED')e.message='Confirme sua identidade no botão Verificar identidade e tente novamente.'; throw e; }
    if(!validJson)throw new Error('Resposta inválida do servidor.');
    return j;
  }
  return {
    async login(userId,password){ if(token||loggingIn)throw Error('Encerre a sessão anterior ou aguarde o login.'); loggingIn=true;try{const r=await request('POST','/api/login',{userId,password});if(typeof r.token!=='string'||!r.token)throw Error('Sessão inválida.');token=r.token;sessionEpoch++;}finally{loggingIn=false;} },
    verifyMfa(code){if(!/^\d{6}$/.test(String(code)))throw Error('Informe o código de seis dígitos.');return request('POST','/api/mfa',{code:String(code)});},
    get(path,signal){return request('GET',path,undefined,signal);},
    write(method,path,body){
      const allow={POST:/^\/api\/stores\/[\w-]+\/(?:site\/pages|kraken\/conversations(?:\/[\w.-]+\/ask)?|theme-engine\/themes(?:\/[\w.-]+\/(?:preview|sections|save))?|products|promotions|categories|collections|products\/[\w.-]+\/(?:categories|media|variant-add|variant-combinations)|orders\/[\w.-]+\/(?:notes|tracking)|migration\/(?:dry-run|loss-report|import))$/,PUT:/^\/api\/stores\/[\w-]+\/(?:payments\/policy|theme-engine\/themes\/[\w.-]+\/(?:settings|order|sections\/[\w.-]+)|products\/[\w.-]+\/(?:prices|seo|tags|media\/[\w.-]+\/alt|catalog-editor|basic-details|stock-level|promotional-prices)|categories\/[\w.-]+|customers\/[\w.-]+)$/};
      if(!Object.hasOwn(allow,method)||!allow[method].test(path))throw Error('Operação não autorizada pelo cliente.');
      if(method==='POST'&&path.endsWith('/site/pages')&&body?.published!==false)throw Error('Página exige rascunho.');
      if(method==='POST'&&path.endsWith('/products')&&(body?.status!=='draft'||(body?.editor?.visibility&&body.editor.visibility!=='hidden')))throw Error('O cadastro inicial exige rascunho.');
      if(method==='POST'&&path.endsWith('/tracking')&&body?.promote!==false)throw Error('O rastreio não pode alterar automaticamente o estado da venda.');
      if(method==='POST'&&/\/migration\/(dry-run|loss-report)$/.test(path)&&(!body?.package||Object.keys(body).some(k=>k!=='package')))throw Error('Somente análise do pacote, sem importação.');
      if(method==='POST'&&path.endsWith('/collections')&&body?.published!==false)throw Error('Coleção deve ser criada sem publicação.');
      if(method==='POST'&&path.endsWith('/migration/import')&&(body?.confirm!==true||body?.preserveStatus!==false||!body?.package||Object.keys(body).some(k=>!['package','confirm','preserveStatus'].includes(k))))throw Error('Importação exige confirmação explícita e preservação em rascunho.');
      return request(method,path,body);
    },
    async logout(){const epoch=sessionEpoch;try{if(token)await request('POST','/api/logout');}finally{if(epoch===sessionEpoch){token=null;sessionEpoch++;}}},
    store(id,resource,query={}){if(!/^[\w-]+$/.test(id)||!/^[-\w]+(?:\/[-\w.]+)*$/.test(resource)||resource.split('/').some(x=>x==='..'||x==='.'))throw Error('Recurso inválido.');const q=new URLSearchParams(query).toString();return '/api/stores/'+id+'/'+resource+(q?'?'+q:'');}
  };
}
export const money = v => Number.isFinite(v) ? new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(v/100) : '—';
export const date = v => v && Number.isFinite(Date.parse(v)) ? new Date(v).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'}) : '—';
export const stock = variants => !Array.isArray(variants)||!variants.length||variants.some(v=>!Number.isFinite(v.stock))?null:variants.reduce((sum,v)=>sum+v.stock,0);

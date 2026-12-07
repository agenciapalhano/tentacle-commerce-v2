// R12: contratos de fronteira para impedir simulação em loja comercial.
const err=(code,message)=>Object.assign(new Error(message),{code});
export function assertFixtureAllowed(store){
 if(store?.realm==='production'||store?.environment==='production')throw err('CONFLICT','LIVE_PROVIDER_NOT_HOMOLOGATED');
}
export function assertPaymentReplay(prior,{sessionId,quoteId,method,installments=1},priorInstallments=1){
 if(prior.session_id!==sessionId||prior.quote_id!==quoteId||prior.method!==method||priorInstallments!==installments)throw err('CONFLICT','IDEMPOTENCY_KEY_REUSED');
}
export function assertShippingUnchanged(saved,current){
 if(!saved||!current||saved.id!==current.id||saved.quotedCents!==current.cents||saved.days!==current.days||saved.source!==current.source)throw err('CONFLICT','SHIPPING_CHANGED');
}
export function assertRange(min,max,label){
 if(min!=null&&max!=null&&min>max)throw err('BAD_REQUEST',label);
}

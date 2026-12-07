// R13: rotas administrativas de laboratório. Não usam aplicador fixture nem marcam pedido pago.
import {register} from './router.js';
import {S,bad,rec,tx} from './kit.js';
import {sandboxStore,sandboxReference,submitSandboxPix,reconcileSandboxPix,quoteSandboxShipping} from '../commerce-provider-bridge.js';
const config=(c,s,k)=>sandboxStore(s,c.engine.commerceSandboxConnectors.get(s.id)?.[k]);
const evidence=(db,s,sessionId,quoteId)=>db.prepare('SELECT * FROM checkout_sandbox_evidence WHERE store_id=? AND session_id=? AND quote_id=?').get(s.id,sessionId,quoteId);
const view=x=>({reference:x.reference,providerOrderId:x.provider_order_id,amountCents:x.amount_cents,state:x.state,environment:'sandbox',confirmed:false});
function quote(c,s){
 const db=c.engine.db,id=c.params.id,qid=c.body?.quoteId;
 const row=db.prepare('SELECT q.*,x.state,x.quote_id,x.expires_at session_expires FROM checkout_quotes q JOIN checkout_sessions x ON x.id=q.session_id WHERE x.store_id=? AND x.id=? AND q.id=?').get(s.id,id,String(qid??''));
 if(!row||row.quote_id!==qid||row.state!=='quoted'||row.expires_at<=c.engine.now()||row.session_expires<=c.engine.now())throw bad('CONFLICT','VALID_CHECKOUT_QUOTE_REQUIRED');
 const b=JSON.parse(row.body);if(!Number.isSafeInteger(b.totalCents)||b.totalCents<100||b.currency!=='BRL')throw bad('BAD_REQUEST','QUOTE_AMOUNT_INVALID');
 return {id:qid,amountCents:b.totalCents};
}
register([
 ['POST','/api/stores/:sid/checkout/sessions/:id/sandbox-pix',async c=>{
   const s=S(c,'commerce.write','payments');S(c,'commerce.write','checkout');
   if(c.body?.confirmSandbox!==true||c.principal.apiKey)throw bad('FORBIDDEN','EXPLICIT_SANDBOX_APPROVAL_REQUIRED');
   c.engine._assert(c.principal,'commerce.write',{orgId:s.org_id,critical:true});
   const cfg=config(c,s,'pay'),db=c.engine.db,session=c.params.id,q=quote(c,s),reference=sandboxReference(s.id,session,q.id);
   // Configured sandbox test customer, never client-supplied ID or customer personal data.
   const customerId=cfg.customerId;if(typeof customerId!=='string'||!customerId)throw bad('CONFLICT','SANDBOX_CUSTOMER_REQUIRED');
   const prior=evidence(db,s,session,q.id);if(prior)return {...view(prior),replayed:true};
   tx(db,()=>db.prepare("INSERT INTO checkout_sandbox_evidence(store_id,session_id,quote_id,reference,customer_ref,amount_cents,state,created_at,updated_at) VALUES(?,?,?,?,?,?,'submitting',?,?)").run(s.id,session,q.id,reference,customerId,q.amountCents,c.engine.now(),c.engine.now()));
   try{
    const result=await submitSandboxPix(s,cfg,{reference,customerId,amountCents:q.amountCents,idempotencyKey:reference});
    db.prepare("UPDATE checkout_sandbox_evidence SET state='unverified',provider_order_id=?,updated_at=? WHERE store_id=? AND reference=?").run(result.providerOrderId,c.engine.now(),s.id,reference);
    rec(c,s,'checkout.sandbox_pix',reference,{state:'unverified'});return {...view(evidence(db,s,session,q.id)),replayed:false};
   }catch(e){db.prepare("UPDATE checkout_sandbox_evidence SET state='unknown',updated_at=? WHERE store_id=? AND reference=?").run(c.engine.now(),s.id,reference);rec(c,s,'checkout.sandbox_pix',reference,{state:'unknown'});throw bad('CONFLICT','SANDBOX_RESULT_UNKNOWN_NO_AUTOMATIC_RETRY');}
 }],
 ['POST','/api/stores/:sid/checkout/sessions/:id/sandbox-pix/reconcile',async c=>{
   const s=S(c,'commerce.write','payments');S(c,'commerce.read','checkout');if(c.body?.confirmSandbox!==true||c.principal.apiKey)throw bad('FORBIDDEN','EXPLICIT_SANDBOX_APPROVAL_REQUIRED');
   c.engine._assert(c.principal,'commerce.write',{orgId:s.org_id,critical:true});
   const cfg=config(c,s,'pay'),row=evidence(c.engine.db,s,c.params.id,String(c.body.quoteId??''));
   if(!row?.provider_order_id)throw bad('CONFLICT','SANDBOX_REFERENCE_REQUIRES_MANUAL_REVIEW');
   const result=await reconcileSandboxPix(s,cfg,{providerOrderId:row.provider_order_id,reference:row.reference,customerId:row.customer_ref,amountCents:row.amount_cents});rec(c,s,'checkout.sandbox_reconcile',row.reference,{matches:result.matches,status:result.providerStatus});return result;
 }],
 ['POST','/api/stores/:sid/shipping/sandbox-quote',async c=>{
   const s=S(c,'commerce.write','shipping');if(c.body?.confirmSandbox!==true||c.principal.apiKey)throw bad('FORBIDDEN','EXPLICIT_SANDBOX_APPROVAL_REQUIRED');
   c.engine._assert(c.principal,'commerce.write',{orgId:s.org_id,critical:true});
   const result=await quoteSandboxShipping(s,config(c,s,'shipping'),{destinationCep:c.body.destinationCep,parcel:c.body.parcel});rec(c,s,'shipping.sandbox_quote',s.id,{options:result.options.length});return result;
 }]
]);

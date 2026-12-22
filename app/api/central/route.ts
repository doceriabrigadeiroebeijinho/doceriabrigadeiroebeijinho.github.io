import {enabled,fail,query,list,change} from '../../../central/store.mjs';
import {auth,current,sameSite} from '../../../central/auth.mjs';
import {autoCalendarAfterMutation} from '../../../central/calendar-sync.mjs';
import {syncManualGoogle} from '../../../central/manual-google.mjs';
import {showPermissionState} from '../../../central/wa-permissions.mjs';
import {notifyOrder,noticeSummary,testWhatsApp} from '../../../central/order-whatsapp.mjs';

export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=60;
const headers={'Cache-Control':'private, no-store'};
async function handle(req: Request){
  try {
    if(!enabled()) return Response.json({disabled:true},{headers});
    if(req.method==='POST'){
      sameSite(req);
      const raw=await req.text();
      if(raw.length>4000) fail('Dados muito longos.');
      const input=JSON.parse(raw);
      if(['entrar','cadastrar','recuperar','sairConta','entrarEntregador'].includes(input.action)){
        const result=await auth(input,query,req);
        return Response.json({message:result.message||''},{headers:result.cookie?{...headers,'Set-Cookie':result.cookie}:headers});
      }
      const person=await current(req);
      if(input.action==='testarWhatsApp'){
        return Response.json(await testWhatsApp(query,person,input),{headers});
      }
      if(input.action==='sincronizarManual'){
        const sync=await syncManualGoogle(query,person,input.action,input.code);
        return Response.json({ok:true,...sync},{headers});
      }
      await change(query,person,input);
      const [calendar,manual,notification]=await Promise.all([
        autoCalendarAfterMutation(query,person,input),syncManualGoogle(query,person,input.action,input.code),
        notifyOrder(query,person,input)
      ]);
      return Response.json({ok:true,...calendar,...manual,...notification},{headers});
    }
    const person=await current(req);
    const [data,notices]=await Promise.all([list(query,person),noticeSummary(query,person)]);
    if(person.role==='admin')await showPermissionState(query,data.orders,true).catch(()=>{});
    return Response.json({person,...data,...notices},{headers});
  }catch(e){
    const err=e as Error & {status?:number};
    return Response.json({error:err.status?err.message:'Serviço temporariamente indisponível.'},{status:err.status||503,headers});
  }
}
export const GET=handle;
export const POST=handle;

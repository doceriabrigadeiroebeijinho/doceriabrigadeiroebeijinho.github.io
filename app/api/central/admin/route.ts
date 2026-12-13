import {enabled,query} from '../../../../central/store.mjs';
import {current,sameSite} from '../../../../central/auth.mjs';
import {adminOverview,adminAction} from '../../../../central/admin.mjs';
import {quotePublicAddress} from './shipping';
import {autoCalendarAfterMutation} from '../../../../central/calendar-sync.mjs';

export const dynamic='force-dynamic';
export const runtime='nodejs';
export const maxDuration=60;
const headers={'Cache-Control':'private, no-store'};
async function handle(req: Request){
  if(!enabled()) return Response.json({error:'Disponível somente na homologação.'},{status:404,headers});
  try {
    const user=await current(req);
    if(req.method==='GET')return Response.json(await adminOverview(query,user),{headers});
    sameSite(req);
    const raw=await req.text();
    if(raw.length>60000)return Response.json({error:'Dados muito longos.'},{status:413,headers});
    let input;
    try{input=JSON.parse(raw);}catch{return Response.json({error:'JSON inválido.'},{status:400,headers});}
    const result=await adminAction(query,user,input,Date.now(),quotePublicAddress);
    const calendar=await autoCalendarAfterMutation(query,user,input);
    return Response.json({...result,...calendar},{headers});
  }catch(e){
    const err=e as Error & {status?:number};
    return Response.json({error:err.status?err.message:'Central administrativa indisponível. Confira a migração do banco de testes.'},{status:err.status||503,headers});
  }
}
export const GET=handle;
export const POST=handle;

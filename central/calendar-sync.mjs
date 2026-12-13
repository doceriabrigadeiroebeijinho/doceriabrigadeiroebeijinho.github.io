import {digest,fail} from './store.mjs';
import {period,validDay} from './planner.mjs';
const zone='America/Sao_Paulo';
const active=['confirmado','pronto','rota','ocorrencia','concluido'];
const text=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
export function calendarEvent(order){
 if(!active.includes(order.stage)||order.paid<order.deposit)return null;
 const at=Date.parse(order.event_at);
 if(!Number.isFinite(at))fail('Data da encomenda inválida.');
 const d=JSON.parse(order.details||'{}');
 const items=(Array.isArray(d.items)?d.items:[]).map(i=>String(i.quantity||1)+' × '+text(i.name,150)).join('\n').slice(0,4000);
 // ID determinístico compatível com o formato base32hex do Google Calendar.
 return {id:'bb'+digest(order.code).slice(0,40),code:order.code,
  summary:'[TESTE] '+order.service+' — '+text(order.name,120),
  description:'Encomenda '+order.code+'\n'+items+'\nModalidade: '+order.service,
  start:{dateTime:new Date(at).toISOString(),timeZone:zone},
  end:{dateTime:new Date(at+30*60000).toISOString(),timeZone:zone},
  version:order.version};
}
export function calendarOperations(desired,previous){
 const next=new Map(desired.map(e=>[e.id,e])),old=new Map(previous.map(e=>[e.id,e]));
 const fingerprint=e=>digest(JSON.stringify([e.summary,e.description,e.start,e.end]));
 return [
  ...desired.flatMap(e=>!old.has(e.id)?[{kind:'create',event:e}]:fingerprint(e)!==fingerprint(old.get(e.id))?[{kind:'update',event:e}]:[]),
  ...previous.filter(e=>!next.has(e.id)).map(e=>({kind:'delete',id:e.id,code:e.code}))
 ];
}
async function blockTable(sql){
 return (await sql("SELECT name FROM sqlite_master WHERE type='table' AND name='calendar_test_blocks'")).length>0;
}
async function ensure(sql){
 await sql("CREATE TABLE IF NOT EXISTS calendar_test_blocks(id TEXT PRIMARY KEY,start_at TEXT NOT NULL,end_at TEXT NOT NULL,label TEXT NOT NULL,actor TEXT NOT NULL,created_at INTEGER NOT NULL DEFAULT(unixepoch()))");
}
export async function isCalendarBlocked(sql,at){
 if(!await blockTable(sql))return false;
 const start=Date.parse(at),end=start+30*60000;
 const rows=await sql('SELECT id FROM calendar_test_blocks WHERE start_at<? AND end_at>? LIMIT 1',new Date(end).toISOString(),new Date(start).toISOString());
 return rows.length>0;
}
function slot(date,time){
 if(typeof date!=='string'||!validDay(date)||typeof time!=='string'||!/^([01]\d|2[0-3]):[0-5]\d$/.test(time))fail('Confira data e horário.');
 return new Date(date+'T'+time+':00-03:00').toISOString();
}
export async function calendarAction(sql,user,b){
 if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);
 if(b.action==='calendarioSimular'){
  let range;try{range=period(b.date,b.view);}catch{fail('Confira o período.');}
  const rows=await sql("SELECT code,name,service,event_at,details,stage,paid,deposit,version FROM orders WHERE event_at>=? AND event_at<? AND stage IN ('confirmado','pronto','rota','ocorrencia','concluido') ORDER BY event_at,code LIMIT 1001",range.start,range.end);
  const events=rows.slice(0,1000).map(calendarEvent).filter(Boolean);
  const blocks=await blockTable(sql)?await sql('SELECT id,start_at,end_at,label FROM calendar_test_blocks WHERE start_at<? AND end_at>? ORDER BY start_at LIMIT 1000',new Date(range.end).toISOString(),new Date(range.start).toISOString()):[];
  return {range,events,blocks,mode:'simulation',truncated:rows.length>1000||blocks.length===1000};
 }
 if(b.action==='calendarioBloquear'){
  if(b.checked!==true)fail('Confirme o bloqueio fictício.');
  const start=slot(b.date,b.start),end=slot(b.date,b.end),label=text(b.label,100)||'Indisponível — teste';
  if(start>=end)fail('O horário final deve ser posterior ao inicial.');
  await ensure(sql);
  const id='BL-'+digest(JSON.stringify([start,end,label])).slice(0,24);
  await sql('INSERT INTO calendar_test_blocks(id,start_at,end_at,label,actor) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING',id,start,end,label,user.uid);
  return {id};
 }
 if(b.action==='calendarioDesbloquear'){
  if(b.checked!==true||typeof b.id!=='string'||!/^BL-[a-f0-9]{24}$/.test(b.id))fail('Confirme a remoção do bloqueio de teste.');
  if(!await blockTable(sql))fail('Bloqueio indisponível.',404);
  await sql('DELETE FROM calendar_test_blocks WHERE id=?',b.id);return {ok:true};
 }
 fail('Ação de agenda inválida.');
}

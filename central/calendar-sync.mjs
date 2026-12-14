import {digest,fail} from './store.mjs';
import {period,validDay} from './planner.mjs';
import {calendarBridge,calendarBridgeConfigured,eventFingerprint} from './calendar-bridge.mjs';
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
async function syncTable(sql){
 await sql("CREATE TABLE IF NOT EXISTS calendar_test_sync (code TEXT PRIMARY KEY REFERENCES orders(code), event_id TEXT NOT NULL, fingerprint TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','synced','error','removed')), attempts INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT(unixepoch()), lease_until INTEGER NOT NULL DEFAULT 0)");
}
async function syncedRows(sql){
 const [table]=await sql("SELECT name FROM sqlite_master WHERE type='table' AND name='calendar_test_sync'");
 return table?await sql('SELECT code,event_id,fingerprint,state,attempts,updated_at FROM calendar_test_sync'):[];
}
function safeTestEvent(o){
 const e=calendarEvent(o);
 if(!e)return null;
 // Não transmitir nomes, telefones, itens livres nem endereço de clientes ao calendário externo de teste.
 return {...e,summary:'[TESTE] '+o.service+' — '+o.code,description:'Encomenda fictícia '+o.code+' · '+o.service};
}
export async function calendarAction(sql,user,b,provider=calendarBridge,configured=calendarBridgeConfigured()){
 if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);
 if(b.action==='calendarioSincronizar'){
  if(b.checked!==true||!configured||typeof b.code!=='string'||!/^SIM-[a-f0-9]{24}$/.test(b.code))fail('Selecione um pedido fictício e configure o calendário exclusivo de testes.',400);
  const [order]=await sql("SELECT * FROM orders WHERE code=? AND source IN ('site-simulacao','whatsapp-simulacao')",b.code);
  if(!order)fail('Pedido fictício indisponível.',404);
  const event=safeTestEvent(order),id='bb'+digest(order.code).slice(0,40);
  const fingerprint=event?eventFingerprint(event):'removed';
  await syncTable(sql);
  const [old]=await sql('SELECT * FROM calendar_test_sync WHERE code=?',order.code);
  if(!event&&!old)fail('Apenas encomendas confirmadas podem gerar um evento.');
  if(old?.fingerprint===fingerprint&&old.state===(event?'synced':'removed'))return {status:'unchanged'};
  await sql("INSERT INTO calendar_test_sync(code,event_id,fingerprint,state) VALUES(?,?,?,'pending') ON CONFLICT(code) DO NOTHING",order.code,id,fingerprint);
  const lease=Date.now()/1000|0;
  const rows=await sql("UPDATE calendar_test_sync SET state='pending',fingerprint=?,attempts=attempts+1,updated_at=unixepoch(),lease_until=? WHERE code=? AND lease_until<=? RETURNING attempts",fingerprint,lease+45,order.code,lease);
  if(!rows.length)fail('Sincronização já em andamento. Atualize após concluir.',409);
  try{
   const operation=event?{kind:'upsert',id,event:{summary:event.summary,description:event.description,start:event.start,end:event.end}}:{kind:'delete',id};
   const result=await provider(operation);
   if(result?.ok!==true||result.eventId!==id)throw Error('Sem confirmação');
   await sql("UPDATE calendar_test_sync SET state=?,updated_at=unixepoch(),lease_until=0 WHERE code=? AND attempts=?",event?'synced':'removed',order.code,rows[0].attempts);
   return {status:event?'synced':'removed'};
  }catch(err){
   await sql("UPDATE calendar_test_sync SET state='error',updated_at=unixepoch(),lease_until=0 WHERE code=? AND attempts=?",order.code,rows[0].attempts);
   const reason=err?.status===502&&typeof err.message==='string'?err.message:err?.name==='TimeoutError'?'Tempo limite de comunicação com o Google Apps Script.':'Falha de comunicação com Google Agenda.';
   return {status:'error',reason};
  }
 }
 if(b.action==='calendarioSimular'){
  let range;try{range=period(b.date,b.view);}catch{fail('Confira o período.');}
  const rows=await sql("SELECT code,name,service,event_at,details,stage,paid,deposit,version,source FROM orders WHERE event_at>=? AND event_at<? AND stage IN ('confirmado','pronto','rota','ocorrencia','concluido') ORDER BY event_at,code LIMIT 1001",range.start,range.end);
  const events=rows.slice(0,1000).map(calendarEvent).filter(Boolean);
  const blocks=await blockTable(sql)?await sql('SELECT id,start_at,end_at,label FROM calendar_test_blocks WHERE start_at<? AND end_at>? ORDER BY start_at LIMIT 1000',new Date(range.end).toISOString(),new Date(range.start).toISOString()):[];
  const sync=new Map((await syncedRows(sql)).map(r=>[r.code,r]));
  const entries=rows.slice(0,1000).filter(o=>['site-simulacao','whatsapp-simulacao'].includes(o.source)).map(o=>{
   const e=safeTestEvent(o),r=sync.get(o.code);
   return {code:o.code,status:!r?'pending':r.state==='synced'&&r.fingerprint!==eventFingerprint(e)?'pending':r.state,attempts:r?.attempts||0};
  });
  return {range,events,blocks,mode:'simulation',bridgeConfigured:configured,syncEntries:entries,truncated:rows.length>1000||blocks.length===1000};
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

/** @param {any} sql @param {any} user @param {any} input @param {((operation:any)=>Promise<any>)} [provider] @param {boolean} [configured] */
export async function autoCalendarAfterMutation(sql,user,input,provider=calendarBridge,configured=calendarBridgeConfigured()){
 if(user?.role!=='admin'||!['entrada','registrarPagamento','pedidoEditar','cancelar'].includes(input?.action)||typeof input.code!=='string'||!/^SIM-[a-f0-9]{24}$/.test(input.code))return {};
 try{
  const [o]=await sql("SELECT * FROM orders WHERE code=? AND source IN ('site-simulacao','whatsapp-simulacao')",input.code);
  if(!o)return {};
  if(!safeTestEvent(o)){
   if(o.stage!=='cancelado'||!(await syncedRows(sql)).some(r=>r.code===o.code))return {};
  }
  if(!configured)return {calendarStatus:'pending',message:'Pedido salvo. Google Agenda de teste ainda não configurado.'};
  const r=await calendarAction(sql,user,{action:'calendarioSincronizar',code:o.code,checked:true},provider,configured);
  return {calendarStatus:r.status,message:r.status==='error'?'Pedido salvo. '+r.reason+' Consulte a aba Google Agenda para repetir.':r.status==='removed'?'Pedido salvo. Evento de teste removido.':r.status==='unchanged'?'Pedido salvo. Google Agenda já atualizado.':'Pedido salvo. Evento de teste sincronizado com Google Agenda.'};
 }catch{
  return {calendarStatus:'pending',message:'Pedido salvo. Sincronização de agenda pendente; confira a aba Google Agenda.'};
 }
}

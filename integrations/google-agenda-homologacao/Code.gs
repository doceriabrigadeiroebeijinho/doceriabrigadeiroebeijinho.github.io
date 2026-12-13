// Implantação independente. Não substituir o Apps Script de produção.
// Serviço avançado Google Calendar API deve ser habilitado neste projeto.
function doPost(e) {
 const out = value => ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
 const props=PropertiesService.getScriptProperties();
 const secret=props.getProperty('CENTRAL_TEST_CALENDAR_SECRET');
 const calendarId=props.getProperty('CENTRAL_TEST_CALENDAR_ID');
 try{
  const b=JSON.parse(e.postData.contents);
  if(!secret||secret.length<32||b.token!==secret||!calendarId||!/@group\.calendar\.google\.com$/.test(calendarId)||!/^bb[a-f0-9]{40}$/.test(b.id))return out({ok:false});
  const lock=LockService.getScriptLock();
  if(!lock.tryLock(5000))return out({ok:false});
  try{
   const calendar=Calendar.Calendars.get(calendarId);
   if(calendar.summary!=='Doceria - Homologação')return out({ok:false});
   const marker='doceria-homologacao-v1';
   let current=null;
   try{current=Calendar.Events.get(calendarId,b.id);}catch(err){
    if(!/not found|404/i.test(String(err)))throw err;
   }
   if(current&&current.status==='cancelled')return out({ok:false});
   if(current&&current.extendedProperties?.private?.central!==marker)return out({ok:false});
   if(b.kind==='upsert'){
    const event=b.event;
    if(!event||!event.summary.startsWith('[TESTE] ')||!event.description.startsWith('Encomenda fictícia ')||!event.start||!event.end||event.start.timeZone!=='America/Sao_Paulo'||event.end.timeZone!=='America/Sao_Paulo'||Date.parse(event.end.dateTime)-Date.parse(event.start.dateTime)!==1800000)return out({ok:false});
    const safe={summary:event.summary.slice(0,160),description:event.description.slice(0,200),start:event.start,end:event.end,extendedProperties:{private:{central:marker}},reminders:{useDefault:false},visibility:'private'};
    if(current){if((current.attendees||[]).length)return out({ok:false});Calendar.Events.patch(safe,calendarId,b.id,{sendUpdates:'none'});}
    else Calendar.Events.insert({...safe,id:b.id},calendarId,{sendUpdates:'none'});
   }else if(b.kind==='delete'){
    if(current){if((current.attendees||[]).length)return out({ok:false});Calendar.Events.remove(calendarId,b.id,{sendUpdates:'none'});}
   }else return out({ok:false});
   return out({ok:true,mode:'doceria-homologacao',eventId:b.id});
  }finally{lock.releaseLock();}
 }catch(err){return out({ok:false});}
}

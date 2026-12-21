import {randomUUID} from 'node:crypto';
import {live,fail,digest,contactKey} from './store.mjs';
import {normalizePhone} from './intake-profile.mjs';

// Only a freshly committed event is eligible. No backfill, marketing, templates
// or automatic retries on uncertain outcomes. Protect the order from send failures.
const schema=`CREATE TABLE IF NOT EXISTS wa_order_updates (
  ticket TEXT PRIMARY KEY, code TEXT, version INTEGER NOT NULL, kind TEXT NOT NULL,
  state TEXT NOT NULL, error_code INTEGER, message_hash TEXT,
  created_at INTEGER DEFAULT(unixepoch()), updated_at INTEGER DEFAULT(unixepoch()),
  UNIQUE(code,version)
)`;
const freeSeconds=24*3600-300; // leave time for network and clock differences
const amounts=new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const money=cents=>amounts.format(cents/100);
const kinds={confirmado:'Pedido confirmado e pagamento recebido',pagamento:'Pagamento recebido',
  pronto:'Pronto para retirada',rota:'Saiu para entrega',entregue:'Entregue',retirado:'Retirado',teste:'Teste'};
const labels={sending:'envio em andamento',accepted:'aceito pela Meta, aguardando entrega',sent:'enviado',
  delivered:'entregue',read:'lido',failed:'falha no envio',unknown:'resultado incerto, confira a conversa antes de reenviar',
  closed:'sem envio automático · janela gratuita indisponível',stopped:'avisos pausados pelo cliente',
  disabled:'envio indisponível · confira a configuração'};
function describe(row){
  return (kinds[row.kind]||'Aviso')+' · '+(labels[row.state]||labels.unknown)+(row.error_code?' (Meta '+row.error_code+')':'');
}
function orderMessage(row,action){
  const delivery=row.service==='Entrega';
  const name=row.source==='manual'?'sua encomenda':'a encomenda '+row.code;
  if(['entrada','registrarPagamento'].includes(action)&&row.paid>row.previousPaid){
    const confirmed=row.stage==='confirmado'&&row.previousStage==='entrada';
    const remaining=row.total-row.paid;
    const payment='Recebemos '+money(row.paid-row.previousPaid)+' referente à sua encomenda. '+
      (remaining>0?'O saldo restante é de '+money(remaining)+'.':'O pagamento está completo.');
    if(confirmed){
      const date=row.event_at.slice(8,10)+'/'+row.event_at.slice(5,7)+' às '+row.event_at.slice(11,16);
      return ['confirmado',payment+' Confirmamos '+name+' para '+(delivery?'entrega':'retirada')+' em '+date+'.'];
    }
    return ['pagamento',payment+(row.stage==='entrada'?' A confirmação ainda depende do valor mínimo de entrada.':'')];
  }
  if(row.previousStage===row.stage)return null;
  if(action==='pronto'&&!delivery&&row.stage==='pronto')return ['pronto','Sua encomenda está pronta. Você já pode retirar no horário combinado.'];
  if(action==='sair'&&delivery&&row.stage==='rota')return ['rota','Sua encomenda saiu para entrega.'];
  if(action==='entregar'&&delivery&&row.stage==='concluido')return ['entregue','Registramos a entrega da sua encomenda. Se não a recebeu, avise a nossa equipe por aqui.'];
  if(action==='retirar'&&!delivery&&row.stage==='concluido')return ['retirado','Registramos a retirada da sua encomenda. Obrigada!'];
  return null;
}
function payloadText(body){
  return 'Brigadeiro & Beijinho\n'+body+'\n\nPara parar os avisos, responda SAIR.';
}
function configured(){
  return !!(live()&&process.env.WHATSAPP_ACCESS_TOKEN?.trim()&&/^\d+$/.test(process.env.WHATSAPP_PHONE_NUMBER_ID||'')&&
    process.env.WHATSAPP_BUSINESS_ACCOUNT_ID&&process.env.META_APP_SECRET&&process.env.WHATSAPP_ORDER_ALERTS!=='off');
}

// Some Brazilian mobile numbers are identified by WhatsApp without the 9.
// Use only the exact sender from a signed inbound event. Never dial both.
function numbers(p){
  const other=/^55[3-9]\d9[6-9]\d{7}$/.test(p)?p.slice(0,4)+p.slice(5):
    /^55[3-9]\d[6-9]\d{7}$/.test(p)?p.slice(0,4)+'9'+p.slice(4):p;
  return [p,other];
}
async function windowFor(sql,phone,test){
  if(!configured())return {state:'disabled'};
  const choices=numbers(phone);
  const keys=choices.map(n=>contactKey(n,process.env.META_APP_SECRET));
  const rows=await sql(`SELECT contact,
    max(CASE WHEN id GLOB 'in:msg:*' OR id GLOB 'in:start:*'
          OR (?=1 AND length(id)=67 AND id GLOB 'in:*') THEN created_at END) AS recent,
    max(CASE WHEN id GLOB 'in:stop:*' THEN created_at END) AS stopped,
    max(CASE WHEN id GLOB 'in:start:*' THEN created_at END) AS resumed,
    unixepoch() AS clock
    FROM wa_events WHERE contact IN (?,?) AND id GLOB 'in:*' GROUP BY contact`,test?1:0,...keys);
  const stop=Math.max(...rows.map(r=>r.stopped||0),0);
  if(stop&&stop>=Math.max(...rows.map(r=>r.resumed||0),0))return {state:'stopped'};
  const matches=rows.filter(r=>r.recent>r.clock-freeSeconds&&r.recent<=r.clock);
  if(matches.length!==1)return {state:'closed'};
  const to=choices[keys.indexOf(matches[0].contact)];
  return to?{state:'sending',to}:{state:'closed'};
}
const mark=async(sql,ticket,state,hash=null,error=null)=>sql(
  "UPDATE wa_order_updates SET state=?,message_hash=?,error_code=?,updated_at=unixepoch() WHERE ticket=? AND state='sending'",
  state,hash,error,ticket);
async function dispatch(sql,{code,version,kind,body,phone},send){
  await sql(schema);
  const test=kind==='teste';
  const ticket='bb1.'+randomUUID();
  const {state,to}=await windowFor(sql,phone,test);
  if(test&&state!=='sending')return {kind,state};
  // Reserve exactly one attempt before the network call, even across concurrent instances.
  const lock=await sql(`INSERT INTO wa_order_updates(ticket,code,version,kind,state)
    SELECT ?,?,?,?,? WHERE ${test
      ?"NOT EXISTS (SELECT 1 FROM wa_order_updates WHERE kind='teste' AND created_at>unixepoch()-86400)"
      :"EXISTS (SELECT 1 FROM orders WHERE code=? AND version=? AND json_extract(details,'$.waUpdates')=1)"}
    ON CONFLICT DO NOTHING RETURNING ticket`,ticket,code,version,kind,state,...(test?[]:[code,version]));
  if(!lock.length)return null;
  if(state!=='sending')return {kind,state};
  let result='unknown',hash=null,error=null;
  try{
    const res=await send('https://graph.facebook.com/v24.0/'+process.env.WHATSAPP_PHONE_NUMBER_ID+'/messages',{
      method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+process.env.WHATSAPP_ACCESS_TOKEN.trim()},
      redirect:'error',cache:'no-store',signal:AbortSignal.timeout(6500),
      body:JSON.stringify({messaging_product:'whatsapp',recipient_type:'individual',to,type:'text',
        text:{preview_url:false,body},biz_opaque_callback_data:ticket})
    });
    const data=await res.json();
    const id=data?.messages?.[0]?.id;
    if(res.ok&&typeof id==='string'&&id.startsWith('wamid.')){
      result='accepted';hash=digest(id);
    }else if(!res.ok&&res.status<500){
      result='failed';error=Number.isSafeInteger(data?.error?.code)?data.error.code:null;
    }
  }catch{/* The provider may already have accepted the request. Never retry automatically. */}
  await mark(sql,ticket,result,hash,error);
  return {kind,state:result,error_code:error};
}

export async function notifyOrder(sql,user,input,send=fetch){
  const {action,code,version}=input;
  if(!live()||!Number.isSafeInteger(version)||typeof code!=='string'||
    !(user?.role==='admin'&&['entrada','registrarPagamento','pronto','retirar'].includes(action)||
      user?.role==='entregador'&&['sair','entregar'].includes(action)))return {};
  try{
    const [row]=await sql(`SELECT o.code,o.source,o.version,o.stage,o.phone,o.event_at,o.service,o.paid,o.total,o.driver,
      h.stage AS previousStage,h.paid AS previousPaid
      FROM orders o JOIN history h ON h.code=o.code AND h.version=o.version-1
      JOIN history current_action ON current_action.code=o.code AND current_action.version=o.version
      WHERE o.code=? AND o.version=? AND o.actor=? AND current_action.created_at>=unixepoch()-120
        AND o.source IN ('site','manual') AND json_type(o.details,'$.waUpdates')='true'
        AND json_extract(o.details,'$.waConsentAt')>0 AND coalesce(json_extract(o.details,'$.simulation'),0)=0`,
      code,version+1,user.uid);
    if(!row||user.role==='entregador'&&row.driver!==user.uid||
       !(row.source==='site'?/^BB-\d{6,24}$/:/^M-[a-f0-9]{24}$/).test(code))return {};
    const event=orderMessage(row,action);
    if(!event)return {};
    const [kind,body]=event;
    const result=await dispatch(sql,{code,version:row.version,kind,body:payloadText(body),phone:normalizePhone(row.phone)},send);
    if(!result||user.role!=='admin')return {};
    return {waMessage:'WhatsApp · '+describe(result)};
  }catch{
    console.warn('WhatsApp order notification unavailable');
    return user.role==='admin'?{waMessage:'Pedido salvo. Confira o WhatsApp antes de enviar manualmente.'}:{};
  }
}

// A fixed, separate diagnostic. No order, payment, address or customer data.
export async function testWhatsApp(sql,user,input,send=fetch){
  if(!live()||user?.role!=='admin'||input.checked!==true)fail('Teste restrito à administração.',403);
  const phone=normalizePhone(input.phone);
  try{
    const r=await dispatch(sql,{code:null,version:0,kind:'teste',phone,
      body:'Teste da Brigadeiro & Beijinho. Estamos verificando os avisos automáticos do WhatsApp. Nenhum pedido foi criado ou alterado.'},send);
    return {message:r?'WhatsApp · '+describe(r):'Já houve um teste nas últimas 24 h. Nenhuma nova mensagem foi enviada.'};
  }catch{return {message:'Não foi possível verificar o teste. Confira a conversa antes de tentar novamente.'};}
}

export async function noticeSummary(sql,user){
  if(!live()||user?.role!=='admin')return {};
  try{
    const rows=await sql(`SELECT code,kind,version,state,error_code,created_at FROM wa_order_updates
      ORDER BY created_at DESC, version DESC LIMIT 500`);
    const latest={};let test;
    for(const row of rows){
      const value={description:describe(row),at:row.created_at,version:row.version};
      if(row.kind==='teste')test??=value;
      else if(row.code&&!latest[row.code])latest[row.code]=value;
    }
    return {waReady:configured(),waTest:test,waLatest:latest};
  }catch{
    // The additive table is installed lazily on the first eligible event.
    return {waReady:configured()};
  }
}
export async function saveDeliveryStatuses(sql,events){
  if(!live())return;
  const ranks={sent:1,failed:2,delivered:3,read:4};
  const valid=new Map();
  for(const e of events){
    if(!e||typeof e.status!=='string'||!Object.hasOwn(ranks,e.status)||typeof e.id!=='string'||!e.id.startsWith('wamid.')||
       typeof e.biz_opaque_callback_data!=='string'||!/^bb1\.[a-f0-9-]{36}$/.test(e.biz_opaque_callback_data))continue;
    const key=e.biz_opaque_callback_data;
    if(!valid.has(key)||ranks[e.status]>ranks[valid.get(key).status])valid.set(key,e);
  }
  for(const [ticket,e] of valid){
    const hash=digest(e.id);
    const error=e.status==='failed'&&Number.isSafeInteger(e.errors?.[0]?.code)?e.errors[0].code:null;
    await sql(`UPDATE wa_order_updates SET state=?,error_code=?,message_hash=?,updated_at=unixepoch()
      WHERE ticket=? AND (message_hash IS NULL OR message_hash=?) AND
      CASE state WHEN 'sent' THEN 1 WHEN 'failed' THEN 2 WHEN 'delivered' THEN 3 WHEN 'read' THEN 4
      WHEN 'sending' THEN 0 WHEN 'unknown' THEN 0 WHEN 'accepted' THEN 0 ELSE 9 END < ?`,
      e.status,error,hash,ticket,hash,ranks[e.status]);
  }
}

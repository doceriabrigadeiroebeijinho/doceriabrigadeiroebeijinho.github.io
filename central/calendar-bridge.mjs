import {digest,fail,enabled} from './store.mjs';
const safeConfig=()=>{
 const url=process.env.CENTRAL_TEST_CALENDAR_URL?.trim(),secret=process.env.CENTRAL_TEST_CALENDAR_SECRET?.trim();
 return enabled()&&url&&/^https:\/\/script\.google\.com\/macros\/s\/[A-Za-z0-9_-]+\/exec$/.test(url)&&secret&&secret.length>=32?{url,secret}:null;
};
export const calendarBridgeConfigured=()=>!!safeConfig();
export async function calendarBridge(operation,fetcher=fetch){
 const config=safeConfig();if(!config)fail('Conexão do calendário exclusivo de testes ainda não configurada.',503);
 const payload={...operation,token:config.secret};
 const signal=AbortSignal.timeout(12000);
 let res=await fetcher(config.url,{method:'POST',headers:{'Content-Type':'text/plain;charset=utf-8'},body:JSON.stringify(payload),redirect:'manual',cache:'no-store',signal});
 if([302,303].includes(res.status)){
  const next=new URL(res.headers.get('location')||'invalid',config.url);
  if(next.protocol!=='https:'||next.hostname!=='script.googleusercontent.com'||next.username||next.password)fail('Redirecionamento de agenda inválido.',502);
  res=await fetcher(next.toString(),{method:'GET',redirect:'error',cache:'no-store',signal});
 }
 if(!res.ok)fail('Google Apps Script respondeu com HTTP '+res.status+'.',502);
 let result;try{result=await res.json()}catch{fail('Resposta de agenda inválida.',502);}
 if(result.ok!==true||result.eventId!==operation.id||result.mode!=='doceria-homologacao')fail('Google Apps Script não confirmou a operação. Confira a chave, as propriedades e as execuções do projeto.',502);
 return result;
}
export const eventFingerprint=e=>digest(JSON.stringify([e.summary,e.description,e.start,e.end]));

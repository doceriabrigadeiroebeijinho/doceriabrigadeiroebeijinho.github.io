import {createHash} from 'node:crypto';

export function sandbox() {
  return process.env.VERCEL_ENV === 'preview' || process.env.CENTRAL_MODE === 'teste';
}
export function live(){return process.env.VERCEL_ENV==='production'&&process.env.CENTRAL_MODE==='producao'}
export function enabled() {
  if(live())return true;
  return process.env.VERCEL_ENV !== 'production' && process.env.CENTRAL_MODE === 'teste';
}
export function fail(message, status=400) {
  throw Object.assign(new Error(message), {status});
}
export const digest = s => createHash('sha256').update(s).digest('hex');

export const query=(sql,...params)=>database(process.env.D1_DATABASE_ID,sql,params);
export const readSource=(sql,...params)=>{
 if(!live()||!process.env.CENTRAL_IMPORT_FROM||process.env.CENTRAL_IMPORT_FROM===process.env.D1_DATABASE_ID||!/^SELECT /i.test(sql)||sql.includes(';'))fail('Origem indisponível.',403);
 return database(process.env.CENTRAL_IMPORT_FROM,sql,params);
};
async function database(db,sql,params) {
  const {D1_ACCOUNT_ID:account,D1_API_TOKEN:token} = process.env;
  if (!enabled() || !account || !db || !token) fail('Banco não conectado.',503);
  const res = await fetch('https://api.cloudflare.com/client/v4/accounts/'+encodeURIComponent(account)+'/d1/database/'+encodeURIComponent(db)+'/query',{
    method:'POST', headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
    body:JSON.stringify({sql,params}), redirect:'error',cache:'no-store',signal:AbortSignal.timeout(4500)
  });
  const data=await res.json();
  if(!res.ok)fail('Banco indisponível (HTTP '+res.status+').',503);
  if(!data.success || !data.result?.[0]?.success) fail('Banco indisponível.',503);
  return data.result[0].results;
}

export const LOCAL_COURIER_UID='courier-local-v1';
export async function localCourier(sql){
  const [table]=await sql("SELECT name FROM sqlite_master WHERE type='table' AND name='courier_access'");
  if(!table)return null;
  const [profile]=await sql("SELECT c.uid,c.name,c.phone FROM courier_access c JOIN people p ON p.uid=c.uid WHERE c.uid=? AND p.role='entregador'",LOCAL_COURIER_UID);
  return profile||null;
}
export async function list(sql,user) {
  if(user.role==='admin') {
    const orders=await sql('SELECT * FROM orders ORDER BY event_at,code LIMIT 500');
    const profile=await localCourier(sql);
    const drivers=(await sql("SELECT uid,email FROM people WHERE role='entregador' ORDER BY email")).filter(d=>d.uid!==LOCAL_COURIER_UID||profile).map(d=>d.uid===LOCAL_COURIER_UID?{...d,name:profile.name,phone:profile.phone}:d);
    const handoffs=await sql('SELECT * FROM handoffs ORDER BY created_at');
    return {orders,drivers,handoffs};
  }
  if(user.role==='entregador') return {orders:await sql(
    "SELECT code,name,phone,event_at,address,service,stage,version,total-paid AS balance_due FROM orders WHERE driver=? AND service='Entrega' AND stage IN ('pronto','rota') ORDER BY event_at",user.uid)};
  return {orders:await sql('SELECT code,event_at,service,stage,total,deposit,paid,details,address FROM orders WHERE uid=? ORDER BY event_at DESC',user.uid)};
}

export async function change(sql,user,input) {
  const {code,version,action}=input;
  const admin=user.role==='admin';
  if(!admin && user.role!=='entregador') fail('Sem acesso.',403);
  if(action==='retomar' && admin) {
    await sql('DELETE FROM handoffs WHERE contact=?',input.contact);
    return;
  }
  if(typeof code!=='string'||!Number.isSafeInteger(version)) fail('Pedido inválido.');
  const [row]=await sql('SELECT * FROM orders WHERE code=? AND version=?'+(admin?'':' AND driver=?'),code,version,...(admin?[]:[user.uid]));
  if(!row) fail('Pedido indisponível. Atualize a lista.',409);
  let {stage,driver,paid}=row;
  const note=typeof input.note==='string'?input.note.trim().slice(0,300):'';
  if(admin && action==='aprovar' && stage==='analise' && input.checked===true) {
    if(Date.parse(row.event_at)<=Date.now()) fail('Data vencida.');
    stage='entrada';
  } else if(admin && action==='entrada' && stage==='entrada' && input.checked===true
    && Number.isSafeInteger(input.paid) && input.paid>=row.deposit && input.paid<=row.total) {
    stage='confirmado'; paid=input.paid;
  } else if(admin && action==='pronto' && stage==='confirmado'){
    stage='pronto';
    if(row.service==='Entrega'&&!driver){const profile=await localCourier(sql);if(profile)driver=profile.uid;}
  }
  else if(admin && action==='atribuir' && row.service==='Entrega' && ['confirmado','pronto','ocorrencia'].includes(stage)) {
    const [person]=await sql("SELECT uid FROM people WHERE role='entregador' AND uid=?",input.driver);
    if(!person || (person.uid===LOCAL_COURIER_UID&&!await localCourier(sql)) || (person.uid===driver && stage!=='ocorrencia')) fail('Confira o entregador.');
    driver=person.uid;
    if(stage==='ocorrencia') stage='pronto';
  } else if(admin && action==='retirar' && stage==='pronto' && row.service==='Retirada') stage='concluido';
  else if(admin && action==='cancelar' && ['analise','entrada'].includes(stage) && note && paid===0) stage='cancelado';
  else if(!admin && row.service==='Entrega' && driver===user.uid) {
    if(action==='sair' && stage==='pronto' && input.checked===true) stage='rota';
    else if(action==='entregar' && stage==='rota' && input.checked===true) stage='concluido';
    else if(action==='problema' && note && ['pronto','rota'].includes(stage)) stage='ocorrencia';
    else fail('Mudança indisponível.',409);
  } else fail('Verifique os dados e a etapa atual.',409);
  const guard=(action==='atribuir'||(driver&&driver!==row.driver))?" AND EXISTS(SELECT 1 FROM people WHERE uid=? AND role='entregador')":'';
  const changed=await sql('UPDATE orders SET stage=?,driver=?,paid=?,actor=?,note=?,version=version+1 WHERE code=? AND version=?'+guard+' RETURNING code',
    stage,driver,paid,user.uid,note,code,version,...(guard?[driver]:[]));
  if(!changed.length) fail('Outra pessoa atualizou o pedido.',409);
}

// Processa apenas o contato autorizado pelo filtro do piloto. Nenhum texto ou telefone é salvo.
export async function takeMessage(sql,id,contact,reason) {
  const rows=await sql('INSERT INTO wa_events(id,contact,reason) VALUES(?,?,?) ON CONFLICT(id) DO NOTHING RETURNING id',id,contact,reason);
  if(!rows.length || reason) return false;
  return !(await sql('SELECT 1 FROM handoffs WHERE contact=?',contact)).length;
}

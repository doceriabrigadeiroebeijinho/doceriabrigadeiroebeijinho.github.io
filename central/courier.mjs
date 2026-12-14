import {randomBytes,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
import {fail,digest,localCourier,LOCAL_COURIER_UID} from './store.mjs';
const derive=promisify(scrypt);
const sessionSeconds=8*3600;
const normalize=v=>{
  if(typeof v!=='string'||v.length>30)return '';
  const p=v.replace(/\D/g,'');
  const full=p.length===10||p.length===11?'55'+p:p;
  return /^55[1-9]\d{9,10}$/.test(full)?full:'';
};
const secret=async(password,salt)=>Buffer.from(await derive(password,salt,64,{N:32768,r:8,p:1,maxmem:64*1024*1024}));
const validPassword=p=>typeof p==='string'&&/^\d{6}$/.test(p);
const invalid=()=>fail('Número ou senha inválidos.',401);
export const localCourierToken=t=>typeof t==='string'&&/^courier\.[a-f0-9]{64}$/.test(t);
export function courierDefaults(){
  try{
    const p=JSON.parse(process.env.CENTRAL_COURIER_PROFILE||'{}');
    return {name:typeof p.name==='string'?p.name.slice(0,120):'',phone:normalize(p.phone)};
  }catch{return {name:'',phone:''};}
}
export async function configureCourier(sql,user,b){
  if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);
  const name=typeof b.name==='string'?b.name.trim():'',phone=normalize(b.phone);
  if(!name||name.length>120||!phone||!validPassword(b.password)||b.checked!==true)fail('Confira nome, WhatsApp, PIN de exatamente 6 números e confirmação.');
  const old=await localCourier(sql);
  if(old&&(old.phone!==phone||old.name!==name)){
    const [pending]=await sql("SELECT COUNT(*) AS n FROM orders WHERE driver=? AND stage NOT IN ('concluido','cancelado')",LOCAL_COURIER_UID);
    if(pending.n)fail('Conclua as entregas pendentes antes de alterar a identidade do entregador.',409);
  }
  const salt=randomBytes(16).toString('hex'),hash=(await secret(b.password,salt)).toString('hex');
  await sql("CREATE TABLE IF NOT EXISTS courier_access (uid TEXT PRIMARY KEY REFERENCES people(uid), name TEXT NOT NULL, phone TEXT NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL, session_hash TEXT, session_expires INTEGER NOT NULL DEFAULT 0, actor TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (unixepoch()))");
  await sql("INSERT INTO people(uid,email,role) VALUES(?,'entregador-local@invalid.example','entregador') ON CONFLICT(uid) DO NOTHING",LOCAL_COURIER_UID);
  const [person]=await sql("SELECT uid FROM people WHERE uid=? AND role='entregador' AND email='entregador-local@invalid.example'",LOCAL_COURIER_UID);
  if(!person)fail('Identidade de entregador indisponível.',409);
  const rows=await sql("INSERT INTO courier_access(uid,name,phone,salt,password_hash,actor) VALUES(?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET name=excluded.name,phone=excluded.phone,salt=excluded.salt,password_hash=excluded.password_hash,actor=excluded.actor,session_hash=NULL,session_expires=0,updated_at=unixepoch() RETURNING uid",LOCAL_COURIER_UID,name,phone,salt,hash,user.uid);
  return {uid:rows[0].uid};
}
export async function courierLogin(sql,phone,password){
  const key=digest('courier-login-v2');
  const [rate]=await sql('INSERT INTO attempts(key,n,expires) VALUES(?,1,unixepoch()+600) ON CONFLICT(key) DO UPDATE SET n=CASE WHEN expires<=unixepoch() THEN 1 ELSE MIN(n+1,6) END,expires=CASE WHEN expires<=unixepoch() THEN unixepoch()+600 ELSE expires END RETURNING n',key);
  if(rate.n>5)fail('Muitas tentativas. Aguarde até dez minutos.',429);
  const profile=await localCourier(sql);
  if(!profile||!normalize(phone)||!validPassword(password))invalid();
  const [credential]=await sql("SELECT c.salt,c.password_hash,c.phone FROM courier_access c JOIN people p ON p.uid=c.uid WHERE c.uid=? AND p.role='entregador'",LOCAL_COURIER_UID);
  if(!credential)invalid();
  const calculated=await secret(password,credential.salt),expected=Buffer.from(credential.password_hash,'hex');
  if(expected.length!==calculated.length||!timingSafeEqual(calculated,expected)||normalize(phone)!==credential.phone)invalid();
  const token='courier.'+randomBytes(32).toString('hex');
  const rows=await sql("UPDATE courier_access SET session_hash=?,session_expires=unixepoch()+? WHERE uid=? AND password_hash=? AND salt=? AND EXISTS(SELECT 1 FROM people WHERE uid=courier_access.uid AND role='entregador') RETURNING uid",digest(token),sessionSeconds,LOCAL_COURIER_UID,credential.password_hash,credential.salt);
  if(!rows.length)invalid();
  await sql('DELETE FROM attempts WHERE key=?',key);
  return {token,seconds:sessionSeconds};
}
export async function courierCurrent(sql,token){
  if(!localCourierToken(token)||!await localCourier(sql))fail('Entre com seu número e senha.',401);
  const [person]=await sql("SELECT p.uid,p.email,p.role FROM people p JOIN courier_access c ON c.uid=p.uid WHERE p.uid=? AND p.role='entregador' AND c.session_hash=? AND c.session_expires>unixepoch()",LOCAL_COURIER_UID,digest(token));
  if(!person)fail('Entre novamente com seu número e senha.',401);
  return person;
}
export async function courierLogout(sql,token){
  if(localCourierToken(token)&&await localCourier(sql))await sql('UPDATE courier_access SET session_hash=NULL,session_expires=0 WHERE uid=? AND session_hash=?',LOCAL_COURIER_UID,digest(token));
}

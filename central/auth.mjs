import {setupAdmin} from './bootstrap.mjs';
import {live,readSource} from './store.mjs';
import {digest,fail,query,LOCAL_COURIER_UID} from './store.mjs';
import {localCourierToken,courierCurrent,courierLogin,courierLogout} from './courier.mjs';

const cookie='__Host-doceria';
const sessionCookie=(value,seconds)=>cookie+'='+value+'; Path=/; Max-Age='+seconds+'; HttpOnly; Secure; SameSite=Lax';
const cleanEmail=email=>String(email||'').trim().toLowerCase();
const readToken=req=>(req.headers.get('cookie')||'').split(/;\s*/).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1);

export function requireInvitation(email){
  if(live()){
    if(!email||cleanEmail(email)!==cleanEmail(process.env.CENTRAL_ADMIN_EMAIL)) fail('Acesso restrito à equipe.',403);
    return;
  }
  if(process.env.CENTRAL_MODE!=='teste') return;
  const allowed=(process.env.CENTRAL_TEST_EMAILS||'').split(',').map(cleanEmail).filter(Boolean);
  if(!allowed.includes(cleanEmail(email))) fail('Acesso limitado a contas de teste autorizadas.',403);
}

export function sameSite(req){
  if(req.headers.get('origin')!==new URL(req.url).origin || req.headers.get('content-type')?.split(';')[0]!=='application/json')
    fail('Origem inválida.',403);
}

async function firebase(method,body){
  const key=process.env.FIREBASE_AUTH_API_KEY;
  if(!key) fail('Login indisponível.',503);
  const res=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:'+method+'?key='+encodeURIComponent(key),{
    method:'POST',headers:{'Content-Type':'application/json','X-Firebase-Locale':'pt-BR'},
    body:JSON.stringify(body),cache:'no-store',redirect:'error',signal:AbortSignal.timeout(6000)
  });
  if(!res.ok) {
    if(res.status===400 && (method==='signUp'||body.requestType==='PASSWORD_RESET')) return {};
    fail('Não foi possível autenticar. Confira seus dados e tente novamente.',res.status===400?401:503);
  }
  return res.json();
}

export async function current(req,sql=query){
  const token=readToken(req);
  if(localCourierToken(token))return courierCurrent(sql,token);
  if(!token) fail('Entre com seu e-mail e senha.',401);
  const [user]=(await firebase('lookup',{idToken:token})).users||[];
  if(!user?.emailVerified || user.disabled || !user.localId || user.localId===LOCAL_COURIER_UID) fail('Verifique seu e-mail.',401);
  requireInvitation(user.email);
  const [person]=await sql('SELECT uid,email,role FROM people WHERE uid=?',user.localId);
  if(!person || (live()&&person.role!=='admin') || person.email!==cleanEmail(user.email)) fail('Entre novamente.',401);
  return person;
}

export async function auth(input,sql=query,req){
  const {action,password}=input;
  if(action==='sairConta'){
    if(req)await courierLogout(sql,readToken(req));
    return {cookie:sessionCookie('',0)};
  }
  if(action==='entrarEntregador'){
    const {token,seconds}=await courierLogin(sql,input.phone,password);
    return {cookie:sessionCookie(token,seconds)};
  }
  const email=cleanEmail(input.email);
  if(email.length>254 || !/^\S+@\S+\.\S+$/.test(email)) fail('Confira o e-mail.');
  requireInvitation(email);
  if(live()){
    if(!['entrar','recuperar'].includes(action))fail('Ação de acesso indisponível.',403);
    await sql("CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, expires INTEGER NOT NULL)");
  }
  const reset=action==='recuperar';
  if(!reset && (typeof password!=='string'||password.length<8||password.length>256)) fail('Use de 8 a 256 caracteres.');
  const bucket=Math.floor(Date.now()/600000);
  const key=digest(email+':'+bucket);
  await sql('DELETE FROM attempts WHERE expires < unixepoch()');
  const [rate]=await sql('INSERT INTO attempts(key,n,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n',key,(bucket+1)*600);
  if(rate.n>8) fail('Muitas tentativas. Aguarde dez minutos.',429);
  if(reset) {
    await firebase('sendOobCode',{requestType:'PASSWORD_RESET',email});
    return {message:'Se houver cadastro, confira o e-mail para redefinir sua senha.'};
  }
  const signup=action==='cadastrar';
  const result=await firebase(signup?'signUp':'signInWithPassword',{email,password,returnSecureToken:true});
  const idToken=result.idToken;
  if(signup) {
    if(idToken) await firebase('sendOobCode',{requestType:'VERIFY_EMAIL',idToken});
    return {message:'Confira sua caixa de entrada. Se já tiver cadastro, entre ou recupere a senha.'};
  }
  if(!idToken) fail('Entre novamente.',401);
  const [user]=(await firebase('lookup',{idToken})).users||[];
  if(!user?.localId || user.localId===LOCAL_COURIER_UID || user.disabled || cleanEmail(user.email)!==email) fail('Entre novamente.',401);
  if(!user.emailVerified) {
    await firebase('sendOobCode',{requestType:'VERIFY_EMAIL',idToken});
    return {message:'Confirme o link enviado por e-mail e entre novamente.'};
  }
  if(live()){
    const [table]=await sql("SELECT name FROM sqlite_master WHERE type='table' AND name='people'");
    const [admin]=table?await sql("SELECT uid FROM people WHERE uid=? AND email=? AND role='admin'",user.localId,email):[];
    if(!admin)await setupAdmin(sql,readSource,user);
  }else await sql('INSERT INTO people(uid,email) VALUES(?,?) ON CONFLICT(uid) DO UPDATE SET email=excluded.email',user.localId,email);
  return {cookie:sessionCookie(idToken,Math.min(3500,Number(result.expiresIn)||3500))};
}

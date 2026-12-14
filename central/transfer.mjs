import {digest,fail} from './store.mjs';
import {verifyComanda} from './comandas.mjs';
import {captureProfile} from './intake-profile.mjs';
export async function transfer(sql,user,input,read=null){
 if(user?.role!=='admin')fail('Somente administração.',403);
 if(input.action==='arquivo'){
  const rows=await sql('SELECT code,snapshot,paid,channel,closed FROM legacy_archive ORDER BY json_extract(snapshot,\'$.at\') DESC LIMIT 1000');
  const [stats]=await sql("SELECT COUNT(*) AS total,COUNT(f.code) AS files,SUM(CASE WHEN a.closed=0 THEN 1 ELSE 0 END) AS active FROM legacy_archive a LEFT JOIN legacy_files f ON f.code=a.code");
  return {rows:rows.map(r=>({...r,snapshot:JSON.parse(r.snapshot)})),stats};
 }
 if(input.action==='imagem'){
  const [f]=await sql("SELECT sha,png,bytes FROM legacy_files WHERE code=?",String(input.code));
  if(!f)fail('Comanda não disponível.',404);
  verifyComanda(f);return {png:f.png};
 }
 if(typeof read!=='function'||input.action!=='transferir'||input.checked!==true||!Number.isInteger(input.offset)||input.offset<0||input.offset>1000)fail('Confira o lote.');
 const rows=await read(`SELECT s.id,s.snapshot,s.fingerprint,r.paid,r.channel,d.confirmed_at,
 COUNT(*) OVER(PARTITION BY json_extract(s.snapshot,'$.originalCode')) AS copies
 FROM clickup_migration_stage s LEFT JOIN clickup_payment_reviews r ON r.id=s.id AND r.fingerprint=s.fingerprint
 AND r.revision=(SELECT MAX(v.revision) FROM clickup_payment_reviews v WHERE v.id=s.id AND v.fingerprint=s.fingerprint)
 LEFT JOIN clickup_delivery_reviews d ON d.id=s.id AND d.fingerprint=s.fingerprint ORDER BY s.id LIMIT 1001`);
 if(rows.length>1000||!rows.length)fail('Lista de origem inválida.');
 const version=digest(JSON.stringify(rows));
 if(input.offset&&input.version!==version)fail('A relação de pedidos mudou. Confira novamente.',409);
 const slice=rows.slice(input.offset,input.offset+4);
 await Promise.all(slice.map(async r=>{
  const t=JSON.parse(r.snapshot),code=t.originalCode,closed=t.status==='concluído'||!!r.confirmed_at;
  if(digest(r.snapshot)!==r.fingerprint||t.id!==r.id||r.copies!==1||!/^BB-\d+$/.test(code)||!t.name||!t.phone||!t.at||!t.items||!t.total||!t.deposit||t.missing.some(x=>x!=='Valores'||Math.abs(t.total-t.deposit-t.balance)!==1))fail('Confira os campos e o código do pedido importado.');
  if(!closed&&(!['pendente','em progresso'].includes(t.status)||!Number.isInteger(r.paid)||r.paid<0||r.paid>t.total||Date.parse(t.at)<=Date.now()))fail('Confira a situação e o pagamento de '+code);
  const [existing]=await sql('SELECT * FROM legacy_archive WHERE code=?',code);
  if(existing&&(existing.fingerprint!==r.fingerprint||existing.paid!==r.paid||existing.closed!==Number(closed)))fail('Cópia alterada. Confira '+code,409);
  const [image]=await sql('SELECT bytes,sha,png FROM legacy_files WHERE code=?',code);
  if(image)verifyComanda(image);
  else{
   const [f]=await read('SELECT file_id,sha,bytes,png FROM clickup_comandas WHERE task_id=?',r.id);
   if(!f||!t.attachments?.some(a=>a.id===f.file_id&&a.name===code+'-comanda.png'))fail('Confira o anexo de '+code);
   verifyComanda(f);
   await sql('INSERT OR IGNORE INTO legacy_files(code,sha,bytes,png) VALUES(?,?,?,?)',code,f.sha,f.bytes,f.png);
   const [stored]=await sql('SELECT bytes,sha,png FROM legacy_files WHERE code=?',code);
   if(!stored||stored.sha!==f.sha)fail('Falha ao conferir a comanda de '+code);
   verifyComanda(stored);
  }
  const customerId=await captureProfile(sql,{name:t.name,phone:t.phone,address:t.address||'',actor:user.uid});
  if(!closed){
   const details=JSON.stringify({customerId,legacyId:r.id,items:[{name:'Itens da comanda',variant:t.items,quantity:1}],personalization:{manual:t.personalization||''},paymentMethod:r.channel==='Sem recebimento'?'A confirmar':r.channel,summary:{depositCents:t.deposit}});
   const stage=r.paid>=t.deposit?'confirmado':'entrada';
   await sql("INSERT INTO orders(code,source,name,phone,event_at,service,address,details,total,deposit,review,stage,paid,actor,note) VALUES(?,'clickup',?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING",code,t.name,t.phone,t.at,t.service,t.address||'',details,t.total,t.deposit,'Conferir comanda original',stage,r.paid,user.uid,'Saldo de abertura');
   const [o]=await sql("SELECT source,details FROM orders WHERE code=?",code);
   if(o?.source!=='clickup'||JSON.parse(o.details).legacyId!==r.id)fail('Código em uso — '+code);
  }
  await sql("INSERT INTO legacy_archive(code,task_id,fingerprint,snapshot,paid,channel,closed) VALUES(?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING",code,r.id,r.fingerprint,r.snapshot,r.paid,r.channel,Number(closed));
 }));
 return {version,next:input.offset+slice.length,total:rows.length};
}
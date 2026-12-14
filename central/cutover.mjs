import {digest,fail} from './store.mjs';
import {readClickup} from './migration.mjs';
import {reviewAction} from './reconciliation.mjs';
import {verifyComanda} from './comandas.mjs';
import {todayBH} from './planner.mjs';

const plain=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const has=async(sql,name)=>(await sql('SELECT name FROM sqlite_master WHERE type=\'table\' AND name=?',name)).length>0;

// Read both lists on each side of the detail pass. No client-supplied task
// identifiers, snapshots or payment amounts are used to make a comparison.
async function inventory(sql,user,reader,now){
 const pages=[],source=[],ids=new Set();
 for(const archived of [false,true]){
  for(let page=0;;page++){
   if(page>=10)fail('Inventário muito grande. Separe a lista em lotes.',409);
   const r=await reader({kind:'page',page,archived});
   if(!r.tasks.length&&r.hasMore)fail('Página incompleta na origem.',409);
   const keys=r.tasks.map(t=>t.id);
   if(keys.length)pages.push({page,archived,size:keys.length,signature:digest(JSON.stringify(keys))});
   for(const t of r.tasks){
    if(ids.has(t.id))fail('A mesma tarefa apareceu duas vezes. Atualize a lista.',409);
    ids.add(t.id);
    source.push({id:t.id,code:t.originalCode,updated:t.updated,archived});
   }
   if(!r.hasMore)break;
  }
 }
 const {rows}=await reviewAction(sql,user,{action:'conferenciaListar'});
 const files=await has(sql,'clickup_comandas')?await sql('SELECT task_id,file_id,sha,bytes FROM clickup_comandas ORDER BY task_id LIMIT 1001'):[];
 const existing=await sql("SELECT code FROM orders WHERE code IN (SELECT value FROM json_each(?)) ORDER BY code",JSON.stringify(rows.map(r=>r.code)));
 const version=digest(JSON.stringify([source,rows,files,existing]));
 const used=new Set(existing.map(x=>x.code));
 const local=rows.map(r=>{
  const closed=plain(r.status)==='concluido';
  const reviewed=r.copies===1&&!!r.code&&Number.isSafeInteger(r.total)&&r.total>0&&Number.isSafeInteger(r.paid)&&r.paid>=0&&r.paid<=r.total;
  const delta=[r.deposit,r.balance,r.total].every(Number.isSafeInteger)?r.deposit+r.balance-r.total:null;
  return {id:r.id,code:r.code,name:r.name,at:r.at,closed,confirmed:!!r.deliveryConfirmedAt,reviewed,total:r.total,delta,
   paid:reviewed?r.paid:null,balance:reviewed?r.total-r.paid:null,duplicate:r.copies>1,
   inOrders:used.has(r.code),past:!closed&&!!r.at&&Date.parse(r.at)<now,
   signalDue:!closed&&reviewed&&Number.isInteger(r.deposit)&&r.paid<r.deposit,
   unknown:!closed&&!['em progresso','pendente'].includes(plain(r.status))};
 });
 return {pages,source,local,version,day:todayBH(new Date(now))};
}
export async function cutoverAction(sql,user,b,now=Date.now(),reader=readClickup){
 if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);
 if(b.action==='migracaoInventario')return inventory(sql,user,reader,now);
 if(b.action!=='migracaoComparar'||!Number.isInteger(b.offset)||b.offset<0||b.offset>=100||b.offset%5||typeof b.signature!=='string')fail('Lote inválido.');
 const batch=await reader({kind:'batch',page:b.page,archived:b.archived===true,offset:b.offset,signature:b.signature});
 if(batch.signature!==b.signature||batch.errors.length||batch.tasks.length!==batch.scanned)fail('A lista mudou ou faltaram detalhes. Repita a comparação.',409);
 const staged=await has(sql,'clickup_migration_stage'),files=await has(sql,'clickup_comandas');
 const results=await Promise.all(batch.tasks.map(async t=>{
  const [saved]=staged?await sql('SELECT snapshot,fingerprint FROM clickup_migration_stage WHERE id=?',t.id):[];
  const match=!!saved&&digest(saved.snapshot)===saved.fingerprint&&digest(JSON.stringify(t))===saved.fingerprint;
  const old=saved&&JSON.parse(saved.snapshot);
  const statusOnly=!!old&&!match&&digest(saved.snapshot)===saved.fingerprint&&
    digest(JSON.stringify({...t,status:old.status,updated:old.updated}))===saved.fingerprint;
  const attachment=t.attachments?.find(a=>a.name===t.originalCode+'-comanda.png');
  let verified=false;
  if(files&&attachment){
   const [file]=await sql('SELECT png,bytes,sha FROM clickup_comandas WHERE task_id=? AND file_id=?',t.id,attachment.id);
   if(file){try{verifyComanda(file);verified=true}catch{verified=false}}
  }
  return {id:t.id,match,statusOnly,sourceStatus:t.status,verified,fields:t.missing,extra:t.attachments?.length!==(attachment?1:0),archived:t.archived};
 }));
 return {results};
}

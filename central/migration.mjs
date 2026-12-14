import {deliveryReviews,applyDelivery} from './delivery-review.mjs';
import {digest,fail} from './store.mjs';
const clean=(v,n=250)=>typeof v==='string'?v.trim().slice(0,n):'';
const scrub=(s,n=4000)=>clean(String(s||'').replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/gi,'$1').replace(/https?:\/\/[^\s<>]+/gi,'[link omitido]'),n);
const validId=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(v);
function money(value){
 const m=String(value||'').match(/R\$\s*([\d.]+,\d{2})(?!\d)/);
 if(!m)return null;
 const n=Number(m[1].replace(/\./g,'').replace(',',''));
 return Number.isSafeInteger(n)&&n>=0&&n<=100000000?n:null;
}
// Keep the previous fingerprint private. Only a fresh read of the same
// ClickUp revision may upgrade a staged record. Do not trust client input.
// Some early checkouts lost the contact block. Read only the two matching
// customer summaries as plain data. Never visit message links or infer payment.
function recoverHeader(task,p){
 if(p.phone||p.at||p.service||p.address||!p.name||!p.total||!/^BB-\d+$/.test(p.originalCode))return p;
 const text=String(task.description||task.markdown_description||'').slice(0,90000);
 const candidates=[];
 for(const match of text.matchAll(/https:\/\/wa\.me\/(55\d{10,11})\?text=([^\s"<>]+)/g)){
  let s;
  try{s=decodeURIComponent(match[2].replace(/\+/g,' ')).replace(/\u00a0/g,' ')}catch{continue}
  if(!s.includes(p.originalCode)||!s.includes(p.name)||money(s.match(/^Valor total: .+$/m)?.[0])!==p.total)continue;
  const dt=s.match(/^Data: (\d{2})\/(\d{2})\/(\d{4})\nHorário: ((?:[01]\d|2[0-3]):[0-5]\d)\nModalidade: (Entrega|Retirada)\s*$/m);
  if(!dt||!p.title.endsWith(dt[1]+'/'+dt[2]+'/'+dt[3]))continue;
  const date=dt[3]+'-'+dt[2]+'-'+dt[1];
  if(!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)continue;
  const address=dt[5]==='Entrega'?scrub(s.match(/^Endereço para entrega: (.+)$/m)?.[1],500):'';
  if(dt[5]==='Entrega'&&!address)continue;
  candidates.push({contact:{phone:match[1],at:date+'T'+dt[4]+':00-03:00',service:dt[5],address},message:s});
 }
 if(candidates.length!==2||candidates[0].message===candidates[1].message||
    JSON.stringify(candidates[0].contact)!==JSON.stringify(candidates[1].contact))return p;
 return {...p,...candidates[0].contact,headerSource:'Dados recuperados de dois resumos concordantes na tarefa. Confira com a comanda.',
  missing:p.missing.filter(v=>!['Cliente/telefone','Data/horário','Modalidade/endereço'].includes(v))};
}
const previous = new WeakMap();
export function inspectTask(task){
 const original=parseTask(task,true);
 const standard=parseTask(task,false);
 const parsed=recoverHeader(task,standard);
 if(parsed!==standard&&standard.updated){
  previous.set(parsed,digest(JSON.stringify(standard)));
  return parsed;
 }
 if(original.updated && original.missing.length && parsed.missing.length<original.missing.length){
  previous.set(parsed,digest(JSON.stringify(original)));
 }
 return parsed;
}
function parseTask(task,legacy){
 if(!validId(task?.id))fail('Identificador de tarefa inválido.');
 // ClickUp escapes literal Markdown when generating markdown_description.
 // The plain description preserves the labels submitted by the checkout.
 const plain=String(task.description||'');
 const source=!legacy && /## Itens/i.test(plain) && /## Valores/i.test(plain) && /Data solicitada:/i.test(plain)
  ? plain : String(task.markdown_description||task.description||'');
 const raw=(legacy?source:source.replace(/\\+(?=[#*_\-()[\].:])/g,'').replace(/[\u200b\ufeff]/g,'').replace(/\u00a0/g,' ')).replace(/\r/g,'').slice(0,90000);
 const marker=raw.lastIndexOf('**Status inicial:**');
 const txt=marker>=0?raw.slice(marker):raw;
 const header=txt.split(/^## Itens/im)[0];
 const values=txt.match(/^## Valores[ \t]*\n([\s\S]*?)(?=\n## |(?![\s\S]))/im)?.[1];
 const field=label=>!legacy?scrub(header.match(new RegExp('^[ \\t]*(?:\\*\\*)?'+label+':(?:\\*\\*)?[ \\t]*([^\\n]*)','im'))?.[1],500):scrub(txt.match(new RegExp('^\\s*(?:\\*\\*)?'+label+':(?:\\*\\*)?\\s*([^\\n]*)','im'))?.[1],500);
 const val=label=>money((legacy?txt:values??txt).match(new RegExp('^\\s*[-*]?\\s*'+label+'[^\\n]*','im'))?.[0]);
 const when=field('Data solicitada').match(/^(\d{2})\/(\d{2})\/(\d{4})\s+às\s+(\d{2}:\d{2})/);
 const date=when?when[3]+'-'+when[2]+'-'+when[1]:'';
 const day=date?new Date(date+'T12:00:00Z'):null;
 const at=day&&Number.isFinite(+day)&&day.toISOString().slice(0,10)===date&&/^([01]\d|2[0-3]):[0-5]\d$/.test(when[4])?date+'T'+when[4]+':00-03:00':null;
 const itemText=scrub(txt.match(/## Itens\s*\n([\s\S]*?)(?=\n## |$)/i)?.[1],6000);
 const personalization=scrub(txt.match(/## Personalização\s*\n([\s\S]*?)(?=\n## |$)/i)?.[1],3000);
 const code=raw.match(/^# Encomenda\s+([A-Za-z0-9_-]{1,80})/m)?.[1]||(!legacy&&String(task.name||'').match(/^(BB-\d+)\b/)?.[1])||null;
 const name=field('Cliente'),phone=field('WhatsApp'),service=field('Atendimento'),address=field('Endereço');
 const total=val('Valor total')??(legacy?null:val('Total estimado')),deposit=val('Entrada prevista'),balance=val('Saldo previsto');
 const missing=[];
 if(!code)missing.push('Código original');
 if(!name||!phone)missing.push('Cliente/telefone');
 if(!at)missing.push('Data/horário');
 if(!itemText)missing.push('Itens');
 if(!['Entrega','Retirada'].includes(service)||service==='Entrega'&&!address)missing.push('Modalidade/endereço');
 if(total===null||total<=0||deposit===null||deposit<=0||deposit>total||balance!==null&&balance!==total-deposit)missing.push('Valores');
 const attachments=Array.isArray(task.attachments)?task.attachments.filter(a=>!legacy||validId(a?.id)).map((a,i)=>({
  id:legacy?a.id:(typeof a?.id==='string'&&/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,200}$/.test(a.id)?a.id:'referencia-'+(i+1)),
  name:scrub(a?.title||a?.filename||a?.name,180)
 })):null;
 return {id:task.id,title:scrub(task.name,200),originalCode:code,name,phone,at,service,address,items:itemText,personalization,total,deposit,balance,
 status:clean(task.status?.status,100),updated:clean(task.date_updated,30),archived:task.archived===true,customFields:(Array.isArray(task.custom_fields)?task.custom_fields:[]).map(a=>scrub(a?.name,100)).filter(Boolean).slice(0,80),attachments,missing,
 paid:null,paymentReview:'Conferir pagamentos na fonte original; valores previstos não são recebimentos.'};
}
export async function clickupGET(path,fetcher=fetch){
 const token=process.env.CLICKUP_API_TOKEN?.trim(),list=process.env.CLICKUP_LIST_ID?.trim();
 if(!token||!list||!/^\d+$/.test(list))fail('Conexão de leitura do ClickUp não configurada.',503);
 const res=await fetcher('https://api.clickup.com/api/v2/'+path(list),{method:'GET',headers:{Authorization:token,Accept:'application/json'},redirect:'error',cache:'no-store',signal:AbortSignal.timeout(8000)});
 if(!res.ok)fail('Não foi possível consultar o ClickUp (HTTP '+res.status+').',502);
 return {data:await res.json(),list};
}
export async function readClickup(input,fetcher=fetch){
 if(input.kind==='page'){
  if(!Number.isSafeInteger(input.page)||input.page<0||input.page>1000)fail('Página inválida.');
  const {data}=await clickupGET(list=>'list/'+list+'/task?include_closed=true&subtasks=true&include_timl=true&include_markdown_description=true&archived='+(input.archived===true)+'&page='+input.page,fetcher);
  if(!Array.isArray(data.tasks))fail('Resposta inesperada do ClickUp.',502);
  return {tasks:data.tasks.map(inspectTask),hasMore:data.last_page===false||data.last_page!==true&&data.tasks.length===100};
 }
 if(input.kind==='batch'){
  if(!Number.isSafeInteger(input.offset)||input.offset<0||input.offset>100)fail('Posição inválida.');
  const page=await readClickup({kind:'page',page:input.page,archived:input.archived},fetcher);
  const signature=digest(JSON.stringify(page.tasks.map(t=>t.id)));
  if(input.offset>0&&signature!==input.signature)fail('A página mudou durante a leitura. Reinicie a consulta; as cópias existentes não serão duplicadas.',409);
  const chosen=page.tasks.slice(input.offset,input.offset+5);
  const results=await Promise.allSettled(chosen.map(async t=>{
   const {data}=await clickupGET(()=> 'task/'+encodeURIComponent(t.id)+'?include_markdown_description=true',fetcher);
   if(data.id!==t.id)fail('Resposta divergente do ClickUp.',502);
   return inspectTask(data);
  }));
  const tasks=[],errors=[];
  results.forEach((r,i)=>{if(r.status==='fulfilled')tasks.push(r.value);else errors.push({id:chosen[i].id,reason:'Detalhe indisponível. Repetir o lote.'})});
  const nextOffset=input.offset+chosen.length;
  return {tasks,errors,signature,scanned:chosen.length,nextOffset:nextOffset<page.tasks.length?nextOffset:null,hasMore:page.hasMore};
 }
 if(input.kind==='detail'){
  if(!validId(input.id)||!Number.isSafeInteger(input.page)||input.page<0||input.page>1000)fail('Tarefa inválida.');
  // Verifica se a tarefa pertence à lista configurada antes de consultar o detalhe.
  const page=await readClickup({kind:'page',page:input.page,archived:input.archived},fetcher);
  if(!page.tasks.some(t=>t.id===input.id))fail('Tarefa fora da página/lista autorizada. Atualize a lista.',404);
  const {data}=await clickupGET(()=> 'task/'+encodeURIComponent(input.id)+'?include_markdown_description=true',fetcher);
  if(data.id!==input.id)fail('Resposta divergente do ClickUp.',502);
  return inspectTask(data);
 }
 fail('Consulta inválida.');
}
async function ensure(sql){
 await sql("CREATE TABLE IF NOT EXISTS clickup_migration_stage (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, snapshot TEXT NOT NULL CHECK(json_valid(snapshot)), actor TEXT NOT NULL, staged_at INTEGER NOT NULL DEFAULT(unixepoch()))");
}
async function stageSnapshot(sql,user,task){
 const snapshot=JSON.stringify(task),fingerprint=digest(snapshot);
 const rows=await sql('INSERT INTO clickup_migration_stage(id,fingerprint,snapshot,actor) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING id',task.id,fingerprint,snapshot,user.uid);
 if(rows.length)return 'preparado';
 const [old]=await sql('SELECT fingerprint FROM clickup_migration_stage WHERE id=?',task.id);
 if(old.fingerprint===fingerprint)return 'duplicado';
 if(previous.get(task)!==old.fingerprint)return 'divergente';
 // Preserve the exact previous copy before a conditional parser upgrade.
 await sql('CREATE TABLE IF NOT EXISTS clickup_migration_history (id TEXT NOT NULL, fingerprint TEXT NOT NULL, snapshot TEXT NOT NULL, actor TEXT NOT NULL, staged_at INTEGER NOT NULL, PRIMARY KEY(id,fingerprint))');
 await sql('INSERT OR IGNORE INTO clickup_migration_history(id,fingerprint,snapshot,actor,staged_at) SELECT id,fingerprint,snapshot,actor,staged_at FROM clickup_migration_stage WHERE id=? AND fingerprint=?',task.id,old.fingerprint);
 const changed=await sql('UPDATE clickup_migration_stage SET snapshot=?,fingerprint=?,actor=?,staged_at=unixepoch() WHERE id=? AND fingerprint=? AND EXISTS (SELECT 1 FROM clickup_migration_history h WHERE h.id=clickup_migration_stage.id AND h.fingerprint=clickup_migration_stage.fingerprint AND h.snapshot=clickup_migration_stage.snapshot) RETURNING id',snapshot,fingerprint,user.uid,task.id,old.fingerprint);
 return changed.length?'preparado':'divergente';
}
export async function migrationAction(sql,user,b,reader=readClickup){
 if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);
 if(b.action==='migracaoLote'){
  if(b.checked!==true||!Number.isSafeInteger(b.page)||b.page<0||b.page>1000||!Number.isSafeInteger(b.offset)||b.offset<0||b.offset>100)fail('Confirme a cópia em lote e a posição.');
  const result=await reader({kind:'batch',page:b.page,archived:b.archived===true,offset:b.offset,signature:b.signature});
  await ensure(sql);
  const counts={preparado:0,duplicado:0,divergente:0};
  const divergences=[];
  for(const task of result.tasks){
   const status=await stageSnapshot(sql,user,task);counts[status]++;
   if(status==='divergente')divergences.push(task.id);
  }
  return {counts,errors:result.errors,divergences,scanned:result.scanned,signature:result.signature,nextOffset:result.nextOffset,hasMore:result.hasMore};
 }
 if(b.action==='migracaoResumo'){
  const [table]=await sql("SELECT name FROM sqlite_master WHERE type='table' AND name='clickup_migration_stage'");
  if(!table)return {total:0,missing:0,attachments:0,unknownAttachments:0,duplicateCodes:0,byStatus:[]};
  const [rows,codes,byStatus]=await Promise.all([
   sql("SELECT COUNT(*) AS total,COALESCE(SUM(CASE WHEN json_array_length(snapshot,'$.missing')>0 THEN 1 ELSE 0 END),0) AS missing,COALESCE(SUM(json_array_length(snapshot,'$.attachments')),0) AS attachments,COALESCE(SUM(CASE WHEN json_type(snapshot,'$.attachments')='null' THEN 1 ELSE 0 END),0) AS unknownAttachments FROM clickup_migration_stage"),
   sql("SELECT COUNT(*) AS n FROM (SELECT json_extract(snapshot,'$.originalCode') AS original FROM clickup_migration_stage WHERE json_extract(snapshot,'$.originalCode') IS NOT NULL GROUP BY original HAVING COUNT(*)>1)"),
   sql("SELECT COALESCE(NULLIF(json_extract(snapshot,'$.status'),''),'Não informado') AS status,COUNT(*) AS count FROM clickup_migration_stage GROUP BY status ORDER BY count DESC,status")
  ]);
  return {...rows[0],duplicateCodes:codes[0].n,byStatus};
 }
 if(b.action==='migracaoListar'){
  const result=await reader({kind:'page',page:b.page,archived:b.archived===true});
  const [table]=await sql("SELECT name FROM sqlite_master WHERE type='table' AND name='clickup_migration_stage'");
  const staged=table?await sql("SELECT COUNT(*) AS n FROM clickup_migration_stage"):[{n:0}];
  return {...result,stagedCount:staged[0].n};
 }
 if(b.action==='migracaoDetalhe'){
  const task=await reader({kind:'detail',id:b.id,page:b.page,archived:b.archived===true});
  return {task,fingerprint:digest(JSON.stringify(task))};
 }
 if(b.action==='migracaoPreparar'){
  if(b.checked!==true||typeof b.fingerprint!=='string')fail('Confirme a cópia de conferência.');
  const task=await reader({kind:'detail',id:b.id,page:b.page,archived:b.archived===true});
  const snapshot=JSON.stringify(task),fingerprint=digest(snapshot);
  if(fingerprint!==b.fingerprint)fail('A tarefa mudou no ClickUp. Confira novamente.',409);
  await ensure(sql);
  const rows=await sql('INSERT INTO clickup_migration_stage(id,fingerprint,snapshot,actor) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING id',task.id,fingerprint,snapshot,user.uid);
  if(rows.length)return {status:'preparado'};
  const [old]=await sql('SELECT fingerprint FROM clickup_migration_stage WHERE id=?',task.id);
  return {status:old.fingerprint===fingerprint?'duplicado':'divergente'};
 }
 if(b.action==='migracaoPreparados'){
  const [table]=await sql("SELECT name FROM sqlite_master WHERE type='table' AND name='clickup_migration_stage'");
  if(!table)return {rows:[]};
  const [files]=await sql("SELECT name FROM sqlite_master WHERE type='table' AND name='clickup_comandas'");
  const rows=await sql('SELECT id,snapshot,staged_at FROM clickup_migration_stage ORDER BY staged_at DESC,id LIMIT 100');
  const refs=new Map(files?(await sql('SELECT task_id,file_id,bytes FROM clickup_comandas WHERE task_id IN (SELECT id FROM clickup_migration_stage ORDER BY staged_at DESC,id LIMIT 100)')).map(r=>[r.task_id,r]):[]);
  const deliveries=await deliveryReviews(sql);
  return {rows:rows.map(r=>{
   const task=applyDelivery(JSON.parse(r.snapshot),deliveries),ref=refs.get(r.id);
   return {task,stagedAt:r.staged_at,bytes:ref&&task.attachments?.some(a=>a.id===ref.file_id)?ref.bytes:0};
  })};
 }
 fail('Ação de migração inválida.');
}

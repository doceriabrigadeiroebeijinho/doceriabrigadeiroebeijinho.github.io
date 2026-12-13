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
export function inspectTask(task){
 if(!validId(task?.id))fail('Identificador de tarefa inválido.');
 const raw=String(task.markdown_description||task.description||'').replace(/\r/g,'').slice(0,90000);
 const marker=raw.lastIndexOf('**Status inicial:**');
 const txt=marker>=0?raw.slice(marker):raw;
 const field=label=>scrub(txt.match(new RegExp('^\\s*(?:\\*\\*)?'+label+':(?:\\*\\*)?\\s*([^\\n]*)','im'))?.[1],500);
 const val=label=>money(txt.match(new RegExp('^\\s*[-*]?\\s*'+label+'[^\\n]*','im'))?.[0]);
 const when=field('Data solicitada').match(/^(\d{2})\/(\d{2})\/(\d{4})\s+às\s+(\d{2}:\d{2})/);
 const date=when?when[3]+'-'+when[2]+'-'+when[1]:'';
 const day=date?new Date(date+'T12:00:00Z'):null;
 const at=day&&Number.isFinite(+day)&&day.toISOString().slice(0,10)===date&&/^([01]\d|2[0-3]):[0-5]\d$/.test(when[4])?date+'T'+when[4]+':00-03:00':null;
 const itemText=scrub(txt.match(/## Itens\s*\n([\s\S]*?)(?=\n## |$)/i)?.[1],6000);
 const personalization=scrub(txt.match(/## Personalização\s*\n([\s\S]*?)(?=\n## |$)/i)?.[1],3000);
 const code=raw.match(/^# Encomenda\s+([A-Za-z0-9_-]{1,80})/m)?.[1]||null;
 const name=field('Cliente'),phone=field('WhatsApp'),service=field('Atendimento'),address=field('Endereço');
 const total=val('Valor total'),deposit=val('Entrada prevista'),balance=val('Saldo previsto');
 const missing=[];
 if(!code)missing.push('Código original');
 if(!name||!phone)missing.push('Cliente/telefone');
 if(!at)missing.push('Data/horário');
 if(!itemText)missing.push('Itens');
 if(!['Entrega','Retirada'].includes(service)||service==='Entrega'&&!address)missing.push('Modalidade/endereço');
 if(total===null||total<=0||deposit===null||deposit<=0||deposit>total||balance!==null&&balance!==total-deposit)missing.push('Valores');
 const attachments=Array.isArray(task.attachments)?task.attachments.filter(a=>validId(a?.id)).map(a=>({id:a.id,name:scrub(a.title||a.filename||a.name,180)})):null;
 return {id:task.id,title:scrub(task.name,200),originalCode:code,name,phone,at,service,address,items:itemText,personalization,total,deposit,balance,
 status:clean(task.status?.status,100),updated:clean(task.date_updated,30),archived:task.archived===true,customFields:(Array.isArray(task.custom_fields)?task.custom_fields:[]).map(a=>scrub(a?.name,100)).filter(Boolean).slice(0,80),attachments,missing,
 paid:null,paymentReview:'Conferir pagamentos na fonte original; valores previstos não são recebimentos.'};
}
async function clickupGET(path,fetcher=fetch){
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
export async function migrationAction(sql,user,b,reader=readClickup){
 if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);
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
  return {rows:table?(await sql('SELECT id,snapshot,staged_at FROM clickup_migration_stage ORDER BY staged_at DESC,id LIMIT 100')).map(r=>({task:JSON.parse(r.snapshot),stagedAt:r.staged_at})):[]};
 }
 fail('Ação de migração inválida.');
}

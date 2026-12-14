import {digest,fail} from './store.mjs';
import {clickupGET,inspectTask} from './migration.mjs';

const maxBytes = 1350000;
const isPng = data => data.length>=45 &&
 data.subarray(0,8).toString('hex')==='89504e470d0a1a0a' &&
 data.subarray(12,16).toString()==='IHDR' &&
 data.subarray(-12).toString('hex')==='0000000049454e44ae426082';
async function prepare(sql){
 await sql("CREATE TABLE IF NOT EXISTS clickup_comandas (task_id TEXT PRIMARY KEY, file_id TEXT NOT NULL, sha TEXT NOT NULL, bytes INTEGER NOT NULL, png TEXT NOT NULL, actor TEXT NOT NULL, copied_at INTEGER DEFAULT(unixepoch()))");
}
async function download(file,fetcher,team){
 // Use only the URL returned by ClickUp for the exact staged attachment.
 // The ClickUp API credential is never forwarded to the file host.
 const choices = [...new Set([file.url_w_query,file.url,file.url_w_host].filter(Boolean))];
 let reason='Sem endereço válido para a comanda.';
 for(const raw of choices){
  let url;
  try{url=new URL(raw)}catch{continue}
  const ownCdn=/^\d+$/.test(team)&&url.hostname==='t'+team+'.p.clickup-attachments.com';
  if(url.protocol!=='https:'||url.username||url.password||url.port||
   (!ownCdn&&!/^attachments2?\.clickup\.com$/.test(url.hostname)))continue;
  const res=await fetcher(url.href,{method:'GET',redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!res.ok||!res.body){reason='ClickUp não liberou a comanda (HTTP '+res.status+').';continue}
  if(Number(res.headers.get('content-length'))>maxBytes)fail('Arquivo acima do limite para esta cópia.',413);
  const parts=[];let size=0;
  for await(const chunk of res.body){
   size+=chunk.length;
   if(size>maxBytes)fail('Arquivo acima do limite para esta cópia.',413);
   parts.push(chunk);
  }
  const png=Buffer.concat(parts);
  if(!isPng(png)){reason='O anexo recebido não é uma comanda PNG completa.';continue}
  return png;
 }
 fail(reason,502);
}
export function verifyComanda(saved){
 const data=Buffer.from(saved.png,'base64');
 if(data.length!==saved.bytes||digest(data)!==saved.sha||!isPng(data))fail('A conferência do arquivo falhou.',409);
 return data;
}
export async function comandaAction(sql,user,b,fetcher=fetch){
 if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);
 if(typeof b.id!=='string'||!/^[a-zA-Z0-9_-]{1,100}$/.test(b.id))fail('Tarefa inválida.');
 const [row]=await sql('SELECT snapshot,fingerprint FROM clickup_migration_stage WHERE id=?',b.id);
 if(!row||digest(row.snapshot)!==row.fingerprint)fail('Cópia indisponível.',409);
 const task=JSON.parse(row.snapshot);
 const file=task.attachments?.find(a=>a.name===task.originalCode+'-comanda.png');
 if(!file||!/^BB-\d+$/.test(task.originalCode))fail('Comanda não identificada.',404);
 await prepare(sql);
 const read=async()=> (await sql('SELECT file_id,sha,bytes,png FROM clickup_comandas WHERE task_id=?',b.id))[0];
 let saved=await read();
 if(b.action==='comandaCopiar'){
  if(b.checked!==true)fail('Confirme a cópia da comanda.');
  if(!saved){
   const {data,list}=await clickupGET(()=> 'task/'+encodeURIComponent(b.id)+'?include_markdown_description=true',fetcher);
   if(data.id!==b.id||String(data.list?.id)!==list||digest(JSON.stringify(inspectTask(data)))!==row.fingerprint)fail('Tarefa alterada. Confira a origem.',409);
   const source=data.attachments?.find(a=>a.id===file.id);
   if(!source)fail('Arquivo de origem diferente.',409);
   const png=await download(source,fetcher,String(data.team_id||"90171596544"));
   const sha=digest(png);
   await sql('INSERT OR IGNORE INTO clickup_comandas(task_id,file_id,sha,bytes,png,actor) SELECT id,?,?,?,?,? FROM clickup_migration_stage WHERE id=? AND fingerprint=?',file.id,sha,png.length,png.toString('base64'),user.uid,b.id,row.fingerprint);
   saved=await read();
   if(!saved||saved.sha!==sha)fail('Arquivo divergente após a cópia.',409);
  }
 }else if(b.action!=='comandaLer')fail('Ação inválida.');
 if(!saved||saved.file_id!==file.id)fail('Comanda indisponível.',404);
 verifyComanda(saved);
 return {bytes:saved.bytes,sha:saved.sha,...(b.action==='comandaLer'?{png:saved.png}:{})};
}

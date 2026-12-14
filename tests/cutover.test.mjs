import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {digest} from '../central/store.mjs';
import {cutoverAction} from '../central/cutover.mjs';
import {compareCopies} from '../central/cutover-report.mjs';
import {reviewAction} from '../central/reconciliation.mjs';
import {migrationAction} from '../central/migration.mjs';
const admin={uid:'admin',role:'admin'},now=Date.parse('2030-01-01T12:30:00-03:00');
const img=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
async function setup(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const sql=async(q,...p)=>db.prepare(q).all(...p);
 db.exec('CREATE TABLE orders(code TEXT); CREATE TABLE clickup_comandas(task_id TEXT,file_id TEXT,sha TEXT,bytes INTEGER,png TEXT)');
 const tasks=Array.from({length:8},(_,i)=>({id:String(i),originalCode:'BB-'+i,name:'Teste',at:'2030-01-02T12:30:00-03:00',updated:'1',archived:i===7,
   status:i>=6?'concluído':'em progresso',total:10001,deposit:6001,balance:4001,missing:['Valores'],attachments:[{name:'BB-'+i+'-comanda.png',id:'png'+i}]}));
 const reader=async b=>{
  const list=tasks.filter(r=>r.archived===b.archived);
  if(b.kind==='page')return {tasks:list,hasMore:false};
  const part=list.slice(b.offset,b.offset+5);
  return {tasks:part,scanned:part.length,signature:digest(JSON.stringify(list.map(r=>r.id))),errors:[]};
 };
 for(const [archived,offset] of [[false,0],[false,5],[true,0]])await migrationAction(sql,admin,{action:'migracaoLote',archived,page:0,offset,checked:true},reader);
 for(const r of tasks){
  await sql('INSERT INTO clickup_comandas VALUES(?,?,?,?,?)',r.id,'png'+r.id,digest(img),img.length,img.toString('base64'));
  if(r.status==='em progresso')await reviewAction(sql,admin,{action:'conferenciaSalvar',id:r.id,fingerprint:digest(JSON.stringify(r)),revision:0,paid:6001,channel:'Pix',checked:true,evidence:'Teste'});
 }
 db.exec('PRAGMA query_only=ON');
 const api=b=>cutoverAction(sql,admin,b,now,reader);
 return {tasks,db,api,run:()=>compareCopies(api,()=>{})};
}
test('comparação em lotes, arquivados, centavos e histórico, sem permissão de escrita',async t=>{
 const {run}=await setup(t),r=await run();
 assert.equal(r.matched,8);assert.equal(r.verified,8);assert.equal(r.history,2);assert.equal(r.open,6);
 assert.equal(r.paid,36006);assert.equal(r.balance,24000);assert.equal(r.differences,8);
 assert.deepEqual(r.rows[0].issues,[]);assert.deepEqual(r.rows[7].issues,['Conferir valores']);
 assert(!JSON.stringify(r).includes('iVBOR'));
});
test('alterações, inclusão e exclusão na origem nunca geram cobranças ou cópias',async t=>{
 const {tasks,run}=await setup(t);
 tasks[0].name='Outra pessoa';tasks[2]={...tasks[2],id:'nova'};
 const r=await run();
 assert.equal(r.matched,6);assert.equal(r.reviewed,4);assert.equal(r.balance,16000);
 assert(r.rows.find(x=>x.id==='2').issues.includes('Ausente na lista atual do ClickUp'));
 assert(r.rows.find(x=>x.id==='nova').issues.includes('Falta copiar para a Central'));
});
test('comanda danificada e conflito de código operacional são destacados',async t=>{
 const {db,run}=await setup(t);
 db.exec("PRAGMA query_only=OFF;UPDATE clickup_comandas SET png='AA==' WHERE task_id='0';INSERT INTO orders VALUES('BB-0');PRAGMA query_only=ON");
 const r=await run();assert.equal(r.verified,7);assert.equal(r.rows[0].issues.length,2);
});
test('mudanças durante a leitura e interrupção não exibem relatório parcial',async t=>{
 const {tasks,api}=await setup(t);
 await assert.rejects(compareCopies(api,()=>{tasks[0].updated='2'}),/mudaram/);
 await assert.rejects(compareCopies(api,()=>{},()=>true),/interrompida/);
 tasks.push(tasks[0]);await assert.rejects(api({action:'migracaoInventario'}),/duas vezes/);
});
test('somente administradores podem comparar e o lote precisa corresponder à página',async t=>{
 for(const role of ['cliente','entregador'])await assert.rejects(cutoverAction(null,{role},{action:'migracaoInventario'}),e=>e.status===403);
 const {api}=await setup(t);
 await assert.rejects(api({action:'migracaoComparar',page:0,archived:false,offset:0,signature:'errada'}),/lista mudou/);
});

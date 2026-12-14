import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {install} from '../central/bootstrap.mjs';
import {transfer} from '../central/transfer.mjs';
import {digest} from '../central/store.mjs';
test('transferir mantém o acervo, traz só o saldo real e tolera repetição',async t=>{
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const sql=async(q,...v)=>db.prepare(q).all(...v);
 await install(sql);
 const img=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
 const records=[0,1,2].map(i=>{
 const snapshot=JSON.stringify({id:String(i),originalCode:'BB-'+i,at:'2035-01-01T12:00:00-03:00',name:'Teste',phone:'31900000000',address:'Teste',service:'Entrega',total:10000,deposit:6000,balance:4000,items:'Teste',status:i===2?'concluído':'em progresso',attachments:[{id:'i',name:'BB-'+i+'-comanda.png'}],missing:[]});
 return {snapshot,fingerprint:digest(snapshot),id:String(i),copies:1,paid:[0,6000,null][i],channel:['Sem recebimento','Pix',null][i]};
 });
 const read=async q=>q.includes('clickup_comandas')?[{file_id:'i',sha:digest(img),png:img.toString('base64'),bytes:img.length}]:records;
 const b={action:'transferir',offset:0,checked:true},admin={uid:'a',role:'admin'};
 await assert.rejects(transfer(sql,{role:'entregador'},b,read));
 for(let n=0;n<2;n++)await transfer(sql,admin,b,read);
 const r=await transfer(sql,admin,{action:'arquivo'},read);
 assert.equal(r.stats.total,3);assert.equal(r.stats.files,3);assert.equal(r.stats.active,2);
 assert.deepEqual((await sql('SELECT stage,paid FROM orders ORDER BY code')).map(x=>[x.stage,x.paid]),[['entrada',0],['confirmado',6000]]);
 assert.equal((await sql('SELECT * FROM history')).length,2);
 assert.equal((await sql('SELECT * FROM customer_profiles')).length,1);
 assert.equal((await sql('SELECT * FROM notices')).length,0);
});
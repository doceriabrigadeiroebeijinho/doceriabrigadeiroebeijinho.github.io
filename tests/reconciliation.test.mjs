import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {reviewAction} from '../central/reconciliation.mjs';

function setup(t){
 const db=new DatabaseSync(':memory:'); t.after(()=>db.close());
 const sql=async(q,...p)=>db.prepare(q).all(...p);
 const snapshot=JSON.stringify({originalCode:'BB-1',total:1111,deposit:667,balance:445,status:'concluído'});
 db.exec('CREATE TABLE clickup_migration_stage(id TEXT PRIMARY KEY,fingerprint TEXT,snapshot TEXT)');
 db.prepare('INSERT INTO clickup_migration_stage VALUES (?,?,?)').run('one','f',snapshot);
 const act=(input={},role='admin')=>reviewAction(sql,{uid:'test',role},{action:'conferenciaListar',...input});
 return {act,sql,snapshot};
}
const req={id:'one',fingerprint:'f',revision:0,action:'conferenciaSalvar',checked:true,paid:667,channel:'Pix',evidence:'Conferência de teste'};
test('ClickUp: status concluído e parcelas previstas não conferem o recebimento',async t=>{
 const {act,sql,snapshot}=setup(t);
 assert.equal((await act()).rows[0].paid,null);
 assert.deepEqual(await act(req),{revision:1});
 await assert.rejects(act(req),{status:409});
 await act({...req,revision:1,paid:1111});
 assert.equal((await act()).rows[0].paid,1111);
 assert.equal((await sql('SELECT * FROM clickup_payment_reviews')).length,2);
 assert.equal((await sql('SELECT snapshot FROM clickup_migration_stage'))[0].snapshot,snapshot);
 await sql("UPDATE clickup_migration_stage SET fingerprint='changed'");
 assert.equal((await act()).rows[0].paid,null);
 await assert.rejects(act({...req,revision:2}),{status:409});
});
test('Conferência isolada: bloqueia terceiros, valor inválido, duplicidade e confirmação incompleta',async t=>{
 const {act,sql,snapshot}=setup(t);
 for(const role of ['cliente','entregador']){
  await assert.rejects(act({},role),{status:403});
  await assert.rejects(act(req,role),{status:403});
 }
 for(const extra of [{paid:1112},{paid:0},{paid:1.5},{paid:-1},{checked:false},{channel:'x'},{evidence:''},{revision:1}]){
  await assert.rejects(act({...req,...extra}));
 }
 await act({...req,paid:0,channel:'Sem recebimento'});
 assert.equal((await act()).rows[0].paid,0);
 await sql("INSERT INTO clickup_migration_stage VALUES ('two','f2',?)",snapshot);
 assert.equal((await act()).rows[0].copies,2);
 await assert.rejects(act({...req,revision:1}),{status:409});
});

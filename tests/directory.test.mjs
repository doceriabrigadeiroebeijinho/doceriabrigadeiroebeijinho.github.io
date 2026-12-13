import {test} from 'node:test';
import assert from 'node:assert/strict';
import {searchRows,contactGroups} from '../central/clickup-directory.mjs';
const rows=['2026-10-01','2026-12-20','2026-12-15','2026-12-19'].map((at,i)=>({task:{at,id:String(i),originalCode:'BB-000'+i,name:i===0?'Júlia':'Fábio',phone:i===2?'5531900000000':'31900000000',status:i===0?'concluído':i===2?'pendente':'em progresso',missing:i===1?['Valores']:[]}}));
test('Mantém nomes distintos que compartilham um telefone e reúne repetições do mesmo contato',()=>{
 const g=contactGroups(rows);assert.equal(g.length,2);assert.equal(g[0].rows.length,3);
 assert.equal(searchRows(rows,'JULIA').length,1);assert.equal(searchRows(rows,'(31) 90000-0000').length,4);
});
test('Ordena os próximos pedidos antes do histórico, filtra por código e mostra pendências',()=>{
 assert.deepEqual(searchRows(rows).map(r=>r.task.id),['2','3','1','0']);
 assert.equal(searchRows(rows,'bb-0003').length,1);
 assert.equal(searchRows(rows,'','open').length,3);assert.equal(searchRows(rows,'','done').length,1);assert.equal(searchRows(rows,'','review').length,1);
});

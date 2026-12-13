import {test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {digest} from '../central/store.mjs';
import {inspectTask,migrationAction} from '../central/migration.mjs';
import {comandaAction} from '../central/comandas.mjs';
const admin={uid:'a',role:'admin'};
const img=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
const request={action:'comandaCopiar',id:'p',checked:true};
async function setup(t){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());
 const sql=async(q,...p)=>db.prepare(q).all(...p);
 const task={id:'p',list:{id:'123'},name:'BB-123456',attachments:[{id:'id.png',title:'BB-123456-comanda.png',url:'https://attachments.clickup.com/test'}]};
 await migrationAction(sql,admin,{action:'migracaoLote',page:0,offset:0,checked:true},async()=>({tasks:[inspectTask(task)],errors:[],scanned:1}));
 const old=[process.env.CLICKUP_API_TOKEN,process.env.CLICKUP_LIST_ID];process.env.CLICKUP_API_TOKEN='fictional';process.env.CLICKUP_LIST_ID='123';
 t.after(()=>{for(const [i,k] of ['CLICKUP_API_TOKEN','CLICKUP_LIST_ID'].entries())if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i]});
 const fetcher=async(url,opt)=>{
  assert.equal(opt.method,'GET');
  if(new URL(url).hostname==='api.clickup.com')return Response.json(task);
  assert.equal(new URL(url).hostname,'attachments.clickup.com');
  assert.equal(opt.headers,undefined);assert.equal(opt.redirect,'manual');
  return new Response(img);
 };
 return {sql,task,fetcher};
}
test('Comanda privada: exige administração e confirmação, copia uma vez, valida a leitura',async t=>{
 const {sql,fetcher}=await setup(t);
 await assert.rejects(comandaAction(sql,{role:'entregador'},request,fetcher),e=>e.status===403);
 await assert.rejects(comandaAction(sql,admin,{...request,checked:false},fetcher));
 const a=await comandaAction(sql,admin,request,fetcher);
 assert.equal(a.sha,digest(img));assert.equal(a.png,undefined);
 assert.deepEqual(await comandaAction(sql,admin,request,()=>assert.fail()),a);
 const rows=await migrationAction(sql,admin,{action:'migracaoPreparados'});
 assert.equal(rows.rows[0].bytes,img.length);
 const read={action:'comandaLer',id:'p'};
 assert.equal((await comandaAction(sql,admin,read)).png,img.toString('base64'));
 await sql("UPDATE clickup_comandas SET png='aaaa'");
 await assert.rejects(comandaAction(sql,admin,read),e=>e.status===409);
});
test('Sem cópia de tarefa alterada, origem externa, resposta HTML ou conteúdo incompleto',async t=>{
 const {sql,task,fetcher}=await setup(t);
 const run=()=>comandaAction(sql,admin,request,fetcher);
 task.list.id='124';await assert.rejects(run,e=>e.status===409);task.list.id='123';
 task.name='BB-123456 alterado';await assert.rejects(run,e=>e.status===409);task.name='BB-123456';
 task.attachments[0].url='https://example.com/test';await assert.rejects(run,e=>e.status===502);
 task.attachments[0].url='https://attachments.clickup.com/test';
 await assert.rejects(comandaAction(sql,admin,request,async url=>url.includes('api.clickup')?Response.json(task):new Response('html')),e=>e.status===502);
 assert.equal((await sql('SELECT * FROM clickup_comandas')).length,0);
});
test('Somente o CDN do espaço ClickUp correspondente recebe o pedido de arquivo sem credencial',async t=>{
 const {sql,task}=await setup(t);
 task.team_id='123';
 const serve=async(url,opt)=>{
  if(url.includes('api.clickup.com'))return Response.json(task);
  assert.equal(new URL(url).hostname,'t123.p.clickup-attachments.com');
  assert.equal(opt.headers,undefined);
  return new Response(img);
 };
 task.attachments[0].url='https://t987.p.clickup-attachments.com/test';
 await assert.rejects(comandaAction(sql,admin,request,serve),e=>e.status===502);
 task.attachments[0].url='https://t123.p.clickup-attachments.com/test';
 assert.equal((await comandaAction(sql,admin,request,serve)).bytes,img.length);
});
test('Cabeçalho antigo: confere dois resumos independentes sem enviar mensagem ou interpretar pagamento',()=>{
 const text='Pessoa Exemplo BB-123456\nData: 25/10/2030\nHorário: 15:30\nModalidade: Entrega\nEndereço para entrega: Rua Teste\nValor total: R$ 100,00\n';
 const link='https://wa.me/5531900000000?text=';
 const header='**Status inicial:** novo\n**Cliente:** Pessoa Exemplo\n**WhatsApp:**\n## Itens\n- Bolo\n## Valores\n- Total estimado: R$ 100,00\n- Entrada prevista: R$ 60,00\n- Saldo previsto: R$ 40,00';
 const parse=(second)=>inspectTask({id:'abc',name:'BB-123456 — Pessoa Exemplo — 25/10/2030',date_updated:'111',description:link+encodeURIComponent(text+'Pedido')+'\n'+link+encodeURIComponent(second+'Entrada recebida')+'\n'+header});
 const p=parse(text);assert.deepEqual(p.missing,[]);assert.equal(p.paid,null);assert.equal(p.address,'Rua Teste');assert.equal(p.at,'2030-10-25T15:30:00-03:00');
 assert.equal(parse(text.replace('15:30','14:00')).at,null);
});

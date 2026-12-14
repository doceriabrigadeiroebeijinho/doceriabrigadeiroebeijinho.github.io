import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {change,list} from '../central/store.mjs';
const hook=registerHooks({resolve(name,ctx,next){return next(name.startsWith('../app/catalogo/')||name==='../app/natal/deadline'?name+'.ts':name,ctx);}});
const {adminAction,adminOverview}=await import('../central/admin.mjs');
hook.deregister();
const admin={uid:'a',role:'admin'},client={uid:'c',role:'cliente'},driver={uid:'d',role:'entregador'};
const now=Date.parse('2035-01-10T08:00:00-03:00');
function db(t){
 const conn=new DatabaseSync(':memory:');t.after(()=>conn.close());
 conn.exec(readFileSync(new URL('../central/schema.sql',import.meta.url),'utf8'));
 conn.exec("INSERT INTO people(uid,email,role) VALUES ('a','a@example.test','admin'),('c','c@example.test','cliente'),('d','d@example.test','entregador')");
 return async (q,...p)=>conn.prepare(q).all(...p);
}
async function customer(sql,extra={}){return (await adminAction(sql,admin,{action:'clienteSalvar',name:'Cliente fictício',phone:'31900000000',...extra})).id;}
function order(id,extra={}){return {action:'pedidoCriar',requestId:'f0000000-0000-4000-8000-000000000001',customerId:id,eventDate:'2035-01-15',eventTime:'15:00',service:'Retirada',items:[{name:'Bolo',quantity:2,unitCents:5000,variant:'Branco'}],paymentMethod:'Pix',discountCents:300,deliveryCents:0,reason:'Teste',...extra};}
const payment=(code,version,amountCents,extra={})=>({action:'registrarPagamento',code,version,amountCents,method:'Pix',checked:true,...extra});
test('cadastro e edição de cliente, duplicidade, telefone normalizado e acesso por perfil',async t=>{
 const sql=db(t);
 for(const who of [client,driver]){await assert.rejects(adminOverview(sql,who),e=>e.status===403);await assert.rejects(adminAction(sql,who,{action:'clienteSalvar'}),e=>e.status===403);}
 const id=await customer(sql);
 await assert.rejects(customer(sql,{phone:'+55 (31) 90000-0000'}),e=>e.status===409);
 await assert.rejects(customer(sql,{phone:'abc'}));
 await adminAction(sql,admin,{action:'clienteSalvar',id,version:0,name:'Cliente fictício',phone:'31900000000',email:'exemplo@example.test',address:'Rua fictícia'});
 await assert.rejects(adminAction(sql,admin,{action:'clienteSalvar',id,version:0,name:'Cliente fictício',phone:'31900000000'}),e=>e.status===409);
 const [c]=(await adminOverview(sql,admin)).customers;
 assert.equal(c.phone,'5531900000000');assert.equal(c.version,1);assert.equal(c.address,'Rua fictícia');
});
test('pedido manual: cálculo no servidor, 60%, idempotência, isolamento e validação',async t=>{
 const sql=db(t),id=await customer(sql),b=order(id);
 const a=await adminAction(sql,admin,b,now);
 assert.equal((await adminAction(sql,admin,b,now)).code,a.code);
 for(const patch of [{items:[]},{deliveryCents:200},{discountCents:20000},{eventDate:'2035-02-30'},{items:[{name:'Bolo',quantity:1,unitCents:-1}]}])await assert.rejects(adminAction(sql,admin,order(id,patch),now));
 await assert.rejects(adminAction(sql,admin,order(id,{items:[{name:'Outro',quantity:1,unitCents:9000}]}),now),e=>e.status===409);
 const [row]=(await list(sql,admin)).orders;
 assert.equal(row.total,9700);assert.equal(row.deposit,5820);assert.equal(row.stage,'analise');assert.equal(row.uid,null);assert.equal((await list(sql,client)).orders.length,0);
 assert.equal((await adminOverview(sql,admin)).totals.balance,9700);
});
test('edição preserva histórico, exige versão e refaz revisão',async t=>{
 const sql=db(t),id=await customer(sql),b=order(id);
 const {code}=await adminAction(sql,admin,b,now);
 await change(sql,admin,{code,version:0,action:'aprovar',checked:true});
 const edit={...b,action:'pedidoEditar',code,version:1,items:[{name:'Bolo',quantity:1,unitCents:9000}]};
 await adminAction(sql,admin,edit,now);
 await assert.rejects(adminAction(sql,admin,edit,now),e=>e.status===409);
 const [row]=(await list(sql,admin)).orders;
 assert.equal(row.stage,'analise');assert.equal(row.total,8700);assert.equal(row.version,2);
 const [revision]=await sql('SELECT * FROM order_revisions');
 assert.equal(JSON.parse(revision.snapshot).total,9700);
 assert.equal((await sql('SELECT * FROM history')).length,3);
});
test('pagamentos parciais, sinal e quitação; não permite exceder saldo ou cancelar pedido pago',async t=>{
 const sql=db(t),id=await customer(sql),{code}=await adminAction(sql,admin,order(id),now);
 await assert.rejects(adminAction(sql,admin,payment(code,0,100),now),e=>e.status===409);
 await change(sql,admin,{code,version:0,action:'aprovar',checked:true});
 const p=await adminAction(sql,admin,payment(code,1,2000),now);
 assert.equal(p.stage,'entrada');
 await assert.rejects(change(sql,admin,{code,version:2,action:'cancelar',note:'teste'}));
 await assert.rejects(adminAction(sql,admin,payment(code,1,2000),now),e=>e.status===409);
 await assert.rejects(adminAction(sql,admin,payment(code,2,10000),now));
 await assert.rejects(adminAction(sql,admin,payment(code,2,1000,{checked:false}),now));
 assert.equal((await adminAction(sql,admin,payment(code,2,3820),now)).stage,'confirmado');
 await adminAction(sql,admin,payment(code,3,3880,{method:'Cartão'}),now);
 const {totals,ledger}=await adminOverview(sql,admin);
 assert.equal(totals.balance,0);assert.equal(totals.received,9700);
 assert.equal(ledger.reduce((s,l)=>s+l.delta,0),9700);
 assert.equal((await sql('SELECT * FROM notices')).length,0);
});
test('pedido confirmado exige conferência e não pode reduzir total abaixo do recebido ou elevar sinal acima dele',async t=>{
 const sql=db(t),id=await customer(sql),b=order(id),{code}=await adminAction(sql,admin,b,now);
 await change(sql,admin,{code,version:0,action:'aprovar',checked:true});
 await adminAction(sql,admin,payment(code,1,5820),now);
 const edit={...b,action:'pedidoEditar',code,version:2};
 await assert.rejects(adminAction(sql,admin,edit,now));
 for(const price of [2000,10000])await assert.rejects(adminAction(sql,admin,{...edit,checked:true,items:[{name:'Bolo',quantity:2,unitCents:price}]},now),e=>e.status===409);
 await adminAction(sql,admin,{...edit,checked:true,items:[{name:'Bolo',quantity:2,unitCents:4800}]},now);
 const [row]=(await list(sql,admin)).orders;assert.equal(row.paid,5820);assert.equal(row.stage,'confirmado');
});

test('ativação de entregador exige administrador e confirmação; bloqueia conta de cliente e remoção com entrega pendente',async t=>{
 const sql=db(t);
 await sql("INSERT INTO people(uid,email,role) VALUES('new','new@example.test','cliente')");
 const activate={action:'entregadorAcesso',uid:'new',operation:'ativar',checked:true};
 await assert.rejects(adminAction(sql,client,activate),e=>e.status===403);
 await assert.rejects(adminAction(sql,admin,{...activate,checked:false}));
 await assert.rejects(adminAction(sql,admin,{...activate,uid:'a'}),e=>e.status===409);
 assert.equal((await adminAction(sql,admin,activate)).role,'entregador');
 assert.ok((await list(sql,admin)).drivers.some(d=>d.uid==='new'));
 const id=await customer(sql),{code}=await adminAction(sql,admin,order(id,{service:'Entrega',address:'Rua Teste',deliveryCents:1000}),now);
 await change(sql,admin,{code,version:0,action:'aprovar',checked:true});
 await adminAction(sql,admin,payment(code,1,6420),now);
 await change(sql,admin,{code,version:2,action:'atribuir',driver:'new'});
 const remove={...activate,operation:'desativar'};
 await assert.rejects(adminAction(sql,admin,remove),e=>e.status===409);
 await change(sql,admin,{code,version:3,action:'atribuir',driver:'d'});
 assert.equal((await adminAction(sql,admin,remove)).role,'cliente');
 assert.ok(!(await list(sql,admin)).drivers.some(d=>d.uid==='new'));
 await sql('UPDATE orders SET uid=?,version=version+1 WHERE code=?','c',code);
 await assert.rejects(adminAction(sql,admin,{...activate,uid:'c'}),e=>e.status===409);
});
test('data relatada em dezembro de 2026 é futura e sábado válido no fuso de Brasília',async t=>{
 const sql=db(t),id=await customer(sql),clock=Date.parse('2026-12-12T20:44:00-03:00');
 const {code}=await adminAction(sql,admin,order(id,{eventDate:'2026-12-19',eventTime:'10:00'}),clock);
 assert.equal((await sql('SELECT event_at FROM orders WHERE code=?',code))[0].event_at,'2026-12-19T10:00:00-03:00');
 await assert.rejects(adminAction(sql,admin,order(id,{eventDate:'2026-12-11',eventTime:'10:00'}),clock),/11\/12\/2026.*Data e hora do servidor/);
});

test('entregador único: senha protegida, login por telefone, isolamento, atribuição automática e revogação',async t=>{
 const {auth,current}=await import('../central/auth.mjs');
 const sql=db(t),input={action:'entregadorConfigurar',name:'Entregador fictício',phone:'31900000000',password:'038572',checked:true};
 await assert.rejects(adminAction(sql,client,input),e=>e.status===403);
 await assert.rejects(adminAction(sql,admin,{...input,password:'123'}));
 assert.equal((await adminOverview(sql,admin)).courier,null);
 const {uid}=await adminAction(sql,admin,input);
 const [secret]=await sql('SELECT * FROM courier_access');
 assert.notEqual(secret.password_hash,input.password);assert.equal(secret.password_hash.length,128);
 assert.equal((await adminOverview(sql,admin)).courier.phone,'5531900000000');
 assert.equal('password_hash' in (await adminOverview(sql,admin)).courier,false);
 await assert.rejects(auth({action:'entrarEntregador',phone:input.phone,password:'739201'},sql),e=>e.status===401);
 const login={action:'entrarEntregador',phone:input.phone,password:input.password};
 const {cookie}=await auth(login,sql);
 const req=new Request('https://shop.example',{headers:{cookie}});
 const who=await current(req,sql);assert.equal(who.role,'entregador');assert.equal(who.uid,uid);
 await assert.rejects(adminOverview(sql,who),e=>e.status===403);
 const id=await customer(sql),{code}=await adminAction(sql,admin,order(id,{service:'Entrega',address:'Rua Teste',deliveryCents:1000}),now);
 await change(sql,admin,{code,version:0,action:'aprovar',checked:true});
 await adminAction(sql,admin,payment(code,1,6420),now);
 await change(sql,admin,{code,version:2,action:'pronto'});
 const [delivery]=(await list(sql,who)).orders;
 assert.equal(delivery.code,code);assert.equal(delivery.balance_due,4280);assert.equal('details' in delivery,false);
 await assert.rejects(adminAction(sql,admin,{...input,name:'Outra pessoa'}),e=>e.status===409);
 await auth({action:'sairConta'},sql,req);
 await assert.rejects(current(req,sql),e=>e.status===401);
 const next=await auth(login,sql);
 const req2=new Request('https://shop.example',{headers:{cookie:next.cookie}});
 await adminAction(sql,admin,{...input,password:'604813'});
 await assert.rejects(current(req2,sql),e=>e.status===401);
 await assert.rejects(auth(login,sql),e=>e.status===401);
});

test('PIN de seis números: validação estrita, cinco tentativas e recuperação após expiração',async t=>{
 const {auth}=await import('../central/auth.mjs');
 const sql=db(t),input={action:'entregadorConfigurar',name:'Entregador fictício',phone:'31900000000',password:'073526',checked:true};
 for(const password of ['12345','1234567','abcdef','12345a',' 123456',123456])await assert.rejects(adminAction(sql,admin,{...input,password}));
 await adminAction(sql,admin,input);
 const login={action:'entrarEntregador',phone:input.phone,password:input.password};
 for(let i=0;i<5;i++)await assert.rejects(auth({...login,password:'999999'},sql),e=>e.status===401);
 await assert.rejects(auth(login,sql),e=>e.status===429);
 await sql('UPDATE attempts SET expires=unixepoch()-1');
 assert.match((await auth(login,sql)).cookie,/HttpOnly; Secure; SameSite=Lax/);
 assert.equal((await sql('SELECT COUNT(*) AS n FROM attempts'))[0].n,0);
});

test('agenda por dia, semana e mês: limites, isolamento e filtro de produção',async t=>{
 const {period,production,todayBH,movePeriod}=await import('../central/planner.mjs');
 assert.deepEqual(period('2026-12-12','week'),{start:'2026-12-07',end:'2026-12-14'});
 assert.deepEqual(period('2026-12-12','month'),{start:'2026-12-01',end:'2027-01-01'});
 assert.equal(movePeriod('2026-12-31','month',1),'2027-01-01');
 assert.equal(todayBH(new Date('2026-12-13T01:00:00Z')),'2026-12-12');
 assert.throws(()=>period('2026-02-30','day'));
 const sql=db(t),id=await customer(sql),{code}=await adminAction(sql,admin,order(id),now);
 const b={action:'agendaConsultar',date:'2035-01-15',view:'day'};
 await assert.rejects(adminAction(sql,client,b),e=>e.status===403);
 await assert.rejects(adminAction(sql,driver,b),e=>e.status===403);
 await assert.rejects(adminAction(sql,admin,{...b,view:'year'}));
 assert.equal((await adminAction(sql,admin,{...b,date:'2035-01-16'})).orders.length,0);
 let result=await adminAction(sql,admin,b);
 assert.equal(result.orders.length,1);assert.equal(result.truncated,false);
 assert.equal('phone' in result.orders[0],false);assert.equal('address' in result.orders[0],false);
 assert.equal(production(result.orders).pending.length,0);
 await change(sql,admin,{code,version:0,action:'aprovar',checked:true});
 await adminAction(sql,admin,payment(code,1,5820),now);
 result=await adminAction(sql,admin,b);
 const p=production(result.orders);assert.equal(p.pending.length,1);assert.deepEqual(p.groups,[{name:'Bolo',variant:'Branco',quantity:2}]);
 assert.equal(production([...result.orders,...result.orders]).groups[0].quantity,4);
 assert.equal(production([{...result.orders[0],source:'clickup'}]).review.length,1);
 await change(sql,admin,{code,version:2,action:'pronto'});
 assert.equal(production((await adminAction(sql,admin,b)).orders).pending.length,0);
});

test('entrada automática simulada: cliente vinculado, preço de catálogo, anexos separados e nenhum pagamento ou envio',async t=>{
 const sql=db(t),b={action:'simularEntrada',channel:'whatsapp',date:'2035-01-15',requestId:'a0000000-0000-4000-8000-000000000001'};
 await assert.rejects(adminAction(sql,client,b,now),e=>e.status===403);
 await assert.rejects(adminAction(sql,admin,{...b,date:'2035-01-09'},now));
 const {code}=await adminAction(sql,admin,b,now);
 assert.equal((await adminAction(sql,admin,b,now)).code,code);
 const {customers}=await adminOverview(sql,admin);assert.equal(customers.length,1);assert.equal(customers[0].order_count,1);
 const [row]=(await list(sql,admin)).orders;
 assert.equal(row.source,'whatsapp-simulacao');assert.equal(row.uid,null);assert.equal(row.stage,'analise');assert.equal(row.paid,0);
 assert.equal(row.total,15995);assert.equal(row.deposit,9597);
 const details=JSON.parse(row.details);assert.equal(details.customerId,customers[0].id);assert.equal(details.incomingAttachments.length,2);
 assert.equal((await list(sql,client)).orders.length,0);assert.equal((await list(sql,driver)).orders.length,0);
 const {attachmentLabels}=await import('../central/intake-display.mjs');assert.equal(attachmentLabels(row.details,true).length,1);assert.equal(attachmentLabels(row.details).length,2);
 assert.equal((await sql('SELECT * FROM notices')).length,0);assert.equal((await sql('SELECT * FROM wa_events')).length,0);
 const site=await adminAction(sql,admin,{...b,channel:'site',requestId:'a0000000-0000-4000-8000-000000000002'},now);
 assert.notEqual(site.code,code);assert.equal((await adminOverview(sql,admin)).customers[0].order_count,2);
});

test('conversa simulada coleta itens, calcula preço, responde dúvidas e só grava após confirmação',async t=>{
 const sql=db(t),base={action:'conversaSimular',requestId:'b0000000-0000-4000-8000-000000000001'};
 const msgs=['Docinhos','Brigadeiro','100','Branca','Não','Cliente Teste','15/01/2035','15:00','Retirada','Pix','Sem observações'];
 await assert.rejects(adminAction(sql,client,{...base,messages:[]},now),e=>e.status===403);
 const preview=await adminAction(sql,admin,{...base,messages:['Qual o prazo?',...msgs]},now);
 assert.equal(preview.status,'collecting');assert.match(preview.transcript.at(-1).text,/Sinal de 60%/);assert.equal((await list(sql,admin)).orders.length,0);
 const result=await adminAction(sql,admin,{...base,messages:[...msgs,'Confirmar']},now);
 assert.equal(result.status,'ready');assert.ok(result.code);
 const [o]=(await list(sql,admin)).orders;assert.equal(o.total,15995);assert.equal(o.deposit,9597);assert.equal(o.paid,0);assert.equal(o.stage,'analise');assert.equal(o.uid,null);
 assert.equal((await adminAction(sql,admin,{...base,messages:[...msgs,'Confirmar']},now)).code,result.code);
 assert.equal((await list(sql,admin)).orders.length,1);assert.equal((await sql('SELECT * FROM notices')).length,0);
});
test('conversa encaminha urgência, entrega sem frete e personalização, com pendências separadas',async t=>{
 const sql=db(t),base={action:'conversaSimular',requestId:'b0000000-0000-4000-8000-000000000002'},prefix=['Docinhos','Brigadeiro','25','Branca','Não','Teste'];
 const urgent=await adminAction(sql,admin,{...base,messages:[...prefix,'11/01/2035','10:00','Confirmar']},now);
 assert.equal(urgent.status,'handoff');assert.match(urgent.reason,/72 horas/);
 const delivery=await adminAction(sql,admin,{...base,requestId:'b0000000-0000-4000-8000-000000000003',messages:[...prefix,'15/01/2035','15:00','Entrega','30000-000','10']},now);
 assert.match(delivery.reason,/Frete/);
 const cake=await adminAction(sql,admin,{...base,requestId:'b0000000-0000-4000-8000-000000000004',messages:['Bolo','Bolo P','Branca','Clássico','Brigadeiro com Ninho','Outra decoração']},now);
 assert.equal(cake.status,'handoff');
 assert.equal((await list(sql,admin)).orders.length,0);assert.equal((await sql('SELECT * FROM handoffs')).length,0);
 const {handoffs}=await adminAction(sql,admin,{action:'conversaPendencias'},now);assert.equal(handoffs.length,3);
 await adminAction(sql,admin,{action:'conversaResolver',id:urgent.handoff,checked:true},now);
 assert.equal((await adminAction(sql,admin,{action:'conversaPendencias'},now)).handoffs.length,2);
});
test('conversa monta bolo e doces em um orçamento, sem confiar em valores digitados',async t=>{
 const sql=db(t),b={action:'conversaSimular',requestId:'b0000000-0000-4000-8000-000000000005',messages:['Bolo','Bolo P','Branca','Clássico','Brigadeiro com Ninho','Sem adicional','Sim','Docinhos','Brigadeiro','25','Branca','Não','Teste','15/01/2035','15:00','Retirada','Cartão','Sem observações','Confirmar']};
 const result=await adminAction(sql,admin,b,now);assert.equal(result.status,'ready');
 const [o]=(await list(sql,admin)).orders;assert.equal(JSON.parse(o.details).items.length,2);assert.ok(o.total>0);assert.equal(o.paid,0);
});

test('frete compartilhado: ida e volta, arredondamento, raio e falhas',async()=>{
 const {deliveryTariff,fixtureQuote}=await import('../central/shipping.mjs');
 assert.equal(deliveryTariff(7.4).feeCents,1600);assert.equal(deliveryTariff(12).feeCents,2400);
 assert.equal(deliveryTariff(50).feeCents,10000);assert.ok(deliveryTariff(50.01).error);
 for(const x of [NaN,-1,Infinity,null])assert.ok(deliveryTariff(x).error);
 for(const n of ['30','40','50'])assert.ok(fixtureQuote('00000000',n).error);
});
test('atendimento com entrega calcula orçamento integral, mantém frete sem desconto e salva uma vez',async t=>{
 const sql=db(t),base={action:'conversaSimular',requestId:'b1000000-0000-4000-8000-000000000001'};
 const prefix=['Docinhos','Brigadeiro','100','Branca','Não','Teste','15/01/2035','15:00','Entrega','00000-000','10'];
 const q=await adminAction(sql,admin,{...base,messages:prefix},now);
 assert.match(q.transcript.at(-1).text,/16,00/);
 const msgs=[...prefix,'Confirmar endereço','Sem complemento','Pix','Sem observações'];
 const r=await adminAction(sql,admin,{...base,messages:msgs},now);
 assert.match(r.transcript.at(-1).text,/175,95/);assert.match(r.transcript.at(-1).text,/105,57/);
 assert.equal((await list(sql,admin)).orders.length,0);
 const done=await adminAction(sql,admin,{...base,messages:[...msgs,'Confirmar']},now);
 assert.equal(done.status,'ready');
 const [o]=(await list(sql,admin)).orders;assert.equal(o.service,'Entrega');assert.equal(o.total,17595);assert.equal(o.deposit,10557);assert.equal(o.paid,0);assert.equal(o.stage,'analise');assert.match(o.address,/Rua fictícia/);
 assert.equal(JSON.parse(o.details).summary.deliveryCents,1600);
 assert.equal((await adminAction(sql,admin,{...base,messages:[...msgs,'Confirmar']},now)).code,done.code);
 assert.equal((await list(sql,admin)).orders.length,1);
});
test('cotação pública exige autorização, usa provedor no servidor, cache e expiração segura',async t=>{
 const sql=db(t),base={action:'conversaSimular',requestId:'b1000000-0000-4000-8000-000000000002',shippingMode:'public'};
 const prefix=['Docinhos','Brigadeiro','100','Branca','Não','Teste','15/01/2035','15:00','Entrega','30000-000','10'];
 let calls=0;const provider=async()=>{calls++;return {oneWayKm:5.2,feeCents:1200,address:'Estabelecimento público fictício, 10'}};
 await assert.rejects(adminAction(sql,admin,{...base,messages:prefix},now,provider));assert.equal(calls,0);
 const b={...base,publicAddressConfirmed:true,messages:prefix};
 const q=await adminAction(sql,admin,b,now,provider);assert.match(q.transcript.at(-1).text,/12,00/);
 await adminAction(sql,admin,{...b,messages:[...prefix,'Confirmar endereço']},now,provider);assert.equal(calls,1);
 const expired=await adminAction(sql,admin,{...b,messages:[...prefix,'Confirmar endereço','Sem complemento','Pix','Sem observações','Confirmar']},now+901000,provider);
 assert.equal(expired.status,'handoff');assert.match(expired.reason,/expirado/);assert.equal((await list(sql,admin)).orders.length,0);
});

test('inventário ClickUp: leitura, campos previstos, sem URLs privadas, autorização e cópia isolada',async t=>{
 const {inspectTask,migrationAction}=await import('../central/migration.mjs');
 const sql=db(t),task={id:'test-task',name:'Pedido fictício',status:{status:'confirmado'},date_updated:'123',description:'# Encomenda BB-TESTE\n**Status inicial:** orçamento\n**Cliente:** Teste\n**WhatsApp:** 31900000000\n**Data solicitada:** 15/01/2035 às 15:00\n**Atendimento:** Entrega\n**Endereço:** Rua fictícia 10\n\n## Itens\n- 25 × Brigadeiro — R$ 50,00\n\n## Valores\n- Valor total (inclui a entrega, quando aplicável): R$ 50,00\n- Entrada prevista (60%): R$ 30,00\n- Saldo previsto (40%): R$ 20,00\n\n## Personalização\n- Foto https://example.test/private',attachments:[{id:'att',title:'foto',url:'https://example.test/secret'}]};
 const parsed=inspectTask(task);
 assert.equal(parsed.total,5000);assert.equal(parsed.deposit,3000);assert.equal(parsed.balance,2000);assert.equal(parsed.paid,null);assert.deepEqual(parsed.missing,[]);assert.equal(parsed.attachments.length,1);assert.doesNotMatch(JSON.stringify(parsed),/https:\/\//);
 const reader=async i=>i.kind==='page'?{tasks:[parsed],hasMore:false}:parsed;
 await assert.rejects(migrationAction(sql,client,{action:'migracaoListar',page:0},reader),e=>e.status===403);
 const inv=await migrationAction(sql,admin,{action:'migracaoListar',page:0},reader);assert.equal(inv.stagedCount,0);
 const d=await migrationAction(sql,admin,{action:'migracaoDetalhe',id:task.id,page:0},reader);
 const b={action:'migracaoPreparar',id:task.id,page:0,fingerprint:d.fingerprint,checked:true};
 await assert.rejects(migrationAction(sql,admin,{...b,checked:false},reader));
 assert.equal((await migrationAction(sql,admin,b,reader)).status,'preparado');
 assert.equal((await migrationAction(sql,admin,b,reader)).status,'duplicado');
 assert.equal((await migrationAction(sql,admin,{action:'migracaoPreparados'},reader)).rows.length,1);
 assert.equal((await list(sql,admin)).orders.length,0);assert.equal((await adminOverview(sql,admin)).totals.total,0);assert.equal((await list(sql,driver)).orders.length,0);
 await assert.rejects(migrationAction(sql,admin,b,async()=>({...parsed,status:'alterado'})),e=>e.status===409);
});
test('ClickUp consulta somente GET, lista autorizada e sem envio de credenciais a outros hosts',async t=>{
 const {readClickup}=await import('../central/migration.mjs');
 const old=[process.env.CLICKUP_API_TOKEN,process.env.CLICKUP_LIST_ID];process.env.CLICKUP_API_TOKEN='test-token';process.env.CLICKUP_LIST_ID='123';
 t.after(()=>{for(const [i,k] of ['CLICKUP_API_TOKEN','CLICKUP_LIST_ID'].entries())if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i]});
 const calls=[],fetcher=async(url,init)=>{calls.push(url);assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.headers.Authorization,'test-token');assert.equal(new URL(url).origin,'https://api.clickup.com');return Response.json(url.includes('/list/')?{tasks:[{id:'abc'}],last_page:true}:{id:'abc',attachments:[]})};
 const p=await readClickup({kind:'page',page:0,archived:true},fetcher);assert.equal(p.hasMore,false);assert.match(calls[0],/include_closed=true/);assert.match(calls[0],/archived=true/);
 await assert.rejects(readClickup({kind:'detail',page:0,id:'outside'},fetcher),e=>e.status===404);
 const d=await readClickup({kind:'detail',page:0,id:'abc'},fetcher);assert.deepEqual(d.attachments,[]);
});

test('migração em lote: cópias isoladas, deduplicação, divergência e resumo de pendências',async t=>{
 const {inspectTask,migrationAction}=await import('../central/migration.mjs');
 const sql=db(t);
 const a=inspectTask({id:'one',name:'Teste',status:{status:'pendente'},attachments:[{id:'a',title:'foto'}]});
 const b=inspectTask({id:'two',name:'Teste 2',status:{status:'concluido'}});
 const request={action:'migracaoLote',page:0,offset:0,checked:true};
 const reader=async()=>({tasks:[a,b],errors:[],scanned:2,signature:'test',nextOffset:null,hasMore:false});
 await assert.rejects(migrationAction(sql,client,request,reader),e=>e.status===403);
 await assert.rejects(migrationAction(sql,admin,{...request,checked:false},reader));
 let r=await migrationAction(sql,admin,request,reader);assert.equal(r.counts.preparado,2);
 r=await migrationAction(sql,admin,request,reader);assert.equal(r.counts.duplicado,2);
 r=await migrationAction(sql,admin,request,async()=>({tasks:[{...a,status:'alterado'}],errors:[{id:'three',reason:'falha'}],scanned:2,nextOffset:null,hasMore:false}));assert.equal(r.counts.divergente,1);assert.equal(r.errors.length,1);
 const s=await migrationAction(sql,admin,{action:'migracaoResumo'},reader);
 assert.equal(s.total,2);assert.equal(s.missing,2);assert.equal(s.attachments,1);assert.equal(s.unknownAttachments,1);assert.equal(s.duplicateCodes,0);
 assert.equal((await list(sql,admin)).orders.length,0);assert.equal((await adminOverview(sql,admin)).totals.received,0);
});
test('lote consulta detalhes apenas da lista, limita cinco, protege paginação e reporta falha',async t=>{
 const {readClickup}=await import('../central/migration.mjs');
 const old=[process.env.CLICKUP_API_TOKEN,process.env.CLICKUP_LIST_ID];process.env.CLICKUP_API_TOKEN='test-token';process.env.CLICKUP_LIST_ID='123';
 t.after(()=>{for(const [i,k] of ['CLICKUP_API_TOKEN','CLICKUP_LIST_ID'].entries())if(old[i]===undefined)delete process.env[k];else process.env[k]=old[i]});
 let ids=['a','b','c','d','e','f'],calls=[];
 const fetcher=async(url,init)=>{calls.push(url);assert.equal(init.method,'GET');if(url.includes('/list/'))return Response.json({tasks:ids.map(id=>({id})),last_page:true});const id=url.split('/task/')[1].split('?')[0];return id==='b'?new Response(null,{status:503}):Response.json({id,attachments:[]})};
 const r=await readClickup({kind:'batch',page:0,offset:0},fetcher);assert.equal(r.scanned,5);assert.equal(r.tasks.length,4);assert.equal(r.errors[0].id,'b');assert.equal(r.nextOffset,5);assert.equal(calls.length,6);
 const end=await readClickup({kind:'batch',page:0,offset:5,signature:r.signature},fetcher);assert.equal(end.tasks[0].id,'f');assert.equal(end.nextOffset,null);
 ids=['a','c','b','d','e','f'];await assert.rejects(readClickup({kind:'batch',page:0,offset:5,signature:r.signature},fetcher),e=>e.status===409);
});

test('prévia Google Agenda: só pedidos confirmados, evento estável, alteração e histórico',async t=>{
 const sql=db(t),id=await customer(sql),b=order(id),{code}=await adminAction(sql,admin,b,now);
 const req={action:'calendarioSimular',date:b.eventDate,view:'day'};
 await assert.rejects(adminAction(sql,driver,req,now),e=>e.status===403);
 assert.equal((await adminAction(sql,admin,req,now)).events.length,0);
 await change(sql,admin,{code,version:0,action:'aprovar',checked:true});
 assert.equal((await adminAction(sql,admin,req,now)).events.length,0);
 await adminAction(sql,admin,payment(code,1,5820),now);
 const initial=(await adminAction(sql,admin,req,now)).events;
 assert.equal(initial.length,1);assert.equal(initial[0].start.dateTime,'2035-01-15T18:00:00.000Z');
 assert.match(initial[0].description,/2 × Bolo/);
 assert.doesNotMatch(JSON.stringify(initial),/31900000000|5820/);
 const {calendarOperations}=await import('../central/calendar-sync.mjs');
 assert.equal(calendarOperations(initial,[])[0].kind,'create');
 assert.deepEqual(calendarOperations(initial,initial),[]);
 await adminAction(sql,admin,{...b,action:'pedidoEditar',code,version:2,eventTime:'16:00',checked:true},now);
 const edited=(await adminAction(sql,admin,req,now)).events;
 assert.equal(edited[0].id,initial[0].id);assert.equal(calendarOperations(edited,initial)[0].kind,'update');
 assert.equal(calendarOperations([],edited)[0].kind,'delete');
 await adminAction(sql,admin,payment(code,3,3880),now);
 assert.deepEqual(calendarOperations((await adminAction(sql,admin,req,now)).events,edited),[]);
});
test('bloqueio de agenda fictício impede checkout sobreposto e não altera pedidos existentes',async t=>{
 const sql=db(t),{isCalendarBlocked}=await import('../central/calendar-sync.mjs');
 const block={action:'calendarioBloquear',date:'2035-01-15',start:'15:00',end:'16:00',checked:true};
 await assert.rejects(adminAction(sql,admin,{...block,checked:false},now));
 const {id}=await adminAction(sql,admin,block,now);
 assert.equal(await isCalendarBlocked(sql,'2035-01-15T14:30:00-03:00'),false);
 assert.equal(await isCalendarBlocked(sql,'2035-01-15T15:30:00-03:00'),true);
 assert.equal(await isCalendarBlocked(sql,'2035-01-15T16:00:00-03:00'),false);
 const r=await adminAction(sql,admin,{action:'calendarioSimular',date:block.date,view:'day'},now);assert.equal(r.blocks.length,1);
 await adminAction(sql,admin,{action:'calendarioDesbloquear',id,checked:true},now);
 assert.equal(await isCalendarBlocked(sql,'2035-01-15T15:00:00-03:00'),false);
});

test('sincronização externa isolada: pedido fictício confirmado, falha, repetição e atualização de horário',async t=>{
 const {calendarAction}=await import('../central/calendar-sync.mjs');
 const sql=db(t),{code}=await adminAction(sql,admin,{action:'simularEntrada',channel:'site',requestId:'d1000000-0000-4000-8000-000000000001',date:'2035-01-15'},now);
 const b={action:'calendarioSincronizar',code,checked:true};let calls=0;
 const provider=async op=>{calls++;assert.equal(op.kind,'upsert');assert.match(op.event.summary,/^\[TESTE\]/);assert.doesNotMatch(JSON.stringify(op),/31900000000|Cliente fictício/);if(calls===1)throw Error('Falha');return {ok:true,eventId:op.id}};
 await assert.rejects(calendarAction(sql,admin,b,provider,true));
 await change(sql,admin,{code,version:0,action:'aprovar',checked:true});
 await change(sql,admin,{code,version:1,action:'entrada',checked:true,paid:9597});
 await assert.rejects(calendarAction(sql,admin,b,provider,false));
 await assert.rejects(calendarAction(sql,driver,b,provider,true),e=>e.status===403);
 assert.equal(calls,0);
 assert.equal((await calendarAction(sql,admin,b,provider,true)).status,'error');
 assert.equal((await calendarAction(sql,admin,b,provider,true)).status,'synced');
 assert.equal((await calendarAction(sql,admin,b,provider,true)).status,'unchanged');
 assert.equal(calls,2);
 await sql("UPDATE orders SET event_at=?,version=version+1 WHERE code=?",'2035-01-15T16:00:00-03:00',code);
 assert.equal((await calendarAction(sql,admin,b,provider,true)).status,'synced');assert.equal(calls,3);
 const [r]=await sql('SELECT state,attempts FROM calendar_test_sync');assert.equal(r.state,'synced');assert.equal(r.attempts,3);
});

test('confirmação e pagamento disparam agenda automaticamente sem duplicar nem desfazer pedido em falha',async t=>{
 const {autoCalendarAfterMutation}=await import('../central/calendar-sync.mjs');
 const sql=db(t),{code}=await adminAction(sql,admin,{action:'simularEntrada',channel:'site',requestId:'d2000000-0000-4000-8000-000000000001',date:'2035-01-15'},now);
 const input={action:'registrarPagamento',code};let calls=0;
 const provider=async op=>{calls++;if(calls===1)throw Error('indisponível');return {ok:true,eventId:op.id}};
 assert.deepEqual(await autoCalendarAfterMutation(sql,admin,input,provider,true),{});
 await change(sql,admin,{code,version:0,action:'aprovar',checked:true});
 await adminAction(sql,admin,payment(code,1,2000),now);
 assert.deepEqual(await autoCalendarAfterMutation(sql,admin,input,provider,true),{});
 await adminAction(sql,admin,payment(code,2,7597),now);
 assert.equal((await autoCalendarAfterMutation(sql,admin,input,provider,true)).calendarStatus,'error');
 const [order]=await sql('SELECT stage,paid FROM orders WHERE code=?',code);
 assert.equal(order.stage,'confirmado');assert.equal(order.paid,9597);
 assert.equal((await autoCalendarAfterMutation(sql,admin,input,provider,true)).calendarStatus,'synced');
 assert.equal((await autoCalendarAfterMutation(sql,admin,input,provider,true)).calendarStatus,'unchanged');
 assert.equal(calls,2);
 assert.deepEqual(await autoCalendarAfterMutation(sql,driver,input,provider,true),{});
 assert.deepEqual(await autoCalendarAfterMutation(sql,admin,{...input,code:'M-123'},provider,true),{});
 assert.equal(calls,2);
});


test('ClickUp: descrição literal e escapada, total antigo, anexos com ponto, sem presumir recebimento',async t=>{
 const {inspectTask,migrationAction}=await import('../central/migration.mjs');
 const {digest}=await import('../central/store.mjs');
 const sql=db(t);
 const description='# Encomenda BB-456789\n**Status inicial:** orçamento\n**Cliente:** Pessoa Teste\n**WhatsApp:** 31900000000\n**Data solicitada:** 15/01/2035 às 15:00\n**Atendimento:** Entrega\n**Endereço:** Rua de teste\n## Itens\n- 1 × Bolo\n## Valores\n- Total estimado: R$ 100,00\n- Entrada prevista (60%): R$ 60,00\n- Saldo previsto (40%): R$ 40,00\n## Personalização\n- Cor: azul';
 const markdown_description=description.replace(/#+|[*-]/g,c=>'\\'+c);
 const task={id:'sample',date_updated:'123',markdown_description,attachments:[{id:'abc.jpg',title:'foto.jpg',url:'https://example.test/private'}]};
 const p=inspectTask(task);
 assert.deepEqual(p.missing,[]);assert.equal(p.originalCode,'BB-456789');assert.equal(p.total,10000);assert.equal(p.deposit,6000);assert.equal(p.balance,4000);assert.equal(p.paid,null);assert.equal(p.items,'- 1 × Bolo');assert.equal(p.attachments.length,1);assert.doesNotMatch(JSON.stringify(p),/https:/);
 assert.deepEqual(inspectTask({...task,description}),p);
 const old={...p,originalCode:null,name:'',phone:'',at:null,service:'',address:'',items:markdown_description.split('## Itens\n')[1],personalization:markdown_description.split('## Personalização\n')[1],total:null,deposit:null,balance:null,attachments:[],missing:['Código original','Cliente/telefone','Data/horário','Modalidade/endereço','Valores']};
 const reader=async()=>({tasks:[p],errors:[],scanned:1,nextOffset:null,hasMore:false});
 const run=()=>migrationAction(sql,admin,{action:'migracaoLote',page:0,offset:0,checked:true},reader);
 await run();
 const saved=JSON.stringify(old);
 await sql('UPDATE clickup_migration_stage SET fingerprint=?,snapshot=? WHERE id=?',digest(saved),saved,p.id);
 assert.equal((await run()).counts.preparado,1);
 assert.equal((await run()).counts.duplicado,1);
 assert.equal((await sql('SELECT snapshot FROM clickup_migration_history'))[0].snapshot,saved);
 assert.equal((await sql('SELECT snapshot FROM clickup_migration_stage'))[0].snapshot,JSON.stringify(p));
 assert.equal((await list(sql,admin)).orders.length,0);
});

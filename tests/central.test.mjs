import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {registerHooks} from 'node:module';
import {list,change,takeMessage} from '../central/store.mjs';
import {current,auth,sameSite} from '../central/auth.mjs';
import {stageTask} from '../central/import.mjs';
const hook=registerHooks({resolve(name,ctx,next){
  return next(name.startsWith('../app/catalogo/')||name==='../app/natal/deadline'?name+'.ts':name,ctx);
}});
const {receive,appointment,receiveWebsiteTest}=await import('../central/orders.mjs');
hook.deregister();
const c={uid:'c',role:'cliente'},admin={uid:'a',role:'admin'},driver={uid:'d',role:'entregador'};
function database(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(readFileSync(new URL('../central/schema.sql',import.meta.url),'utf8'));
  db.exec("INSERT INTO people(uid,email,role) VALUES ('c','c@example.test','cliente'),('a','a@example.test','admin'),('d','d@example.test','entregador')");
  return async (sql,...params)=>db.prepare(sql).all(...params);
}
const order={name:'Teste',phone:'31000000000',service:'Entrega',address:'Rua de Exemplo',eventDate:'2035-01-15',eventTime:'15:00',
  items:[{name:'Brigadeiro',type:'sweet',id:'brigadeiro',variant:'Doces Clássicos · Forminha Branca',quantity:100,totalCents:16490}],
  totalCents:17490,paymentMethod:'Cartão · restante: Pix',summary:{deliveryCents:1000,pixDiscountCents:0,couponDiscountCents:0,depositCents:10494}};
const moment=Date.parse('2035-01-15T15:00:00-03:00');
test('72 horas exatas, fuso BH, datas impossíveis e intervalo de domingo',()=>{
  const slot=n=>appointment(order.eventDate,order.eventTime,moment-72*3600000+n);
  assert.equal(slot(0).urgent,false);
  assert.equal(slot(1).urgent,true);
  assert.throws(()=>appointment('2035-02-30','10:00',0));
  assert.throws(()=>appointment('2035-01-14','10:00',0));
  assert.throws(()=>appointment(order.eventDate,'11:45',0));
});
test('checkout repetido, agenda, bloqueio de urgência e titularidade',async t=>{
  const sql=database(t);
  await assert.rejects(receive(sql,c,order,null,moment-3600000),/72 horas/);
  const submit=()=>receive(sql,c,order,{connected:true,busy:[{start:new Date(moment).toISOString(),end:new Date(moment+1000).toISOString()}]},moment-72*3600000);
  assert.equal(await submit(),await submit());
  const {orders}=await list(sql,admin);
  assert.equal(orders.length,1);
  const profiles=await sql('SELECT * FROM customer_profiles');
  assert.equal(profiles.length,1);assert.equal(profiles[0].phone,'5531000000000');
  assert.equal(JSON.parse(orders[0].details).customerId,profiles[0].id);
  assert.match(orders[0].review,/Conflito/);
  assert.equal((await list(sql,{...c,uid:'outro'})).orders.length,0);
  assert.equal((await list(sql,c)).orders.length,1);
  assert.equal((await list(sql,driver)).orders.length,0);
});
test('validação de catálogo, cupom, preço, sinal e quantidade',async t=>{
  const sql=database(t);
  for(const patch of [{totalCents:1},{summary:{...order.summary,couponCode:'INVALIDO'}},{items:[{...order.items[0],quantity:26}]},{items:[{...order.items[0],totalCents:1}]},{summary:{...order.summary,depositCents:1}}])
    await assert.rejects(receive(sql,c,{...order,...patch}));
  const b={...order,service:'Retirada',totalCents:14396,paymentMethod:'Pix',summary:{couponCode:'DOCE10',couponDiscountCents:1649,pixDiscountCents:445,deliveryCents:0,depositCents:8637}};
  await receive(sql,c,b);
  const [row]=(await list(sql,admin)).orders;
  assert.equal(row.address,'');
  assert.match(row.review,/indisponível/);
});
test('composição e adicionais de bolo, preço de tag por unidade',async t=>{
  const sql=database(t);
  const items=[{name:'Bolo P',id:'p',quantity:1,type:'cake',variant:'15 cm · 12 a 15 fatias · recheio Clássico · massa branca · modelo chantilly · Brigadeiro com Ninho · Flores naturais',totalCents:17700},
  {name:'Bem-casado',id:'bem-casado',quantity:12,type:'gift',variant:'Massa branca · recheio Ninho · papel e fita de cetim · tag personalizada (+ R$ 1,00/un.)',totalCents:9480}];
  await receive(sql,c,{...order,items,totalCents:28180,summary:{...order.summary,depositCents:16908}});
});
test('aprovação, crédito conferido, atribuição, acesso mínimo, saída e entrega com avisos únicos',async t=>{
  const sql=database(t);
  const code=await receive(sql,c,order);
  const doIt=(version,action,user=admin,extra={})=>change(sql,user,{code,version,action,checked:true,...extra});
  await assert.rejects(doIt(0,'aprovar',c));
  await assert.rejects(doIt(0,'aprovar',admin,{checked:false}));
  await doIt(0,'aprovar');
  await assert.rejects(doIt(0,'aprovar'));
  await assert.rejects(doIt(1,'entrada',admin,{paid:10493}));
  await doIt(1,'entrada',admin,{paid:10494});
  await doIt(2,'atribuir',admin,{driver:'d'});
  await doIt(3,'pronto');
  const [route]=(await list(sql,driver)).orders;
  assert.equal(route.address,order.address);
  assert.equal(route.balance_due,6996);
  for(const k of ['total','details','paid','uid']) assert.equal(k in route,false);
  await assert.rejects(doIt(4,'sair',{...driver,uid:'x'}));
  await assert.rejects(doIt(4,'sair',driver,{checked:false}));
  await doIt(4,'sair',driver);
  await assert.rejects(doIt(5,'entregar',driver,{checked:false}));
  await doIt(5,'entregar',driver);
  await assert.rejects(doIt(5,'entregar',driver));
  assert.equal((await list(sql,driver)).orders.length,0);
  assert.equal((await sql('SELECT * FROM history')).length,7);
  assert.deepEqual((await sql('SELECT kind FROM notices ORDER BY version')).map(r=>r.kind),['confirmado','atribuicao','pronto','rota','concluido']);
});
test('mensagem repetida e atendimento humano pausam novas respostas',async t=>{
  const sql=database(t);
  assert.equal(await takeMessage(sql,'m','p',''),true);
  assert.equal(await takeMessage(sql,'m','p',''),false);
  assert.equal(await takeMessage(sql,'n','p','urgente'),false);
  assert.equal(await takeMessage(sql,'o','p',''),false);
  await change(sql,admin,{action:'retomar',contact:'p'});
  assert.equal(await takeMessage(sql,'q','p',''),true);
});
test('simulação de importação ClickUp, sem vínculo pelo telefone nem cópia de links privados',async t=>{
  const sql=database(t);
  const task={id:'teste',attachments:[{id:'foto',url:'https://example.test/privado'}],description:`# Encomenda BB-TESTE
**Status inicial:** orçamento
**Cliente:** Teste
**WhatsApp:** 31000000000
**Data solicitada:** 15/01/2035 às 15:00
**Atendimento:** Entrega
**Endereço:** Rua de Exemplo

## Itens
- 100 × Brigadeiro

## Valores
- Valor total (inclui a entrega, quando aplicável): R$ 174,90
- Entrada prevista (60%): R$ 104,94`};
  assert.equal(await stageTask(sql,task),'importado');
  assert.equal(await stageTask(sql,task),'duplicado');
  assert.equal(await stageTask(sql,{...task,description:task.description.replace('174,90','180,00')}),'divergente');
  await assert.rejects(stageTask(sql,{id:'z'}));
  const [row]=(await list(sql,admin)).orders;
  assert.equal(row.uid,null);
  assert.equal(row.paid,0);
  assert.equal(row.total,17490);
  assert.doesNotMatch(row.details,/privado/);
  assert.equal((await list(sql,c)).orders.length,0);
});
test('autenticação simulada, e-mail obrigatório, cookie protegido, papéis e limite de tentativas',async t=>{
  const sql=database(t);
  const old=process.env.FIREBASE_AUTH_API_KEY;
  process.env.FIREBASE_AUTH_API_KEY='fixture';
  t.after(()=>{if(old===undefined)delete process.env.FIREBASE_AUTH_API_KEY;else process.env.FIREBASE_AUTH_API_KEY=old;});
  let verified=false;
  const calls=[];
  t.mock.method(globalThis,'fetch',async(url,init)=>{
    calls.push(JSON.parse(init.body).requestType);
    return Response.json(url.includes(':lookup')?{users:[{email:'a@example.test',localId:'a',emailVerified:verified}]}:{idToken:'session',expiresIn:'3600'});
  });
  const login={action:'entrar',password:'test_only',email:'a@example.test'};
  assert.equal((await auth(login,sql)).cookie,undefined);
  assert.ok(calls.includes('VERIFY_EMAIL'));
  await auth({...login,action:'recuperar'},sql);
  assert.ok(calls.includes('PASSWORD_RESET'));
  verified=true;
  const {cookie}=await auth(login,sql);
  assert.match(cookie,/HttpOnly; Secure; SameSite=Lax/);
  const req=new Request('https://shop.example',{headers:{cookie}});
  assert.equal((await current(req,sql)).role,'admin');
  assert.throws(()=>sameSite(req));
  for(let i=0;i<5;i++) await auth(login,sql);
  await assert.rejects(auth(login,sql),e=>e.status===429);
});
test('prévia permite apenas emails convidados e bloqueia cadastro e recuperação externos', async t=>{
  const {requireInvitation}=await import('../central/auth.mjs');
  const keys=['CENTRAL_MODE','CENTRAL_TEST_EMAILS'];
  const saved={...process.env};
  t.after(()=>{for(const k of keys){if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}});
  process.env.CENTRAL_MODE='teste';
  delete process.env.CENTRAL_TEST_EMAILS;
  assert.throws(()=>requireInvitation('a@example.test'));
  process.env.CENTRAL_TEST_EMAILS='a@example.test';
  requireInvitation(' A@EXAMPLE.TEST ');
  for(const action of ['recuperar','cadastrar','entrar']){
    await assert.rejects(auth({email:'b@example.test',action,password:'test_only'}),e=>e.status===403);
  }
});

test('checkout de homologação grava na central com admin sem vínculo falso, sem duplicação e sem avisos',async t=>{
 const sql=database(t);
 const b={...order,testCheckout:true,name:'Cliente fictício — checkout',phone:'31900000000',service:'Retirada',address:'',totalCents:16490,summary:{deliveryCents:0,pixDiscountCents:0,couponDiscountCents:0,depositCents:9894}};
 const time=moment-72*3600000;
 await assert.rejects(receiveWebsiteTest(sql,driver,b,time),e=>e.status===403);
 await assert.rejects(receiveWebsiteTest(sql,admin,{...b,testCheckout:false},time));
 await assert.rejects(receiveWebsiteTest(sql,admin,{...b,name:'Outro nome'},time));
 await assert.rejects(receiveWebsiteTest(sql,admin,b,time+1),/72 horas/);
 await assert.rejects(receiveWebsiteTest(sql,admin,{...b,service:'Entrega'},time));
 const code=await receiveWebsiteTest(sql,admin,b,time);
 assert.equal(await receiveWebsiteTest(sql,admin,b,time),code);
 const [o]=(await list(sql,admin)).orders;
 assert.equal(o.source,'site-simulacao');assert.equal(o.stage,'analise');assert.equal(o.uid,null);assert.equal(o.total,16490);assert.equal(o.paid,0);assert.equal((await list(sql,admin)).orders.length,1);
 assert.equal((await sql('SELECT * FROM notices')).length,0);
 assert.equal((await list(sql,driver)).orders.length,0);
});
test('Natal no checkout: preço e opção oficiais, prazo de 72h e encerramento',async t=>{
 const sql=database(t);
 const b={...order,testCheckout:true,name:'Cliente fictício — checkout',phone:'31900000000',service:'Retirada',address:'',eventDate:'2026-12-24',eventTime:'15:00',items:[{id:'natal-Mini chocotones',name:'Natal · Mini chocotones',variant:'Dois Amores · 120 g',type:'gift',quantity:1,totalCents:3790}],totalCents:3790,summary:{deliveryCents:0,pixDiscountCents:0,couponDiscountCents:0,depositCents:2274}};
 const n=Date.parse('2026-12-13T10:45:00-03:00');
 await assert.rejects(receiveWebsiteTest(sql,admin,{...b,items:[{...b.items[0],variant:'Inexistente'}]},n));
 await assert.rejects(receiveWebsiteTest(sql,admin,{...b,items:[{...b.items[0],totalCents:1}]},n));
 await assert.rejects(receiveWebsiteTest(sql,admin,b,Date.parse('2026-12-18T18:00:00-03:00')),/Natal/);
 await receiveWebsiteTest(sql,admin,b,n);
 assert.equal((await list(sql,admin)).orders[0].total,3790);
});

import assert from 'node:assert/strict';
import {beforeEach,afterEach,test} from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {registerHooks} from 'node:module';
import {createHmac} from 'node:crypto';
import {install} from '../central/bootstrap.mjs';
import {change,recordInbound} from '../central/store.mjs';
import {showPermissionState} from '../central/wa-permissions.mjs';
import {notifyOrder,testWhatsApp,noticeSummary,saveDeliveryStatuses} from '../central/order-whatsapp.mjs';
import {POST} from '../app/api/whatsapp/webhook/route.ts';
const h=registerHooks({resolve(n,c,next){return next(n.startsWith('../app/catalogo/')||n==='../app/natal/deadline'?n+'.ts':n,c)}});
const {websiteOrder,recordWebsite}=await import('../central/website.mjs');
const {adminAction,adminOverview}=await import('../central/admin.mjs');
h.deregister();
const admin={uid:'a',role:'admin'},driver={uid:'d',role:'entregador'};
const phone='5531990000000',legacyPhone='553190000000',code='BB-123456';
const now=Date.parse('2035-01-10T08:00:00-03:00');
const secret='dummy-secret',env={VERCEL_ENV:'production',CENTRAL_MODE:'producao',WHATSAPP_PHONE_NUMBER_ID:'101',WHATSAPP_BUSINESS_ACCOUNT_ID:'202',WHATSAPP_ACCESS_TOKEN:'fake',META_APP_SECRET:secret,WHATSAPP_ORDER_ALERTS:'on'};
const old={...process.env};
let db,sql,calls,seq;
beforeEach(async()=>{
 Object.assign(process.env,env);
 db=new DatabaseSync(':memory:');sql=async(q,...p)=>db.prepare(q).all(...p);calls=[];seq=0;
 await install(sql);
 await sql("INSERT INTO people(uid,email,role) VALUES('a','a@example.test','admin'),('d','d@example.test','entregador')");
});
afterEach(()=>{db.close();for(const k of Object.keys(env))if(old[k]===undefined)delete process.env[k];else process.env[k]=old[k]});
const fake=async(url,options)=>{
 calls.push({url,options,data:JSON.parse(options.body)});
 return Response.json({messages:[{id:'wamid.fake'+calls.length}]});
};
async function receipt(from=phone,age=10,body='Oi',type='text'){
 const message={id:'msg'+(++seq),from,type,text:{body},timestamp:String(Math.floor(Date.now()/1000)-age)};
 await recordInbound(sql,[message,message],secret);
}
async function website(delivery=false,waUpdates=true,override={},orderCode=code,expectNew=true){
 const b={name:'Teste',phone,waUpdates,eventDate:'2035-01-15',eventTime:'10:00',service:delivery?'Entrega':'Retirada',
 address:delivery?'Rua fictícia, 1':'',items:[{name:'Brigadeiro',quantity:100,totalCents:16490}],paymentMethod:'Cartão',
 summary:{deliveryCents:delivery?1000:0,productsCents:16490,pixDiscountCents:0,couponDiscountCents:0,
 totalCents:delivery?17490:16490,depositCents:delivery?10494:9894},totalCents:delivery?17490:16490};
 const before=calls.length;
 const order=websiteOrder({...b,...override},orderCode,now);
 assert.equal(await recordWebsite(sql,order),expectNew);
 assert.equal(await recordWebsite(sql,order),false);
 assert.equal(calls.length,before);
 return orderCode;
}
const current=async id=>(await sql('SELECT * FROM orders WHERE code=?',id))[0];
async function step(action,id=code,amount,send=fake){
 const row=await current(id);
 const user=['sair','entregar'].includes(action)?driver:admin;
 const input={action,code:id,version:row.version,checked:true,driver:'d',paid:row.deposit};
 if(action==='registrarPagamento'){
   Object.assign(input,{amountCents:amount??row.total-row.paid,method:'Pix'});
   await adminAction(sql,user,input,now);
 }else await change(sql,user,input);
 const result=await notifyOrder(sql,user,input,send);
 return {input,user,result};
}
test('entrega pelo site sem conta de cliente, sinal, saldo, saída e entrega sem duplicar',async()=>{
 await website(true);await receipt(legacyPhone);await step('aprovar');
 assert.equal((await current(code)).uid,null);
 assert.equal(calls.length,0);
 const {input}=await step('entrada');
 await notifyOrder(sql,admin,input,fake);
 await step('registrarPagamento');await step('atribuir');await step('pronto');
 assert.equal(calls.length,2);
 await step('sair');await step('entregar');
 assert.equal(calls.length,4);
 assert.match(calls[0].data.text.body,/104,94.*69,96.*Confirmamos.*15\/01 às 10:00/);
 assert.match(calls[1].data.text.body,/69,96.*completo/);
 assert.match(calls[2].data.text.body,/saiu para entrega/);
 assert.match(calls[3].data.text.body,/Registramos a entrega/);
 for(const {url,options,data} of calls){
   assert.equal(url,'https://graph.facebook.com/v24.0/101/messages');assert.equal(options.redirect,'error');
   assert.equal(data.to,legacyPhone);assert.equal(data.type,'text');assert.equal(data.template,undefined);
   assert.match(data.text.body,/SAIR/);assert.doesNotMatch(data.text.body,/Rua fictícia|promoção|cupom/);
 }
 const records=await sql('SELECT * FROM wa_order_updates');
 assert.equal(records.length,4);assert.doesNotMatch(JSON.stringify(records),/55319|wamid\.|Rua fictícia|Recebemos/);
});
test('retirada e pagamentos parciais, sem confirmação antecipada',async()=>{
 await website();await receipt();await step('aprovar');
 await step('registrarPagamento',code,3000);await step('registrarPagamento',code,6894);
 await step('pronto');await step('retirar');
 assert.equal(calls.length,4);
 assert.match(calls[0].data.text.body,/ainda depende/);
 assert.match(calls[1].data.text.body,/68,94.*65,96.*Confirmamos/);
 assert.match(calls[2].data.text.body,/pode retirar/);
 assert.match(calls[3].data.text.body,/Registramos a retirada/);
});
async function manual(){
 const {id}=await adminAction(sql,admin,{action:'clienteSalvar',name:'Cliente',phone},now);
 const order={action:'pedidoCriar',requestId:'f0000000-0000-4000-8000-000000000001',customerId:id,eventDate:'2035-01-15',
 eventTime:'15:00',service:'Retirada',items:[{name:'Bolo',quantity:2,unitCents:5000}],paymentMethod:'Pix',reason:'Teste',waUpdates:true,waConfirmedPhone:phone};
 const {code}=await adminAction(sql,admin,order,now);
 return {order,code};
}
test('pedido manual, confirmação integral e retirada',async()=>{
 const {code:id}=await manual();await receipt();await step('aprovar',id);await step('registrarPagamento',id);
 await step('pronto',id);await step('retirar',id);
 assert.equal(calls.length,3);assert.match(calls[0].data.text.body,/pagamento está completo.*Confirmamos/);
 assert.ok(!calls[0].data.text.body.includes(id));
});
test('alterar o telefone não transfere permissão',async()=>{
 const {code:id,order}=await manual();
 await sql("UPDATE customer_profiles SET phone='5531988888888' WHERE id=?",order.customerId);
 await adminAction(sql,admin,{...order,action:'pedidoEditar',code:id,version:0},now);
 assert.equal(JSON.parse((await current(id)).details).waUpdates,undefined);
 await receipt('5531988888888');await step('aprovar',id);await step('entrada',id);
 assert.equal(calls.length,0);
});
for(const [title,permit,prepare] of [
 ['sem permissão',false,()=>receipt()],['aceite textual inválido','true',()=>receipt()],
 ['sem mensagem',true,async()=>{}],['outro telefone',true,()=>receipt('5531988888888')],
 ['24 horas',true,()=>receipt(phone,86400)],['margem final',true,()=>receipt(phone,86100)],
 ['hora ausente',true,()=>recordInbound(sql,[{from:phone,id:'a'}],secret)],
 ['hora futura',true,()=>receipt(phone,-900)],['sistema',true,()=>receipt(phone,1,'','system')],
 ['simulação',true,async()=>{await receipt();process.env.CENTRAL_MODE='teste'}],
 ['prévia',true,async()=>{await receipt();process.env.VERCEL_ENV='preview'}],
 ['chave de interrupção',true,async()=>{await receipt();process.env.WHATSAPP_ORDER_ALERTS='off'}],
 ['sem token',true,async()=>{await receipt();delete process.env.WHATSAPP_ACCESS_TOKEN}],
 ['saída pelo WhatsApp',true,async()=>{await receipt(legacyPhone,60,' SAIR ');await receipt(phone)}],
 ['contatos ambíguos',true,async()=>{await receipt(legacyPhone);await receipt(phone)}]
])test('não dispara · '+title,async()=>{
 await website(false,permit);await prepare();await step('aprovar');await step('entrada');
 assert.equal(calls.length,0);assert.equal((await current(code)).stage,'confirmado');
});
test('uma janela nova não dispara avisos antigos nem retoma avisos cancelados sozinha',async()=>{
 await website();await receipt(phone,100,'SAIR');await receipt(phone,80);
 await step('aprovar');const {input}=await step('entrada');assert.equal(calls.length,0);
 await receipt(phone,50,'ATIVAR AVISOS');await notifyOrder(sql,admin,input,fake);assert.equal(calls.length,0);
 await step('pronto');assert.equal(calls.length,1);assert.match(calls[0].data.text.body,/retirar/);
});
test('concorrência e timeout não repetem envio nem desfazem pagamento',async()=>{
 await website();await receipt();await step('aprovar');
 const input={code,action:'entrada',checked:true,paid:9894,version:1};await change(sql,admin,input);
 let count=0;
 const timeout=async()=>{count++;throw Error('timeout')};
 await Promise.all(Array.from({length:4},()=>notifyOrder(sql,admin,input,timeout)));
 assert.equal(count,1);assert.equal((await current(code)).paid,9894);
 assert.match((await noticeSummary(sql,admin)).waLatest[code].description,/incerto/);
});
test('recusa 130497 fica visível somente para administração',async()=>{
 await website();await receipt();await step('aprovar');
 await step('entrada',code,undefined,async()=>Response.json({error:{code:130497,message:'detalhe privado'}},{status:400}));
 assert.equal((await current(code)).stage,'confirmado');
 const summary=await noticeSummary(sql,admin);
 assert.match(summary.waLatest[code].description,/130497/);assert.doesNotMatch(JSON.stringify(summary),/privado/);
 assert.deepEqual(await noticeSummary(sql,driver),{});
});
test('teste isolado da administração com uma única mensagem, sem encomenda nem pagamento',async()=>{
 const input={checked:true,phone};
 await assert.rejects(testWhatsApp(sql,driver,input,fake),e=>e.status===403);
 await assert.rejects(testWhatsApp(sql,admin,{...input,checked:false},fake),e=>e.status===403);
 assert.match((await testWhatsApp(sql,admin,input,fake)).message,/janela/);
 await receipt(legacyPhone);
 const [a,b]=await Promise.all([testWhatsApp(sql,admin,input,fake),testWhatsApp(sql,admin,input,fake)]);
 assert.equal(calls.length,1);assert.match([a.message,b.message].join(' '),/Já houve/);
 assert.equal(calls[0].data.to,legacyPhone);assert.match(calls[0].data.text.body,/Teste/);
 for(const name of ['orders','history','customer_profiles','notices'])assert.equal((await sql('SELECT * FROM '+name)).length,0);
 assert.match((await noticeSummary(sql,admin)).waTest.description,/aceito.*aguardando/);
});
test('o webhook assinado confirma a entrega e não regride o estado nem aceita outra conta',async t=>{
 await receipt();await testWhatsApp(sql,admin,{checked:true,phone},fake);
 const ticket=calls[0].data.biz_opaque_callback_data;
 const localEnv={D1_ACCOUNT_ID:'local',D1_DATABASE_ID:'local',D1_API_TOKEN:'test'};
 for(const [name,v] of Object.entries(localEnv)){
   process.env[name]=v;t.after(()=>{if(old[name]===undefined)delete process.env[name];else process.env[name]=old[name]});
 }
 t.mock.method(console,'info',()=>{});t.mock.method(console,'warn',()=>{});
 const requests=t.mock.method(globalThis,'fetch',async(dest,init)=>{
   assert.match(String(dest),/^https:\/\/api\.cloudflare\.com\//);
   const body=JSON.parse(init.body);
   return Response.json({success:true,result:[{success:true,results:await sql(body.sql,...body.params)}]});
 });
 async function callback(status,opts={}){
   const body=JSON.stringify({object:'whatsapp_business_account',entry:[{id:opts.account||'202',changes:[{field:'messages',value:{metadata:{phone_number_id:'101'},statuses:[
    {id:opts.id||'wamid.fake1',status,biz_opaque_callback_data:ticket,errors:[{code:130497}]}
   ]}}]}]});
   const signature=createHmac('sha256',opts.secret||secret).update(body).digest('hex');
   return (await POST(new Request('https://shop.example/api/whatsapp/webhook',{method:'POST',body,headers:{'x-hub-signature-256':'sha256='+signature}}))).status;
 }
 const state=async()=> (await noticeSummary(sql,admin)).waTest.description;
 assert.equal(await callback('read',{secret:'wrong'}),403);
 assert.equal(await callback('read',{account:'different'}),200);
 assert.equal(requests.mock.callCount(),0);
 await callback('read',{id:'wamid.mismatch'});assert.match(await state(),/aguardando/);
 assert.equal(await callback('sent'),200);assert.match(await state(),/enviado/);
 await callback('failed');assert.match(await state(),/130497/);
 await callback('delivered');await callback('sent');assert.match(await state(),/entregue/);
 await callback('read');await callback('delivered');await callback('failed');assert.match(await state(),/lido/);
 assert.equal(calls.length,1);
});
test('o recibo pode chegar antes da resposta da API',async()=>{
 await receipt();
 await testWhatsApp(sql,admin,{checked:true,phone},async(url,options)=>{
   const res=await fake(url,options);
   await saveDeliveryStatuses(sql,[{status:'delivered',id:'wamid.fake1',biz_opaque_callback_data:calls[0].data.biz_opaque_callback_data}]);
   return res;
 });
 assert.match((await noticeSummary(sql,admin)).waTest.description,/entregue/);
});
test('não há varredura de pedidos antigos nem disparo após alteração posterior',async()=>{
 await website();await receipt();await step('aprovar');
 const input={code,action:'entrada',checked:true,paid:9894,version:1};await change(sql,admin,input);
 await sql('UPDATE history SET created_at=unixepoch()-300 WHERE version=2');
 await notifyOrder(sql,admin,input,fake);assert.equal(calls.length,0);
 await step('pronto');await notifyOrder(sql,admin,input,fake);
 assert.equal(calls.length,1);
});
test('rotas reais da Central exigem autenticação, salvam primeiro e usam os dados do pedido',async t=>{
 const routes=await import('../app/api/central/route.ts');
 const adminRoutes=await import('../app/api/central/admin/route.ts');
 const localEnv={D1_ACCOUNT_ID:'local',D1_DATABASE_ID:'local',D1_API_TOKEN:'test',FIREBASE_AUTH_API_KEY:'test',CENTRAL_ADMIN_EMAIL:'a@example.test',GOOGLE_APPS_SCRIPT_URL:''};
 for(const [name,v] of Object.entries(localEnv)){
   process.env[name]=v;t.after(()=>{if(old[name]===undefined)delete process.env[name];else process.env[name]=old[name]});
 }
 t.mock.method(globalThis,'fetch',async(dest,init)=>{
   const hostname=new URL(dest).hostname;
   if(hostname==='identitytoolkit.googleapis.com')return Response.json({users:[{localId:'a',emailVerified:true,email:'a@example.test'}]});
   if(hostname==='graph.facebook.com')return fake(dest,init);
   assert.equal(hostname,'api.cloudflare.com');
   const {sql:q,params}=JSON.parse(init.body);
   const results=await sql(q,...params);
   return Response.json({success:true,result:[{success:true,results}]});
 });
 await website();await receipt();const origin='https://shop.example';
 const req=(data,signed=true,path='')=>new Request(origin+'/api/central'+path,{method:data?'POST':'GET',
   headers:{origin,'content-type':'application/json',cookie:signed?'__Host-doceria=fake':''},body:JSON.stringify(data)});
 assert.equal((await routes.POST(req({action:'testarWhatsApp',phone,checked:true},false))).status,401);
 assert.equal((await routes.POST(req({action:'aprovar',code,version:0,checked:true}))).status,200);
 const payment={action:'registrarPagamento',code,method:'Pix',amountCents:16490,version:1,checked:true,phone:'5531988888888'};
 assert.equal((await adminRoutes.POST(req(payment,true,'/admin'))).status,200);
 assert.equal((await adminRoutes.POST(req(payment,true,'/admin'))).status,409);
 assert.equal((await routes.POST(req({action:'pronto',code,version:2}))).status,200);
 assert.equal(calls.length,2);assert.ok(calls.every(x=>x.data.to===phone));
 const result=await (await routes.GET(req())).json();
 assert.equal(result.waReady,true);assert.match(result.waLatest[code].description,/Pronto para retirada.*aceito/);
 assert.equal(result.orders[0].paid,16490);
});
test('o carrinho não concede autorização por padrão nem expõe dados do cliente no link',async()=>{
 const {readFileSync}=await import('node:fs');
 const page=readFileSync(new URL('../app/page.tsx',import.meta.url),'utf8');
 assert.match(page,/\[waChoice, setWaChoice\] = useState\("auto"\)/);
 assert.match(page,/phone: customer\.phone\.trim\(\), waUpdates, waChoice,/);
 const success=page.split('{(lastSubmittedOrder.waUpdates ||')[1].split('{lastSubmittedOrder.paymentMethod')[0];
 assert.match(success,/wa\.me/);assert.match(success,/lastSubmittedOrder\.orderCode/);
 assert.doesNotMatch(success,/lastSubmittedOrder\.(name|phone|total|address|balance)/);
});

const siteNext=(id,choice='auto',more={})=>website(false,['once','profile'].includes(choice),{waChoice:choice,...more},'BB-'+id);
const detailsOf=async id=>JSON.parse((await current(id)).details);
async function manualNext(customerId,number,choice='auto',extra={}){
 const input={action:'pedidoCriar',requestId:'f0000000-0000-4000-8000-'+String(number).padStart(12,'0'),
   customerId,eventDate:'2035-01-15',eventTime:'15:00',service:'Retirada',items:[{name:'Bolo',quantity:2,unitCents:5000}],
   paymentMethod:'Pix',reason:'Teste',waChoice:choice,waUpdates:['once','profile'].includes(choice),waConfirmedPhone:phone,...extra};
 const {code:id}=await adminAction(sql,admin,input,now);
 assert.equal((await adminAction(sql,admin,input,now+1000)).code,id);
 return id;
}
test('uma autorização pelo site habilita o próximo pedido manual e outro pelo site',async()=>{
 const first=await siteNext(100000,'profile'),d=await detailsOf(first);
 assert.ok(d.waGrant);assert.equal(d.waConsentBy,'site');
 const [c]=(await adminOverview(sql,admin)).customers;
 assert.equal(c.waSavedAt,d.waConsentAt);
 const m=await manualNext(c.id,1),s=await siteNext(100001,'auto',{name:'teste',phone:'(31) 99000-0000'});
 for(const id of [m,s]){
  const p=await detailsOf(id);assert.equal(p.waGrant,d.waGrant);assert.equal(p.waConsentBy,'cadastro');
 }
 assert.equal((await sql('SELECT COUNT(*) AS n FROM wa_customer_permissions'))[0].n,1);
 assert.equal(calls.length,0);
 await receipt();for(const id of [first,m,s]){await step('aprovar',id);await step('entrada',id)}
 assert.equal(calls.length,3);
});
test('autorização no pedido manual vale no site, sem herdar para outra identidade',async()=>{
 const {id}=await adminAction(sql,admin,{action:'clienteSalvar',name:'Teste',phone},now);
 const manual=await manualNext(id,1,'profile'),site=await siteNext(100002);
 assert.equal((await detailsOf(manual)).waConsentBy,'equipe');
 assert.equal((await detailsOf(site)).waConsentBy,'cadastro');
 for(const other of [await siteNext(100003,'auto',{name:'Outra pessoa'}),await siteNext(100004,'auto',{phone:'5531988888888'})])
   assert.equal((await detailsOf(other)).waUpdates,undefined);
});
test('aceites individuais antigos ou novos não passam ao cadastro',async()=>{
 await website(false,true);
 const {customerId}=await detailsOf(code);
 const individual=await siteNext(100005,'once');
 assert.equal((await detailsOf(individual)).waUpdates,true);
 for(const id of [await siteNext(100006),await manualNext(customerId,2)])
  assert.equal((await detailsOf(id)).waUpdates,undefined);
 await receipt();await step('aprovar');await step('entrada');
 assert.equal(calls.length,1);
});
test('cancelar no cadastro interrompe pedidos vinculados e novo aceite não reativa os antigos',async()=>{
 const data={action:'clienteSalvar',name:'Teste',phone,waPreference:'grant',waConfirmedPhone:phone};
 const {id}=await adminAction(sql,admin,data,now);
 const old=await manualNext(id,1);
 assert.ok((await detailsOf(old)).waGrant);
 await adminAction(sql,admin,{...data,id,version:0,waPreference:'revoke'},now);
 const [c]=(await adminOverview(sql,admin)).customers;assert.equal(c.waSavedAt,null);
 const off=await siteNext(100007);assert.equal((await detailsOf(off)).waUpdates,undefined);
 await receipt();await step('aprovar',old);await step('entrada',old);
 assert.equal(calls.length,0);
 const fresh=await siteNext(100008,'profile');
 await step('pronto',old);assert.equal(calls.length,0);
 await step('aprovar',fresh);await step('entrada',fresh);assert.equal(calls.length,1);
});
test('mudar e restaurar telefone não reaproveita o consentimento',async()=>{
 const data={action:'clienteSalvar',name:'Teste',phone};
 const {id}=await adminAction(sql,admin,{...data,waPreference:'grant',waConfirmedPhone:phone},now);
 const order=await manualNext(id,3);
 await adminAction(sql,admin,{...data,id,version:0,phone:'5531988888888'},now);
 await adminAction(sql,admin,{...data,id,version:1},now);
 assert.equal((await detailsOf(await manualNext(id,4))).waUpdates,undefined);
 await receipt();await step('aprovar',order);await step('entrada',order);
 assert.equal(calls.length,0);
});
test('decisão só para uma compra preserva a preferência, SAIR prevalece e janela continua obrigatória',async()=>{
 const orig=await siteNext(100010,'profile');
 const {customerId}=await detailsOf(orig);
 const noWindow=await manualNext(customerId,1);
 await step('aprovar',noWindow);await step('entrada',noWindow);assert.equal(calls.length,0);
 await receipt();
 for(const id of [await siteNext(100011,'off'),await manualNext(customerId,2,'off')]){
   assert.equal((await detailsOf(id)).waUpdates,undefined);
   await step('aprovar',id);await step('entrada',id);
 }
 assert.equal(calls.length,0);
 const ok=await siteNext(100012);await step('aprovar',ok);await step('entrada',ok);assert.equal(calls.length,1);
 await receipt(legacyPhone,2,'SAIR');await step('pronto',ok);
 const blocked=await siteNext(100013);await step('aprovar',blocked);await step('entrada',blocked);
 assert.equal(calls.length,1);assert.match((await noticeSummary(sql,admin)).waLatest[blocked].description,/pausados/);
});
test('nem reenvio antigo, nem colisão de código concedem permissão',async()=>{
 const first=await siteNext(100014,'profile'),{customerId}=await detailsOf(first);
 await adminAction(sql,admin,{action:'clienteSalvar',name:'Teste',phone,id:customerId,version:0,waPreference:'revoke'},now);
 await website(false,true,{waChoice:'profile'},first,false);
 await assert.rejects(siteNext(100014,'profile',{name:'Pessoa B'}),e=>e.status===409);
 assert.equal((await sql('SELECT * FROM wa_customer_permissions WHERE revoked_at IS NULL')).length,0);
});
test('o painel respeita a pausa pelos dois formatos de telefone, sem mostrar a chave interna',async()=>{
 const id=await siteNext(100020,'profile');
 await receipt(legacyPhone,20,'SAIR');
 const {customers:[profile]}=await adminOverview(sql,admin);
 assert.equal(profile.waPaused,true);
 const row=await current(id);
 await showPermissionState(sql,[row],true);assert.equal(row.waPaused,true);
 assert.equal(row.waRevoked,undefined);assert.equal(row.contact,undefined);
 await receipt(phone,10,'ATIVAR AVISOS');
 assert.equal((await adminOverview(sql,admin)).customers[0].waPaused,undefined);
 await adminAction(sql,admin,{action:'clienteSalvar',id:profile.id,phone,name:'Teste',version:0,waPreference:'revoke'},now);
 const updated=await current(id);
 await showPermissionState(sql,[updated],true);assert.equal(updated.waRevoked,true);
});
test('editar pedido já salvo não converte permissão individual em permanente',async()=>{
 const id=await siteNext(100021,'once');
 const before=await detailsOf(id);
 const edit={action:'pedidoEditar',code:id,version:0,customerId:before.customerId,
   eventDate:'2035-01-15',eventTime:'15:00',service:'Retirada',items:[{name:'Bolo',quantity:2,unitCents:5000}],
   paymentMethod:'Pix',reason:'Teste',waChoice:'keep',waUpdates:false};
 await adminAction(sql,admin,edit,now);
 const after=await detailsOf(id);
 assert.equal(after.waConsentAt,before.waConsentAt);
 assert.equal(after.waGrant,undefined);assert.equal(after.waUpdates,true);
 assert.equal((await detailsOf(await manualNext(before.customerId,31))).waUpdates,undefined);
});
test('sem confirmação do telefone ou sem papel administrativo não se salva uma autorização',async()=>{
 const input={action:'clienteSalvar',name:'Teste',phone,waPreference:'grant'};
 await assert.rejects(adminAction(sql,driver,{...input,waConfirmedPhone:phone},now),e=>e.status===403);
 await assert.rejects(adminAction(sql,admin,input,now),e=>e.status===400);
 const first=await siteNext(100022,'profile',{waUpdates:false});
 assert.equal((await detailsOf(first)).waUpdates,undefined);
 assert.equal((await detailsOf(await siteNext(100023))).waUpdates,undefined);
});

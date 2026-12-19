import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {registerHooks} from 'node:module';
import {runInNewContext} from 'node:vm';
import {change,list} from '../central/store.mjs';
import {checkManualGoogle,googlePost,syncManualGoogle} from '../central/manual-google.mjs';
const hook=registerHooks({resolve(n,c,next){return next(n.startsWith('../app/catalogo/')||n==='../app/natal/deadline'?n+'.ts':n,c);}});
const {adminAction}=await import('../central/admin.mjs');
hook.deregister();

const admin={role:'admin',uid:'admin'}, other={role:'entregador',uid:'driver'};
const gs=readFileSync(new URL('../integrations/google-apps-script/Code.gs',import.meta.url),'utf8');
const now=Date.parse('2035-02-12T08:30:00-03:00');
const code='M-'+'a'.repeat(24);
function fixture(t) {
  const old={...process.env};
  Object.assign(process.env,{CENTRAL_MODE:'producao',VERCEL_ENV:'production',
    GOOGLE_APPS_SCRIPT_SECRET:'test-only',GOOGLE_APPS_SCRIPT_URL:'https://script.google.com/macros/s/testonly/exec'});
  const db=new DatabaseSync(':memory:');
  t.after(()=>{db.close(); for(const k of ['CENTRAL_MODE','VERCEL_ENV','GOOGLE_APPS_SCRIPT_SECRET','GOOGLE_APPS_SCRIPT_URL']){
    if(k in old)process.env[k]=old[k];else delete process.env[k];
  }});
  db.exec(readFileSync(new URL('../central/schema.sql',import.meta.url),'utf8'));
  const sql=async(q,...p)=>db.prepare(q).all(...p);
  const props=new Map([['SITE_SECRET','test-only'],['ORDER_NOTIFICATION_EMAIL','caixa@example.test']]);
  const events=[],emails=[],flags={noMail:false,noAgenda:false};
  const cal={
    getName:()=>'Família',getEventById:id=>events.find(e=>e.id===id),
    getEvents:(a,b)=>events.filter(e=>+e.start<+b && +e.end>+a),
    createEvent(title,start,end,opts){
      assert.equal(opts.sendInvites,false);assert.equal(opts.guests,undefined);
      const e={id:'evt'+events.length,title,start,end,description:opts.description,location:opts.location,getTitle(){return this.title;},getGuestList(){return [];},setLocation(v){this.location=v;},
        getId(){return this.id;}, getDescription(){return this.description;},
        setTime(a,b){this.start=a;this.end=b;},setTitle(s){this.title=s;},setDescription(s){this.description=s;}};
      events.push(e);return e;
    }
  };
  const context={
    console:{warn(){},error(){}},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:s=>({setMimeType:()=>JSON.parse(s)})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},
    CalendarApp:{getCalendarsByName:n=>n==='Família'&&!flags.noAgenda?[cal]:[]},
    MailApp:{getRemainingDailyQuota:()=>flags.noMail?0:100,sendEmail:(to,subject,body)=>emails.push({to,subject,body})}
  };
  const doPost=runInNewContext(gs+'\ndoPost',context);
  const handle=body=>doPost({postData:{contents:JSON.stringify(body)}});
  const post=body=>googlePost(body,async(url,opt)=>{
    assert.equal(opt.method,'POST');assert.equal(opt.redirect,'manual');
    return Response.json(handle(JSON.parse(opt.body)));
  });
  async function create(){
    const {id}=await adminAction(sql,admin,{action:'clienteSalvar',name:'Teste local',phone:'31900000000'});
    const input={action:'pedidoCriar',customerId:id,requestId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',eventDate:'2035-02-12',eventTime:'11:30',
      service:'Retirada',reason:'Teste',paymentMethod:'Pix',items:[{quantity:1,unitCents:10000,name:'Bolo'}]};
    return {input,...await adminAction(sql,admin,input,now)};
  }
  const sync=(action,id)=>syncManualGoogle(sql,admin,action,id,post);
  return {post,events,emails,flags,sql,create,handle,props,sync,initial:runInNewContext('createCalendarEvent_',context)};
}
test('verificação de produção sem e-mail ou evento, validação de segredo e acesso',async t=>{
  const {post,handle,emails,events}=fixture(t);
  assert.match((await checkManualGoogle(admin,post)).message,/encontrada.*cota disponível/);
  assert.equal(handle({action:'central-manual-check',token:'invalid'}).ok,false);
  await assert.rejects(checkManualGoogle(other,post),e=>e.status===403);
  await assert.rejects(syncManualGoogle(null,other,'sincronizarManual',code,post),e=>e.status===403);
  process.env.VERCEL_ENV='preview';
  assert.deepEqual(await syncManualGoogle(null,admin,'pedidoCriar',code,post),{});
  assert.equal(events.length+emails.length,0);
});
test('criação manual urgente, repetição, aprovação, pagamento e mudança de horário no mesmo evento',async t=>{
  const {sql,sync,create,emails,events}=fixture(t);
  const {input,code}=await create();
  assert.match((await sync(input.action,code)).message,/Aviso enviado/);
  assert.equal((await adminAction(sql,admin,input,now)).code,code);
  await sync(input.action,code);
  assert.match(events[0].title,/EM ANÁLISE/);
  assert.equal(events[0].start.toISOString(),'2035-02-12T14:30:00.000Z');
  assert.equal(+events[0].end-+events[0].start,1800000);
  assert.equal(emails[0].to,'caixa@example.test');
  assert.ok(emails[0].body.includes('comanda?code='+code));
  await change(sql,admin,{action:'aprovar',code,version:0,checked:true});
  await sync('aprovar',code);
  assert.match(events[0].title,/AGUARDANDO SINAL/);
  await adminAction(sql,admin,{action:'registrarPagamento',code,version:1,amountCents:6000,method:'Pix',checked:true},now);
  await sync('registrarPagamento',code);
  await adminAction(sql,admin,{...input,action:'pedidoEditar',code,version:2,checked:true,eventTime:'14:30'},now);
  await sync('pedidoEditar',code);
  assert.equal(events.length,1);assert.equal(emails.length,1);
  assert.match(events[0].title,/PEDIDO CONFIRMADO/);
  assert.equal(events[0].start.toISOString(),'2035-02-12T17:30:00.000Z');
  assert.equal((await list(sql,admin)).orders[0].backup,'manual-ok');
});
for(const failing of ['noAgenda','noMail'])test('falha isolada, nova tentativa e resposta perdida '+failing,async t=>{
  const {sql,create,post,flags,events,emails,sync}=fixture(t);
  const {code}=await create();
  flags[failing]=true;
  await sync('pedidoCriar',code);
  const [o]=(await list(sql,admin)).orders;
  assert.equal(o.backup,failing==='noMail'?'manual-falta-email':'manual-falta-agenda');
  assert.equal(events.length+emails.length,1);
  flags[failing]=false;
  await syncManualGoogle(sql,admin,'sincronizarManual',code,async p=>{await post(p);throw Error('network');});
  await sync('sincronizarManual',code);
  assert.equal(events.length,1);assert.equal(emails.length,1);
  assert.equal((await list(sql,admin)).orders[0].backup,'manual-ok');
  assert.equal((await sql('SELECT * FROM history')).length,1);
});
test('ignora acervo, código de site inexistente, pedidos anteriores e simulações',async t=>{
  const {sql,create,sync,events,emails}=fixture(t);
  const {code}=await create();
  await sql("UPDATE orders SET details=json_remove(details,'$.googleManual'), version=version+1");
  for(const id of [code,'BB-123456','SIM-'+code.slice(2)])await sync('registrarPagamento',id);
  await assert.rejects(sync('sincronizarManual',code),e=>e.status===404);
  assert.equal(events.length+emails.length,0);
});
test('cancelamento marca o evento sem novo e-mail e o Google descarta versões antigas',async t=>{
  const {sql,sync,post,create,events,emails}=fixture(t);
  const {code}=await create();
  let old;
  await syncManualGoogle(sql,admin,'pedidoCriar',code,p=>{old=p;return post(p);});
  await change(sql,admin,{action:'cancelar',code,version:0,note:'Teste'});
  await sync('cancelar',code);
  await assert.rejects(post(old));
  assert.match(events[0].title,/CANCELADO/);
  assert.equal(events.length,1);assert.equal(emails.length,1);
});
test('o redirecionamento do Google recebe só GET, sem token, e só no domínio permitido',async t=>{
  fixture(t);
  let count=0;
  await googlePost({action:'central-manual-check'},async(url,opt)=>{
    if(!count++)return Response.redirect('https://script.googleusercontent.com/macros/echo?id=test',302);
    assert.equal(opt.method,'GET');assert.equal(opt.body,undefined);assert.equal(opt.headers,undefined);
    return Response.json({service:'central-manual-v1'});
  });
  assert.equal(count,2);
  await assert.rejects(googlePost({},async()=>Response.redirect('https://example.test/',302)));
});

test('pedido da loja atualiza endereço, sinal e quitação no mesmo evento sem enviar e-mail',async t=>{
 const {sql,events,emails,create,sync}=fixture(t);
 const {code}=await create();
 await sql("INSERT INTO orders(code,name,phone,source,details,total,deposit,event_at,service,address,review,actor) SELECT 'BB-123456',name,phone,'site',details,total,deposit,event_at,'Entrega','Rua Exemplo 10',review,actor FROM orders WHERE code=?",code);
 assert.match((await sync('aprovar','BB-123456')).message,/Confira/);
 assert.equal(events.length,0);
 await sync('pedidoCriar',code);
 const e=events[0];
 assert.match(e.description,/Falta receber/);
 assert.match(e.description,/Retirada na doceria/);
 e.title='[ORÇAMENTO - AGUARDANDO SINAL] BB-123456 · Cliente';
 e.description='WhatsApp fictício';
 await sql("UPDATE orders SET stage='confirmado',paid=6000,version=version+1 WHERE code='BB-123456'");
 assert.match((await sync('entrada','BB-123456')).message,/atualizada/);
 assert.equal(e.location,'Rua Exemplo 10');
 assert.match(e.description,/Falta receber: R\$\s40,00/);
 assert.doesNotMatch(e.description,/Aguardando entrada/);
 await sql("UPDATE orders SET paid=total,version=version+1 WHERE code='BB-123456'");
 await sync('registrarPagamento','BB-123456');
 assert.match(e.description,/QUITADO/);
 assert.equal(events.length,1);assert.equal(emails.length,1);
});

test('site cria apenas um orçamento, sem considerar o sinal pago',t=>{
 const {initial,events,emails}=fixture(t);
 const payload={eventDate:'2035-02-12',eventTime:'12:00',orderCode:'BB-123456',service:'Entrega',name:'Teste',
   address:'Rua A, 10',phone:'31900000000',paymentMethod:'Pix',summary:{totalCents:10000,depositCents:6000,deliveryCents:1200},personalization:{phrase:'Parabéns'}};
 initial(payload,'Bolo');initial(payload,'Bolo');
 assert.equal(events.length,1);assert.equal(emails.length,0);
 assert.match(events[0].description,/Falta receber: R\$\s100,00/);
 assert.match(events[0].description,/completar a entrada: R\$\s60,00/);
 assert.match(events[0].description,/Frase: Parabéns/);
 assert.equal(events[0].location,payload.address);
});

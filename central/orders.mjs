import {splitAmount} from './split-amount.mjs';
import {fail,digest} from './store.mjs';
import {captureProfile} from './intake-profile.mjs';
import {isCalendarBlocked} from './calendar-sync.mjs';
import {ordersClosed} from '../app/natal/deadline';
import {natalPrice} from './natal-prices.mjs';
import {anoNovoPrice} from './ano-novo.mjs';
import {sweetGroups,cakeSizeCatalog,cakeMassPrice,gifts} from '../app/catalogo/dados';
import {COUPONS,wrapperOptions,cakeDecorationOptions} from '../app/catalogo/opcoes';

export function appointment(date,time,now){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^\d\d:(00|30)$/.test(time)) fail('Confira a data e o horário.');
  const day=new Date(date+'T12:00:00Z');
  const at=date+'T'+time+':00-03:00';
  if(!Number.isFinite(+day)||day.toISOString().slice(0,10)!==date||!(Date.parse(at)>now)) fail('Informe uma data futura válida.');
  const open=day.getUTCDay()===0?
    (time>='07:00'&&time<='08:30')||(time>='12:30'&&time<='16:00'):time>='08:00'&&time<='18:00';
  if(!open) fail('Horário fora do expediente.');
  return {at,urgent:Date.parse(at)-now<72*3600000};
}

export function catalogAmount(item) {
  const {id,quantity:q,name,variant:v,type}=item;
  if(!Number.isSafeInteger(q)||q<1||q>10000||typeof v!=='string'||v.length>500) fail('Item inválido.');
  const group=sweetGroups.find(g=>g.type===type && g.items.some(s=>s.id===id && s.name===name));
  const cake=cakeSizeCatalog.find(c=>type==='cake'&&c.id===id&&c.name===name);
  const gift=gifts.find(g=>type==='gift'&&g.id===id&&g.name===name);
  let price;
  if(type==='gift'&&id==='natal-'+name.replace(/^Natal · /,'')&&name.startsWith('Natal · ')){
    price=natalPrice(name.slice(8),v);
    if(price===null)fail('Produto ou opção de Natal inválida.');
  } else if(type==='dessert'&&id.startsWith('ano-novo-')){
    price=anoNovoPrice(id,name,v);
    if(price===null)fail('Sobremesa ou opção de Ano Novo inválida.');
  } else if(group){
    const wrapper=wrapperOptions.find(w=>v===group.name+' · Forminha '+w.value);
    if(q%25 || !wrapper) fail('Confira as forminhas e quantidades.');
    price=group.hundredPrice/100+wrapper.fee/25;
  } else if(cake){
    if(!v.startsWith(cake.subtitle+' · ')) fail('Confira o tamanho.');
    const parts=v.slice(cake.subtitle.length+3).split(' · ');
    const tier=new Map([['recheio Clássico','Classico'],['recheio Especial','Especial'],['recheio Gourmet','Gourmet']]).get(parts[0]);
    const mass=['Branca','Chocolate','Cacau Black'].find(m=>parts[1]==='massa '+m.toLowerCase());
    if(parts.length!==5 || !tier || !mass || !cake.fillings[tier].includes(parts[3])) fail('Confira a composição do bolo.');
    price=cake.prices[tier]+cakeMassPrice(id,mass);
    if(parts[4]!== (id==='corte'?'sem decoração personalizada':'sem decoração adicional')){
      for(const label of parts[4].split(' + ')){
        const option=cakeDecorationOptions.find(o=>o.label===label);
        if(!option || id==='corte') fail('Decoração inválida.');
        price+=option.prices[id];
      }
    }
  } else if(gift){
    if(q%gift.minQty) fail('Quantidade de presentes inválida.');
    price=gift.price;
    if(id==='bem-casado' && v.endsWith('tag personalizada (+ R$ 1,00/un.)')) price+=1;
    if(id.startsWith('bento') && v.includes('recheio especial')) price+=8;
    if(id==='cupcake' && item.totalCents===Math.round((price+0.5)*q*100)) price+=0.5;
  } else fail('Produto fora do catálogo de testes. Solicite atendimento.');
  const amount=q*price;
  if(!Number.isFinite(amount)||amount<=0)fail('Preço indisponível. Solicite atendimento.');
  return amount;
}
function product(item){
  const amount=catalogAmount(item);
  if(Math.round(amount*100)!==item.totalCents)fail('Preço divergente. Atualize o carrinho.');
  return amount;
}

export async function receive(sql,user,b,agenda,now=Date.now()){
  if(user.role!=='cliente') fail('Use uma conta de cliente.',403);
  return storeIntake(sql,user,b,agenda,now);
}
async function storeIntake(sql,user,b,agenda,now,simulation=null){
  const {at,urgent}=appointment(b.eventDate,b.eventTime,now);
  if(urgent&&!simulation)fail('Pedidos pelo site precisam de no mínimo 72 horas de antecedência.');
  if(Array.isArray(b.items)&&b.items.some(i=>String(i?.id||'').startsWith('natal-'))&&ordersClosed(now))fail('As encomendas de Natal estão encerradas.');
  if(!Array.isArray(b.items)||!b.items.length||b.items.length>60) fail('Confira os itens.');
  const phone=String(b.phone||'').replace(/\D/g,'');
  const name=String(b.name||'').trim();
  const address=b.service==='Entrega'?String(b.address||'').trim():'';
  if(!['Entrega','Retirada'].includes(b.service)||!name||name.length>120||! /^(55)?\d{10,11}$/.test(phone)
    ||(b.service==='Entrega'&&!address)||address.length>500) fail('Confira os dados de recebimento.');
  if(b.personalization && (typeof b.personalization!=='object'||Object.values(b.personalization).some(x=>typeof x!=='string'))) fail('Personalização inválida.');
  const subtotal=b.items.reduce((sum,i)=>sum+product(i),0);
  const coupon=b.summary?.couponCode||'';
  if(coupon && !Object.hasOwn(COUPONS,coupon)) fail('Cupom inválido.');
  const fee=b.summary?.deliveryCents;
  if(!Number.isSafeInteger(fee)||fee<0||fee>100000||((b.service==='Retirada'||coupon==='FRETEGRATIS')&&fee)) fail('Frete inválido.');
  if(typeof b.paymentMethod!=='string' || !/^(Pix|Cartão)( · restante: (Pix|Cartão|Dinheiro))?$/.test(b.paymentMethod)) fail('Pagamento inválido.');
  const discount=subtotal*((COUPONS[coupon]||0)/100);
  const pix=b.paymentMethod.startsWith('Pix')?(subtotal-discount)*0.03:0;
  const value=subtotal-discount-pix+fee/100;
  const {totalCents:total,depositCents:deposit}=splitAmount(value);
  if(total!==b.totalCents || deposit!==b.summary.depositCents || Math.round(pix*100)!==b.summary.pixDiscountCents
    ||Math.round(discount*100)!==b.summary.couponDiscountCents) fail('Confira o total e o sinal.');
  const flags=[];
  if(urgent) flags.push('Menos de 72 h — autorizar exceção');
  if(!agenda?.connected || !Array.isArray(agenda.busy)) flags.push('Agenda indisponível');
  else if(agenda.busy.some(w=>Date.parse(w.start)<=Date.parse(at)&&Date.parse(w.end)>Date.parse(at))) flags.push('Conflito na agenda');
  if(b.service==='Entrega') flags.push('Conferir endereço e frete');
  flags.push('Validar disponibilidade e personalização');
  const details=JSON.stringify({items:b.items,paymentMethod:b.paymentMethod,summary:b.summary,personalization:b.personalization});
  if(details.length>30000) fail('Pedido muito longo.');
  const code=simulation?'SIM-'+digest(user.uid+':'+simulation.requestId).slice(0,24):'T-'+digest(JSON.stringify([user.uid,at,name,phone,b.service,address,details])).slice(0,20);
  const fingerprint=simulation?digest(JSON.stringify([name,phone,at,b.service,address,details,simulation.attachments])):null;
  const [existing]=await sql('SELECT code,source,event_at,details FROM orders WHERE code=?',code);
  if(existing){
    if(simulation&&(existing.source!==simulation.source||existing.event_at!==at||(JSON.parse(existing.details).intakeFingerprint&&JSON.parse(existing.details).intakeFingerprint!==fingerprint)))fail('Simulação já utilizada com outros dados.',409);
    return code;
  }
  const customerId=await captureProfile(sql,{name,phone,address,actor:user.uid});
  const merged={...JSON.parse(details),customerId,...(simulation?{simulation:true,intakeFingerprint:fingerprint,incomingAttachments:simulation.attachments}: {})};
  if(simulation)flags.unshift('SIMULAÇÃO — nenhum cliente ou WhatsApp real');
  if(simulation?.attachments?.some(a=>a.kind==='payment'))flags.push('Comprovante simulado não representa pagamento recebido');
  await sql(`INSERT INTO orders(code,uid,source,name,phone,event_at,service,address,details,total,deposit,review,actor)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING`,code,simulation?null:user.uid,simulation?.source||'site',name,phone,at,b.service,address,JSON.stringify(merged),total,deposit,flags.join(' • '),user.uid);
  return code;
}

// Fixture local: representa um pedido estruturado após a coleta. Não lê mensagens nem chama a Meta.
export async function simulateIntake(sql,user,input,now=Date.now()){
  if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);
  if(!['whatsapp','site'].includes(input.channel)||typeof input.requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(input.requestId))fail('Simulação inválida.');
  const group=sweetGroups.find(g=>g.items.some(i=>i.id==='brigadeiro'));
  const item=group?.items.find(i=>i.id==='brigadeiro'),wrapper=wrapperOptions.find(w=>w.value==='Branca');
  if(!group||!item||!wrapper)fail('Catálogo de simulação indisponível.',503);
  const quantity=100,subtotal=quantity*(group.hundredPrice/100+wrapper.fee/25),pix=subtotal*.03;
  const price=subtotal-pix;
  const order={name:'Cliente fictício — entrada automática',phone:'31900000000',service:'Retirada',address:'',
    eventDate:input.date,eventTime:'15:00',items:[{id:item.id,name:item.name,type:group.type,quantity,variant:group.name+' · Forminha '+wrapper.value,totalCents:Math.round(subtotal*100)}],
    personalization:{manual:'Referência de decoração fictícia recebida no atendimento.'},paymentMethod:'Pix',totalCents:Math.round(price*100),
    summary:{deliveryCents:0,couponDiscountCents:0,pixDiscountCents:Math.round(pix*100),depositCents:Math.round(price*.6*100)}};
  const attachments=[{kind:'reference',status:'simulated',label:'Foto de referência (simulada)'},{kind:'payment',status:'simulated',label:'Comprovante Pix (simulado; não verificado)'}];
  return {code:await storeIntake(sql,user,order,null,now,{requestId:input.requestId,source:input.channel+'-simulacao',attachments})};
}

export async function saveConversationIntake(sql,user,order,requestId,now=Date.now()){
  if(user?.role!=='admin'||typeof requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(requestId))fail('Simulação inválida.',403);
  return storeIntake(sql,user,order,null,now,{requestId,source:'whatsapp-simulacao',attachments:[]});
}

// Checkout real do site em ambiente privado, sem qualquer integração externa.
// A sessão de admin autoriza teste, não é convertida em uma conta de cliente.
export async function receiveWebsiteTest(sql,user,b,now=Date.now()){
 if(!['admin','cliente'].includes(user?.role))fail('Acesso exclusivo de contas autorizadas.',403);
 if(b?.testCheckout!==true)fail('Confirme que este é um pedido fictício.');
 const {at,urgent}=appointment(b.eventDate,b.eventTime,now);
 if(urgent)fail('Pedidos pelo site precisam de no mínimo 72 horas de antecedência.');
 if(await isCalendarBlocked(sql,at))fail('Horário bloqueado na agenda de testes. Escolha outro horário.',409);
 if(b.service!=='Retirada'||b.summary?.deliveryCents!==0||b.summary?.couponCode==='FRETEGRATIS')fail('Nesta fase, teste apenas retirada sem frete.');
 if(!Array.isArray(b.items)||b.items.length===0||b.items.some(i=>!i||typeof i.id!=='string'||typeof i.name!=='string'||typeof i.variant!=='string'))fail('Confira os itens.');
 const name='Cliente fictício — checkout',phone='31900000000';
 if(b.name!==name||String(b.phone||'').replace(/\D/g,'')!==phone)fail('Use o cadastro fictício preenchido pelo site.');
 const allowed=['phrase','age','decoration','colors','wrappers'];
 const personalization=Object.fromEntries(allowed.map(k=>[k,typeof b.personalization?.[k]==='string'?b.personalization[k].slice(0,500):'']));
 const order={name,phone,service:'Retirada',address:'',eventDate:b.eventDate,eventTime:b.eventTime,
  items:b.items.map(({id,name,variant,type,quantity,totalCents})=>({id,name,variant,type,quantity,totalCents})),
  paymentMethod:b.paymentMethod,personalization,totalCents:b.totalCents,
  summary:{couponCode:b.summary?.couponCode||'',deliveryCents:0,couponDiscountCents:b.summary?.couponDiscountCents,pixDiscountCents:b.summary?.pixDiscountCents,depositCents:b.summary?.depositCents}};
 // Reenvio idêntico tem o mesmo código mesmo após falha de resposta.
 const requestId=digest(JSON.stringify(order)).slice(0,36);
 return storeIntake(sql,user,order,null,now,{requestId,source:'site-simulacao',attachments:[]});
}


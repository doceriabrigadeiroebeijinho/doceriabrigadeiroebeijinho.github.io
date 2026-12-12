import {fail,digest} from './store.mjs';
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

function product(item) {
  const {id,quantity:q,name,variant:v,type}=item;
  if(!Number.isSafeInteger(q)||q<1||q>10000||typeof v!=='string'||v.length>500) fail('Item inválido.');
  const group=sweetGroups.find(g=>g.type===type && g.items.some(s=>s.id===id && s.name===name));
  const cake=cakeSizeCatalog.find(c=>type==='cake'&&c.id===id&&c.name===name);
  const gift=gifts.find(g=>type==='gift'&&g.id===id&&g.name===name);
  let price;
  if(group){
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
  if(Math.round(amount*100)!==item.totalCents) fail('Preço divergente. Atualize o carrinho.');
  return amount;
}

export async function receive(sql,user,b,agenda,now=Date.now()){
  if(user.role!=='cliente') fail('Use uma conta de cliente.',403);
  const {at,urgent}=appointment(b.eventDate,b.eventTime,now);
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
  const total=Math.round(value*100),deposit=Math.round(value*0.6*100);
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
  const code='T-'+digest(JSON.stringify([user.uid,at,name,phone,b.service,address,details])).slice(0,20);
  await sql(`INSERT INTO orders(code,uid,source,name,phone,event_at,service,address,details,total,deposit,review,actor)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING`,code,user.uid,'site',name,phone,at,b.service,address,details,total,deposit,flags.join(' • '),user.uid);
  return code;
}

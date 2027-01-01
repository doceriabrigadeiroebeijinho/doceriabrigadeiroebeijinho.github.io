import {digest,fail} from './store.mjs';
import {captureProfile,normalizePhone} from './intake-profile.mjs';
import {newPermission,waChoice} from './wa-permissions.mjs';
import {appointment,catalogAmount} from './orders.mjs';
import {COUPONS} from '../app/catalogo/opcoes';
const amount=(x,max=100000000)=>{
 if(!Number.isSafeInteger(x)||x<0||x>max)fail('Confira os valores do pedido.');
 return x;
};
function field(x,max,required=false){
 if(x==null&&!required)return '';
 if(typeof x!=='string'||x.trim().length>max||required&&!x.trim())fail('Confira os dados do pedido.');
 return x.trim();
}
export function websiteOrder(b,code,now=Date.now()){
 if(!/^BB-\d{6,24}$/.test(code))fail('Código inválido. Atualize a página.');
 const {at,urgent}=appointment(b.eventDate,b.eventTime,now);
 if(urgent)fail('Pedidos pelo site precisam de no mínimo 72 horas de antecedência.');
 const name=field(b.name,120,true),phone=normalizePhone(b.phone),service=b.service;
 if(!['Retirada','Entrega'].includes(service))fail('Selecione entrega ou retirada.');
 const address=service==='Entrega'?field(b.address,500,true):'';
 if(!Array.isArray(b.items)||!b.items.length||b.items.length>100)fail('Confira os itens.');
 let checkCatalog=false;
 const items=b.items.map(i=>{
  const quantity=amount(i?.quantity,10000),totalCents=amount(i?.totalCents);
  if(!quantity||!totalCents)fail('Confira a quantidade e o preço.');
  const item={id:field(i.id,150),type:field(i.type,80),name:field(i.name,200,true),variant:field(i.variant,1200),quantity,totalCents};
  if(/^ano-novo-/i.test(item.id)||/^Ano Novo\s*·/i.test(item.name))fail('As encomendas de Ano Novo foram encerradas. Remova os itens do catálogo especial.');
  try{if(Math.round(catalogAmount(item)*100)!==totalCents)checkCatalog=true}catch{checkCatalog=true}
  return item;
 });
 const paymentMethod=field(b.paymentMethod,100,true);
 if(!/^(Pix|Cartão)( · restante: (Pix|Cartão|Dinheiro))?$/.test(paymentMethod))fail('Confira o pagamento.');
 const p=b.summary||{},couponCode=field(p.couponCode,40);
 if(couponCode&&!Object.hasOwn(COUPONS,couponCode))fail('Confira o cupom.');
 const productsCents=amount(p.productsCents),deliveryCents=amount(p.deliveryCents,10000);
 if(Math.abs(productsCents-items.reduce((v,i)=>v+i.totalCents,0))>Math.floor(items.length/2))fail('Atualize os itens do carrinho.');
 if((service==='Retirada'||couponCode==='FRETEGRATIS')&&deliveryCents)fail('Confira o frete.');
 const discount=productsCents*(COUPONS[couponCode]||0)/100;
 const pix=paymentMethod.startsWith('Pix')?(productsCents-discount)*.03:0;
 const total=amount(b.totalCents),deposit=amount(p.depositCents);
 if(!total||!deposit||deposit>total||p.totalCents!==total||Math.abs(amount(p.couponDiscountCents)-discount)>1||
 Math.abs(amount(p.pixDiscountCents)-pix)>1||Math.abs(productsCents-discount-pix+deliveryCents-total)>1||Math.abs(deposit-total*.6)>1)fail('Atualize o carrinho e confira os valores.');
 const summary={productsCents,couponCode,couponDiscountCents:p.couponDiscountCents,pixDiscountCents:p.pixDiscountCents,deliveryCents,totalCents:total,depositCents:deposit,balanceCents:total-deposit,balancePaymentMethod:field(p.balancePaymentMethod,40)};
 const personalization=Object.fromEntries(['phrase','age','decoration','colors','wrappers'].map(k=>[k,field(b.personalization?.[k],1200)]));
 const choice=waChoice(b);
 const details={items,personalization,paymentMethod,summary,...(b.waUpdates===true?{waUpdates:true}:{}),
   ...(b.waChoice!=null?{waChoice:choice}:{})};
 const fingerprint=digest(JSON.stringify([code,name,phone,at,service,address,details]));
 const review=[checkCatalog?'Conferir preços e opções com o catálogo':'Conferir itens e personalização',service==='Entrega'?'Validar endereço e frete':'','Conferir agenda e recebimento'].filter(Boolean).join(' · ');
 return {code,name,phone,at,service,address,total,deposit,review,details,fingerprint,choice};
}
export async function recordWebsite(sql,o){
 const {code,name,phone,at,service,address,total,deposit,review,details,fingerprint}=o;
 const customerId=await captureProfile(sql,{name,phone,address,actor:'site'});
 const permission=await newPermission(sql,{id:customerId,phone},o.choice,'site',Date.now());
 const stored={...details,waUpdates:undefined,...permission,customerId,fingerprint};
 const rows=await sql(`INSERT INTO orders(code,source,name,phone,event_at,service,address,details,total,deposit,review,stage,actor)
 SELECT ?,'site',?,?,?,?,?,?,?,?,?,'analise','site' WHERE NOT EXISTS (SELECT 1 FROM legacy_archive WHERE code=?)
 ON CONFLICT(code) DO NOTHING RETURNING code`,code,name,phone,at,service,address,JSON.stringify(stored),total,deposit,review,code);
 if(!rows.length){
  const [old]=await sql("SELECT json_extract(details,'$.fingerprint') AS hash FROM orders WHERE code=? AND source='site'",code);
  if(old?.hash!==fingerprint)fail('Código já utilizado. Atualize o carrinho antes de enviar.',409);
  return false;
 }
 return true;
}
export async function backupResult(sql,o,status){
 await sql('INSERT INTO site_receipts(code,fingerprint,backup) VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET backup=excluded.backup WHERE site_receipts.fingerprint=excluded.fingerprint',o.code,o.fingerprint,status);
}

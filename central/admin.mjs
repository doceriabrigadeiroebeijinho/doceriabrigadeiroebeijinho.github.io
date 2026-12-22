import {confirmDelivery} from './delivery-review.mjs';
import {cutoverAction} from './cutover.mjs';
import {reviewAction} from './reconciliation.mjs';
import {randomUUID} from 'node:crypto';
import {fail,digest,live,localCourier,LOCAL_COURIER_UID} from './store.mjs';
import {configureCourier,courierDefaults} from './courier.mjs';
import {appointment,simulateIntake} from './orders.mjs';
import {conversationAction} from './conversation.mjs';
import {comandaAction} from './comandas.mjs';
import {migrationAction} from './migration.mjs';
import {calendarAction} from './calendar-sync.mjs';
import {period} from './planner.mjs';
import {requireInvitation} from './auth.mjs';
import {ensurePermissions,newPermission,setPreference,showPermissionState,waChoice} from './wa-permissions.mjs';

const adminOnly=user=>{if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);};
const clean=(v,max,required=false)=>{
  if(v==null&&!required)return '';
  if(typeof v!=='string'||v.trim().length>max|| (required&&!v.trim()))fail('Confira os campos obrigatórios e o tamanho dos dados.');
  return v.trim();
};
const cents=(n,min=0,max=100000000)=>{if(!Number.isSafeInteger(n)||n<min||n>max)fail('Valor inválido.');return n;};
const phoneNumber=v=>{
  const p=clean(v,30,true).replace(/\D/g,'');
  const full=p.length===10||p.length===11?'55'+p:p;
  if(!/^55[1-9]\d{9,10}$/.test(full))fail('Informe um telefone brasileiro válido com DDD.');
  return full;
};
const dateOnly=v=>{
  if(!v)return '';
  if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v||v>new Date().toISOString().slice(0,10))fail('Data de nascimento inválida.');
  return v;
};
function clientData(b){
  const name=clean(b.name,120,true),phone=phoneNumber(b.phone),email=clean(b.email,254).toLowerCase();
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))fail('Confira o e-mail.');
  return [name,phone,email,clean(b.address,500),dateOnly(b.birthday),clean(b.note,500)];
}

export async function adminOverview(sql,user){
  adminOnly(user);
  await ensurePermissions(sql);
  const [customers,totals,ledger,accounts]=await Promise.all([
    sql("SELECT c.*,p.consent_at AS waSavedAt, (SELECT COUNT(*) FROM orders o WHERE json_extract(o.details,'$.customerId')=c.id) AS order_count FROM customer_profiles c LEFT JOIN wa_customer_permissions p ON p.customer_id=c.id AND p.revoked_at IS NULL ORDER BY c.name COLLATE NOCASE,c.id LIMIT 500"),
    sql("SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS total, COALESCE(SUM(paid),0) AS received, COALESCE(SUM(total-paid),0) AS balance, COALESCE(SUM(CASE WHEN deposit>paid THEN deposit-paid ELSE 0 END),0) AS deposit_due FROM orders WHERE stage!='cancelado'"),
    sql(`WITH movements AS (SELECT code,version,actor,note,created_at,paid,
      paid-LAG(paid,1,0) OVER(PARTITION BY code ORDER BY version) AS delta FROM history)
      SELECT * FROM movements WHERE delta!=0 ORDER BY created_at DESC,code,version DESC LIMIT 100`),
    sql("SELECT p.uid,p.email,p.role,(SELECT COUNT(*) FROM orders o WHERE o.uid=p.uid) AS customer_orders,(SELECT COUNT(*) FROM orders o WHERE o.driver=p.uid AND o.stage NOT IN ('concluido','cancelado')) AS active_deliveries FROM people p WHERE p.role IN ('cliente','entregador') ORDER BY p.email LIMIT 500")
  ]);
  await showPermissionState(sql,customers).catch(()=>{});
  return {customers,totals:totals[0],ledger,accounts:accounts.filter(a=>a.uid!==LOCAL_COURIER_UID),courier:await localCourier(sql),courierDefaults:courierDefaults()};
}

/** @param {any} sql @param {any} user @param {any} b @param {number} [now] @param {((cep:string,number:string)=>Promise<any>)|null} [quoteProvider] */
export async function adminAction(sql,user,b,now=Date.now(),quoteProvider=null){
  adminOnly(user);
  if(b.action==='migracaoEntregue')return confirmDelivery(sql,user,b,now);
  if(['migracaoInventario','migracaoComparar'].includes(b.action))return cutoverAction(sql,user,b,now);
  if(['conferenciaListar','conferenciaSalvar'].includes(b.action))return reviewAction(sql,user,b);
  if(['calendarioSimular','calendarioBloquear','calendarioDesbloquear','calendarioSincronizar'].includes(b.action))return calendarAction(sql,user,b);
  if(['comandaCopiar','comandaLer'].includes(b.action))return comandaAction(sql,user,b);
  if(['migracaoListar','migracaoDetalhe','migracaoPreparar','migracaoPreparados','migracaoLote','migracaoResumo'].includes(b.action))return migrationAction(sql,user,b);
  if(['conversaSimular','conversaPendencias','conversaResolver'].includes(b.action))return conversationAction(sql,user,b,now,quoteProvider);
  if(b.action==='simularEntrada')return simulateIntake(sql,user,b,now);
  if(b.action==='agendaConsultar'){
    let range;
    try{range=period(b.date,b.view);}catch{fail('Confira o período da agenda.');}
    const rows=await sql("SELECT code,source,name,event_at,service,details,stage,version FROM orders WHERE event_at>=? AND event_at<? ORDER BY event_at,code LIMIT 1001",range.start,range.end);
    return {range,orders:rows.slice(0,1000),truncated:rows.length>1000};
  }
  if(b.action==='entregadorConfigurar')return configureCourier(sql,user,b);
  if(b.action==='entregadorAcesso'){
    const uid=clean(b.uid,128,true);
    if(b.checked!==true||!['ativar','desativar'].includes(b.operation))fail('Confirme a alteração de acesso.');
    const [account]=await sql('SELECT uid,email,role FROM people WHERE uid=?',uid);
    const activate=b.operation==='ativar';
    if(!account||account.role!==(activate?'cliente':'entregador')||uid===user.uid||uid===LOCAL_COURIER_UID)fail('Conta indisponível para esta alteração.',409);
    if(activate)requireInvitation(account.email);
    const rows=await sql(activate
      ?"UPDATE people SET role='entregador' WHERE uid=? AND role='cliente' AND NOT EXISTS(SELECT 1 FROM orders WHERE uid=people.uid) RETURNING uid"
      :"UPDATE people SET role='cliente' WHERE uid=? AND role='entregador' AND NOT EXISTS(SELECT 1 FROM orders WHERE driver=people.uid AND stage NOT IN ('concluido','cancelado')) RETURNING uid",uid);
    if(!rows.length)fail(activate?'Conta vinculada a encomendas ou alterada. Use uma conta exclusiva para entregas.':'Há entregas em aberto ou a conta foi alterada. Reatribua ou conclua antes de remover o acesso.',409);
    return {uid:rows[0].uid,role:activate?'entregador':'cliente'};
  }
  if(b.action==='clienteSalvar'){
    const values=clientData(b);
    if(b.waPreference==='grant'&&(!b.waConfirmedPhone||phoneNumber(b.waConfirmedPhone)!==values[1]))
      fail('Confirme o WhatsApp autorizado pelo cliente.');
    if(['grant','revoke'].includes(b.waPreference))await ensurePermissions(sql);
    const duplicate=await sql('SELECT id FROM customer_profiles WHERE phone=? AND name=? COLLATE NOCASE AND id!=?',values[1],values[0],b.id||'');
    if(duplicate.length)fail('Cliente já cadastrado. Selecione o registro existente.',409);
    if(b.id){
      if(!Number.isSafeInteger(b.version))fail('Atualize o cadastro.',409);
      const rows=await sql('UPDATE customer_profiles SET name=?,phone=?,email=?,address=?,birthday=?,note=?,actor=?,version=version+1,updated_at=unixepoch() WHERE id=? AND version=? RETURNING id',...values,user.uid,b.id,b.version);
      if(!rows.length)fail('Cadastro alterado. Atualize a lista.',409);
      await setPreference(sql,b.id,values[1],b.version+1,b.waPreference,now);
      return {id:rows[0].id};
    }
    const id=randomUUID();
    const rows=await sql('INSERT INTO customer_profiles(id,name,phone,email,address,birthday,note,actor) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING RETURNING id',id,...values,user.uid);
    if(!rows.length)fail('Cliente já cadastrado. Atualize a lista.',409);
    await setPreference(sql,id,values[1],0,b.waPreference,now);
    return {id};
  }

  if(b.action==='pedidoCriar'||b.action==='pedidoEditar'){
    const edit=b.action==='pedidoEditar';
    if(edit&&!Number.isSafeInteger(b.version))fail('Atualize a lista.',409);
    const [old]=edit?await sql('SELECT * FROM orders WHERE code=? AND version=?',clean(b.code,100,true),b.version):[];
    if(edit&&(!Number.isSafeInteger(b.version)||!old))fail('Pedido alterado. Atualize a lista.',409);
    if(edit&&(!['analise','entrada','confirmado'].includes(old.stage)||old.driver))fail('Pedido em execução, concluído, cancelado ou com entregador atribuído: edição bloqueada.',409);
    const reason=clean(b.reason,250,true);
    if(edit&&old.stage==='confirmado'&&b.checked!==true)fail('Confirme a revisão da data, disponibilidade e valores.');
    const customerId=clean(b.customerId,100,true);
    const [customer]=await sql('SELECT id,name,phone,address FROM customer_profiles WHERE id=?',customerId);
    if(!customer)fail('Selecione um cliente cadastrado.',404);
    if(edit&&old.uid&&(old.phone.replace(/\D/g,'').replace(/^55(?=\d{10,11}$)/,'')!==customer.phone.slice(2) || old.name.trim().toLowerCase()!==customer.name.trim().toLowerCase()))fail('Pedido de conta autenticada: não altere a titularidade do cliente.',409);
    let at,urgent;
    try{({at,urgent}=appointment(b.eventDate,b.eventTime,now));}
    catch(e){
      if(e.status===400&&e.message==='Informe uma data futura válida.'){
        const clock=new Date(now).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'});
        const entered=typeof b.eventDate==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(b.eventDate)?b.eventDate.split('-').reverse().join('/'):'inválida';
        fail('Confira a data futura: '+entered+' às '+b.eventTime+'. Data e hora do servidor (Brasília): '+clock+'.');
      }
      throw e;
    }
    if(!['Entrega','Retirada'].includes(b.service))fail('Confira o atendimento.');
    const address=b.service==='Entrega'?clean(b.address,500,true):'';
    if(!Array.isArray(b.items)||!b.items.length||b.items.length>60)fail('Informe de 1 a 60 itens.');
    const items=b.items.map(i=>{
      if(!i||!Number.isSafeInteger(i.quantity)||i.quantity<1||i.quantity>10000)fail('Quantidade inválida.');
      const unitCents=cents(i.unitCents,1,10000000);
      return {name:clean(i.name,150,true),variant:clean(i.variant,500),quantity:i.quantity,unitCents,totalCents:cents(i.quantity*unitCents,1)};
    });
    const productsCents=cents(items.reduce((sum,i)=>sum+i.totalCents,0),1);
    const deliveryCents=cents(b.deliveryCents??0,0,100000),discount=cents(b.discountCents??0,0,productsCents);
    if(b.service==='Retirada'&&deliveryCents)fail('Retirada não possui taxa de entrega.');
    const total=cents(productsCents+deliveryCents-discount,1),deposit=Math.round(total*0.6);
    const method=clean(b.paymentMethod,60,true);
    if(!['Pix','Cartão','Dinheiro','Outro','Não definido'].includes(method))fail('Forma de pagamento inválida.');
    const review=[urgent?'Menos de 72 h — autorizar exceção':'',b.service==='Entrega'?'Conferir endereço e frete':'','Conferir agenda, personalização e preço manual'].filter(Boolean).join(' • ');
    const prior=old?JSON.parse(old.details):{};
    // A saved permission is copied only on creation. Editing cannot upgrade old consent.
    const same=edit && old.phone===customer.phone && prior.customerId===customerId;
    const choice=waChoice(b);
    const explicit=['once','profile'].includes(choice)&&b.waConfirmedPhone===customer.phone;
    if(!explicit&&['once','profile'].includes(choice)&&!edit)fail('O telefone mudou. Confira a autorização do cliente.',409);
    const keep=same&&(b.waChoice==='keep'||(b.waChoice==null&&b.waUpdates!==false));
    const clear={waUpdates:undefined,waConsentAt:undefined,waConsentBy:undefined,waChoice:undefined,waGrant:undefined};
    const permission=edit
      ? keep?{}:explicit?{...clear,...await newPermission(sql,customer,'once','equipe',now)}:clear
      : {...(b.waChoice!=null?{waChoice:choice}:{}),...await newPermission(sql,customer,choice,'equipe',now)};
    const details=JSON.stringify({...prior,...permission,...(!edit&&live()?{googleManual:1}:{}),customerId,items,paymentMethod:method,
      personalization:{...prior.personalization,manual:clean(b.personalization,1000)},summary:{productsCents,deliveryCents,couponDiscountCents:discount,pixDiscountCents:0,
      totalCents:total,depositCents:deposit,balanceCents:total-deposit},manualPricing:true});
    if(details.length>45000)fail('Pedido muito longo.');
    if(edit){
      if(total<old.paid || (old.stage==='confirmado'&&deposit>old.paid))fail('O novo total ou sinal não é compatível com os pagamentos já registrados.',409);
      // Se o orçamento ainda não foi confirmado, a revisão precisa ser refeita.
      // Não rebaixe uma encomenda com sinal parcial; ela precisa ser conferida antes de editar.
      if(old.stage!=='confirmado'&&old.paid>0)fail('Pedido com pagamento parcial: conclua a conferência financeira antes de editar.',409);
      const nextStage=old.stage==='confirmado'?'confirmado':'analise';
      const rows=await sql('UPDATE orders SET name=?,phone=?,event_at=?,service=?,address=?,details=?,total=?,deposit=?,review=?,stage=?,actor=?,note=?,version=version+1 WHERE code=? AND version=? RETURNING code',
        customer.name,customer.phone,at,b.service,address,details,total,deposit,review,nextStage,user.uid,'Edição administrativa: '+reason,old.code,old.version);
      if(!rows.length)fail('Pedido alterado. Atualize a lista.',409);
      return {code:old.code};
    }
    const key=clean(b.requestId,80,true);
    if(!/^[a-f0-9-]{36}$/i.test(key))fail('Identificador de solicitação inválido.');
    const code='M-'+digest(user.uid+':'+key).slice(0,24);
    const result=await sql("INSERT INTO orders(code,source,name,phone,event_at,service,address,details,total,deposit,review,actor,note) VALUES(?,'manual',?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(code) DO NOTHING RETURNING code",
      code,customer.name,customer.phone,at,b.service,address,details,total,deposit,review,user.uid,'Cadastro manual: '+reason);
    if(!result.length){
      const [existing]=await sql('SELECT * FROM orders WHERE code=?',code);
      // Comparing a retry must not depend on the current profile or a new timestamp.
      const stable=value=>JSON.stringify(JSON.parse(value),(k,v)=>['waConsentAt','waConsentBy','waGrant','waUpdates'].includes(k)?undefined:v);
      if(!existing||stable(existing.details)!==stable(details)||existing.event_at!==at||existing.address!==address||existing.service!==b.service||existing.name!==customer.name||existing.phone!==customer.phone)fail('Solicitação já utilizada para outro pedido. Atualize a lista.',409);
    }
    return {code};
  }

  if(b.action==='registrarPagamento'){
    const code=clean(b.code,100,true),amount=cents(b.amountCents,1),method=clean(b.method,30,true),reference=clean(b.reference,140);
    if(!['Pix','Cartão','Dinheiro','Outro'].includes(method)||b.checked!==true||!Number.isSafeInteger(b.version))fail('Confirme o recebimento efetivo, a forma e o valor.');
    const [row]=await sql('SELECT * FROM orders WHERE code=? AND version=?',code,b.version);
    if(!row||!['entrada','confirmado','pronto','rota','concluido','ocorrencia'].includes(row.stage))fail('Pedido indisponível para pagamento.',409);
    const paid=row.paid+amount;
    if(paid>row.total)fail('Valor maior que o saldo pendente.');
    const stage=row.stage==='entrada'&&paid>=row.deposit?'confirmado':row.stage;
    const rows=await sql('UPDATE orders SET paid=?,stage=?,actor=?,note=?,version=version+1 WHERE code=? AND version=? RETURNING code',
      paid,stage,user.uid,'Pagamento '+method+(reference?' · '+reference:''),code,b.version);
    if(!rows.length)fail('Pedido alterado. Atualize a lista.',409);
    return {code,paid,stage};
  }
  fail('Operação desconhecida.');
}


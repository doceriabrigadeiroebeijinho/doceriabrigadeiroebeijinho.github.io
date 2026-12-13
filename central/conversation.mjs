import {fail,digest} from './store.mjs';
import {appointment,catalogAmount,saveConversationIntake} from './orders.mjs';
import {sweetGroups,cakeSizeCatalog} from '../app/catalogo/dados';
import {wrapperOptions,cakeDecorationOptions} from '../app/catalogo/opcoes';
import {validDay,todayBH,shiftDay} from './planner.mjs';
import {fixtureQuote,validateQuote} from './shipping.mjs';
const norm=v=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase();
const eq=(a,b)=>norm(a)===norm(b);
const money=c=>(c/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const find=(arr,v)=>arr.find(x=>eq(x,v));
const types=['Bolo','Docinhos','Bombons'];
const tiers={Classico:'Clássico',Especial:'Especial',Gourmet:'Gourmet'};
const shop='https://doceriabrigadeiroebeijinho.com.br/';
const steps={
  category:()=>['Olá! Sou o atendimento de teste da Brigadeiro & Beijinho. O que você deseja encomendar?',types],
  cake:d=>['Qual o tamanho do bolo?',cakeSizeCatalog.map(c=>c.name)],
  mass:()=>['Qual a massa?',['Branca','Chocolate','Cacau Black']],
  tier:()=>['Qual a categoria do recheio?',['Clássico','Especial','Gourmet']],
  filling:d=>['Qual recheio você prefere?', [...cakeSizeCatalog.find(c=>c.id===d.cake).fillings[d.tier]]],
  decoration:d=>['Qual decoração?',['Sem adicional',...cakeDecorationOptions.filter(o=>o.id!=='avaliar').map(o=>o.label),'Outra decoração']],
  sweet:d=>['Qual sabor?',sweetGroups.filter(g=>g.type===d.kind).flatMap(g=>g.items.map(i=>i.name))],
  quantity:()=>['Quantas unidades? Os doces e bombons são vendidos em múltiplos de 25.',['25','50','100']],
  wrapper:()=>['Qual forminha?',wrapperOptions.map(w=>w.value)],
  more:()=>['Deseja acrescentar outro produto?',['Sim','Não']],
  name:()=>['Qual nome fictício para a encomenda?',[]],
  date:()=>['Para qual data? Informe dia/mês/ano ou use amanhã.',['Daqui a 7 dias']],
  time:()=>['Qual horário? Use intervalos de 30 minutos.',['08:00','10:00','15:00']],
  service:()=>['Será entrega ou retirada?',['Entrega','Retirada']],
  cep:()=>['Qual CEP da entrega? Na simulação, use 00000-000. No modo público, informe apenas o CEP de um estabelecimento público.',['00000-000']],
  address:()=>['Qual o número do endereço? Na simulação, use 10.',['10']],
  confirmAddress:d=>['Endereço: '+d.quote.address+'\nFrete '+(d.quote.mode==='fixture'?'simulado':'calculado')+': '+money(d.quote.feeCents)+' ('+d.quote.oneWayKm.toFixed(1)+' km de ida). Está correto?',['Confirmar endereço','Corrigir endereço']],
  complement:()=>['Tem complemento ou ponto de referência? Use somente dados fictícios.',['Sem complemento']],
  payment:()=>['Qual forma de pagamento?',['Pix','Cartão']],
  note:()=>['Alguma personalização ou observação?',['Sem observações','Tenho foto de referência']],
  review:d=>[summary(d)+'\nOs valores são uma estimativa do catálogo de testes. A disponibilidade e o pagamento precisam ser conferidos. Posso registrar a solicitação?',['Confirmar','Corrigir','Falar com atendente']]
};
function summary(d){
  const items=d.items||[],subtotal=items.reduce((s,i)=>s+catalogAmount(i),0);
  const pix=d.payment==='Pix'?subtotal*.03:0,price=subtotal-pix+(d.quote?.feeCents||0)/100;
  const total=Math.round(price*100),deposit=Math.round(price*.6*100);
  return ['Resumo da solicitação:',...items.map(i=>i.quantity+' × '+i.name+' — '+i.variant),
    'Data: '+(d.date||'não informada')+' '+(d.time||''),'Atendimento: '+(d.service||'não informado'),
    'Produtos: '+money(Math.round(subtotal*100)),...(pix?['Desconto Pix: '+money(Math.round(pix*100))]:[]),
    'Frete: '+money(d.quote?.feeCents||0),'Total: '+money(total),'Sinal de 60%: '+money(deposit),'Restante: '+money(total-deposit)].join('\n');
}
function draftOrder(d){
  const subtotal=d.items.reduce((s,i)=>s+catalogAmount(i),0),pix=d.payment==='Pix'?subtotal*.03:0,fee=d.quote?.feeCents||0,price=subtotal-pix+fee/100;
  return {name:'Simulação — '+d.name,phone:'31900000000',service:d.service,address:d.service==='Entrega'?[d.quote.address,d.complement].filter(Boolean).join(' · '):'',eventDate:d.date,eventTime:d.time,
    items:d.items.map(i=>({...i,totalCents:Math.round(catalogAmount(i)*100)})),paymentMethod:d.payment,
    personalization:{manual:d.note||''},totalCents:Math.round(price*100),
    summary:{deliveryCents:fee,couponDiscountCents:0,pixDiscountCents:Math.round(pix*100),depositCents:Math.round(price*.6*100),...(d.quote?{shippingQuote:{mode:d.quote.mode,oneWayKm:d.quote.oneWayKm,feeCents:fee}}:{})}};
}
function dateValue(v,now){
  const n=norm(v);
  if(n==='amanha')return shiftDay(todayBH(new Date(now)),1);
  if(n==='hoje')return todayBH(new Date(now));
  if(n==='daqui a 7 dias')return shiftDay(todayBH(new Date(now)),7);
  const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v);
  return m?m[3]+'-'+m[2]+'-'+m[1]:v;
}
function faq(n){
  if(/^(qual (o )?prazo\??|prazo\??|antecedencia\??)$/.test(n))return 'Solicitamos antecedência mínima de 72 horas. Prazos menores precisam de autorização da equipe.';
  if(/^(como (funciona|pagar)( o pagamento)?\??|pagamento\??|qual (o )?sinal\??|quanto (de|e o) sinal\??)$/.test(n))return 'A entrada é de 60% e o restante corresponde a 40%. O Pix tem 3% de desconto sobre os produtos. O comprovante não confirma sozinho o recebimento.';
  if(/^(cardapio|catalogo|site|ver cardapio)\??$/.test(n))return 'Confira o catálogo em '+shop;
  return '';
}
export function replayConversation(messages,now=Date.now(),quotes={}){
  if(!Array.isArray(messages)||messages.length>40||messages.some(v=>typeof v!=='string'||!v.trim()||v.length>500))fail('Conversa de teste inválida.');
  let step='category',status='collecting',reason='',d={items:[]};
  const transcript=[];
  const say=(text,options=[])=>transcript.push({role:'assistant',text,options});
  const ask=()=>say(...steps[step](d));
  const handoff=r=>{status='handoff';reason=r;say('Vou encaminhar sua solicitação para conferência da equipe. Motivo: '+r+'. Nenhum pagamento ou data foi confirmado.');};
  const invalid=()=>{say('Não consegui identificar essa opção. Pode escolher uma das alternativas ou pedir um atendente?');ask();};
  ask();
  for(const raw of messages){
    if(status!=='collecting')break;
    const v=raw.trim(),n=norm(v);
    transcript.push({role:'customer',text:v});
    if(/^(falar com atendente|atendente|humano|outra solicitacao|cancelar pedido|reclamacao)$/.test(n)){handoff('Atendimento humano solicitado');continue;}
    const answer=faq(n);
    if(answer){say(answer);ask();continue;}
    if(step==='category'){
      const type=find(types,v);
      if(!type){if(/^(presente|presentes|torta|tortas|chocotone|panetone)$/.test(n))handoff('Produto fora do fluxo automatizado de teste');else invalid();continue;}
      d.kind=type==='Bolo'?'cake':type==='Docinhos'?'sweet':'bonbon';step=d.kind==='cake'?'cake':'sweet';
    }else if(step==='cake'){
      const c=cakeSizeCatalog.find(c=>eq(c.name,v));if(!c){invalid();continue;}d.cake=c.id;step='mass';
    }else if(step==='mass'){
      const mass=find(['Branca','Chocolate','Cacau Black'],v);if(!mass){invalid();continue;}d.mass=mass;step='tier';
    }else if(step==='tier'){
      const tier=Object.keys(tiers).find(k=>eq(tiers[k],v));if(!tier){invalid();continue;}d.tier=tier;step='filling';
    }else if(step==='filling'){
      const c=cakeSizeCatalog.find(c=>c.id===d.cake),filling=find(c.fillings[d.tier],v);
      if(!filling){invalid();continue;}d.filling=filling;step='decoration';
    }else if(step==='decoration'){
      const c=cakeSizeCatalog.find(c=>c.id===d.cake);
      if(n==='outra decoracao'){handoff('Decoração personalizada precisa de avaliação');continue;}
      const option=cakeDecorationOptions.find(o=>o.id!=='avaliar'&&eq(o.label,v));
      if(n!=='sem adicional'&&!option){invalid();continue;}
      if(c.id==='corte'&&option){handoff('Bolo de corte não aceita decoração personalizada');continue;}
      const i={id:c.id,type:'cake',name:c.name,quantity:1,variant:c.subtitle+' · recheio '+tiers[d.tier]+' · massa '+d.mass.toLowerCase()+' · modelo chantilly · '+d.filling+' · '+(option?option.label:c.id==='corte'?'sem decoração personalizada':'sem decoração adicional')};
      catalogAmount(i);d.items.push(i);step='more';
    }else if(step==='sweet'){
      const g=sweetGroups.find(g=>g.type===d.kind&&g.items.some(i=>eq(i.name,v)));
      if(!g){invalid();continue;}d.group=g.id;d.sweet=g.items.find(i=>eq(i.name,v)).id;step='quantity';
    }else if(step==='quantity'){
      const q=Number(v);if(!/^\d{1,4}$/.test(v)||!Number.isSafeInteger(q)||q<25||q%25){invalid();continue;}d.quantity=q;step='wrapper';
    }else if(step==='wrapper'){
      const w=wrapperOptions.find(o=>eq(o.value,v));if(!w){invalid();continue;}
      const g=sweetGroups.find(g=>g.id===d.group),i=g.items.find(i=>i.id===d.sweet);
      const item={id:i.id,type:g.type,name:i.name,quantity:d.quantity,variant:g.name+' · Forminha '+w.value};
      catalogAmount(item);d.items.push(item);step='more';
    }else if(step==='more'){
      if(n==='sim'){if(d.items.length>=5){handoff('Mais de cinco itens na simulação');continue;}step='category';}
      else if(n==='nao')step='name';else{invalid();continue;}
    }else if(step==='name'){
      if(v.length<2||v.length>90||!/\p{L}/u.test(v)){invalid();continue;}d.name=v;step='date';
    }else if(step==='date'){
      const date=dateValue(v,now);
      if(!validDay(date)||date<todayBH(new Date(now))){say('Confira uma data de hoje em diante, no formato DD/MM/AAAA.');ask();continue;}d.date=date;step='time';
    }else if(step==='time'){
      const m=/^(\d{1,2})(?:h|:)(\d{2})?$/.exec(n),time=m?m[1].padStart(2,'0')+':'+(m[2]||'00'):v;
      let slot;try{slot=appointment(d.date,time,now);}catch(e){say(e.message);ask();continue;}d.time=time;
      if(slot.urgent){handoff('Prazo inferior a 72 horas');continue;}step='service';
    }else if(step==='service'){
      const service=find(['Entrega','Retirada'],v);if(!service){invalid();continue;}d.service=service;step=service==='Entrega'?'cep':'payment';
    }else if(step==='cep'){
      if(!/^\d{5}-?\d{3}$/.test(v)){invalid();continue;}d.cep=v.replace(/\D/g,'');step='address';
    }else if(step==='address'){
      if(!/^\d{1,6}[a-z]?$/i.test(v)){invalid();continue;}
      d.number=v.toUpperCase();const key=d.cep+':'+d.number;
      if(!Object.hasOwn(quotes,key)){status='quoting';break;}
      const q=quotes[key];
      if(q.error){handoff(q.error);continue;}
      d.quote=q;d.address=q.address;step='confirmAddress';
    }else if(step==='confirmAddress'){
      if(n==='corrigir endereco'){delete d.quote;delete d.address;step='cep';}
      else if(n==='confirmar endereco')step='complement';else{invalid();continue;}
    }else if(step==='complement'){
      if(v.length>100){invalid();continue;}
      d.complement=n==='sem complemento'?'':v;step='payment';
    }else if(step==='payment'){
      const method=find(['Pix','Cartão'],v);if(!method){invalid();continue;}d.payment=method;step='note';
    }else if(step==='note'){
      if(n==='tenho foto de referencia'){d.note='Foto de referência pendente de recebimento';handoff('Foto ainda não recebida; personalização precisa de conferência');continue;}
      d.note=n==='sem observacoes'?'':v;
      if(d.note){handoff('Personalização ou observação necessita de avaliação');continue;}step='review';
    }else if(step==='review'){
      if(n==='corrigir'){d={items:[]};step='category';say('Tudo bem, vamos montar novamente.');}
      else if(n==='confirmar'){status='ready';say('Solicitação registrada para análise. A encomenda só será confirmada após disponibilidade e sinal conferido.');continue;}
      else{invalid();continue;}
    }
    ask();
  }
  return {status,reason,step,transcript,draft:d,order:status==='ready'?draftOrder(d):null};
}
async function ensureHandoffs(sql){
  await sql("CREATE TABLE IF NOT EXISTS intake_sim_handoffs (id TEXT PRIMARY KEY, actor TEXT NOT NULL, reason TEXT NOT NULL, summary TEXT NOT NULL CHECK(json_valid(summary)), created_at INTEGER NOT NULL DEFAULT(unixepoch()), resolved INTEGER NOT NULL DEFAULT 0)");
}
export async function conversationAction(sql,user,b,now=Date.now(),quoteProvider=null){
  if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);
  if(b.action==='conversaPendencias'){
    const [table]=await sql("SELECT name FROM sqlite_master WHERE type='table' AND name='intake_sim_handoffs'");
    return {handoffs:table?await sql('SELECT id,reason,summary,created_at FROM intake_sim_handoffs WHERE actor=? AND resolved=0 ORDER BY created_at DESC LIMIT 100',user.uid):[]};
  }
  if(b.action==='conversaResolver'){
    if(typeof b.id!=='string'||!/^CHAT-[a-f0-9]{24}$/.test(b.id)||b.checked!==true)fail('Confirme a resolução da simulação.');
    await ensureHandoffs(sql);
    const r=await sql('UPDATE intake_sim_handoffs SET resolved=1 WHERE id=? AND actor=? RETURNING id',b.id,user.uid);
    if(!r.length)fail('Pendência indisponível.',404);
    return {resolved:true};
  }
  if(typeof b.requestId!=='string'||!/^[a-f0-9-]{36}$/i.test(b.requestId))fail('Simulação inválida.');
  const mode=b.shippingMode||'fixture';
  if(!['fixture','public'].includes(mode))fail('Modo de cotação inválido.');
  const quotes={};
  let r=replayConversation(b.messages,now,quotes);
  if(r.status==='quoting'){
    await sql("CREATE TABLE IF NOT EXISTS intake_sim_quotes (id TEXT PRIMARY KEY, actor TEXT NOT NULL, session TEXT NOT NULL, quote TEXT NOT NULL CHECK(json_valid(quote)), expires INTEGER NOT NULL)");
    // Limita consultas externas ao mesmo administrador; não armazena conversa nem endereço residencial.
    await sql("DELETE FROM intake_sim_quotes WHERE expires<?",Math.floor(now/1000)-86400);
    for(let i=0;i<4&&r.status==='quoting';i++){
      const {cep,number}=r.draft,key=cep+':'+number;
      const id=digest(JSON.stringify([user.uid,b.requestId,mode,key]));
      const [cached]=await sql("SELECT quote,expires FROM intake_sim_quotes WHERE id=? AND actor=?",id,user.uid);
      if(cached)quotes[key]=cached.expires<=Math.floor(now/1000)?{error:'Frete expirado. Inicie nova conversa para atualizar o orçamento.'}:JSON.parse(cached.quote);
      else{
        if(mode==='public'){
          if(b.publicAddressConfirmed!==true||!quoteProvider)fail('Use apenas um endereço público autorizado para o teste.',400);
          const bucket=Math.floor(now/600000),rateKey=digest('public-shipping:'+user.uid+':'+bucket);
          const [rate]=await sql('INSERT INTO attempts(key,n,expires) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET n=n+1 RETURNING n',rateKey,(bucket+1)*600);
          if(rate.n>5)fail('Limite de cinco consultas públicas em dez minutos.',429);
        }
        const raw=mode==='fixture'?fixtureQuote(cep,number):await quoteProvider(cep,number);
        const q=validateQuote(raw,mode);
        const rows=await sql('INSERT INTO intake_sim_quotes(id,actor,session,quote,expires) VALUES(?,?,?,?,?) ON CONFLICT(id) DO NOTHING RETURNING quote',id,user.uid,b.requestId,JSON.stringify(q),Math.floor(now/1000)+900);
        const [saved]=rows.length?rows:await sql('SELECT quote FROM intake_sim_quotes WHERE id=?',id);
        quotes[key]=JSON.parse(saved.quote);
      }
      r=replayConversation(b.messages,now,quotes);
    }
    if(r.status==='quoting')fail('Limite de correções de endereço nesta simulação. Inicie nova conversa.',409);
  }
  let code=null,handoff=null;
  if(r.status==='ready')code=await saveConversationIntake(sql,user,r.order,b.requestId,now);
  if(r.status==='handoff'){
    await ensureHandoffs(sql);
    handoff='CHAT-'+digest(user.uid+':'+b.requestId).slice(0,24);
    // Armazena resumo de teste, nunca a conversa integral.
    const d=r.draft,summary=JSON.stringify({items:d.items,name:d.name||'',date:d.date||'',time:d.time||'',service:d.service||'',cep:d.cep||'',address:d.address||'',number:d.number||'',note:d.note||'',inProgress:{kind:d.kind||'',cake:d.cake||'',mass:d.mass||'',tier:d.tier||'',filling:d.filling||''}});
    await sql('INSERT INTO intake_sim_handoffs(id,actor,reason,summary) VALUES(?,?,?,?) ON CONFLICT(id) DO NOTHING',handoff,user.uid,r.reason,summary);
  }
  return {status:r.status,reason:r.reason,transcript:r.transcript,code,handoff};
}

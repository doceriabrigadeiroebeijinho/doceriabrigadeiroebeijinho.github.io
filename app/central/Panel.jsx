'use client';
import {useEffect,useState} from 'react';
import AdminTools from './AdminTools';
import {sourceLabel,attachmentLabels} from '../../central/intake-display.mjs';

const money=n=>(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const steps={analise:'Revisar pedido',entrada:'Aguardando sinal',confirmado:'Em produção',pronto:'Pronto',rota:'Em rota',concluido:'Concluído',ocorrencia:'Ocorrência',cancelado:'Cancelado'};
const titles={cliente:'Meus pedidos',admin:'Encomendas',entregador:'Minhas entregas'};
const dateLabel=iso=>iso.slice(8,10)+'/'+iso.slice(5,7)+'/'+iso.slice(0,4)+' às '+iso.slice(11,16);
const samples=[
  ['Lívia M.','analise','Entrega','Bolo P','Massa branca · Brigadeiro com Ninho',18000,'Menos de 72 h — autorizar exceção'],
  ['Rafaela S.','entrada','Retirada','50 brigadeiros','Forminha branca',8245,''],
  ['Beatriz A.','pronto','Entrega','Bolo M','Chocolate · Ninho com Nutella',26800,''],
  ['Camila R.','confirmado','Retirada','24 bem-casados','Doce de leite · com tag',18960,''],
];
function demoOrders(){
  return samples.map(([name,stage,service,item,variant,total,review],i)=>{
    const day=new Date();
    day.setUTCDate(day.getUTCDate()+[1,5,1,3][i]);
    return {name,stage,service,total,review,version:0,code:'DEMO-00'+(i+1),deposit:Math.round(total*.6),paid:i>=2?Math.round(total*.6):0,
      event_at:day.toISOString().slice(0,10)+'T'+['10:00','13:00','08:30','15:00'][i]+':00-03:00',
      address:service==='Entrega'?'Rua de Exemplo, '+(i+1)+'00 · Belo Horizonte':'',driver:i===2?'demo':'',
      details:JSON.stringify({items:[{name:item,quantity:1,variant}]})};
  }).sort((a,b)=>a.event_at.localeCompare(b.event_at));
}
async function api(data){
  const response=await fetch('/api/central',data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'});
  const json=await response.json();
  if(!response.ok) throw Object.assign(new Error(json.error||'Não foi possível atualizar.'),{status:response.status});
  return json;
}

function Login({run,busy}){
  const [action,set]=useState('entrar');
  const labels={entrar:'Entrar',entrarEntregador:'Entrar como entregador',recuperar:'Recuperar senha'};
  return <form className="bb-login" onSubmit={event=>{
    event.preventDefault();
    const data=Object.fromEntries(new FormData(event.currentTarget));
    run({action,...data});
  }}>
    <h1>{labels[action]}</h1>
    <p>{action==='entrarEntregador'?'Use seu WhatsApp e o PIN de seis números definido pela doceria.':'Acesso restrito à equipe da doceria.'}</p>
    {action==='entrarEntregador'?<label>WhatsApp com DDD<input key="phone" required name="phone" type="tel" autoComplete="username"/></label>:<label>E-mail<input key="email" required name="email" type="email" autoComplete="email"/></label>}
    {action!=='recuperar'&&<label>{action==='entrarEntregador'?'PIN de 6 números':'Senha'}<input key={action==='entrarEntregador'?'pin':'password'} required minLength={action==='entrarEntregador'?6:8} maxLength={action==='entrarEntregador'?6:256} pattern={action==='entrarEntregador'?'[0-9]{6}':undefined} inputMode={action==='entrarEntregador'?'numeric':undefined} name="password" type="password" autoComplete={['entrar','entrarEntregador'].includes(action)?'current-password':'new-password'}/></label>}
    <button disabled={busy}>{labels[action]}</button>
    {Object.keys(labels).filter(k=>k!==action).map(k=><button type="button" className="soft" key={k} onClick={()=>set(k)}>{labels[k]}</button>)}
  </form>;
}

function Card({o,role,drivers,run,demo,busy,notice}){
  const admin=role==='admin', courier=role==='entregador', delivery=o.service==='Entrega';
  const details=o.details?JSON.parse(o.details):{};
  const [op,setOp]=useState('');
  const send=(action,extra={})=>run({code:o.code,version:o.version,action,...extra});
  const activeDriver=drivers.find(d=>d.uid===o.driver);
  const confirm={concluir:delivery?'Confirmo que o pedido foi entregue ao destinatário.':'Confirmo que o cliente retirou o pedido.',aprovar:'Conferi a agenda, os itens, o frete e o valor. Autorizo a data, inclusive se faltarem menos de 72 h.',entrada:'Conferi o crédito na conta ou na operadora. O sinal foi recebido.',retirar:'O cliente retirou a encomenda.',entregar:'Entreguei a encomenda ao destinatário.',sair:'Retirei a encomenda e estou saindo para a entrega.'};
  return <article className="bb-card">
    <div className="bb-head"><strong>{dateLabel(o.event_at)}</strong><span data-stage={o.stage}>{delivery&&o.stage==='concluido'?'Entregue':steps[o.stage]}</span></div>
    <h2>{role==="cliente"?o.service:o.name||o.service}</h2>
    <small>{o.code}{o.name&&role!=='cliente'?' · '+o.service:''}</small>
    {admin&&<p><b>Origem:</b> {sourceLabel(o.source)}</p>}
    {admin&&!demo&&['manual','site'].includes(o.source)&&<div>
      <p><b>WhatsApp</b> · {o.waPaused?'Avisos pausados pelo cliente':o.waRevoked?'Autorização do cadastro cancelada':details.waGrant?'Autorização do cadastro':details.waUpdates===true?'Autorizado só para este pedido':'Sem autorização para avisos automáticos'}</p>
      {notice&&<p role="status">Último aviso · {notice.description} · {new Date(notice.at*1000).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</p>}
    </div>}
    {admin&&!demo&&<p><a href={'/api/central/comanda?code='+encodeURIComponent(o.code)} target="_blank" rel="noopener noreferrer">Abrir comanda</a></p>}
    {admin&&o.source==='site'&&o.backup!=='salvo'&&<p className="bb-alert">Pedido salvo na Central. Confira a planilha, a agenda e o e-mail interno.</p>}
    {admin&&!demo&&o.source==='manual'&&details.googleManual===1&&(
      o.backup==='manual-ok'?<p>{o.stage==='cancelado'?'Cancelamento sincronizado.':'Agenda e aviso interno em dia.'}</p>:
      <div className="bb-alert" role="status">
        <p>{o.backup==='manual-falta-email'?'Agenda atualizada. E-mail interno pendente.':
          o.backup==='manual-falta-agenda'?'Agenda pendente.':'Sincronização com o Google pendente.'}</p>
        <button type="button" className="soft" disabled={busy} onClick={()=>send('sincronizarManual')}>Tentar sincronizar novamente</button>
      </div>)}
    {admin&&attachmentLabels(o.details).map((label,i)=><p key={i} className="bb-alert">{label}</p>)}
    {admin&&o.stage==='analise'&&<p className="bb-alert">{o.review}</p>}
    {o.stage==='ocorrencia'&&admin&&<p className="bb-alert">{o.note}</p>}
    {details.items?.map((it,i)=><div className="bb-item" key={i}><b>{it.quantity>1?it.quantity+' × ':''}{it.name}</b><p style={{whiteSpace:'pre-wrap'}}>{it.variant}</p></div>)}
    {details.personalization&&<p>{Object.values(details.personalization).filter(x=>typeof x==='string').join(' · ')}</p>}
    {o.address&&<p>{o.address}</p>}
    {o.phone&&<p>{o.phone}</p>}
    {courier&&!demo&&Number.isSafeInteger(o.balance_due)&&<p><b>Saldo pendente: {money(o.balance_due)}</b>{o.balance_due>0&&' · Confirme com a doceria antes de cobrar.'}</p>}
    {courier&&!demo&&<a href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(o.address)} target="_blank" rel="noreferrer">Abrir no mapa ↗</a>}
    {!courier&&<div className="bb-money"><span>Total <b>{money(o.total)}</b></span><span>{o.paid?'Recebido':'Sinal de 60%'} <b>{money(o.paid||o.deposit)}</b></span></div>}
    {admin&&details.paymentMethod&&<p>{details.paymentMethod}{Number.isInteger(details.summary?.deliveryCents)?' · Frete '+money(details.summary.deliveryCents):' · Confira a comanda no acervo'}</p>}
    {admin&&activeDriver&&<p>Entrega atribuída a {activeDriver.name||activeDriver.email}</p>}
    {admin&&delivery&&['confirmado','pronto','ocorrencia'].includes(o.stage)&&<form onSubmit={e=>{
      e.preventDefault();send('atribuir',{driver:new FormData(e.currentTarget).get('driver')});
    }}><label>Entregador<select name="driver" required defaultValue={o.driver||''}><option value="">Selecione</option>{drivers.map(d=><option value={d.uid} key={d.uid}>{d.name||d.email}</option>)}</select></label>
      <button disabled={busy||!drivers.length} className="soft">{o.driver?'Reatribuir':'Atribuir entrega'}</button></form>}
    {admin&&<p>Saldo <b>{money(o.total-o.paid)}</b></p>}
    {admin&&activeDriver?.phone&&['pronto','rota'].includes(o.stage)&&<a href={'https://wa.me/'+activeDriver.phone+'?text='+encodeURIComponent('Olá, '+activeDriver.name+'! Confira a encomenda '+o.code+' na central de entregas: '+window.location.origin+'/central')} target="_blank" rel="noreferrer">Compartilhar acesso pelo WhatsApp ↗</a>}
    {!op&&<div className="bb-actions">
      {admin&&o.stage==='analise'&&<button onClick={()=>setOp('aprovar')}>Revisar e autorizar</button>}
      {admin&&o.stage==='entrada'&&<button onClick={()=>setOp('entrada')}>Conferir entrada</button>}
      {admin&&o.stage==='confirmado'&&<button disabled={busy} onClick={()=>send('pronto')}>Marcar como pronto</button>}
      {admin&&['analise','entrada','confirmado','pronto','rota','ocorrencia'].includes(o.stage)&&
        <button type="button" disabled={busy} onClick={()=>setOp('concluir')}>{delivery?'Marcar como entregue':'Concluir retirada'}</button>}
      {admin&&['analise','entrada'].includes(o.stage)&&<button className="soft" onClick={()=>setOp('cancelar')}>Cancelar pedido</button>}
      {courier&&<><button onClick={()=>setOp(o.stage==='pronto'?'sair':'entregar')}>{o.stage==='pronto'?'Iniciar rota':'Confirmar entrega'}</button>
        <button className="soft" onClick={()=>setOp('problema')}>Registrar problema</button></>}
    </div>}
    {op&&<form onSubmit={e=>{
      e.preventDefault();
      const fields=new FormData(e.currentTarget);
      send(op,{note:fields.get('note')||'',checked:fields.has('checked'),paid:Math.round(Number(fields.get('paid'))*100)});
    }}>
      {op==='concluir'&&(o.paid<o.deposit?
        <label>Confirme o total já recebido em reais (mínimo {money(o.deposit)})<input name="paid" type="number" step=".01" min={o.deposit/100} max={o.total/100} required/></label>:
        <p>O saldo de {money(o.total-o.paid)} será mantido.</p>)}
      {op==='entrada'&&<label>Valor recebido em reais<input name="paid" type="number" step=".01" min={o.deposit/100} max={o.total/100} required defaultValue={o.deposit/100}/></label>}
      {confirm[op]?<label><input name="checked" type="checkbox" required/> {confirm[op]}</label>:<label>Motivo<input required name="note" maxLength={300} pattern=".*\S.*"/></label>}
      <div className="bb-actions"><button disabled={busy}>Confirmar</button><button type="button" className="soft" onClick={()=>setOp('')}>Voltar</button></div>
    </form>}
  </article>;
}

export default function Panel(){
  const [data,setData]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[filter,setFilter]=useState(''),[term,setTerm]=useState('');
  function reset(){
    setData({demo:true,person:{role:'admin'},drivers:[{uid:'demo',email:'Entregador de teste'}],orders:demoOrders()});
    setFilter('');setTerm('');setMessage('');
  }
  async function load(){
    
    try {
      const next=await api();
      if(next.disabled){setMessage('Central indisponível.');setData({})}
      else {
        const code=new URLSearchParams(window.location.search).get('comanda');
        if(next.person?.role==='admin'&&!next.demo&&code&&/^[A-Za-z0-9-]{3,80}$/.test(code)){
          window.location.replace('/api/central/comanda?code='+encodeURIComponent(code));
          return;
        }
        if(next.person&&code&&next.person.role!=='admin')setMessage('A abertura de comandas é restrita à administração.');
        setData(next);
      }
    } catch(e){
      setData({});
      if(e.status!==401) setMessage('Não foi possível carregar a central. Tente novamente.');
    }
  }
  useEffect(()=>{void load()},[]);
  const demo=data?.demo,role=data?.person?.role;
  async function run(input){
    if(busy) return;
    setMessage('');
    if(demo){
      const stages={concluir:'concluido',aprovar:'entrada',entrada:'confirmado',pronto:'pronto',retirar:'concluido',sair:'rota',entregar:'concluido',problema:'ocorrencia',cancelar:'cancelado'};
      setData({...data,orders:data.orders.map(o=>o.code!==input.code?o:{...o,version:o.version+1,
        stage:stages[input.action]||(o.stage==='ocorrencia'?'pronto':o.stage),driver:input.driver||o.driver,paid:input.paid||o.paid,note:input.note})});
      setMessage('Simulação atualizada. Nenhum aviso foi enviado.');
      return;
    }
    setBusy(true);
    try {
      const result=await api(input);
      if(result.message||result.waMessage) setMessage([result.message,result.waMessage].filter(Boolean).join(' '));
      if(input.code || !result.message || input.action==='testarWhatsApp') {if(!result.message&&!result.waMessage){setFilter('');setTerm('');}await load();}
    } catch(e) {
      if(e.status===401) setData({});
      setMessage(e.message);
    } finally{setBusy(false);}
  }
  const orders=(data?.orders||[]).filter(o=>!demo||role==='admin'||(role==='cliente'&&o.code==='DEMO-002')||(role==='entregador'&&o.driver&&['pronto','rota'].includes(o.stage)));
  const list=orders.filter(o=>(!filter||o.stage===filter)&&[o.name,o.code,o.event_at,o.phone].join(' ').toLowerCase().includes(term.trim().toLowerCase()));
  return <main className="bb-hub">
    <div className="bb-wrap">
      <div className="bb-bar"><a href="/">Brigadeiro &amp; Beijinho</a><span>Central da doceria</span>
        {role&&!demo&&<button onClick={()=>run({action:'sairConta'})}>Sair</button>}</div>
      {!data&&<p>Carregando…</p>}
      {demo&&<div className="bb-demo"><strong>Demonstração</strong> Dados fictícios. As alterações duram até recarregar a página.
        <div className="bb-actions">{['admin','entregador','cliente'].map(k=><button className={role===k?'':'soft'} key={k} onClick={()=>{
          setFilter('');setTerm('');setMessage('');setData({...data,person:{role:k}});
        }}>{k==='admin'?'Doceria':k==='cliente'?'Cliente':'Entregador'}</button>)}<button className="soft" onClick={reset}>Reiniciar</button></div>
      </div>}
      {message&&<p role="status" className="bb-alert">{message}</p>}
      {data&&!role&&<><Login run={run} busy={busy}/></>}
      {demo&&<p><a href="/central">Voltar à central</a></p>}
      {role&&<>
        <div className="bb-head"><h1>{titles[role]}</h1>{!demo&&<button className="soft" onClick={()=>{setMessage('');void load();}}>Atualizar</button>}</div>
        {role==='admin'&&!demo&&<div className="bb-actions">
          <strong>WhatsApp</strong>
          <span>{data.whatsapp
            ? (data.whatsapp.total===1?'1 mensagem recebida':data.whatsapp.total+' mensagens recebidas')+' nas últimas 24 h'
            : 'Resumo temporariamente indisponível'}</span>
          {data.whatsapp?.latest>0&&<span>Última em {new Date(data.whatsapp.latest*1000).toLocaleString('pt-BR',{
            timeZone:'America/Sao_Paulo',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'
          })}</span>}
          <a href="https://web.whatsapp.com/" target="_blank" rel="noreferrer">Abrir WhatsApp Web ↗</a>
        </div>}
        {role==='admin'&&!demo&&<div className="bb-card">
          <strong>{data.waReady?'Avisos automáticos de pedidos':'Envio automático indisponível'}</strong>
          <p>Somente para quem autorizou e conversou com a doceria nas últimas 24 h. A Central interrompe os envios cinco minutos antes do fim do prazo. Fora desse período, confira a conversa manualmente.</p>
          {data.waTest&&<p role="status">Último teste · {data.waTest.description} · {new Date(data.waTest.at*1000).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}</p>}
          {data.waReady&&<details>
            <summary>Testar no meu WhatsApp</summary>
            <form className="bb-admin-form" onSubmit={e=>{
              e.preventDefault();
              const f=new FormData(e.currentTarget);
              run({action:'testarWhatsApp',phone:f.get('phone'),checked:f.has('checked')});
              e.currentTarget.reset();
            }}>
              <label>Meu número pessoal com DDD<input required name="phone" type="tel" autoComplete="off" maxLength={22}/></label>
              <label><input type="checkbox" required name="checked"/> Confirmo que este número é meu e autorizo uma mensagem de teste.</label>
              <p>Um teste por dia, sem criar pedido. Use Atualizar para conferir a entrega.</p>
              <button disabled={busy}>Enviar teste gratuito</button>
            </form>
          </details>}
        </div>}
        {role==='admin'&&data.handoffs?.map(h=><div key={h.contact} className="bb-alert">Piloto do WhatsApp em pausa · {h.reason} <button onClick={()=>run({action:'retomar',contact:h.contact})}>Retomar piloto</button></div>)}

        {role==='admin'&&!demo&&<AdminTools orders={orders} onRefresh={load} onOpenOrder={code=>{setFilter('');setTerm(code);document.getElementById('bb-order-list')?.scrollIntoView({behavior:'smooth'})}}/>}
        {role==='admin'&&!demo&&<h2>Pedidos operacionais da central</h2>}
        <div className="bb-filters" id="bb-order-list"><input type="search" placeholder="Buscar pedido" aria-label="Buscar pedido" value={term} onChange={e=>setTerm(e.target.value)}/>
          <select aria-label="Etapa" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Todas as etapas ({orders.length})</option>
            {Object.entries(steps).map(([k,v])=><option key={k} value={k}>{v} ({orders.filter(o=>o.stage===k).length})</option>)}</select>
        </div>
        {!list.length&&<p>Nenhum pedido para exibir.</p>}
        <div className="bb-grid">{list.map(o=><Card key={role+o.code+o.version} o={o} role={role} run={run} busy={busy} drivers={data.drivers||[]} demo={demo} notice={data.waLatest?.[o.code]}/>)}</div>
      </>}
    </div>
  </main>;
}

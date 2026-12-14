'use client';
import {useEffect,useState} from 'react';
import Planner from './Planner';
import Intake from './Intake';
import Conversation from './Conversation';
import Migration from './Migration';
import ImportedDirectory from './ImportedDirectory';
import CalendarSync from './CalendarSync';
import PaymentReview from './PaymentReview';
const money=n=>(Number(n||0)/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const reais=n=>Number.isSafeInteger(n)?(n/100).toFixed(2):'';
function cents(s){if(!/^\d+(\.\d{1,2})?$/.test(String(s)))throw new Error('Informe valores em reais com até duas casas decimais.');return Math.round(Number(s)*100);}
async function api(input){
  const res=await fetch('/api/central/admin',input?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)}:{cache:'no-store'});
  const data=await res.json();if(!res.ok)throw new Error(data.error||'Não foi possível atualizar.');return data;
}
const blankItem=()=>({name:'',variant:'',quantity:1,unit:''});
const blankCustomer={name:'',phone:'',email:'',address:'',birthday:'',note:''};
const todayBH=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const freshOrder=()=>({requestId:globalThis.crypto.randomUUID(),customerId:'',eventDate:'',eventTime:'',service:'Retirada',address:'',paymentMethod:'Não definido',personalization:'',discount:'0',delivery:'0',reason:'Pedido recebido fora do site',items:[blankItem()]});
const editable=o=>['analise','entrada','confirmado'].includes(o.stage)&&!o.driver&&(o.stage==='confirmado'||!o.paid);
const payable=o=>['entrada','confirmado','pronto','rota','concluido','ocorrencia'].includes(o.stage)&&o.paid<o.total;
export default function AdminTools({orders,onRefresh,onOpenOrder}){
  const [tab,setTab]=useState(()=>typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('aba')==='clientes'?'clientes':'pedidos'),[info,setInfo]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[search,setSearch]=useState(''),[customer,setCustomer]=useState(blankCustomer),[order,setOrder]=useState(null),[payment,setPayment]=useState(null);
  const [revision,setRevision]=useState(0);
  async function load(){try{setInfo(await api());setRevision(n=>n+1);setError('');}catch(e){setError(e.message);}}
  const orderVersions=orders.map(o=>o.code+':'+o.version).join('|');
  useEffect(()=>{void load()},[orderVersions]);
  async function save(input,after){
    if(busy)return;
    setBusy(true);setError('');setMessage('');
    try{const result=await api(input);after?.(result);setMessage(result.message||'Registro salvo. Nenhuma mensagem foi enviada.');await load();await onRefresh();}
    catch(e){setError(e.message);}
    finally{setBusy(false);}
  }
  const customers=info?.customers||[];
  function edit(o){
    const d=JSON.parse(o.details||'{}'),summary=d.summary||{};
    setOrder({...freshOrder(),code:o.code,version:o.version,stage:o.stage,customerId:d.customerId||'',eventDate:o.event_at.slice(0,10),eventTime:o.event_at.slice(11,16),service:o.service,address:o.address,
      paymentMethod:['Pix','Cartão','Dinheiro','Outro'].find(x=>String(d.paymentMethod||'').startsWith(x))||'Não definido',personalization:d.personalization?.manual||'',
      discount:reais((summary.couponDiscountCents||0)+(summary.pixDiscountCents||0)),delivery:reais(summary.deliveryCents||0),reason:'',
      items:d.items?.length?d.items.map(i=>({name:i.name,variant:i.variant||'',quantity:i.quantity,unit:reais(Number.isSafeInteger(i.unitCents)?i.unitCents:(Number.isSafeInteger(i.totalCents)&&i.quantity>0&&i.totalCents%i.quantity===0?i.totalCents/i.quantity:undefined))})): [blankItem()]});
  }
  const updateOrder=(key,value)=>setOrder(o=>({...o,[key]:value}));
  const updateItem=(index,key,value)=>setOrder(o=>({...o,items:o.items.map((it,i)=>i===index?{...it,[key]:value}:it)}));
  function chooseCustomer(id){const c=customers.find(x=>x.id===id);setOrder(o=>({...o,customerId:id,address:c?.address||o.address}));}
  function submitOrder(event){event.preventDefault();try{
    const f=new FormData(event.currentTarget);
    const {delivery,discount,items,...rest}=order;
    save({...rest,action:order.code?'pedidoEditar':'pedidoCriar',checked:f.has('checked'),deliveryCents:cents(delivery),discountCents:cents(discount),
      items:items.map(({unit,quantity,...i})=>({...i,quantity:Number(quantity),unitCents:cents(unit)}))},()=>setOrder(null));
    }catch(e){setError(e.message);}
  }
  let estimate=null;
  if(order){try{estimate=order.items.reduce((s,i)=>s+cents(i.unit)*Number(i.quantity),0)+cents(order.delivery)-cents(order.discount);}catch{}}
  return <section className="bb-card bb-admin-tools">
    <div className="bb-head"><h2>Gestão administrativa</h2><button type="button" className="soft" onClick={()=>{void load();void onRefresh()}}>Atualizar dados</button></div>
    <p>Central de testes · Pedidos e clientes importados estão disponíveis para consulta.</p>
    {error&&<p role="alert" className="bb-alert">{error}</p>}{message&&<p role="status">{message}</p>}
    <nav className="bb-actions" aria-label="Módulos administrativos">{[['migracao','Migração ClickUp'],['entrada','Entradas automáticas'],['atendimento','Atendimento'],['pedidos','Pedidos'],['clientes','Clientes'],['financeiro','Financeiro'],['entregadores','Entregadores'],['agenda','Agenda'],['calendar','Google Agenda'],['producao','Produção']].map(([k,label])=><button type="button" key={k} className={tab===k?'':'soft'} aria-pressed={tab===k} onClick={()=>{setTab(k);setSearch('');const url=new URL(window.location.href);if(k==='clientes'||k==='pedidos')url.searchParams.set('aba',k);else url.searchParams.delete('aba');window.history.replaceState(window.history.state,'',url)}}>{label}</button>)}</nav>
    {info&&tab==='calendar'&&<CalendarSync api={api} revision={orderVersions}/>}
    {info&&tab==='migracao'&&<Migration api={api}/>}
    {info&&tab==='atendimento'&&<Conversation api={api} onRefresh={async()=>{await load();await onRefresh()}} onOpenOrder={onOpenOrder}/>}
    {info&&tab==='entrada'&&<Intake orders={orders} busy={busy} save={save} onOpenOrder={onOpenOrder}/>}
    {info&&['agenda','producao'].includes(tab)&&<Planner key={tab} mode={tab==='producao'?'production':'agenda'} api={api} revision={orderVersions} onOpenOrder={onOpenOrder}/>}
    {info&&tab==='entregadores'&&<>
      <h2>Entregador único</h2>
      <p>O acesso é feito com WhatsApp e PIN de 6 números, sem SMS ou e-mail. As entregas sem atribuição são destinadas automaticamente ao entregador quando marcadas como prontas. Nenhuma mensagem é enviada automaticamente.</p>
      <p>{info.courier?'Acesso configurado: '+info.courier.name:'Acesso ainda não configurado.'}</p>
      <form key={info.courier?.uid||'novo'} className="bb-admin-form" onSubmit={e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);save({action:'entregadorConfigurar',name:f.get('name'),phone:f.get('phone'),password:f.get('password'),checked:f.has('checked')},()=>form.reset())}}>
        <div className="bb-admin-fields">
          <label>Nome<input name="name" required maxLength={120} defaultValue={info.courier?.name||info.courierDefaults?.name||''}/></label>
          <label>WhatsApp com DDD<input name="phone" type="tel" required maxLength={30} defaultValue={info.courier?.phone||info.courierDefaults?.phone||''}/></label>
          <label>{info.courier?'Novo PIN':'Definir PIN'}<input name="password" type="password" inputMode="numeric" pattern="[0-9]{6}" required minLength={6} maxLength={6} autoComplete="new-password"/></label>
        </div>
        <p>Escolha 6 números aleatórios, evitando aniversários e sequências. Compartilhe o PIN em particular. Após cinco tentativas sem sucesso, o acesso fica temporariamente bloqueado. Ao salvar, qualquer sessão anterior do entregador é encerrada.</p>
        <label><input type="checkbox" name="checked" required/> Confirmo a autorização de acesso ao entregador.</label>
        <button disabled={busy}>{info.courier?'Atualizar acesso e senha':'Ativar acesso'}</button>
      </form>
      {info.courier&&<p>Para entrar, abra esta central e selecione “Entrar como entregador”.</p>}
    </>}
    {info&&tab==='clientes'&&<>
      <div className="bb-actions"><a href="#bb-cadastro-cliente">{customer.id?'Voltar à edição':'Cadastrar cliente'}</a></div>
      <label>Buscar cliente<input type="search" value={search} placeholder="Nome, telefone ou código do pedido" onChange={e=>setSearch(e.target.value)}/></label>
      {!customer.id&&<ImportedDirectory mode="clientes" search={search} api={api} revision={revision}/>}
      <h2 id="bb-cadastro-cliente">{customer.id?'Editar cadastro':'Cadastrar cliente'}</h2>
      <form onSubmit={e=>{e.preventDefault();save({...customer,action:'clienteSalvar'},()=>setCustomer(blankCustomer));}}>
        <div className="bb-admin-fields">{[['name','Nome','text',true,120],['phone','WhatsApp com DDD','tel',true,30],['email','E-mail','email',false,254],['birthday','Nascimento (opcional)','date',false],['address','Endereço de entrega','text',false,500],['note','Observação interna','text',false,500]].map(([k,label,type,required,max])=><label key={k}>{label}<input type={type} required={required} maxLength={max} value={customer[k]} onChange={e=>setCustomer(c=>({...c,[k]:e.target.value}))}/></label>)}</div>
        <div className="bb-actions"><button disabled={busy}>Salvar cliente</button>{customer.id&&<button type="button" className="soft" onClick={()=>setCustomer(blankCustomer)}>Novo cadastro</button>}</div>
      </form>
      <h2>Cadastros da central</h2>
      <p>{customers.length} registros da central. Os contatos do ClickUp aparecem separadamente no histórico acima.</p>
      {customer.id&&<ImportedDirectory mode="clientes" search={search} api={api} revision={revision}/>}
      {customers.filter(c=>[c.name,c.phone,c.email].join(' ').toLowerCase().includes(search.toLowerCase())).map(c=><div key={c.id} className="bb-admin-line"><div><b>{c.name}</b><p>{c.phone} · {c.email||'Sem e-mail'} · {c.order_count||0} encomenda(s)</p></div><button type="button" className="soft" onClick={()=>{setCustomer(c);requestAnimationFrame(()=>document.getElementById('bb-cadastro-cliente')?.scrollIntoView())}}>Editar</button><button type="button" onClick={()=>{setOrder({...freshOrder(),customerId:c.id,address:c.address});setTab('pedidos')}}>Nova encomenda</button></div>)}
    </>}
    {info&&tab==='pedidos'&&<>
      <div className="bb-actions"><button type="button" disabled={busy} onClick={()=>setOrder(freshOrder())}>Cadastrar pedido manual</button><button className="soft" type="button" onClick={()=>{setTab('clientes');setSearch('');requestAnimationFrame(()=>document.getElementById('bb-cadastro-cliente')?.scrollIntoView())}}>Cadastrar cliente</button></div>
      {order&&<form className="bb-admin-form" onSubmit={submitOrder}>
        <h2>{order.code?'Editar '+order.code:'Nova encomenda'}</h2>
        <div className="bb-admin-fields">
          <label>Cliente<select required value={order.customerId} onChange={e=>chooseCustomer(e.target.value)}><option value="">Selecione um cadastro</option>{customers.map(c=><option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}</select></label>
          <label>Data da encomenda (confira o ano)<input type="date" min={todayBH()} required value={order.eventDate} onChange={e=>updateOrder('eventDate',e.target.value)}/></label>
          <label>Horário de Brasília<input type="time" step="1800" required value={order.eventTime} onChange={e=>updateOrder('eventTime',e.target.value)}/></label>
          <label>Atendimento<select value={order.service} onChange={e=>setOrder(o=>({...o,service:e.target.value,delivery:e.target.value==='Retirada'?'0':o.delivery}))}><option>Retirada</option><option>Entrega</option></select></label>
          {order.service==='Entrega'&&<label>Endereço<input required maxLength={500} value={order.address} onChange={e=>updateOrder('address',e.target.value)}/></label>}
          <label>Pagamento previsto<select value={order.paymentMethod} onChange={e=>updateOrder('paymentMethod',e.target.value)}>{['Não definido','Pix','Cartão','Dinheiro','Outro'].map(x=><option key={x}>{x}</option>)}</select></label>
        </div>
        {order.eventDate&&<p>Data selecionada: <b>{order.eventDate.split('-').reverse().join('/')} {order.eventTime&&'às '+order.eventTime}</b></p>}
        <h3>Itens e personalizações</h3>
        {order.items.map((it,i)=><div className="bb-admin-fields bb-admin-item" key={i}>
          <label>Produto<input required maxLength={150} value={it.name} onChange={e=>updateItem(i,'name',e.target.value)}/></label>
          <label>Detalhes (massa, recheio, decoração)<input maxLength={500} value={it.variant} onChange={e=>updateItem(i,'variant',e.target.value)}/></label>
          <label>Quantidade<input type="number" min="1" max="10000" required value={it.quantity} onChange={e=>updateItem(i,'quantity',e.target.value)}/></label>
          <label>Preço unitário (R$)<input type="number" min=".01" step=".01" required value={it.unit} onChange={e=>updateItem(i,'unit',e.target.value)}/></label>
          {order.items.length>1&&<button type="button" className="soft" onClick={()=>setOrder(o=>({...o,items:o.items.filter((_,j)=>i!==j)}))}>Remover item</button>}
        </div>)}
        <button type="button" className="soft" disabled={order.items.length>=60} onClick={()=>setOrder(o=>({...o,items:[...o.items,blankItem()]}))}>Adicionar item</button>
        <div className="bb-admin-fields">
          <label>Desconto total (R$, inclusive Pix se aplicável)<input required type="number" min="0" step=".01" value={order.discount} onChange={e=>updateOrder('discount',e.target.value)}/></label>
          <label>Frete (R$)<input required type="number" min="0" step=".01" disabled={order.service==='Retirada'} value={order.delivery} onChange={e=>updateOrder('delivery',e.target.value)}/></label>
          <label>Personalização adicional<input maxLength={1000} value={order.personalization} onChange={e=>updateOrder('personalization',e.target.value)}/></label>
          <label>Motivo da inclusão ou edição<input required maxLength={250} value={order.reason} onChange={e=>updateOrder('reason',e.target.value)}/></label>
        </div>
        {estimate!==null&&estimate>0&&<p><b>Total estimado: {money(estimate)} · Sinal: {money(Math.round(estimate*.6))}</b></p>}
        <p>Preço manual sujeito a conferência. Pedidos novos ficam em análise, sem confirmação automática.</p>
        {order.stage==='confirmado'&&<label><input type="checkbox" required name="checked"/> Revisei a agenda, os valores e a disponibilidade. Confirmo a alteração.</label>}
        <div className="bb-actions"><button disabled={busy}>Salvar pedido</button><button type="button" className="soft" onClick={()=>setOrder(null)}>Fechar</button></div>
      </form>}
      <label>Buscar encomenda<input type="search" placeholder="Nome, telefone, código ou item" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <ImportedDirectory mode="pedidos" search={search} api={api} revision={revision}/>
      <h2>Pedidos editáveis da central</h2>
      {orders.filter(o=>editable(o)&&[o.name,o.phone,o.code].join(' ').toLowerCase().includes(search.toLowerCase())).map(o=><div key={o.code} className="bb-admin-line"><div><b>{o.name}</b><p>{o.code} · {money(o.total)}</p></div><button type="button" className="soft" onClick={()=>edit(o)}>Editar pedido</button></div>)}
    </>}
    {info&&tab==='financeiro'&&<>
      <PaymentReview api={api} revision={revision}/>
      <h2>Pedidos de teste da Central</h2>
      <div className="bb-admin-fields bb-money">{[['Total de solicitações',info.totals.total],['Recebido',info.totals.received],['Saldo a receber',info.totals.balance],['Sinais pendentes',info.totals.deposit_due]].map(([label,value])=><span key={label}>{label}<b>{money(value)}</b></span>)}</div>
      <p>Inclui orçamentos em análise; não representa faturamento fiscal nem saldo bancário.</p>
      <label>Buscar pedido com saldo<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {orders.filter(o=>payable(o)&&[o.name,o.code].join(' ').toLowerCase().includes(search.toLowerCase())).map(o=><div key={o.code} className="bb-admin-line"><div><b>{o.name}</b><p>{o.code} · Saldo {money(o.total-o.paid)}</p></div><button type="button" onClick={()=>setPayment(o)}>Registrar pagamento</button></div>)}
      {payment&&<form key={payment.code+payment.version} className="bb-admin-form" onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);try{save({action:'registrarPagamento',code:payment.code,version:payment.version,amountCents:cents(f.get('amount')),method:f.get('method'),reference:f.get('reference'),checked:f.has('checked')},()=>setPayment(null))}catch(e){setError(e.message)}}}>
        <h2>{payment.name} · {money(payment.total-payment.paid)} pendente</h2>
        <label>Valor efetivamente recebido (R$)<input name="amount" type="number" min=".01" step=".01" max={reais(payment.total-payment.paid)} required/></label>
        <label>Forma<select name="method">{['Pix','Cartão','Dinheiro','Outro'].map(x=><option key={x}>{x}</option>)}</select></label>
        <label>Referência opcional (sem dados de cartão)<input name="reference" maxLength={140}/></label>
        <label><input type="checkbox" name="checked" required/> Conferi o recebimento efetivo.</label>
        <div className="bb-actions"><button disabled={busy}>Registrar</button><button type="button" className="soft" onClick={()=>setPayment(null)}>Fechar</button></div>
      </form>}
      <h2>Últimos movimentos (até 100)</h2>
      {info.ledger.map(l=><div key={l.code+'-'+l.version} className="bb-admin-line"><div><b>{l.code} · {money(l.delta)}</b><p>{l.note||'Entrada registrada no fluxo anterior'} · {new Date(l.created_at*1000).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})}</p></div><span>Recebido: {money(l.paid)}</span></div>)}
    </>}
  </section>;
}


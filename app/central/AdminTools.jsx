'use client';
import {useEffect,useState} from 'react';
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
export default function AdminTools({orders,onRefresh}){
  const [tab,setTab]=useState('pedidos'),[info,setInfo]=useState(null),[error,setError]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[search,setSearch]=useState(''),[customer,setCustomer]=useState(blankCustomer),[order,setOrder]=useState(null),[payment,setPayment]=useState(null),[driverAccess,setDriverAccess]=useState(null);
  async function load(){try{setInfo(await api());setError('');}catch(e){setError(e.message);}}
  const orderVersions=orders.map(o=>o.code+':'+o.version).join('|');
  useEffect(()=>{void load()},[orderVersions]);
  async function save(input,after){
    if(busy)return;
    setBusy(true);setError('');setMessage('');
    try{const result=await api(input);after?.(result);setMessage('Registro salvo. Nenhuma mensagem foi enviada.');await load();await onRefresh();}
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
    <p>Ambiente de homologação. Use somente dados fictícios ou autorizados para testes.</p>
    {error&&<p role="alert" className="bb-alert">{error}</p>}{message&&<p role="status">{message}</p>}
    <nav className="bb-actions" aria-label="Módulos administrativos">{[['pedidos','Pedidos'],['clientes','Clientes'],['financeiro','Financeiro'],['entregadores','Entregadores']].map(([k,label])=><button type="button" key={k} className={tab===k?'':'soft'} onClick={()=>{setTab(k);setSearch('')}}>{label}</button>)}</nav>
    {info&&tab==='entregadores'&&<>
      <h2>Entregadores e acesso</h2>
      <p>Use uma conta exclusiva por entregador. Na homologação, o e-mail precisa estar autorizado nas configurações de teste. Depois de criar a conta, verificar o e-mail e entrar na central, ela aparece nesta lista. Nenhum convite ou WhatsApp é enviado por esta tela.</p>
      <label>Buscar conta por e-mail<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {(info.accounts||[]).filter(a=>a.email.includes(search.trim().toLowerCase())).map(a=><div key={a.uid} className="bb-admin-line"><div><b>{a.email}</b><p>{a.role==='entregador'?'Entregador ativo · '+a.active_deliveries+' entrega(s) em aberto':a.customer_orders?'Conta vinculada a encomendas de cliente':'Conta verificada, sem acesso a entregas'}</p></div><button type="button" className="soft" disabled={busy||(a.role==='entregador'?a.active_deliveries>0:a.customer_orders>0)} onClick={()=>setDriverAccess(a)}>{a.role==='entregador'?'Remover acesso':'Autorizar entregador'}</button></div>)}
      {!info.accounts?.length&&<p>Nenhuma outra conta verificada. Primeiro autorize um e-mail de teste e solicite que a pessoa entre na central.</p>}
      {driverAccess&&<form className="bb-admin-form" key={driverAccess.uid} onSubmit={e=>{e.preventDefault();save({action:'entregadorAcesso',uid:driverAccess.uid,operation:driverAccess.role==='entregador'?'desativar':'ativar',checked:new FormData(e.currentTarget).has('checked')},()=>setDriverAccess(null))}}>
        <h3>{driverAccess.role==='entregador'?'Remover acesso a entregas':'Autorizar acesso a entregas'}</h3><p>{driverAccess.email}</p>
        <label><input type="checkbox" name="checked" required/> Conferi a identidade e confirmo a alteração de acesso.</label>
        <div className="bb-actions"><button disabled={busy}>Confirmar alteração</button><button type="button" className="soft" onClick={()=>setDriverAccess(null)}>Cancelar</button></div>
      </form>}
    </>}
    {info&&tab==='clientes'&&<>
      <h2>{customer.id?'Editar cadastro':'Cadastrar cliente'}</h2>
      <form onSubmit={e=>{e.preventDefault();save({...customer,action:'clienteSalvar'},()=>setCustomer(blankCustomer));}}>
        <div className="bb-admin-fields">{[['name','Nome','text',true,120],['phone','WhatsApp com DDD','tel',true,30],['email','E-mail','email',false,254],['birthday','Nascimento (opcional)','date',false],['address','Endereço de entrega','text',false,500],['note','Observação interna','text',false,500]].map(([k,label,type,required,max])=><label key={k}>{label}<input type={type} required={required} maxLength={max} value={customer[k]} onChange={e=>setCustomer(c=>({...c,[k]:e.target.value}))}/></label>)}</div>
        <div className="bb-actions"><button disabled={busy}>Salvar cliente</button>{customer.id&&<button type="button" className="soft" onClick={()=>setCustomer(blankCustomer)}>Novo cadastro</button>}</div>
      </form>
      <label>Buscar cliente<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      <p>{customers.length} registros carregados (até 500). A associação com contas de acesso não é automática.</p>
      {customers.filter(c=>[c.name,c.phone,c.email].join(' ').toLowerCase().includes(search.toLowerCase())).map(c=><div key={c.id} className="bb-admin-line"><div><b>{c.name}</b><p>{c.phone} · {c.email||'Sem e-mail'} · {c.order_count||0} encomenda(s)</p></div><button type="button" className="soft" onClick={()=>setCustomer(c)}>Editar</button><button type="button" onClick={()=>{setOrder({...freshOrder(),customerId:c.id,address:c.address});setTab('pedidos')}}>Nova encomenda</button></div>)}
    </>}
    {info&&tab==='pedidos'&&<>
      <div className="bb-actions"><button type="button" disabled={busy} onClick={()=>setOrder(freshOrder())}>Cadastrar pedido manual</button><button className="soft" type="button" onClick={()=>setTab('clientes')}>Cadastrar cliente</button></div>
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
      <label>Buscar encomenda para editar<input type="search" value={search} onChange={e=>setSearch(e.target.value)}/></label>
      {orders.filter(o=>editable(o)&&[o.name,o.phone,o.code].join(' ').toLowerCase().includes(search.toLowerCase())).map(o=><div key={o.code} className="bb-admin-line"><div><b>{o.name}</b><p>{o.code} · {money(o.total)}</p></div><button type="button" className="soft" onClick={()=>edit(o)}>Editar pedido</button></div>)}
    </>}
    {info&&tab==='financeiro'&&<>
      <h2>Resumo de encomendas não canceladas</h2>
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

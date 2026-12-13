'use client';
import {useEffect,useState} from 'react';
import {attachmentLabels} from '../../central/intake-display.mjs';
import {todayBH,validDay,period,movePeriod,shiftDay,labels,detailOf,itemsOf,production} from '../../central/planner.mjs';
const br=s=>s.split('-').reverse().join('/');
const weekday=s=>new Intl.DateTimeFormat('pt-BR',{weekday:'long',timeZone:'UTC'}).format(new Date(s+'T12:00:00Z'));
const time=o=>o.event_at.slice(11,16);
function Items({order}){
  const details=detailOf(order),items=itemsOf(order);
  return <>
    {items.length?items.map((i,n)=><div className="bb-item" key={n}><b>{i.quantity} × {i.name}</b>{i.variant&&<p>{i.variant}</p>}</div>):<p>Itens não estruturados. Confira a encomenda original.</p>}
    {details.personalization&&<p><b>Personalização:</b> {Object.values(details.personalization).filter(v=>typeof v==='string').join(' · ')}</p>}
    {attachmentLabels(order.details,true).map((label,i)=><p key={i}>{label}</p>)}
    {order.source==='clickup'&&<p>Importação: confira os itens e anexos originais antes de produzir.</p>}
  </>;
}
export default function Planner({mode,api,revision,onOpenOrder}){
  const [date,setDate]=useState(todayBH),[view,setView]=useState('week'),[filter,setFilter]=useState('active'),[result,setResult]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(true),[reload,setReload]=useState(0),[sheet,setSheet]=useState(null);
  const range=period(date,view);
  const requestKey=range.start+':'+range.end+':'+view+':'+revision+':'+reload;
  useEffect(()=>{
    let live=true;setBusy(true);setError('');setResult(null);setSheet(null);
    api({action:'agendaConsultar',date,view}).then(r=>{if(live)setResult(r)}).catch(e=>{if(live)setError(e.message)}).finally(()=>{if(live)setBusy(false)});
    return()=>{live=false};
  },[requestKey]);
  const orders=result?.orders||[],prod=production(orders);
  const shown=mode==='production'?prod.pending:orders.filter(o=>filter==='all'||(filter==='active'?!['cancelado','concluido'].includes(o.stage):o.stage===filter));
  const days=[];
  for(let d=range.start;d<range.end;d=shiftDay(d,1))days.push(d);
  const grouped=new Map(days.map(d=>[d,[]]));
  for(const o of shown)grouped.get(o.event_at.slice(0,10))?.push(o);
  const monthGrid=Array.from({length:(new Date(range.start+'T12:00:00Z').getUTCDay()+6)%7},()=>null).concat(days);
  return <section className="bb-planner">
    <h2>{mode==='production'?'Organização da produção':'Agenda de encomendas'}</h2>
    <p>{mode==='production'?'Somente pedidos confirmados ainda em produção, organizados pela data de entrega ou retirada. Não é uma agenda de início do preparo.':'Consulte entregas, retiradas e pedidos ainda em análise. Use o filtro para distinguir encomendas confirmadas de orçamentos.'}</p>
    <div className="bb-actions bb-period-controls">
      {['day','week','month'].map((v,i)=><button type="button" key={v} className={view===v?'':'soft'} onClick={()=>setView(v)}>{['Dia','Semana','Mês'][i]}</button>)}
      <button type="button" className="soft" onClick={()=>setDate(todayBH())}>Hoje</button>
      <button type="button" className="soft" onClick={()=>{const d=movePeriod(date,view,-1);if(validDay(d))setDate(d)}}>Anterior</button>
      <button type="button" className="soft" onClick={()=>{const d=movePeriod(date,view,1);if(validDay(d))setDate(d)}}>Próximo</button>
      <button type="button" className="soft" onClick={()=>setReload(n=>n+1)}>Atualizar período</button>
    </div>
    <div className="bb-admin-fields">
      <label>Data de referência<input type="date" min="2000-01-01" max="2099-12-31" value={date} onChange={e=>{if(validDay(e.target.value))setDate(e.target.value)}}/></label>
      {mode!=='production'&&<label>Situação<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="active">Em aberto (inclui análise)</option><option value="all">Todas</option>{Object.entries(labels).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>}
    </div>
    <p><b>{br(range.start)} a {br(shiftDay(range.end,-1))}</b></p>
    {busy&&<p role="status">Carregando encomendas do período…</p>}
    {error&&<p role="alert" className="bb-alert">{error}</p>}
    {result&&<>
      {result.truncated&&<p role="alert" className="bb-alert">Mais de 1.000 registros no período. Selecione um intervalo menor. Totais incompletos; não use para planejar a produção.</p>}
      <div className="bb-planner-counts">
        <div><b>{shown.length}</b><span>Encomendas exibidas</span></div>
        <div><b>{shown.filter(o=>o.service==='Entrega').length}</b><span>Entregas</span></div>
        <div><b>{shown.filter(o=>o.service==='Retirada').length}</b><span>Retiradas</span></div>
      </div>
      {mode==='production'&&<>
        <h3>Lista de produtos a preparar</h3>
        {prod.review.length>0&&<p className="bb-alert">{prod.review.length} encomenda(s) com itens não estruturados/importados: confira a comanda individual. Não estão somadas abaixo.</p>}
        {!prod.groups.length&&<p>Nenhum item estruturado a preparar neste período.</p>}
        {prod.groups.map((g,i)=><div key={i} className="bb-admin-line"><div><b>{g.name}</b>{g.variant&&<p>{g.variant}</p>}</div><strong>{g.quantity} un.</strong></div>)}
        <p>As quantidades somam apenas produtos com nome e detalhes idênticos. Não são quantidades de ingredientes.</p>
      </>}
      {view==='month'&&<div className="bb-calendar" aria-label="Calendário mensal">
        {['Seg','Ter','Qua','Qui','Sex','Sáb','Dom'].map(d=><strong key={d}>{d}</strong>)}
        {monthGrid.map((d,i)=>d?<button type="button" className={'soft'+(d===todayBH()?' bb-today':'')} key={d} onClick={()=>{setDate(d);setView('day')}} aria-label={br(d)+': '+grouped.get(d).length+' encomendas'}><span>{Number(d.slice(8))}</span><small>{grouped.get(d).length?grouped.get(d).length+' ped.':'—'}</small></button>:<span key={'blank'+i}/>)}
      </div>}
      {!shown.length&&<p>Nenhuma encomenda para os filtros escolhidos.</p>}
      {days.filter(d=>grouped.get(d).length||view!=='month').map(d=><div className="bb-planner-day" key={d}>
        <h3>{weekday(d)}, {br(d)} · {grouped.get(d).length} pedido(s)</h3>
        {!grouped.get(d).length&&<p>Sem encomendas.</p>}
        {grouped.get(d).map(o=><article className="bb-planner-order" key={o.code}>
          <div className="bb-head"><b>{time(o)} · {o.name} · {o.service}</b><span data-stage={o.stage}>{labels[o.stage]||o.stage}</span></div>
          <small>{o.code}</small><Items order={o}/>
          <div className="bb-actions"><button type="button" className="soft" onClick={()=>setSheet(o)}>Ver comanda</button><button type="button" className="soft" onClick={()=>onOpenOrder(o.code)}>Localizar pedido na central</button></div>
        </article>)}
      </div>)}
    </>}
    {sheet&&<article className="bb-print-sheet">
      <h2>Brigadeiro &amp; Beijinho — Comanda de produção</h2>
      <p><b>{sheet.name}</b> · {sheet.code}</p><p>{br(sheet.event_at.slice(0,10))} às {time(sheet)} · {sheet.service} · {labels[sheet.stage]}</p>
      {!['confirmado','pronto','rota','concluido','ocorrencia'].includes(sheet.stage)&&<p><b>Atenção: pedido ainda não autorizado para produção ou cancelado.</b></p>}
      <Items order={sheet}/>
      <p>Conferência: ______________________</p>
      <div className="bb-actions bb-no-print"><button type="button" onClick={()=>window.print()}>Imprimir / salvar PDF</button><button type="button" className="soft" onClick={()=>setSheet(null)}>Fechar comanda</button></div>
    </article>}
  </section>;
}

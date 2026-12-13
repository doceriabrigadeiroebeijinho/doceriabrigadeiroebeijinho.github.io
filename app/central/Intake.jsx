'use client';
import {useState} from 'react';
import {shiftDay,todayBH} from '../../central/planner.mjs';
import {sourceLabel,attachmentLabels} from '../../central/intake-display.mjs';
const money=n=>(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export default function Intake({orders,busy,save,onOpenOrder}){
  const [channel,setChannel]=useState('whatsapp'),[date,setDate]=useState(()=>shiftDay(todayBH(),7)),[requestId,setRequestId]=useState(()=>globalThis.crypto.randomUUID());
  const incoming=orders.filter(o=>['site','whatsapp','site-simulacao','whatsapp-simulacao'].includes(o.source));
  return <section>
    <h2>Entradas automáticas</h2>
    <p>O objetivo é que o pedido chegue preenchido pelo site ou WhatsApp, sem recadastro. A conexão real do WhatsApp ainda não está ativa para este fluxo.</p>
    <form className="bb-admin-form" onSubmit={e=>{e.preventDefault();save({action:'simularEntrada',channel,date,requestId},()=>setRequestId(globalThis.crypto.randomUUID()))}}>
      <h3>Simular uma encomenda completa</h3>
      <p>Cliente fictício, 100 brigadeiros, Pix e retirada às 15h. Preço calculado pelo catálogo do servidor. As duas referências de anexos são simuladas, sem arquivos reais.</p>
      <div className="bb-admin-fields">
        <label>Origem<select value={channel} onChange={e=>{setChannel(e.target.value);setRequestId(globalThis.crypto.randomUUID())}}><option value="whatsapp">WhatsApp (simulado)</option><option value="site">Site (simulado)</option></select></label>
        <label>Data futura<input type="date" required min={shiftDay(todayBH(),1)} value={date} onChange={e=>{setDate(e.target.value);setRequestId(globalThis.crypto.randomUUID())}}/></label>
      </div>
      <button disabled={busy}>Simular recebimento automático</button>
      <p>Nenhuma mensagem é enviada. O pedido entra em análise; a comprovação do pagamento não é automática.</p>
    </form>
    <h3>Pedidos recebidos</h3>
    <p>Até 500 registros da lista geral. Use a agenda para localizar pedidos por período.</p>
    {!incoming.length&&<p>Nenhuma entrada automática registrada.</p>}
    {incoming.map(o=><div className="bb-admin-line" key={o.code}><div><b>{o.name} · {sourceLabel(o.source)}</b><p>{o.code} · {money(o.total)} · Recebido {money(o.paid)}</p>{attachmentLabels(o.details).map((s,i)=><p key={i}>{s}</p>)}</div><button type="button" className="soft" onClick={()=>onOpenOrder(o.code)}>Localizar pedido</button></div>)}
  </section>;
}

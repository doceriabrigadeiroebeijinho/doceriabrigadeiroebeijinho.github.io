'use client';
import {useState,useEffect} from 'react';
const brl=n=>Number.isInteger(n)?(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'A conferir';
const plain=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const closed=r=>plain(r.status)==='concluido';
const mismatch=r=>[r.total,r.deposit,r.balance].every(Number.isInteger)&&r.deposit+r.balance!==r.total;
const valid=r=>r.copies===1&&r.code&&Number.isInteger(r.total)&&r.total>0;
const verified=r=>valid(r)&&Number.isInteger(r.paid);
export default function PaymentReview({api,revision}){
 const [rows,setRows]=useState(null),[term,search]=useState(''),[mode,filter]=useState('all');
 const [message,notify]=useState(''),[error,warn]=useState(''),[busy,lock]=useState(false);
 useEffect(()=>{
  let current=true;
  api({action:'conferenciaListar'}).then(r=>{if(current)setRows(r.rows)}).catch(e=>{if(current)warn(e.message)});
  return ()=>{current=false};
 },[api,revision]);
 async function confirmDelivery(r){
  if(busy)return;
  lock(true);warn('');notify('');
  try{
   const data=await api({action:'migracaoEntregue',id:r.id,fingerprint:r.fingerprint,revision:r.revision,checked:true});
   setRows(old=>old.map(x=>x.id===r.id?{...x,importedStatus:x.status,status:'concluído',deliveryConfirmedAt:data.confirmedAt}:x));
   notify(r.code+' · Entrega confirmada na Central. O ClickUp permanece inalterado.');
  }catch(err){warn(err.message)}finally{lock(false)}
 }
 async function save(e,r){
  e.preventDefault();if(busy)return;
  const form=new FormData(e.currentTarget),value=String(form.get('amount')).trim().replace(',','.');
  warn('');notify('');
  if(!/^\d{1,7}(\.\d{1,2})?$/.test(value))return warn('Informe o valor em reais com até duas casas decimais.');
  const paid=Math.round(Number(value)*100);
  if(paid>r.total)return warn('O valor recebido supera o total importado. Confira o pedido original.');
  lock(true);
  try{
   const channel=paid===0?'Sem recebimento':form.get('channel'),evidence=String(form.get('evidence')).trim();
   if(!channel)return warn('Escolha a forma de pagamento.');
   const result=await api({action:'conferenciaSalvar',id:r.id,fingerprint:r.fingerprint,revision:r.revision,paid,channel,evidence,checked:form.has('checked')});
   setRows(old=>old.map(x=>x.id===r.id?{...x,paid,channel,evidence,revision:result.revision}:x));
   notify(r.code+' · Conferência salva. Nenhuma cobrança enviada.');
  }catch(err){warn(err.message)}finally{lock(false)}
 }
 if(!rows)return <p role="status">{error||'Carregando encomendas do ClickUp…'}</p>;
 if(!rows.length)return <p>Não há encomendas importadas para conferir.</p>;
 const checked=rows.filter(verified);
 const show=rows.filter(r=>(!term||plain([r.code,r.name,r.at].join(' ')).includes(plain(term)))&&
  (mode==='all'||mode==='open'&&!closed(r)||mode==='diff'&&mismatch(r)||mode==='waiting'&&!verified(r)||mode==='done'&&verified(r)))
  .sort((a,b)=>Number(closed(a))-Number(closed(b))||String(a.at).localeCompare(String(b.at)));
 return <section>
  <h2>Conferência do ClickUp</h2>
  <p>{checked.length} de {rows.length} pedidos conferidos · {rows.filter(mismatch).length} com diferença entre as parcelas e o total.</p>
  <p>Os valores abaixo ficam separados do caixa de testes. Confira os recebimentos no extrato ou nos comprovantes. O status da entrega não confirma o pagamento.</p>
  {checked.length>0&&<div className="bb-admin-fields bb-money"><span>Recebido nos pedidos conferidos<b>{brl(checked.reduce((s,r)=>s+r.paid,0))}</b></span><span>Saldo dos pedidos conferidos<b>{brl(checked.reduce((s,r)=>s+r.total-r.paid,0))}</b></span></div>}
  <div className="bb-actions"><label>Nome ou código<input type="search" value={term} onChange={e=>search(e.target.value)}/></label>
   <label>Filtrar pedidos<select value={mode} onChange={e=>filter(e.target.value)}><option value="all">Todos</option><option value="open">Em aberto na Central</option><option value="diff">Diferença nas parcelas</option><option value="waiting">A conferir</option><option value="done">Conferidos</option></select></label></div>
  {message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
  {!show.length&&<p>Nenhum pedido neste filtro.</p>}
  {show.map(r=><details className="bb-admin-form" key={r.id+'-'+r.revision}>
   <summary style={{cursor:'pointer'}}><b>{r.name||'Sem nome'} · {r.code}</b> · {r.at?r.at.slice(0,10).split('-').reverse().join('/'):'Sem data'} · {r.status} · {brl(r.total)} · {verified(r)?'Saldo '+brl(r.total-r.paid):'A conferir'}{mismatch(r)?' · Revisar parcelas':''}</summary>
   <p>Entrada prevista {brl(r.deposit)} · Saldo previsto {brl(r.balance)}</p>
   {mismatch(r)&&<p className="bb-alert">Parcelas somadas {brl(r.deposit+r.balance)} · Total original {brl(r.total)} · Diferença {brl(r.deposit+r.balance-r.total)}. Confira os centavos antes de registrar.</p>}
   <a href={'https://app.clickup.com/t/'+encodeURIComponent(r.id)} target="_blank" rel="noopener noreferrer">Ver original no ClickUp</a>
   {verified(r)&&<p>Conferência {r.revision} · Recebido {brl(r.paid)} · {r.channel} · {r.evidence}</p>}
   {r.deliveryConfirmedAt&&<p>Entrega confirmada na Central · Situação na cópia original do ClickUp — {r.importedStatus}</p>}
   {verified(r)&&r.paid===r.total&&r.service==='Entrega'&&['pendente','em progresso'].includes(r.status)&&Date.parse(r.at)<=Date.now()&&<details>
    <summary>Registrar entrega na Central</summary>
    <p>O pedido quitado passará para o histórico da Central. O ClickUp ficará inalterado. Nenhum aviso será enviado.</p>
    <button type="button" disabled={busy} onClick={()=>confirmDelivery(r)}>Confirmo a entrega de {r.code}</button>
   </details>}
   {!valid(r)?<p>Confira o código, a duplicidade ou o total na origem.</p>:<form onSubmit={e=>save(e,r)}>
    <div className="bb-admin-fields">
     <label>Total já recebido (R$)<input name="amount" inputMode="decimal" placeholder="0,00" required/></label>
     <label>Forma de pagamento<select name="channel"><option value="">Selecione se houve pagamento</option>{['Pix','Cartão','Dinheiro','Misto'].map(x=><option key={x}>{x}</option>)}</select></label>
     <label>Referência da conferência<input name="evidence" minLength={3} maxLength={120} required placeholder="Ex. Extrato de 14/12, sem dados bancários"/></label>
    </div>
    <label><input type="checkbox" name="checked" required/> Conferi o total acumulado recebido até agora, incluindo o sinal e os centavos.</label>
    <button disabled={busy}>{r.revision?'Salvar nova conferência':'Salvar conferência'}</button>
   </form>}
  </details>)}
 </section>;
}

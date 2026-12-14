'use client';
import {useEffect,useRef,useState} from 'react';
import {compareCopies} from '../../central/cutover-report.mjs';
const money=n=>(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});

export default function Cutover({api,busy,lock,setBusy}){
 const [report,setReport]=useState(null),[progress,notify]=useState(''),[error,warn]=useState('');
 const stop=useRef(false),alive=useRef(true);
 useEffect(()=>{alive.current=true;return ()=>{alive.current=false;stop.current=true}},[]);
 async function compare(){
  if(lock.current)return;
  lock.current=true;stop.current=false;setBusy(true);setReport(null);warn('');
  notify('Lendo as listas de pedidos e de arquivados…');
  try{
   const result=await compareCopies(api,(n,total)=>notify(n===total?'Conferindo a lista novamente…':n+' de '+total+' tarefas comparadas. Mantenha esta aba aberta.'),()=>stop.current);
   if(alive.current)setReport({...result,time:new Date().toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo'})});
  }catch(e){if(alive.current)warn(e.message)}
  finally{lock.current=false;if(alive.current){setBusy(false);notify('')}}
 }
 const review=report?.rows.filter(r=>!r.closed||r.issues.length||r.delta).sort((a,b)=>Number(!!a.closed)-Number(!!b.closed)||String(a.at).localeCompare(String(b.at)));
 return <section className="bb-admin-form">
  <h3>Conferência antes da troca</h3>
  <p>Compare os pedidos com o ClickUp e confira as comandas salvas. A consulta não altera pedidos, pagamentos, agenda ou entregas.</p>
  <div className="bb-actions">
   <button type="button" disabled={busy} onClick={compare}>Comparar com o ClickUp</button>
   {progress&&<button type="button" className="soft" onClick={()=>{stop.current=true}}>Interromper comparação</button>}
  </div>
  {progress&&<p role="status">{progress}</p>}
  {error&&<p role="alert" className="bb-alert">{error}</p>}
  {report&&<>
   <p role="status"><b>Comparação concluída em {report.time} (Brasília)</b></p>
   <p>{report.source} tarefas na origem · {report.local} cópias na Central · {report.matched} registros idênticos nos campos importados · {report.verified} comandas verificadas</p>
   <p>{report.reviewed} de {report.open} pedidos em aberto com valores conferidos e cópia idêntica. Recebido nesses pedidos <b>{money(report.paid)}</b> · A receber <b>{money(report.balance)}</b></p>
   <p>{report.history} concluídos sem conferência financeira ficam no histórico, fora dos saldos acima. Há {report.differences} diferenças nas parcelas originais. O saldo conferido usa o total menos o recebido.</p>
   <h3>Pedidos em aberto e pontos a conferir</h3>
   {!review.length&&<p>Nenhum registro para exibir nesta seleção.</p>}
   {review.map(r=><article className="bb-admin-line" key={r.id}><div>
    <b>{r.name||'Pedido'} · {r.code}</b>
    <p>{r.at&&r.at.slice(0,10).split('-').reverse().join('/')+' às '+r.at.slice(11,16)+' · '}{r.closed?'Histórico':r.closed===false?'Em aberto':'Sem cópia'}
     {(r.match||r.confirmed)&&r.reviewed&&(' · '+(r.balance===0?'Quitado':'Saldo '+money(r.balance)))}</p>
    {!!r.delta&&<p>Parcelas originais menos total do pedido {money(r.delta)}</p>}
    {r.issues.length>0&&<p className="bb-alert">{r.issues.join(' · ')}</p>}
   </div><a href={'https://app.clickup.com/t/'+encodeURIComponent(r.id)} target="_blank" rel="noopener noreferrer">Ver origem</a></article>)}
   <p>Repita a consulta após qualquer alteração. A comparação não transfere arquivos adicionais nem ativa a Central no site.</p>
  </>}
 </section>;
}

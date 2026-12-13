'use client';
import {useState,useEffect,useRef} from 'react';
const dateBH=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const label=v=>new Date(v).toLocaleString('pt-BR',{timeZone:'America/Sao_Paulo',dateStyle:'short',timeStyle:'short'});
export default function CalendarSync({api,revision}){
 const [date,setDate]=useState(dateBH),[view,setView]=useState('week'),[data,setData]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[start,setStart]=useState('10:00'),[end,setEnd]=useState('11:00'),[reason,setReason]=useState('');
 const seq=useRef(0);
 async function load(){const n=++seq.current;setError('');setBusy(true);try{const r=await api({action:'calendarioSimular',date,view});if(n===seq.current)setData(r)}catch(e){if(n===seq.current)setError(e.message)}finally{if(n===seq.current)setBusy(false)}}
 useEffect(()=>{void load();return()=>{seq.current++}},[date,view,revision]);
 async function mutate(input){if(busy)return;setBusy(true);setError('');try{await api(input);await load()}catch(e){setError(e.message);setBusy(false)}}
 return <section>
  <h2>Google Agenda — prévia de sincronização</h2>
  <p>Mostra como os pedidos confirmados serão enviados à agenda. Nenhum evento real é criado, alterado ou excluído nesta fase. Duração inicial de 30 minutos por encomenda.</p>
  <div className="bb-actions"><label>Data de referência<input type="date" value={date} onChange={e=>{if(e.target.value)setDate(e.target.value)}}/></label><label>Período<select value={view} onChange={e=>setView(e.target.value)}><option value="day">Dia</option><option value="week">Semana</option><option value="month">Mês</option></select></label><button type="button" className="soft" disabled={busy} onClick={load}>Atualizar prévia</button></div>
  {error&&<p className="bb-alert" role="alert">{error}</p>}{busy&&<p role="status">Atualizando…</p>}
  {data&&<><h3>{data.events.length} evento(s) de teste</h3>{data.truncated&&<p className="bb-alert">Período muito extenso; reduza para conferir todos os registros.</p>}{!data.events.length&&<p>Nenhuma encomenda confirmada no período.</p>}{data.events.map(e=><article className="bb-admin-form" key={e.id}><b>{e.summary}</b><p>{label(e.start.dateTime)} · até {label(e.end.dateTime)}</p><p style={{whiteSpace:'pre-wrap'}}>{e.description}</p></article>)}<h3>Bloqueios fictícios</h3>{!data.blocks.length&&<p>Nenhum bloqueio neste período.</p>}{data.blocks.map(b=><article className="bb-admin-form" key={b.id}><b>{b.label}</b><p>{label(b.start_at)} — {label(b.end_at)}</p><button type="button" className="soft" disabled={busy} onClick={()=>{if(window.confirm('Remover este bloqueio fictício?'))void mutate({action:'calendarioDesbloquear',id:b.id,checked:true})}}>Remover bloqueio</button></article>)}</>}
  <form className="bb-admin-form" onSubmit={e=>{e.preventDefault();if(window.confirm('Bloquear este horário somente na homologação?'))void mutate({action:'calendarioBloquear',date,start,end,label:reason,checked:true})}}>
   <h3>Simular indisponibilidade</h3><p>O bloqueio vale para novos pedidos do checkout de testes e não cancela encomendas existentes.</p>
   <label>Início<input type="time" value={start} onChange={e=>setStart(e.target.value)} required/></label><label>Fim<input type="time" value={end} onChange={e=>setEnd(e.target.value)} required/></label><label>Motivo fictício<input value={reason} maxLength={100} onChange={e=>setReason(e.target.value)} placeholder="Indisponível"/></label><button disabled={busy}>Bloquear horário de teste</button>
  </form>
 </section>
}

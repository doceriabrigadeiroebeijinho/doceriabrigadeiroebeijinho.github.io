'use client';
import {useState,useEffect,useRef} from 'react';
export default function Conversation({api,onRefresh,onOpenOrder}){
 const [messages,setMessages]=useState([]),[result,setResult]=useState(null),[text,setText]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState(''),[handoffs,setHandoffs]=useState([]),[requestId,setRequestId]=useState(()=>globalThis.crypto.randomUUID());
 const lock=useRef(false),bottom=useRef(null);
 async function pending(){try{const r=await api({action:'conversaPendencias'});setHandoffs(r.handoffs||[]);}catch(e){setError(e.message)}}
 async function send(next,id=requestId){
  if(lock.current)return;lock.current=true;setBusy(true);setError('');
  try{
   const r=await api({action:'conversaSimular',requestId:id,messages:next});
   setMessages(next);setResult(r);setText('');
   if(r.code)await onRefresh();
   if(r.handoff)await pending();
  }catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}
 }
 useEffect(()=>{void send([]);void pending()},[]);
 useEffect(()=>{if(messages.length)bottom.current?.scrollIntoView({block:'nearest'})},[messages.length]);
 function restart(){const id=globalThis.crypto.randomUUID();setRequestId(id);void send([],id);}
 async function resolve(id){if(lock.current)return;lock.current=true;setBusy(true);try{await api({action:'conversaResolver',id,checked:true});await pending();}catch(e){setError(e.message)}finally{lock.current=false;setBusy(false)}}
 const last=result?.transcript?.at(-1);
 return <section>
  <h2>Simulador de atendimento</h2>
  <p>Converse como um cliente fictício. Este é um protótipo de regras, não uma IA generativa nem uma conversa real no WhatsApp. Não informe dados reais.</p>
  <button type="button" className="soft" disabled={busy} onClick={restart}>Nova conversa</button>
  {error&&<p className="bb-alert" role="alert">{error}</p>}
  <div className="bb-chat" aria-live="polite">
   {(result?.transcript||[]).map((m,i)=><div key={i} className={'bb-chat-message '+(m.role==='customer'?'bb-chat-customer':'bb-chat-assistant')}><small>{m.role==='customer'?'Cliente fictício':'Doceria'}</small><p>{m.text}</p></div>)}
   <div ref={bottom}/>
  </div>
  {busy&&<p role="status">Processando simulação…</p>}
  {result?.status==='collecting'&&<>
   <div className="bb-actions">{(last?.options||[]).map(option=><button type="button" className="soft" disabled={busy} key={option} onClick={()=>send([...messages,option])}>{option}</button>)}</div>
   <form className="bb-chat-form" onSubmit={e=>{e.preventDefault();if(text.trim())void send([...messages,text.trim()])}}><label>Mensagem fictícia<input value={text} maxLength={500} onChange={e=>setText(e.target.value)} placeholder="Ex.: Qual o prazo?" required/></label><button disabled={busy||!text.trim()}>Enviar</button></form>
  </>}
  {result?.code&&<div className="bb-alert"><b>Pedido de teste criado: {result.code}</b><p>Em análise; pagamento recebido: R$ 0,00.</p><button className="soft" onClick={()=>onOpenOrder(result.code)}>Localizar pedido</button></div>}
  {result?.handoff&&<p className="bb-alert">Encaminhado à fila simulada: {result.reason}. Respostas automáticas pausadas.</p>}
  <h3>Exceções do atendimento (simuladas)</h3>
  <button type="button" className="soft" disabled={busy} onClick={pending}>Atualizar pendências</button>
  {!handoffs.length&&<p>Nenhuma pendência de teste.</p>}
  {handoffs.map(h=>{const s=JSON.parse(h.summary);return <article className="bb-admin-form" key={h.id}><b>{h.reason}</b><p>{[s.name,s.date,s.time,s.service,s.cep,s.address,s.note].filter(Boolean).join(' · ')}</p>{s.items.map((i,n)=><p key={n}>{i.quantity} × {i.name} · {i.variant}</p>)}{s.inProgress?.cake&&<p>Escolha em andamento: {Object.values(s.inProgress).filter(Boolean).join(' · ')}</p>}<button type="button" className="soft" disabled={busy} onClick={()=>{if(window.confirm('Arquivar esta pendência fictícia?'))void resolve(h.id)}}>Arquivar simulação</button></article>})}
 </section>;
}

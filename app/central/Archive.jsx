'use client';
import {useEffect,useRef,useState} from 'react';
const brl=n=>(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
function File({code,api}){
 const [png,show]=useState(''),[error,warn]=useState('');
 return <><button type="button" className="soft" onClick={async()=>{if(png)return show('');try{show('data:image/png;base64,'+(await api({action:'imagem',code})).png)}catch(e){warn(e.message)}}}>{png?'Ocultar comanda':'Ver comanda'}</button>
 {error&&<p role="alert">{error}</p>}
 {png&&<a href={png} download={code+'-comanda.png'}><img src={png} alt={'Baixar comanda '+code} style={{maxWidth:'100%'}}/></a>}</>
}
export default function Archive({api,onRefresh}){
 const [data,set]=useState(null),[term,filter]=useState(''),[message,notify]=useState(''),[busy,lock]=useState(false),[error,warn]=useState('');
 const working=useRef(false);
 async function refresh(){set(await api({action:'arquivo'}))}
 useEffect(()=>{refresh().catch(e=>warn(e.message))},[]);
 async function move(){
  if(working.current)return;
  working.current=true;lock(true);warn('');
  try{
   let offset=0,version=null;
   do{
    notify(offset+' pedidos conferidos. Mantenha a aba aberta.');
    const r=await api({action:'transferir',checked:true,offset,version});
    if(r.next<=offset)throw Error('Confira o lote.');
    offset=r.next;version=r.version;
    if(offset===r.total)break;
   }while(offset<=1000);
   await refresh();await onRefresh();notify('Transferência conferida. Nenhum aviso enviado.');
  }catch(e){notify('');warn(e.message)}finally{lock(false);working.current=false}
 }
 return <section><h2>Acervo de encomendas</h2>
 {data&&<><p>{data.stats.total} pedidos · {data.stats.files} comandas · {data.stats.active||0} transferidos para a operação</p>
 <p>Valores da data de migração. Acompanhe os recebimentos posteriores em Financeiro.</p>
 <button disabled={busy} onClick={move}>Transferir pedidos conferidos</button>
 <label>Buscar no acervo<input type="search" value={term} onChange={e=>filter(e.target.value)}/></label></>}
 {!!message&&<p role="status">{message}</p>}{error&&<p role="alert">{error}</p>}
 {data?.rows.filter(r=>[r.code,r.snapshot.name,r.snapshot.phone].join(' ').toLowerCase().includes(term.toLowerCase())).map(r=>{
 const t=r.snapshot;
 return <details className="bb-import-order" key={r.code}><summary>{t.name} · {r.code} · {t.at.slice(0,10).split('-').reverse().join('/')} · {r.closed?'Concluído':'Transferido'}</summary>
 <p>{t.phone} · {t.service} · {t.address}</p><p style={{whiteSpace:'pre-wrap'}}>{t.items}</p><p>{t.personalization}</p>
 <p>Total {brl(t.total)} · {r.paid===null?'Pagamento histórico sem conferência':'Recebido na migração '+brl(r.paid)}</p><File api={api} code={r.code}/></details>})}</section>
}
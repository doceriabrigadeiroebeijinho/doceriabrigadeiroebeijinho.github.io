'use client';
import {useEffect,useState} from 'react';
import {contactGroups,searchRows} from '../../central/clickup-directory.mjs';
import {ImportedDetails} from './Migration';

const dateLabel=at=>at?at.slice(0,10).split('-').reverse().join('/')+' às '+at.slice(11,16):'Data a conferir';
const count=(n,label)=>n+' '+label+(n===1?'':'s');
const brl=amount=>Number.isInteger(amount)?(amount/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'Valor a conferir';
function OrderEntry({row,api}){
 const t=row.task;
 return <details className="bb-import-order">
  <summary>
   <strong>{t.name||t.title}</strong> · {t.originalCode} · {brl(t.total)}
   <small>{dateLabel(t.at)} · {t.service} · {t.status}{t.missing.length?' · Conferir dados':''}</small>
  </summary>
  <ImportedDetails t={t} bytes={row.bytes} api={api}/>
 </details>;
}
export default function ImportedDirectory({api,mode,search,revision}){
 const [rows,setRows]=useState(null),[error,setError]=useState(''),[stage,setStage]=useState('all'),[retry,setRetry]=useState(0);
 useEffect(()=>{
  let active=true;
  setError('');
  api({action:'migracaoPreparados'}).then(r=>{if(active)setRows(r.rows)}).catch(e=>{if(active){setRows(null);setError(e.message)}});
  return ()=>{active=false};
 },[api,revision,retry]);
 if(error)return <p role="alert" className="bb-alert">Não foi possível carregar o histórico do ClickUp. {error} <button type="button" onClick={()=>setRetry(n=>n+1)}>Tentar de novo</button></p>;
 if(!rows)return <p role="status">Carregando o histórico do ClickUp…</p>;
 if(!rows.length)return <p>Sem encomendas importadas. Consulte a aba Migração ClickUp.</p>;
 const clients=mode==='clientes';
 const matches=searchRows(rows,search,clients?'all':stage);
 const groups=contactGroups(matches);
 const files=matches.filter(r=>r.bytes>0).length;
 return <section className="bb-import-list">
  <div className="bb-head">
   <h2>{clients?'Clientes do ClickUp':'Pedidos do ClickUp'}</h2>
   <span>{clients?count(groups.length,'contato')+' · ':''}{count(matches.length,'pedido')} · {count(files,'comanda')}</span>
  </div>
  <p>Histórico para consulta. Abra uma linha para conferir os dados e a comanda. Consulte as conferências de pagamento na aba Financeiro.</p>
  {!clients&&<label>Exibir pedidos importados<select value={stage} onChange={e=>setStage(e.target.value)}>
   <option value="all">Todos ({rows.length})</option>
   <option value="open">Em progresso ou pendentes ({searchRows(rows,'','open').length})</option>
   <option value="done">Concluídos ({searchRows(rows,'','done').length})</option>
   <option value="review">Dados a conferir ({searchRows(rows,'','review').length})</option>
  </select></label>}
  {!matches.length&&<p>Nenhum resultado no histórico para essa busca.</p>}
  {clients?groups.map(g=><details key={g.key} className="bb-import-contact">
    <summary><strong>{g.name}</strong> · {g.phone||'Telefone a conferir'} · {count(g.rows.length,'pedido')}</summary>
    {g.rows.map(r=><OrderEntry key={r.task.id} row={r} api={api}/>)}
   </details>):matches.map(r=><OrderEntry key={r.task.id} row={r} api={api}/>)}
  {rows.length===100&&<p>A consulta mostra as 100 cópias mais recentes.</p>}
 </section>;
}

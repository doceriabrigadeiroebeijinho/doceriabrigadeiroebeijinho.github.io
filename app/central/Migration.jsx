'use client';
import Cutover from './Cutover';
import {useState,useRef} from 'react';
const money=n=>n===null||n===undefined?'Não identificado':(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
function Detail({t,bytes}){
 return <div>
  <p><b>{t.title||t.id}</b> · {t.status||'Status não informado'}</p>
  <p>Código original: {t.originalCode||'Não identificado'} · {t.at?t.at.slice(0,10).split('-').reverse().join('/')+' '+t.at.slice(11,16):'Data não identificada'}</p>
  <p>{t.name||'Cliente não identificado'} · {t.phone} · {t.service}</p>
  {t.deliveryConfirmedAt&&<p>Entrega confirmada na Central · Situação na cópia original do ClickUp — {t.importedStatus}</p>}
  {t.headerSource&&<p>{t.headerSource}</p>}
  {t.address&&<p>{t.address}</p>}
  <p>Total previsto: {money(t.total)} · Entrada prevista: {money(t.deposit)} · Saldo previsto: {money(t.balance)}</p>
  <p><b>Recebimentos</b> · Veja a conferência na aba Financeiro. Os valores importados são previsões.</p>
  <p style={{whiteSpace:'pre-wrap'}}>{t.items}</p><p style={{whiteSpace:'pre-wrap'}}>{t.personalization}</p>
  {t.customFields.length>0&&<p>Campos personalizados encontrados: {t.customFields.join(', ')}</p>}
  <p>{t.attachments===null?'Anexos ainda não inventariados.':bytes?'Comanda salva na central · '+bytes+' bytes':t.attachments.length+' anexo(s) na origem.'}</p>
  {t.attachments?.map(a=><p key={a.id}>{a.name||a.id}</p>)}
  {t.missing.length>0&&<p className="bb-alert">Conferir: {t.missing.join(', ')}.</p>}
 </div>;
}
export function ImportedDetails({t,bytes,api}){
 return <>
  <Detail t={t} bytes={bytes}/>
  {Number.isInteger(t.balance)&&Number.isInteger(t.deposit)&&Number.isInteger(t.total)&&t.deposit+t.balance!==t.total&&<p>Diferença entre parcelas e total original de {money(t.deposit+t.balance-t.total)}. Saldo calculado pelo total menos a entrada prevista de {money(t.total-t.deposit)}. Confira o recebimento antes de cobrar.</p>}
  <div className="bb-actions"><a href={'https://app.clickup.com/t/'+encodeURIComponent(t.id)} target="_blank" rel="noopener noreferrer">Ver original no ClickUp</a></div>
  {!!bytes&&<Comanda api={api} task={t}/>}
 </>;
}
function Archive({rows,api,refresh,busy}){
 const [filter,setFilter]=useState(''),[mode,setMode]=useState('todos'),[progress,setProgress]=useState(''),[running,setRunning]=useState(false),[problem,setProblem]=useState('');
 const stop=useRef(false),lock=useRef(false);
 const key=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
 const visible=rows.filter(({task:t,bytes})=>
  (mode==='todos'||mode==='pendencias'&&t.missing.length||mode==='abertos'&&key(t.status)!=='concluido'||mode==='arquivos'&&!bytes)&&
  key([t.title,t.phone,t.originalCode,t.name,t.items,t.at].join(' ')).includes(key(filter.trim()))
 ).sort((a,b)=>(b.task.at||'').localeCompare(a.task.at||''));
 const files=rows.filter(r=>r.task.attachments?.some(a=>a.name===r.task.originalCode+'-comanda.png'));
 const pending=files.filter(r=>!r.bytes);
 async function copyFiles(){
  if(lock.current||busy)return;
  lock.current=true;stop.current=false;setRunning(true);setProblem('');
  let count=0,failed=[];
  try{
   for(let i=0;i<pending.length&&!stop.current;i+=3){
    setProgress('Copiando e verificando as comandas. '+i+' de '+pending.length+' processadas.');
    const batch=pending.slice(i,i+3);
    const results=await Promise.allSettled(batch.map(r=>api({action:'comandaCopiar',id:r.task.id,checked:true})));
    results.forEach((r,j)=>{if(r.status==='fulfilled')count++;else failed.push(batch[j].task.originalCode+' — '+r.reason.message)});
    if(failed.length>=3&&count===0)break;
   }
   setProgress(count+' comandas copiadas e verificadas. '+failed.length+' falhas.'+(stop.current?' Cópia interrompida.':''));
   setProblem(failed.join(' · '));
   await refresh();
  }finally{lock.current=false;setRunning(false)}
 }
 const known=rows.filter(r=>Number.isInteger(r.task.total));
 const contacts=new Set(rows.map(r=>r.task.phone.replace(/\D/g,'').replace(/^55(?=\d{10,11}$)/,'')).filter(Boolean));
 return <>
 <section className="bb-admin-form">
  <h3>Histórico do ClickUp</h3>
  <p>{known.length} pedidos com total informado · {money(known.reduce((sum,r)=>sum+r.task.total,0))} em encomendas · {contacts.size} telefones distintos</p>
  <p>Os valores incluem pedidos concluídos. Consulte os recebimentos na aba Financeiro.</p>
  <p>{files.length-pending.length} de {files.length} comandas salvas e verificadas na central. Os originais permanecem no ClickUp.</p>
  {pending.length>0&&<button type="button" disabled={busy||running} onClick={copyFiles}>Copiar comandas pendentes</button>}
  {running&&<button type="button" onClick={()=>{stop.current=true}}>Interromper após o lote</button>}
  {progress&&<p role="status">{progress}</p>}
  {problem&&<p className="bb-alert" role="alert">{problem}</p>}
  <label>Buscar no histórico<input type="search" value={filter} placeholder="Nome, código, telefone ou item" onChange={e=>setFilter(e.target.value)}/></label>
  <label>Exibir<select value={mode} onChange={e=>setMode(e.target.value)}>
   <option value="todos">Todas as encomendas</option><option value="abertos">Em progresso ou pendentes</option><option value="pendencias">Dados a conferir</option><option value="arquivos">Sem comanda na central</option>
  </select></label>
  <p>{visible.length} de {rows.length} encomendas exibidas</p>
 </section>
 {visible.map(({task:t,bytes})=><article key={t.id} className="bb-admin-form">
  <ImportedDetails t={t} bytes={bytes} api={api}/>
 </article>)}
 </>;
}
function Comanda({api,task}){
 const [png,setPng]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 async function toggle(){
  if(png){setPng('');return}
  setBusy(true);setMessage('');
  try{const result=await api({action:'comandaLer',id:task.id});setPng('data:image/png;base64,'+result.png)}
  catch(e){setMessage(e.message)}
  finally{setBusy(false)}
 }
 return <>
  <button type="button" className="soft" disabled={busy} onClick={toggle}>{png?'Ocultar comanda':'Ver comanda salva'}</button>
  {message&&<p role="alert">{message}</p>}
  {png&&<><a href={png} download={task.originalCode+'-comanda.png'}>Baixar comanda</a>
  <img alt={'Comanda '+task.originalCode} style={{maxWidth:'100%',height:'auto'}} src={png}/></>}
 </>;
}
export default function Migration({api}){
 const [page,setPage]=useState(0),[archived,setArchived]=useState(false),[data,setData]=useState(null),[detail,setDetail]=useState(null),[saved,setSaved]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[checked,setChecked]=useState(false);
 const [batchChecked,setBatchChecked]=useState(false),[batch,setBatch]=useState(null),[summary,setSummary]=useState(null);
 const lock=useRef(false),stop=useRef(false);
 async function run(action,after){if(lock.current)return;lock.current=true;setBusy(true);setError('');setMessage('');try{after(await api(action))}catch(e){setError(e.message)}finally{setBusy(false);lock.current=false}}
 async function startBatch(){
  if(lock.current||!batchChecked)return;
  lock.current=true;stop.current=false;setBusy(true);setError('');setMessage('');setBatchChecked(false);setDetail(null);setData(null);setSaved(null);setSummary(null);
  const totals={preparado:0,duplicado:0,divergente:0,scanned:0};
  try{
   for(const archived of [false,true]){
    let page=0,offset=0,signature=null;
    while(page<=1000){
     if(stop.current){setMessage('Cópia interrompida. Pode reiniciar sem duplicar os registros.');return;}
     setBatch({...totals,archived,page,offset,complete:false});
     const r=await api({action:'migracaoLote',page,offset,archived,signature,checked:true});
     for(const k of ['preparado','duplicado','divergente'])totals[k]+=r.counts[k];
     totals.scanned+=r.scanned;
     setBatch({...totals,archived,page,offset,complete:false});
     if(r.errors.length){setError('Alguns detalhes não foram consultados: '+r.errors.map(e=>e.id).join(', ')+'. Reinicie a cópia para repetir a consulta.');return;}
     if(r.nextOffset!==null){offset=r.nextOffset;signature=r.signature;continue;}
     if(!r.hasMore)break;
     page++;offset=0;signature=null;
    }
    if(page>1000)throw new Error('Limite de páginas alcançado. Inventário incompleto.');
   }
   setBatch({...totals,complete:true});setSummary(await api({action:'migracaoResumo'}));
   setMessage('Leitura em lote concluída. Nenhum pedido foi ativado; divergências e pagamentos precisam de conferência.');
  }catch(e){setError(e.message+' As cópias salvas permanecem disponíveis.');}
  finally{setBusy(false);lock.current=false;}
 }
 function load(p=0,a=archived){setDetail(null);setChecked(false);setSaved(null);setData(null);setPage(p);setArchived(a);void run({action:'migracaoListar',page:p,archived:a},setData)}
 function open(id){setDetail(null);setChecked(false);void run({action:'migracaoDetalhe',id,page,archived},setDetail)}
 return <section>
  <h2>Migração do ClickUp</h2>
  <Cutover api={api} busy={busy} lock={lock} setBusy={setBusy}/>
  <p>A cópia para conferência preserva a lista original, sem ativar a produção ou o financeiro. Use “Ver cópias preparadas” para buscar pedidos e copiar as comandas.</p>
  <p>Use o ambiente privado de homologação. Ao preparar uma cópia, os dados de conferência ficam em uma tabela isolada acessível somente à administração; o ClickUp permanece como fonte original.</p>
  <div className="bb-actions"><button type="button" disabled={busy} onClick={()=>load(0,false)}>Consultar pedidos do ClickUp</button><button type="button" className="soft" disabled={busy} onClick={()=>load(0,true)}>Consultar arquivados</button><button type="button" className="soft" disabled={busy} onClick={()=>{setDetail(null);setData(null);void run({action:'migracaoPreparados'},r=>setSaved(r.rows))}}>Ver cópias preparadas</button></div>
  <section className="bb-admin-form"><h3>Preparar todas as encomendas em lote</h3><p>Consulta as tarefas e seus detalhes, incluindo fechadas e arquivadas, em pequenos lotes. Nenhum pedido entra na agenda ou no financeiro. Mantenha a aba aberta durante a operação; é possível interromper e reiniciar sem duplicar.</p><label><input type="checkbox" checked={batchChecked} disabled={busy} onChange={e=>setBatchChecked(e.target.checked)}/> Autorizo copiar os dados de conferência para o ambiente privado de homologação.</label><div className="bb-actions"><button type="button" disabled={busy||!batchChecked} onClick={()=>void startBatch()}>Preparar todas as encomendas</button>{busy&&batch&&!batch.complete&&<button type="button" className="soft" onClick={()=>{stop.current=true}}>Interromper após este lote</button>}<button type="button" className="soft" disabled={busy} onClick={()=>void run({action:'migracaoResumo'},setSummary)}>Atualizar resumo</button></div>{batch&&<p role="status">{batch.scanned} registros consultados · {batch.preparado} preparados ou corrigidos · {batch.duplicado} repetidos · {batch.divergente} divergentes{!batch.complete&&' · '+(batch.archived?'Arquivados':'Não arquivados')+' · Página '+(batch.page+1)}</p>}{summary&&<><p><b>{summary.total} cópias isoladas no momento da importação</b> · {summary.missing} com campos ou valores a revisar na origem · {summary.attachments} anexos identificados na origem · {summary.unknownAttachments} com anexos ainda desconhecidos · {summary.duplicateCodes} códigos originais repetidos.</p><p>As situações abaixo são as originais. Veja as entregas e os recebimentos confirmados na aba Financeiro.</p>{summary.byStatus.map(s=><p key={s.status}>{s.status}: {s.count}</p>)}</>}</section>
  {busy&&<p role="status">Consultando…</p>}{error&&<p className="bb-alert" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {data&&<>
    <p><b>{data.tasks.length} tarefas nesta página</b> · Página {page+1} · {archived?'Arquivadas':'Não arquivadas'} · {data.stagedCount} cópias de conferência no banco antes desta consulta.</p>
    <p>Inclui tarefas fechadas. Não é a contagem total até conferir todas as páginas e arquivados.</p>
    <div className="bb-actions"><button type="button" className="soft" disabled={busy||page===0} onClick={()=>load(page-1)}>Anterior</button><button type="button" className="soft" disabled={busy||!data.hasMore} onClick={()=>load(page+1)}>Próxima página</button></div>
    {data.tasks.map(t=><div key={t.id} className="bb-admin-line"><div><b>{t.title||t.id}</b><p>{t.status} · {t.at?.slice(0,10)||'Data a conferir'} · {money(t.total)} · {t.missing.length?'Revisar campos':'Campos básicos encontrados'}</p></div><button type="button" className="soft" disabled={busy} onClick={()=>open(t.id)}>Conferir detalhes</button></div>)}
  </>}
  {detail&&<article className="bb-admin-form"><h3>Conferência individual</h3><Detail t={detail.task}/><label><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> Autorizo copiar estes dados para a área isolada de migração, sem registrar pagamento, confirmar pedido ou alterar o ClickUp.</label><button type="button" disabled={busy||!checked} onClick={()=>void run({action:'migracaoPreparar',id:detail.task.id,page,archived,fingerprint:detail.fingerprint,checked:true},r=>{setMessage(r.status==='preparado'?'Cópia preparada com sucesso.':r.status==='duplicado'?'Cópia já existente; não foi duplicada.':'Cópia divergente; não foi substituída.');setChecked(false)})}>Preparar cópia para migração</button></article>}
  {saved&&<><h3>Cópias isoladas (até 100 mais recentes)</h3>{!saved.length&&<p>Nenhuma cópia preparada.</p>}{saved.length>0&&<Archive rows={saved} busy={busy} api={api} refresh={()=>run({action:'migracaoPreparados'},r=>setSaved(r.rows))}/>}</>}
 </section>;
}


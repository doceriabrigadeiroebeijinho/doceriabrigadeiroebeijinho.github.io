'use client';
import {useState,useRef} from 'react';
const money=n=>n===null||n===undefined?'Não identificado':(n/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
function Detail({t}){
 return <div>
  <p><b>{t.title||t.id}</b> · {t.status||'Status não informado'}</p>
  <p>Código original: {t.originalCode||'Não identificado'} · {t.at?t.at.slice(0,10).split('-').reverse().join('/')+' '+t.at.slice(11,16):'Data não identificada'}</p>
  <p>{t.name||'Cliente não identificado'} · {t.phone} · {t.service}</p>
  {t.address&&<p>{t.address}</p>}
  <p>Total previsto: {money(t.total)} · Entrada prevista: {money(t.deposit)} · Saldo previsto: {money(t.balance)}</p>
  <p><b>Recebido: não conferido.</b> {t.paymentReview}</p>
  <p style={{whiteSpace:'pre-wrap'}}>{t.items}</p><p style={{whiteSpace:'pre-wrap'}}>{t.personalization}</p>
  {t.customFields.length>0&&<p>Campos personalizados encontrados: {t.customFields.join(', ')}</p>}
  <p>{t.attachments===null?'Anexos ainda não inventariados.':t.attachments.length+' anexo(s) identificado(s) — arquivos ainda não copiados.'}</p>
  {t.attachments?.map(a=><p key={a.id}>{a.name||a.id}</p>)}
  {t.missing.length>0&&<p className="bb-alert">Conferir: {t.missing.join(', ')}.</p>}
 </div>;
}
function ReviewTotals({rows}){
 const valid=rows.map(r=>r.task).filter(t=>!t.missing.length&&Number.isInteger(t.balance));
 const sum=field=>money(valid.reduce((n,t)=>n+t[field],0));
 const contacts=new Set(valid.map(t=>t.phone.replace(/\D/g,'')).filter(Boolean));
 return <section className="bb-admin-form">
   <h3>Conferência dos valores previstos</h3>
   <p>{valid.length} de {rows.length} encomendas exibidas com valores consistentes e campos básicos completos · {contacts.size} telefones distintos nesse grupo.</p>
   {valid.length>0&&<p>Total dos pedidos {sum('total')} · Entradas previstas {sum('deposit')} · Saldos previstos {sum('balance')}</p>}
   <p>O resumo inclui pedidos concluídos. Confira os pagamentos antes de fazer lançamentos ou cobranças. Os anexos permanecem no ClickUp.</p>
 </section>;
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
  <p>Inventário de leitura da lista atualmente conectada ao site. Nenhuma tarefa é alterada, nenhum arquivo é baixado e nenhuma encomenda entra em produção ou no financeiro por esta aba.</p>
  <p>Use o ambiente privado de homologação. Ao preparar uma cópia, os dados de conferência ficam em uma tabela isolada acessível somente à administração; o ClickUp permanece como fonte original.</p>
  <div className="bb-actions"><button type="button" disabled={busy} onClick={()=>load(0,false)}>Consultar pedidos do ClickUp</button><button type="button" className="soft" disabled={busy} onClick={()=>load(0,true)}>Consultar arquivados</button><button type="button" className="soft" disabled={busy} onClick={()=>{setDetail(null);setData(null);void run({action:'migracaoPreparados'},r=>setSaved(r.rows))}}>Ver cópias preparadas</button></div>
  <section className="bb-admin-form"><h3>Preparar todas as encomendas em lote</h3><p>Consulta as tarefas e seus detalhes, incluindo fechadas e arquivadas, em pequenos lotes. Nenhum pedido entra na agenda ou no financeiro. Mantenha a aba aberta durante a operação; é possível interromper e reiniciar sem duplicar.</p><label><input type="checkbox" checked={batchChecked} disabled={busy} onChange={e=>setBatchChecked(e.target.checked)}/> Autorizo copiar os dados de conferência para o ambiente privado de homologação.</label><div className="bb-actions"><button type="button" disabled={busy||!batchChecked} onClick={()=>void startBatch()}>Preparar todas as encomendas</button>{busy&&batch&&!batch.complete&&<button type="button" className="soft" onClick={()=>{stop.current=true}}>Interromper após este lote</button>}<button type="button" className="soft" disabled={busy} onClick={()=>void run({action:'migracaoResumo'},setSummary)}>Atualizar resumo</button></div>{batch&&<p role="status">{batch.scanned} registros consultados · {batch.preparado} preparados ou corrigidos · {batch.duplicado} repetidos · {batch.divergente} divergentes{!batch.complete&&' · '+(batch.archived?'Arquivados':'Não arquivados')+' · Página '+(batch.page+1)}</p>}{summary&&<><p><b>{summary.total} cópias isoladas</b> · {summary.missing} com campos incompletos · {summary.attachments} anexos identificados (não copiados) · {summary.unknownAttachments} com anexos ainda desconhecidos · {summary.duplicateCodes} códigos originais repetidos.</p><p>Todos os pagamentos permanecem não conferidos.</p>{summary.byStatus.map(s=><p key={s.status}>{s.status}: {s.count}</p>)}</>}</section>
  {busy&&<p role="status">Consultando…</p>}{error&&<p className="bb-alert" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {data&&<>
    <p><b>{data.tasks.length} tarefas nesta página</b> · Página {page+1} · {archived?'Arquivadas':'Não arquivadas'} · {data.stagedCount} cópias de conferência no banco antes desta consulta.</p>
    <p>Inclui tarefas fechadas. Não é a contagem total até conferir todas as páginas e arquivados.</p>
    <div className="bb-actions"><button type="button" className="soft" disabled={busy||page===0} onClick={()=>load(page-1)}>Anterior</button><button type="button" className="soft" disabled={busy||!data.hasMore} onClick={()=>load(page+1)}>Próxima página</button></div>
    {data.tasks.map(t=><div key={t.id} className="bb-admin-line"><div><b>{t.title||t.id}</b><p>{t.status} · {t.at?.slice(0,10)||'Data a conferir'} · {money(t.total)} · {t.missing.length?'Revisar campos':'Campos básicos encontrados'}</p></div><button type="button" className="soft" disabled={busy} onClick={()=>open(t.id)}>Conferir detalhes</button></div>)}
  </>}
  {detail&&<article className="bb-admin-form"><h3>Conferência individual</h3><Detail t={detail.task}/><label><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> Autorizo copiar estes dados para a área isolada de migração, sem registrar pagamento, confirmar pedido ou alterar o ClickUp.</label><button type="button" disabled={busy||!checked} onClick={()=>void run({action:'migracaoPreparar',id:detail.task.id,page,archived,fingerprint:detail.fingerprint,checked:true},r=>{setMessage(r.status==='preparado'?'Cópia preparada com sucesso.':r.status==='duplicado'?'Cópia já existente; não foi duplicada.':'Cópia divergente; não foi substituída.');setChecked(false)})}>Preparar cópia para migração</button></article>}
  {saved&&<><h3>Cópias isoladas (até 100 mais recentes)</h3>{!saved.length&&<p>Nenhuma cópia preparada.</p>}{saved.length>0&&<ReviewTotals rows={saved}/>}{saved.map(r=><article key={r.task.id} className="bb-admin-form"><Detail t={r.task}/></article>)}</>}
 </section>;
}

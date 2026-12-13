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
export default function Migration({api}){
 const [page,setPage]=useState(0),[archived,setArchived]=useState(false),[data,setData]=useState(null),[detail,setDetail]=useState(null),[saved,setSaved]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[message,setMessage]=useState(''),[checked,setChecked]=useState(false);
 const lock=useRef(false);
 async function run(action,after){if(lock.current)return;lock.current=true;setBusy(true);setError('');setMessage('');try{after(await api(action))}catch(e){setError(e.message)}finally{setBusy(false);lock.current=false}}
 function load(p=0,a=archived){setDetail(null);setChecked(false);setSaved(null);setData(null);setPage(p);setArchived(a);void run({action:'migracaoListar',page:p,archived:a},setData)}
 function open(id){setDetail(null);setChecked(false);void run({action:'migracaoDetalhe',id,page,archived},setDetail)}
 return <section>
  <h2>Migração do ClickUp</h2>
  <p>Inventário de leitura da lista atualmente conectada ao site. Nenhuma tarefa é alterada, nenhum arquivo é baixado e nenhuma encomenda entra em produção ou no financeiro por esta aba.</p>
  <p>Use o ambiente privado de homologação. Ao preparar uma cópia, os dados de conferência ficam em uma tabela isolada acessível somente à administração; o ClickUp permanece como fonte original.</p>
  <div className="bb-actions"><button type="button" disabled={busy} onClick={()=>load(0,false)}>Consultar pedidos do ClickUp</button><button type="button" className="soft" disabled={busy} onClick={()=>load(0,true)}>Consultar arquivados</button><button type="button" className="soft" disabled={busy} onClick={()=>{setDetail(null);setData(null);void run({action:'migracaoPreparados'},r=>setSaved(r.rows))}}>Ver cópias preparadas</button></div>
  {busy&&<p role="status">Consultando…</p>}{error&&<p className="bb-alert" role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {data&&<>
    <p><b>{data.tasks.length} tarefas nesta página</b> · Página {page+1} · {archived?'Arquivadas':'Não arquivadas'} · {data.stagedCount} cópias de conferência no banco antes desta consulta.</p>
    <p>Inclui tarefas fechadas. Não é a contagem total até conferir todas as páginas e arquivados.</p>
    <div className="bb-actions"><button type="button" className="soft" disabled={busy||page===0} onClick={()=>load(page-1)}>Anterior</button><button type="button" className="soft" disabled={busy||!data.hasMore} onClick={()=>load(page+1)}>Próxima página</button></div>
    {data.tasks.map(t=><div key={t.id} className="bb-admin-line"><div><b>{t.title||t.id}</b><p>{t.status} · {t.at?.slice(0,10)||'Data a conferir'} · {money(t.total)} · {t.missing.length?'Revisar campos':'Campos básicos encontrados'}</p></div><button type="button" className="soft" disabled={busy} onClick={()=>open(t.id)}>Conferir detalhes</button></div>)}
  </>}
  {detail&&<article className="bb-admin-form"><h3>Conferência individual</h3><Detail t={detail.task}/><label><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/> Autorizo copiar estes dados para a área isolada de migração, sem registrar pagamento, confirmar pedido ou alterar o ClickUp.</label><button type="button" disabled={busy||!checked} onClick={()=>void run({action:'migracaoPreparar',id:detail.task.id,page,archived,fingerprint:detail.fingerprint,checked:true},r=>{setMessage(r.status==='preparado'?'Cópia preparada com sucesso.':r.status==='duplicado'?'Cópia já existente; não foi duplicada.':'Cópia divergente; não foi substituída.');setChecked(false)})}>Preparar cópia para migração</button></article>}
  {saved&&<><h3>Cópias isoladas (até 100 mais recentes)</h3>{!saved.length&&<p>Nenhuma cópia preparada.</p>}{saved.map(r=><article key={r.task.id} className="bb-admin-form"><Detail t={r.task}/></article>)}</>}
 </section>;
}

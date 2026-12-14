// Diagnostic only. No promotion endpoint consumes this report.
export async function compareCopies(api,progress,stopped=()=>false){
 const read=()=>api({action:'migracaoInventario'});
 const start=await read(),details=new Map();
 const check=()=>{if(stopped())throw new Error('Comparação interrompida. Nenhum dado foi alterado.')};
 const codes=new Map();
 for(const s of start.source)codes.set(s.code,(codes.get(s.code)||0)+1);
 for(const p of start.pages){
  for(let offset=0;offset<p.size;offset+=5){
   check();
   progress(details.size,start.source.length);
   const batch=await api({action:'migracaoComparar',page:p.page,archived:p.archived,signature:p.signature,offset});
   for(const t of batch.results){
    if(details.has(t.id))throw new Error('A mesma tarefa foi lida duas vezes. Repita a comparação.');
    details.set(t.id,t);
   }
  }
 }
 check();
 progress(details.size,start.source.length);
 const end=await read();
 check();
 if(end.version!==start.version||details.size!==end.source.length||end.source.some(s=>!details.has(s.id)))throw new Error('Os registros mudaram ou a leitura ficou incompleta. Repita a comparação.');
 const source=new Map(end.source.map(s=>[s.id,s])),local=new Map(end.local.map(r=>[r.id,r]));
 const rows=[...new Set([...source.keys(),...local.keys()])].map(id=>{
  const r=local.get(id),s=source.get(id),d=details.get(id),issues=[];
  if(!r)issues.push('Falta copiar para a Central');
  if(!s)issues.push('Ausente na lista atual do ClickUp');
  if(r&&s&&!d.match)issues.push(d.statusOnly?'Mudança restrita à situação ou data de edição no ClickUp':'Dados diferentes na origem');
  if(r?.confirmed&&s&&d?.sourceStatus!=='concluído')issues.push('Entrega confirmada na Central. ClickUp — '+d.sourceStatus);
  if(!s?.code||!r?.code||r.duplicate||codes.get(s.code)>1)issues.push('Conferir código original');
  if(r?.inOrders)issues.push('Código já existe nos pedidos operacionais');
  if(s&&!d.verified)issues.push('Comanda ausente ou inválida');
  if(d?.extra)issues.push('Revisar anexos adicionais ou desconhecidos');
  if(r?.unknown||(!r?.closed&&(s?.archived||d?.archived)))issues.push('Revisar situação na origem');
  if(r?.past)issues.push('Horário já passou. Confirmar entrega');
  if(r?.signalDue)issues.push('Aguardando sinal');
  if(r&&!r.closed&&!r.reviewed)issues.push('Conferir pagamento');
  for(const field of d?.fields||[]){
   if(field==='Valores'&&r?.reviewed&&Math.abs(r.delta)===1&&d.match)continue;
   issues.push('Conferir '+field.toLowerCase());
  }
  return {...r,id,code:r?.code||s?.code||'Sem código',issues,match:!!d?.match,verified:!!d?.verified};
 });
 const open=rows.filter(r=>r.closed===false),reviewed=open.filter(r=>r.match&&r.reviewed);
 return {rows,source:source.size,local:local.size,matched:rows.filter(r=>r.match).length,verified:rows.filter(r=>r.verified).length,
  open:open.length,reviewed:reviewed.length,history:rows.filter(r=>r.closed&&!r.reviewed).length,
  paid:reviewed.reduce((v,r)=>v+r.paid,0),balance:reviewed.reduce((v,r)=>v+r.balance,0),
  differences:rows.filter(r=>Number.isInteger(r.delta)&&r.delta!==0).length};
}

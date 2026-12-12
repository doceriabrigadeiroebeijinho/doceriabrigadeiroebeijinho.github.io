import {digest,fail} from './store.mjs';

// Cópia local do formato gravado por createClickUpOrderTask. Nunca chama a API.
export async function stageTask(sql,task){
  const raw=String(task.description||'').replaceAll('\r','');
  if(!task.id || !/^# Encomenda /m.test(raw)) fail('Formato desconhecido.');
  const txt=raw.slice(raw.lastIndexOf('**Status inicial:**'));
  const field=label=>txt.split('**'+label+':** ')[1]?.split('\n')[0]?.trim();
  const when=field('Data solicitada')?.match(/^(\d{2})\/(\d{2})\/(\d{4}) às (\d\d:\d\d)$/);
  const name=field('Cliente'),phone=field('WhatsApp'),service=field('Atendimento');
  const address=service==='Entrega'?field('Endereço'):'';
  const cents=pattern=>{
    const value=txt.match(pattern)?.[1];
    return value?Number(value.replaceAll('.','').replace(',','')):0;
  };
  const total=cents(/^- Valor total .*?: R\$\s*([\d.]+,\d\d)$/m);
  const deposit=cents(/^- Entrada prevista .*?: R\$\s*([\d.]+,\d\d)$/m);
  const items=txt.split('## Itens\n')[1]?.split('\n\n## Valores')[0];
  if(!name||!phone||!when||!items||!total||!deposit||deposit>total||!['Entrega','Retirada'].includes(service)
     ||(service==='Entrega'&&!address)) fail('Conferência manual necessária.');
  const date=when[3]+'-'+when[2]+'-'+when[1];
  const at=date+'T'+when[4]+':00-03:00';
  if(!Number.isFinite(Date.parse(at))||new Date(date).toISOString().slice(0,10)!==date) fail('Data inválida.');
  const code='CU-'+digest(String(task.id)).slice(0,24);
  const details=JSON.stringify({items:[{quantity:1,name:items,variant:txt.split('## Personalização\n')[1]||''}],
    statusOriginal:task.status?.status||'',ref:String(task.id),attachments:(task.attachments||[]).map(a=>a.id)});
  const inserted=await sql(`INSERT INTO orders(code,source,name,phone,event_at,service,address,details,total,deposit,review,actor)
   VALUES(?,'clickup',?,?,?,?,?,?,?,?,'Conferir histórico, anexos e pagamentos','import') ON CONFLICT(code) DO NOTHING RETURNING code`,
   code,name,phone,at,service,address,details,total,deposit);
  if(inserted.length) return 'importado';
  const [existing]=await sql('SELECT * FROM orders WHERE code=?',code);
  return [name,phone,at,service,address,details,total,deposit].every((v,i)=>v===existing[['name','phone','event_at','service','address','details','total','deposit'][i]])?'duplicado':'divergente';
}

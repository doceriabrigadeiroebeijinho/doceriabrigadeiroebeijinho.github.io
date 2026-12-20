import {fail,live} from './store.mjs';

const manualCode = /^M-[0-9a-f]{24}$/;
const mutations = new Set(['pedidoCriar','pedidoEditar','aprovar','entrada','registrarPagamento','cancelar','sincronizarManual']);
const pending = 'Pedido salvo. Confira a agenda e o e-mail no cartão do pedido. Não cadastre de novo.';

// Use the existing authenticated web app. Never forward the POST or token on redirect.
export async function googlePost(body, fetcher=fetch) {
  const raw = process.env.GOOGLE_APPS_SCRIPT_URL?.trim() || '';
  const token = process.env.GOOGLE_APPS_SCRIPT_SECRET;
  const base = raw.match(/^(https:\/\/script\.google\.com\/macros\/s\/[\w-]+)(?:\/(?:edit|exec))?\/?$/);
  if (!base || !token) throw Error('Conexão com o Google não configurada.');
  const opts = {signal:AbortSignal.timeout(18500),cache:'no-store',redirect:'manual'};
  let response = await fetcher(base[1]+'/exec', {
    ...opts, method:'POST', headers:{'Content-Type':'text/plain;charset=utf-8'},
    body:JSON.stringify({...body,token})
  });
  if ([302,303].includes(response.status)) {
    const next = new URL(response.headers.get('location') || '', base[1]);
    if (next.origin !== 'https://script.googleusercontent.com' || next.username || next.password)
      throw Error('Destino inesperado.');
    response = await fetcher(next.href,{...opts,method:'GET',redirect:'error'});
  }
  if (!response.ok) throw Error('Google indisponível.');
  const result = await response.json();
  if (result?.service !== 'central-manual-v1') throw Error('Integração não reconhecida.');
  return result;
}

export async function checkManualGoogle(user,post=googlePost) {
  if (!live() || user?.role !== 'admin') fail('Verificação restrita à administração.',403);
  let result;
  try { result = await post({action:'central-manual-check'}); }
  catch { fail('Não foi possível validar a conexão da Central com o Google. Nenhum aviso foi enviado.',502); }
  return {message:[
    result.calendarReady===true?'Agenda Família encontrada.':'Agenda Família indisponível.',
    result.mailReady===true?'E-mail interno configurado e com cota disponível.':'Confira o destinatário e a cota de e-mail.',
    'Verificação sem criar evento nem enviar mensagem.'
  ].join(' ')};
}

// Only data read back from the saved order is sent. A browser cannot set the
// recipient, choose another calendar or supply an event ID.
function envelope(row,details) {
  const list=details.items.map(i=>i.quantity+' × '+i.name+(i.variant?' — '+i.variant:'')+
    (Number.isSafeInteger(i.totalCents)?' · R$ '+(i.totalCents/100).toFixed(2).replace('.',','):'')).join('\n');
  const pickup = row.service==='Retirada'?'Endereço da retirada: Rua Antônio Eustáquio Pinheiro, 50, Solar do Barreiro, Belo Horizonte - MG\n\n':'';
  const cap=2500-pickup.length;
  const items=pickup+(list.length<=cap?list:list.slice(0,cap-60)+'…\nConfira a lista completa na comanda.');
  return {
    action:'central-manual-order', code:row.code, version:row.version, at:row.event_at,
    service:row.service, name:row.name, stage:row.stage, items,
    total:row.total, deposit:row.deposit, paid:row.paid,
    phone:row.phone, address:row.service==='Entrega'?row.address:'',
    paymentMethod:details.paymentMethod,personalization:details.personalization,summary:details.summary,
  };
}

// Manual M- and checkout BB- codes are disjoint. Reuse the existing receipt
// table and only write the receipt for the version that is still current.
async function receipt(sql,row,state) {
  await sql(`INSERT INTO site_receipts(code,fingerprint,backup)
    SELECT code, 'manual:' || version, ? FROM orders
    WHERE source='manual' AND code=? AND version=?
    ON CONFLICT(code) DO UPDATE SET fingerprint=excluded.fingerprint,backup=excluded.backup
    WHERE site_receipts.fingerprint<>excluded.fingerprint OR site_receipts.backup<>'manual-ok'`,
    state,row.code,row.version);
}

export async function syncManualGoogle(sql,user,action,code,post=googlePost) {
  if(live() && user?.role==='admin' && typeof code==='string' && /^BB-\d{6,24}$/.test(code)
     && ['aprovar','pedidoEditar','entrada','registrarPagamento','cancelar','sincronizarManual'].includes(action)){
    try {
      const [row]=await sql("SELECT * FROM orders WHERE code=? AND source='site'",code);
      if(!row)return {};
      const data=envelope(row,JSON.parse(row.details));
      let previousAt=row.event_at;
      if(action==='pedidoEditar'){
        const [last]=await sql("SELECT json_extract(snapshot,'$.event_at') AS at FROM order_revisions WHERE code=? AND version=?",code,row.version-1);
        previousAt=last?.at||previousAt;
      }
      const result=await post({...data,action:'central-site-calendar',previousAt});
      if(result.calendarSaved!==true||result.version!==row.version||result.code!==code)throw Error('Agenda pendente.');
      return {message:'Agenda Família atualizada.'};
    } catch {return {message:'Pedido salvo. Confira a atualização na agenda Família antes de cobrar.'};}
  }
  const retry=action==='sincronizarManual';
  if (!live() || user?.role!=='admin' || !mutations.has(action) || typeof code!=='string' || !manualCode.test(code)) {
    if(retry) fail('Sincronização indisponível.',403);
    return {};
  }
  // A Google failure must never roll back an accepted order or payment.
  let row,details;
  try {
    [row]=await sql(`SELECT o.*,r.fingerprint,r.backup FROM orders o
      LEFT JOIN site_receipts r ON r.code=o.code WHERE o.code=? AND o.source='manual'`,code);
    details=JSON.parse(row?.details||'{}');
  } catch { return {message:pending}; }
  // Historical manual orders already reconciled by hand have no marker.
  if (!row || details.googleManual!==1) {
    if(retry) fail('Pedido anterior à integração ou não encontrado.',404);
    return {};
  }
  if(row.fingerprint==='manual:'+row.version && row.backup==='manual-ok')
    return {message:'Este pedido já está sincronizado.'};
  try {
    try { await receipt(sql,row,'manual-pendente'); } catch { /* Still notify if the receipt store is offline. */ }
    const result=await post(envelope(row,details));
    if(result.code!==row.code || result.version!==row.version) throw Error('Resposta divergente.');
    const agenda=result.calendarSaved===true, mail=result.emailSent===true || row.stage==='cancelado';
    await receipt(sql,row,agenda && mail?'manual-ok':agenda?'manual-falta-email':mail?'manual-falta-agenda':'manual-pendente');
    if(!agenda || !mail) return {message:pending};
    return {message:row.stage==='cancelado'?'Cancelamento registrado na agenda.':
      action==='pedidoCriar'?'Pedido salvo na agenda Família. Aviso enviado ao e-mail interno.':
      'Pedido salvo. Agenda e aviso interno em dia.'};
  } catch { return {message:pending}; }
}

export function sourceLabel(source){return ({site:'Site',whatsapp:'WhatsApp',manual:'Manual',clickup:'ClickUp','whatsapp-simulacao':'WhatsApp — simulação','site-simulacao':'Site — simulação'})[source]||'Origem não informada';}
export function attachmentLabels(details,referencesOnly=false){
  try{
    const data=JSON.parse(details||'{}');
    if(data.simulation!==true||!Array.isArray(data.incomingAttachments))return [];
    return data.incomingAttachments.filter(a=>a?.status==='simulated'&&(!referencesOnly||a.kind==='reference')).map(a=>a.kind==='reference'?'Foto de referência simulada — arquivo não recebido':a.kind==='payment'?'Comprovante simulado — pagamento não verificado':'Anexo simulado');
  }catch{return [];}
}

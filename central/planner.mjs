const iso=d=>d.toISOString().slice(0,10);
export function validDay(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s)||s<'2000-01-01'||s>'2099-12-31')return false;
  const d=new Date(s+'T12:00:00Z');
  return Number.isFinite(+d)&&iso(d)===s;
}
export function shiftDay(s,n){
  const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return iso(d);
}
export function todayBH(now=new Date()){
  return new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export function period(anchor,view){
  if(!validDay(anchor)||!['day','week','month'].includes(view))throw new Error('Período inválido.');
  const d=new Date(anchor+'T12:00:00Z');
  if(view==='day')return {start:anchor,end:shiftDay(anchor,1)};
  if(view==='week'){
    const start=shiftDay(anchor,-((d.getUTCDay()+6)%7));return {start,end:shiftDay(start,7)};
  }
  const start=anchor.slice(0,7)+'-01';d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);
  return {start,end:iso(d)};
}
export function movePeriod(anchor,view,step){
  if(view==='month'){const d=new Date(anchor.slice(0,7)+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+step);return iso(d);}
  return shiftDay(anchor,step*(view==='week'?7:1));
}
export const labels={analise:'Revisar pedido',entrada:'Aguardando sinal',confirmado:'Em produção',pronto:'Pronto',rota:'Em rota',concluido:'Concluído',ocorrencia:'Ocorrência',cancelado:'Cancelado'};
export function detailOf(o){try{return JSON.parse(o.details||'{}')||{};}catch{return {};}}
export function itemsOf(o){const d=detailOf(o);return Array.isArray(d.items)?d.items.filter(i=>i&&typeof i.name==='string'&&Number.isSafeInteger(i.quantity)&&i.quantity>0):[];}
export function production(orders){
  const pending=orders.filter(o=>o.stage==='confirmado'),groups=new Map(),review=[];
  for(const o of pending){
    const items=itemsOf(o);
    if(o.source==='clickup'||!items.length){review.push(o);continue;}
    for(const i of items){
      const variant=typeof i.variant==='string'?i.variant.trim():'';
      const name=i.name.trim(),key=JSON.stringify([name,variant]);
      const g=groups.get(key)||{name,variant,quantity:0};
      g.quantity+=i.quantity;groups.set(key,g);
    }
  }
  return {pending,review,groups:[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')||a.variant.localeCompare(b.variant,'pt-BR'))};
}

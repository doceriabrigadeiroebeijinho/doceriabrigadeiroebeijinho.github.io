export const MINIMUM_NOTICE_MS=72*60*60*1000;
export const NOTICE_MESSAGE="Pedidos pelo site precisam de no mínimo 72 horas de antecedência. Escolha outra data ou horário.";
export function orderTime(date:unknown,time:unknown):number{
 if(typeof date!=="string"||typeof time!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date)||!/^(?:[01]\d|2[0-3]):(?:00|30)$/.test(time))return NaN;
 const day=new Date(date+"T12:00:00Z");
 if(!Number.isFinite(+day)||day.toISOString().slice(0,10)!==date)return NaN;
 return Date.parse(date+"T"+time+":00-03:00");
}
export function allowedOrderTime(date:unknown,time:unknown,now=Date.now()):boolean{
 const at=orderTime(date,time);
 if(!Number.isFinite(at)||!Number.isFinite(now)||at-now<MINIMUM_NOTICE_MS)return false;
 const day=new Date(String(date)+"T12:00:00Z").getUTCDay();
 return day===0?(String(time)>="07:00"&&String(time)<="08:30")||(String(time)>="12:30"&&String(time)<="16:00"):String(time)>="08:00"&&String(time)<="18:00";
}
export function localDateBH(now=Date.now()):string{
 return new Intl.DateTimeFormat("sv-SE",{timeZone:"America/Sao_Paulo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(now));
}

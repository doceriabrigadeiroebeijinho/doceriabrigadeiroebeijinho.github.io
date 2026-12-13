// Regra de tarifa compartilhada com o site, em centavos.
export function deliveryTariff(km){
 if(typeof km!=='number'||!Number.isFinite(km)||km<0)return {error:'Não foi possível calcular a rota de entrega.'};
 if(km>50)return {error:'A distância da rota supera o limite de 50 km.'};
 return {oneWayKm:km,roundTripKm:km*2,feeCents:Math.ceil(km)*200,freeShippingEligible:km<=12};
}
export function fixtureQuote(cep,number){
 if(cep!=='00000000')return {error:'Frete de teste indisponível. Use o CEP fictício 00000-000.'};
 const km={'10':7.4,'20':12,'30':51,'40':null,'50':5}[number];
 const tariff=deliveryTariff(km);
 if(tariff.error)return tariff;
 if(number==='50')return {error:'Localização aproximada. É necessário conferir o endereço.'};
 return {...tariff,address:'Rua fictícia, '+number+' — Bairro de teste, Belo Horizonte/MG, CEP 00000-000',mode:'fixture'};
}
export function validateQuote(q,mode){
 if(!q||q.error)return {error:typeof q?.error==='string'?q.error.slice(0,200):'Frete indisponível.'};
 const t=deliveryTariff(q.oneWayKm);
 if(t.error)return t;
 if(q.approximate===true||typeof q.address!=='string'||!q.address.trim()||q.address.length>380||q.feeCents!==t.feeCents)return {error:'Frete ou endereço não validado.'};
 return {...t,address:q.address,mode};
}

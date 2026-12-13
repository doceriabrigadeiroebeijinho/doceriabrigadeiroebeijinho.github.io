import {GET as lookupCep} from "../../cep/route";
import {POST as quoteShipping} from "../../shipping-address/route";
import {deliveryTariff} from "../../../../central/shipping.mjs";
// Só é chamado por administrador autenticado em homologação, após escolha explícita do modo endereço público.
const normalize=(v:string)=>v.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
export async function quotePublicAddress(cep:string,number:string){
 if(!/^\d{8}$/.test(cep)||!/^\d{1,6}[a-z]?$/i.test(number)||cep==="00000000")return {error:"Informe um CEP e número de endereço público válidos."};
 try{
  const lookup=await lookupCep(new Request("https://local.invalid/api/cep?cep="+cep));
  const addr=await lookup.json();
  if(!lookup.ok||!addr.street||!addr.city||!addr.state||String(addr.cep).replace(/\D/g,"")!==cep)return {error:"CEP sem logradouro completo. Confira o endereço."};
  const quote=await quoteShipping(new Request("https://local.invalid/api/shipping",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({cep,number,street:addr.street,neighborhood:addr.neighborhood,city:addr.city,state:addr.state})}));
  const result=await quote.json();
  if(!quote.ok)return {error:typeof result.error==="string"?result.error:"Frete indisponível."};
  const located=normalize(String(result.locatedAddress||""));
  const street=normalize(String(addr.street)).replace(/^(rua|avenida|av|praca|alameda|travessa|rodovia)\s+/,"");
  if(result.approximate!==false||!street||!located.includes(street)||!located.includes(normalize(String(addr.city)))||!located.split(" ").includes(normalize(number)))return {error:"Não foi possível validar o número e o logradouro na rota. Encaminhar para conferência."};
  const tariff=deliveryTariff(result.oneWayKm);
  if("error" in tariff||Math.round(Number(result.fee)*100)!==tariff.feeCents)return {error:"Cotação não validada."};
  return {...tariff,address:[addr.street,number,addr.neighborhood,addr.city,addr.state,cep].filter(Boolean).join(", "),mode:"public"};
 }catch{return {error:"Serviço de CEP ou rota indisponível."};}
}

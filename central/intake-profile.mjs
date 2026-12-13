import {randomUUID} from 'node:crypto';
import {fail} from './store.mjs';
// Associação administrativa por nome+telefone. Nunca concede titularidade de conta.
export function normalizePhone(value){
  const p=String(value||'').replace(/\D/g,'');
  const full=p.length===10||p.length===11?'55'+p:p;
  if(!/^55[1-9]\d{9,10}$/.test(full))fail('Confira o telefone brasileiro com DDD.');
  return full;
}
export async function captureProfile(sql,{name,phone,address,actor}){
  const normalized=normalizePhone(phone),id=randomUUID();
  await sql("INSERT INTO customer_profiles(id,name,phone,address,actor) VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",id,name,normalized,address||'',actor);
  const [profile]=await sql('SELECT id FROM customer_profiles WHERE phone=? AND name=? COLLATE NOCASE',normalized,name);
  if(!profile)fail('Não foi possível vincular o cadastro.',503);
  return profile.id;
}

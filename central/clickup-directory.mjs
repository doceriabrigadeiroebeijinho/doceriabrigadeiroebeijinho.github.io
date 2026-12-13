const plain=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const number=s=>String(s||'').replace(/\D/g,'').replace(/^55(?=\d{10,11}$)/,'');
const done=t=>plain(t.status)==='concluido';

export function searchRows(rows,term='',stage='all'){
 const q=plain(term), digits=/^[+().\d\s-]+$/.test(q)?number(q):'';
 return rows.filter(({task:t})=>{
  if(stage==='open'&&done(t)||stage==='done'&&!done(t)||stage==='review'&&!t.missing.length)return false;
  return !q||plain([t.name,t.title,t.originalCode,t.phone,t.at,t.items].join(' ')).includes(q)||
   !!(digits&&number(t.phone).includes(digits));
 }).sort(({task:a},{task:b})=>{
  if(done(a)!==done(b))return done(a)?1:-1;
  return (done(a)?-1:1)*(a.at||'').localeCompare(b.at||'');
 });
}

export function contactGroups(rows){
 const groups=new Map();
 for(const row of rows){
  const t=row.task;
  // Keep separate names even if the household uses a single number.
  const key=t.name&&number(t.phone)?JSON.stringify([t.name.trim().toLowerCase(),number(t.phone)]):t.id;
  if(!groups.has(key))groups.set(key,{key,name:t.name||'Nome a conferir',phone:t.phone,rows:[]});
  groups.get(key).rows.push(row);
 }
 return [...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'));
}

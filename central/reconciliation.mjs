import {deliveryReviews,applyDelivery} from './delivery-review.mjs';
import {fail} from './store.mjs';

const channels=['Pix','Cartão','Dinheiro','Misto','Sem recebimento'];
const hasTable=async(sql,name)=>(await sql("SELECT name FROM sqlite_master WHERE type='table' AND name=?",name)).length>0;

// Revisões imutáveis. O total conferido é acumulado por pedido, nunca um novo pagamento.
export async function reviewAction(sql,user,b){
 if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);
 const staged=await hasTable(sql,'clickup_migration_stage');
 if(b.action==='conferenciaListar'){
  if(!staged)return {rows:[]};
  const hasReviews=await hasTable(sql,'clickup_payment_reviews');
  const rows=await sql(`SELECT s.id,s.fingerprint,
    json_extract(snapshot,'$.originalCode') AS code,json_extract(snapshot,'$.name') AS name,
    json_extract(snapshot,'$.service') AS service,json_extract(snapshot,'$.at') AS at,json_extract(snapshot,'$.status') AS status,
    json_extract(snapshot,'$.total') AS total,json_extract(snapshot,'$.deposit') AS deposit,
    json_extract(snapshot,'$.balance') AS balance,
    COUNT(*) OVER (PARTITION BY json_extract(snapshot,'$.originalCode')) AS copies
    ${hasReviews?',r.revision,r.paid,r.channel,r.evidence,r.reviewed_at':''}
    FROM clickup_migration_stage s
    ${hasReviews?`LEFT JOIN clickup_payment_reviews r ON r.id=s.id AND r.fingerprint=s.fingerprint
     AND r.revision=(SELECT MAX(v.revision) FROM clickup_payment_reviews v WHERE v.id=s.id AND v.fingerprint=s.fingerprint)`:''}
    ORDER BY at,s.id LIMIT 1001`);
  if(rows.length>1000)fail('Mais de mil encomendas. Separe os lotes antes de conferir.',409);
  const deliveries=await deliveryReviews(sql);
  return {rows:rows.map(row=>({...applyDelivery(row,deliveries),paid:row.paid??null,revision:row.revision??0}))};
 }
 if(!staged||b.action!=='conferenciaSalvar'||b.checked!==true||typeof b.id!=='string'||typeof b.fingerprint!=='string'||
   !Number.isSafeInteger(b.revision)||b.revision<0||!Number.isSafeInteger(b.paid)||b.paid<0||
   !channels.includes(b.channel)||(b.paid===0)!==(b.channel==='Sem recebimento')||
   typeof b.evidence!=='string'||b.evidence.trim().length<3||b.evidence.length>120)fail('Confirme o valor recebido, a forma e a referência da conferência.');
 await sql(`CREATE TABLE IF NOT EXISTS clickup_payment_reviews(
   id TEXT NOT NULL, fingerprint TEXT NOT NULL, revision INTEGER NOT NULL,
   paid INTEGER NOT NULL CHECK(paid>=0),channel TEXT NOT NULL,evidence TEXT NOT NULL,
   actor TEXT NOT NULL,reviewed_at INTEGER NOT NULL DEFAULT(unixepoch()),PRIMARY KEY(id,fingerprint,revision))`);
 // O mesmo comando confere a versão da cópia e a última revisão, inclusive sob concorrência.
 const rows=await sql(`INSERT INTO clickup_payment_reviews(id,fingerprint,revision,paid,channel,evidence,actor)
   SELECT s.id,s.fingerprint,?,?,?,?,? FROM clickup_migration_stage s
   WHERE s.id=? AND s.fingerprint=? AND json_type(s.snapshot,'$.total')='integer'
    AND json_extract(s.snapshot,'$.total') BETWEEN 1 AND 100000000 AND json_extract(s.snapshot,'$.total')>=?
    AND length(trim(json_extract(s.snapshot,'$.originalCode')))>0
    AND NOT EXISTS(SELECT 1 FROM clickup_migration_stage t WHERE t.id<>s.id
      AND json_extract(t.snapshot,'$.originalCode')=json_extract(s.snapshot,'$.originalCode'))
    AND COALESCE((SELECT MAX(revision) FROM clickup_payment_reviews r WHERE r.id=s.id AND r.fingerprint=s.fingerprint),0)=?
   ON CONFLICT DO NOTHING RETURNING revision`,b.revision+1,b.paid,b.channel,b.evidence.trim(),user.uid,b.id,b.fingerprint,b.paid,b.revision);
 if(!rows.length)fail('Confira o total, o código e a versão do pedido. Atualize a lista antes de repetir.',409);
 return {revision:rows[0].revision};
}

import {fail} from './store.mjs';

// Entregas informadas à administração ficam separadas da cópia de origem.
export async function deliveryReviews(sql){
 const [table]=await sql("SELECT name FROM sqlite_master WHERE type='table' AND name='clickup_delivery_reviews'");
 if(!table)return new Map();
 const entries=await sql('SELECT d.id,d.confirmed_at FROM clickup_delivery_reviews d JOIN clickup_migration_stage s ON s.id=d.id AND s.fingerprint=d.fingerprint');
 return new Map(entries.map(x=>[x.id,x.confirmed_at]));
}
export function applyDelivery(t,reviews){
 return reviews.has(t.id)?{...t,importedStatus:t.status,status:'concluído',deliveryConfirmedAt:reviews.get(t.id)}:t;
}
export async function confirmDelivery(sql,user,b,now=Date.now()){
 if(user?.role!=='admin')fail('Acesso exclusivo da administração.',403);
 if(b.checked!==true||typeof b.id!=='string'||typeof b.fingerprint!=='string'||!Number.isSafeInteger(b.revision)||b.revision<1)fail('Confirme a entrega e confira a versão do pedido.');
 await sql('CREATE TABLE IF NOT EXISTS clickup_delivery_reviews(id TEXT NOT NULL,fingerprint TEXT NOT NULL,actor TEXT NOT NULL,revision INTEGER NOT NULL,confirmed_at INTEGER NOT NULL DEFAULT(unixepoch()),PRIMARY KEY(id,fingerprint))');
 const [saved]=await sql(`INSERT INTO clickup_delivery_reviews(id,fingerprint,actor,revision)
 SELECT s.id,s.fingerprint,?,r.revision FROM clickup_migration_stage s
 JOIN clickup_payment_reviews r ON r.id=s.id AND r.fingerprint=s.fingerprint
 WHERE s.id=? AND s.fingerprint=? AND r.revision=? AND r.paid>0 AND r.paid=json_extract(s.snapshot,'$.total')
 AND json_extract(s.snapshot,'$.service')='Entrega'
 AND json_extract(s.snapshot,'$.status') IN ('pendente','em progresso')
 AND unixepoch(json_extract(s.snapshot,'$.at'))<=?
 AND length(trim(json_extract(s.snapshot,'$.originalCode')))>0
 AND NOT EXISTS (SELECT 1 FROM clickup_migration_stage x WHERE x.id<>s.id AND json_extract(x.snapshot,'$.originalCode')=json_extract(s.snapshot,'$.originalCode'))
 AND NOT EXISTS (SELECT 1 FROM clickup_payment_reviews x WHERE x.id=s.id AND x.fingerprint=s.fingerprint AND x.revision>r.revision)
 ON CONFLICT DO NOTHING RETURNING confirmed_at`,user.uid,b.id,b.fingerprint,b.revision,Math.floor(now/1000));
 if(!saved)fail('Confira data, quitação e versão do pedido. Atualize a lista antes de repetir.',409);
 return {confirmedAt:saved.confirmed_at};
}

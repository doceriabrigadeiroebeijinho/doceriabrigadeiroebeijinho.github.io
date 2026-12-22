import {randomUUID} from 'node:crypto';
import {fail,contactKey} from './store.mjs';

// No backfill. An old order-only checkbox is not permission for later orders.
// Grant references are rotated on re-authorization, so old orders stay revoked.
const installed=new WeakSet();
export async function ensurePermissions(sql){
  if(installed.has(sql))return;
  const [existing]=await sql("SELECT count(*) AS n FROM sqlite_master WHERE name IN ('wa_customer_permissions','wa_customer_phone_changed','wa_order_grant')");
  if(existing.n===3){installed.add(sql);return;}
  await sql(`CREATE TABLE IF NOT EXISTS wa_customer_permissions(
    customer_id TEXT PRIMARY KEY REFERENCES customer_profiles(id) ON DELETE CASCADE,
    grant_ref TEXT NOT NULL, consent_at INTEGER NOT NULL, origin TEXT NOT NULL,
    revoked_at INTEGER
  )`);
  await sql(`CREATE TRIGGER IF NOT EXISTS wa_customer_phone_changed AFTER UPDATE OF phone ON customer_profiles
    WHEN old.phone<>new.phone BEGIN
      UPDATE wa_customer_permissions SET revoked_at=unixepoch() WHERE customer_id=new.id AND revoked_at IS NULL;
    END`);
  // Link the new grant in the same statement as the actual insertion. A duplicate,
  // rejected request, edit or later payment cannot silently grant permission.
  await sql(`CREATE TRIGGER IF NOT EXISTS wa_order_grant AFTER INSERT ON orders
    WHEN new.source IN ('manual','site') AND new.stage='analise'
      AND json_extract(new.details,'$.waChoice')='profile'
      AND json_extract(new.details,'$.waConsentBy') IN ('site','equipe')
      AND json_type(new.details,'$.waUpdates')='true'
      AND json_type(new.details,'$.waGrant')='text'
      AND coalesce(json_extract(new.details,'$.simulation'),0)=0
    BEGIN
      INSERT INTO wa_customer_permissions(customer_id,grant_ref,consent_at,origin)
      SELECT c.id,json_extract(new.details,'$.waGrant'),json_extract(new.details,'$.waConsentAt'),
        json_extract(new.details,'$.waConsentBy')
      FROM customer_profiles c WHERE c.id=json_extract(new.details,'$.customerId') AND c.phone=new.phone
      ON CONFLICT(customer_id) DO UPDATE SET grant_ref=excluded.grant_ref,consent_at=excluded.consent_at,
        origin=excluded.origin,revoked_at=NULL WHERE wa_customer_permissions.revoked_at IS NOT NULL;
    END`);
  installed.add(sql);
}

export function waChoice(input){
  if(input.waChoice==='auto'||input.waChoice==='off')return input.waChoice;
  if(input.waUpdates===true)return input.waChoice==='profile'?'profile':'once';
  return input.waChoice==null&&input.waUpdates==null?'auto':'off';
}
export async function newPermission(sql,customer,choice,origin,now){
  if(choice==='off')return {};
  if(choice==='once')return {waUpdates:true,waConsentAt:now,waConsentBy:origin};
  await ensurePermissions(sql);
  const [saved]=await sql(`SELECT p.grant_ref,p.consent_at FROM wa_customer_permissions p
    JOIN customer_profiles c ON c.id=p.customer_id
    WHERE c.id=? AND c.phone=? AND p.revoked_at IS NULL`,customer.id,customer.phone);
  if(saved)return {waUpdates:true,waGrant:saved.grant_ref,waConsentAt:saved.consent_at,waConsentBy:'cadastro'};
  if(choice==='profile')return {waUpdates:true,waConsentAt:now,waConsentBy:origin,waGrant:randomUUID()};
  return {};
}

// Only the authenticated customer editor can manage a profile independent of an order.
export async function setPreference(sql,id,phone,version,action,now){
  if(!['grant','revoke'].includes(action))return;
  await ensurePermissions(sql);
  const rows=action==='grant'
    ? await sql(`INSERT INTO wa_customer_permissions(customer_id,grant_ref,consent_at,origin)
        SELECT id,?,?,'equipe' FROM customer_profiles WHERE id=? AND phone=? AND version=?
        ON CONFLICT(customer_id) DO UPDATE SET grant_ref=excluded.grant_ref,consent_at=excluded.consent_at,
        origin=excluded.origin,revoked_at=NULL WHERE wa_customer_permissions.revoked_at IS NOT NULL
        RETURNING customer_id`,randomUUID(),now,id,phone,version)
    : await sql(`UPDATE wa_customer_permissions SET revoked_at=unixepoch() WHERE customer_id=?
        AND EXISTS(SELECT 1 FROM customer_profiles WHERE id=? AND phone=? AND version=?) RETURNING customer_id`,
        id,id,phone,version);
  if(!rows.length&&action==='grant'){
    const [exists]=await sql(`SELECT 1 FROM wa_customer_permissions p JOIN customer_profiles c ON c.id=p.customer_id
      WHERE c.id=? AND c.phone=? AND p.revoked_at IS NULL`,id,phone);
    if(!exists)fail('Confira o telefone e atualize a autorização no cadastro.',409);
  }
}

// This predicate is checked as part of claiming a send, not just when displaying the form.
export const grantValid=`EXISTS(SELECT 1 FROM wa_customer_permissions p
  JOIN customer_profiles c ON c.id=p.customer_id
  WHERE c.id=json_extract(orders.details,'$.customerId') AND c.phone=orders.phone
  AND p.grant_ref=json_extract(orders.details,'$.waGrant') AND p.revoked_at IS NULL)`;

// Some Brazilian mobile numbers are identified by WhatsApp without the 9.
// Use only the exact sender from a signed inbound event. Never dial both.
export function numbers(p){
  const other=/^55[3-9]\d9[6-9]\d{7}$/.test(p)?p.slice(0,4)+p.slice(5):
    /^55[3-9]\d[6-9]\d{7}$/.test(p)?p.slice(0,4)+'9'+p.slice(4):p;
  return [p,other];
}

// Do not expose which phone hashes are on the suppression list to the client.
export async function showPermissionState(sql,records,orders=false){
  if(!records?.length)return;
  const secret=process.env.META_APP_SECRET;
  const decisions=secret?await sql(`SELECT contact,
    max(CASE WHEN id GLOB 'in:stop:*' THEN created_at END) AS stopped,
    max(CASE WHEN id GLOB 'in:start:*' THEN created_at END) AS resumed
    FROM wa_events WHERE id GLOB 'in:stop:*' OR id GLOB 'in:start:*' GROUP BY contact`):[];
  const byContact=new Map(decisions.map(d=>[d.contact,d]));
  let active;
  if(orders&&records.some(row=>row.details?.includes('"waGrant"'))){
    const rows=await sql(`SELECT p.customer_id,p.grant_ref,c.phone FROM wa_customer_permissions p
      JOIN customer_profiles c ON c.id=p.customer_id WHERE p.revoked_at IS NULL`);
    active=new Map(rows.map(r=>[r.customer_id,r]));
  }
  for(const row of records){
    if(orders&&active){
      const d=JSON.parse(row.details||'{}');
      const grant=active.get(d.customerId);
      if(d.waGrant&&(!grant||grant.grant_ref!==d.waGrant||grant.phone!==row.phone))row.waRevoked=true;
    }
    if(!secret||!byContact.size||!row.phone)continue;
    const matches=numbers(row.phone).map(n=>byContact.get(contactKey(n,secret)));
    const stopped=Math.max(...matches.map(x=>x?.stopped||0));
    if(stopped&&stopped>=Math.max(...matches.map(x=>x?.resumed||0)))row.waPaused=true;
  }
}

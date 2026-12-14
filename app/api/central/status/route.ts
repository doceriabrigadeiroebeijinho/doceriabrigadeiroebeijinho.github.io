import { enabled, query } from '../../../../central/store.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function database() {
  const tables = ['people','orders','notices','history','attempts','wa_events','handoffs'];
  const triggers = ['on_new_order','on_update_order','pause_wa'];
  const rows = await query("SELECT type, name FROM sqlite_master WHERE type IN ('table','trigger')");
  const has = (type: string, name: string) =>
    rows.some((row: {type:string;name:string})=>row.type === type && row.name === name);
  return tables.every(name=>has('table',name)) && triggers.every(name=>has('trigger',name));
}

async function identity() {
  if (!process.env.FIREBASE_AUTH_API_KEY) return false;
  const res = await fetch('https://identitytoolkit.googleapis.com/v1/projects', {
    headers: {'x-goog-api-key': process.env.FIREBASE_AUTH_API_KEY},
    redirect:'error', cache:'no-store', signal:AbortSignal.timeout(4500)
  });
  return res.ok && Boolean((await res.json()).projectId);
}

export async function GET() {
  if (!enabled() || process.env.VERCEL_ENV !== 'preview') return new Response(null, {status:404});
  const [db,login] = await Promise.all([database().catch(()=>false),identity().catch(()=>false)]);
  return Response.json({db,login},{status:db&&login?200:503,headers:{'Cache-Control':'private, no-store'}});
}

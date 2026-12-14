import {fail,LOCAL_COURIER_UID} from './store.mjs';
const statements=[
 "CREATE TABLE IF NOT EXISTS people (\n uid TEXT PRIMARY KEY, email TEXT NOT NULL,\n role TEXT NOT NULL DEFAULT 'cliente' CHECK(role IN ('cliente','admin','entregador')),\n created_at INTEGER DEFAULT(unixepoch())\n)",
 "CREATE TABLE IF NOT EXISTS orders (\n code TEXT PRIMARY KEY, uid TEXT REFERENCES people(uid), source TEXT NOT NULL,\n name TEXT NOT NULL, phone TEXT NOT NULL, event_at TEXT NOT NULL, service TEXT NOT NULL CHECK(service IN ('Entrega','Retirada')),\n address TEXT NOT NULL, details TEXT NOT NULL CHECK(json_valid(details)), total INTEGER NOT NULL CHECK(total>0),\n deposit INTEGER NOT NULL CHECK(deposit>0 AND deposit<=total), review TEXT NOT NULL,\n stage TEXT NOT NULL DEFAULT 'analise' CHECK(stage IN ('analise','entrada','confirmado','pronto','rota','concluido','ocorrencia','cancelado')),\n driver TEXT REFERENCES people(uid), actor TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',\n paid INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 0,\n created_at INTEGER NOT NULL DEFAULT(unixepoch()),\n CHECK(stage NOT IN ('confirmado','pronto','rota','concluido','ocorrencia') OR paid>=deposit),\n CHECK(service='Entrega' OR driver IS NULL)\n)",
 "CREATE INDEX IF NOT EXISTS by_customer ON orders(uid,event_at)",
 "CREATE INDEX IF NOT EXISTS by_driver ON orders(driver,stage,event_at)",
 "CREATE INDEX IF NOT EXISTS by_date ON orders(event_at)",
 "CREATE TABLE IF NOT EXISTS history (\n code TEXT NOT NULL REFERENCES orders(code), version INTEGER NOT NULL, actor TEXT NOT NULL,\n stage TEXT NOT NULL, note TEXT NOT NULL, paid INTEGER NOT NULL, driver TEXT, created_at INTEGER DEFAULT(unixepoch()),\n PRIMARY KEY(code,version)\n)",
 "CREATE TABLE IF NOT EXISTS notices (\n code TEXT NOT NULL REFERENCES orders(code), version INTEGER NOT NULL,\n kind TEXT NOT NULL, recipient_uid TEXT NOT NULL REFERENCES people(uid),\n created_at INTEGER DEFAULT(unixepoch()), PRIMARY KEY(code,version,kind)\n)",
 "CREATE TRIGGER IF NOT EXISTS on_new_order AFTER INSERT ON orders BEGIN\n INSERT INTO history(code,version,actor,stage,note,paid,driver)\n VALUES(new.code,new.version,new.actor,new.stage,new.review,new.paid,new.driver);\nEND",
 "CREATE TRIGGER IF NOT EXISTS on_update_order AFTER UPDATE ON orders BEGIN\n INSERT INTO history(code,version,actor,stage,note,paid,driver)\n VALUES(new.code,new.version,new.actor,new.stage,new.note,new.paid,new.driver);\n INSERT INTO notices(code,version,kind,recipient_uid)\n SELECT new.code,new.version,'atribuicao',new.driver WHERE new.driver IS NOT NULL AND new.driver IS NOT old.driver;\n INSERT INTO notices(code,version,kind,recipient_uid)\n SELECT new.code,new.version,new.stage,new.uid WHERE new.uid IS NOT NULL AND new.stage!=old.stage\n AND new.stage IN ('confirmado','pronto','rota','concluido');\nEND",
 "CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, expires INTEGER NOT NULL)",
 "CREATE INDEX IF NOT EXISTS expiry ON attempts(expires)",
 "CREATE TABLE IF NOT EXISTS wa_events (\n id TEXT PRIMARY KEY, contact TEXT NOT NULL, reason TEXT NOT NULL,\n created_at INTEGER DEFAULT(unixepoch())\n)",
 "CREATE TABLE IF NOT EXISTS handoffs (\n contact TEXT PRIMARY KEY, reason TEXT NOT NULL, created_at INTEGER DEFAULT(unixepoch())\n)",
 "CREATE TRIGGER IF NOT EXISTS pause_wa AFTER INSERT ON wa_events WHEN new.reason!='' BEGIN\n INSERT OR IGNORE INTO handoffs(contact,reason) VALUES(new.contact,new.reason);\nEND",
 "CREATE TABLE IF NOT EXISTS customer_profiles (\n id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',\n address TEXT NOT NULL DEFAULT '', birthday TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',\n version INTEGER NOT NULL DEFAULT 0, actor TEXT NOT NULL,\n created_at INTEGER NOT NULL DEFAULT(unixepoch()), updated_at INTEGER NOT NULL DEFAULT(unixepoch())\n)",
 "CREATE UNIQUE INDEX IF NOT EXISTS customer_name_phone ON customer_profiles(phone,name COLLATE NOCASE)",
 "CREATE TABLE IF NOT EXISTS order_revisions (\n code TEXT NOT NULL REFERENCES orders(code), version INTEGER NOT NULL, snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),\n actor TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT(unixepoch()), PRIMARY KEY(code,version)\n)",
 "CREATE TRIGGER IF NOT EXISTS keep_order_revision AFTER UPDATE ON orders\nWHEN old.details IS NOT new.details OR old.name IS NOT new.name OR old.phone IS NOT new.phone\n OR old.event_at IS NOT new.event_at OR old.address IS NOT new.address OR old.service IS NOT new.service\n OR old.total IS NOT new.total OR old.deposit IS NOT new.deposit BEGIN\n INSERT INTO order_revisions(code,version,snapshot,actor)\n VALUES(old.code,old.version,json_object('name',old.name,'phone',old.phone,'event_at',old.event_at,\n 'service',old.service,'address',old.address,'details',json(old.details),'total',old.total,'deposit',old.deposit,\n 'paid',old.paid,'stage',old.stage,'review',old.review),new.actor);\nEND"
];
export async function install(sql){
 for(const statement of statements)await sql(statement);
 await sql("CREATE TABLE IF NOT EXISTS legacy_files(code TEXT PRIMARY KEY,sha TEXT NOT NULL,png TEXT NOT NULL,bytes INTEGER NOT NULL)");
 await sql("CREATE TABLE IF NOT EXISTS legacy_archive(code TEXT PRIMARY KEY,task_id TEXT UNIQUE NOT NULL,fingerprint TEXT NOT NULL,snapshot TEXT NOT NULL,paid INTEGER,channel TEXT,closed INTEGER NOT NULL,created_at INTEGER DEFAULT(unixepoch()))");
 await sql("CREATE TABLE IF NOT EXISTS site_receipts(code TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,backup TEXT NOT NULL DEFAULT 'pendente',created_at INTEGER DEFAULT(unixepoch()))");
}
export async function setupAdmin(sql,read,user){
 const [allowed]=await read("SELECT uid,email FROM people WHERE role='admin' AND uid=? AND email=?",user.localId,user.email.toLowerCase());
 if(!allowed)fail('O perfil administrativo não corresponde à conta original.',403);
 await install(sql);
 await sql("INSERT INTO people(uid,email,role) VALUES(?,?,'admin') ON CONFLICT(uid) DO NOTHING",allowed.uid,allowed.email);
 const [courier]=await read("SELECT c.name,c.phone,c.salt,c.password_hash FROM courier_access c JOIN people p ON c.uid=p.uid WHERE p.role='entregador' AND c.uid=?",LOCAL_COURIER_UID);
 if(courier){
  await sql("CREATE TABLE IF NOT EXISTS courier_access (uid TEXT PRIMARY KEY REFERENCES people(uid), name TEXT NOT NULL, phone TEXT NOT NULL, salt TEXT NOT NULL, password_hash TEXT NOT NULL, session_hash TEXT, session_expires INTEGER NOT NULL DEFAULT 0, actor TEXT NOT NULL, updated_at INTEGER NOT NULL DEFAULT (unixepoch()))");
  await sql("INSERT INTO people(uid,email,role) VALUES(?,'entregador-local@invalid.example','entregador') ON CONFLICT(uid) DO NOTHING",LOCAL_COURIER_UID);
  await sql("INSERT INTO courier_access(uid,name,phone,salt,password_hash,actor) VALUES(?,?,?,?,?,?) ON CONFLICT(uid) DO NOTHING",LOCAL_COURIER_UID,courier.name,courier.phone,courier.salt,courier.password_hash,allowed.uid);
 }
}
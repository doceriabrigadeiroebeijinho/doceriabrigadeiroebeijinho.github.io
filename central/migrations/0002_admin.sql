-- Migração aditiva. Aplicar somente no D1 isolado de homologação, após backup.
-- Não vincula automaticamente perfis de clientes a identidades Firebase.
CREATE TABLE IF NOT EXISTS customer_profiles (
 id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL, email TEXT NOT NULL DEFAULT '',
 address TEXT NOT NULL DEFAULT '', birthday TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
 version INTEGER NOT NULL DEFAULT 0, actor TEXT NOT NULL,
 created_at INTEGER NOT NULL DEFAULT(unixepoch()), updated_at INTEGER NOT NULL DEFAULT(unixepoch())
);
CREATE UNIQUE INDEX IF NOT EXISTS customer_name_phone ON customer_profiles(phone,name COLLATE NOCASE);
CREATE TABLE IF NOT EXISTS order_revisions (
 code TEXT NOT NULL REFERENCES orders(code), version INTEGER NOT NULL, snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
 actor TEXT NOT NULL, created_at INTEGER NOT NULL DEFAULT(unixepoch()), PRIMARY KEY(code,version)
);
CREATE TRIGGER IF NOT EXISTS keep_order_revision AFTER UPDATE ON orders
WHEN old.details IS NOT new.details OR old.name IS NOT new.name OR old.phone IS NOT new.phone
 OR old.event_at IS NOT new.event_at OR old.address IS NOT new.address OR old.service IS NOT new.service
 OR old.total IS NOT new.total OR old.deposit IS NOT new.deposit BEGIN
 INSERT INTO order_revisions(code,version,snapshot,actor)
 VALUES(old.code,old.version,json_object('name',old.name,'phone',old.phone,'event_at',old.event_at,
 'service',old.service,'address',old.address,'details',json(old.details),'total',old.total,'deposit',old.deposit,
 'paid',old.paid,'stage',old.stage,'review',old.review),new.actor);
END;

-- Aplicar somente no banco vazio de homologação. Todos os valores monetários são centavos.
CREATE TABLE IF NOT EXISTS people (
 uid TEXT PRIMARY KEY, email TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'cliente' CHECK(role IN ('cliente','admin','entregador')),
 created_at INTEGER DEFAULT(unixepoch())
);
CREATE TABLE IF NOT EXISTS orders (
 code TEXT PRIMARY KEY, uid TEXT REFERENCES people(uid), source TEXT NOT NULL,
 name TEXT NOT NULL, phone TEXT NOT NULL, event_at TEXT NOT NULL, service TEXT NOT NULL CHECK(service IN ('Entrega','Retirada')),
 address TEXT NOT NULL, details TEXT NOT NULL CHECK(json_valid(details)), total INTEGER NOT NULL CHECK(total>0),
 deposit INTEGER NOT NULL CHECK(deposit>0 AND deposit<=total), review TEXT NOT NULL,
 stage TEXT NOT NULL DEFAULT 'analise' CHECK(stage IN ('analise','entrada','confirmado','pronto','rota','concluido','ocorrencia','cancelado')),
 driver TEXT REFERENCES people(uid), actor TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
 paid INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL DEFAULT 0,
 created_at INTEGER NOT NULL DEFAULT(unixepoch()),
 CHECK(stage NOT IN ('confirmado','pronto','rota','concluido','ocorrencia') OR paid>=deposit),
 CHECK(service='Entrega' OR driver IS NULL)
);
CREATE INDEX IF NOT EXISTS by_customer ON orders(uid,event_at);
CREATE INDEX IF NOT EXISTS by_driver ON orders(driver,stage,event_at);
CREATE INDEX IF NOT EXISTS by_date ON orders(event_at);
CREATE TABLE IF NOT EXISTS history (
 code TEXT NOT NULL REFERENCES orders(code), version INTEGER NOT NULL, actor TEXT NOT NULL,
 stage TEXT NOT NULL, note TEXT NOT NULL, paid INTEGER NOT NULL, driver TEXT, created_at INTEGER DEFAULT(unixepoch()),
 PRIMARY KEY(code,version)
);
-- Fila retida, sem rotina de disparo.
CREATE TABLE IF NOT EXISTS notices (
 code TEXT NOT NULL REFERENCES orders(code), version INTEGER NOT NULL,
 kind TEXT NOT NULL, recipient_uid TEXT NOT NULL REFERENCES people(uid),
 created_at INTEGER DEFAULT(unixepoch()), PRIMARY KEY(code,version,kind)
);
CREATE TRIGGER IF NOT EXISTS on_new_order AFTER INSERT ON orders BEGIN
 INSERT INTO history(code,version,actor,stage,note,paid,driver)
 VALUES(new.code,new.version,new.actor,new.stage,new.review,new.paid,new.driver);
END;
CREATE TRIGGER IF NOT EXISTS on_update_order AFTER UPDATE ON orders BEGIN
 INSERT INTO history(code,version,actor,stage,note,paid,driver)
 VALUES(new.code,new.version,new.actor,new.stage,new.note,new.paid,new.driver);
 INSERT INTO notices(code,version,kind,recipient_uid)
 SELECT new.code,new.version,'atribuicao',new.driver WHERE new.driver IS NOT NULL AND new.driver IS NOT old.driver;
 INSERT INTO notices(code,version,kind,recipient_uid)
 SELECT new.code,new.version,new.stage,new.uid WHERE new.uid IS NOT NULL AND new.stage!=old.stage
 AND new.stage IN ('confirmado','pronto','rota','concluido');
END;
CREATE TABLE IF NOT EXISTS attempts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS expiry ON attempts(expires);
CREATE TABLE IF NOT EXISTS wa_events (
 id TEXT PRIMARY KEY, contact TEXT NOT NULL, reason TEXT NOT NULL,
 created_at INTEGER DEFAULT(unixepoch())
);
CREATE TABLE IF NOT EXISTS handoffs (
 contact TEXT PRIMARY KEY, reason TEXT NOT NULL, created_at INTEGER DEFAULT(unixepoch())
);
CREATE TRIGGER IF NOT EXISTS pause_wa AFTER INSERT ON wa_events WHEN new.reason!='' BEGIN
 INSERT OR IGNORE INTO handoffs(contact,reason) VALUES(new.contact,new.reason);
END;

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

CREATE TABLE IF NOT EXISTS site_receipts(code TEXT PRIMARY KEY, fingerprint TEXT NOT NULL,backup TEXT NOT NULL DEFAULT 'pendente',created_at INTEGER DEFAULT(unixepoch()));

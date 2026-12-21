import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { list } from "../central/store.mjs";
import { GET, POST } from "../app/api/whatsapp/webhook/route.ts";

const url = "https://shop.example/api/whatsapp/webhook";
const envKeys = ["META_APP_SECRET", "WHATSAPP_WEBHOOK_VERIFY_TOKEN", "WHATSAPP_BUSINESS_ACCOUNT_ID", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_BOT_WEBHOOK_URL",
  "VERCEL_ENV", "CENTRAL_MODE", "D1_ACCOUNT_ID", "D1_DATABASE_ID", "D1_API_TOKEN"];
const original = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));

beforeEach(() => {
  for (const key of envKeys) delete process.env[key];
  process.env.META_APP_SECRET = "test-app-secret";
  process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN = "test-verify";
  process.env.WHATSAPP_BUSINESS_ACCOUNT_ID = "shop";
  process.env.WHATSAPP_PHONE_NUMBER_ID = "shop-phone";
  delete process.env.WHATSAPP_BOT_WEBHOOK_URL;
});
afterEach(() => {
  for (const key of envKeys) {
    if (original[key] === undefined) delete process.env[key];
    else process.env[key] = original[key];
  }
});

function post(body, signedBody = body) {
  const signature = createHmac("sha256", "test-app-secret").update(signedBody).digest("hex");
  return new Request(url, { method: "POST", headers: { "x-hub-signature-256": "sha256=" + signature }, body });
}
function entry(id, phone, value) {
  return { id, changes: [{ field: "messages", value: { metadata: { phone_number_id: phone }, ...value } }] };
}
function batch(...entries) {
  return JSON.stringify({ object: "whatsapp_business_account", entry: entries });
}
const incoming = entry("shop", "shop-phone", { messages: [{ id: "message-1", type: "text" }] });

function central(t, failOnceAt = 0) {
  Object.assign(process.env, {
    VERCEL_ENV: "production", CENTRAL_MODE: "producao",
    D1_ACCOUNT_ID: "local", D1_DATABASE_ID: "test", D1_API_TOKEN: "fake"
  });
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(readFileSync(new URL("../central/schema.sql", import.meta.url), "utf8"));
  const sql = async (query, ...args) => db.prepare(query).all(...args);
  let calls = 0;
  const requests = t.mock.method(globalThis, "fetch", async (dest, init) => {
    assert.equal(String(dest), "https://api.cloudflare.com/client/v4/accounts/local/d1/database/test/query");
    if (++calls === failOnceAt) return Response.json({success:false}, {status:503});
    const body = JSON.parse(init.body);
    assert.ok(body.params.length <= 100);
    const results = await sql(body.sql, ...body.params);
    return Response.json({success:true, result:[{success:true, results}]});
  });
  const info = t.mock.method(console, "info", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  return {sql, requests, info, warn};
}

test("Central accepts signed receipts once, keeps the original time and shows only an admin summary", async t => {
  const {sql, requests, info} = central(t);
  const ts = Math.floor(Date.now()/1000)-60;
  const original = {id:"wamid.private-id",from:"31000000000",type:"text",text:{body:"private-text"},timestamp:String(ts)};
  const message = entry("shop","shop-phone",{messages:[original,original,
    {...original,id:"private-image",type:"image",timestamp:String(ts-120)},
    {...original,id:"private-old",timestamp:String(ts-90000)}]});
  const data = batch(message,entry("another","shop-phone",{messages:[{id:"private-other"}]}));
  const responses = await Promise.all([POST(post(data)),POST(post(data))]);
  for (const result of responses) {
    assert.equal(result.status,200);
    assert.equal(await result.text(),"EVENT_RECEIVED");
  }
  const rows = await sql("SELECT * FROM wa_events");
  assert.equal(rows.length,3);
  assert.equal(requests.mock.callCount(),2);
  assert.deepEqual(info.mock.calls.map(c=>c.arguments[1].inserted).sort(),[0,3]);
  assert.doesNotMatch(JSON.stringify([rows,requests.mock.calls.map(c=>c.arguments[1].body),
    info.mock.calls.map(c=>c.arguments)]),/private-|wamid|31000000000/);
  const {whatsapp} = await list(sql,{role:"admin"});
  assert.deepEqual({...whatsapp},{total:2,latest:ts});
  for (const role of ["cliente","entregador"]) assert.equal("whatsapp" in await list(sql,{role,uid:"test"}),false);
  for (const name of ["orders","notices","handoffs"]) assert.equal((await sql("SELECT * FROM "+name)).length,0);
});

test("Central retries partial batches without duplicating receipts or logging private data", async t => {
  const {sql,warn} = central(t,2);
  const data = batch(entry("shop","shop-phone",{messages:Array.from({length:35},(_,i)=>({id:"wamid."+i}))}));
  assert.equal((await POST(post(data))).status,503);
  assert.equal((await sql("SELECT * FROM wa_events")).length,30);
  assert.equal((await POST(post(data))).status,200);
  assert.equal((await sql("SELECT * FROM wa_events")).length,35);
  assert.deepEqual(warn.mock.calls[0].arguments,["WhatsApp inbound receipts unavailable"]);
});

test("Central validates the complete batch, ignores foreign messages and separates delivery events", async t => {
  const {requests,sql} = central(t);
  const receipt = entry("shop","shop-phone",{statuses:[{id:"outgoing",status:"sent"}]});
  assert.equal((await POST(post(batch(incoming),"wrong"))).status,403);
  assert.equal((await POST(post(batch(incoming,{id:"not-an-entry"})))).status,400);
  assert.equal((await POST(post(batch(incoming,entry("shop","shop-phone",{messages:[{}]}))))).status,503);
  assert.equal((await POST(post(batch(receipt,entry("shop","other",{messages:[{id:"other"}]}))))).status,200);
  assert.equal(requests.mock.callCount(),0);
  assert.equal((await POST(post(batch(receipt,incoming)))).status,200);
  assert.equal((await sql("SELECT * FROM wa_events")).length,1);
  delete process.env.D1_DATABASE_ID;
  assert.equal((await POST(post(batch(incoming)))).status,503);
  assert.equal((await POST(post(batch(receipt)))).status,200);
  assert.equal(requests.mock.callCount(),1);
});

test("challenge is returned verbatim only with the correct mode and token", async () => {
  const challenge = url + "?hub.mode=subscribe&hub.verify_token=test-verify&hub.challenge=001203";
  const response = GET(new Request(challenge));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "001203");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(GET(new Request(url)).status, 400);
  assert.equal(GET(new Request(challenge.replace("test-verify", "incorrect"))).status, 403);
  delete process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  assert.equal(GET(new Request(challenge)).status, 503);
});

test("signatures cover the original bytes, including whitespace", async () => {
  const good = batch(entry("shop", "shop-phone", { statuses: [{ status: "delivered" }] }));
  assert.equal((await POST(post(good))).status, 200);
  assert.equal((await POST(post(good + " ", good))).status, 403);
  assert.equal((await POST(new Request(url, { method: "POST", body: good }))).status, 403);
  assert.equal((await POST(post("{"))).status, 400);
  assert.equal((await POST(post(batch({ id: "bad" })))).status, 400);
});

test("delivery failures expose only numeric error codes in logs", async t => {
  const warn = t.mock.method(console, "warn", () => {});
  const value = { statuses: [{ recipient_id: "private-recipient", status: "failed", errors: [{ code: 10, message: "private" }] }] };
  assert.equal((await POST(post(batch(entry("shop", "shop-phone", value))))).status, 200);
  assert.deepEqual(warn.mock.calls[0].arguments, ["WhatsApp delivery failed", { codes: [10] }]);
});

test("incoming messages remain retryable if the store has no consumer", async () => {
  assert.equal((await POST(post(batch(incoming)))).status, 503);
  assert.equal((await POST(post(batch(entry("another", "another-phone", { messages: [{ id: "other" }] }))))).status, 200);
  delete process.env.WHATSAPP_PHONE_NUMBER_ID;
  assert.equal((await POST(post(batch(incoming)))).status, 503);
});

test("only this store's messages reach the configured same-origin consumer", async t => {
  process.env.WHATSAPP_BOT_WEBHOOK_URL = "https://shop.example/api/bot";
  const accepted = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  const unrelated = entry("other", "other-phone", { messages: [{ id: "private" }] });
  const payload = batch(unrelated, incoming);
  assert.equal((await POST(post(payload))).status, 200);
  assert.equal(accepted.mock.callCount(), 1);
  const [destination, options] = accepted.mock.calls[0].arguments;
  assert.equal(String(destination), process.env.WHATSAPP_BOT_WEBHOOK_URL);
  assert.equal(options.body, batch(incoming));
  assert.equal(options.redirect, "error");
  const digest = createHmac("sha256", "test-app-secret").update("doceria-bot-v1:" + options.body).digest("hex");
  assert.equal(options.headers["X-Doceria-Bot-Signature"], "sha256=" + digest);
});

test("refuses external relays and loops, and propagates consumer failures for retry", async t => {
  const fail = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 500 }));
  for (const target of ["https://external.example/api", url, url + "/", "http://shop.example/api/bot"]) {
    process.env.WHATSAPP_BOT_WEBHOOK_URL = target;
    assert.equal((await POST(post(batch(incoming)))).status, 503);
  }
  assert.equal(fail.mock.callCount(), 0);
  process.env.WHATSAPP_BOT_WEBHOOK_URL = "https://shop.example/api/bot";
  assert.equal((await POST(post(batch(incoming)))).status, 503);
  assert.equal(fail.mock.callCount(), 1);
});

test("status updates share one anonymous key per outbound ID, with no bot call", async t => {
  const info = t.mock.method(console, "info", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  const relay = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 204 }));
  process.env.WHATSAPP_BOT_WEBHOOK_URL = "https://shop.example/api/bot";
  const id = "wamid.example-containing-private-recipient";
  const status = { id, status: "sent", timestamp: "1797600000", recipient_id: "private-recipient" };
  const statuses = [status, status, { ...status, status: "delivered" }, { ...status, status: "read" }];
  const response = await POST(post(batch(entry("shop","shop-phone",{ statuses }))));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "EVENT_RECEIVED");
  const key = createHash("sha256").update(id).digest("hex");
  assert.deepEqual(info.mock.calls.map(call => call.arguments), ["sent","delivered","read"].map(state =>
    ["WhatsApp delivery status", { messageSha256: key, status: state, eventUnix: 1797600000 }]));
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(relay.mock.callCount(), 0);
});

test("130497 failures keep the same fingerprint without contact data or error text", async t => {
  const info = t.mock.method(console, "info", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  const id = "wamid.private-recipient-example";
  const failed = { id, status: "failed", timestamp: "private-field", recipient_id: "private-recipient",
    errors: [{ code: 130497, title: "private", error_data: { details: "test-text" } }, { code: "private" }, null] };
  const statuses = [{ id, status: "sent" }, failed, failed, { ...failed, id: id + "-2" }];
  assert.equal((await POST(post(batch(entry("shop", "shop-phone", { statuses }))))).status, 200);
  const key = createHash("sha256").update(id).digest("hex");
  assert.equal(info.mock.calls[0].arguments[1].messageSha256, key);
  assert.equal(warn.mock.callCount(), 2);
  assert.deepEqual(warn.mock.calls[0].arguments, ["WhatsApp delivery failed", {
    messageSha256: key, status: "failed", codes: [130497]
  }]);
  assert.notEqual(warn.mock.calls[1].arguments[1].messageSha256, key);
  assert.doesNotMatch(JSON.stringify(warn.mock.calls.map(c => c.arguments)), /wamid|private|test-text/);
});

test("only valid signed delivery events from the configured WABA and phone are logged", async t => {
  const info = t.mock.method(console, "info", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  const value = { statuses: [{ id: "wamid.x", status: "delivered" }, { id: "wamid.z", status: "failed" }] };
  const own = entry("shop", "shop-phone", value);
  const wrong = batch(entry("different", "shop-phone", value), entry("shop", "other-phone", value));
  assert.equal((await POST(post(wrong))).status, 200);
  assert.equal((await POST(post(batch(own), wrong))).status, 403);
  assert.equal((await POST(post(batch(own, {id:"broken"})))).status, 400);
  assert.equal((await POST(post(batch(entry("shop",null,value))))).status, 400);
  const unknown = { statuses: [null, {}, {status:"read"}, {id:"a",status:"unrecognized"}] };
  assert.equal((await POST(post(batch(entry("shop","shop-phone",unknown))))).status, 200);
  delete process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  assert.equal((await POST(post(batch(own)))).status, 503);
  assert.equal(info.mock.callCount(), 0);
  assert.equal(warn.mock.callCount(), 0);
});

test("a read event alone is tracked even when an inbound message awaits its handler", async t => {
  const info = t.mock.method(console, "info", () => {});
  const read = entry("shop","shop-phone",{ statuses: [{ id:"wamid.read", status:"read" }] });
  assert.equal((await POST(post(batch(incoming, read)))).status, 503);
  assert.equal(info.mock.callCount(), 1);
  assert.equal(info.mock.calls[0].arguments[1].status, "read");
});

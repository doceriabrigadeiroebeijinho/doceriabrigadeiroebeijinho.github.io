import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { afterEach, beforeEach, test } from "node:test";
import { GET, POST } from "../app/api/whatsapp/webhook/route.ts";

const url = "https://shop.example/api/whatsapp/webhook";
const envKeys = ["META_APP_SECRET", "WHATSAPP_WEBHOOK_VERIFY_TOKEN", "WHATSAPP_BUSINESS_ACCOUNT_ID", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_BOT_WEBHOOK_URL"];
const original = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));

beforeEach(() => {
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

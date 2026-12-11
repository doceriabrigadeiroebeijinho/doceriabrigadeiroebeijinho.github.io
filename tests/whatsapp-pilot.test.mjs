import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { registerHooks } from "node:module";
import { POST } from "../app/api/whatsapp/webhook/route.ts";

const hook = registerHooks({resolve(name, ctx, next) {
  return next(name === "../../../catalogo/dados" ? name + ".ts" : name, ctx);
}});
const { POST: handle } = await import("../app/api/whatsapp/bot/route.ts");
hook.deregister();
const now = Date.parse("2026-12-11T15:00:00-03:00");
const pilot = "5511000000000";
const target = "https://shop.example/api/whatsapp/bot";
const order = "Bolo P | Branca | Brigadeiro com Ninho | 14/12/2026 | 15:00 | Retirada";
function simulate(t) {
  const calls = [];
  const store = new Map([["SITE_SECRET","fixture"]]);
  const gs = {
    LockService: { getScriptLock: () => ({tryLock: () => true, releaseLock() {}}) },
    PropertiesService: { getScriptProperties: () => ({
      getProperty: k => store.get(k), setProperty: (k,v) => store.set(k,v),
    }) },
    ContentService: {MimeType:{JSON: "json"}, createTextOutput: text => ({setMimeType: () => text})},
  };
  runInNewContext(readFileSync(new URL("../integrations/google-apps-script/Code.gs", import.meta.url),"utf8"), gs);
  t.mock.method(Date,"now",()=>now);
  const cfg = {
    WHATSAPP_BOT_WEBHOOK_URL:target, META_APP_SECRET:"test", WHATSAPP_BUSINESS_ACCOUNT_ID:"shop",
    WHATSAPP_PHONE_NUMBER_ID:"123", WHATSAPP_BOT_PILOT_NUMBER:pilot, WHATSAPP_ACCESS_TOKEN:"fake",
    GOOGLE_APPS_SCRIPT_URL:"https://script.google.com/macros/s/example/exec", GOOGLE_APPS_SCRIPT_SECRET:"fixture",
  };
  const original = {...process.env};
  Object.assign(process.env,cfg);
  t.after(()=>{for(const k of Object.keys(cfg)) {
    if(original[k] === undefined) delete process.env[k]; else process.env[k] = original[k];
  }});
  t.mock.method(globalThis,"fetch",async (url, options) => {
    if (String(url) === target) return handle(new Request(url,options));
    if (String(url) === cfg.GOOGLE_APPS_SCRIPT_URL)
      return new Response(gs.doPost({postData:{contents:options.body}}));
    if (String(url) !== "https://graph.facebook.com/v26.0/123/messages") throw Error("Unexpected request");
    calls.push(JSON.parse(options.body));
    return Response.json({messages:[{id:"fake"}]});
  });
  async function send(text, props={}) {
    const message = {from:pilot,id:"unique",timestamp:String(now/1000),type:"text",text:{body:text},...props};
    const value = {metadata:{phone_number_id:"123"},messages:[message]};
    const body = JSON.stringify({object:"whatsapp_business_account",entry:[{id:"shop",changes:[{field:"messages",value}]}]});
    const sig = createHmac("sha256","test").update(body).digest("hex");
    return (await POST(new Request("https://shop.example/api/whatsapp/webhook",{
      method:"POST",body,headers:{"x-hub-signature-256":"sha256="+sig},
    }))).status;
  }
  return {calls,send,store};
}

test("72h exatas, dados do catálogo, sem extras nem contato no link", async t=>{
  const {send,calls,store} = simulate(t);
  assert.equal(await send(order),200);
  assert.equal(calls[0].to,pilot);
  const u = new URL(calls[0].text.body.split("\n").pop());
  assert.equal(u.hostname,"doceriabrigadeiroebeijinho.com.br");
  assert.deepEqual(Object.fromEntries(u.searchParams),{
    pedido:"1",data:"2026-12-14",hora:"15:00",entrega:"nao",tamanho:"p",massa:"Branca",
    recheio:"Brigadeiro com Ninho",decoracao:"nenhuma",
  });
  assert.match(store.get("WA_PILOT_RESERVATIONS"),/^\{"[0-9a-f]{64}":\d+\}$/);
});
test("menos de 72h não gera link nem confirma",async t=>{
  const {send,calls} = simulate(t);
  await send(order.replace("15:00","14:30"));
  assert.match(calls[0].text.body,/menos de 72/);
  assert.doesNotMatch(calls[0].text.body,/https/);
});
test("doces, entrega e reenvio do mesmo evento",async t=>{
  const {send,calls} = simulate(t);
  const msg = "25 Brigadeiro | 18/12/2026 | 16:00 | Entrega";
  assert.deepEqual(await Promise.all([send(msg),send(msg)]),[200,200]);
  assert.equal(calls.length,1);
  assert.match(calls[0].text.body,/entrega=sim&doce=brigadeiro%3A25/);
});
test("ignora terceiros, conversas livres, mídia e mensagens antigas",async t=>{
  const {send,calls,store} = simulate(t);
  for(const props of [{from:"5511000000001"},{type:"image"},{timestamp:String(now/1000-605)},{id:""}])
    assert.equal(await send(order,props),200);
  await send("Segue meu comprovante");
  assert.equal(calls.length,0);
  assert.equal(store.size,1);
});
test("sem piloto configurado ou autenticação válida não envia",async t=>{
  const {send,calls} = simulate(t);
  delete process.env.WHATSAPP_BOT_PILOT_NUMBER;
  assert.equal(await send(order),503);
  assert.equal((await handle(new Request(target,{method:"POST",body:"{}"}))).status,403);
  assert.equal(calls.length,0);
});
test("inconsistências não produzem carrinho nem reserva de data",async t=>{
  const {send,calls} = simulate(t);
  for (const [i,txt] of [order.replace("14/12","31/02"),order.replace("14/12","20/12").replace("15:00","09:00"),
    order.replace("Branca","Outra"),order.replace("Ninho","XYZ"),"13 Brigadeiro | 18/12/2026 | 14:00 | Entrega"].entries()){
    await send(txt,{id:String(i)});
    assert.doesNotMatch(calls[i].text.body,/pedido=1/);
  }
});
test("se a reserva falhar não envia para a Meta",async t=>{
  const {send,calls} = simulate(t);
  process.env.GOOGLE_APPS_SCRIPT_SECRET = "wrong";
  assert.equal(await send(order),503);
  assert.equal(calls.length,0);
});

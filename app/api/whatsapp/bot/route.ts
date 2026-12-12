import {query,enabled,takeMessage} from "../../../../central/store.mjs";
import { createHmac, timingSafeEqual } from "node:crypto";
import { cakeSizeCatalog, sweetGroups } from "../../../catalogo/dados";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const shop = "https://doceriabrigadeiroebeijinho.com.br/";
const instructions = [
  "Oi! 😊 Para montar um pedido de teste, envie uma linha como esta, trocando os dados pelos seus.",
  "Bolo P | Branca | Brigadeiro com Ninho | DD/MM/AAAA | 15:00 | Retirada",
  "Ou para doces, use 25 Brigadeiro | DD/MM/AAAA | 15:00 | Entrega",
  "Você completa nome, WhatsApp e, para entrega, CEP no site. O pedido depende de confirmação da equipe.",
].join("\n");
const clean = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
const response = (status: number) => new Response(null, { status });

function answer(input: string, now: number) {
  const text = clean(input);
  if (["oi", "ola", "teste", "pedido"].includes(text)) return instructions;
  if (["cardapio", "bolos", "doces", "docinhos", "presentes"].includes(text)) {
    const category = text === "doces" ? "docinhos" : text;
    return "Confira o cardápio e os valores no site 😊 " + shop +
      (category === "cardapio" ? "" : "?categoria=" + category);
  }
  if (!text.includes("|")) return null; // Não interferir em conversas livres ou comprovantes.
  const parts = text.split("|").map(s => s.trim());
  const [date, time, mode] = parts.splice(-3);
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
      || !["entrega", "retirada"].includes(mode)) return instructions;
  const iso = date.split("/").reverse().join("-");
  const day = new Date(iso + "T12:00:00Z");
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== iso || iso > "2027-12-31")
    return "Confira a data e as opções disponíveis no site. " + shop;
  const at = Date.parse(iso + "T" + time + ":00-03:00");
  if (at <= now) return "Essa data e horário já passaram. Pode escolher outro horário?";
  if (at - now < 72 * 3600000)
    return "Faltam menos de 72 horas. Nossa equipe precisa verificar a disponibilidade antes de você fazer o pedido. Aguarde a confirmação por aqui, por favor.";
  const open = day.getUTCDay() === 0
    ? (time >= "07:00" && time <= "08:30") || (time >= "12:30" && time <= "16:00")
    : time >= "08:00" && time <= "18:00";
  if (!open || !/:(00|30)$/.test(time)) return "Confira os horários de entrega e retirada no site. " + shop;
  const params = new URLSearchParams({ pedido: "1", data: iso, hora: time, entrega: mode === "entrega" ? "sim" : "nao" });
  if (parts.length === 3) {
    const cake = cakeSizeCatalog.find(c => clean(c.name) === parts[0]);
    const mass = ["Branca", "Chocolate", "Cacau Black"].find(m => clean(m) === parts[1]);
    const filling = cake && Object.values(cake.fillings).flat().find(f => clean(f) === parts[2]);
    if (!cake || !mass || !filling) return "Confira tamanhos, massas e recheios aqui. " + shop + "?categoria=bolos";
    params.set("tamanho", cake.id);
    params.set("massa", mass);
    params.set("recheio", filling);
    params.set("decoracao", "nenhuma");
  } else if (parts.length === 1) {
    const match = /^(25|50|75|100|125|150|175|200)\s+(.+)$/.exec(parts[0]);
    const sweet = match && sweetGroups.flatMap(g => g.items).find(i => clean(i.name) === match[2]);
    if (!match || !sweet) return "Confira os sabores e quantidades de doces no site. " + shop + "?categoria=docinhos";
    params.set("doce", sweet.id + ":" + match[1]);
  } else return instructions;
  return "Confira os itens e complete seus dados no site. A data ainda depende de confirmação da equipe.\n" + shop + "?" + params;
}

// Apenas o identificador opaco segue para a reserva, nunca telefone nem conteúdo.
async function reserve(id: string, secret: string) {
  const endpoint = new URL(process.env.GOOGLE_APPS_SCRIPT_URL!);
  if (endpoint.origin !== "https://script.google.com" || !process.env.GOOGLE_APPS_SCRIPT_SECRET)
    throw new Error("Reservation service unavailable");
  const key = createHmac("sha256", secret).update("wa-reserve-v1:" + id).digest("hex");
  const res = await fetch(endpoint, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "reserve-whatsapp", token: process.env.GOOGLE_APPS_SCRIPT_SECRET, key }),
    signal: AbortSignal.timeout(4000),
  });
  const result = await res.json();
  if (!res.ok || result.ok !== true || typeof result.reserved !== "boolean") throw new Error("Reservation unavailable");
  return result.reserved;
}

export async function POST(request: Request) {
  if(process.env.VERCEL_ENV === "production" || (process.env.VERCEL_ENV === "preview" && !enabled())) return response(503);
  const secret = process.env.META_APP_SECRET;
  const signature = request.headers.get("x-doceria-bot-signature") || "";
  if (!secret || !/^sha256=[0-9a-f]{64}$/.test(signature)) return response(403);
  const raw = await request.text();
  const mac = createHmac("sha256", secret).update("doceria-bot-v1:").update(raw).digest();
  if (!timingSafeEqual(mac, Buffer.from(signature.slice(7), "hex"))) return response(403);
  const pilot = process.env.WHATSAPP_BOT_PILOT_NUMBER;
  const phone = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const account = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  const token = process.env.WHATSAPP_ACCESS_TOKEN;
  if (!pilot || !/^\d{8,15}$/.test(pilot) || !phone || !/^\d+$/.test(phone) || !account || !token)
    return response(503);
  let event;
  try { event = JSON.parse(raw); } catch { return response(400); }
  if (event?.object !== "whatsapp_business_account" || !Array.isArray(event.entry)) return response(400);
  for (const entry of event.entry) {
    if (entry?.id !== account || !Array.isArray(entry.changes)) continue;
    for (const { field, value } of entry.changes) {
      if (field !== "messages" || value?.metadata?.phone_number_id !== phone || !Array.isArray(value.messages)) continue;
      for (const m of value.messages) {
        if (m?.from !== pilot ||
            typeof m.id !== "string" || !m.id || !/^\d{10}$/.test(m.timestamp)) continue;
        const now = Date.now();
        const age = now - Number(m.timestamp) * 1000;
        if (age < -60000 || age > 10 * 60000) continue;
        const isText = m.type === "text" && typeof m.text?.body === "string";
        const body = isText ? answer(m.text.body, now) : null;
        if (enabled()) {
          const hash = (s: string) => createHmac("sha256",secret).update(s).digest("hex");
          const reason = !body ? "Mensagem para revisão" : body.startsWith("Faltam menos") ? "Prazo inferior a 72 h" : "";
          try {
            // Nunca chama a API de envio em homologação.
            await takeMessage(query,hash("event:"+m.id),hash("contact:"+pilot),reason);
            continue;
          } catch { return response(503); }
        }
        if (!body) continue;
        try {
          if (!await reserve(m.id, secret)) continue;
        } catch { return response(503); }
        // Reserva antes do envio. Em caso de resposta ambígua, não duplicar.
        try {
          const sent = await fetch("https://graph.facebook.com/v26.0/" + phone + "/messages", {
            method: "POST", redirect: "error", signal: AbortSignal.timeout(2300),
            headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
            body: JSON.stringify({ messaging_product: "whatsapp", to: pilot, type: "text", text: { body, preview_url: false } }),
          });
          if (!sent.ok || !(await sent.json())?.messages?.[0]?.id) throw new Error("Send failed");
        } catch {
          console.warn("WhatsApp pilot send unconfirmed; check delivery manually");
          return response(502);
        }
      }
    }
  }
  return response(204);
}

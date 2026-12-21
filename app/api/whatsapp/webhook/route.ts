import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { live, query, recordInbound } from "../../../../central/store.mjs";
import { saveDeliveryStatuses } from "../../../../central/order-whatsapp.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function reply(status: number, body: string) {
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}

export function GET(request: Request) {
  const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (!expected) return reply(503, "Verification is unavailable");

  const params = new URL(request.url).searchParams;
  const supplied = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  if (params.get("hub.mode") !== "subscribe" || !supplied || !challenge) {
    return reply(400, "Missing verification parameters");
  }
  const digest = (text: string) => createHash("sha256").update(text).digest();
  if (!timingSafeEqual(digest(supplied), digest(expected))) return reply(403, "Forbidden");
  return reply(200, challenge);
}

type DeliveryStatus = {
  id?: string;
  biz_opaque_callback_data?: string;
  status?: string;
  timestamp?: string;
  errors?: { code?: number }[];
};

type WhatsAppChange = {
  field?: string;
  value?: {
    metadata?: { phone_number_id?: string };
    messages?: unknown[];
    statuses?: DeliveryStatus[];
  };
};

type WhatsAppEntry = { id: string; changes: WhatsAppChange[] };

// A WAMID can include the recipient's number. Compare the SHA-256 of the
// original outbound ID, never the raw ID, message body or error descriptions.
function recordStatus(event: DeliveryStatus, seen: Set<string>) {
  const state = event?.status;
  if (state !== "sent" && state !== "delivered" && state !== "read" && state !== "failed") return;
  const id = typeof event.id === "string" && event.id.trim() ? event.id : undefined;
  const codes = state === "failed" && Array.isArray(event.errors)
    ? event.errors.map(error => error?.code).filter(Number.isSafeInteger) : [];
  if (!id) {
    // Keep failures with no usable ID visible, but never claim an untraceable success.
    if (state === "failed") console.warn("WhatsApp delivery failed", { codes });
    return;
  }
  const record = {
    messageSha256: createHash("sha256").update(id, "utf8").digest("hex"),
    status: state,
    ...(typeof event.timestamp === "string" && /^\d{10}$/.test(event.timestamp)
      ? { eventUnix: Number(event.timestamp) } : {}),
  };
  const key = JSON.stringify([record, codes]);
  if (seen.has(key)) return;
  seen.add(key);
  if (state === "failed") console.warn("WhatsApp delivery failed", { ...record, codes });
  else console.info("WhatsApp delivery status", record);
}

export async function POST(request: Request) {
  const secret = process.env.META_APP_SECRET;
  if (!secret) return reply(503, "Verification is unavailable");
  const signature = request.headers.get("x-hub-signature-256");
  if (!signature || !/^sha256=[0-9a-f]{64}$/i.test(signature)) return reply(403, "Forbidden");

  const raw = Buffer.from(await request.arrayBuffer());
  const expected = createHmac("sha256", secret).update(raw).digest();
  if (!timingSafeEqual(Buffer.from(signature.slice(7), "hex"), expected)) return reply(403, "Forbidden");

  let notification;
  try {
    notification = JSON.parse(raw.toString("utf8"));
  } catch {
    return reply(400, "Invalid JSON");
  }
  if (notification?.object !== "whatsapp_business_account" || !Array.isArray(notification.entry)) {
    return reply(400, "Invalid WhatsApp notification");
  }

  const entries: WhatsAppEntry[] = notification.entry;
  const waba = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  const phone = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const incoming: WhatsAppEntry[] = [];
  const events: DeliveryStatus[] = [];
  for (const entry of entries) {
    if (!entry || typeof entry.id !== "string" || !Array.isArray(entry.changes)) return reply(400, "Invalid entry");
    const changes: WhatsAppChange[] = [];
    for (const change of entry.changes) {
      if (!change || typeof change.field !== "string") return reply(400, "Invalid change");
      if (change.field !== "messages") continue;
      const value = change.value;
      if (!value) return reply(400, "Missing message event");
      const hasMessages = Array.isArray(value.messages) && value.messages.length > 0;
      const statuses = Array.isArray(value.statuses) ? value.statuses : [];
      if (!hasMessages && !statuses.length) continue;
      if (!waba || !phone) return reply(503, "Message account is not configured");
      if (entry.id !== waba) continue;
      if (!value.metadata?.phone_number_id) return reply(400, "Missing phone metadata");
      if (value.metadata.phone_number_id !== phone) continue;
      if (hasMessages) changes.push(change);
      for (const event of statuses) events.push(event);
    }
    if (changes.length) incoming.push({ id: entry.id, changes });
  }

  // Validate the full signed envelope before logging any events. Status-only
  // callbacks never depend on the bot and never trigger an outbound message.
  const seen = new Set<string>();
  for (const event of events) recordStatus(event, seen);
  // Process only our own signed delivery callbacks. A transient database
  // failure can be retried without sending again or regressing a read receipt.
  try {
    await saveDeliveryStatuses(query,events);
  } catch {
    console.warn("WhatsApp notification status unavailable");
    return reply(503, "Delivery status temporarily unavailable");
  }
  if (!incoming.length) return reply(200, "EVENT_RECEIVED");

  // An explicitly configured bot remains the sole consumer. Otherwise the
  // production Central records receipts locally, without sending a second reply.
  const botUrl = process.env.WHATSAPP_BOT_WEBHOOK_URL;
  if (!botUrl) {
    if (!live()) return reply(503, "Message handler is unavailable");
    const messages = incoming.flatMap(entry => entry.changes.flatMap(change => change.value?.messages ?? []));
    try {
      const { received, inserted } = await recordInbound(query, messages, secret);
      console.info("WhatsApp inbound receipts", { received, inserted });
      return reply(200, "EVENT_RECEIVED");
    } catch {
      // No request data or D1 errors in logs. A retry can safely repeat a batch.
      console.warn("WhatsApp inbound receipts unavailable");
      return reply(503, "Message handler is unavailable");
    }
  }

  try {
    const target = new URL(botUrl);
    const source = new URL(request.url);
    if (target.protocol !== "https:" || target.origin !== source.origin || target.username ||
        target.password || target.pathname.replace(/\/+$/, "") === source.pathname.replace(/\/+$/, "")) {
      return reply(503, "Message handler URL is invalid");
    }
    // The receiver verifies this internal signature and deduplicates by WhatsApp message ID.
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: incoming });
    const relaySignature = createHmac("sha256", secret).update("doceria-bot-v1:").update(body).digest("hex");
    const result = await fetch(target, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Doceria-Bot-Signature": "sha256=" + relaySignature },
      body,
      redirect: "error",
      signal: AbortSignal.timeout(7000),
    });
    if (!result.ok) return reply(503, "Message handler is unavailable");
  } catch {
    return reply(503, "Message handler is unavailable");
  }
  return reply(200, "EVENT_RECEIVED");
}

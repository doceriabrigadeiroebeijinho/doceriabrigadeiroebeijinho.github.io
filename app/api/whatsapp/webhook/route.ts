import { createHash, createHmac, timingSafeEqual } from "node:crypto";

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

type WhatsAppChange = {
  field?: string;
  value?: {
    metadata?: { phone_number_id?: string };
    messages?: unknown[];
    statuses?: { status?: string; errors?: { code?: number }[] }[];
  };
};

type WhatsAppEntry = { id: string; changes: WhatsAppChange[] };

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
  for (const entry of entries) {
    if (!entry || typeof entry.id !== "string" || !Array.isArray(entry.changes)) return reply(400, "Invalid entry");
    const changes: WhatsAppChange[] = [];
    for (const change of entry.changes) {
      if (!change || typeof change.field !== "string") return reply(400, "Invalid change");
      if (change.field !== "messages") continue;
      const value = change.value;
      if (!value) return reply(400, "Missing message event");
      if (Array.isArray(value.messages) && value.messages.length > 0) {
        if (!waba || !phone) return reply(503, "Message account is not configured");
        if (!value.metadata?.phone_number_id) return reply(400, "Missing phone metadata");
        if (entry.id === waba && value.metadata.phone_number_id === phone) changes.push(change);
      }
      if (!Array.isArray(value.statuses)) continue;
      for (const status of value.statuses) {
        if (status?.status === "failed") {
          const codes = Array.isArray(status.errors) ? status.errors.map(e => e?.code).filter(Number.isInteger) : [];
          console.warn("WhatsApp delivery failed", { codes });
        }
      }
    }
    if (changes.length) incoming.push({ id: entry.id, changes });
  }

  if (!incoming.length) return reply(200, "EVENT_RECEIVED");

  // Keep inbound deliveries retryable until the doceria's own consumer is ready.
  const botUrl = process.env.WHATSAPP_BOT_WEBHOOK_URL;
  if (!botUrl) return reply(503, "Message handler is unavailable");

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

import { after } from "next/server";
import { safeEqual } from "@/lib/crypto";
import { phoneGateway } from "@/lib/channels/gateway";
import { handleUssd } from "@/lib/channels/ussd";
import { dispatchSms, handleInboundSms, recordDelivery } from "@/lib/services/phone";

export const dynamic = "force-dynamic";

/**
 * Webhooks from the SMS/USSD provider:
 *   /api/channels/<provider>/ussd?key=…      USSD callback URL
 *   /api/channels/<provider>/sms?key=…       incoming messages callback URL
 *   /api/channels/<provider>/delivery?key=…  delivery reports callback URL
 * <provider> is the SMS_PROVIDER value (e.g. africastalking). Providers such as Africa's Talking don't sign
 * their callbacks, so each URL carries CHANNEL_WEBHOOK_SECRET as ?key=. Off (404) without a configured provider.
 */
export async function POST(req: Request, { params }: { params: Promise<{ provider: string; hook: string }> }) {
  const { provider, hook } = await params;
  const gateway = phoneGateway();
  if (!gateway || gateway.name !== provider) return new Response("Not found", { status: 404 });

  const secret = process.env.CHANNEL_WEBHOOK_SECRET?.trim();
  if (!secret && process.env.NODE_ENV === "production") return new Response("CHANNEL_WEBHOOK_SECRET is not set", { status: 503 });
  if (secret && !safeEqual(new URL(req.url).searchParams.get("key") ?? "", secret)) return new Response("Unauthorized", { status: 401 });

  const form = new URLSearchParams(await req.text());
  const sendQueued = () => after(() => dispatchSms(gateway).then(() => undefined, (e) => console.error("SMS dispatch failed", e)));

  if (hook === "ussd") {
    const r = gateway.parseUssd(form);
    if (!r) return new Response("Bad request", { status: 400 });
    const reply = await handleUssd(gateway.name, r);
    sendQueued();
    return gateway.ussdResponse(reply.text, reply.end);
  }
  if (hook === "sms") {
    const m = gateway.parseInboundSms(form);
    if (!m) return new Response("Bad request", { status: 400 });
    await handleInboundSms(m);
    sendQueued();
    return new Response("OK");
  }
  if (hook === "delivery") {
    const d = gateway.parseDelivery(form);
    if (d) await recordDelivery(d);
    return new Response("OK");
  }
  return new Response("Not found", { status: 404 });
}

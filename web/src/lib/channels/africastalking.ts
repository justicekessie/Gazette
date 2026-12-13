import type { DeliveryReport, InboundSms, PhoneGateway, SendResult, UssdRequest } from "./gateway";

/**
 * Africa's Talking (africastalking.com), which offers USSD codes and SMS on MTN, Telecel and AirtelTigo
 * in Ghana.
 *
 * Webhooks (form-encoded POSTs, set in the Africa's Talking dashboard):
 *   USSD callback:      sessionId, serviceCode, phoneNumber, text, networkCode. Reply in plain text
 *                       starting "CON " (wait for input) or "END " (close the session).
 *   Incoming messages:  from, to, text, date, id, linkId
 *   Delivery reports:   id, status (Success | Failed | Rejected | ...), failureReason
 * Sending: POST /version1/messaging with the apiKey header and username, to, message, [from].
 * The "sandbox" username uses the sandbox API host.
 */
export class AfricasTalkingGateway implements PhoneGateway {
  readonly name = "africastalking";
  constructor(private readonly cfg: { username: string; apiKey: string; senderId?: string; fetchImpl?: typeof fetch }) {}

  private get host() {
    return this.cfg.username === "sandbox" ? "https://api.sandbox.africastalking.com" : "https://api.africastalking.com";
  }

  parseUssd(form: URLSearchParams): UssdRequest | null {
    const sessionId = form.get("sessionId"), phone = form.get("phoneNumber");
    if (!sessionId || !phone) return null;
    return { sessionId, phone, text: form.get("text") ?? "", serviceCode: form.get("serviceCode") ?? undefined };
  }

  ussdResponse(text: string, end: boolean): Response {
    return new Response(`${end ? "END" : "CON"} ${text}`, { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  parseInboundSms(form: URLSearchParams): InboundSms | null {
    const phone = form.get("from"), text = form.get("text");
    if (!phone || text === null) return null;
    return { phone, text, providerId: form.get("id") ?? undefined };
  }

  parseDelivery(form: URLSearchParams): DeliveryReport | null {
    const id = form.get("id"), status = form.get("status");
    if (!id || !status) return null;
    return { providerId: id, delivered: status === "Success", failureReason: form.get("failureReason") ?? (status === "Success" ? undefined : status) };
  }

  async send(to: string, message: string): Promise<SendResult> {
    const body = new URLSearchParams({ username: this.cfg.username, to, message });
    if (this.cfg.senderId) body.set("from", this.cfg.senderId);
    try {
      const res = await (this.cfg.fetchImpl ?? fetch)(`${this.host}/version1/messaging`, {
        method: "POST",
        headers: { apiKey: this.cfg.apiKey, Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
        body,
      });
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      const json = (await res.json()) as { SMSMessageData?: { Message?: string; Recipients?: { status?: string; statusCode?: number; messageId?: string }[] } };
      const r = json.SMSMessageData?.Recipients?.[0];
      // 100 Processed, 101 Sent, 102 Queued count as accepted.
      if (r && r.statusCode !== undefined && r.statusCode >= 100 && r.statusCode <= 102) return { ok: true, providerId: r.messageId };
      return { ok: false, error: r?.status ?? json.SMSMessageData?.Message ?? "Not accepted" };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : "Network error" };
    }
  }
}

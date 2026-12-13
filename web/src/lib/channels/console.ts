import type { DeliveryReport, InboundSms, PhoneGateway, SendResult, UssdRequest } from "./gateway";
import { AfricasTalkingGateway } from "./africastalking";

/** Development gateway: same webhook format as Africa's Talking, but texts are logged, not sent. */
export class ConsoleGateway implements PhoneGateway {
  readonly name = "console";
  private readonly at = new AfricasTalkingGateway({ username: "sandbox", apiKey: "unused" });
  readonly sent: { to: string; message: string }[] = [];

  parseUssd(form: URLSearchParams): UssdRequest | null { return this.at.parseUssd(form); }
  ussdResponse(text: string, end: boolean): Response { return this.at.ussdResponse(text, end); }
  parseInboundSms(form: URLSearchParams): InboundSms | null { return this.at.parseInboundSms(form); }
  parseDelivery(form: URLSearchParams): DeliveryReport | null { return this.at.parseDelivery(form); }

  async send(to: string, message: string): Promise<SendResult> {
    this.sent.push({ to, message });
    if (process.env.NODE_ENV !== "test") console.info(`[sms → ${to.slice(0, 7)}…] ${message}`);
    return { ok: true, providerId: `console-${Date.now()}-${this.sent.length}` };
  }
}

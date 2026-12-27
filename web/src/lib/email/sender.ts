/**
 * Outgoing email, behind one small interface so the provider can change without touching the
 * notification logic in src/lib/services/email.ts.
 *
 * Off (nothing is queued, the account page hides the email settings) unless EMAIL_PROVIDER, that
 * provider's API key and EMAIL_FROM are set:
 *   EMAIL_PROVIDER=resend  RESEND_API_KEY=re_...      (https://resend.com)
 *   EMAIL_PROVIDER=brevo   BREVO_API_KEY=xkeysib-...  (https://brevo.com)
 *   EMAIL_PROVIDER=console                            (logs instead of sending; development only)
 *   EMAIL_FROM="Ghazette <alerts@your-domain>"         (a sender on a domain verified with the provider)
 *   EMAIL_REPLY_TO="help@your-domain"                 (optional)
 */

export interface OutgoingEmail {
  to: string;
  subject: string;
  text: string;
  html: string;
  headers?: Record<string, string>;
  /** Stable id for this message, so a retried request is not sent twice where the provider supports it. */
  idempotencyKey?: string;
}

export interface EmailResult {
  ok: boolean;
  providerId?: string;
  error?: string;
  /** True when trying again later may work (rate limit, provider outage). */
  retry?: boolean;
}

export interface EmailSender {
  readonly name: string;
  send(msg: OutgoingEmail): Promise<EmailResult>;
}

/** "Ghazette <alerts@example.org>" → { name: "Ghazette", email: "alerts@example.org" }. */
export function parseAddress(from: string): { name?: string; email: string } {
  const m = from.match(/^\s*"?([^"<]*?)"?\s*<([^>]+)>\s*$/);
  return m ? { name: m[1].trim() || undefined, email: m[2].trim() } : { email: from.trim() };
}

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<{ status: number; json: Record<string, unknown> | null; text: string }> {
  const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json", ...headers }, body: JSON.stringify(body) });
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text };
}

const retryable = (status: number) => status === 429 || status >= 500;
const errorText = (r: { status: number; json: Record<string, unknown> | null; text: string }) =>
  `${r.status} ${String(r.json?.message ?? r.json?.name ?? r.text).slice(0, 180)}`;

export class ResendSender implements EmailSender {
  readonly name = "resend";
  constructor(private readonly opts: { apiKey: string; from: string; replyTo?: string }) {}
  async send(msg: OutgoingEmail): Promise<EmailResult> {
    try {
      const r = await post("https://api.resend.com/emails",
        { authorization: `Bearer ${this.opts.apiKey}`, ...(msg.idempotencyKey ? { "idempotency-key": msg.idempotencyKey } : {}) },
        { from: this.opts.from, to: [msg.to], subject: msg.subject, text: msg.text, html: msg.html, headers: msg.headers, ...(this.opts.replyTo ? { reply_to: this.opts.replyTo } : {}) });
      if (r.status >= 200 && r.status < 300) return { ok: true, providerId: typeof r.json?.id === "string" ? r.json.id : undefined };
      return { ok: false, error: errorText(r), retry: retryable(r.status) };
    } catch (e) {
      return { ok: false, error: (e as Error).message.slice(0, 200), retry: true };
    }
  }
}

export class BrevoSender implements EmailSender {
  readonly name = "brevo";
  constructor(private readonly opts: { apiKey: string; from: string; replyTo?: string }) {}
  async send(msg: OutgoingEmail): Promise<EmailResult> {
    try {
      const r = await post("https://api.brevo.com/v3/smtp/email", { "api-key": this.opts.apiKey }, {
        sender: parseAddress(this.opts.from), to: [{ email: msg.to }], subject: msg.subject, textContent: msg.text, htmlContent: msg.html,
        headers: { ...(msg.headers ?? {}), ...(msg.idempotencyKey ? { "X-Ghazette-Id": msg.idempotencyKey } : {}) },
        ...(this.opts.replyTo ? { replyTo: parseAddress(this.opts.replyTo) } : {}),
      });
      if (r.status >= 200 && r.status < 300) return { ok: true, providerId: typeof r.json?.messageId === "string" ? r.json.messageId : undefined };
      return { ok: false, error: errorText(r), retry: retryable(r.status) };
    } catch (e) {
      return { ok: false, error: (e as Error).message.slice(0, 200), retry: true };
    }
  }
}

/** Development sender: keeps messages in memory and logs a line, sends nothing. */
export class ConsoleSender implements EmailSender {
  readonly name = "console";
  readonly sent: OutgoingEmail[] = [];
  async send(msg: OutgoingEmail): Promise<EmailResult> {
    this.sent.push(msg);
    if (process.env.NODE_ENV !== "test") console.info(`[email → ${msg.to.replace(/^(.).*@/, "$1…@")}] ${msg.subject}`);
    return { ok: true, providerId: `console-${Date.now()}-${this.sent.length}` };
  }
}

/** The configured sender, or null when email is off. */
export function emailSender(env: NodeJS.ProcessEnv = process.env): EmailSender | null {
  const name = (env.EMAIL_PROVIDER ?? "").trim().toLowerCase();
  const from = env.EMAIL_FROM?.trim();
  const replyTo = env.EMAIL_REPLY_TO?.trim() || undefined;
  if (name === "console") {
    if (env.NODE_ENV === "production" && env.DEMO_MODE !== "true") return null;
    return new ConsoleSender();
  }
  if (!from) return null;
  if (name === "resend") {
    const apiKey = env.RESEND_API_KEY?.trim();
    return apiKey ? new ResendSender({ apiKey, from, replyTo }) : null;
  }
  if (name === "brevo") {
    const apiKey = env.BREVO_API_KEY?.trim();
    return apiKey ? new BrevoSender({ apiKey, from, replyTo }) : null;
  }
  return null;
}

export function emailEnabled(env: NodeJS.ProcessEnv = process.env) {
  return emailSender(env) !== null;
}

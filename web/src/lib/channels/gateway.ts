import { AfricasTalkingGateway } from "./africastalking";
import { ConsoleGateway } from "./console";

/**
 * Phone channels: USSD menus and SMS, for people without a smartphone or data.
 *
 * Providers differ in how their webhooks look and how texts are sent, so each one is an adapter behind
 * this interface; the menus, alerts and data rights in src/lib/services/phone.ts don't know which is in
 * use. The feature is off (routes answer 404, nothing is queued for sending) unless SMS_PROVIDER is set
 * along with that provider's credentials.
 */

/** One USSD request, already parsed from the provider's webhook. */
export interface UssdRequest {
  sessionId: string;
  /** Number as the network gave it (e.g. +233244000000). */
  phone: string;
  /** Everything typed in this session so far, inputs separated by "*" (the Africa's Talking convention). */
  text: string;
  serviceCode?: string;
}

/** An SMS that someone sent to our number or shortcode. */
export interface InboundSms {
  phone: string;
  text: string;
  providerId?: string;
}

/** Delivery report for a text we sent. */
export interface DeliveryReport {
  providerId: string;
  delivered: boolean;
  failureReason?: string;
}

export interface SendResult {
  ok: boolean;
  providerId?: string;
  error?: string;
}

export interface PhoneGateway {
  readonly name: string;
  parseUssd(form: URLSearchParams): UssdRequest | null;
  /** The HTTP reply to a USSD request: a menu that waits for input, or a final screen. */
  ussdResponse(text: string, end: boolean): Response;
  parseInboundSms(form: URLSearchParams): InboundSms | null;
  parseDelivery(form: URLSearchParams): DeliveryReport | null;
  /** Send one text to one number (E.164, e.g. +233244000000). */
  send(to: string, message: string): Promise<SendResult>;
}

/** The configured gateway, or null when phone channels are off. */
export function phoneGateway(env: NodeJS.ProcessEnv = process.env): PhoneGateway | null {
  const name = (env.SMS_PROVIDER ?? "").trim().toLowerCase();
  if (!name) return null;
  if (name === "africastalking") {
    const username = env.AT_USERNAME?.trim(), apiKey = env.AT_API_KEY?.trim();
    if (!username || !apiKey) return null;
    return new AfricasTalkingGateway({ username, apiKey, senderId: env.AT_SENDER_ID?.trim() || undefined });
  }
  if (name === "console") {
    // Logs texts instead of sending them, for development and demos.
    if (env.NODE_ENV === "production" && env.DEMO_MODE !== "true") return null;
    return new ConsoleGateway();
  }
  return null;
}

export function phoneChannelsEnabled(env: NodeJS.ProcessEnv = process.env) {
  return phoneGateway(env) !== null;
}

/** The USSD code people dial, for display (e.g. "*920*44#"). Set USSD_CODE once the code is assigned. */
export function ussdCode(env: NodeJS.ProcessEnv = process.env) {
  return env.USSD_CODE?.trim() || null;
}

/** Number or shortcode people can text keywords (STOP, HELP) to. */
export function smsNumber(env: NodeJS.ProcessEnv = process.env) {
  return env.SMS_SHORTCODE?.trim() || null;
}

/** "0244000000" or "+233 24 400 0000" → "+233244000000". */
export function toE164(local: string): string {
  const d = local.replace(/\D/g, "");
  if (d.startsWith("233")) return `+${d}`;
  return `+233${d.replace(/^0/, "")}`;
}

/** Public base URL for links in texts: PUBLIC_SITE_URL, else Vercel's production domain. */
export function siteUrl(env: NodeJS.ProcessEnv = process.env) {
  const explicit = env.PUBLIC_SITE_URL?.trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = env.VERCEL_PROJECT_PRODUCTION_URL?.trim();
  return vercel ? `https://${vercel}` : "https://gazette-web.vercel.app";
}

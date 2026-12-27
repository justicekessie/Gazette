import type { User } from "@prisma/client";
import { db, type Tx } from "../db";
import { hmac, seal, unseal } from "../crypto";
import { DomainError } from "../errors";
import { stageLabel } from "../domain";
import { GHANA_CARD_RE, identityProvider, normaliseCard, normalisePhone } from "../identity/provider";
import { PRIVACY_NOTICE_VERSION } from "../privacy";
import { phoneGateway, siteUrl, toE164, type DeliveryReport, type InboundSms, type PhoneGateway } from "../channels/gateway";
import { audit } from "./audit";

/**
 * Phone channels (USSD and SMS): identity, SMS alert subscriptions, the outgoing SMS queue and keyword
 * replies. Personal data rules (Act 843):
 *  - The network tells us the caller's number. Lookups use only its keyed hash (same as User.phoneHash).
 *  - The number itself is stored, encrypted, only to send texts the person asked for: alerts they
 *    subscribed to (PhoneContact), or a reply or text they requested (SmsOutbox, removed a week later).
 *  - STOP removes the number and every subscription. Deleting an account removes the phone data too.
 *  - Nothing phone-related goes into the audit log except the contact's id.
 */

export interface PhoneId { local: string; hash: string }

/** Parse a number from the network ("+233244000000") into our canonical local form and its hash. */
export function phoneId(raw: string): PhoneId | null {
  const local = normalisePhone(raw);
  return local ? { local, hash: hmac(local) } : null;
}

/** Live accounts verified on this phone. Several people can share one phone (each with their own Ghana Card). */
export async function accountsForPhone(hash: string) {
  return db.user.findMany({ where: { phoneHash: hash, deletedAt: null }, orderBy: { createdAt: "asc" } });
}

/**
 * Verify a Ghana Card from a phone (USSD). The mobile network vouches for the phone number, so this is
 * the USSD equivalent of the web sign-in's one-time code. The person agreed to the privacy notice on
 * the previous screen (`consent`).
 *
 * Returns the account: a new one, or the existing one when this card is already verified on this phone.
 * A card verified with another phone number is refused: the person changes numbers on the web.
 */
export async function verifyCardByPhone(phone: PhoneId, cardInput: string, consent: boolean): Promise<{ user: User; isNew: boolean }> {
  const pin = normaliseCard(cardInput);
  if (!GHANA_CARD_RE.test(pin)) throw new DomainError("Enter the 10 digits of your Ghana Card number.");
  const cardHash = hmac(pin);
  const existing = await db.user.findUnique({ where: { ghanaCardHash: cardHash } });
  if (existing) {
    if (existing.deletedAt) throw new DomainError("This card cannot be used.");
    if (existing.phoneHash !== phone.hash) throw new DomainError("This card is verified with another phone number. Sign in on the web to change it.");
    if (existing.consentVersion !== PRIVACY_NOTICE_VERSION) {
      if (!consent) throw new DomainError("Please agree to the privacy notice first.");
      const user = await db.$transaction(async (tx) => {
        const u = await tx.user.update({ where: { id: existing.id }, data: { consentVersion: PRIVACY_NOTICE_VERSION, consentedAt: new Date() } });
        await audit(u.id, "account.consent", `user:${u.id}`, { version: PRIVACY_NOTICE_VERSION, channel: "ussd" }, tx);
        return u;
      });
      return { user, isNew: false };
    }
    return { user: existing, isNew: false };
  }
  if (!consent) throw new DomainError("Please agree to the privacy notice first.");
  // NOTE for the production identity provider: also check with the network operator that this SIM is
  // registered to this Ghana Card (SIM registration links the two), so a card number alone is not enough.
  const record = await identityProvider().lookupCard(pin,phone.local);
  if (!record) throw new DomainError("We could not verify this Ghana Card. Check the number.");
  const user = await db.$transaction(async (tx) => {
    const u = await tx.user.create({
      data: { ghanaCardHash: cardHash, phoneHash: phone.hash, region: record.region, fullName: record.fullName, consentVersion: PRIVACY_NOTICE_VERSION, consentedAt: new Date() },
    });
    await audit(u.id, "user.verified", `user:${u.id}`, { region: record.region, consent: PRIVACY_NOTICE_VERSION, channel: "ussd" }, tx);
    return u;
  });
  return { user, isNew: true };
}

/* ---------- SMS alerts ---------- */

export async function contactFor(hash: string) {
  return db.phoneContact.findUnique({ where: { phoneHash: hash }, include: { subscriptions: { include: { bill: { select: { id: true, slug: true, title: true } } } } } });
}

/** Subscribe a phone to SMS alerts for a bill. `consent` must be the person's yes on the alerts notice. */
export async function subscribeBill(phone: PhoneId, billId: string, consent: boolean) {
  const bill = await db.bill.findUnique({ where: { id: billId } });
  if (!bill || bill.track !== "gazetted") throw new DomainError("Bill not found.", "not_found");
  return db.$transaction(async (tx) => {
    let contact = await tx.phoneContact.findUnique({ where: { phoneHash: phone.hash } });
    if (!contact) {
      if (!consent) throw new DomainError("Please agree to receive alerts first.");
      contact = await tx.phoneContact.create({ data: { phoneHash: phone.hash, phoneEnc: seal(phone.local), consentVersion: PRIVACY_NOTICE_VERSION } });
      await audit(null, "sms.consent", `phone:${contact.id}`, { version: PRIVACY_NOTICE_VERSION }, tx);
    } else if (contact.consentVersion !== PRIVACY_NOTICE_VERSION) {
      if (!consent) throw new DomainError("Please agree to receive alerts first.");
      contact = await tx.phoneContact.update({ where: { id: contact.id }, data: { consentVersion: PRIVACY_NOTICE_VERSION, consentedAt: new Date() } });
    }
    await tx.smsSubscription.upsert({ where: { contactId_billId: { contactId: contact.id, billId } }, create: { contactId: contact.id, billId }, update: {} });
    await audit(null, "sms.subscribe", `phone:${contact.id}`, { billId }, tx);
    return contact;
  });
}

/** Whether this phone already agreed to the current alerts notice (so subscribing needs no new consent). */
export async function hasAlertConsent(hash: string) {
  const c = await db.phoneContact.findUnique({ where: { phoneHash: hash }, select: { consentVersion: true } });
  return c?.consentVersion === PRIVACY_NOTICE_VERSION;
}

export async function unsubscribeBill(hash: string, billId: string) {
  const c = await db.phoneContact.findUnique({ where: { phoneHash: hash } });
  if (!c) return false;
  const r = await db.smsSubscription.deleteMany({ where: { contactId: c.id, billId } });
  return r.count > 0;
}

/**
 * Remove everything we keep for a phone number outside accounts: the encrypted number, its subscriptions,
 * texts waiting to be sent and USSD sessions. Used by STOP, by "delete my phone data" and by account deletion.
 */
export async function deletePhoneData(tx: Tx, hash: string) {
  if (!hash) return { contact: false };
  const c = await tx.phoneContact.findUnique({ where: { phoneHash: hash } });
  if (c) await tx.phoneContact.delete({ where: { id: c.id } });
  await tx.smsOutbox.deleteMany({ where: { phoneHash: hash } });
  await tx.ussdSession.deleteMany({ where: { phoneHash: hash } });
  if (c) await audit(null, "sms.stop", `phone:${c.id}`, {}, tx);
  return { contact: !!c };
}

/* ---------- outgoing texts ---------- */

/** Base URL for links in texts. */
export function siteLink(path = "") {
  return `${siteUrl()}${path}`;
}

/** Queue a text to a number we hold (encrypted) or to the number that just contacted us. */
export async function enqueueSms(tx: Tx, to: { hash: string; enc?: string; local?: string }, body: string, kind: "alert" | "reply" | "requested") {
  const phoneEnc = to.enc ?? (to.local ? seal(to.local) : null);
  if (!phoneEnc) throw new Error("enqueueSms needs the number");
  await tx.smsOutbox.create({ data: { phoneHash: to.hash, phoneEnc, body: body.slice(0, 459), kind } });
}

/** Queue one alert per subscriber of a bill. Call inside the transaction that made the change. */
export async function queueBillAlert(tx: Tx, billId: string, body: string) {
  const subs = await tx.smsSubscription.findMany({ where: { billId }, include: { contact: { select: { phoneHash: true, phoneEnc: true } } } });
  if (!subs.length) return 0;
  await tx.smsOutbox.createMany({ data: subs.map((s) => ({ phoneHash: s.contact.phoneHash, phoneEnc: s.contact.phoneEnc, body: body.slice(0, 459), kind: "alert" })) });
  return subs.length;
}

/** The alert text when the Clerk records a step in the House. */
export function stageAlertText(bill: { title: string; slug: string }, stage: string, occurredAt: Date) {
  const title = bill.title.length > 70 ? `${bill.title.slice(0, 67)}...` : bill.title;
  return `Ghazette: ${title} reached ${stageLabel(stage)} on ${occurredAt.toISOString().slice(0, 10)}. ${siteLink(`/bills/${bill.slug}`)} Reply STOP to end alerts.`;
}

const MAX_ATTEMPTS = 3;

/**
 * Send queued texts. Called right after an action that queued some (via next/server `after`) and by the
 * daily cron, which also retries failures. Each row is claimed before sending so two runs never send it twice.
 */
export async function dispatchSms(gateway: PhoneGateway | null = phoneGateway(), limit = 200) {
  if (!gateway) return { sent: 0, failed: 0 };
  const due = await db.smsOutbox.findMany({ where: { status: "queued", attempts: { lt: MAX_ATTEMPTS } }, orderBy: { createdAt: "asc" }, take: limit, select: { id: true } });
  let sent = 0, failed = 0;
  for (const { id } of due) {
    const claimed = await db.smsOutbox.updateMany({ where: { id, status: "queued" }, data: { status: "sending", attempts: { increment: 1 } } });
    if (claimed.count !== 1) continue;
    const row = await db.smsOutbox.findUniqueOrThrow({ where: { id } });
    let to: string;
    try { to = toE164(unseal(row.phoneEnc)); } catch {
      await db.smsOutbox.update({ where: { id }, data: { status: "failed", error: "Could not decrypt the number" } });
      failed++;
      continue;
    }
    const r = await gateway.send(to, row.body);
    if (r.ok) {
      await db.smsOutbox.update({ where: { id }, data: { status: "sent", sentAt: new Date(), providerId: r.providerId ?? null, error: null } });
      sent++;
    } else {
      await db.smsOutbox.update({ where: { id }, data: { status: row.attempts >= MAX_ATTEMPTS ? "failed" : "queued", error: r.error?.slice(0, 200) ?? "Failed" } });
      failed++;
    }
  }
  return { sent, failed };
}

/** A delivery report from the provider. Only the outcome is kept. */
export async function recordDelivery(report: DeliveryReport) {
  await db.smsOutbox.updateMany({
    where: { providerId: report.providerId },
    data: report.delivered ? { status: "sent", error: null } : { status: "failed", error: (report.failureReason ?? "Not delivered").slice(0, 200) },
  });
}

/* ---------- incoming texts ---------- */

export const SMS_KEYWORDS = ["STOP", "HELP", "PRIVACY", "DATA"] as const;

/**
 * Keywords people can text: STOP (end all alerts and delete the number), HELP, PRIVACY, DATA (what we hold).
 * Anything else gets the help text. Replies are queued and sent by dispatchSms.
 */
export async function handleInboundSms(msg: InboundSms) {
  const phone = phoneId(msg.phone);
  if (!phone) return { reply: null as string | null };
  const word = msg.text.trim().split(/\s+/)[0]?.toUpperCase() ?? "";
  let reply: string;
  await db.$transaction(async (tx) => {
    if (["STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "QUIT"].includes(word)) {
      const r = await deletePhoneData(tx, phone.hash);
      reply = r.contact
        ? "Ghazette: alerts stopped and your number deleted from our alert list. To delete your account too, use the USSD menu or the website."
        : "Ghazette: this number gets no alerts from us.";
    } else if (word === "PRIVACY") {
      reply = `Ghazette keeps a coded fingerprint of your number, your region and your votes. For alerts we keep your number, encrypted, until you text STOP. Full notice: ${siteLink("/privacy")}`;
    } else if (word === "DATA") {
      reply = await phoneDataSummary(phone.hash, tx);
    } else {
      reply = helpText();
    }
    await enqueueSms(tx, { hash: phone.hash, local: phone.local }, reply, "reply");
  });
  return { reply: reply! };
}

export function helpText() {
  const code = process.env.USSD_CODE?.trim();
  return `Ghazette: read bills before Parliament and vote on clauses${code ? ` by dialling ${code}` : ""}. Text STOP to end alerts, DATA to see what we hold, PRIVACY for our notice.`;
}

/** Short summary of everything we hold for a phone, fit for one or two texts. */
export async function phoneDataSummary(hash: string, tx: Tx = db) {
  const [accounts, contact] = await Promise.all([
    tx.user.findMany({ where: { phoneHash: hash, deletedAt: null }, select: { id: true, region: true } }),
    tx.phoneContact.findUnique({ where: { phoneHash: hash }, include: { subscriptions: { include: { bill: { select: { title: true } } } } } }),
  ]);
  const parts: string[] = [];
  if (accounts.length) {
    const votes = await tx.clauseVote.count({ where: { userId: { in: accounts.map((a) => a.id) } } });
    parts.push(`${accounts.length === 1 ? "1 account" : `${accounts.length} accounts`} (${accounts.map((a) => a.region).join(", ")}), ${votes} clause vote${votes === 1 ? "" : "s"}`);
  } else parts.push("No account");
  parts.push(contact ? `SMS alerts for ${contact.subscriptions.length} bill${contact.subscriptions.length === 1 ? "" : "s"}` : "No SMS alerts");
  return `Ghazette holds: ${parts.join("; ")}. Card and phone are kept only as coded fingerprints. Full download: ${siteLink("/account")}`;
}

/* ---------- housekeeping ---------- */

export const USSD_SESSION_TTL_MS = 30 * 60_000;
export const OUTBOX_RETENTION_MS = 7 * 86_400_000;

/** Data minimisation: old USSD sessions and settled texts (which hold the encrypted number). */
export async function purgeChannelData(now = new Date()) {
  const sessions = await db.ussdSession.deleteMany({ where: { updatedAt: { lt: new Date(now.getTime() - USSD_SESSION_TTL_MS) } } });
  const texts = await db.smsOutbox.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - OUTBOX_RETENTION_MS) }, status: { in: ["sent", "failed"] } } });
  // Texts stuck "sending" (the process died mid-send) go back to the queue after an hour.
  await db.smsOutbox.updateMany({ where: { status: "sending", createdAt: { lt: new Date(now.getTime() - 3600_000) } }, data: { status: "queued" } });
  return { ussdSessions: sessions.count, texts: texts.count };
}

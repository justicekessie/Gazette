import { db, type Tx } from "../db";
import { hmac, randomToken, safeEqual, seal, sha256, unseal } from "../crypto";
import { DomainError } from "../errors";
import { PRIVACY_NOTICE_VERSION } from "../privacy";
import { siteUrl } from "../channels/gateway";
import { emailEnabled, emailSender, type EmailSender } from "../email/sender";
import { digestEmail, noticeEmail, verifyEmail, type EmailBody, type FooterLinks } from "../email/templates";
import { audit } from "./audit";

/**
 * Email notifications. Every in-app notification (notify() in ./notifications) is also offered here:
 * people who added and confirmed an email address get it by email, either at once or in a daily or
 * weekly digest, for the categories they chose.
 *
 * Personal data rules (Act 843):
 *  - Email is optional and off until the person adds an address, agrees, and confirms it from their inbox.
 *  - The address is stored encrypted (it must be read back to send), looked up by keyed hash, and shown
 *    to staff nowhere. Nothing about it goes in the audit log beyond "added" / "removed".
 *  - Every email has a one-click unsubscribe (RFC 8058 header and a footer link). Unsubscribing deletes
 *    the address. Deleting the account deletes it too. Unconfirmed addresses are deleted after 7 days,
 *    and sent emails a week after sending.
 *  - With no provider configured (see src/lib/email/sender.ts) nothing is collected or queued.
 */

export const EMAIL_CATEGORIES = [
  { key: "bills", label: "Bills I follow change stage or get a new version" },
  { key: "replies", label: "Someone replies to me" },
  { key: "decisions", label: "Decisions on my proposals and moderation outcomes" },
  { key: "closing", label: "Public input on a bill I follow closes soon" },
  { key: "work", label: "Account and official work (verification, appointments, review queues)" },
] as const;
export type EmailCategory = (typeof EMAIL_CATEGORIES)[number]["key"];
export const ALL_CATEGORIES = EMAIL_CATEGORIES.map((c) => c.key) as EmailCategory[];
export const FREQUENCIES = ["instant", "daily", "weekly"] as const;
export type EmailFrequency = (typeof FREQUENCIES)[number];

export const VERIFY_TTL_MS = 48 * 3600_000;
export const UNVERIFIED_RETENTION_MS = 7 * 86_400_000;
export const EMAIL_OUTBOX_RETENTION_MS = 7 * 86_400_000;
const RESEND_COOLDOWN_MS = 2 * 60_000;
const DIGEST_MAX_ITEMS = 25;
const MAX_ATTEMPTS = 4;

/** Which email category a notification type belongs to. */
export function categoryOf(type: string): EmailCategory {
  switch (type) {
    case "bill_updated": return "bills";
    case "reply": return "replies";
    case "proposal_decided": case "proposal_linked": case "cr_decided": case "moderation": case "appeal_decided": case "idea_adopted": return "decisions";
    case "input_closing": return "closing";
    default: return "work";
  }
}

export function parseCategories(s: string): EmailCategory[] {
  return s.split(",").map((c) => c.trim()).filter((c): c is EmailCategory => (ALL_CATEGORIES as string[]).includes(c));
}

const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/;

/** Trimmed, domain lower-cased; null when it doesn't look like an address. */
export function normaliseEmail(raw: string): string | null {
  const s = raw.trim();
  if (s.length > 254 || !EMAIL_RE.test(s)) return null;
  const at = s.lastIndexOf("@");
  return `${s.slice(0, at)}@${s.slice(at + 1).toLowerCase()}`;
}

export const emailHash = (address: string) => hmac(`email:${address.toLowerCase()}`);

/** "kofi.mensah@gmail.com" → "k•••h@gmail.com", for showing on the account page. */
export function maskEmail(address: string) {
  const at = address.lastIndexOf("@");
  const local = address.slice(0, at);
  return `${local[0]}${local.length > 2 ? "•••" : "•"}${local.length > 1 ? local[local.length - 1] : ""}${address.slice(at)}`;
}

/* ---------- links ---------- */

/** Signed token for the unsubscribe links in one person's emails. Changing the address invalidates old links. */
export function unsubscribeToken(userId: string, hash: string) {
  return hmac(`email-unsub:${userId}:${hash}`).slice(0, 40);
}

export function footerLinks(userId: string, hash: string, base = siteUrl()): FooterLinks & { oneClick: string } {
  const q = `u=${encodeURIComponent(userId)}&t=${unsubscribeToken(userId, hash)}`;
  return { manage: `${base}/account#email`, unsubscribe: `${base}/email/unsubscribe?${q}`, oneClick: `${base}/api/email/unsubscribe?${q}`, privacy: `${base}/privacy` };
}

const absolute = (link: string, base = siteUrl()) => (/^https?:\/\//.test(link) ? link : `${base}${link.startsWith("/") ? "" : "/"}${link}`);

/* ---------- settings ---------- */

export interface EmailSettingsView {
  enabled: boolean;
  address: string | null;
  verified: boolean;
  frequency: EmailFrequency;
  categories: EmailCategory[];
  canResendAt: string | null;
}

export async function emailSettingsView(userId: string): Promise<EmailSettingsView> {
  const s = await db.emailSettings.findUnique({ where: { userId } });
  let address: string | null = null;
  if (s) { try { address = maskEmail(unseal(s.emailEnc)); } catch { address = "(unreadable)"; } }
  const resendAt = s?.verifySentAt ? new Date(s.verifySentAt.getTime() + RESEND_COOLDOWN_MS) : null;
  return {
    enabled: emailEnabled(),
    address,
    verified: !!s?.verifiedAt,
    frequency: (s?.frequency as EmailFrequency) ?? "instant",
    categories: s ? parseCategories(s.categories) : ALL_CATEGORIES,
    canResendAt: resendAt && resendAt > new Date() ? resendAt.toISOString() : null,
  };
}

async function queueVerification(tx: Tx, userId: string, toEnc: string) {
  const token = randomToken();
  await tx.emailSettings.update({ where: { userId }, data: { verifyTokenHash: sha256(token), verifySentAt: new Date() } });
  const base = siteUrl();
  await enqueue(tx, userId, toEnc, "verify", verifyEmail(`${base}/email/confirm?token=${token}`, `${base}/privacy`));
}

/** Add or change the address. Nothing but a confirmation link goes to it until the person opens that link. */
export async function setEmailAddress(user: { id: string; deletedAt?: Date | null }, raw: string, consent: boolean) {
  if (!emailEnabled()) throw new DomainError("Email notifications are not switched on yet.", "forbidden");
  if (user.deletedAt) throw new DomainError("Account not found.", "not_found");
  if (!consent) throw new DomainError("Please agree to the privacy notice to get emails.");
  const address = normaliseEmail(raw);
  if (!address) throw new DomainError("Enter a valid email address.");
  const hash = emailHash(address);
  const now = new Date();
  await db.$transaction(async (tx) => {
    const existing = await tx.emailSettings.findUnique({ where: { userId: user.id } });
    if (existing?.verifySentAt && now.getTime() - existing.verifySentAt.getTime() < RESEND_COOLDOWN_MS)
      throw new DomainError("We just sent a confirmation email. Please wait two minutes before trying again.", "rate_limited");
    if (existing?.emailHash === hash && existing.verifiedAt) return;
    const toEnc = seal(address);
    await tx.emailSettings.upsert({
      where: { userId: user.id },
      create: { userId: user.id, emailEnc: toEnc, emailHash: hash, consentVersion: PRIVACY_NOTICE_VERSION },
      // createdAt restarts so the 7-day clean-up of unconfirmed addresses counts from this address.
      update: { emailEnc: toEnc, emailHash: hash, verifiedAt: null, consentVersion: PRIVACY_NOTICE_VERSION, createdAt: now },
    });
    // A changed address must not receive mail queued for the old one.
    await tx.emailOutbox.deleteMany({ where: { userId: user.id, status: "queued" } });
    await queueVerification(tx, user.id, toEnc);
    await audit(user.id, existing ? "account.email.change" : "account.email.add", `user:${user.id}`, {}, tx);
  });
  scheduleEmailDispatch();
}

export async function resendVerification(userId: string) {
  if (!emailEnabled()) throw new DomainError("Email notifications are not switched on yet.", "forbidden");
  await db.$transaction(async (tx) => {
    const s = await tx.emailSettings.findUnique({ where: { userId } });
    if (!s) throw new DomainError("Add an email address first.", "not_found");
    if (s.verifiedAt) return;
    if (s.verifySentAt && Date.now() - s.verifySentAt.getTime() < RESEND_COOLDOWN_MS)
      throw new DomainError("We just sent a confirmation email. Please wait two minutes before trying again.", "rate_limited");
    await queueVerification(tx, userId, s.emailEnc);
  });
  scheduleEmailDispatch();
}

/** The link in the confirmation email. */
export async function confirmEmail(token: string, now = new Date()) {
  if (!token || token.length > 100) return { ok: false as const, reason: "invalid" as const };
  const s = await db.emailSettings.findFirst({ where: { verifyTokenHash: sha256(token) } });
  if (!s) return { ok: false as const, reason: "invalid" as const };
  if (!s.verifySentAt || now.getTime() - s.verifySentAt.getTime() > VERIFY_TTL_MS) return { ok: false as const, reason: "expired" as const };
  // Conditional on the same token and address, so a link for an address that was replaced meanwhile
  // can't confirm the new one.
  const done = await db.$transaction(async (tx) => {
    const r = await tx.emailSettings.updateMany({
      where: { userId: s.userId, verifyTokenHash: s.verifyTokenHash, emailHash: s.emailHash, verifiedAt: null },
      data: { verifiedAt: now, verifyTokenHash: null, digestCursor: now },
    });
    if (r.count !== 1) return false;
    await audit(s.userId, "account.email.confirm", `user:${s.userId}`, {}, tx);
    return true;
  });
  return done ? { ok: true as const } : { ok: false as const, reason: "invalid" as const };
}

export async function updateEmailPreferences(userId: string, prefs: { frequency: string; categories: string[] }) {
  if (!(FREQUENCIES as readonly string[]).includes(prefs.frequency)) throw new DomainError("Choose how often to get emails.");
  const categories = ALL_CATEGORIES.filter((c) => prefs.categories.includes(c));
  const s = await db.emailSettings.findUnique({ where: { userId } });
  if (!s) throw new DomainError("Add an email address first.", "not_found");
  await db.emailSettings.update({
    where: { userId },
    // Switching to a digest starts it from now, so nothing already emailed is repeated.
    data: { frequency: prefs.frequency, categories: categories.join(","), ...(prefs.frequency !== s.frequency ? { digestCursor: new Date() } : {}) },
  });
}

/** Delete the address and anything still waiting to be sent to it. */
export async function deleteEmailData(tx: Tx, userId: string) {
  await tx.emailOutbox.deleteMany({ where: { userId } });
  const r = await tx.emailSettings.deleteMany({ where: { userId } });
  return r.count > 0;
}

export async function removeEmailAddress(userId: string) {
  await db.$transaction(async (tx) => {
    if (await deleteEmailData(tx, userId)) await audit(userId, "account.email.remove", `user:${userId}`, {}, tx);
  });
}

/** One-click unsubscribe from a link in an email (no sign-in). Deletes the address. */
export async function unsubscribeByToken(userId: string, token: string) {
  if (!userId || !token) return false;
  const s = await db.emailSettings.findUnique({ where: { userId } });
  if (!s || !safeEqual(token, unsubscribeToken(userId, s.emailHash))) return false;
  await db.$transaction(async (tx) => {
    await deleteEmailData(tx, userId);
    await audit(userId, "account.email.unsubscribe", `user:${userId}`, {}, tx);
  });
  return true;
}

/** Whether an unsubscribe link is still valid (for the confirmation page). */
export async function unsubscribeLinkValid(userId: string, token: string) {
  if (!userId || !token) return false;
  const s = await db.emailSettings.findUnique({ where: { userId }, select: { emailHash: true } });
  return !!s && safeEqual(token, unsubscribeToken(userId, s.emailHash));
}

/* ---------- queueing ---------- */

async function enqueue(tx: Tx, userId: string, toEnc: string, kind: "notice" | "digest" | "verify", body: EmailBody) {
  await tx.emailOutbox.create({ data: { userId, toEnc, kind, subject: body.subject.slice(0, 200), text: body.text, html: body.html } });
}

/**
 * Called by notify() inside the same transaction: one email per person who wants this category at once.
 * Digest subscribers get it later from sendEmailDigests().
 */
export async function queueNoticeEmails(tx: Tx, userIds: string[], n: { type: string; title: string; body: string; link: string }) {
  if (!userIds.length || !emailEnabled()) return 0;
  const category = categoryOf(n.type);
  const subs = await tx.emailSettings.findMany({ where: { userId: { in: userIds }, verifiedAt: { not: null }, frequency: "instant", user: { deletedAt: null } } });
  const due = subs.filter((s) => parseCategories(s.categories).includes(category));
  if (!due.length) return 0;
  const base = siteUrl();
  await tx.emailOutbox.createMany({
    data: due.map((s) => {
      const body = noticeEmail({ title: n.title, body: n.body, url: absolute(n.link, base) }, footerLinks(s.userId, s.emailHash, base));
      return { userId: s.userId, toEnc: s.emailEnc, kind: "notice", subject: body.subject.slice(0, 200), text: body.text, html: body.html };
    }),
  });
  scheduleEmailDispatch();
  return due.length;
}

/**
 * Daily and weekly digests of notifications since the last one. Run once a day from the cron.
 * Each person's cursor moves inside the transaction that queues their digest, so a rerun sends nothing twice.
 */
export async function sendEmailDigests(now = new Date()) {
  if (!emailEnabled()) return 0;
  const subs = await db.emailSettings.findMany({ where: { verifiedAt: { not: null }, frequency: { in: ["daily", "weekly"] }, user: { deletedAt: null } } });
  const base = siteUrl();
  let queued = 0;
  for (const s of subs) {
    // A little slack so a cron that runs a few minutes early still sends.
    const gap = s.frequency === "daily" ? 20 * 3600_000 : 6.5 * 86_400_000;
    if (now.getTime() - s.digestCursor.getTime() < gap) continue;
    const cats = parseCategories(s.categories);
    const items = (await db.notification.findMany({ where: { userId: s.userId, createdAt: { gt: s.digestCursor, lte: now } }, orderBy: { createdAt: "desc" } }))
      .filter((n) => cats.includes(categoryOf(n.type)));
    await db.$transaction(async (tx) => {
      const moved = await tx.emailSettings.updateMany({ where: { userId: s.userId, digestCursor: s.digestCursor }, data: { digestCursor: now } });
      if (moved.count !== 1 || !items.length) return;
      const shown = items.slice(0, DIGEST_MAX_ITEMS);
      await enqueue(tx, s.userId, s.emailEnc, "digest", digestEmail(
        shown.map((n) => ({ title: n.title, body: n.body, url: absolute(n.link, base), when: n.createdAt })),
        s.frequency as "daily" | "weekly", items.length - shown.length, footerLinks(s.userId, s.emailHash, base)));
      queued++;
    });
  }
  return queued;
}

/* ---------- sending ---------- */

/**
 * Send queued emails. Runs right after an action that queued some (scheduleEmailDispatch) and from the
 * daily cron, which also retries failures. Each row is claimed before sending so two runs never send it twice.
 */
export async function dispatchEmail(sender: EmailSender | null = emailSender(), limit = 100, opts: { intervalMs?: number } = {}) {
  if (!sender) return { sent: 0, failed: 0, more: false };
  // Space sends out to stay under provider rate limits (Resend's default is a few requests a second).
  const interval = opts.intervalMs ?? (sender.name === "console" ? 0 : Number(process.env.EMAIL_MIN_INTERVAL_MS ?? 500));
  let rateLimited = false, last = 0;
  const due = await db.emailOutbox.findMany({ where: { status: "queued", attempts: { lt: MAX_ATTEMPTS } }, orderBy: { createdAt: "asc" }, take: limit, select: { id: true } });
  let sent = 0, failed = 0;
  for (const { id } of due) {
    const claimed = await db.emailOutbox.updateMany({ where: { id, status: "queued" }, data: { status: "sending", attempts: { increment: 1 } } });
    if (claimed.count !== 1) continue;
    const row = await db.emailOutbox.findUniqueOrThrow({ where: { id }, include: { user: { select: { emailSettings: { select: { emailHash: true } } } } } });
    let to: string;
    try { to = unseal(row.toEnc); } catch {
      await db.emailOutbox.update({ where: { id }, data: { status: "failed", error: "Could not decrypt the address" } });
      failed++;
      continue;
    }
    const hash = row.user.emailSettings?.emailHash;
    const headers: Record<string, string> = {};
    if (row.kind !== "verify" && hash) {
      const links = footerLinks(row.userId, hash);
      headers["List-Unsubscribe"] = `<${links.oneClick}>`;
      headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
    }
    const wait = last + interval - Date.now();
    if (wait > 0) await new Promise((res) => setTimeout(res, wait));
    last = Date.now();
    const r = await sender.send({ to, subject: row.subject, text: row.text, html: row.html, headers, idempotencyKey: `gazette-${row.id}` });
    if (r.ok) {
      await db.emailOutbox.update({ where: { id }, data: { status: "sent", sentAt: new Date(), providerId: r.providerId ?? null, error: null } });
      sent++;
    } else {
      const again = r.retry !== false && row.attempts < MAX_ATTEMPTS;
      await db.emailOutbox.update({ where: { id }, data: { status: again ? "queued" : "failed", error: r.error?.slice(0, 200) ?? "Failed" } });
      failed++;
      if (r.error?.startsWith("429")) { rateLimited = true; break; } // leave the rest for the next run
    }
  }
  return { sent, failed, more: due.length === limit && !rateLimited };
}

/**
 * For the daily cron: send batch after batch until the queue is empty, the provider rate-limits us,
 * or the time budget (kept under the serverless function limit) runs out. Whatever is left goes out
 * with the next dispatch.
 */
export async function drainEmail(sender: EmailSender | null = emailSender(), budgetMs = 240_000, opts: { intervalMs?: number; batch?: number } = {}) {
  const until = Date.now() + budgetMs;
  let sent = 0, failed = 0, batches = 0, more = true;
  while (more && Date.now() < until) {
    const r = await dispatchEmail(sender, opts.batch ?? 100, opts);
    sent += r.sent; failed += r.failed; batches++; more = r.more;
  }
  return { sent, failed, batches, more };
}

/**
 * Send what was just queued once the response has gone out (Next.js `after`). Outside a request
 * (scripts, tests, seed) this does nothing and the daily cron sends instead.
 */
export function scheduleEmailDispatch() {
  if (!emailEnabled() || process.env.NODE_ENV === "test") return;
  import("next/server")
    .then(({ after }) => after(() => dispatchEmail().then(() => undefined, (e) => console.error("Email dispatch failed", e))))
    .catch(() => undefined);
}

/* ---------- housekeeping ---------- */

/** Data minimisation: settled emails after a week, unconfirmed addresses after 7 days, stuck sends back to the queue. */
export async function purgeEmailData(now = new Date()) {
  const emails = await db.emailOutbox.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - EMAIL_OUTBOX_RETENTION_MS) }, status: { in: ["sent", "failed"] } } });
  const stale = await db.emailSettings.findMany({ where: { verifiedAt: null, createdAt: { lt: new Date(now.getTime() - UNVERIFIED_RETENTION_MS) } }, select: { userId: true } });
  for (const s of stale) await db.$transaction((tx) => deleteEmailData(tx, s.userId));
  await db.emailOutbox.updateMany({ where: { status: "sending", createdAt: { lt: new Date(now.getTime() - 3600_000) } }, data: { status: "queued" } });
  return { emails: emails.count, unconfirmedAddresses: stale.length };
}

/** For the account data export. */
export async function emailDataForExport(userId: string, tx: Tx = db) {
  const s = await tx.emailSettings.findUnique({ where: { userId } });
  if (!s) return null;
  let address: string | null = null;
  try { address = unseal(s.emailEnc); } catch { /* unreadable */ }
  return {
    note: "To send email notifications we keep your address, encrypted, until you remove it, unsubscribe or delete your account.",
    address, confirmedAt: s.verifiedAt, frequency: s.frequency, categories: parseCategories(s.categories),
    consentVersion: s.consentVersion, addedAt: s.createdAt,
  };
}

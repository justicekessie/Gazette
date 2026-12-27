import "server-only";
import { db, type Tx } from "../db";
import { categoryOf, parseCategories } from "./email";
import type { NoticeInput } from "./notifications";

/**
 * Push notices to a reader's phone or desktop, for the notifications Ghazette already makes.
 *
 * This is the one thing a browser cannot do from a closed tab, and the reason people ask for an
 * app: a bill you follow moves, or its input window is about to close, and you hear about it in
 * time to say something. It is built on the same categories as email (./email), so a person's
 * choices mean the same thing whichever way they are told.
 *
 * A notice is queued inside the transaction that caused it and sent afterwards, like email and SMS,
 * so nothing is sent for a change that rolled back and nothing is lost if sending fails.
 */

export const PUSH_OUTBOX_RETENTION_MS = 3 * 86_400_000;
const MAX_ATTEMPTS = 3;
/** A notice no one collected in three days is stale: a closing window has usually closed by then. */
export const PUSH_MAX_AGE_MS = 3 * 86_400_000;

export function pushConfigured(): boolean {
  return !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
}

/** The public half of the key pair; the browser needs it to subscribe. Safe to send to the page. */
export function pushPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null;
}

/**
 * Queue a push for each subscription of these users that asked for this kind of notice.
 * Only the title, one line of body and the link travel: never a clause's wording, a person's
 * reason for a vote, or anything a push service should not be holding.
 */
export async function queuePush(tx: Tx, userIds: string[], n: NoticeInput) {
  if (!pushConfigured() || !userIds.length) return 0;
  const category = categoryOf(n.type);
  const subs = await tx.pushSubscription.findMany({
    where: { userId: { in: userIds }, failedAt: null },
    select: { id: true, categories: true },
  });
  const wanted = subs.filter((s) => parseCategories(s.categories).includes(category));
  if (!wanted.length) return 0;
  const payload = JSON.stringify({ title: n.title, body: n.body.slice(0, 160), link: n.link, tag: n.type });
  await tx.pushOutbox.createMany({ data: wanted.map((s) => ({ subscriptionId: s.id, payload })) });
  return wanted.length;
}

/**
 * Send what is queued. Called from the cron route, and right after the request that queued it so a
 * notice arrives while it still matters (see ./notifications).
 *
 * A push service that says the subscription is gone (404/410) has retired that browser for good:
 * the row is deleted rather than retried, which is also how an uninstalled app stops being sent to.
 */
export async function drainPush(budgetMs = 20_000) {
  if (!pushConfigured()) return { sent: 0, failed: 0, dropped: 0, skipped: "not configured" as const };
  const started = Date.now();
  const webpush = (await import("web-push")).default;
  webpush.setVapidDetails(
    process.env.VAPID_SUBJECT || "mailto:privacy@ghazette.gov.gh",
    process.env.VAPID_PUBLIC_KEY!,
    process.env.VAPID_PRIVATE_KEY!,
  );

  const rows = await db.pushOutbox.findMany({
    where: { status: "queued", attempts: { lt: MAX_ATTEMPTS }, createdAt: { gt: new Date(Date.now() - PUSH_MAX_AGE_MS) } },
    orderBy: { createdAt: "asc" },
    take: 500,
  });
  if (!rows.length) return { sent: 0, failed: 0, dropped: 0 };

  const subs = new Map(
    (await db.pushSubscription.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.subscriptionId))] } } }))
      .map((s) => [s.id, s]),
  );
  let sent = 0, failed = 0, dropped = 0;

  for (const row of rows) {
    if (Date.now() - started > budgetMs) break;
    const sub = subs.get(row.subscriptionId);
    if (!sub) { await db.pushOutbox.update({ where: { id: row.id }, data: { status: "failed", error: "subscription gone" } }); dropped++; continue; }
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        row.payload,
        { TTL: Math.floor(PUSH_MAX_AGE_MS / 1000), urgency: "normal" },
      );
      await db.pushOutbox.update({ where: { id: row.id }, data: { status: "sent", sentAt: new Date() } });
      sent++;
    } catch (e: unknown) {
      const status = (e as { statusCode?: number }).statusCode;
      const message = e instanceof Error ? e.message.slice(0, 200) : "send failed";
      if (status === 404 || status === 410) {
        // The browser retired this subscription: forget it, and drop what was waiting for it.
        await db.$transaction([
          db.pushOutbox.updateMany({ where: { subscriptionId: sub.id, status: "queued" }, data: { status: "failed", error: "subscription expired" } }),
          db.pushSubscription.delete({ where: { id: sub.id } }),
        ]);
        subs.delete(sub.id);
        dropped++;
      } else {
        await db.pushOutbox.update({ where: { id: row.id }, data: { attempts: { increment: 1 }, error: message, ...(row.attempts + 1 >= MAX_ATTEMPTS ? { status: "failed" } : {}) } });
        // 401/403 means the key pair is wrong, which no amount of retrying fixes.
        if (status === 401 || status === 403) await db.pushSubscription.update({ where: { id: sub.id }, data: { failedAt: new Date() } });
        failed++;
      }
    }
  }
  return { sent, failed, dropped };
}

/** Settled notices are not kept: they are a delivery record, not part of the public record. */
export async function purgePushData() {
  const before = new Date(Date.now() - PUSH_OUTBOX_RETENTION_MS);
  const { count } = await db.pushOutbox.deleteMany({ where: { status: { in: ["sent", "failed"] }, createdAt: { lt: before } } });
  return count;
}

export async function savePushSubscription(
  userId: string,
  sub: { endpoint: string; keys: { p256dh: string; auth: string } },
  oldEndpoint?: string | null,
) {
  if (oldEndpoint && oldEndpoint !== sub.endpoint) await db.pushSubscription.deleteMany({ where: { endpoint: oldEndpoint, userId } });
  await db.pushSubscription.upsert({
    where: { endpoint: sub.endpoint },
    // A shared phone: whoever is signed in now owns the subscription, and sees only their own notices.
    update: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, failedAt: null, lastSeen: new Date() },
    create: { userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth },
  });
}

export async function removePushSubscription(userId: string, endpoint: string) {
  const { count } = await db.pushSubscription.deleteMany({ where: { endpoint, userId } });
  return count;
}

export async function pushSubscriptionFor(userId: string, endpoint: string) {
  return db.pushSubscription.findFirst({ where: { userId, endpoint }, select: { endpoint: true, categories: true, createdAt: true } });
}

export async function setPushCategories(userId: string, endpoint: string, categories: string[]) {
  const clean = parseCategories(categories.join(","));
  await db.pushSubscription.updateMany({ where: { userId, endpoint }, data: { categories: clean.join(",") } });
  return clean;
}

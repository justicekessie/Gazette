import type { User } from "@prisma/client";
import { db, type Tx } from "../db";
import { DomainError } from "../errors";
import { audit } from "./audit";
import { enqueueSms, siteLink } from "./phone";
import { queueNoticeEmails } from "./email";

export interface NoticeInput { type: string; title: string; body: string; link: string }

/**
 * Create one in-app notification per distinct user, and queue an email for those who asked for this
 * kind of notification by email at once (see ./email; digests are built later from these rows), and
 * a push notice for the browsers they allowed them on (see ./push).
 */
export async function notify(tx: Tx, userIds: Iterable<string>, n: NoticeInput) {
  const ids = [...new Set(userIds)].filter(Boolean);
  if (!ids.length) return 0;
  await tx.notification.createMany({ data: ids.map((userId) => ({ userId, ...n })) });
  await queueNoticeEmails(tx, ids, n);
  // Loaded here, not at the top: ./push is server-only, and this module is reached by the demo-data
  // seed, which runs under tsx rather than Next and throws on a server-only import at load.
  const { queuePush } = await import("./push");
  const pushes = await queuePush(tx, ids, n);
  // A push is worth having only if it is prompt, so it is sent once this response is on its way
  // rather than waiting for the nightly run, which stays as the retry. Outside a request (the cron
  // itself, a script, a test) there is nothing to run after, and the nightly run sends it.
  if (pushes) afterResponse();
  return ids.length;
}

/** Runs work once the response has been sent, where the runtime offers it; otherwise does nothing. */
function afterResponse() {
  void import("next/server")
    .then(({ after }) => after(async () => {
      const { drainPush } = await import("./push");
      await drainPush().catch((e) => console.error("[push] drain after response failed", e));
    }))
    .catch(() => { /* no request to run after: the cron will send it */ });
}

/**
 * Notify several audiences without telling anyone twice. Earlier groups win, so list the
 * most specific audience first (e.g. authors before supporters before followers).
 */
export async function notifyTiered(tx: Tx, tiers: { userIds: Iterable<string>; notice: NoticeInput }[], exclude: string[] = []) {
  const seen = new Set(exclude);
  let total = 0;
  for (const t of tiers) {
    const fresh = [...new Set(t.userIds)].filter((id) => !seen.has(id));
    fresh.forEach((id) => seen.add(id));
    total += await notify(tx, fresh, t.notice);
  }
  return total;
}

export async function usersWithRole(tx: Tx, roles: string[]) {
  return (await tx.user.findMany({ where: { role: { in: roles } }, select: { id: true } })).map((u) => u.id);
}

export async function followersOf(tx: Tx, billId: string) {
  return (await tx.follow.findMany({ where: { billId }, select: { userId: true } })).map((f) => f.userId);
}

export async function latestNotifications(userId: string, take = 8) {
  const [items, unread] = await Promise.all([
    db.notification.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take }),
    db.notification.count({ where: { userId, readAt: null } }),
  ]);
  return { items, unread };
}

export async function markAllRead(userId: string) {
  await db.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
}

export async function markRead(userId: string, id: string) {
  await db.notification.updateMany({ where: { id, userId }, data: { readAt: new Date() } });
}

export async function toggleFollow(user: User, billSlug: string) {
  const bill = await db.bill.findUnique({ where: { slug: billSlug } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  const key = { userId_billId: { userId: user.id, billId: bill.id } };
  if (await db.follow.findUnique({ where: key })) {
    await db.follow.delete({ where: key });
    return { following: false };
  }
  await db.follow.create({ data: { userId: user.id, billId: bill.id } });
  await audit(user.id, "bill.follow", `bill:${bill.slug}`);
  return { following: true };
}

export async function followBill(tx: Tx, userId: string, billId: string) {
  await tx.follow.upsert({ where: { userId_billId: { userId, billId } }, create: { userId, billId }, update: {} });
}

/**
 * Reminds followers when a bill's public input window closes within `days`.
 * Idempotent: each follower gets at most one reminder per bill. Run it from a daily job:
 * `npm run jobs:reminders`.
 */
export async function sendClosingReminders(now = new Date(), days = 3) {
  const soon = new Date(now.getTime() + days * 86_400_000);
  const bills = await db.bill.findMany({ where: { track: "gazetted", stage: "public_input", inputClosesAt: { gt: now, lte: soon } } });
  let sent = 0;
  for (const b of bills) {
    const link = `/bills/${b.slug}`;
    const already = new Set((await db.notification.findMany({ where: { type: "input_closing", link }, select: { userId: true } })).map((n) => n.userId));
    const due = (await followersOf(db, b.id)).filter((id) => !already.has(id));
    const left = Math.max(1, Math.ceil((b.inputClosesAt!.getTime() - now.getTime()) / 86_400_000));
    sent += await notify(db, due, {
      type: "input_closing", link,
      title: `Public input closes in ${left} day${left === 1 ? "" : "s"}`,
      body: `${b.title}: add or support proposals before the window closes.`,
    });
    // SMS subscribers, once per bill each (closingReminderAt marks who has had it).
    const subs = await db.smsSubscription.findMany({ where: { billId: b.id, closingReminderAt: null }, include: { contact: true } });
    for (const s of subs) {
      await db.$transaction(async (tx) => {
        const claimed = await tx.smsSubscription.updateMany({ where: { contactId: s.contactId, billId: b.id, closingReminderAt: null }, data: { closingReminderAt: now } });
        if (claimed.count !== 1) return;
        await enqueueSms(tx, { hash: s.contact.phoneHash, enc: s.contact.phoneEnc },
          `Ghazette: votes on ${b.title.length > 60 ? `${b.title.slice(0, 57)}...` : b.title} close in ${left} day${left === 1 ? "" : "s"}. Dial ${process.env.USSD_CODE?.trim() || "our USSD code"} or see ${siteLink(link)}. Reply STOP to end alerts.`, "alert");
      });
    }
  }
  return sent;
}

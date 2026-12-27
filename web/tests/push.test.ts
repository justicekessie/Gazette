import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { reset, user } from "./fixtures";

/**
 * Device notices. Built on the same categories as email, queued inside the transaction that caused
 * them, and sent afterwards, so a notice is never sent for a change that rolled back.
 */

const sent: { endpoint: string; payload: string }[] = [];
const send = vi.hoisted(() => vi.fn());
vi.mock("web-push", () => ({ default: { setVapidDetails: vi.fn(), sendNotification: send } }));

const KEYS = ["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"] as const;
const saved: Record<string, string | undefined> = {};

beforeEach(async () => {
  await reset();
  sent.length = 0;
  send.mockReset();
  send.mockImplementation(async (sub: { endpoint: string }, payload: string) => { sent.push({ endpoint: sub.endpoint, payload }); });
  for (const k of KEYS) saved[k] = process.env[k];
  process.env.VAPID_PUBLIC_KEY = "BO7Fuyq5exmrXkBgoXKmfxs3u2UqfK59Acf7KKGQ0R5ZPk-vvqfKeynzKx9GWZUnhs_J0mvhG-uRR23ArIlJix8";
  process.env.VAPID_PRIVATE_KEY = "0cUdIkP9YuExj1EFOXIEFL-XEHeSohZzTvfa5GSEiYc";
  process.env.VAPID_SUBJECT = "mailto:test@example.test";
});
afterEach(() => { for (const k of KEYS) saved[k] === undefined ? delete process.env[k] : (process.env[k] = saved[k]!); });

const sub = async (userId: string, endpoint: string, categories?: string) =>
  db.pushSubscription.create({ data: { userId, endpoint, p256dh: "p", auth: "a", ...(categories ? { categories } : {}) } });

const notice = { type: "bill_updated", title: "Coastal Protection Bill moved", body: "Now at committee stage.", link: "/bills/coastal-protection" };

describe("device notices", () => {
  it("queues one notice per browser the reader allowed", async () => {
    const { queuePush } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/a");
    await sub(u.id, "https://push.example.test/b");
    expect(await queuePush(db, [u.id], notice)).toBe(2);
    expect(await db.pushOutbox.count()).toBe(2);
  });

  it("sends only what the reader asked to hear about, by the same categories as email", async () => {
    const { queuePush } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/bills-only", "bills");
    // bill_updated is in "bills"; a reply is not, so it must not be queued for this browser.
    expect(await queuePush(db, [u.id], notice)).toBe(1);
    expect(await queuePush(db, [u.id], { ...notice, type: "reply" })).toBe(0);
  });

  it("sends nothing at all when no key pair is set", async () => {
    delete process.env.VAPID_PRIVATE_KEY;
    const { queuePush, pushConfigured } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/a");
    expect(pushConfigured()).toBe(false);
    expect(await queuePush(db, [u.id], notice)).toBe(0);
  });

  it("carries the headline and the link, and nothing else", async () => {
    const { queuePush, drainPush } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/a");
    await queuePush(db, [u.id], notice);
    await drainPush();
    expect(sent).toHaveLength(1);
    const body = JSON.parse(sent[0].payload);
    expect(body).toEqual({ title: notice.title, body: notice.body, link: notice.link, tag: "bill_updated" });
    // No identifiers of the person travel to the push service.
    expect(sent[0].payload).not.toContain(u.id);
  });

  it("keeps a long body short enough for a notification shade", async () => {
    const { queuePush } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/a");
    await queuePush(db, [u.id], { ...notice, body: "x".repeat(500) });
    const row = await db.pushOutbox.findFirstOrThrow();
    expect(JSON.parse(row.payload).body.length).toBe(160);
  });

  it("forgets a browser the push service says is gone, instead of retrying it forever", async () => {
    const { queuePush, drainPush } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/gone");
    await queuePush(db, [u.id], notice);
    send.mockRejectedValueOnce(Object.assign(new Error("Gone"), { statusCode: 410 }));
    const r = await drainPush();
    expect(r.dropped).toBe(1);
    expect(await db.pushSubscription.count()).toBe(0);
    expect((await db.pushOutbox.findFirstOrThrow()).status).toBe("failed");
  });

  it("retries an ordinary failure, then gives up rather than looping", async () => {
    const { queuePush, drainPush } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/flaky");
    await queuePush(db, [u.id], notice);
    send.mockRejectedValue(Object.assign(new Error("boom"), { statusCode: 500 }));
    for (let i = 0; i < 4; i++) await drainPush();
    const row = await db.pushOutbox.findFirstOrThrow();
    expect(row.attempts).toBe(3);
    expect(row.status).toBe("failed");
    expect(await db.pushSubscription.count()).toBe(1); // the browser is fine; the service was not
  });

  it("stops sending to a browser once the key pair is refused", async () => {
    const { queuePush, drainPush } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/badkey");
    await queuePush(db, [u.id], notice);
    send.mockRejectedValueOnce(Object.assign(new Error("Unauthorized"), { statusCode: 401 }));
    await drainPush();
    expect((await db.pushSubscription.findFirstOrThrow()).failedAt).not.toBeNull();
    // A browser parked this way is skipped next time, so one bad key cannot flood the queue.
    expect(await queuePush(db, [u.id], notice)).toBe(0);
  });

  it("does not send a notice that has gone stale", async () => {
    const { queuePush, drainPush } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/a");
    await queuePush(db, [u.id], { ...notice, type: "input_closing", title: "Input closes tomorrow" });
    await db.pushOutbox.updateMany({ data: { createdAt: new Date(Date.now() - 5 * 86_400_000) } });
    expect((await drainPush()).sent).toBe(0);
    expect(sent).toHaveLength(0);
  });

  it("keeps no record of a delivered notice beyond its retention", async () => {
    const { queuePush, drainPush, purgePushData } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/a");
    await queuePush(db, [u.id], notice);
    await drainPush();
    await db.pushOutbox.updateMany({ data: { createdAt: new Date(Date.now() - 10 * 86_400_000) } });
    expect(await purgePushData()).toBe(1);
    expect(await db.pushOutbox.count()).toBe(0);
  });

  it("forgets the browser when the reader turns notices off", async () => {
    const { removePushSubscription } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/a");
    expect(await removePushSubscription(u.id, "https://push.example.test/a")).toBe(1);
    expect(await db.pushSubscription.count()).toBe(0);
  });

  it("will not let one reader turn off or read another reader's device", async () => {
    const { removePushSubscription, pushSubscriptionFor, setPushCategories } = await import("@/lib/services/push");
    const mine = await user();
    const theirs = await user();
    await sub(theirs.id, "https://push.example.test/theirs");
    expect(await removePushSubscription(mine.id, "https://push.example.test/theirs")).toBe(0);
    expect(await pushSubscriptionFor(mine.id, "https://push.example.test/theirs")).toBeNull();
    await setPushCategories(mine.id, "https://push.example.test/theirs", ["bills"]);
    expect((await db.pushSubscription.findFirstOrThrow()).categories).toContain("replies");
    expect(await db.pushSubscription.count()).toBe(1);
  });

  it("moves a shared device to whoever is signed in on it now", async () => {
    const { savePushSubscription } = await import("@/lib/services/push");
    const first = await user();
    const second = await user();
    const s = { endpoint: "https://push.example.test/shared", keys: { p256dh: "p", auth: "a" } };
    await savePushSubscription(first.id, s);
    await savePushSubscription(second.id, s);
    const rows = await db.pushSubscription.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0].userId).toBe(second.id);
  });

  it("keeps only categories it recognises", async () => {
    const { setPushCategories } = await import("@/lib/services/push");
    const u = await user();
    await sub(u.id, "https://push.example.test/a");
    expect(await setPushCategories(u.id, "https://push.example.test/a", ["bills", "nonsense", "closing"])).toEqual(["bills", "closing"]);
  });
});

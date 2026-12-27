import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { unseal } from "@/lib/crypto";
import { BrevoSender, ConsoleSender, emailSender, parseAddress, ResendSender } from "@/lib/email/sender";
import { digestEmail, escapeHtml, noticeEmail } from "@/lib/email/templates";
import {
  categoryOf, confirmEmail, dispatchEmail, drainEmail, maskEmail, normaliseEmail, purgeEmailData, removeEmailAddress, sendEmailDigests,
  setEmailAddress, unsubscribeByToken, unsubscribeToken, updateEmailPreferences, VERIFY_TTL_MS,
} from "@/lib/services/email";
import { createProposal, createReply } from "@/lib/services/proposals";
import { respondToProposal } from "@/lib/services/merge";
import { recordStage } from "@/lib/services/clerk";
import { sendClosingReminders, toggleFollow } from "@/lib/services/notifications";
import { deleteAccount, exportAccountData } from "@/lib/services/account";
import { bill, reset, user } from "./fixtures";

const ENV = { EMAIL_PROVIDER: process.env.EMAIL_PROVIDER };
beforeEach(async () => { await reset(); process.env.EMAIL_PROVIDER = "console"; });
afterEach(() => { process.env.EMAIL_PROVIDER = ENV.EMAIL_PROVIDER; });

/** Add and confirm an address, the way a person does from /account and their inbox. */
async function subscribe(u: { id: string }, address = `p${Math.random().toString(36).slice(2, 8)}@example.org`) {
  await setEmailAddress(u, address, true);
  const verify = await db.emailOutbox.findFirstOrThrow({ where: { userId: u.id, kind: "verify" } });
  const token = verify.text.match(/token=([\w-]+)/)![1];
  expect((await confirmEmail(token)).ok).toBe(true);
  await db.emailOutbox.deleteMany({ where: { userId: u.id } });
  return address;
}
/** Record first reading (the bill must have been gazetted at least 14 days earlier). */
async function firstReading(clerk: Parameters<typeof recordStage>[0], b: { id: string; slug: string }) {
  await db.bill.update({ where: { id: b.id }, data: { gazettedAt: new Date(Date.now() - 30 * 86_400_000) } });
  await recordStage(clerk, { billSlug: b.slug, stage: "first_reading", occurredAt: new Date().toISOString().slice(0, 10) });
}
const outbox = (userId: string, kind?: string) => db.emailOutbox.findMany({ where: { userId, ...(kind ? { kind } : {}) }, orderBy: { createdAt: "asc" } });

describe("providers", () => {
  it("is off without a provider and its credentials", () => {
    expect(emailSender({ NODE_ENV: "production" })).toBeNull();
    expect(emailSender({ NODE_ENV: "production", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_x" })).toBeNull(); // no EMAIL_FROM
    expect(emailSender({ NODE_ENV: "production", EMAIL_PROVIDER: "resend", EMAIL_FROM: "Ghazette <a@b.org>" })).toBeNull();
    expect(emailSender({ NODE_ENV: "production", EMAIL_PROVIDER: "console" })).toBeNull();
    expect(emailSender({ NODE_ENV: "production", EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_x", EMAIL_FROM: "a@b.org" })).toBeInstanceOf(ResendSender);
    expect(emailSender({ NODE_ENV: "production", EMAIL_PROVIDER: "brevo", BREVO_API_KEY: "x", EMAIL_FROM: "a@b.org" })).toBeInstanceOf(BrevoSender);
  });

  it("parses sender addresses", () => {
    expect(parseAddress("Ghazette <alerts@gazette.gh>")).toEqual({ name: "Ghazette", email: "alerts@gazette.gh" });
    expect(parseAddress("alerts@gazette.gh")).toEqual({ email: "alerts@gazette.gh" });
  });

  it("refuses to collect addresses while email is off", async () => {
    delete process.env.EMAIL_PROVIDER;
    const u = await user();
    await expect(setEmailAddress(u, "a@example.org", true)).rejects.toThrow(/not switched on/);
  });
});

describe("addresses", () => {
  it("validates, masks and needs consent", async () => {
    expect(normaliseEmail(" Ama.Owusu@Gmail.COM ")).toBe("Ama.Owusu@gmail.com");
    expect(normaliseEmail("not an email")).toBeNull();
    expect(normaliseEmail("a@b")).toBeNull();
    expect(maskEmail("kofi@gmail.com")).toBe("k•••i@gmail.com");
    const u = await user();
    await expect(setEmailAddress(u, "a@example.org", false)).rejects.toThrow(/privacy notice/);
  });

  it("sends only a confirmation link until it is confirmed, and stores the address encrypted", async () => {
    const u = await user(), b = await bill();
    await setEmailAddress(u, "ama@example.org", true);
    const s = await db.emailSettings.findUniqueOrThrow({ where: { userId: u.id } });
    expect(s.emailEnc).not.toContain("ama@");
    expect(unseal(s.emailEnc)).toBe("ama@example.org");
    expect(s.verifiedAt).toBeNull();
    await toggleFollow(u, b.slug);
    const clerk = await user("clerk");
    await firstReading(clerk, b);
    expect((await outbox(u.id)).map((e) => e.kind)).toEqual(["verify"]);
    // Asking again within two minutes is refused.
    await expect(setEmailAddress(u, "ama@example.org", true)).rejects.toThrow(/wait/);
    // Audit log says only that an address was added.
    const ev = await db.auditEvent.findFirstOrThrow({ where: { action: "account.email.add" } });
    expect(ev.data).not.toContain("ama");
  });

  it("rejects expired and reused confirmation links", async () => {
    const u = await user();
    await setEmailAddress(u, "ama@example.org", true);
    const token = (await outbox(u.id, "verify"))[0].text.match(/token=([\w-]+)/)![1];
    expect(await confirmEmail(token, new Date(Date.now() + VERIFY_TTL_MS + 1000))).toEqual({ ok: false, reason: "expired" });
    expect((await confirmEmail(token)).ok).toBe(true);
    expect(await confirmEmail(token)).toEqual({ ok: false, reason: "invalid" });
  });
});

describe("notification emails", () => {
  it("maps notification types to categories", () => {
    expect(categoryOf("bill_updated")).toBe("bills");
    expect(categoryOf("reply")).toBe("replies");
    expect(categoryOf("proposal_decided")).toBe("decisions");
    expect(categoryOf("input_closing")).toBe("closing");
    expect(categoryOf("appointment")).toBe("work");
  });

  it("emails stage changes, replies, decisions and closing reminders at once", async () => {
    const b = await bill({ open: true });
    await db.bill.update({ where: { id: b.id }, data: { inputClosesAt: new Date(Date.now() + 2 * 86_400_000) } });
    const author = await user(), replier = await user(), clerk = await user("clerk");
    await subscribe(author);
    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s3", type: "keep", reason: "Thirty days is reasonable." }, { useAI: false });
    await createReply(replier, { proposalId: p.id, text: "I agree, thirty days gives institutions enough time." }, { useAI: false });
    await sendClosingReminders();
    await respondToProposal(clerk, p.id, "not_adopted", "Outside the scope of this Bill.");
    await firstReading(clerk, b);
    const subjects = (await outbox(author.id, "notice")).map((e) => e.subject);
    expect(subjects).toEqual([
      "New reply to your proposal",
      expect.stringMatching(/^Public input closes in 2 days/),
      "Decision on your proposal: not adopted",
      expect.stringMatching(/First Reading/i),
    ]);
    // Someone without an address gets nothing by email.
    expect(await db.emailOutbox.count({ where: { userId: replier.id } })).toBe(0);
  });

  it("respects the categories a person turned off", async () => {
    const b = await bill();
    const u = await user(), clerk = await user("clerk");
    await subscribe(u);
    await updateEmailPreferences(u.id, { frequency: "instant", categories: ["replies"] });
    await toggleFollow(u, b.slug);
    await firstReading(clerk, b);
    expect(await db.notification.count({ where: { userId: u.id } })).toBe(1);
    expect(await db.emailOutbox.count({ where: { userId: u.id } })).toBe(0);
  });

  it("sends a daily digest once, with only new notifications", async () => {
    const b = await bill();
    const u = await user(), clerk = await user("clerk");
    await subscribe(u);
    await updateEmailPreferences(u.id, { frequency: "daily", categories: ["bills", "replies", "decisions", "closing", "work"] });
    await toggleFollow(u, b.slug);
    await firstReading(clerk, b);
    expect(await db.emailOutbox.count({ where: { userId: u.id } })).toBe(0); // not sent at once
    const tomorrow = new Date(Date.now() + 86_400_000);
    expect(await sendEmailDigests(new Date(Date.now() + 3600_000))).toBe(0); // too soon
    expect(await sendEmailDigests(tomorrow)).toBe(1);
    expect(await sendEmailDigests(tomorrow)).toBe(0); // rerun sends nothing
    const [d] = await outbox(u.id, "digest");
    expect(d.subject).toBe("Ghazette daily digest: 1 update");
    expect(d.text).toMatch(/First Reading/i);
    // Next day, nothing new: no email.
    expect(await sendEmailDigests(new Date(tomorrow.getTime() + 86_400_000))).toBe(0);
  });

  it("sends with unsubscribe headers, and one click deletes the address", async () => {
    const b = await bill();
    const u = await user(), clerk = await user("clerk");
    const address = await subscribe(u);
    await toggleFollow(u, b.slug);
    await firstReading(clerk, b);
    const sender = new ConsoleSender();
    expect(await dispatchEmail(sender)).toEqual({ sent: 1, failed: 0, more: false });
    expect(await dispatchEmail(sender)).toEqual({ sent: 0, failed: 0, more: false });
    const msg = sender.sent[0];
    expect(msg.to).toBe(address);
    expect(msg.headers?.["List-Unsubscribe-Post"]).toBe("List-Unsubscribe=One-Click");
    const link = msg.headers!["List-Unsubscribe"].slice(1, -1);
    const q = new URL(link).searchParams;
    expect(msg.text).toContain("/email/unsubscribe?");
    expect(await unsubscribeByToken(u.id, "wrong")).toBe(false);
    expect(await unsubscribeByToken(q.get("u")!, q.get("t")!)).toBe(true);
    expect(await db.emailSettings.count({ where: { userId: u.id } })).toBe(0);
    expect(await db.emailOutbox.count({ where: { userId: u.id } })).toBe(0);
    expect(await unsubscribeByToken(q.get("u")!, q.get("t")!)).toBe(false);
  });

  it("retries failures, then gives up", async () => {
    const u = await user(), b = await bill(), clerk = await user("clerk");
    await subscribe(u);
    await toggleFollow(u, b.slug);
    await firstReading(clerk, b);
    const failing = { name: "failing", send: async () => ({ ok: false, error: "503 down", retry: true }) };
    for (let i = 0; i < 4; i++) await dispatchEmail(failing, 100, { intervalMs: 0 });
    const [row] = await outbox(u.id);
    expect(row.status).toBe("failed");
    expect(row.attempts).toBe(4);
  });
});

describe("edge cases", () => {
  it("drains more than one batch in a cron run", async () => {
    const u = await user();
    await subscribe(u);
    const s = await db.emailSettings.findUniqueOrThrow({ where: { userId: u.id } });
    await db.emailOutbox.createMany({ data: Array.from({ length: 7 }, (_, i) => ({ userId: u.id, toEnc: s.emailEnc, kind: "digest", subject: `d${i}`, text: "t", html: "h" })) });
    const sender = new ConsoleSender();
    expect(await drainEmail(sender, 10_000, { batch: 3 })).toMatchObject({ sent: 7, more: false });
    expect(sender.sent).toHaveLength(7);
  });

  it("a confirmation link for a replaced address does not confirm the new one", async () => {
    const u = await user();
    await setEmailAddress(u, "old@example.org", true);
    const oldToken = (await outbox(u.id, "verify"))[0].text.match(/token=([\w-]+)/)![1];
    await db.emailSettings.update({ where: { userId: u.id }, data: { verifySentAt: new Date(Date.now() - 5 * 60_000) } });
    await setEmailAddress(u, "new@example.org", true);
    expect(await confirmEmail(oldToken)).toEqual({ ok: false, reason: "invalid" });
    expect((await db.emailSettings.findUniqueOrThrow({ where: { userId: u.id } })).verifiedAt).toBeNull();
  });

  it("changing the address restarts the 7-day clean-up clock", async () => {
    const u = await user();
    await subscribe(u, "old@example.org");
    await db.emailSettings.update({ where: { userId: u.id }, data: { createdAt: new Date(Date.now() - 30 * 86_400_000), verifySentAt: new Date(Date.now() - 30 * 86_400_000) } });
    await setEmailAddress(u, "new@example.org", true);
    expect((await purgeEmailData()).unconfirmedAddresses).toBe(0);
    expect(await db.emailSettings.count({ where: { userId: u.id } })).toBe(1);
  });
});

describe("data protection", () => {
  it("exports the address, and deletes it with the account", async () => {
    const u = await user();
    const address = await subscribe(u);
    const data = await exportAccountData(u.id);
    expect(data.emailNotifications?.address).toBe(address);
    await deleteAccount(u, "DELETE");
    expect(await db.emailSettings.count({ where: { userId: u.id } })).toBe(0);
  });

  it("removes the address on request and purges unconfirmed ones after a week", async () => {
    const a = await user(), b = await user();
    await subscribe(a);
    await removeEmailAddress(a.id);
    expect(await db.emailSettings.count({ where: { userId: a.id } })).toBe(0);
    await setEmailAddress(b, "b@example.org", true);
    expect((await purgeEmailData(new Date(Date.now() + 8 * 86_400_000))).unconfirmedAddresses).toBe(1);
    expect(await db.emailSettings.count({ where: { userId: b.id } })).toBe(0);
  });

  it("signs unsubscribe links per address", () => {
    expect(unsubscribeToken("u1", "h1")).not.toBe(unsubscribeToken("u1", "h2"));
  });
});

describe("templates", () => {
  const links = { manage: "https://x/account#email", unsubscribe: "https://x/email/unsubscribe?u=1&t=2", privacy: "https://x/privacy" };
  it("escapes user text in HTML", () => {
    const e = noticeEmail({ title: "New reply", body: `<script>alert("x")</script>`, url: "https://x/bills/a" }, links);
    expect(e.html).not.toContain("<script>");
    expect(e.html).toContain(escapeHtml(`<script>alert("x")</script>`));
    expect(e.text).toContain("Unsubscribe: https://x/email/unsubscribe");
  });
  it("caps digests and says how many more", () => {
    const e = digestEmail([{ title: "A", body: "b", url: "https://x/a", when: new Date() }], "weekly", 3, links);
    expect(e.subject).toBe("Ghazette weekly digest: 4 updates");
    expect(e.text).toContain("and 3 more");
  });
});

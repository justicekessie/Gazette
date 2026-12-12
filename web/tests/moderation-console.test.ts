import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createProposal } from "@/lib/services/proposals";
import {
  bulkModerate, claimProposal, escalateProposal, moderateProposal, moderationTeam, reportProposal,
  resubmitProposal, transparencyReport, appealRemoval, decideAppeal, monthStart,
} from "@/lib/services/moderation";
import { moderationQueue } from "@/lib/queries";
import { ageLevel, duplicateClusters, priorityScore, reportBurst } from "@/lib/moderation-priority";
import { bill, reset, user } from "./fixtures";

beforeEach(reset);
const noAI = { useAI: false };
const H = 3_600_000;

describe("queue ordering helpers", () => {
  const now = new Date("2026-12-12T12:00:00Z");
  it("scores severity, reporters, age and a closing window", () => {
    const base = { createdAt: now, categories: ["off_topic"], reporters: 0, inputClosesAt: null, escalated: false };
    expect(priorityScore(base, now)).toBe(10);
    expect(priorityScore({ ...base, categories: ["abuse", "spam"] }, now)).toBe(40);
    expect(priorityScore({ ...base, reporters: 9 }, now)).toBe(60); // reports capped at 50
    expect(priorityScore({ ...base, createdAt: new Date(now.getTime() - 100 * H) }, now)).toBe(58); // age capped at 48
    expect(priorityScore({ ...base, inputClosesAt: new Date(now.getTime() + 24 * H) }, now)).toBe(40);
    expect(priorityScore({ ...base, inputClosesAt: new Date(now.getTime() + 72 * H) }, now)).toBe(10);
    expect(priorityScore({ ...base, escalated: true }, now)).toBe(110);
  });
  it("marks age and report bursts", () => {
    expect(ageLevel(new Date(now.getTime() - 2 * H), now)).toBe("ok");
    expect(ageLevel(new Date(now.getTime() - 13 * H), now)).toBe("amber");
    expect(ageLevel(new Date(now.getTime() - 25 * H), now)).toBe("red");
    const t = (m: number) => new Date(now.getTime() + m * 60_000);
    expect(reportBurst([t(0), t(20), t(55)])).toBe(true);
    expect(reportBurst([t(0), t(40), t(90)])).toBe(false);
    expect(reportBurst([t(0), t(5)])).toBe(false);
  });
  it("clusters near-identical items on the same clause only", () => {
    const text = "Remove the access fees because students cannot afford public data";
    const c = duplicateClusters([
      { id: "a", clauseId: "c1", text }, { id: "b", clauseId: "c1", text: text + "!" },
      { id: "c", clauseId: "c2", text }, { id: "d", clauseId: "c1", text: "Something completely different about penalties" },
    ]);
    expect(c.get("a")).toBeDefined();
    expect(c.get("a")).toBe(c.get("b"));
    expect(c.has("c")).toBe(false);
    expect(c.has("d")).toBe(false);
  });
});

async function setup() {
  const b = await bill();
  const author = await user();
  const mod1 = await user("moderator", { fullName: "Ama Moderator" });
  const mod2 = await user("moderator", { fullName: "Kojo Moderator" });
  const admin = await user("admin");
  const held = () => createProposal(author, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "Call my office on 0241234567 to discuss the fees." }, noAI);
  return { b, author, mod1, mod2, admin, held };
}

describe("moderation console", () => {
  it("lets one moderator claim an item and blocks others until it lapses", async () => {
    const { mod1, mod2, held } = await setup();
    const p = await held();
    await claimProposal(mod1, p.id);
    await expect(claimProposal(mod2, p.id)).rejects.toThrow(/Ama Moderator is reviewing/);
    await expect(moderateProposal(mod2, p.id, "publish")).rejects.toThrow(/reviewing/);
    await db.proposal.update({ where: { id: p.id }, data: { claimedAt: new Date(Date.now() - 16 * 60_000) } });
    await claimProposal(mod2, p.id);
    await moderateProposal(mod2, p.id, "publish");
    const after = await db.proposal.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.claimedById).toBeNull();
    expect(after.moderation).toBe("visible");
  });

  it("returns a proposal to its author, who fixes and resubmits it for review", async () => {
    const { author, mod1, held } = await setup();
    const p = await held();
    await expect(moderateProposal(mod1, p.id, "return", "personal_info", "short")).rejects.toThrow(/reason/);
    await moderateProposal(mod1, p.id, "return", "personal_info", "Please remove the phone number and resubmit.");
    expect((await db.proposal.findUniqueOrThrow({ where: { id: p.id } })).moderation).toBe("returned");
    expect((await db.notification.findFirstOrThrow({ where: { userId: author.id, type: "moderation" } })).title).toMatch(/fix/);
    await expect(moderateProposal(mod1, p.id, "publish")).rejects.toThrow(/with its author/);
    await expect(resubmitProposal(await user(), p.id, { reason: "Not mine to resubmit at all." }, noAI)).rejects.toThrow(/not found/);
    await expect(resubmitProposal(author, p.id, { reason: "Call my office on 0241234567 to discuss the fees." }, noAI)).rejects.toThrow(/Change/);
    await resubmitProposal(author, p.id, { reason: "The fees shut out students who need public data." }, noAI);
    const after = await db.proposal.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.moderation).toBe("held");
    expect(after.resubmissions).toBe(1);
    expect(JSON.parse(after.screenFlags)).toEqual([]);
    await expect(resubmitProposal(author, p.id, { reason: "Another try at the wording here." }, noAI)).rejects.toThrow(/sent back/);
  });

  it("sends escalated items to admins, who alone decide them", async () => {
    const { admin, mod1, mod2, held } = await setup();
    const p = await held();
    await expect(escalateProposal(mod1, p.id, "hm")).rejects.toThrow(/admin/);
    await escalateProposal(mod1, p.id, "Names a sitting MP; possible defamation.");
    expect(await db.notification.count({ where: { userId: admin.id, title: { contains: "needs an admin" } } })).toBe(1);
    await expect(moderateProposal(mod2, p.id, "publish")).rejects.toThrow(/escalated/);
    await expect(escalateProposal(mod2, p.id, "Escalating again for good measure.")).rejects.toThrow(/escalated/);
    await moderateProposal(admin, p.id, "remove", "personal_info", "Contains a private phone number.");
    const after = await db.proposal.findUniqueOrThrow({ where: { id: p.id } });
    expect(after.moderation).toBe("removed");
    expect(after.escalatedAt).toBeNull();
  });

  it("decides many items at once and reports the ones it could not", async () => {
    const { author, mod1, held } = await setup();
    const a = await held(), b = await held();
    // Moderators cannot propose as officials, so stand in a proposal written by an earlier, personal account.
    const own = await db.proposal.update({ where: { id: (await held()).id }, data: { authorId: mod1.id } });
    const out = await bulkModerate(mod1, [a.id, b.id, own.id, a.id], "remove", "spam", "Repeated text posted many times.");
    expect(out.done.sort()).toEqual([a.id, b.id].sort());
    expect(out.failed).toEqual([{ id: own.id, error: "You cannot moderate your own proposal." }]);
    expect(await db.notification.count({ where: { userId: author.id, title: { contains: "removed" } } })).toBe(2);
    await expect(bulkModerate(mod1, [], "publish")).rejects.toThrow(/Select/);
  });

  it("orders the queue by priority and shows author history and clusters", async () => {
    const { b, author, mod1, held } = await setup();
    const quiet = await createProposal(author, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "Fees exclude students from public data." }, noAI);
    const h1 = await held(); await held();
    const r = [await user(), await user(), await user()];
    for (const x of r) await reportProposal(x, quiet.id, "abuse");
    const q = await moderationQueue(mod1);
    expect(q.pending[0].id).toBe(quiet.id);
    expect(q.pending[0].burst).toBe(true);
    const held1 = q.pending.find((p) => p.id === h1.id)!;
    expect(held1.clusterSize).toBe(2);
    expect(held1.history).toMatchObject({ visible: 1, held: 2 });
  });

  it("builds team figures and a public monthly report that names no one", async () => {
    const { author, mod1, mod2, held } = await setup();
    const a = await held(), b = await held();
    await moderateProposal(mod1, a.id, "remove", "personal_info", "Contains a private phone number.");
    await moderateProposal(mod1, b.id, "return", "personal_info", "Please remove the phone number.");
    await appealRemoval(author, a.id, "The number is my public office line, not private.");
    const appeal = await db.appeal.findFirstOrThrow();
    await decideAppeal(mod2, appeal.id, "overturned", "Office lines of public bodies are fine.");
    const team = await moderationTeam();
    const ama = team.find((t) => t.name === "Ama Moderator")!;
    expect(ama).toMatchObject({ removed: 1, returned: 1, decisions: 2, appealed: 1, overturned: 1 });
    const rep = await transparencyReport();
    expect(rep).toMatchObject({ submitted: 2, held: 2, removed: 1, returned: 1, appealsFiled: 1, overturned: 1, upheld: 0 });
    expect(rep.removedByCategory).toEqual({ personal_info: 1 });
    expect(rep.medianHoursToDecision).not.toBeNull();
    expect(JSON.stringify(rep)).not.toMatch(/Ama|Kojo/);
    expect(monthStart("2026-02").toISOString()).toBe("2026-02-01T00:00:00.000Z");
    expect(monthStart("nonsense").getUTCDate()).toBe(1);
  });
});

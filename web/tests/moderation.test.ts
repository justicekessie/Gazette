import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ruleScreen } from "@/lib/ai/screening";
import { createProposal, toggleSupport } from "@/lib/services/proposals";
import { appealRemoval, decideAppeal, moderateProposal, moderationStats, reportProposal } from "@/lib/services/moderation";
import { bill, reset, user } from "./fixtures";

beforeEach(reset);
const noAI = { useAI: false };

describe("rule screening", () => {
  it("flags personal information, links, abuse and shouting", () => {
    const cats = (t: string) => ruleScreen(t).map((f) => f.category);
    expect(cats("Call me on 024 123 4567 about this")).toContain("personal_info");
    expect(cats("Email kofi@example.com")).toContain("personal_info");
    expect(cats("See www.example.com for cheap loans")).toContain("spam");
    expect(cats("The minister is an idiot")).toContain("abuse");
    expect(cats("THIS CLAUSE IS COMPLETELY UNACCEPTABLE AND MUST GO NOW")).toContain("spam");
  });
  it("lets strong but legitimate criticism through", () => {
    expect(ruleScreen("This clause is a terrible idea and the Ministry has failed citizens for years. Delete it.")).toEqual([]);
  });
});

async function setup() {
  const b = await bill();
  const author = await user();
  const mod1 = await user("moderator");
  const mod2 = await user("moderator");
  return { b, author, mod1, mod2 };
}

describe("moderation", () => {
  it("holds flagged proposals for review instead of publishing them", async () => {
    const { b, author } = await setup();
    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "Call my office on 0241234567 to discuss the fees." }, noAI);
    expect(p.moderation).toBe("held");
    expect(JSON.parse(p.screenFlags)[0].category).toBe("personal_info");
    await expect(toggleSupport(await user(), p.id)).rejects.toThrow(/not found/);
  });

  it("publishes held proposals and tells the author", async () => {
    const { b, author, mod1 } = await setup();
    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "See www.example.org for the full analysis of fees." }, noAI);
    await moderateProposal(mod1, p.id, "publish");
    expect((await db.proposal.findUniqueOrThrow({ where: { id: p.id } })).moderation).toBe("visible");
    expect((await db.notification.findFirstOrThrow({ where: { userId: author.id, type: "moderation" } })).title).toMatch(/now public/);
  });

  it("keeps reported proposals visible until a moderator decides", async () => {
    const { b, author, mod1 } = await setup();
    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "Fees exclude students from public data." }, noAI);
    const r1 = await user(), r2 = await user();
    await reportProposal(r1, p.id, "off_topic");
    await reportProposal(r2, p.id, "spam", "Looks copied");
    await expect(reportProposal(r1, p.id, "spam")).rejects.toThrow(/already reported/);
    await expect(reportProposal(author, p.id, "spam")).rejects.toThrow(/own proposal/);
    expect((await db.proposal.findUniqueOrThrow({ where: { id: p.id } })).moderation).toBe("visible");
    await moderateProposal(mod1, p.id, "publish");
    expect(await db.report.count({ where: { proposalId: p.id, resolvedAt: null } })).toBe(0);
  });

  it("requires a reason to remove, and only moderators can moderate", async () => {
    const { b, author, mod1 } = await setup();
    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "Fees exclude students from public data." }, noAI);
    await expect(moderateProposal(await user(), p.id, "remove", "spam", "A long enough reason.")).rejects.toThrow(/moderators/);
    await expect(moderateProposal(mod1, p.id, "remove", "spam", "short")).rejects.toThrow(/reason/);
    await expect(moderateProposal(mod1, p.id, "remove", "rude", "A long enough reason.")).rejects.toThrow(/Choose a reason/);
  });

  it("runs the appeal process with a second moderator", async () => {
    const { b, author, mod1, mod2 } = await setup();
    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "Fees exclude students from public data." }, noAI);
    await moderateProposal(mod1, p.id, "remove", "off_topic", "This is not about the fees clause.");
    await expect(appealRemoval(await user(), p.id, "This is my appeal text.")).rejects.toThrow(/not found/);
    await appealRemoval(author, p.id, "It is directly about charging fees for data.");
    await expect(appealRemoval(author, p.id, "Second appeal attempt here.")).rejects.toThrow(/already appealed/);
    expect(await db.notification.count({ where: { userId: mod2.id, type: "appeal_opened" } })).toBe(1);
    expect(await db.notification.count({ where: { userId: mod1.id, type: "appeal_opened" } })).toBe(0);

    const appeal = await db.appeal.findFirstOrThrow();
    await expect(decideAppeal(mod1, appeal.id, "overturned", "I changed my mind on this.")).rejects.toThrow(/different moderator/);
    await decideAppeal(mod2, appeal.id, "overturned", "The proposal is on topic; restored.");
    expect((await db.proposal.findUniqueOrThrow({ where: { id: p.id } })).moderation).toBe("visible");
    await expect(decideAppeal(mod2, appeal.id, "upheld", "Trying to decide twice.")).rejects.toThrow(/already been decided/);
    expect(await moderationStats(b.id)).toEqual({ held: 0, removed: 0, restored: 1 });
  });
});

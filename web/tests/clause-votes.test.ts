import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { REPLY_MAX_DEPTH } from "@/lib/domain";
import { billVoteResults, castClauseVote, clauseVoteReasons, clearClauseVote, setClauseVoteReview, suppressRegions, voteActivityAlerts, voteSignals, type RegionRow } from "@/lib/services/clause-votes";
import { deleteAccount, exportAccountData, setRegion } from "@/lib/services/account";
import { createProposal, createReply, toggleSupport } from "@/lib/services/proposals";
import { openChangeRequest, runChecks } from "@/lib/services/drafting";
import { moderateProposal } from "@/lib/services/moderation";
import { publicRecord } from "@/lib/services/audit";
import { billView } from "@/lib/queries";
import { bill, reset, user } from "./fixtures";

beforeEach(reset);
const noAI = { useAI: false };

async function voters(n: number, region: string) {
  return Promise.all(Array.from({ length: n }, () => user("citizen", { region })));
}

describe("casting votes", () => {
  it("keeps one vote per person per clause, which can be changed and withdrawn", async () => {
    const b = await bill();
    const u = await user();
    expect(await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "support" })).toEqual({ stance: "support", changed: true });
    expect((await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "support" })).changed).toBe(false);
    await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "oppose", reason: "  Ninety days   is too long. " });
    const rows = await db.clauseVote.findMany({ where: { userId: u.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ stance: "oppose", reason: "Ninety days is too long.", channel: "web" });
    expect((await clearClauseVote(u, { billSlug: b.slug, clauseKey: "s1" })).removed).toBe(true);
    expect(await db.clauseVote.count()).toBe(0);
  });

  it("records the channel, for USSD and SMS", async () => {
    const b = await bill();
    const u = await user();
    await castClauseVote(u, { billSlug: b.slug, clauseKey: "s2", stance: "unsure", channel: "ussd" });
    expect((await db.clauseVote.findFirstOrThrow()).channel).toBe("ussd");
    await expect(castClauseVote(u, { billSlug: b.slug, clauseKey: "s2", stance: "unsure", channel: "fax" })).rejects.toThrow(/channel/);
  });

  it("refuses officials, closed bills, unknown stances and long reasons", async () => {
    const open = await bill();
    const closed = await bill({ open: false });
    const u = await user();
    await expect(castClauseVote(await user("clerk"), { billSlug: open.slug, clauseKey: "s1", stance: "support" })).rejects.toThrow(/Officials/);
    await expect(castClauseVote(await user("moderator"), { billSlug: open.slug, clauseKey: "s1", stance: "support" })).rejects.toThrow(/Officials/);
    await expect(castClauseVote(u, { billSlug: closed.slug, clauseKey: "s1", stance: "support" })).rejects.toThrow(/closed/);
    await expect(castClauseVote(u, { billSlug: open.slug, clauseKey: "s1", stance: "like" })).rejects.toThrow(/support, oppose or unsure/);
    await expect(castClauseVote(u, { billSlug: open.slug, clauseKey: "nope", stance: "support" })).rejects.toThrow(/Clause not found/);
    await expect(castClauseVote(u, { billSlug: open.slug, clauseKey: "s1", stance: "oppose", reason: "x".repeat(281) })).rejects.toThrow(/280/);
  });
});

describe("hourly limit", () => {
  it("counts every change, including withdrawing and voting again", async () => {
    const b = await bill();
    const u = await user();
    await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "support" });
    await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "oppose" });
    await clearClauseVote(u, { billSlug: b.slug, clauseKey: "s1" });
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).voteWindowCount).toBe(3);
    await db.user.update({ where: { id: u.id }, data: { voteWindowCount: 120 } });
    await expect(castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "support" })).rejects.toThrow(/take a break/);
    // A new window starts after an hour.
    await db.user.update({ where: { id: u.id }, data: { voteWindowAt: new Date(Date.now() - 61 * 60_000) } });
    await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "support" });
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).voteWindowCount).toBe(1);
  });
});

describe("small-group suppression", () => {
  const row = (region: string, total: number): RegionRow => ({ region, support: total, oppose: 0, unsure: 0, total });

  it("hides regions under the threshold and folds them into a combined group when that is large enough", () => {
    const r = suppressRegions([row("Ashanti", 40), row("Volta", 6), row("Oti", 5), row("Bono", 12)], 10);
    expect(r.regions.map((x) => x.region)).toEqual(["Ashanti", "Bono"]);
    expect(r.other?.total).toBe(11);
    expect(r.hiddenRegions).toBe(2);
  });

  it("also hides the smallest shown region when the hidden ones alone could be worked out by subtraction", () => {
    const r = suppressRegions([row("Ashanti", 40), row("Volta", 3), row("Bono", 12), row("Northern", 25)], 10);
    // Volta (3) alone is under 10, so Bono (12) is hidden with it: 15 combined.
    expect(r.regions.map((x) => x.region)).toEqual(["Ashanti", "Northern"]);
    expect(r.other?.total).toBe(15);
    const shown = r.regions.reduce((s, x) => s + x.total, 0) + (r.other?.total ?? 0);
    expect(shown).toBe(80);
  });

  it("shows nothing but the count when a clause has fewer than 10 voters", async () => {
    const b = await bill();
    for (const u of await voters(9, "Ashanti")) await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "support" });
    const c = (await billVoteResults(b.slug))!.clauses[0];
    expect(c).toMatchObject({ total: 9, suppressed: true, support: null, oppose: null, unsure: null, regions: [], other: null });
  });

  it("publishes the split and region rows once groups are large enough", async () => {
    const b = await bill();
    const ashanti = await voters(12, "Ashanti");
    const volta = await voters(4, "Volta");
    const oti = await voters(7, "Oti");
    for (const [i, u] of ashanti.entries()) await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: i < 9 ? "support" : "oppose" });
    for (const u of [...volta, ...oti]) await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "oppose" });
    const res = (await billVoteResults(b.slug))!;
    const c = res.clauses[0];
    expect(c).toMatchObject({ total: 23, suppressed: false, support: 9, oppose: 14, unsure: 0, hiddenRegions: 2 });
    expect(c.regions).toEqual([{ region: "Ashanti", support: 9, oppose: 3, unsure: 0, total: 12 }]);
    expect(c.other).toEqual({ support: 0, oppose: 11, unsure: 0, total: 11 });
    expect(res.participants).toBe(23);
    expect(res.participation.regions).toEqual([{ region: "Ashanti", total: 12 }]);
    expect(res.participation.other).toBe(11);
  });

  it("leaves out deleted accounts' votes", async () => {
    const b = await bill();
    const people = await voters(10, "Ashanti");
    for (const u of people) await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "support" });
    await deleteAccount(people[0], "DELETE");
    const c = (await billVoteResults(b.slug))!.clauses[0];
    expect(c.total).toBe(9);
    expect(c.suppressed).toBe(true);
  });
});

describe("reasons", () => {
  it("are readable by drafters and leadership, without names, and not by other citizens", async () => {
    const b = await bill();
    const u = await user();
    await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "oppose", reason: "Ninety days is too long." });
    const reasons = await clauseVoteReasons(await user("clerk"), b.slug, "s1");
    expect(reasons).toEqual([expect.objectContaining({ stance: "oppose", reason: "Ninety days is too long." })]);
    expect(Object.keys(reasons[0]).sort()).toEqual(["at", "reason", "stance"]);
    await expect(clauseVoteReasons(await user(), b.slug, "s1")).rejects.toThrow(/drafting/);
    const mp = await user();
    await db.affiliation.create({ data: { userId: mp.id, kind: "mp", detail: "Sample North", verifiedAt: new Date() } });
    expect(await clauseVoteReasons(mp, b.slug, "s1")).toHaveLength(1);
  });

  it("are not sent to the public bill view", async () => {
    const b = await bill();
    const u = await user();
    await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "oppose", reason: "A private reason" });
    const v = await billView(b.slug, null);
    expect(JSON.stringify(v)).not.toContain("A private reason");
    expect(v?.canReadReasons).toBe(false);
    expect((await billView(b.slug, u))?.myVotes.s1).toEqual({ stance: "oppose", reason: "A private reason" });
  });
});

describe("flood detection", () => {
  const now = new Date("2026-12-13T12:00:00Z");
  const ago = (m: number) => new Date(now.getTime() - m * 60_000);
  const old = new Date("2025-01-01T00:00:00Z");

  it("spots a burst and a wave of new accounts", () => {
    const steady = Array.from({ length: 20 }, (_, i) => ({ at: ago(120 + i * 400), stance: i % 2 ? "support" : "oppose", accountCreatedAt: old }));
    const wave = Array.from({ length: 40 }, (_, i) => ({ at: ago(i), stance: "oppose", accountCreatedAt: ago(i + 30) }));
    const kinds = voteSignals([...steady, ...wave], now).map((s) => s.kind);
    expect(kinds).toContain("burst");
    expect(kinds).toContain("new_accounts");
    expect(kinds).toContain("one_sided");
  });

  it("stays quiet for ordinary voting", () => {
    const steady = Array.from({ length: 200 }, (_, i) => ({ at: ago(i * 45), stance: ["support", "oppose", "unsure"][i % 3], accountCreatedAt: old }));
    expect(voteSignals(steady, now)).toEqual([]);
  });

  it("lets a moderator mark results as under review, on the public record", async () => {
    const b = await bill();
    const mod = await user("moderator");
    for (const u of await voters(35, "Greater Accra")) await castClauseVote(u, { billSlug: b.slug, clauseKey: "s2", stance: "oppose" });
    const alerts = await voteActivityAlerts();
    expect(alerts[0]).toMatchObject({ billSlug: b.slug, clauseKey: "s2" });
    expect(alerts[0].signals.map((s) => s.kind)).toEqual(expect.arrayContaining(["burst", "new_accounts"]));
    await expect(setClauseVoteReview(await user(), { billSlug: b.slug, clauseKey: "s2", flag: true, note: "Burst of new accounts" })).rejects.toThrow(/moderators/);
    await setClauseVoteReview(mod, { billSlug: b.slug, clauseKey: "s2", flag: true, note: "Burst of new accounts" });
    expect((await billVoteResults(b.slug))!.clauses[1].flagged).toEqual({ at: expect.any(String) });
    expect(JSON.stringify(await billView(b.slug, null))).not.toContain("Burst of new accounts");
    expect((await voteActivityAlerts()).find((x) => x.clauseKey === "s2")?.flagged?.note).toBe("Burst of new accounts");
    const rec = await publicRecord({ billSlug: b.slug });
    expect(rec.map((r) => r.action)).toContain("votes.review");
    await setClauseVoteReview(mod, { billSlug: b.slug, clauseKey: "s2", flag: false });
    expect((await billVoteResults(b.slug))!.clauses[1].flagged).toBeNull();
  });

  it("does not write individual votes to the permanent audit log", async () => {
    const b = await bill();
    const u = await user();
    await castClauseVote(u, { billSlug: b.slug, clauseKey: "s1", stance: "support" });
    expect(await db.auditEvent.count({ where: { actorId: u.id } })).toBe(0);
  });
});

describe("region and data rights", () => {
  it("lets a person change region at most once every 90 days, without logging the region", async () => {
    const u = await user();
    await setRegion(u.id, "Volta");
    expect((await db.user.findUniqueOrThrow({ where: { id: u.id } })).region).toBe("Volta");
    await expect(setRegion(u.id, "Oti")).rejects.toThrow(/again from/);
    await expect(setRegion(u.id, "Atlantis")).rejects.toThrow(/16 regions/);
    await setRegion(u.id, "Oti", new Date(Date.now() + 91 * 86_400_000));
    const ev = await db.auditEvent.findFirstOrThrow({ where: { action: "account.region" } });
    expect(ev.data).not.toContain("Volta");
  });

  it("includes votes in the export and removes them on deletion", async () => {
    const b = await bill();
    const u = await user();
    await castClauseVote(u, { billSlug: b.slug, clauseKey: "s3", stance: "oppose", reason: "Thirty days is too long." });
    const data = await exportAccountData(u.id);
    expect(data.clauseVotes).toEqual([expect.objectContaining({ bill: b.slug, clause: "s3", stance: "oppose", reason: "Thirty days is too long." })]);
    const r = await deleteAccount(u, "DELETE");
    expect(r.votesRemoved).toBe(1);
    expect(await db.clauseVote.count()).toBe(0);
  });
});

describe("threaded replies", () => {
  it("threads replies under a proposal, with upvotes, and notifies the author", async () => {
    const b = await bill();
    const author = await user();
    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s1", type: "keep", reason: "Ninety days is a fair deadline." }, noAI);
    const replier = await user();
    const r = await createReply(replier, { proposalId: p.id, text: "Agreed, but publish quarterly too." }, noAI);
    expect(r).toMatchObject({ type: "reply", parentId: p.id, clauseId: p.clauseId, reason: "Agreed, but publish quarterly too.", moderation: "visible", supportCount: 1 });
    const voter = await user();
    expect((await toggleSupport(voter, r.id)).count).toBe(2);
    expect(await db.notification.count({ where: { userId: author.id, type: "reply" } })).toBe(1);
    const nested = await createReply(author, { proposalId: r.id, text: "Quarterly would be hard for small assemblies." }, noAI);
    expect(nested.parentId).toBe(r.id);
    const v = await billView(b.slug, null);
    expect(v?.proposals.filter((x) => x.parentId)).toHaveLength(2);
  });

  it("stops at the maximum depth and refuses replies to hidden items or from officials", async () => {
    const b = await bill();
    const u = await user();
    let parent = await createProposal(u, { billSlug: b.slug, clauseKey: "s1", type: "keep", reason: "Ninety days is a fair deadline." }, noAI);
    for (let d = 1; d <= REPLY_MAX_DEPTH; d++) parent = await createReply(u, { proposalId: parent.id, text: `Level ${d}` }, noAI);
    await expect(createReply(u, { proposalId: parent.id, text: "Too deep" }, noAI)).rejects.toThrow(/deep/);
    await expect(createReply(await user("clerk"), { proposalId: parent.id, text: "Official view" }, noAI)).rejects.toThrow(/Officials/);
    const mod = await user("moderator");
    const target = await createProposal(await user(), { billSlug: b.slug, clauseKey: "s2", type: "keep", reason: "Fees are fine if they are reasonable." }, noAI);
    await moderateProposal(mod, target.id, "remove", "spam", "This is advertising, not about the clause.");
    await expect(createReply(u, { proposalId: target.id, text: "Reply" }, noAI)).rejects.toThrow(/not found/);
  });

  it("keep other people's replies when a hidden parent's author deletes their account, and show a placeholder", async () => {
    const b = await bill();
    const author = await user();
    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s1", type: "keep", reason: "Ninety days is a fair deadline." }, noAI);
    const other = await user();
    const r = await createReply(other, { proposalId: p.id, text: "Agreed, and publish quarterly too." }, noAI);
    await moderateProposal(await user("moderator"), p.id, "return", "personal_info", "Please remove the phone number and resubmit.");
    const v = await billView(b.slug, null);
    const stub = v!.proposals.find((x) => x.id === p.id)!;
    expect(stub).toMatchObject({ moderation: "hidden", reason: "", author: "" });
    expect(v!.proposals.find((x) => x.id === r.id)?.parentId).toBe(p.id);
    await deleteAccount(author, "DELETE");
    expect(await db.proposal.findUnique({ where: { id: r.id } })).not.toBeNull();
  });

  it("are left out of proposal counts and cannot be linked to a change request", async () => {
    const b = await bill();
    const p = await createProposal(await user(), { billSlug: b.slug, clauseKey: "s1", type: "keep", reason: "Ninety days is a fair deadline." }, noAI);
    const r = await createReply(await user(), { proposalId: p.id, text: "Agreed." }, noAI);
    const clerk = await user("clerk");
    const text = "A public institution shall publish datasets within sixty days.";
    const run = await runChecks(clerk, b.slug, "s1", text, noAI);
    await expect(openChangeRequest(clerk, { billSlug: b.slug, clauseKey: "s1", newText: text, rationale: "Shorter deadline.", checkRunId: run.checkRunId, proposalIds: [r.id] })).rejects.toThrow(/do not belong/);
  });
});

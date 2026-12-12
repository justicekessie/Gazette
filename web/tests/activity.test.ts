import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createProposal, toggleSupport } from "@/lib/services/proposals";
import { moderateProposal } from "@/lib/services/moderation";
import { publicActivity } from "@/lib/activity";
import { activityRange, describeCounts, isoDay, levelOf, levelThresholds, weekColumns } from "@/lib/activity-grid";
import { bill, reset, user } from "./fixtures";

const noAI = { useAI: false };

describe("heatmap grid helpers", () => {
  it("covers a calendar year or the last year", () => {
    const today = new Date("2026-12-12T15:00:00Z");
    expect(activityRange(2025, today)).toEqual({ from: "2025-01-01", to: "2025-12-31" });
    expect(activityRange(2026, today)).toEqual({ from: "2026-01-01", to: "2026-12-12" });
    expect(activityRange(null, today)).toEqual({ from: "2025-12-13", to: "2026-12-12" });
  });
  it("lays out Sunday-first weeks with days outside the range blank", () => {
    const cols = weekColumns("2026-01-01", "2026-01-10"); // a Thursday to a Saturday
    expect(cols).toHaveLength(2);
    expect(cols[0].slice(0, 4)).toEqual([null, null, null, null]);
    expect(cols[0][4]).toBe("2026-01-01");
    expect(cols[1][6]).toBe("2026-01-10");
  });
  it("buckets by quartiles of active days", () => {
    const t = levelThresholds([0, 1, 1, 2, 3, 5, 8, 20]);
    expect(levelOf(0, t)).toBe(0);
    expect(levelOf(1, t)).toBe(1);
    expect(levelOf(20, t)).toBe(4);
    expect(levelThresholds([])).toEqual([1, 1, 1]);
    expect(describeCounts([2, 1, 0])).toBe("2 proposals, 1 endorsement");
  });
});

describe("public activity", () => {
  beforeEach(reset);

  it("counts published proposals and endorsements, and leaves out hidden items and drafts", async () => {
    const b = await bill();
    const me = await user();
    const other = await user();
    const mod = await user("moderator");
    const mine = await createProposal(me, { billSlug: b.slug, clauseKey: "s2", type: "delete", reason: "Fees exclude students from public data." }, noAI);
    const removed = await createProposal(me, { billSlug: b.slug, clauseKey: "s3", type: "delete", reason: "Thirty days is too long for a simple request." }, noAI);
    await moderateProposal(mod, removed.id, "remove", "off_topic", "Not about this clause.");
    const theirs = await createProposal(other, { billSlug: b.slug, clauseKey: "s1", type: "delete", reason: "Ninety days is too slow for open data." }, noAI);
    await toggleSupport(me, theirs.id);
    // A draft bill (Track A) is not public: nothing on it counts.
    const draft = await db.bill.update({ where: { id: (await bill()).id }, data: { track: "draft", visibility: "private" } });
    const onDraft = await db.proposal.create({ data: { billId: draft.id, clauseId: (await db.clause.findFirstOrThrow({ where: { billId: draft.id } })).id, authorId: me.id, type: "delete", reason: "Draft" } });
    await db.support.create({ data: { proposalId: onDraft.id, userId: me.id } });

    const a = await publicActivity(me.id, null);
    const today = isoDay(new Date());
    expect(a.days).toEqual({ [today]: [1, 1, 0] });
    expect(mine.moderation).toBe("visible");
    // Activity outside the chosen year is not returned.
    expect((await publicActivity(me.id, new Date().getUTCFullYear() - 1)).days).toEqual({});
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createProposal, toggleSupport } from "@/lib/services/proposals";
import { openChangeRequest, runChecks } from "@/lib/services/drafting";
import { decideChangeRequest, respondToProposal } from "@/lib/services/merge";
import { appointDrafter } from "@/lib/services/appointments";
import { latestNotifications, markAllRead, sendClosingReminders, toggleFollow } from "@/lib/services/notifications";
import { bill, reset, user } from "./fixtures";

beforeEach(reset);
const NEW_FEES = "A public institution shall not charge a fee for access to a dataset published under section 1.";
const count = (userId: string, type?: string) => db.notification.count({ where: { userId, ...(type ? { type } : {}) } });

describe("notifications", () => {
  it("tells each audience once about a merge, most specific message first", async () => {
    const b = await bill();
    const author = await user(), supporter = await user(), follower = await user();
    const drafter = await user("citizen", { title: "MP" }), clerk = await user("clerk"), speaker = await user("speaker");
    await appointDrafter(speaker, { userId: drafter.id, billSlug: b.slug, days: 30 });
    expect(await count(drafter.id, "appointment")).toBe(1);

    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s2", type: "amend", text: NEW_FEES, reason: "Open data should be free for all." }, { useAI: false });
    await toggleSupport(supporter, p.id);
    await toggleFollow(follower, b.slug);
    await toggleFollow(supporter, b.slug); // supporter also follows: must still get one notification

    const run = await runChecks(drafter, b.slug, "s2", NEW_FEES, { useAI: false });
    await openChangeRequest(drafter, { billSlug: b.slug, clauseKey: "s2", newText: NEW_FEES, rationale: "Responds to the citizen proposal.", checkRunId: run.checkRunId, proposalIds: [p.id] });
    expect(await count(clerk.id, "cr_opened")).toBe(1);
    expect(await count(author.id, "proposal_linked")).toBe(1);

    await decideChangeRequest(clerk, { crCode: "CR-101", outcome: "adopted", reason: "Adopted to keep data free." });
    expect(await count(drafter.id, "cr_decided")).toBe(1);
    expect((await db.notification.findFirstOrThrow({ where: { userId: author.id, type: "proposal_decided" } })).title).toMatch(/your proposal/);
    expect(await count(supporter.id, "proposal_decided")).toBe(1);
    expect(await count(supporter.id, "bill_updated")).toBe(0);
    expect(await count(follower.id, "bill_updated")).toBe(1);
    expect(await count(author.id, "bill_updated")).toBe(0); // authors auto-follow, but already told
    expect(await count(clerk.id, "proposal_decided")).toBe(0); // the decider is not notified
  });

  it("notifies author and supporters of a direct response", async () => {
    const b = await bill();
    const author = await user(), supporter = await user(), clerk = await user("clerk");
    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s3", type: "keep", reason: "Thirty days is reasonable." }, { useAI: false });
    await toggleSupport(supporter, p.id);
    await respondToProposal(clerk, p.id, "not_adopted", "Outside the scope of this Bill.");
    expect(await count(author.id, "proposal_decided")).toBe(1);
    expect(await count(supporter.id, "proposal_decided")).toBe(1);
  });

  it("tracks unread counts and marks all as read", async () => {
    const b = await bill();
    const author = await user(), clerk = await user("clerk");
    const p = await createProposal(author, { billSlug: b.slug, clauseKey: "s3", type: "keep", reason: "Thirty days is reasonable." }, { useAI: false });
    await respondToProposal(clerk, p.id, "not_adopted", "Outside the scope of this Bill.");
    expect((await latestNotifications(author.id)).unread).toBe(1);
    await markAllRead(author.id);
    expect((await latestNotifications(author.id)).unread).toBe(0);
  });

  it("sends one closing reminder per follower", async () => {
    const b = await bill();
    await db.bill.update({ where: { id: b.id }, data: { inputClosesAt: new Date(Date.now() + 2 * 86_400_000) } });
    const f = await user();
    await toggleFollow(f, b.slug);
    expect(await sendClosingReminders()).toBe(1);
    expect(await sendClosingReminders()).toBe(0);
    expect((await db.notification.findFirstOrThrow({ where: { userId: f.id } })).title).toMatch(/closes in 2 days/);
  });

  it("follows and unfollows", async () => {
    const b = await bill();
    const u = await user();
    expect(await toggleFollow(u, b.slug)).toEqual({ following: true });
    expect(await toggleFollow(u, b.slug)).toEqual({ following: false });
  });
});

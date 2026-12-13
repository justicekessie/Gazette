import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { HOUSE_STAGES, houseStagesThrough, isStage, stageIndex, stageLabel } from "@/lib/domain";
import { canDraft, canFileBillIdea, canPropose, canSeeBill, canStartDraft, holdsOffice, inputOpen, isMP } from "@/lib/permissions";
import { billView, homeBills } from "@/lib/queries";
import { bill, reset, user } from "./fixtures";

beforeEach(reset);

async function draft(visibility: "private" | "invited" | "public" = "private") {
  return db.bill.create({
    data: { slug: `draft-${Math.random()}`, title: "Draft Bill", summary: "A draft", sponsor: "Hon. Sample", committee: "", track: "draft", billType: "private_member", visibility, stage: "drafting" },
  });
}

describe("stages", () => {
  it("keeps the two tracks' stages apart", () => {
    expect(stageIndex("public_input")).toBe(1);
    expect(stageIndex("drafting", "draft")).toBe(0);
    expect(isStage("drafting", "gazetted")).toBe(false);
    expect(isStage("committee", "draft")).toBe(false);
    expect(stageLabel("report_laid")).toBe("Report laid");
    expect(stageLabel("gazettement_requested", "draft")).toBe("Gazettement requested");
  });

  it("lists House stages through a given stage", () => {
    expect(houseStagesThrough("first_reading")).toEqual(["gazetted", "public_input", "first_reading"]);
    expect(houseStagesThrough("assent")).toHaveLength(HOUSE_STAGES.length);
  });
});

describe("drafts stay out of the public House record", () => {
  it("never opens public input on a draft, even inside a window", () => {
    const now = new Date();
    const window = { inputOpensAt: new Date(now.getTime() - 1000), inputClosesAt: new Date(now.getTime() + 1000) };
    expect(inputOpen({ track: "gazetted", stage: "public_input", ...window }, now)).toBe(true);
    expect(inputOpen({ track: "draft", stage: "public_input", ...window }, now)).toBe(false);
    expect(inputOpen({ track: "gazetted", stage: "public_input", inputOpensAt: null, inputClosesAt: null }, now)).toBe(false);
  });

  it("leaves drafts out of the home list, and shows only public drafts in the reader, labelled as drafts", async () => {
    const b = await bill();
    const d = await draft("public");
    const hidden = await draft("private");
    expect((await homeBills()).map((x) => x.slug)).toEqual([b.slug]);
    expect((await billView(d.slug, null))?.track).toBe("draft");
    expect(await billView(hidden.slug, null)).toBeNull();
    expect((await billView(b.slug, null))?.stage).toBe(1);
  });

  it("gives clerks and appointees no amendment rights on drafts", async () => {
    const clerk = await user("clerk");
    const d = await draft();
    expect(await canDraft(clerk, d.id)).toBe(false);
    const c = await user();
    expect(canPropose(c, d)).toBe(false);
  });
});

describe("draft visibility", () => {
  it("shows a private draft to its sponsors only", async () => {
    const d = await draft("private");
    const sponsor = await user();
    const stranger = await user();
    await db.sponsorship.create({ data: { billId: d.id, userId: sponsor.id, role: "lead", acceptedAt: new Date() } });
    expect(await canSeeBill(sponsor, d)).toBe(true);
    expect(await canSeeBill(stranger, d)).toBe(false);
    expect(await canSeeBill(null, d)).toBe(false);
  });

  it("shows an invited draft to accepted members, not to pending or revoked ones", async () => {
    const d = await draft("invited");
    const lead = await user();
    const [accepted, pending, revoked] = [await user(), await user(), await user()];
    await db.billMember.createMany({ data: [
      { billId: d.id, userId: accepted.id, role: "contributor", invitedById: lead.id, acceptedAt: new Date() },
      { billId: d.id, userId: pending.id, role: "contributor", invitedById: lead.id },
      { billId: d.id, userId: revoked.id, role: "reviewer", invitedById: lead.id, acceptedAt: new Date(), revokedAt: new Date() },
    ] });
    expect(await canSeeBill(accepted, d)).toBe(true);
    expect(await canSeeBill(pending, d)).toBe(false);
    expect(await canSeeBill(revoked, d)).toBe(false);
  });

  it("shows public drafts and gazetted bills to everyone", async () => {
    expect(await canSeeBill(null, await draft("public"))).toBe(true);
    expect(await canSeeBill(null, await bill())).toBe(true);
  });
});

describe("affiliations", () => {
  it("lets only verified, current MPs start drafts", async () => {
    const clerk = await user("clerk");
    const [mp, unverified, former, cso] = [await user(), await user(), await user(), await user()];
    const verified = { verifiedById: clerk.id, verifiedAt: new Date() };
    await db.affiliation.createMany({ data: [
      { userId: mp.id, kind: "mp", detail: "Sample North", extra: "majority", ...verified },
      { userId: unverified.id, kind: "mp", detail: "Sample South" },
      { userId: former.id, kind: "mp", detail: "Sample East", ...verified, revokedAt: new Date() },
      { userId: cso.id, kind: "cso", detail: "Sample Coalition", ...verified },
    ] });
    expect(await canStartDraft(mp)).toBe(true);
    expect(await isMP(unverified)).toBe(false);
    expect(await isMP(former)).toBe(false);
    expect(await canStartDraft(cso)).toBe(false);
  });

  it("recognises verified offices", async () => {
    const clerk = await user("clerk");
    const leader = await user("leader");
    await db.affiliation.create({ data: { userId: leader.id, kind: "office", detail: "minority_leader", verifiedById: clerk.id, verifiedAt: new Date() } });
    expect(await holdsOffice(leader, "minority_leader")).toBe(true);
    expect(await holdsOffice(leader, "majority_leader")).toBe(false);
  });

  it("lets citizens and leaders file bill ideas, but not neutral officials", async () => {
    expect(canFileBillIdea(await user())).toBe(true);
    expect(canFileBillIdea(await user("leader"))).toBe(true);
    for (const role of ["clerk", "speaker", "moderator"]) expect(canFileBillIdea(await user(role))).toBe(false);
  });
});

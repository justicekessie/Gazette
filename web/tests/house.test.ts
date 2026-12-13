import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { runChecks, openChangeRequest } from "@/lib/services/drafting";
import { decideChangeRequest } from "@/lib/services/merge";
import { appointDrafter } from "@/lib/services/appointments";
import * as h from "@/lib/services/house";
import { businessStatement } from "@/lib/business-statement";
import { billView, mergeQueue } from "@/lib/queries";
import * as d from "@/lib/services/drafts";
import { bill, mpUser, reset, user } from "./fixtures";

beforeEach(reset);
const NEW_FEES = "A public institution shall not charge a fee for access to a dataset published under section 1.";
const DAY = 86_400_000;
const P = "Markets flood every rainy season because drains are blocked and nobody is responsible.";
const Q = "Make each District Assembly clear market drains before the rains and report on it.";

async function chair(committee: string) {
  const u = await mpUser("Hon. Chair Person", "minority");
  await db.affiliation.create({ data: { userId: u.id, kind: "office", detail: "committee_chair", extra: committee, verifiedAt: new Date() } });
  return u;
}

async function crOn(committee: string) {
  const b = await bill();
  await db.bill.update({ where: { id: b.id }, data: { committee } });
  const drafter = await user("citizen", { title: "MP" });
  await appointDrafter(await user("speaker"), { userId: drafter.id, billSlug: b.slug, days: 30 });
  const run = await runChecks(drafter, b.slug, "s2", NEW_FEES, { useAI: false });
  const cr = await openChangeRequest(drafter, { billSlug: b.slug, clauseKey: "s2", newText: NEW_FEES, rationale: "Responds to proposals on fees.", checkRunId: run.checkRunId, proposalIds: [] });
  return { b, cr };
}

describe("Committee Amendments Desk", () => {
  it("lets the chair decide amendments only for their committee, and records the sitting", async () => {
    const { b, cr } = await crOn("Committee on Communications");
    const other = await crOn("Committee on Health");
    const c = await chair("Committee on Communications");
    expect((await mergeQueue(["Committee on Communications"])).map((q) => q.code)).toEqual([cr.code]);
    await expect(decideChangeRequest(c, { crCode: other.cr.code, outcome: "adopted", reason: "Not my committee's bill." })).rejects.toThrow(/chair of the committee/);
    const sitting = new Date(Date.now() - DAY).toISOString().slice(0, 10);
    await expect(decideChangeRequest(c, { crCode: cr.code, outcome: "adopted", reason: "Adopted at the sitting.", sittingDate: "2999-01-01" })).rejects.toThrow(/future/);
    const res = await decideChangeRequest(c, { crCode: cr.code, outcome: "adopted", reason: "Adopted at the sitting.", sittingDate: sitting });
    expect(res.decision.decidedAs).toBe("chair");
    expect(res.decision.sittingDate?.toISOString().slice(0, 10)).toBe(sitting);
    const view = await billView(b.slug, null);
    expect(view!.decisions[0].by).toMatch(/^Chair, Committee on Communications, sitting of/);
    // A plain MP or citizen can't decide.
    const mp = await mpUser("Hon. Back Bencher");
    await expect(decideChangeRequest(mp, { crCode: other.cr.code, outcome: "adopted", reason: "Trying to decide." })).rejects.toThrow(/committee chair/);
    // The Clerk records the committee's decision on any bill.
    const clerk = await user("clerk");
    const r2 = await decideChangeRequest(clerk, { crCode: other.cr.code, outcome: "not_adopted", reason: "The committee kept the text.", sittingDate: sitting });
    expect(r2.decision.decidedAs).toBe("clerk");
  });
});

describe("bill ideas", () => {
  it("lets citizens file ideas, blocks officials and contact details, and MPs adopt them as drafts", async () => {
    const citizen = await user();
    const idea = await h.fileIdea(citizen, { title: "Free sanitary pads in schools", problem: "Girls miss school every month because families cannot afford pads.", proposal: "Require free sanitary pads in every public basic school, paid from the capitation grant.", tags: "Education, Health" });
    expect(idea.tags).toBe("Education,Health");
    await expect(h.fileIdea(await user("clerk"), { title: "An idea from an official", problem: P, proposal: Q })).rejects.toThrow(/neutral/);
    await expect(h.fileIdea(citizen, { title: "Call me about this idea", problem: "Call me on 024 123 4567 to talk about the problem in detail.", proposal: Q })).rejects.toThrow(/phone number/);
    await expect(h.adoptIdea(await user(), idea.id)).rejects.toThrow(/verified MPs/);

    const mp = await mpUser("Hon. Adopter");
    const draft = await h.adoptIdea(mp, idea.id);
    expect(draft.title).toBe(`Free sanitary pads in schools Bill, ${new Date().getUTCFullYear()}`);
    const after = await db.billIdea.findUniqueOrThrow({ where: { id: idea.id } });
    expect(after).toMatchObject({ status: "adopted", adoptedBillId: draft.id, adoptedById: mp.id });
    const bill = await db.bill.findUniqueOrThrow({ where: { id: draft.id } });
    expect(bill.track).toBe("draft");
    expect(JSON.parse(bill.memorandum).defects).toMatch(/Girls miss school/);
    expect(await db.notification.count({ where: { userId: citizen.id, type: "idea_adopted" } })).toBe(1);
    await expect(h.adoptIdea(mp, idea.id)).rejects.toThrow(/already been adopted/);
    // The private draft is credited but not exposed to other people.
    const list = await h.ideasList(null, "adopted");
    expect(list[0]).toMatchObject({ adoptedBy: "Hon. Adopter", bill: null });
    expect((await h.ideasList(mp, "adopted"))[0].bill?.slug).toBe(draft.slug);
  });

  it("lets the author withdraw and a moderator close with a reason", async () => {
    const a = await user();
    const i1 = await h.fileIdea(a, { title: "Idea number one here", problem: P, proposal: Q });
    const i2 = await h.fileIdea(a, { title: "Idea number two here", problem: P, proposal: Q });
    await expect(h.closeIdea(await user(), i1.id)).rejects.toThrow(/Only the person/);
    await h.closeIdea(a, i1.id);
    const mod = await user("moderator");
    await expect(h.closeIdea(mod, i2.id, "")).rejects.toThrow(/reason/);
    await h.closeIdea(mod, i2.id, "Duplicates an idea already filed.");
    expect(await db.billIdea.count({ where: { status: "closed" } })).toBe(2);
  });
});

describe("minority statements", () => {
  it("lets MPs file one after the committee report is laid", async () => {
    const b = await bill({ open: false });
    const mp = await mpUser("Hon. Dissent");
    const body = "We disagree with the committee's report because it leaves fees in place for researchers, which defeats the purpose of open data.";
    await expect(h.fileMinorityStatement(mp, b.slug, { body })).rejects.toThrow(/hasn't been laid/);
    await db.bill.update({ where: { id: b.id }, data: { stage: "report_laid" } });
    await expect(h.fileMinorityStatement(await user(), b.slug, { body })).rejects.toThrow(/verified MPs/);
    await expect(h.fileMinorityStatement(mp, b.slug, { body: "Too short." })).rejects.toThrow(/80 characters/);
    const st = await h.fileMinorityStatement(mp, b.slug, { body, joinedBy: "Hon. A, Hon. B" });
    await expect(h.fileMinorityStatement(mp, b.slug, { body })).rejects.toThrow(/already have/);
    expect(await h.minorityStatements(b.id, null)).toHaveLength(1);
    await h.withdrawMinorityStatement(mp, st.id);
    expect(await h.minorityStatements(b.id, null)).toHaveLength(0);
  });
});

describe("House business", () => {
  it("lists Order Paper candidates with the 14-day notice, urgency and open amendments", async () => {
    const fresh = await bill(); // gazetted 5 days ago, notice not yet run
    const urgent = await bill();
    await db.bill.update({ where: { id: urgent.id }, data: { urgent: true } });
    const old = await bill({ open: false });
    await db.bill.update({ where: { id: old.id }, data: { stage: "report_laid", title: "Old Bill, 2026" } });
    const plan = await h.businessPlanner(new Date().toISOString().slice(0, 10));
    const byslug = Object.fromEntries(plan.items.map((i) => [i.slug, i]));
    expect(byslug[fresh.slug]).toMatchObject({ item: "First Reading", eligible: false });
    expect(byslug[fresh.slug].notes[0]).toMatch(/14-day notice/);
    expect(byslug[urgent.slug]).toMatchObject({ item: "First Reading", eligible: true });
    expect(byslug[old.slug]).toMatchObject({ item: "Second Reading", eligible: true });
    const text = businessStatement(plan, [urgent.slug, old.slug]);
    expect(text).toMatch(/PRESENTATION AND FIRST READING OF BILLS\n1\. Public Data Access Bill, 2026/);
    expect(text).toMatch(/MOTIONS: SECOND READING\n1\. Old Bill, 2026 \(Committee\)/);
  });

  it("shows a leader their caucus's drafts, hiding private ones' titles", async () => {
    const leader = await mpUser("Hon. Leader", "majority");
    await db.affiliation.create({ data: { userId: leader.id, kind: "office", detail: "majority_leader", verifiedAt: new Date() } });
    const mp = await mpUser("Hon. Sponsor", "majority");
    const other = await mpUser("Hon. Other", "minority");
    const priv = await d.startDraft(mp, { title: "Secret Plans Bill, 2027", summary: "A private draft for the test." });
    const pub = await d.startDraft(mp, { title: "Open Plans Bill, 2027", summary: "A public draft for the test." });
    await d.setVisibility(mp, pub.slug, "public");
    await d.startDraft(other, { title: "Minority Draft Bill, 2027", summary: "Another caucus's draft." });
    const c = await h.caucusDrafts(leader);
    expect(c.caucus).toBe("majority");
    expect(c.rows).toHaveLength(2);
    const p = c.rows.find((r) => r.id === priv.id)!;
    expect(p).toMatchObject({ title: null, sponsors: null, stage: "Drafting" });
    expect(c.rows.find((r) => r.id === pub.id)).toMatchObject({ title: "Open Plans Bill, 2027", slug: pub.slug });
    await expect(h.caucusDrafts(leader, "minority")).rejects.toThrow(/own caucus/);
    await expect(h.caucusDrafts(await mpUser("Hon. Nobody"))).rejects.toThrow(/House leaders/);
  });
});

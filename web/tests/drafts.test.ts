import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as d from "@/lib/services/drafts";
import { createProposal } from "@/lib/services/proposals";
import { billView } from "@/lib/queries";
import { affiliated, mpUser, reset, user } from "./fixtures";

beforeEach(reset);
const noAI = { useAI: false };
const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);

async function draft() {
  const lead = await mpUser("Hon. Ama Lead");
  const b = await d.startDraft(lead, { title: "Accessible Buildings Bill, 2027", summary: "Requires public buildings to be accessible to persons with disability." });
  return { lead, b, slug: b.slug };
}

describe("drafting workspace", () => {
  it("lets only verified MPs start drafts, which begin private with a short title clause", async () => {
    await expect(d.startDraft(await user(), { title: "Some Bill, 2027", summary: "A summary that is long enough." })).rejects.toThrow(/verified MPs/);
    const { lead, b } = await draft();
    expect(b).toMatchObject({ track: "draft", visibility: "private", stage: "drafting", currentVersion: "0.1" });
    const clauses = await db.clause.findMany({ where: { billId: b.id } });
    expect(clauses[0].text).toBe("This Act may be cited as the Accessible Buildings Act.");
    expect(await d.draftRole(lead.id, b.id)).toBe("lead");
    expect(await billView(b.slug, await user())).toBeNull();
    expect(await billView(b.slug, null)).toBeNull();
  });

  it("adds co-sponsors only when they accept, and only MPs", async () => {
    const { lead, slug, b } = await draft();
    const co = await mpUser("Hon. Kofi Minority", "minority");
    await expect(d.inviteCoSponsor(lead, slug, (await user()).id)).rejects.toThrow(/verified MPs/);
    await d.inviteCoSponsor(lead, slug, co.id);
    expect(await d.draftRole(co.id, b.id)).toBeNull();
    await expect(d.inviteCoSponsor(co, slug, lead.id)).rejects.toThrow(/lead sponsor/);
    await d.respondToSponsorship(co, slug, true);
    expect(await d.draftRole(co.id, b.id)).toBe("co");
    await d.withdrawSponsorship(co, slug);
    expect(await d.draftRole(co.id, b.id)).toBeNull();
    await expect(d.withdrawSponsorship(lead, slug)).rejects.toThrow(/cannot withdraw/);
  });

  it("requires contributors to be verified and to declare an interest", async () => {
    const { lead, slug, b } = await draft();
    const cso = await affiliated("cso", "Disability Rights");
    await expect(d.inviteMember(lead, slug, cso.id, "contributor")).rejects.toThrow(/private to its sponsors/);
    await d.setVisibility(lead, slug, "invited");
    await expect(d.inviteMember(lead, slug, (await user()).id, "contributor")).rejects.toThrow(/verified CSOs/);
    await expect(d.inviteMember(lead, slug, (await user("clerk")).id, "reviewer")).rejects.toThrow(/neutral/);
    await d.inviteMember(lead, slug, cso.id, "contributor");
    await expect(d.respondToMembership(cso, slug, true, "")).rejects.toThrow(/interest/);
    await d.respondToMembership(cso, slug, true, "Represents the disability federation");
    expect(await d.draftRole(cso.id, b.id)).toBe("contributor");
    // Private means sponsors only: the member keeps their place but has no access until the lead opens it again.
    await d.setVisibility(lead, slug, "private");
    expect(await d.draftRole(cso.id, b.id)).toBeNull();
    expect(await d.draftWorkspace(cso, slug)).toBeNull();
    expect(await billView(slug, cso)).toBeNull();
    await d.setVisibility(lead, slug, "invited");
    expect((await billView(slug, cso))?.votes.clauses).toBeDefined();
    expect((await billView(slug, cso))?.draft?.contributors[0].interest).toMatch(/federation/);
  });

  it("edits the whole text: insert, move, amend, delete, and renumbers", async () => {
    const { lead, slug, b } = await draft();
    const k2 = await d.editDraftClause(lead, slug, { kind: "insert", clauseKey: "s1", heading: "Interpretation", text: "In this Act, “public building” means a building open to the public." });
    const k3 = await d.editDraftClause(lead, slug, { kind: "insert", clauseKey: k2, heading: "Duty to provide access", text: "Every owner of a public building shall provide step-free access." });
    await d.moveDraftClause(lead, slug, k3, "up");
    let cl = await db.clause.findMany({ where: { billId: b.id }, orderBy: { order: "asc" } });
    expect(cl.map((c) => [c.num, c.heading])).toEqual([[1, "Short title"], [2, "Duty to provide access"], [3, "Interpretation"]]);
    await d.editDraftClause(lead, slug, { kind: "amend", clauseKey: k3, text: "Every owner of a public building shall provide step-free access within two years." });
    await expect(d.editDraftClause(lead, slug, { kind: "amend", clauseKey: k3, text: "Every owner of a public building shall provide step-free access within two years." })).rejects.toThrow(/Nothing changed/);
    await d.editDraftClause(lead, slug, { kind: "delete", clauseKey: "s1" });
    cl = await db.clause.findMany({ where: { billId: b.id }, orderBy: { order: "asc" } });
    expect(cl.map((c) => c.num)).toEqual([1, 2]);
    expect(await d.saveDraftVersion(lead, slug, "First full text")).toBe("0.2");
    await expect(d.saveDraftVersion(lead, slug, "Again")).rejects.toThrow(/Nothing has changed/);
  });

  it("routes contributor changes through suggestions the sponsors decide", async () => {
    const { lead, slug, b } = await draft();
    const expert = await affiliated("expert", "Efua Engineer");
    const reviewer = await affiliated("cso", "Watchdog");
    await d.setVisibility(lead, slug, "invited");
    await d.inviteMember(lead, slug, expert.id, "contributor"); await d.respondToMembership(expert, slug, true, "No interest to declare");
    await d.inviteMember(lead, slug, reviewer.id, "reviewer"); await d.respondToMembership(reviewer, slug, true, "Monitors public works");
    await expect(d.editDraftClause(expert, slug, { kind: "amend", clauseKey: "s1", text: "Changed text here" })).rejects.toThrow(/sponsors/);
    await expect(d.suggestChange(reviewer, slug, { kind: "amend", clauseKey: "s1", text: "Changed", note: "Reviewers cannot suggest." })).rejects.toThrow(/Reviewers can comment/);
    const s = await d.suggestChange(expert, slug, { kind: "insert", clauseKey: "s1", heading: "Building standards", text: "The Minister shall prescribe accessibility standards by legislative instrument.", note: "Standards need a legal home." });
    expect(await db.notification.count({ where: { userId: lead.id, type: "draft_suggestion" } })).toBe(1);
    await expect(d.decideSuggestion(expert, s.id, true)).rejects.toThrow(/sponsors/);
    await d.decideSuggestion(lead, s.id, true);
    expect(await db.clause.count({ where: { billId: b.id } })).toBe(2);
    await expect(d.decideSuggestion(lead, s.id, true)).rejects.toThrow(/already/);
    const s2 = await d.suggestChange(expert, slug, { kind: "delete", clauseKey: "s1", note: "The short title belongs at the end." });
    await expect(d.decideSuggestion(lead, s2.id, false, "no")).rejects.toThrow(/why/);
    await d.decideSuggestion(lead, s2.id, false, "Short titles come first in Ghanaian Acts.");
    await d.addDraftComment(reviewer, slug, { clauseKey: "s1", body: "Fine as it is." });
    await expect(d.addDraftComment(await user(), slug, { body: "Outsider" })).rejects.toThrow(/workspace/);
  });

  it("opens a public consultation where citizens propose, and sponsors respond", async () => {
    const { lead, slug, b } = await draft();
    await expect(d.openConsultation(lead, slug, day(0), day(3))).rejects.toThrow(/week/);
    await d.openConsultation(lead, slug, day(0), day(21));
    const fresh = await db.bill.findUniqueOrThrow({ where: { id: b.id } });
    expect(fresh).toMatchObject({ stage: "consultation", visibility: "public" });
    await expect(d.setVisibility(lead, slug, "private")).rejects.toThrow(/Close the public consultation/);
    const citizen = await user();
    const view = await billView(slug, citizen);
    expect(view?.open).toBe(true);
    expect(view?.stages[view.stage]).toBe("Public consultation");
    const p = await createProposal(citizen, { billSlug: slug, clauseKey: "s1", type: "keep", reason: "A clear short title helps people find the law." }, noAI);
    await expect(d.respondToConsultation(citizen, p.id, "adopted", "Not a sponsor at all.")).rejects.toThrow(/sponsors/);
    await d.respondToConsultation(lead, p.id, "adopted", "Kept as proposed; thank you.");
    expect((await db.proposal.findUniqueOrThrow({ where: { id: p.id } })).reply).toMatch(/thank you/);
    await d.closeConsultation(lead, slug);
    expect((await billView(slug, citizen))?.open).toBe(false);
    await d.setDraftStage(lead, slug, "readiness");
    const ws = await d.draftWorkspace(lead, slug);
    expect(ws?.consultation.byClause.s1.proposals).toBe(1);
  });

  it("keeps the pack and refuses edits while frozen", async () => {
    const { lead, slug, b } = await draft();
    await d.updateDraftPack(lead, slug, { memorandum: { policy: "Equal access.", defects: "No duty exists.", remedy: "A duty and standards.", need: "Thousands excluded." }, fiscalImpact: "No charge on public funds; costs fall on owners.", legalOpinionUrl: "https://example.org/opinion.pdf" });
    await expect(d.updateDraftPack(lead, slug, { legalOpinionUrl: "javascript:alert(1)" })).rejects.toThrow(/https/);
    expect(d.readMemorandum((await db.bill.findUniqueOrThrow({ where: { id: b.id } })).memorandum).remedy).toBe("A duty and standards.");
    await db.bill.update({ where: { id: b.id }, data: { stage: "gazettement_requested" } });
    await expect(d.editDraftClause(lead, slug, { kind: "amend", clauseKey: "s1", text: "This Act may be cited as X." })).rejects.toThrow(/frozen/);
    await expect(d.draftWorkspace(await user(), slug)).resolves.toBeNull();
  });
});

describe("clause keys", () => {
  it("never reuses a deleted clause's key, and closes suggestions on it", async () => {
    const lead = await mpUser("Hon. Keys");
    const b = await d.startDraft(lead, { title: "Key Test Bill, 2027", summary: "Checks clause keys are not reused." });
    const k2 = await d.editDraftClause(lead, b.slug, { kind: "insert", clauseKey: "s1", heading: "Duty", text: "Every owner of a public building shall provide a ramp." });
    await d.setVisibility(lead, b.slug, "invited");
    const cso = await affiliated("cso", "Ramp Watch");
    await d.inviteMember(lead, b.slug, cso.id, "contributor"); await d.respondToMembership(cso, b.slug, true, "No interest to declare");
    await d.suggestChange(cso, b.slug, { kind: "amend", clauseKey: k2, text: "Every owner of a public building shall provide a ramp and a lift.", note: "Lifts too." });
    await d.editDraftClause(lead, b.slug, { kind: "delete", clauseKey: k2 });
    const k3 = await d.editDraftClause(lead, b.slug, { kind: "insert", clauseKey: "s1", heading: "Fees", text: "No fee shall be charged for an accessibility inspection." });
    expect(k3).not.toBe(k2);
    expect((await db.draftSuggestion.findFirstOrThrow({ where: { billId: b.id } })).status).toBe("rejected");
  });
});

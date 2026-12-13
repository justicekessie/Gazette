import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as d from "@/lib/services/drafts";
import * as g from "@/lib/services/gazettement";
import { recordStage } from "@/lib/services/clerk";
import { billView } from "@/lib/queries";
import { mpUser, reset, user } from "./fixtures";

beforeEach(reset);
const long = (s: string) => `${s} ${"This explains the point in enough detail for the Speaker to follow it. ".repeat(1)}`;
const today = () => new Date().toISOString().slice(0, 10);

/** A draft with a complete pack, a co-sponsor who has signed off, at readiness review. */
async function readyDraft() {
  const lead = await mpUser("Hon. Ama Lead");
  const co = await mpUser("Hon. Kofi Co", "minority");
  const b = await d.startDraft(lead, { title: "Accessible Buildings Bill, 2027", summary: "Requires public buildings to be accessible." });
  const slug = b.slug;
  await d.editDraftClause(lead, slug, { kind: "insert", clauseKey: "s1", heading: "Duty of owners", text: "The owner of a building open to the public shall provide step-free access to it." });
  await d.inviteCoSponsor(lead, slug, co.id); await d.respondToSponsorship(co, slug, true);
  await d.updateDraftPack(lead, slug, {
    memorandum: { policy: long("Equal access to public buildings."), defects: long("Act 715 has no standards."), remedy: long("A duty on owners."), need: long("The deadline passed in 2016.") },
    fiscalImpact: long("Costs fall on building owners; no charge on public funds."), legalOpinion: long("The Draftsperson finds the Bill within Article 108."),
  });
  await d.saveDraftVersion(lead, slug, "Final text");
  await d.setDraftStage(lead, slug, "readiness");
  return { lead, co, slug, b };
}

describe("Article 108 screen", () => {
  it("flags taxes and charges on public funds, and warns on duties of public bodies", () => {
    const flags = g.article108Screen([
      { key: "s1", num: 1, heading: "Levy", text: "There is imposed a levy of one percent on every sale of cement." },
      { key: "s2", num: 2, heading: "Payments", text: "Compensation under this Act shall be charged on the Consolidated Fund." },
      { key: "s3", num: 3, heading: "Libraries", text: "Every District Assembly shall establish and maintain a public library." },
      { key: "s4", num: 4, heading: "Owners", text: "The owner of a building shall provide a ramp." },
    ]);
    expect(flags.filter((f) => f.clauseKey === "s1" && f.level === "conflict")).toHaveLength(1);
    expect(flags.some((f) => f.clauseKey === "s2" && f.level === "conflict")).toBe(true);
    expect(flags.find((f) => f.clauseKey === "s3")?.level).toBe("warning");
    expect(flags.some((f) => f.clauseKey === "s4")).toBe(false);
  });
});

describe("gazettement", () => {
  it("needs every readiness item, including each co-sponsor's sign-off", async () => {
    const { lead, co, slug } = await readyDraft();
    let r = await g.readiness(slug);
    expect(r.items.find((i) => i.key === "signoff")?.done).toBe(false);
    await expect(g.requestGazettement(lead, slug)).rejects.toThrow(/signed off/);
    await g.signOff(co, slug);
    r = await g.readiness(slug);
    expect(r.ready).toBe(true);
    // An unsaved edit breaks readiness until a version is saved and signed again.
    await d.editDraftClause(lead, slug, { kind: "amend", clauseKey: "s2", text: "The owner of a building open to the public shall provide step-free access within two years." });
    expect((await g.readiness(slug)).ready).toBe(false);
    await expect(g.signOff(co, slug)).rejects.toThrow(/unsaved/);
  });

  it("runs end to end: request, Clerk check, committee advice, Speaker approval, Gazette notice", async () => {
    const { lead, co, slug, b } = await readyDraft();
    await g.signOff(co, slug);
    const clerk = await user("clerk"); const speaker = await user("speaker");
    await expect(g.requestGazettement(co, slug)).rejects.toThrow(/lead sponsor/);
    const req = await g.requestGazettement(lead, slug);
    expect((await db.bill.findUniqueOrThrow({ where: { id: b.id } })).stage).toBe("gazettement_requested");
    await expect(d.editDraftClause(lead, slug, { kind: "amend", clauseKey: "s1", text: "Changed while frozen." })).rejects.toThrow(/frozen/);
    expect(await db.notification.count({ where: { userId: clerk.id, type: "gazettement" } })).toBe(1);

    const decision = { decision: "approve" as const, article108Clear: true, article108View: "No tax or charge on public funds.", reason: "A clear and well-supported Bill." };
    await expect(g.decideGazettement(speaker, req.id, decision)).rejects.toThrow(/Clerk to check/);
    await expect(g.checkRequest(speaker, req.id, true, "")).rejects.toThrow(/Clerk/);
    await g.checkRequest(clerk, req.id, true, "");
    await expect(g.decideGazettement(speaker, req.id, decision)).rejects.toThrow(/committee's advice/);
    await g.recordCommitteeAdvice(clerk, req.id, "The Committee advises that the Bill may proceed.");
    await expect(g.decideGazettement(clerk, req.id, decision)).rejects.toThrow(/Speaker/);
    await expect(g.decideGazettement(speaker, req.id, { ...decision, article108Clear: false })).rejects.toThrow(/Article 108/);
    await g.decideGazettement(speaker, req.id, decision);
    await expect(g.withdrawGazettement(lead, slug)).rejects.toThrow(/no open request/);

    await expect(g.recordGazettement(clerk, req.id, { number: "Gazette No. 12", publishedAt: "2099-01-01" })).rejects.toThrow(/once the Gazette/);
    await g.recordGazettement(clerk, req.id, { number: "Gazette No. 12", publishedAt: today() });
    const bill = await db.bill.findUniqueOrThrow({ where: { id: b.id }, include: { clauses: true, gazetteNotice: true } });
    expect(bill).toMatchObject({ track: "gazetted", stage: "gazetted", visibility: "public", currentVersion: "1.0" });
    expect(bill.gazetteNotice?.number).toBe("Gazette No. 12");
    expect(bill.clauses.every((c) => c.gazettedText === c.text)).toBe(true);
    const view = await billView(slug, null);
    expect(view?.track).toBe("gazetted");
    expect(view?.versions[0].number).toBe("1.0");
    // The 14-day rule now applies to first reading.
    await expect(recordStage(clerk, { billSlug: slug, stage: "first_reading", occurredAt: today(), reference: "V&P 1" })).rejects.toThrow(/14 days|urgent/);
  });

  it("returns an incomplete pack, or the Speaker's comments, to the sponsors and unfreezes the text", async () => {
    const { lead, co, slug, b } = await readyDraft();
    await g.signOff(co, slug);
    const clerk = await user("clerk"); const speaker = await user("speaker");
    const r1 = await g.requestGazettement(lead, slug);
    await expect(g.checkRequest(clerk, r1.id, false, "")).rejects.toThrow(/missing/);
    await g.checkRequest(clerk, r1.id, false, "The legal opinion is not signed.");
    expect((await db.bill.findUniqueOrThrow({ where: { id: b.id } })).stage).toBe("readiness");
    const r2 = await g.requestGazettement(lead, slug);
    await g.checkRequest(clerk, r2.id, true, "");
    await g.recordCommitteeAdvice(clerk, r2.id, "Proceed, subject to tightening clause 2.");
    await g.decideGazettement(speaker, r2.id, { decision: "return", article108Clear: true, article108View: "No charge on public funds.", reason: "Tighten clause 2 as the committee advises." });
    expect((await db.bill.findUniqueOrThrow({ where: { id: b.id } })).stage).toBe("readiness");
    await d.editDraftClause(lead, slug, { kind: "amend", clauseKey: "s2", text: "The owner of a building open to the public shall provide step-free access within two years." });
    const r3 = await g.requestGazettement(lead, slug).catch((e) => e);
    expect(String(r3)).toMatch(/Not ready/);
  });

  it("lets the Speaker certify urgency and refer a bill", async () => {
    const speaker = await user("speaker");
    const b = await db.bill.create({ data: { slug: "gz", title: "Gazetted Bill", summary: "x", sponsor: "Minister", committee: "", stage: "gazetted", gazettedAt: new Date() } });
    await expect(g.certifyUrgency(speaker, b.slug, true, "short")).rejects.toThrow(/reason/);
    await g.certifyUrgency(speaker, b.slug, true, "Needed before the budget is read.");
    await g.referBill(speaker, b.slug, "Committee on Roads and Transport");
    expect(await db.bill.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({ urgent: true, committee: "Committee on Roads and Transport" });
    await expect(g.referBill(await user("clerk"), b.slug, "Another committee")).rejects.toThrow(/Speaker/);
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { parseBillText } from "@/lib/billtext";
import { intakeGazettedBill, recordStage, revokeAffiliation, verifyAffiliation, type IntakeInput } from "@/lib/services/clerk";
import { holdsOffice, isMP } from "@/lib/permissions";
import { billView } from "@/lib/queries";
import { verifyChain } from "@/lib/services/versions";
import { bill, reset, user } from "./fixtures";

beforeEach(reset);

const DAY = 86_400_000;
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10);

describe("parseBillText", () => {
  it("splits parts and clauses with marginal headings", () => {
    const text = `PART I — LICENSING
Electronic licensing
1. (1) An application for a licence shall be made electronically.
(2) The Commission shall decide within thirty days.
Reclamation bond
2. A licence holder shall deposit a reclamation bond.

PART II
Offences
Mining in water bodies
3. (1) A person who mines within fifty metres of a water body commits an offence.`;
    const c = parseBillText(text);
    expect(c.map((x) => x.num)).toEqual([1, 2, 3]);
    expect(c[0]).toMatchObject({ part: "Part I — LICENSING", heading: "Electronic licensing" });
    expect(c[0].text).toBe("(1) An application for a licence shall be made electronically. (2) The Commission shall decide within thirty days.");
    expect(c[1].heading).toBe("Reclamation bond");
    expect(c[2]).toMatchObject({ part: "Part II — Offences", heading: "Mining in water bodies" });
  });

  it("reads headings written after the clause number", () => {
    const c = parseBillText("1. Short title\nThis Act may be cited as the Data Act, 2026.\n2. Interpretation. In this Act, unless the context otherwise requires, data means records.");
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({ heading: "Short title", text: "This Act may be cited as the Data Act, 2026." });
    expect(c[1]).toMatchObject({ heading: "Interpretation", text: "In this Act, unless the context otherwise requires, data means records." });
  });

  it("does not treat numbered list items inside a clause as new clauses", () => {
    const c = parseBillText("1. Duties\nThe Authority shall\n1. keep records;\n2. Powers\nThe Authority may make rules.");
    expect(c.map((x) => x.heading)).toEqual(["Duties", "Powers"]);
  });
});

function input(over: Partial<IntakeInput> = {}): IntakeInput {
  return {
    title: "Data Protection (Amendment) Bill, 2026", summary: "Updates the rules on personal data.", billType: "government",
    sponsor: "Minister for Communications", committee: "Committee on Communications", noticeNumber: "Gazette No. 45",
    publishedAt: iso(-3), inputOpensAt: iso(-3), inputClosesAt: iso(20),
    clauses: [
      { part: "Part I", heading: "Short title", text: "This Act may be cited as the Data Protection (Amendment) Act, 2026." },
      { part: "Part I", heading: "Breach notice", text: "A controller shall report a breach within seventy-two hours." },
    ],
    ...over,
  };
}

describe("bill intake", () => {
  it("saves version 1.0 as gazetted, with its notice, and opens public input", async () => {
    const clerk = await user("clerk");
    const b = await intakeGazettedBill(clerk, input());
    const saved = await db.bill.findUniqueOrThrow({ where: { id: b.id }, include: { clauses: true, gazetteNotice: true, stageEvents: true, sponsorships: true } });
    expect(saved).toMatchObject({ track: "gazetted", stage: "public_input", currentVersion: "1.0" });
    expect(saved.clauses.every((c) => c.gazettedText === c.text)).toBe(true);
    expect(saved.gazetteNotice?.number).toBe("Gazette No. 45");
    expect(saved.stageEvents.map((e) => e.stage).sort()).toEqual(["gazetted", "public_input"]);
    expect(saved.sponsorships[0]).toMatchObject({ name: "Minister for Communications", role: "lead" });
    expect(await verifyChain(db, saved)).toEqual({ valid: true });
    expect((await billView(saved.slug, null))?.open).toBe(true);
  });

  it("stays at Gazetted when no input window is given", async () => {
    const b = await intakeGazettedBill(await user("clerk"), input({ inputOpensAt: "", inputClosesAt: "" }));
    expect(b.stage).toBe("gazetted");
  });

  it("is for the Clerk only, and checks dates and clauses", async () => {
    const clerk = await user("clerk");
    await expect(intakeGazettedBill(await user("speaker"), input())).rejects.toThrow(/Only the Clerk/);
    await expect(intakeGazettedBill(clerk, input({ publishedAt: iso(5) }))).rejects.toThrow(/future/);
    await expect(intakeGazettedBill(clerk, input({ publishedAt: iso(1), inputOpensAt: "", inputClosesAt: "" }))).rejects.toThrow(/future/);
    await expect(intakeGazettedBill(clerk, input({ inputOpensAt: iso(-10) }))).rejects.toThrow(/before the bill is gazetted/);
    await expect(intakeGazettedBill(clerk, input({ inputClosesAt: "" }))).rejects.toThrow(/both dates/);
    await expect(intakeGazettedBill(clerk, input({ clauses: [] }))).rejects.toThrow(/clauses/);
    await expect(intakeGazettedBill(clerk, input({ clauses: [{ part: "Part I", heading: "", text: "Some text here." }] }))).rejects.toThrow(/Clause 1 needs a heading/);
  });

  it("gives a second bill with the same title its own address", async () => {
    const clerk = await user("clerk");
    const a = await intakeGazettedBill(clerk, input());
    const b = await intakeGazettedBill(clerk, input());
    expect(a.slug).not.toBe(b.slug);
  });
});

describe("stage register", () => {
  async function gazetted(daysAgo: number, urgent = false) {
    const clerk = await user("clerk");
    const b = await intakeGazettedBill(clerk, input({ publishedAt: iso(-daysAgo), inputOpensAt: iso(-daysAgo), inputClosesAt: iso(-1) }));
    if (urgent) await db.bill.update({ where: { id: b.id }, data: { urgent: true } });
    return { clerk, b };
  }

  it("enforces 14 days between the Gazette and first reading", async () => {
    const { clerk, b } = await gazetted(10);
    await expect(recordStage(clerk, { billSlug: b.slug, stage: "first_reading", occurredAt: iso(0) })).rejects.toThrow(/at least 14 days/);
  });

  it("lets an urgent bill be read sooner", async () => {
    const { clerk, b } = await gazetted(10, true);
    await recordStage(clerk, { billSlug: b.slug, stage: "first_reading", occurredAt: iso(0), reference: "Votes and Proceedings No. 3" });
    const saved = await db.bill.findUniqueOrThrow({ where: { id: b.id } });
    expect(saved.stage).toBe("first_reading");
    expect(saved.firstReadingAt?.toISOString().slice(0, 10)).toBe(iso(0));
  });

  it("only moves forward, needs a committee, and tells followers", async () => {
    const { clerk, b } = await gazetted(30);
    const follower = await user();
    await db.follow.create({ data: { userId: follower.id, billId: b.id } });
    await recordStage(clerk, { billSlug: b.slug, stage: "first_reading", occurredAt: iso(-5) });
    await expect(recordStage(clerk, { billSlug: b.slug, stage: "public_input", occurredAt: iso(-4) })).rejects.toThrow(/only move forward/);
    await expect(recordStage(clerk, { billSlug: b.slug, stage: "committee", occurredAt: iso(-6) })).rejects.toThrow(/before the last recorded step/);
    await db.bill.update({ where: { id: b.id }, data: { committee: "" } });
    await expect(recordStage(clerk, { billSlug: b.slug, stage: "committee", occurredAt: iso(-4) })).rejects.toThrow(/Name the committee/);
    await recordStage(clerk, { billSlug: b.slug, stage: "committee", occurredAt: iso(-4), committee: "Committee on Communications" });
    await expect(recordStage(clerk, { billSlug: b.slug, stage: "report_laid", occurredAt: iso(3) })).rejects.toThrow(/once it has happened/);
    await expect(recordStage(clerk, { billSlug: b.slug, stage: "report_laid", occurredAt: iso(1) })).rejects.toThrow(/once it has happened/);
    const notes = await db.notification.findMany({ where: { userId: follower.id, type: "bill_updated" } });
    expect(notes.map((n) => n.title)).toEqual(expect.arrayContaining([expect.stringMatching(/First reading/), expect.stringMatching(/Committee/)]));
  });

  it("lets only one of two concurrent steps through", async () => {
    const { clerk, b } = await gazetted(30);
    const results = await Promise.allSettled([
      recordStage(clerk, { billSlug: b.slug, stage: "first_reading", occurredAt: iso(-5) }),
      recordStage(clerk, { billSlug: b.slug, stage: "committee", occurredAt: iso(-4), committee: "Committee on Communications" }),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.stageEvent.count({ where: { billId: b.id, stage: { in: ["first_reading", "committee"] } } })).toBe(1);
  });

  it("is for the Clerk only and ignores drafts", async () => {
    const { b } = await gazetted(30);
    await expect(recordStage(await user("speaker"), { billSlug: b.slug, stage: "first_reading", occurredAt: iso(-1) })).rejects.toThrow(/Only the Clerk/);
    const old = await bill();
    await db.bill.update({ where: { id: old.id }, data: { track: "draft", stage: "drafting" } });
    await expect(recordStage(await user("clerk"), { billSlug: old.slug, stage: "first_reading", occurredAt: iso(-1) })).rejects.toThrow(/not found/);
  });
});

describe("verifying MPs and offices", () => {
  it("lets the Clerk verify an MP and a Leader, and revoking the office removes the leader role", async () => {
    const clerk = await user("clerk");
    const hon = await user("citizen", { fullName: "Hon. Sample" });
    await verifyAffiliation(clerk, { userId: hon.id, kind: "mp", detail: "Sample North", extra: "minority" });
    expect(await isMP(hon)).toBe(true);
    const office = await verifyAffiliation(clerk, { userId: hon.id, kind: "office", detail: "minority_leader" });
    expect(await holdsOffice(hon, "minority_leader")).toBe(true);
    expect((await db.user.findUniqueOrThrow({ where: { id: hon.id } })).role).toBe("leader");
    await expect(verifyAffiliation(clerk, { userId: hon.id, kind: "mp", detail: "Sample North", extra: "minority" })).rejects.toThrow(/already holds/);
    await revokeAffiliation(clerk, office.id, "Changed office");
    expect((await db.user.findUniqueOrThrow({ where: { id: hon.id } })).role).toBe("citizen");
    expect(await isMP(hon)).toBe(true);
  });

  it("checks who may verify what", async () => {
    const clerk = await user("clerk");
    const p = await user();
    await expect(verifyAffiliation(await user("speaker"), { userId: p.id, kind: "mp", detail: "Sample", extra: "majority" })).rejects.toThrow(/Only the Clerk/);
    await expect(verifyAffiliation(clerk, { userId: p.id, kind: "cso", detail: "Sample Coalition" })).rejects.toThrow(/administrator/);
    await expect(verifyAffiliation(clerk, { userId: p.id, kind: "mp", detail: "Sample", extra: "nonsense" })).rejects.toThrow(/caucus/);
    await expect(verifyAffiliation(clerk, { userId: p.id, kind: "office", detail: "speaker" })).rejects.toThrow(/administrator/);
    await verifyAffiliation(await user("admin"), { userId: p.id, kind: "cso", detail: "Sample Coalition" });
  });
});

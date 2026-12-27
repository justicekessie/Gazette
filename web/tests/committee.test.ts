import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as C from "@/lib/services/committee";
import { bill, mpUser, reset, user } from "./fixtures";

beforeEach(reset);
const today = new Date().toISOString().slice(0, 10);

async function chairOf(committee: string) {
  const u = await mpUser("Hon. Chair", "minority");
  await db.affiliation.create({ data: { userId: u.id, kind: "office", detail: "committee_chair", extra: committee, verifiedAt: new Date() } });
  return u;
}

describe("Committee tools", () => {
  it("lets only the committee's chair (or the Clerk) record its work", async () => {
    const b = await bill({ open: false });
    await db.bill.update({ where: { id: b.id }, data: { committee: "Committee on Communications" } });
    const chair = await chairOf("Committee on Communications"), other = await chairOf("Committee on Health");
    await expect(C.recordCommitteeSitting(other, { committee: "Committee on Communications", date: today })).rejects.toThrow(/chair/);
    await C.recordCommitteeSitting(chair, { committee: "Committee on Communications", date: today, attendance: ["Hon. A", "Hon. B"], quorum: true, agenda: "Clauses 1 to 3" });
    await expect(C.recordHearing(other, { billSlug: b.slug, kind: "memorandum", fromName: "Open Data Coalition", summary: "Fees should go.", receivedAt: today })).rejects.toThrow(/chair/);
    await C.recordHearing(await user("clerk"), { billSlug: b.slug, kind: "memorandum", fromName: "Open Data Coalition", summary: "Fees would keep students and journalists out.", receivedAt: today });
    const r = (await C.reportRecord(b.slug))!;
    expect([r.sittings.length, r.hearings.length]).toEqual([1, 1]);
    const draft = C.compileReport(r);
    expect(draft).toMatch(/# Report of the Committee on Communications/);
    expect(draft).toMatch(/Open Data Coalition/);
    expect(draft).toMatch(/met 1 time/);
  });

  it("saves, signs off and freezes the report once laid", async () => {
    const b = await bill({ open: false });
    const clerk = await user("clerk");
    await expect(C.markReportReady(clerk, b.slug)).rejects.toThrow(/Save the report/);
    await C.saveReport(clerk, b.slug, C.compileReport((await C.reportRecord(b.slug))!));
    await C.markReportReady(clerk, b.slug);
    expect((await db.committeeReport.findUniqueOrThrow({ where: { billId: b.id } })).status).toBe("ready");
    await db.committeeReport.update({ where: { billId: b.id }, data: { status: "laid" } });
    await expect(C.saveReport(clerk, b.slug, "x".repeat(80))).rejects.toThrow(/laid/);
  });

  it("MPs declare their own interests", async () => {
    const b = await bill({ open: false });
    await expect(C.declareInterest(await user(), { billSlug: b.slug, note: "Director of a data company" })).rejects.toThrow(/Members of Parliament/);
    await C.declareInterest(await mpUser("Hon. Kofi"), { billSlug: b.slug, note: "Director of a data company" });
    expect((await C.reportRecord(b.slug))!.declarations[0].name).toBe("Hon. Kofi");
  });
});

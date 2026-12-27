import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as S from "@/lib/services/sittings";
import { bill, reset, user } from "./fixtures";

beforeEach(reset);
const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

describe("Sittings, Order Paper and Votes and Proceedings", () => {
  it("only the Clerk's Office builds Order Papers", async () => {
    await expect(S.createSitting(await user(), { date: ymd(new Date()) })).rejects.toThrow(/Office of the Clerk/);
  });

  it("records a bill taken at a sitting on the bill itself", async () => {
    const clerk = await user("clerk");
    const b = await bill({ open: false }); // at committee stage
    const s = await S.createSitting(clerk, { date: ymd(new Date(Date.now() - DAY)), meeting: "First Meeting" });
    await expect(S.createSitting(clerk, { date: ymd(new Date(Date.now() - DAY)) })).rejects.toThrow(/already a sitting/);
    await expect(S.addItem(clerk, s.id, { kind: "bill", billSlug: b.slug, stage: "committee" })).rejects.toThrow(/already at Committee/);
    const item = await S.addItem(clerk, s.id, { kind: "bill", billSlug: b.slug, stage: "report_laid" });
    await S.addItem(clerk, s.id, { kind: "statement", title: "Statement on flooding" });
    await S.publishOrderPaper(clerk, s.id);
    await expect(S.publishVotes(clerk, s.id)).rejects.toThrow(/every item/);
    await S.recordOutcome(clerk, item.id, { outcome: "taken" });
    const after = await db.bill.findUniqueOrThrow({ where: { id: b.id } });
    expect(after.stage).toBe("report_laid");
    const ev = await db.stageEvent.findFirstOrThrow({ where: { billId: b.id } });
    expect(ev.reference).toMatch(/Votes and Proceedings/);
    await expect(S.removeItem(clerk, item.id)).rejects.toThrow(/recorded outcome/);
    const other = (await db.orderPaperItem.findMany({ where: { sittingId: s.id, kind: "statement" } }))[0];
    await S.recordOutcome(clerk, other.id, { outcome: "deferred", note: "Member absent" });
    await S.publishVotes(clerk, s.id);
    await expect(S.recordOutcome(clerk, other.id, { outcome: "taken" })).rejects.toThrow(/published/);
    expect((await S.sittingsList({ publicOnly: true }))[0].votesPublishedAt).not.toBeNull();
  });

  it("will not record a sitting that has not happened", async () => {
    const clerk = await user("clerk");
    const b = await bill({ open: false });
    const s = await S.createSitting(clerk, { date: ymd(new Date(Date.now() + 3 * DAY)) });
    const item = await S.addItem(clerk, s.id, { kind: "bill", billSlug: b.slug, stage: "report_laid" });
    await expect(S.recordOutcome(clerk, item.id, { outcome: "taken" })).rejects.toThrow(/taken place/);
  });

  it("laying the committee report moves the bill, and assent needs authentication first", async () => {
    const clerk = await user("clerk");
    const b = await bill({ open: false });
    await S.layPaper(clerk, { billSlug: b.slug, kind: "committee_report", title: "Report of the Committee", laidBy: "Chair", laidAt: ymd(new Date()) });
    expect((await db.bill.findUniqueOrThrow({ where: { id: b.id } })).stage).toBe("report_laid");
    await expect(S.authenticateBill(clerk, b.slug)).rejects.toThrow(/passed bill/);
    await db.bill.update({ where: { id: b.id }, data: { stage: "passed" } });
    await expect(S.recordAssent(clerk, b.slug, { assentedAt: ymd(new Date()), actNumber: "Act 1120" })).rejects.toThrow(/Authenticate/);
    await S.authenticateBill(clerk, b.slug);
    await expect(S.recordAssent(clerk, b.slug, { assentedAt: ymd(new Date()), actNumber: "soon" })).rejects.toThrow(/number/);
    await S.recordAssent(clerk, b.slug, { assentedAt: ymd(new Date()), actNumber: "Act 1120" });
    const done = await db.bill.findUniqueOrThrow({ where: { id: b.id } });
    expect([done.stage, done.actNumber]).toEqual(["assent", "Act 1120"]);
  });
});

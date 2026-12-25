import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as Sp from "@/lib/services/speaker";
import { verifyAffiliation } from "@/lib/services/clerk";
import { bill, mpUser, reset, user } from "./fixtures";

beforeEach(reset);
const DAY = 86_400_000;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

describe("The Chair", () => {
  it("records rulings, searchable by anyone", async () => {
    await expect(Sp.recordRuling(await user(), { date: ymd(new Date()), title: "On points of order", body: "x".repeat(40) })).rejects.toThrow(/Speaker/);
    await Sp.recordRuling(await user("speaker"), { date: ymd(new Date()), title: "Admissibility of amendments", body: "An amendment at the Consideration Stage must be relevant to the clause.", tags: "amendments, Consideration Stage" });
    expect((await Sp.rulings("consideration"))[0].tags).toEqual(["amendments", "Consideration Stage"]);
    expect(await Sp.rulings("taxation")).toEqual([]);
  });

  it("grants more time and moves the report deadline", async () => {
    const b = await bill({ open: false });
    const speaker = await user("speaker"), clerk = await user("clerk");
    await Sp.setReportDeadline(speaker, b.slug, ymd(new Date(Date.now() + 7 * DAY)));
    await expect(Sp.requestExtension(await user(), b.slug, { newDueAt: ymd(new Date(Date.now() + 20 * DAY)), reason: "Many memoranda arrived late." })).rejects.toThrow(/chair/);
    await expect(Sp.requestExtension(clerk, b.slug, { newDueAt: ymd(new Date(Date.now() + 3 * DAY)), reason: "Many memoranda arrived late." })).rejects.toThrow(/after the current deadline/);
    const r = await Sp.requestExtension(clerk, b.slug, { newDueAt: ymd(new Date(Date.now() + 20 * DAY)), reason: "Many memoranda arrived late." });
    await Sp.decideExtension(speaker, r.id, true);
    expect(ymd((await db.bill.findUniqueOrThrow({ where: { id: b.id } })).reportDueAt!)).toBe(ymd(new Date(Date.now() + 20 * DAY)));
    await expect(Sp.decideExtension(speaker, r.id, false)).rejects.toThrow(/already/);
  });

  it("admits notices only from MPs, and declining needs a reason", async () => {
    await expect(Sp.giveNotice(await user(), { kind: "question", title: "Data portal", text: "To ask the Minister when the portal will open." })).rejects.toThrow(/Members/);
    const n = await Sp.giveNotice(await mpUser(), { kind: "question", title: "Data portal", text: "To ask the Minister when the National Open Data Portal will open." });
    const speaker = await user("speaker");
    await expect(Sp.decideNotice(speaker, n.id, false)).rejects.toThrow(/reason/);
    await Sp.decideNotice(speaker, n.id, true);
    expect((await Sp.notices({ status: "admitted" })).map((x) => x.title)).toEqual(["Data portal"]);
  });

  it("verifying a Deputy Speaker gives them the Speaker's desk", async () => {
    const dep = await mpUser("Hon. Deputy");
    await verifyAffiliation(await user("clerk"), { userId: dep.id, kind: "office", detail: "first_deputy_speaker" });
    expect((await db.user.findUniqueOrThrow({ where: { id: dep.id } })).role).toBe("speaker");
  });
});

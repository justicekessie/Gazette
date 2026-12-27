import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import * as B from "@/lib/services/business-committee";
import { mpUser, reset, user } from "./fixtures";

beforeEach(reset);
const STATEMENT = "BUSINESS STATEMENT\nFor the week beginning Monday\n\nMotions: Second reading of a bill.";

async function leader(caucus: "majority" | "minority") {
  const u = await mpUser(`Hon. ${caucus} Leader`, caucus);
  await db.affiliation.create({ data: { userId: u.id, kind: "office", detail: `${caucus}_leader`, verifiedAt: new Date() } });
  await db.user.update({ where: { id: u.id }, data: { role: "leader" } });
  return db.user.findUniqueOrThrow({ where: { id: u.id } });
}

describe("Business Committee", () => {
  it("needs both Leaders to agree, and an edit resets agreement", async () => {
    const maj = await leader("majority"), min = await leader("minority");
    await B.saveStatement(maj, "2027-01-06", STATEMENT); // a Wednesday: stored under its Monday
    expect((await B.statementFor("2027-01-04"))!.status).toBe("draft");
    expect((await B.agreeStatement(maj, "2027-01-04")).both).toBe(false);
    await expect(B.publishStatement(maj, "2027-01-04")).rejects.toThrow(/Both Leaders/);
    await B.saveStatement(min, "2027-01-04", STATEMENT + "\nStatements.");
    expect((await B.statementFor("2027-01-04"))!.agreedBy).toEqual([]);
    await B.agreeStatement(maj, "2027-01-04");
    expect((await B.agreeStatement(min, "2027-01-04")).both).toBe(true);
    await expect(B.publishStatement(min, "2027-01-04")).rejects.toThrow(/Majority Leader/);
    await B.publishStatement(maj, "2027-01-04");
    await expect(B.saveStatement(maj, "2027-01-04", STATEMENT)).rejects.toThrow(/published/);
    expect((await B.publishedStatements())[0].weekOf).toBe("2027-01-04");
  });

  it("knows the backbench week", () => {
    expect(B.hasBackbenchSlot(B.mondayOf("2027-01-25"))).toBe(true); // Wed 27 Jan is the last Wednesday
    expect(B.hasBackbenchSlot(B.mondayOf("2027-01-18"))).toBe(false);
  });

  it("keeps whip notices inside the caucus", async () => {
    const maj = await leader("majority");
    await expect(B.issueWhip(await user(), { weekOf: "2027-01-04", text: "All Members present on Wednesday." })).rejects.toThrow(/caucus leader/);
    await B.issueWhip(maj, { weekOf: "2027-01-04", text: "All Members present for the division on Wednesday." });
    expect((await B.whipsFor(await mpUser("Hon. Back", "majority"))).notices).toHaveLength(1);
    expect((await B.whipsFor(await mpUser("Hon. Other", "minority"))).notices).toHaveLength(0);
    expect((await B.whipsFor(await user())).caucus).toBeNull();
  });
});

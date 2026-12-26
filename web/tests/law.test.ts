import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { db } from "@/lib/db";
import * as L from "@/lib/services/law";
import { reset, user } from "./fixtures";

beforeEach(reset);
const doc = JSON.parse(readFileSync("data/law/constitution-1992.json", "utf8")) as L.LawDoc;

describe("The Constitution in the law library", () => {
  it("has every article, chapter and schedule from the source", () => {
    const count = (k: string) => doc.provisions.filter((p) => p.kind === k).length;
    expect([count("chapter"), count("article"), count("schedule")]).toEqual([26, 299, 2]);
    const a108 = doc.provisions.find((p) => p.eid === "art_108")!;
    expect(a108.heading).toBe("SETTLEMENT OF FINANCIAL MATTERS");
    expect(a108.blocks.map((b) => b.label)).toEqual([null, "a", "i", "ii", "iii", "iv", "b"]);
    expect(doc.provisions.find((p) => p.eid === "chp_5")!.heading).toBe("FUNDAMENTAL HUMAN RIGHTS AND FREEDOMS");
  });

  it("imports once, stays private until a librarian publishes it", async () => {
    const first = await L.importLaw(doc);
    expect(first.created).toBe(true);
    expect((await L.importLaw(doc)).created).toBe(false);
    expect(await L.lawText("constitution")).toBeNull();
    expect((await L.lawText("constitution", { preview: true }))!.version.status).toBe("pending");
    await expect(L.publishLawVersion(await user(), first.versionId, "Checked against the official print.")).rejects.toThrow(/Office of the Clerk/);
    const clerk = await user("clerk");
    await expect(L.publishLawVersion(clerk, first.versionId, "ok")).rejects.toThrow(/what you checked/);
    await L.publishLawVersion(clerk, first.versionId, "Checked in full against the official print.");
    const pub = (await L.lawText("constitution"))!;
    expect(pub.version.reviewedByName).toBeTruthy();
    expect((await L.constitutionArticles()).length).toBe(299);
  });

  it("records corrections against the official print and shows them", async () => {
    const { versionId } = await L.importLaw(doc);
    const clerk = await user("clerk");
    const a110 = doc.provisions.find((p) => p.eid === "art_110")!;
    const i = a110.blocks.findIndex((b) => b.text.includes("vacancy hot filled"));
    expect(i).toBeGreaterThanOrEqual(0);
    await L.correctLawText(clerk, { versionId, eid: "art_110", blockIndex: i, text: a110.blocks[i].text.replace("hot filled", "not filled"), note: "Official print: 'not filled'." });
    const t = (await L.lawText("constitution", { preview: true }))!;
    expect(t.provisions.find((p) => p.eid === "art_110")!.blocks[i].text).toContain("vacancy not filled");
    expect(t.corrections).toHaveLength(1);
    expect(await db.lawCorrection.count()).toBe(1);
  });

  it("searches the text", async () => {
    const { versionId } = await L.importLaw(doc);
    await L.publishLawVersion(await user("clerk"), versionId, "Checked in full against the official print.");
    const hits = await L.searchLaw("constitution", "Consolidated Fund");
    expect(hits.length).toBeGreaterThan(5);
    expect(hits.some((h) => h.eid === "art_108")).toBe(true);
  });
});

describe("Acts in the law library", () => {
  const load = (f: string) => JSON.parse(readFileSync(f, "utf8")) as L.LawDoc;
  const sections = (d: L.LawDoc) => d.provisions.filter((p) => p.kind === "section" && p.parent !== "sch").map((p) => Number(p.num));
  it("has every section of the Data Protection Act, 2012 (Act 843)", () => {
    const d = load("data/law/data-protection-act-2012.json");
    expect(sections(d)).toEqual(Array.from({ length: 99 }, (_, i) => i + 1));
    expect(d.provisions.filter((p) => p.kind === "part")).toHaveLength(12);
    expect(d.provisions.find((p) => p.eid === "sec_17")!.blocks.map((b) => b.label)).toEqual([null, "a", "b", "c", "d", "e", "f", "g", "h"]);
    expect(d.version.sourceNote).toMatch(/section 61/);
  });
  it("has every section of the Right to Information Act, 2019 (Act 989), including 83, and its Schedule", () => {
    const d = load("data/law/right-to-information-act-2019.json");
    expect(sections(d)).toEqual(Array.from({ length: 86 }, (_, i) => i + 1));
    expect(d.provisions.find((p) => p.eid === "sec_83")!.heading).toBe("Regulations");
    expect(d.provisions.filter((p) => p.parent === "sch").map((p) => p.num)).toEqual(["A", "B"]);
  });
  it("imports an Act for review like any other law", async () => {
    const { versionId, created } = await L.importLaw(load("data/law/right-to-information-act-2019.json"));
    expect(created).toBe(true);
    await L.publishLawVersion(await user("clerk"), versionId, "Checked against the Government Gazette print.");
    expect(await L.publishedActs()).toEqual({ "989": "right-to-information-act" });
    expect((await L.searchLaw("right-to-information-act", "information officer")).length).toBeGreaterThan(0);
  });
});

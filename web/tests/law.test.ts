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
    expect(d.version.reviewNotes).toContainEqual(expect.objectContaining({ section: "61" }));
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

describe("The Office of the Special Prosecutor Act", () => {
  const d = JSON.parse(readFileSync("data/law/office-of-the-special-prosecutor-act-2017.json", "utf8")) as L.LawDoc;
  it("has all 81 sections, its 11 group headings and both oaths", () => {
    const secs = d.provisions.filter((p) => p.kind === "section" && p.parent !== "sch").map((p) => Number(p.num));
    expect(secs).toEqual(Array.from({ length: 81 }, (_, i) => i + 1));
    expect(d.provisions.filter((p) => p.kind === "part")).toHaveLength(11);
    expect(d.provisions.filter((p) => p.parent === "sch").map((p) => p.num)).toEqual(["A", "B"]);
    expect(d.provisions.every((p) => p.kind !== "section" || p.heading)).toBe(true);
  });
  it("labels the Board's members (a) to (i), whatever OCR read", () => {
    const s5 = d.provisions.find((p) => p.eid === "sec_5")!;
    expect(s5.blocks.filter((b) => b.level === 2).slice(0, 9).map((b) => b.label)).toEqual(["a", "b", "c", "d", "e", "f", "g", "h", "i"]);
    expect(d.version.sourceNote).toMatch(/OCR/);
  });
  it("reads sub-paragraphs OCR printed as (1) and leaves no running heads in the text", () => {
    const s13 = d.provisions.find((p) => p.eid === "sec_13")!;
    expect(s13.blocks.map((b) => b.label).slice(0, 9)).toEqual(["1", "a", "b", "i", "ii", "c", "i", "ii", "d"]);
    expect(d.provisions.some((p) => p.blocks.some((b) => /Prosecutor Act, 2017|Act 959/.test(b.text)))).toBe(false);
  });
  it("lists review points by section, and notes the page the scan repeats", () => {
    const notes = d.version.reviewNotes!;
    expect(notes.some((n) => n.section === null && /repeats a page/.test(n.text))).toBe(true);
    expect(notes.filter((n) => n.section !== null).every((n) => Number(n.section) >= 1 && Number(n.section) <= 81)).toBe(true);
  });
  it("lets a librarian correct a heading", async () => {
    const { versionId } = await L.importLaw(d);
    const clerk = await user("clerk");
    await L.correctLawText(clerk, { versionId, eid: "part_3", blockIndex: -1, text: "Administrative and Financial Provisions", note: "Official print, arrangement of sections." });
    const t = (await L.lawText("office-of-the-special-prosecutor-act", { preview: true }))!;
    expect(t.provisions.find((p) => p.eid === "part_3")!.heading).toBe("Administrative and Financial Provisions");
    expect(t.corrections[0]).toMatchObject({ blockIndex: -1, after: "Administrative and Financial Provisions" });
  });
});

describe("Re-reading a source", () => {
  const doc = JSON.parse(readFileSync("data/law/right-to-information-act-2019.json", "utf8")) as L.LawDoc;
  const better = { ...doc, provisions: doc.provisions.map((p) => (p.eid === "sec_1" ? { ...p, heading: "Right of access to information (re-read)" } : p)) };
  it("refreshes a version still waiting for review, but not one that has corrections or is published", async () => {
    const { versionId } = await L.importLaw(doc);
    expect(await L.importLaw(better)).toMatchObject({ created: false, refreshed: true, versionId });
    expect((await L.lawText("right-to-information-act", { preview: true }))!.provisions.find((p) => p.eid === "sec_1")!.heading).toMatch(/re-read/);
    await L.correctLawText(await user("clerk"), { versionId, eid: "sec_1", blockIndex: 0, text: "A person has the right to information, subject to this Act.", note: "Testing the refresh rule." });
    expect(await L.importLaw(doc)).toMatchObject({ refreshed: false });
  });
});

describe("The Public Procurement Act, as amended", () => {
  const d = JSON.parse(readFileSync("data/law/public-procurement-act-2003.json", "utf8")) as L.LawDoc;
  const secs = d.provisions.filter((p) => p.kind === "section" && p.parent !== "sch");
  it("reaches section 99, keeps the sections Act 914 inserted, and its nine Parts", () => {
    expect(secs.at(-1)!.num).toBe("99");
    expect(secs.map((p) => p.num)).toEqual(expect.arrayContaining(["20A", "20G", "22A", "83A"]));
    expect(d.provisions.filter((p) => p.kind === "part").map((p) => p.num)).toEqual(["One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"]);
  });
  it("lists the sections it could not find, instead of hiding them", () => {
    const missing = d.version.reviewNotes!.filter((n) => /was not found/.test(n.text)).map((n) => String(n.section));
    for (const m of missing) expect(secs.some((p) => p.num === m)).toBe(false);
  });
  it("keeps the reprint's amendment notes, and points to the print for threshold tables", () => {
    const s4 = d.provisions.find((p) => p.eid === "sec_4")!;
    expect(s4.history).toContainEqual(expect.objectContaining({ text: expect.stringMatching(/substituted by section 3 .*Act 914/) }));
    expect(d.provisions.find((p) => p.eid === "part_2")!.history![0]).toMatch(/This Part was substituted/);
    expect(d.provisions.find((p) => p.eid === "sch__second")!.blocks[0].text).toMatch(/printed as a table/);
  });
  it("labels the sub-paragraphs of section 20A in order", () => {
    expect(d.provisions.find((p) => p.eid === "sec_20A")!.blocks.map((b) => b.label)).toEqual(["1", "a", "b", "c", "d", "i", "ii", "2"]);
  });
  it("stores the notes when imported", async () => {
    await L.importLaw(d);
    const t = (await L.lawText("public-procurement-act", { preview: true }))!;
    expect(t.provisions.find((p) => p.eid === "sec_4")!.history[0].text).toMatch(/Act 914/);
    expect(t.version.reviewNotes.length).toBe(d.version.reviewNotes!.length);
  });
});

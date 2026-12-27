import { describe, expect, it, beforeEach } from "vitest";
import { renderReportPdf } from "@/lib/report/pdf";
import { billReport, type BillReport } from "@/lib/services/report";
import { bill, reset } from "./fixtures";

/**
 * The PDF is built from whatever the record holds, and a throw here reaches the reader as a failed
 * report. These push the shapes real bills produce — a bill with nothing in it, a clause the length of
 * a chapter, votes that are all zero, Ghanaian letters the standard PDF fonts do not carry — through
 * the renderer, because production hit a render failure that seeded data never reproduced.
 */

let base: BillReport;
beforeEach(async () => {
  await reset();
  const b = await bill();
  base = (await billReport(b.slug, null))!;
});

const render = (r: BillReport) => renderReportPdf(r).then((buf) => buf.subarray(0, 5).toString());

describe("the report PDF survives the record as it really is", () => {
  it("renders a bill with no input at all", async () => {
    await expect(render(base)).resolves.toBe("%PDF-");
  });

  it("renders a bill with no clauses", async () => {
    await expect(render({ ...base, clauses: [] })).resolves.toBe("%PDF-");
  });

  it("renders a clause longer than a page", async () => {
    const long = "A public institution shall publish every dataset it holds in an open format. ".repeat(400);
    await expect(render({ ...base, clauses: base.clauses.map((c) => ({ ...c, text: long })) })).resolves.toBe("%PDF-");
  });

  it("renders votes that are all zero, and a split that is entirely null", async () => {
    const votes = { clauseKey: base.clauses[0].key, num: 1, heading: "Duty to publish", total: 0, support: 0, oppose: 0, unsure: 0, suppressed: false, flagged: null, regions: [], other: null, hiddenRegions: 0 };
    const nulls = { ...votes, support: null, oppose: null, unsure: null };
    await expect(render({ ...base, clauses: base.clauses.map((c, i) => ({ ...c, votes: i ? nulls : votes })) })).resolves.toBe("%PDF-");
  });

  it("renders themes and quotes that are empty strings", async () => {
    const themes = { themes: [{ id: "t1", label: "", summary: "", people: 0, grouping: null, edited: false, quotes: [] }], smaller: 0 };
    await expect(render({ ...base, clauses: base.clauses.map((c) => ({ ...c, themes })) })).resolves.toBe("%PDF-");
  });

  it("renders Ghanaian letters, emoji and right-to-left text the standard fonts do not carry", async () => {
    const odd = "Ɛkɔm de wɔn · ŋkɔso · 🇬🇭 👍 · مرحبا · 中文 · \u0000\u001b";
    await expect(render({
      ...base,
      bill: { ...base.bill, title: odd, sponsor: odd, committee: odd },
      overview: { text: odd, stale: false, engine: "openai" },
      clauses: base.clauses.map((c) => ({ ...c, heading: odd, text: odd })),
    })).resolves.toBe("%PDF-");
  });

  it("renders a title and headings long enough to fill a page on their own", async () => {
    const huge = "Bill ".repeat(2000);
    await expect(render({ ...base, bill: { ...base.bill, title: huge }, clauses: base.clauses.map((c) => ({ ...c, heading: huge })) })).resolves.toBe("%PDF-");
  });

  it("renders a theme summary and a proposal quote longer than a page, inside blocks that do not wrap", async () => {
    const long = "People said the thirty-day limit is far too long for a district office to answer. ".repeat(300);
    const themes = { themes: [{ id: "t1", label: long, summary: long, people: 12, grouping: "ai" as const, edited: false, quotes: [long] }], smaller: 0 };
    const top = [{ type: "amend" as const, status: "under_review", supportCount: 3, reason: long, text: long, reply: long }];
    await expect(render({ ...base, clauses: base.clauses.map((c) => ({ ...c, themes, top })) })).resolves.toBe("%PDF-");
  });

  it("renders many clauses, themes and proposals at once", async () => {
    const clause = base.clauses[0];
    const themes = { themes: Array.from({ length: 6 }, (_, i) => ({ id: `t${i}`, label: `Concern ${i}`, summary: "People want the fee removed.", people: 11 + i, grouping: "ai" as const, edited: false, quotes: ["The fee should go."] })), smaller: 2 };
    const top = Array.from({ length: 3 }, () => ({ type: "insert" as const, status: "adopted", supportCount: 9, reason: "Add a duty to answer.", text: "A person may request a dataset.", reply: "Accepted." }));
    const clauses = Array.from({ length: 120 }, (_, i) => ({ ...clause, key: `s${i}`, num: i + 1, themes, top }));
    await expect(render({ ...base, clauses })).resolves.toBe("%PDF-");
  }, 60_000);
});

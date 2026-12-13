import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { editTheme, groupThemes, publishClauseThemes, publishedThemes, setThemeStatus, themeWorkspace, type Grouper } from "@/lib/services/themes";
import { groupByKeywords, keywords } from "@/lib/themes/keywords";
import { billReport } from "@/lib/services/report";
import { billView } from "@/lib/queries";
import { renderReportPdf } from "@/lib/report/pdf";
import { publicRecord } from "@/lib/services/audit";
import { bill, reset, user } from "./fixtures";

const key = vi.hoisted(() => ({ configured: false }));
vi.mock("@/lib/ai/openai", async (orig) => {
  const real = await orig<typeof import("@/lib/ai/openai")>();
  return { ...real, openaiConfigured: () => key.configured };
});

beforeEach(async () => { await reset(); key.configured = false; });

type B = Awaited<ReturnType<typeof bill>>;
const clauseOf = async (b: B, k: string) => (await db.clause.findUniqueOrThrow({ where: { billId_key: { billId: b.id, key: k } } }));

/** n citizens each proposing on clause s2 (fees), plus m giving a reason with a vote. */
async function input(b: B, n: number, reason: (i: number) => string, opts: { votes?: number; voteReason?: string } = {}) {
  const c = await clauseOf(b, "s2");
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const u = await user();
    const p = await db.proposal.create({ data: { billId: b.id, clauseId: c.id, authorId: u.id, type: "amend", text: "No fee shall be charged.", reason: reason(i), supportCount: i % 3 } });
    ids.push(p.id);
  }
  for (let i = 0; i < (opts.votes ?? 0); i++) {
    const u = await user();
    await db.clauseVote.create({ data: { billId: b.id, clauseId: c.id, userId: u.id, stance: "oppose", reason: opts.voteReason ?? "Fees shut poor people out of public data." } });
  }
  return { clause: c, ids };
}

describe("keyword grouping (no AI)", () => {
  it("stems and drops filler words", () => {
    expect([...keywords("The fees are charging people too much; FEES should go")]).toEqual(expect.arrayContaining(["fee", "charg"]));
    expect(keywords("the and should clause")).toEqual(new Set());
  });

  it("groups comments by the keyword most of them share, and puts the rest in Other", () => {
    const items = [
      ...Array.from({ length: 4 }, (_, i) => ({ id: `f${i}`, text: `Remove the fees ${i}, fees block access`, weight: i, quotable: true })),
      ...Array.from({ length: 3 }, (_, i) => ({ id: `d${i}`, text: `Ninety days is a long delay ${i}`, weight: 0, quotable: true })),
      { id: "x", text: "Completely unrelated remark about weather", weight: 0, quotable: false },
    ];
    const g = groupByKeywords(items);
    expect(g[0].itemIds.sort()).toEqual(["f0", "f1", "f2", "f3"]);
    expect(g[0].label).toContain("fee");
    expect(g.find((t) => t.itemIds.includes("d0"))!.itemIds).toHaveLength(3);
    expect(g.at(-1)).toMatchObject({ label: "Other comments", itemIds: ["x"], quoteIds: ["x"] });
    // Every item is in exactly one theme; quotable items are preferred as examples.
    expect(g.flatMap((t) => t.itemIds).sort()).toEqual(items.map((i) => i.id).sort());
    expect(g[0].quoteIds[0]).toBe("f3");
  });
});

describe("theme grouping and review", () => {
  it("only moderators, drafters, sponsors and the Clerk's Office can group and review", async () => {
    const b = await bill();
    await input(b, 6, (i) => `Fees should be removed, comment ${i}`);
    const [citizen, mod, clerk, drafter] = [await user(), await user("moderator"), await user("clerk"), await user()];
    await db.appointment.create({ data: { userId: drafter.id, billId: b.id, appointedById: clerk.id, expiresAt: new Date(Date.now() + 86_400_000) } });
    await expect(themeWorkspace(citizen, b.slug)).rejects.toThrow(/moderators, the bill's drafters/);
    await expect(groupThemes(citizen, b.slug, "stale")).rejects.toThrow(/moderators/);
    for (const u of [mod, clerk, drafter]) await expect(themeWorkspace(u, b.slug)).resolves.toMatchObject({ slug: b.slug });
    expect((await billView(b.slug, mod))!.canManageThemes).toBe(true);
    expect((await billView(b.slug, citizen))!.canManageThemes).toBe(false);
  });

  it("without a key groups by keyword into drafts that stay private until published", async () => {
    const b = await bill();
    await input(b, 12, (i) => `The access fees are too high for students, view ${i}.`, { votes: 2 });
    const mod = await user("moderator");
    const r = await groupThemes(mod, b.slug, "stale");
    expect(r).toMatchObject({ clauses: 1, engine: "keywords" });
    const ws = await themeWorkspace(mod, b.slug);
    const s2 = ws.clauses.find((c) => c.key === "s2")!;
    expect(s2).toMatchObject({ input: 14, people: 14, voteReasons: 2, newSince: 0 });
    expect(s2.themes.every((t) => t.status === "draft" && t.engine === "keywords")).toBe(true);
    // Moderators cannot read vote reasons, so none are shown to them as quotes.
    expect(s2.themes.flatMap((t) => t.quotes).some((q) => q.kind === "vote")).toBe(false);

    expect((await billView(b.slug, null))!.themes).toEqual({});
    expect(await publishClauseThemes(mod, b.slug, "s2")).toBeGreaterThan(0);
    const v = (await billView(b.slug, null))!;
    expect(v.themes.s2.themes[0]).toMatchObject({ grouping: "auto", people: 12 });

    // Nothing new: "stale" leaves it alone.
    expect(await groupThemes(mod, b.slug, "stale")).toMatchObject({ clauses: 0 });
    // Too little input on a clause is refused when asked directly.
    await expect(groupThemes(mod, b.slug, { clause: "s1" })).rejects.toThrow(/Grouping starts at 5/);
  });

  it("AI themes: small groups hidden in public, vote reasons counted but never quoted, quotes drop out when removed", async () => {
    const b = await bill();
    const { ids } = await input(b, 12, (i) => (i < 10 ? `Charging for data defeats the purpose of openness (${i}).` : `Institutions need the fee income to cover costs (${i}).`), { votes: 3, voteReason: "Secret reason from a voter about fees." });
    const clerk = await user("clerk");
    const ai = vi.fn<Grouper>(async (_ctx, items) => {
      const fee = items.filter((i) => /defeats|Secret/.test(i.text));
      const cost = items.filter((i) => /income/.test(i.text));
      return [
        // The model picks a vote reason first; it must never be quoted publicly.
        { label: "Remove fees for open data", summary: "People say charging defeats openness.", itemIds: fee.map((i) => i.id), quoteIds: [fee.find((i) => !i.quotable)!.id, fee[0].id] },
        { label: "Keep fees to cover costs", summary: "Some say institutions need the income.", itemIds: cost.map((i) => i.id), quoteIds: [cost[0].id] },
      ];
    });
    const r = await groupThemes(clerk, b.slug, { clause: "s2" }, ai);
    expect(r).toMatchObject({ clauses: 1, themes: 2 });
    // Only text goes to the AI: no names, ids of people, or regions.
    const sent = ai.mock.calls[0][1];
    expect(JSON.stringify(sent)).not.toMatch(/Ashanti/);

    const ws = await themeWorkspace(clerk, b.slug);
    const [fees, costs] = ws.clauses.find((c) => c.key === "s2")!.themes;
    expect(fees).toMatchObject({ label: "Remove fees for open data", people: 13, items: 13, engine: "openai", publicOk: true });
    expect(costs).toMatchObject({ people: 2, publicOk: false });
    // The Clerk's Office may read vote reasons, so sees that quote here, marked as private.
    expect(fees.quotes.map((q) => q.kind)).toContain("vote");

    await editTheme(clerk, b.slug, fees.id, { label: "Make open data free", summary: "Charging defeats the purpose of open data." }, true);
    await setThemeStatus(clerk, b.slug, costs.id, "published");
    let pub = await publishedThemes(b.id);
    const s2 = pub.byClause.get("s2")!;
    expect(s2.themes).toHaveLength(1);
    expect(s2.smaller).toBe(1);
    expect(s2.themes[0]).toMatchObject({ label: "Make open data free", edited: true, people: 13 });
    expect(s2.themes[0].quotes).toEqual([expect.stringContaining("defeats the purpose")]);
    expect(JSON.stringify(pub)).not.toContain("Secret reason");

    // A removed proposal is no longer quoted.
    await db.proposal.update({ where: { id: ids[0] }, data: { moderation: "removed" } });
    pub = await publishedThemes(b.id);
    expect(pub.byClause.get("s2")!.themes[0].quotes).toEqual([]);

    // Publishing is on the public record; grouping and editing are not.
    const rec = await publicRecord({});
    expect(rec.map((e) => e.action)).toContain("theme.publish");
    expect(rec.map((e) => e.action)).not.toContain("theme.group");
  });

  it("regrouping keeps a reviewer's newer edit if the AI was slow", async () => {
    const b = await bill();
    await input(b, 6, (i) => `Fees are a barrier ${i}`);
    const mod = await user("moderator");
    await groupThemes(mod, b.slug, { clause: "s2" });
    const t = (await themeWorkspace(mod, b.slug)).clauses.find((c) => c.key === "s2")!.themes[0];
    const slow: Grouper = async (_c, items) => {
      await editTheme(mod, b.slug, t.id, { label: "Edited while the AI ran", summary: "" });
      return [{ label: "AI", summary: "", itemIds: items.map((i) => i.id), quoteIds: [] }];
    };
    expect(await groupThemes(mod, b.slug, { clause: "s2" }, slow)).toMatchObject({ clauses: 0, skipped: 1 });
    expect((await db.theme.findUnique({ where: { id: t.id } }))!.label).toBe("Edited while the AI ran");
  });

  it("the MP report lists published themes and renders", async () => {
    const b = await bill();
    await input(b, 11, (i) => `Fees exclude ordinary citizens from data, ${i}.`);
    const clerk = await user("clerk");
    await groupThemes(clerk, b.slug, { clause: "s2" }, async (_c, items) => [{ label: "Remove fees", summary: "Fees exclude citizens.", itemIds: items.map((i) => i.id), quoteIds: [items[0].id] }]);
    await publishClauseThemes(clerk, b.slug, "s2");
    const r = (await billReport(b.slug, null))!;
    expect(r.themes).toEqual([{ label: "Remove fees", people: 11, clause: "2. Fees", grouping: "ai" }]);
    expect(r.clauses.find((c) => c.key === "s2")!.themes.themes[0].quotes[0]).toContain("Fees exclude");
    const pdf = await renderReportPdf(r);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("counts people now: withdrawn votes and removed input lower the count and can hide a theme", async () => {
    const b = await bill();
    const { clause, ids } = await input(b, 8, (i) => `Fees exclude people ${i}`, { votes: 3 });
    const clerk = await user("clerk");
    await groupThemes(clerk, b.slug, { clause: "s2" }, async (_c, items) => [{ label: "Remove fees", summary: "", itemIds: items.map((i) => i.id), quoteIds: [] }]);
    await publishClauseThemes(clerk, b.slug, "s2");
    expect((await publishedThemes(b.id)).byClause.get("s2")!.themes[0].people).toBe(11);
    // Two voters withdraw: 9 people left, so the theme is no longer shown in public.
    const votes = await db.clauseVote.findMany({ where: { clauseId: clause.id }, take: 2 });
    await db.clauseVote.deleteMany({ where: { id: { in: votes.map((v) => v.id) } } });
    let pub = await publishedThemes(b.id);
    expect(pub.byClause.get("s2")).toEqual({ themes: [], smaller: 1 });
    expect(pub.top).toEqual([]);
    const ws = await themeWorkspace(clerk, b.slug);
    expect(ws.clauses.find((c) => c.key === "s2")!.themes[0]).toMatchObject({ people: 9, items: 9, publicOk: false });
    // A removed proposal stops counting too.
    await db.proposal.update({ where: { id: ids[0] }, data: { moderation: "removed" } });
    pub = await publishedThemes(b.id);
    expect((await themeWorkspace(clerk, b.slug)).clauses.find((c) => c.key === "s2")!.themes[0].people).toBe(8);
  });

  it("does not put the name of a theme too small to show on the public record", async () => {
    const b = await bill();
    await input(b, 6, (i) => `Private worry number ${i}`);
    const clerk = await user("clerk");
    await groupThemes(clerk, b.slug, { clause: "s2" }, async (_c, items) => [{ label: "Sensitive small concern", summary: "", itemIds: items.map((i) => i.id), quoteIds: [] }]);
    const t = (await themeWorkspace(clerk, b.slug)).clauses.find((c) => c.key === "s2")!.themes[0];
    await setThemeStatus(clerk, b.slug, t.id, "published");
    await setThemeStatus(clerk, b.slug, t.id, "draft");
    await editTheme(clerk, b.slug, t.id, { label: "Renamed small concern", summary: "" }, true);
    const rec = await publicRecord({});
    expect(rec.filter((e) => e.action.startsWith("theme.")).length).toBe(3);
    expect(JSON.stringify(rec)).not.toMatch(/small concern/);
  });

  it("input that arrives while grouping runs still counts as new afterwards", async () => {
    const b = await bill();
    const { clause } = await input(b, 6, (i) => `Fees are a barrier ${i}`);
    const mod = await user("moderator");
    const late = await user();
    await groupThemes(mod, b.slug, { clause: "s2" }, async (_c, items) => {
      await db.proposal.create({ data: { billId: b.id, clauseId: clause.id, authorId: late.id, type: "keep", reason: "Arrived while the AI was running." } });
      return [{ label: "Fees", summary: "", itemIds: items.map((i) => i.id), quoteIds: [] }];
    });
    expect((await themeWorkspace(mod, b.slug)).clauses.find((c) => c.key === "s2")!.newSince).toBe(1);
    expect(await groupThemes(mod, b.slug, "stale", async (_c, items) => [{ label: "Fees", summary: "", itemIds: items.map((i) => i.id), quoteIds: [] }])).toMatchObject({ clauses: 1 });
  });
});

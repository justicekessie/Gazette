import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { approveSummary, draftSummariesWithAI, saveSummary, summaryWorkspace, unpublishSummary } from "@/lib/services/summaries";
import { billReport } from "@/lib/services/report";
import { billView } from "@/lib/queries";
import { suppressSmallGroups } from "@/lib/small-groups";
import { publicRecord } from "@/lib/services/audit";
import { renderReportPdf } from "@/lib/report/pdf";
import { bill, reset, user } from "./fixtures";

const key = vi.hoisted(() => ({ configured: false }));
vi.mock("@/lib/ai/openai", async (orig) => {
  const real = await orig<typeof import("@/lib/ai/openai")>();
  return { ...real, openaiConfigured: () => key.configured };
});

beforeEach(async () => { await reset(); key.configured = false; });

/** Stands in for OpenAI: one short summary per clause, and an overview. */
const fakeAI = {
  clauses: vi.fn(async (_t: string, cs: { key: string; num: number }[]) => new Map(cs.map((c) => [c.key, `AI summary of clause ${c.num}, in plain words.`]))),
  bill: vi.fn(async () => "AI overview of the whole bill, in plain words for citizens."),
};

describe("plain-language summaries", () => {
  it("only sponsors and the Clerk's Office can edit them", async () => {
    const b = await bill();
    const [citizen, clerk, sponsor, invited] = [await user(), await user("clerk"), await user(), await user()];
    await db.sponsorship.create({ data: { billId: b.id, userId: sponsor.id, role: "lead", acceptedAt: new Date() } });
    await db.sponsorship.create({ data: { billId: b.id, userId: invited.id, role: "co" } }); // not yet accepted
    await expect(saveSummary(citizen, b.slug, "s1", "Institutions must publish their data within ninety days.", true)).rejects.toThrow(/sponsors and the Clerk/);
    await expect(saveSummary(invited, b.slug, "s1", "Institutions must publish their data within ninety days.", true)).rejects.toThrow(/sponsors and the Clerk/);
    await expect(saveSummary(sponsor, b.slug, "s1", "Institutions must publish their data within ninety days.", true)).resolves.toMatchObject({ status: "approved", engine: "human" });
    await expect(saveSummary(clerk, b.slug, null, "Requires institutions to publish data openly, mostly free of charge.", false)).resolves.toMatchObject({ status: "draft", clauseId: null });
  });

  it("AI drafts stay private until a person approves them, and never replace a published summary", async () => {
    const b = await bill();
    const clerk = await user("clerk");
    await saveSummary(clerk, b.slug, "s2", "Institutions may charge a reasonable fee for data.", true);

    // Without a key, AI drafting is refused with a clear message, and nothing else breaks.
    await expect(draftSummariesWithAI(clerk, b.slug, "missing")).rejects.toThrow(/not set up/);

    const r = await draftSummariesWithAI(clerk, b.slug, "missing", fakeAI);
    expect(r).toEqual({ clauses: 2, bill: true });
    expect(fakeAI.clauses).toHaveBeenCalledWith(b.title, expect.not.arrayContaining([expect.objectContaining({ key: "s2" })]));
    const ws = await summaryWorkspace(clerk, b.slug);
    expect(ws.clauses.find((c) => c.key === "s2")!.summary).toMatchObject({ status: "approved", engine: "human" });
    expect(ws.clauses.find((c) => c.key === "s1")!.summary).toMatchObject({ status: "draft", engine: "openai" });
    expect(ws.bill).toMatchObject({ status: "draft", engine: "openai" });

    // The public sees only the approved one.
    let v = (await billView(b.slug, null))!;
    expect(v.clauses.map((c) => c.plain?.text ?? null)).toEqual([null, "Institutions may charge a reasonable fee for data.", null]);
    expect(v.plainSummary).toBeNull();

    // Approving an untouched AI draft keeps it labelled as AI-drafted.
    await approveSummary(clerk, b.slug, "s1");
    await approveSummary(clerk, b.slug, null);
    v = (await billView(b.slug, null))!;
    expect(v.clauses[0].plain).toEqual({ text: "AI summary of clause 1, in plain words.", stale: false, engine: "openai" });
    expect(v.plainSummary?.text).toMatch(/AI overview/);

    // Redrafting one clause replaces it with a draft that needs approval again.
    await draftSummariesWithAI(clerk, b.slug, { clause: "s1" }, fakeAI);
    expect((await billView(b.slug, null))!.clauses[0].plain).toBeNull();
  });

  it("does not overwrite a summary someone saved while the AI was working", async () => {
    const b = await bill();
    const clerk = await user("clerk");
    const slow = {
      clauses: async (t: string, cs: { key: string; num: number; heading: string; text: string }[]) => {
        await saveSummary(clerk, b.slug, "s1", "A person wrote this while the AI was busy.", true);
        return fakeAI.clauses(t, cs);
      },
      bill: fakeAI.bill,
    };
    const r = await draftSummariesWithAI(clerk, b.slug, "missing", slow);
    expect(r).toEqual({ clauses: 2, bill: true });
    expect((await billView(b.slug, null))!.clauses[0].plain?.text).toBe("A person wrote this while the AI was busy.");
  });

  it("marks a summary out of date when the clause changes, until someone checks it again", async () => {
    const b = await bill();
    const clerk = await user("clerk");
    await saveSummary(clerk, b.slug, "s3", "Anyone can ask for data; the institution has thirty days to reply.", true);
    await saveSummary(clerk, b.slug, null, "Requires institutions to publish data openly and answer requests.", true);
    await db.clause.update({ where: { billId_key: { billId: b.id, key: "s3" } }, data: { text: "A person may request a dataset and the institution shall respond within fourteen days." } });

    let v = (await billView(b.slug, null))!;
    expect(v.clauses[2].plain).toMatchObject({ stale: true });
    expect(v.plainSummary).toMatchObject({ stale: true });

    await saveSummary(clerk, b.slug, "s3", "Anyone can ask for data; the institution has fourteen days to reply.", true);
    await approveSummary(clerk, b.slug, null); // "still correct"
    v = (await billView(b.slug, null))!;
    expect(v.clauses[2].plain).toMatchObject({ stale: false, text: expect.stringMatching(/fourteen/) });
    expect(v.plainSummary).toMatchObject({ stale: false });
  });

  it("records approvals on the public record and can take a summary down", async () => {
    const b = await bill();
    const clerk = await user("clerk");
    await saveSummary(clerk, b.slug, "s1", "Institutions must publish their data within ninety days.", true);
    await unpublishSummary(clerk, b.slug, "s1");
    expect((await billView(b.slug, null))!.clauses[0].plain).toBeNull();
    await expect(unpublishSummary(clerk, b.slug, "s1")).rejects.toThrow(/not published/);
    const actions = (await publicRecord({ take: 10 })).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(["summary.approve", "summary.unpublish"]));
  });

  it("rejects empty and overlong summaries", async () => {
    const b = await bill();
    const clerk = await user("clerk");
    await expect(saveSummary(clerk, b.slug, "s1", "Too short", true)).rejects.toThrow(/full sentence/);
    await expect(saveSummary(clerk, b.slug, "s1", "x".repeat(1300), true)).rejects.toThrow(/under 1200/);
    await expect(saveSummary(clerk, b.slug, "s9", "A clause that does not exist at all.", true)).rejects.toThrow(/not found/);
  });
});

describe("small-group suppression", () => {
  it("hides groups under 10, and enough others that they cannot be worked out by subtraction", () => {
    const r = suppressSmallGroups([{ label: "A", n: 50 }, { label: "B", n: 12 }, { label: "C", n: 3 }, { label: "D", n: 0 }]);
    // C alone (3) is too small to show even combined, so B joins it.
    expect(r.shown).toEqual([{ label: "A", n: 50 }, { label: "D", n: 0 }]);
    expect(r.combined).toEqual({ groups: 2, n: 15 });
    expect(r.total).toBe(65);
  });

  it("shows nothing when everyone together is fewer than 10", () => {
    const r = suppressSmallGroups([{ label: "A", n: 6 }, { label: "B", n: 2 }]);
    expect(r).toMatchObject({ shown: [], combined: null, totalShown: false });
  });

  it("leaves large groups alone", () => {
    const r = suppressSmallGroups([{ label: "A", n: 10 }, { label: "B", n: 25 }]);
    expect(r).toMatchObject({ shown: [{ label: "B", n: 25 }, { label: "A", n: 10 }], combined: null, totalShown: true, total: 35 });
  });
});

describe("MP bill report", () => {
  async function crowd(n: number, region: string) {
    return Promise.all(Array.from({ length: n }, () => user("citizen", { region })));
  }

  it("aggregates public input without naming anyone, and hides small regional groups", async () => {
    const b = await bill();
    const clerk = await user("clerk");
    const s2 = await db.clause.findFirstOrThrow({ where: { billId: b.id, key: "s2" } });
    const author = await user("citizen", { region: "Volta", fullName: "Ama Mensah", displayMode: "full" });
    const p = await db.proposal.create({ data: { billId: b.id, clauseId: s2.id, authorId: author.id, type: "delete", reason: "Fees lock out students and journalists." } });
    const backers = [...(await crowd(14, "Ashanti")), ...(await crowd(11, "Greater Accra")), ...(await crowd(3, "Oti"))];
    for (const u of backers) await db.support.create({ data: { proposalId: p.id, userId: u.id } });
    await db.proposal.update({ where: { id: p.id }, data: { supportCount: backers.length } });
    // A held proposal is not counted.
    await db.proposal.create({ data: { billId: b.id, clauseId: s2.id, authorId: author.id, type: "keep", reason: "Waiting for a moderator.", moderation: "held" } });
    await saveSummary(clerk, b.slug, "s2", "Institutions may charge a reasonable fee for data.", true);
    await saveSummary(clerk, b.slug, "s1", "A draft nobody has approved yet.", false);

    const r = (await billReport(b.slug, null))!;
    expect(r.totals).toMatchObject({ participants: 29, proposals: 1, supporters: 28 });
    // Volta (1) and Oti (3) are too small; with Greater Accra (11) pulled in, the hidden group reaches 15.
    expect(r.regions.shown.filter((x) => x.n > 0)).toEqual([{ label: "Ashanti", n: 14 }]);
    expect(r.regions.combined).toEqual({ groups: 3, n: 15 });
    const c2 = r.clauses.find((c) => c.key === "s2")!;
    expect(c2.byType.delete).toEqual({ proposals: 1, support: 28 });
    expect(c2.plain?.text).toMatch(/reasonable fee/);
    expect(r.clauses.find((c) => c.key === "s1")!.plain).toBeNull();
    expect(JSON.stringify(r)).not.toMatch(/Ama Mensah|authorId/);

    const pdf = await renderReportPdf(r);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("includes clause votes with their own small-group rules", async () => {
    const b = await bill();
    const s1 = await db.clause.findFirstOrThrow({ where: { billId: b.id, key: "s1" } });
    const s2 = await db.clause.findFirstOrThrow({ where: { billId: b.id, key: "s2" } });
    const voters = [...(await crowd(12, "Ashanti")), ...(await crowd(2, "Oti"))];
    for (const [i, u] of voters.entries()) await db.clauseVote.create({ data: { billId: b.id, clauseId: s1.id, userId: u.id, stance: i < 9 ? "support" : "oppose" } });
    for (const u of voters.slice(0, 3)) await db.clauseVote.create({ data: { billId: b.id, clauseId: s2.id, userId: u.id, stance: "oppose" } });

    const r = (await billReport(b.slug, null))!;
    const v1 = r.clauses.find((c) => c.key === "s1")!.votes!;
    expect(v1).toMatchObject({ total: 14, support: 9, oppose: 5, suppressed: false });
    expect(v1.regions.map((x) => x.region)).not.toContain("Oti");
    expect(r.clauses.find((c) => c.key === "s2")!.votes).toMatchObject({ total: 3, suppressed: true, support: null });
    expect(r.votes?.participants).toBe(14);
    const pdf = await renderReportPdf(r);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  });

  it("withholds the regional breakdown and total when fewer than 10 took part", async () => {
    const b = await bill();
    const s1 = await db.clause.findFirstOrThrow({ where: { billId: b.id, key: "s1" } });
    const author = await user();
    await db.proposal.create({ data: { billId: b.id, clauseId: s1.id, authorId: author.id, type: "keep", reason: "Clear and well written." } });
    const r = (await billReport(b.slug, null))!;
    expect(r.totals.participants).toBeNull();
    expect(r.regions.shown.filter((x) => x.n > 0)).toEqual([]);
  });

  it("is only for bills before the House", async () => {
    const b = await bill();
    await db.bill.update({ where: { id: b.id }, data: { track: "draft", visibility: "private", stage: "drafting" } });
    expect(await billReport(b.slug, null)).toBeNull();
    expect(await billReport("no-such-bill", null)).toBeNull();
  });
});

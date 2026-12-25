import type { User } from "@prisma/client";
import { db } from "../db";
import { BILL_TYPE_LABEL, PROPOSAL_TYPES, REGIONS, STAGES, stageIndex, stageLabel, type ProposalType } from "../domain";
import { canSeeBill, inputOpen } from "../permissions";
import { suppressSmallGroups, MIN_GROUP } from "../small-groups";
import { moderationStats } from "./moderation";
import { billVoteResults } from "./clause-votes";
import { publishedSummaries } from "./summaries";
import { publishedThemes } from "./themes";

/**
 * The bill report for MPs: the bill's status, what the public said clause by clause, where
 * participants live (in aggregate only), and what was amended. Everything in it is either already
 * public on the bill page or an aggregate with small groups hidden (see small-groups.ts). It names no
 * participant: proposals are quoted without their authors.
 */

const TOP_PER_CLAUSE = 3;
const QUOTE_MAX = 420;

const clip = (s: string, n = QUOTE_MAX) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export async function billReport(slug: string, viewer: User | null) {
  const bill = await db.bill.findUnique({
    where: { slug },
    include: {
      clauses: { orderBy: { order: "asc" }, include: { plainSummary: true } },
      plainSummaries: { where: { clauseId: null } },
      proposals: { where: { moderation: "visible" }, select: { id: true, clauseId: true, type: true, text: true, reason: true, status: true, reply: true, supportCount: true, authorId: true, createdAt: true } },
      decisions: { orderBy: { createdAt: "asc" } },
      versions: { orderBy: { createdAt: "asc" } },
      stageEvents: { orderBy: { occurredAt: "asc" } },
      gazetteNotice: true,
    },
  });
  // The report covers bills before the House (Track B); drafts have their own workspace.
  if (!bill || bill.track !== "gazetted" || !(await canSeeBill(viewer, bill))) return null;

  // Comments are proposals of the four kinds; replies in threads (if any) are left out of the tallies.
  const proposals = bill.proposals.filter((p) => (PROPOSAL_TYPES as readonly string[]).includes(p.type));
  const ids = proposals.map((p) => p.id);

  // Participants: verified people who wrote or supported a visible proposal on this bill. Region is all we read.
  const regionRows = ids.length ? await db.$queryRaw<{ region: string; n: bigint }[]>`
      SELECT u.region AS region, COUNT(*) AS n FROM "User" u
      WHERE u."verifiedAt" IS NOT NULL
        AND (u.id IN (SELECT "authorId" FROM "Proposal" WHERE id = ANY(${ids}))
         OR u.id IN (SELECT "userId" FROM "Support" WHERE "proposalId" = ANY(${ids})))
      GROUP BY u.region` : [];
  const rmap = new Map(regionRows.map((r) => [r.region, Number(r.n)]));
  const regions = suppressSmallGroups([...REGIONS.map((r) => ({ label: r, n: rmap.get(r) ?? 0 })),
    // Any region not on the current list (should not happen) is counted, never dropped.
    ...[...rmap].filter(([r]) => !(REGIONS as readonly string[]).includes(r)).map(([label, n]) => ({ label, n }))]);

  const supporters = ids.length ? await db.support.count({ where: { proposalId: { in: ids }, user: { verifiedAt: { not: null } } } }) : 0;
  const summaries = publishedSummaries(bill);
  // Clause votes come with their own small-group suppression (clause-votes.ts); used as they are.
  const votes = await billVoteResults(bill.slug);
  const votesFor = new Map((votes?.clauses ?? []).map((v) => [v.clauseKey, v]));
  const keyOf = new Map(bill.clauses.map((c) => [c.id, c.key]));
  // Published themes only, each of at least MIN_GROUP people; quotes from published proposals and replies.
  const themes = await publishedThemes(bill.id);

  const clauses = bill.clauses.map((c) => {
    const ps = proposals.filter((p) => p.clauseId === c.id);
    const byType = Object.fromEntries(PROPOSAL_TYPES.map((t) => {
      const of = ps.filter((p) => p.type === t);
      return [t, { proposals: of.length, support: of.reduce((s, p) => s + p.supportCount, 0) }];
    })) as Record<ProposalType, { proposals: number; support: number }>;
    const top = [...ps].sort((a, b) => b.supportCount - a.supportCount || a.createdAt.getTime() - b.createdAt.getTime()).slice(0, TOP_PER_CLAUSE);
    const amendments = bill.versions.filter((v) => v.clauseKey === c.key && v.oldText && v.newText);
    return {
      key: c.key, num: c.num, part: c.part, heading: c.heading,
      text: c.text, changed: c.gazettedText != null && c.gazettedText !== c.text,
      plain: summaries.clauses.get(c.key) ?? null,
      proposals: ps.length, support: ps.reduce((s, p) => s + p.supportCount, 0), byType,
      votes: votesFor.get(c.key) ?? null,
      themes: themes.byClause.get(c.key) ?? { themes: [], smaller: 0 },
      top: top.map((p) => ({ type: p.type as ProposalType, status: p.status, supportCount: p.supportCount, reason: clip(p.reason), text: p.type === "amend" || p.type === "insert" ? clip(p.text) : "", reply: p.reply ? clip(p.reply, 300) : null })),
      amendments: amendments.map((v) => ({ version: v.number, source: v.source, oldText: v.oldText!, newText: v.newText!, at: v.createdAt.toISOString() })),
    };
  });

  const answered = proposals.filter((p) => p.status !== "under_review").length;
  const adopted = proposals.filter((p) => p.status === "adopted" || p.status === "partly_adopted").length;
  const now = new Date();
  const si = stageIndex(bill.stage);

  return {
    generatedAt: now.toISOString(),
    minGroup: MIN_GROUP,
    bill: {
      slug: bill.slug, title: bill.title, summary: bill.summary, sponsor: bill.sponsor, committee: bill.committee,
      billType: BILL_TYPE_LABEL[bill.billType] ?? bill.billType, urgent: bill.urgent,
      stage: stageLabel(bill.stage), stageNumber: si + 1, stageCount: STAGES.length, version: bill.currentVersion,
      gazettedAt: bill.gazettedAt?.toISOString() ?? null, firstReadingAt: bill.firstReadingAt?.toISOString() ?? null,
      inputOpensAt: bill.inputOpensAt?.toISOString() ?? null, inputClosesAt: bill.inputClosesAt?.toISOString() ?? null,
      inputOpen: inputOpen(bill, now),
      notice: bill.gazetteNotice ? { number: bill.gazetteNotice.number, publishedAt: bill.gazetteNotice.publishedAt.toISOString() } : null,
    },
    overview: summaries.bill,
    steps: bill.stageEvents.map((e) => ({ stage: stageLabel(e.stage), occurredAt: e.occurredAt.toISOString(), reference: e.reference })),
    totals: {
      participants: regions.totalShown ? regions.total : null,
      proposals: proposals.length, supporters, answered, adopted,
      clausesWithInput: clauses.filter((c) => c.proposals > 0).length,
    },
    regions,
    votes: votes ? { participants: votes.participants, participation: votes.participation, minGroup: votes.minGroupSize } : null,
    themes: themes.top.slice(0, 10).map((t) => ({ label: t.label, people: t.people, clause: t.clause ? `${t.clause.num}. ${t.clause.heading}` : null, grouping: t.grouping })),
    moderation: await moderationStats(bill.id),
    clauses,
    decisions: bill.decisions.map((d) => ({
      clause: (() => { const c = bill.clauses.find((x) => x.id === d.clauseId); return c ? `${c.num}. ${c.heading}` : keyOf.get(d.clauseId) ?? ""; })(),
      item: d.targetType === "change_request" ? `Change request ${d.targetRef}` : "Public proposal",
      outcome: d.outcome, reason: d.reason, version: d.version, at: d.createdAt.toISOString(),
    })),
  };
}
export type BillReport = NonNullable<Awaited<ReturnType<typeof billReport>>>;

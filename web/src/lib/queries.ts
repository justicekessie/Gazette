import type { User } from "@prisma/client";
import { db } from "./db";
import { HOUSE_STAGES, houseStagesThrough, isStage, publicName, REGIONS, STAGE_PUBLIC_INPUT, stageIndex, stageLabel, stagesFor, type CheckFlag, type ScreenFlag } from "./domain";
import { moderationStats } from "./services/moderation";
import { canEditSummariesFor, publishedSummaries } from "./services/summaries";
import { billVoteResults, canReadVoteReasons, myClauseVotes } from "./services/clause-votes";
import { canDraft, canPropose, canSeeBill, draftableBillIds, inputOpen } from "./permissions";
import { daysBetween } from "./text";
import { canManageThemesFor, publishedThemes } from "./services/themes";
import { ageLevel, claimActive, duplicateClusters, priorityScore, reportBurst } from "./moderation-priority";

function windowInfo(b: { track: string; stage: string; visibility?: string; inputOpensAt: Date | null; inputClosesAt: Date | null }) {
  const now = new Date();
  const open = inputOpen(b, now);
  const day = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
  const inputStage = (b.track === "gazetted" && b.stage === STAGE_PUBLIC_INPUT) || (b.track === "draft" && b.stage === "consultation");
  // Why votes, support and proposals are not being taken, in words a citizen can act on.
  const closedWhy = open ? null
    : b.track === "gazetted" && b.stage === "gazetted" ? "Voting opens when the Office of the Clerk opens public input on this bill."
    : !inputStage ? `Public input has ended. The bill is now at ${stageLabel(b.stage, b.track === "draft" ? "draft" : "gazetted")}.`
    : b.track === "draft" && b.visibility !== "public" ? "This draft is not open to the public."
    : !b.inputOpensAt || !b.inputClosesAt ? "Voting opens when the Office of the Clerk sets the public input window."
    : now < b.inputOpensAt ? `Voting opens on ${day(b.inputOpensAt)}.`
    : `Public input closed on ${day(b.inputClosesAt)}.`;
  if (!b.inputOpensAt || !b.inputClosesAt) return { open, closedWhy, daysLeft: 0, pct: 0 };
  const total = Math.max(1, daysBetween(b.inputOpensAt, b.inputClosesAt));
  const left = Math.max(0, daysBetween(now, b.inputClosesAt));
  return { open, closedWhy, daysLeft: left, pct: Math.min(100, Math.round(((total - left) / total) * 100)) };
}

export async function homeBills() {
  const found = await db.bill.findMany({
    where: { track: "gazetted" },
    orderBy: { gazettedAt: "desc" },
    include: { clauses: { orderBy: { order: "asc" }, select: { key: true, num: true, heading: true, text: true } }, _count: { select: { proposals: { where: { parentId: null } } } } },
  });
  const participants = await db.$queryRaw<{ billId: string; n: bigint }[]>`
    SELECT p."billId" AS "billId", COUNT(DISTINCT s."userId") AS n
    FROM "Support" s JOIN "Proposal" p ON p.id = s."proposalId" JOIN "User" u ON u.id = s."userId"
    WHERE u."verifiedAt" IS NOT NULL GROUP BY p."billId"`;
  const pmap = new Map(participants.map((r) => [r.billId, Number(r.n)]));
  const bills = found.sort((a, b) => stageIndex(a.stage) - stageIndex(b.stage));
  return bills.map((b) => ({
    id: b.id, slug: b.slug, title: b.title, summary: b.summary, stage: stageIndex(b.stage), tags: b.tags.split(",").filter(Boolean),
    sponsor: b.sponsor, committee: b.committee, urgent: b.urgent,
    gazettedAt: b.gazettedAt?.toISOString() ?? null, firstReadingAt: b.firstReadingAt?.toISOString() ?? null, closesAt: b.inputClosesAt?.toISOString() ?? null,
    version: b.currentVersion, clauses: b.clauses, proposals: b._count.proposals, participants: pmap.get(b.id) ?? 0,
    ...windowInfo(b),
  }));
}
export type HomeBill = Awaited<ReturnType<typeof homeBills>>[number];

export async function platformStats() {
  const [users, proposals, answered, bills] = await Promise.all([
    db.user.count({ where: { role: "citizen" } }),
    db.proposal.count({ where: { parentId: null } }),
    db.proposal.count({ where: { parentId: null, status: { not: "under_review" } } }),
    db.bill.count({ where: { track: "gazetted" } }),
  ]);
  return { users, proposals, bills, answeredPct: proposals ? Math.round((answered / proposals) * 100) : 0 };
}

import { records } from "./records";
export async function billView(slug: string, user: User | null) {
  const bill = await db.bill.findUnique({
    where: { slug },
    include: {
      clauses: { orderBy: { order: "asc" }, include: { plainSummary: true } },
      plainSummaries: { where: { clauseId: null } },
      proposals: {
        where: user ? { OR: [{ moderation: "visible" }, { authorId: user.id }] } : { moderation: "visible" },
        include: { author: true, appeal: true }, orderBy: { createdAt: "desc" },
      },
      decisions: { orderBy: { createdAt: "desc" }, include: { clause: true } },
      versions: { orderBy: { createdAt: "desc" } },
      gazetteNotice: true,
      stageEvents: { orderBy: { occurredAt: "asc" } },
    },
  });
  // Drafts (Track A) appear here only to people who may see them: everyone once public, else the workspace.
  if (!bill || !(await canSeeBill(user, bill))) return null;
  const draft = bill.track === "draft";
  const people = draft
    ? await Promise.all([
      db.sponsorship.findMany({ where: { billId: bill.id, acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null }, include: { user: { include: { affiliations: { where: { kind: "mp", verifiedAt: { not: null }, revokedAt: null } } } } }, orderBy: { createdAt: "asc" } }),
      db.billMember.findMany({ where: { billId: bill.id, acceptedAt: { not: null }, revokedAt: null }, include: { user: true }, orderBy: { createdAt: "asc" } }),
    ])
    : null;
  const mine = user
    ? new Set((await db.support.findMany({ where: { userId: user.id, proposal: { billId: bill.id } }, select: { proposalId: true } })).map((s) => s.proposalId))
    : new Set<string>();
  const clauseKey = new Map(bill.clauses.map((c) => [c.id, c.key]));
  const reported = user
    ? new Set((await db.report.findMany({ where: { reporterId: user.id, proposal: { billId: bill.id } }, select: { proposalId: true } })).map((r) => r.proposalId))
    : new Set<string>();
  const following = user ? !!(await db.follow.findUnique({ where: { userId_billId: { userId: user.id, billId: bill.id } } })) : false;
  const summaries = publishedSummaries(bill);
  // Replies whose parent (or a higher ancestor) is hidden from this viewer by moderation would be cut
  // off from their thread. Send a content-free placeholder for each such ancestor instead.
  const shown = new Set(bill.proposals.map((p) => p.id));
  const placeholders: { id: string; parentId: string | null; clauseId: string; createdAt: Date }[] = [];
  if (bill.proposals.some((p) => p.parentId && !shown.has(p.parentId))) {
    const all = new Map((await db.proposal.findMany({ where: { billId: bill.id }, select: { id: true, parentId: true, clauseId: true, createdAt: true } })).map((p) => [p.id, p]));
    for (const p of bill.proposals) {
      for (let id = p.parentId; id && !shown.has(id); id = all.get(id)?.parentId ?? null) {
        const a = all.get(id);
        if (!a) break;
        shown.add(id);
        placeholders.push(a);
      }
    }
  }
  const [votes, myVotes, canReadReasons, themes, canManageThemes] = await Promise.all([
    billVoteResults(bill.slug, undefined, { authorised: true }),
    user ? myClauseVotes(user.id, bill.id) : Promise.resolve({}),
    canReadVoteReasons(user, bill.id),
    publishedThemes(bill.id),
    canManageThemesFor(user, bill.slug),
  ]);
  return {
    following,
    votes: votes!,
    myVotes: myVotes as Record<string, { stance: "support" | "oppose" | "unsure"; reason: string | null }>,
    canReadReasons,
    moderation: await moderationStats(bill.id),
    slug: bill.slug, title: bill.title, summary: bill.summary, sponsor: bill.sponsor, committee: bill.committee,
    id: bill.id, stageKey: bill.stage, track: bill.track as "draft" | "gazetted",
    assent: bill.assentedAt ? { at: bill.assentedAt.toISOString(), actNumber: bill.actNumber } : null,
    stages: stagesFor(bill.track).map((x) => x.label) as string[],
    draft: people ? {
      sponsors: people[0].map((x) => ({ name: x.name ?? x.user?.fullName ?? (x.user ? publicName(x.user) : "Sponsor"), role: x.role, constituency: x.user?.affiliations[0]?.detail ?? null, caucus: x.user?.affiliations[0]?.extra ?? null })),
      contributors: people[1].map((m) => ({ name: publicName(m.user), role: m.role, interest: m.interest })),
      report: bill.consultationReport,
      member: !!user && (people[0].some((x) => x.userId === user.id) || people[1].some((m) => m.userId === user.id)),
    } : null,
    stage: stageIndex(bill.stage, bill.track), version: bill.currentVersion, gazettedAt: (bill.gazettedAt ?? bill.createdAt).toISOString(), firstReadingAt: bill.firstReadingAt?.toISOString() ?? null,
    ...windowInfo(bill),
    canPropose: canPropose(user, bill),
    canDraft: await canDraft(user, bill.id),
    canEditSummaries: await canEditSummariesFor(user, bill.slug),
    canManageThemes,
    themes: Object.fromEntries(themes.byClause),
    translations: bill.track==="gazetted" ? (await records()).translations.filter(t=>t.slug===slug && t.version===bill.currentVersion && bill.clauses.some(c=>c.key===t.key&&c.text===t.original)) : [],
    aiAvailable: !!user && !!process.env.OPENAI_API_KEY && bill.track==="gazetted",
    // When false the reader falls back to their own device's voice (see Guide.tsx).
    speechAvailable: (await import("./ai/speech")).speechConfigured(),
    // Citations of the Constitution link to the law library once its text is published.
    constitutionLinks: !!(await db.lawVersion.findFirst({ where: { status: "published", work: { slug: "constitution" } }, select: { id: true } })),
    actLinks: await (await import("./services/law")).publishedActs(),
    plainSummary: summaries.bill,
    clauses: bill.clauses.map((c) => ({ key: c.key, num: c.num, part: c.part, heading: c.heading, text: c.text, gazettedText: c.gazettedText ?? c.text, plain: summaries.clauses.get(c.key) ?? null })),
    notice: bill.gazetteNotice ? { number: bill.gazetteNotice.number, documentUrl: bill.gazetteNotice.documentUrl } : null,
    steps: bill.stageEvents.map((e) => ({ stage: stageLabel(e.stage, isStage(e.stage, "draft") ? "draft" : "gazetted"), occurredAt: e.occurredAt.toISOString(), reference: e.reference })),
    changedKeys: [...new Set(bill.versions.filter((v) => v.clauseKey).map((v) => v.clauseKey!))],
    proposals: bill.proposals.map((p) => ({
      id: p.id, parentId: p.parentId, clauseKey: clauseKey.get(p.clauseId)!, type: p.type, text: p.text, reason: p.reason, status: p.status, reply: p.reply,
      supportCount: p.supportCount, supported: mine.has(p.id), author: publicName(p.author), authorId: p.authorId, authorVerified: !!p.author.verifiedAt, authorProfile: p.author.profilePublic && !p.author.deletedAt, mine: p.authorId === user?.id,
      createdAt: p.createdAt.toISOString(), reported: reported.has(p.id), moderation: p.moderation,
      // Moderation details are only sent to the author.
      moderationReason: p.authorId === user?.id ? p.moderationReason : null,
      appealStatus: p.authorId === user?.id ? p.appeal?.status ?? null : null,
    })).concat(placeholders.map((a) => ({
      id: a.id, parentId: a.parentId, clauseKey: clauseKey.get(a.clauseId)!, type: "hidden", text: "", reason: "", status: "", reply: null,
      supportCount: 0, supported: false, author: "", authorId: "", authorVerified: false, authorProfile: false, mine: false,
      createdAt: a.createdAt.toISOString(), reported: false, moderation: "hidden", moderationReason: null, appealStatus: null,
    }))),
    decisions: bill.decisions.map((d) => ({ id: d.id, clauseNum: d.clause.num, clauseHeading: d.clause.heading, targetType: d.targetType, targetRef: d.targetRef, outcome: d.outcome, reason: d.reason, version: d.version, createdAt: d.createdAt.toISOString(), by: decidedByLabel(d, bill.committee) })),
    versions: bill.versions.map((v) => ({ number: v.number, source: v.source, clauseKey: v.clauseKey, oldText: v.oldText, newText: v.newText, hash: v.hash, createdAt: v.createdAt.toISOString() })),
  };
}
export type BillView = NonNullable<Awaited<ReturnType<typeof billView>>>;

export async function draftingBills(user: User | null) {
  const ids = await draftableBillIds(user);
  return db.bill.findMany({ where: ids === "all" ? { track: "gazetted", stage: { in: houseStagesThrough("consideration") } } : { id: { in: ids } }, orderBy: { gazettedAt: "desc" }, select: { slug: true, title: true } });
}

export async function draftingView(slug: string, user: User) {
  const bill = await db.bill.findUnique({
    where: { slug },
    include: {
      clauses: { orderBy: { order: "asc" } },
      proposals: { where: { moderation: "visible", parentId: null }, include: { author: true }, orderBy: { supportCount: "desc" } },
      changeRequests: { orderBy: { createdAt: "desc" }, select: { code: true, title: true, status: true, clauseId: true } },
    },
  });
  if (!bill || !(await canDraft(user, bill.id))) return null;
  const keyOf = new Map(bill.clauses.map((c) => [c.id, c.key]));
  return {
    slug: bill.slug, title: bill.title, version: bill.currentVersion, committee: bill.committee,
    clauses: bill.clauses.map((c) => ({ key: c.key, num: c.num, heading: c.heading, text: c.text })),
    proposals: bill.proposals.map((p) => ({ id: p.id, clauseKey: keyOf.get(p.clauseId)!, type: p.type, text: p.text, reason: p.reason, status: p.status, supportCount: p.supportCount, author: publicName(p.author) })),
    changeRequests: bill.changeRequests.map((r) => ({ code: r.code, title: r.title, status: r.status, clauseKey: keyOf.get(r.clauseId)! })),
  };
}
export type DraftingView = NonNullable<Awaited<ReturnType<typeof draftingView>>>;

/** Who a decision is attributed to on the public record. */
function decidedByLabel(d: { targetType: string; decidedAs: string | null; sittingDate: Date | null }, committee: string) {
  if (d.targetType !== "change_request") return "Committee";
  const c = committee || "the committee";
  const who = d.decidedAs === "chair" ? `Chair, ${c}` : d.decidedAs === "clerk" ? `Recorded by the Clerk for ${c}` : c;
  return d.sittingDate ? `${who}, sitting of ${d.sittingDate.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" })}` : who;
}

/** Change requests for the Committee Amendments Desk: every bill for the Clerk, or only the bills before the chair's committees. */
export async function mergeQueue(committees: "all" | string[] = "all") {
  const crs = await db.changeRequest.findMany({
    where: committees === "all" ? undefined : { bill: { committee: { in: committees } } },
    orderBy: { createdAt: "desc" },
    include: { bill: true, clause: true, author: true, checkRun: true, links: { include: { proposal: { include: { author: true } } } } },
  });
  const decisions = await db.decision.findMany({ where: { targetType: "change_request" }, include: { decidedBy: true } });
  const dmap = new Map(decisions.map((d) => [d.targetRef, d]));
  return Promise.all(crs.map(async (r) => {
    const others = await db.proposal.findMany({ where: { clauseId: r.clauseId, id: { notIn: r.links.map((l) => l.proposalId) }, moderation: "visible", parentId: null }, orderBy: { supportCount: "desc" }, take: 10 });
    const d = dmap.get(r.code);
    return {
      code: r.code, title: r.title, status: r.status, billTitle: r.bill.title, billSlug: r.bill.slug, clauseId: r.clauseId, clauseNum: r.clause.num, clauseHeading: r.clause.heading,
      author: r.author.fullName ?? publicName(r.author), authorRole: r.author.title ?? publicName(r.author), authorId: r.authorId,
      createdAt: r.createdAt.toISOString(), oldText: r.oldText, newText: r.newText, rationale: r.rationale,
      currentText: r.clause.text, stale: r.status === "open" && r.clause.text !== r.oldText,
      flags: (r.checkRun ? JSON.parse(r.checkRun.results) : []) as CheckFlag[],
      checkEngine: r.checkRun?.engine ?? null, checkModel: r.checkRun?.model ?? null,
      linked: r.links.map((l) => ({ id: l.proposal.id, type: l.proposal.type, reason: l.proposal.reason, status: l.proposal.status, supportCount: l.proposal.supportCount, author: publicName(l.proposal.author) })),
      others: others.map((p) => ({ id: p.id, reason: p.reason, supportCount: p.supportCount })),
      decision: d ? { outcome: d.outcome, reason: d.reason, by: `${d.decidedBy.fullName ?? "Committee"} · ${decidedByLabel(d, r.bill.committee)}`, at: d.createdAt.toISOString() } : null,
    };
  }));
}
export type QueueItem = Awaited<ReturnType<typeof mergeQueue>>[number];

export async function dashboard() {
  const [bills, citizens, proposals, answered, openCRs, merged, themes, regionRows, appointments, candidates] = await Promise.all([
    db.bill.findMany({ where: { track: "gazetted" }, orderBy: { gazettedAt: "desc" }, select: { id: true, slug: true, title: true, stage: true } }),
    db.user.count({ where: { role: "citizen", verifiedAt: { not: null }, deletedAt: null } }),
    db.proposal.count({ where: { parentId: null } }),
    db.proposal.count({ where: { parentId: null, status: { not: "under_review" } } }),
    db.changeRequest.count({ where: { status: "open" } }),
    db.changeRequest.count({ where: { status: "merged" } }),
    // Published themes of at least MIN_GROUP people (counted now), as in public.
    publishedThemes(),
    db.$queryRaw<{ region: string; n: bigint }[]>`
      SELECT u.region AS region, COUNT(DISTINCT u.id) AS n FROM "User" u
      WHERE u."verifiedAt" IS NOT NULL
        AND (u.id IN (SELECT "userId" FROM "Support") OR u.id IN (SELECT "authorId" FROM "Proposal") OR u.id IN (SELECT "userId" FROM "ClauseVote")) GROUP BY u.region`,
    db.appointment.findMany({ where: { revokedAt: null, expiresAt: { gt: new Date() } }, include: { user: true, bill: true }, orderBy: { createdAt: "desc" } }),
    db.user.findMany({ where: { role: "citizen", OR: [{ title: { not: null } }, { organisation: { not: null } }] }, orderBy: { createdAt: "asc" } }),
  ]);
  const rmap = new Map(regionRows.map((r) => [r.region, Number(r.n)]));
  return {
    bills: bills.map((b) => ({ ...b, stage: stageIndex(b.stage) })),
    kpis: { citizens, proposals, answeredPct: proposals ? Math.round((answered / proposals) * 100) : 0, openCRs, merged },
    themes: themes.top.map((t) => ({ billId: t.billId, label: t.label, count: t.people, clauseNum: t.clause?.num ?? null, grouping: t.grouping })),
    regions: REGIONS.map((r) => ({ region: r, n: rmap.get(r) ?? 0 })).sort((a, b) => b.n - a.n),
    appointments: appointments.map((a) => ({ id: a.id, name: a.user.fullName ?? publicName(a.user), title: a.user.title ?? a.user.organisation ?? "", bill: a.bill.title, expiresAt: a.expiresAt.toISOString() })),
    candidates: candidates.map((u) => ({ id: u.id, label: `${u.fullName ?? "Unnamed"} — ${u.title ?? u.organisation}` })),
  };
}

export async function moderationQueue(me: User) {
  const include = {
    author: true, bill: true, clause: true, moderatedBy: true, claimedBy: true, parent: { select: { reason: true } },
    reports: { where: { resolvedAt: null }, orderBy: { createdAt: "asc" as const } },
  };
  const now = new Date();
  const [pending, appeals, decided, returned] = await Promise.all([
    db.proposal.findMany({ where: { OR: [{ moderation: "held" }, { moderation: "visible", reports: { some: { resolvedAt: null } } }] }, include, orderBy: { createdAt: "asc" } }),
    db.appeal.findMany({ where: { status: "open" }, include: { proposal: { include } }, orderBy: { createdAt: "asc" } }),
    db.proposal.findMany({ where: { moderatedAt: { not: null } }, include: { ...include, appeal: true }, orderBy: { moderatedAt: "desc" }, take: 30 }),
    db.proposal.count({ where: { moderation: "returned" } }),
  ]);
  // Each author's record, so a first slip reads differently from a pattern.
  const authorIds = [...new Set([...pending, ...appeals.map((a) => a.proposal)].map((p) => p.authorId))];
  const history = new Map<string, { visible: number; held: number; returned: number; removed: number }>();
  if (authorIds.length) {
    const rows = await db.proposal.groupBy({ by: ["authorId", "moderation"], where: { authorId: { in: authorIds } }, _count: { _all: true } });
    for (const r of rows) {
      const h = history.get(r.authorId) ?? { visible: 0, held: 0, returned: 0, removed: 0 };
      if (r.moderation in h) h[r.moderation as keyof typeof h] = r._count._all;
      history.set(r.authorId, h);
    }
  }
  const clusters = duplicateClusters(pending.map((p) => ({ id: p.id, clauseId: p.clauseId, text: `${p.text} ${p.reason}` })));
  const clusterSize = new Map<string, number>();
  clusters.forEach((c) => clusterSize.set(c, (clusterSize.get(c) ?? 0) + 1));

  const item = (p: (typeof pending)[number]) => {
    const flags = JSON.parse(p.screenFlags) as ScreenFlag[];
    const claimed = p.claimedById && claimActive(p.claimedAt, now) ? { by: p.claimedBy?.fullName ?? "A moderator", mine: p.claimedById === me.id } : null;
    return {
      id: p.id, billTitle: p.bill.title, billSlug: p.bill.slug, clauseNum: p.clause.num, clauseHeading: p.clause.heading, clauseKey: p.clause.key, clauseText: p.clause.text,
      type: p.type, text: p.text, reason: p.reason, inReplyTo: p.parent?.reason ?? null, author: publicName(p.author), mine: p.authorId === me.id, moderation: p.moderation,
      createdAt: p.createdAt.toISOString(), flags,
      reports: p.reports.map((r) => ({ category: r.category, note: r.note, createdAt: r.createdAt.toISOString() })),
      moderatedById: p.moderatedById, moderatedBy: p.moderatedBy?.fullName ?? null,
      moderationCategory: p.moderationCategory, moderationReason: p.moderationReason,
      moderatedAt: p.moderatedAt?.toISOString() ?? null,
      priority: priorityScore({ createdAt: p.createdAt, categories: [...flags.map((f) => f.category), ...p.reports.map((r) => r.category)], reporters: p.reports.length, inputClosesAt: p.bill.inputClosesAt, escalated: !!p.escalatedAt }, now),
      age: ageLevel(p.createdAt, now),
      closesAt: p.bill.inputClosesAt?.toISOString() ?? null,
      burst: reportBurst(p.reports.map((r) => r.createdAt)),
      cluster: clusters.get(p.id) ?? null,
      clusterSize: clusterSize.get(clusters.get(p.id) ?? "") ?? 0,
      claimed,
      escalated: p.escalatedAt ? { at: p.escalatedAt.toISOString(), note: p.escalationNote } : null,
      resubmissions: p.resubmissions,
      history: history.get(p.authorId) ?? { visible: 0, held: 0, returned: 0, removed: 0 },
    };
  };
  return {
    isAdmin: me.role === "admin",
    pending: pending.map(item).sort((x, y) => y.priority - x.priority),
    returned,
    appeals: appeals.map((a) => ({ id: a.id, text: a.text, createdAt: a.createdAt.toISOString(), proposal: item(a.proposal) })),
    decided: decided.map((p) => ({ ...item(p), appealStatus: p.appeal?.status ?? null })),
  };
}
export type ModerationQueue = Awaited<ReturnType<typeof moderationQueue>>;

/** The Clerk's Office: every gazetted bill with its notice and next step, and verified accounts. */
export async function clerkOffice() {
  const [bills, affiliations] = await Promise.all([
    db.bill.findMany({
      where: { track: "gazetted" },
      orderBy: { gazettedAt: "desc" },
      include: { gazetteNotice: true, stageEvents: { where: { stage: { in: HOUSE_STAGES.map((s) => s.key as string) } }, orderBy: { occurredAt: "desc" }, take: 1 } },
    }),
    db.affiliation.findMany({ where: { revokedAt: null, verifiedAt: { not: null } }, include: { user: true }, orderBy: [{ kind: "asc" }, { createdAt: "desc" }] }),
  ]);
  const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
  return {
    bills: bills.map((b) => ({
      slug: b.slug, title: b.title, stage: b.stage, stageIndex: stageIndex(b.stage), committee: b.committee, urgent: b.urgent, billType: b.billType,
      gazettedAt: iso(b.gazettedAt), firstReadingAt: iso(b.firstReadingAt), inputOpensAt: iso(b.inputOpensAt), inputClosesAt: iso(b.inputClosesAt),
      notice: b.gazetteNotice ? { number: b.gazetteNotice.number, publishedAt: b.gazetteNotice.publishedAt.toISOString(), documentUrl: b.gazetteNotice.documentUrl } : null,
      lastStep: b.stageEvents[0] ? { stage: b.stageEvents[0].stage, occurredAt: b.stageEvents[0].occurredAt.toISOString(), reference: b.stageEvents[0].reference } : null,
    })),
    affiliations: affiliations.map((a) => ({
      id: a.id, kind: a.kind, detail: a.detail, extra: a.extra, verifiedAt: iso(a.verifiedAt),
      name: a.user.fullName ?? publicName(a.user), role: a.user.role,
    })),
  };
}
export type ClerkOffice = Awaited<ReturnType<typeof clerkOffice>>;

/** People the Clerk can verify, found by name. Synthetic accounts without a name are left out. */
export async function searchPeople(q: string) {
  const term = q.trim();
  if (term.length < 2) return [];
  const users = await db.user.findMany({
    where: { fullName: { contains: term, mode: "insensitive" } },
    take: 10, orderBy: { fullName: "asc" },
    include: { affiliations: { where: { revokedAt: null, verifiedAt: { not: null } } } },
  });
  return users.map((u) => ({ id: u.id, name: u.fullName!, region: u.region, role: u.role, title: u.title ?? u.organisation ?? null, holds: u.affiliations.map((a) => `${a.kind}:${a.detail}`), twoFactor: !!u.totpEnabledAt }));
}

/** Public drafts whose consultation is open now, for the home page. */
export async function consultationDrafts() {
  const now = new Date();
  const drafts = await db.bill.findMany({
    where: { track: "draft", visibility: "public", stage: "consultation", inputOpensAt: { lte: now }, inputClosesAt: { gt: now } },
    include: {
      sponsorships: { where: { acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null }, include: { user: true }, orderBy: { createdAt: "asc" } },
      _count: { select: { proposals: { where: { parentId: null, moderation: "visible" } } } },
    },
    orderBy: { inputClosesAt: "asc" },
  });
  return drafts.map((d) => ({
    slug: d.slug, title: d.title, summary: d.summary, version: d.currentVersion, proposals: d._count.proposals,
    daysLeft: Math.max(0, daysBetween(now, d.inputClosesAt!)),
    sponsors: d.sponsorships.map((s) => s.name ?? s.user?.fullName ?? "an MP").join(", "),
  }));
}
export type ConsultationDraft = Awaited<ReturnType<typeof consultationDrafts>>[number];

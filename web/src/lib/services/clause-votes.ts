import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { LIMITS, MIN_GROUP_SIZE, REGIONS, VOTE_CHANNELS, VOTE_STANCES, type VoteChannel, type VoteStance } from "../domain";
import { canDraft, canModerate, canViewDashboard, ensure, inputOpen, isMP, isOfficial, isVerified, VERIFY_FIRST } from "../permissions";
import { normaliseSpace } from "../text";
import { audit } from "./audit";

/**
 * Clause voting: each verified person can say whether they support, oppose or are unsure about each
 * clause of a gazetted bill while public input is open, with an optional short reason for the drafters.
 *
 * Guardrails
 *  - One vote per account per clause (unique index); voting again replaces it. Only accounts verified
 *    with a Ghana Card can vote, and a card belongs to one account, so this is one vote per verified
 *    person. Votes stored by accounts that are not verified are left out of every result; they start
 *    to count if the person verifies.
 *  - Officials (Clerk, Speaker, moderators, admins) cannot vote in an official capacity.
 *  - Results are totals only. A clause with fewer than MIN_GROUP_SIZE voters shows a count and no split;
 *    regions with fewer voters are folded into "other regions", with secondary suppression so a hidden
 *    region can never be worked out by subtracting the shown ones from the total.
 *  - Reasons are never public. Drafters, the Clerk's office, leadership and MPs can read them unattributed.
 *  - Individual votes are not written to the audit log: that log is permanent, and a vote is an opinion
 *    the person can withdraw by deleting their account. Moderators' actions on results are audited.
 *  - voteSignals() spots bursts, waves of brand-new accounts and one-sided surges, for the moderation
 *    console; a moderator can mark a clause's results as under review, which shows a public notice.
 *
 * This module is the single entry point for every channel (web, USSD, SMS).
 */

export interface CastVoteInput { billSlug: string; clauseKey: string; stance: string; reason?: string | null; channel?: string }

async function loadClause(billSlug: string, clauseKey: string) {
  const bill = await db.bill.findUnique({ where: { slug: billSlug } });
  if (!bill || (bill.track !== "gazetted" && bill.visibility !== "public")) throw new DomainError("Bill not found.", "not_found");
  const clause = await db.clause.findUnique({ where: { billId_key: { billId: bill.id, key: clauseKey } } });
  if (!clause) throw new DomainError("Clause not found.", "not_found");
  return { bill, clause };
}

/**
 * Count one vote change (cast, change or withdrawal) against the person's hourly limit, in a fixed
 * one-hour window kept on the account. Each step is a single conditional update, so concurrent
 * requests cannot slip past the limit.
 */
async function countVoteChange(userId: string, now = new Date()) {
  const windowStart = new Date(now.getTime() - 3600_000);
  const fresh = await db.user.updateMany({
    where: { id: userId, OR: [{ voteWindowAt: null }, { voteWindowAt: { lte: windowStart } }] },
    data: { voteWindowAt: now, voteWindowCount: 1 },
  });
  if (fresh.count) return;
  const bumped = await db.user.updateMany({ where: { id: userId, voteWindowCount: { lt: LIMITS.votesPerHour } }, data: { voteWindowCount: { increment: 1 } } });
  if (!bumped.count) throw new DomainError("You have changed your votes a lot in the last hour. Please take a break and come back later.", "rate_limited");
}

/** Cast or change a vote. Returns the stance now recorded and whether anything changed. */
export async function castClauseVote(user: User, input: CastVoteInput) {
  await (await import("./settings")).assertOpen();
  if (user.deletedAt) throw new DomainError("Account not found.", "not_found");
  if (!VOTE_STANCES.includes(input.stance as VoteStance)) throw new DomainError("Choose support, oppose or unsure.");
  const stance = input.stance as VoteStance;
  const channel = (input.channel ?? "web") as VoteChannel;
  if (!VOTE_CHANNELS.includes(channel)) throw new DomainError("Unknown channel.");
  ensure(!isOfficial(user), "Officials cannot vote on clauses in an official capacity.");
  const { bill, clause } = await loadClause(input.billSlug, input.clauseKey);
  ensure(inputOpen(bill), "Voting is closed for this bill.");
  ensure(isVerified(user), VERIFY_FIRST);
  const reason = normaliseSpace(input.reason ?? "") || null;
  if (reason && reason.length > LIMITS.voteReasonMax) throw new DomainError(`Please keep your reason under ${LIMITS.voteReasonMax} characters.`);

  const existing = await db.clauseVote.findUnique({ where: { clauseId_userId: { clauseId: clause.id, userId: user.id } } });
  if (existing && existing.stance === stance && existing.reason === reason) return { stance, changed: false };

  await countVoteChange(user.id);
  await db.clauseVote.upsert({
    where: { clauseId_userId: { clauseId: clause.id, userId: user.id } },
    create: { billId: bill.id, clauseId: clause.id, userId: user.id, stance, reason, channel },
    update: { stance, reason, channel },
  });
  return { stance, changed: true };
}

/** Withdraw a vote while voting is open. */
export async function clearClauseVote(user: User, input: { billSlug: string; clauseKey: string }) {
  const { bill, clause } = await loadClause(input.billSlug, input.clauseKey);
  ensure(inputOpen(bill), "Voting is closed for this bill.");
  const existing = await db.clauseVote.findUnique({ where: { clauseId_userId: { clauseId: clause.id, userId: user.id } }, select: { id: true } });
  if (!existing) return { removed: false };
  await countVoteChange(user.id);
  const r = await db.clauseVote.deleteMany({ where: { clauseId: clause.id, userId: user.id } });
  return { removed: r.count > 0 };
}

/** The person's own votes on a bill, by clause key. */
export async function myClauseVotes(userId: string, billId: string) {
  const rows = await db.clauseVote.findMany({ where: { userId, billId }, include: { clause: { select: { key: true } } } });
  return Object.fromEntries(rows.map((v) => [v.clause.key, { stance: v.stance as VoteStance, reason: v.reason }]));
}

/* ---------- results ---------- */

export type Tally = { support: number; oppose: number; unsure: number; total: number };
const empty = (): Tally => ({ support: 0, oppose: 0, unsure: 0, total: 0 });

function add(t: Tally, stance: string, n: number) {
  if (stance === "support" || stance === "oppose" || stance === "unsure") t[stance] += n;
  t.total += n;
}

export interface RegionRow extends Tally { region: string }

/**
 * Decide which regions can be shown. Regions below the threshold are hidden; if the hidden ones add up
 * to fewer than the threshold, the smallest shown regions are hidden too until they do (or nothing
 * is shown), so that total minus shown never reveals a small group. Hidden regions are reported
 * together as "other" only when that combined group is itself large enough.
 */
export function suppressRegions(rows: RegionRow[], k = MIN_GROUP_SIZE) {
  const shown = rows.filter((r) => r.total >= k).sort((a, b) => b.total - a.total);
  const hidden = rows.filter((r) => r.total > 0 && r.total < k);
  const sum = () => hidden.reduce((s, r) => s + r.total, 0);
  while (sum() > 0 && sum() < k && shown.length) hidden.push(shown.pop()!);
  const other = empty();
  for (const h of hidden) {
    for (const s of VOTE_STANCES) other[s] += h[s];
    other.total += h.total;
  }
  return {
    regions: shown,
    hiddenRegions: hidden.length,
    other: other.total >= k ? other : null,
  };
}

export interface ClauseResult {
  clauseKey: string; num: number; heading: string;
  /** Number of people who voted. Always shown. */
  total: number;
  /** True when fewer than MIN_GROUP_SIZE people voted: no split is published. */
  suppressed: boolean;
  support: number | null; oppose: number | null; unsure: number | null;
  regions: RegionRow[];
  other: Tally | null;
  hiddenRegions: number;
  /** Set when a moderator is reviewing unusual voting on the clause. */
  flagged: { at: string } | null;
}

function clauseResult(c: { key: string; num: number; heading: string; votesFlaggedAt: Date | null }, byRegion: Map<string, Tally>, k: number): ClauseResult {
  const all = empty();
  const rows: RegionRow[] = [];
  for (const [region, t] of byRegion) {
    for (const s of VOTE_STANCES) add(all, s, t[s]);
    rows.push({ region, ...t });
  }
  const suppressed = all.total < k;
  const r = suppressed ? { regions: [], hiddenRegions: rows.length, other: null } : suppressRegions(rows, k);
  return {
    clauseKey: c.key, num: c.num, heading: c.heading, total: all.total, suppressed,
    support: suppressed ? null : all.support, oppose: suppressed ? null : all.oppose, unsure: suppressed ? null : all.unsure,
    ...r,
    // The moderator's note is internal: only the moderation console (voteActivityAlerts) sees it.
    flagged: c.votesFlaggedAt ? { at: c.votesFlaggedAt.toISOString() } : null,
  };
}

const regionOf = (r: string) => ((REGIONS as readonly string[]).includes(r) ? r : "Region not given");

/**
 * Results for every clause of a gazetted bill, plus how many people took part from each region
 * (regions under the threshold suppressed in the same way). Pass k only in tests.
 */
/** opts.authorised: the caller has already checked the viewer may see this bill (the bill reader does, via canSeeBill). */
export async function billVoteResults(billSlug: string, k = MIN_GROUP_SIZE, opts: { authorised?: boolean } = {}) {
  const bill = await db.bill.findUnique({
    where: { slug: billSlug },
    include: { clauses: { orderBy: { order: "asc" }, select: { id: true, key: true, num: true, heading: true, votesFlaggedAt: true } } },
  });
  // Gazetted bills, and drafts their sponsors have made public for consultation.
  if (!bill || (bill.track !== "gazetted" && bill.visibility !== "public" && !opts.authorised)) return null;
  const rows = await db.$queryRaw<{ clauseId: string; region: string; stance: string; n: bigint }[]>`
    SELECT v."clauseId" AS "clauseId", u.region AS region, v.stance AS stance, COUNT(*) AS n
      FROM "ClauseVote" v JOIN "User" u ON u.id = v."userId"
     WHERE v."billId" = ${bill.id} AND u."deletedAt" IS NULL AND u."verifiedAt" IS NOT NULL
     GROUP BY 1, 2, 3`;
  const byClause = new Map<string, Map<string, Tally>>();
  for (const r of rows) {
    const m = byClause.get(r.clauseId) ?? new Map<string, Tally>();
    const region = regionOf(r.region);
    const t = m.get(region) ?? empty();
    add(t, r.stance, Number(r.n));
    m.set(region, t);
    byClause.set(r.clauseId, m);
  }
  const people = await db.$queryRaw<{ region: string; n: bigint }[]>`
    SELECT u.region AS region, COUNT(DISTINCT v."userId") AS n
      FROM "ClauseVote" v JOIN "User" u ON u.id = v."userId"
     WHERE v."billId" = ${bill.id} AND u."deletedAt" IS NULL AND u."verifiedAt" IS NOT NULL
     GROUP BY 1`;
  const participantRows = new Map<string, number>();
  for (const p of people) participantRows.set(regionOf(p.region), (participantRows.get(regionOf(p.region)) ?? 0) + Number(p.n));
  const participantsTotal = [...participantRows.values()].reduce((s, n) => s + n, 0);
  const participation = participantsTotal < k
    ? { regions: [] as { region: string; total: number }[], hiddenRegions: participantRows.size, other: null as number | null }
    : (() => {
      const s = suppressRegions([...participantRows].map(([region, n]) => ({ region, support: 0, oppose: 0, unsure: 0, total: n })), k);
      return { regions: s.regions.map((r) => ({ region: r.region, total: r.total })), hiddenRegions: s.hiddenRegions, other: s.other?.total ?? null };
    })();
  return {
    billSlug: bill.slug, title: bill.title, open: inputOpen(bill), minGroupSize: k,
    participants: participantsTotal,
    participation,
    clauses: bill.clauses.map((c) => clauseResult(c, byClause.get(c.id) ?? new Map(), k)),
  };
}
export type BillVoteResults = NonNullable<Awaited<ReturnType<typeof billVoteResults>>>;

export async function clauseVoteResults(billSlug: string, clauseKey: string, k = MIN_GROUP_SIZE) {
  const all = await billVoteResults(billSlug, k);
  return all?.clauses.find((c) => c.clauseKey === clauseKey) ?? null;
}

/* ---------- reasons, for the people drafting ---------- */

/** Drafters of the bill, the Clerk's office, leadership and verified MPs. */
export async function canReadVoteReasons(user: User | null, billId: string) {
  if (!user) return false;
  return canViewDashboard(user) || (await canDraft(user, billId)) || (await isMP(user));
}

/** Reasons people gave, newest first, without names or regions. */
export async function clauseVoteReasons(user: User, billSlug: string, clauseKey: string, take = 50) {
  const { bill, clause } = await loadClause(billSlug, clauseKey);
  ensure(await canReadVoteReasons(user, bill.id), "Only the people drafting this bill can read the reasons.");
  const rows = await db.clauseVote.findMany({
    where: { clauseId: clause.id, reason: { not: null }, user: { deletedAt: null, verifiedAt: { not: null } } },
    orderBy: { updatedAt: "desc" }, take: Math.min(take, 200),
    select: { stance: true, reason: true, updatedAt: true },
  });
  return rows.map((r) => ({ stance: r.stance as VoteStance, reason: r.reason!, at: r.updatedAt.toISOString() }));
}

/* ---------- flood detection and moderation ---------- */

export interface VoteEvent { at: Date; stance: string; accountCreatedAt: Date }
export interface VoteSignal { kind: "burst" | "new_accounts" | "one_sided"; detail: string }

/**
 * Signs of coordinated voting on one clause, from its recent votes (last 7 days is enough).
 *  - burst: the last hour has at least 30 votes and more than five times the hourly average before it;
 *  - new_accounts: at least 20 votes in the last day, and half or more of them from accounts created
 *    within two days of voting;
 *  - one_sided: at least 30 votes in the last day, 90% or more the same way, when earlier votes were not.
 */
export function voteSignals(events: VoteEvent[], now = new Date()): VoteSignal[] {
  const hour = 3600_000, day = 24 * hour;
  const out: VoteSignal[] = [];
  const lastHour = events.filter((e) => now.getTime() - e.at.getTime() <= hour);
  const before = events.filter((e) => now.getTime() - e.at.getTime() > hour && now.getTime() - e.at.getTime() <= 7 * day);
  const avg = before.length / (7 * 24 - 1);
  if (lastHour.length >= 30 && lastHour.length > 5 * Math.max(avg, 1))
    out.push({ kind: "burst", detail: `${lastHour.length} votes in the last hour, against about ${Math.round(avg)} an hour before.` });
  const lastDay = events.filter((e) => now.getTime() - e.at.getTime() <= day);
  const fresh = lastDay.filter((e) => e.at.getTime() - e.accountCreatedAt.getTime() <= 2 * day);
  if (lastDay.length >= 20 && fresh.length / lastDay.length >= 0.5)
    out.push({ kind: "new_accounts", detail: `${fresh.length} of ${lastDay.length} votes in the last day came from accounts less than two days old.` });
  if (lastDay.length >= 30) {
    const earlier = events.filter((e) => now.getTime() - e.at.getTime() > day);
    for (const s of VOTE_STANCES) {
      const share = lastDay.filter((e) => e.stance === s).length / lastDay.length;
      const prior = earlier.length ? earlier.filter((e) => e.stance === s).length / earlier.length : null;
      if (share >= 0.9 && (prior === null ? false : prior < 0.6))
        out.push({ kind: "one_sided", detail: `${Math.round(share * 100)}% of the last day's ${lastDay.length} votes were “${s}”, against ${Math.round(prior! * 100)}% before.` });
    }
  }
  return out;
}

/** Clauses with unusual voting, and clauses already under review, for the moderation console. */
export async function voteActivityAlerts(now = new Date()) {
  const since = new Date(now.getTime() - 7 * 24 * 3600_000);
  const votes = await db.clauseVote.findMany({
    where: { updatedAt: { gte: since }, bill: { track: "gazetted" }, user: { verifiedAt: { not: null } } },
    select: { clauseId: true, stance: true, updatedAt: true, user: { select: { createdAt: true } } },
  });
  const byClause = new Map<string, VoteEvent[]>();
  for (const v of votes) {
    const list = byClause.get(v.clauseId) ?? [];
    list.push({ at: v.updatedAt, stance: v.stance, accountCreatedAt: v.user.createdAt });
    byClause.set(v.clauseId, list);
  }
  const signals = new Map<string, VoteSignal[]>();
  for (const [id, ev] of byClause) {
    const s = voteSignals(ev, now);
    if (s.length) signals.set(id, s);
  }
  const clauses = await db.clause.findMany({
    where: { OR: [{ id: { in: [...signals.keys()] } }, { votesFlaggedAt: { not: null } }] },
    include: { bill: { select: { slug: true, title: true } }, _count: { select: { votes: { where: { user: { verifiedAt: { not: null } } } } } } },
  });
  return clauses
    .map((c) => ({
      billSlug: c.bill.slug, billTitle: c.bill.title, clauseKey: c.key, clauseNum: c.num, clauseHeading: c.heading,
      votes: c._count.votes, signals: signals.get(c.id) ?? [],
      flagged: c.votesFlaggedAt ? { at: c.votesFlaggedAt.toISOString(), note: c.votesFlagNote } : null,
    }))
    .sort((a, b) => b.signals.length - a.signals.length || b.votes - a.votes);
}
export type VoteAlert = Awaited<ReturnType<typeof voteActivityAlerts>>[number];

/**
 * A moderator marks a clause's results as under review (flag) or clears that. Results stay visible,
 * with a public notice, so nothing is hidden quietly. Audited on the public record.
 */
export async function setClauseVoteReview(mod: User, input: { billSlug: string; clauseKey: string; flag: boolean; note?: string }) {
  ensure(canModerate(mod), "Only moderators can do that.");
  const { bill, clause } = await loadClause(input.billSlug, input.clauseKey);
  const note = normaliseSpace(input.note ?? "");
  if (input.flag && note.length < LIMITS.reasonMin) throw new DomainError("Say what looks unusual (at least 10 characters).");
  if (input.flag === !!clause.votesFlaggedAt) throw new DomainError(input.flag ? "These results are already under review." : "These results are not under review.", "conflict");
  await db.$transaction(async (tx) => {
    await tx.clause.update({
      where: { id: clause.id },
      data: input.flag
        ? { votesFlaggedAt: new Date(), votesFlagNote: note.slice(0, 500), votesFlaggedById: mod.id }
        : { votesFlaggedAt: null, votesFlagNote: null, votesFlaggedById: null },
    });
    await audit(mod.id, input.flag ? "votes.review" : "votes.review_cleared", `bill:${bill.slug}`, { billId: bill.id, clause: clause.key }, tx);
  });
}

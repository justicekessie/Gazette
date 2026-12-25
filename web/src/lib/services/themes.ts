import type { Theme, User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { canDraft, canEditSummaries, canModerate, canSeeBill, ensure } from "../permissions";
import { MIN_GROUP } from "../small-groups";
import { normaliseSpace } from "../text";
import { openaiConfigured, OPENAI_MODEL, OpenAIRefusalError } from "../ai/openai";
import { groupByKeywords, type GroupedTheme, type ThemeInput } from "../themes/keywords";
import { groupingOf, type Grouping } from "../themes/note";
export { groupingOf, groupingNote, type Grouping } from "../themes/note";
import { canReadVoteReasons } from "./clause-votes";
import { audit } from "./audit";

/**
 * Themes: the main concerns in the public input on each clause.
 *
 * - Input is every published proposal and reply on the clause, plus the reasons people gave with their
 *   clause votes. An AI (OpenAI, when OPENAI_API_KEY is set) groups it; without a key a keyword method does.
 * - Grouping only makes drafts. A moderator, a drafter of the bill, a sponsor or the Clerk's Office checks
 *   each theme, renames it if needed, and publishes it. Drafts are never public.
 * - In public, a theme is shown only when at least MIN_GROUP people are in it, with its count of people,
 *   and quotes only from published proposals and replies, without names. Vote reasons are counted but
 *   never quoted in public, and nothing links a theme to a person.
 */

export const THEME_LIMITS = { labelMin: 3, labelMax: 90, summaryMax: 400 } as const;
/** A clause needs this many pieces of input before grouping is worth doing. */
export const MIN_ITEMS = 5;
const QUOTE_MAX = 320;
const clip = (s: string, n = QUOTE_MAX) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);

export type ThemeStatus = "draft" | "published" | "hidden";
export type Grouper = (ctx: { billTitle: string; num: number; heading: string; text: string }, items: ThemeInput[]) => Promise<GroupedTheme[]>;

export const aiThemesAvailable = () => openaiConfigured();

/** Who checks and publishes themes on a bill: moderators, the bill's drafters, its sponsors and the Clerk's Office. */
export async function canManageThemes(user: User | null | undefined, billId: string) {
  if (!user) return false;
  return canModerate(user) || (await canEditSummaries(user, billId)) || (await canDraft(user, billId));
}

export async function canManageThemesFor(user: User | null, slug: string) {
  if (!user) return false;
  const bill = await db.bill.findUnique({ where: { slug }, select: { id: true, track: true, visibility: true } });
  return !!bill && bill.track === "gazetted" && (await canSeeBill(user, bill)) && (await canManageThemes(user, bill.id));
}

async function loadForManaging(user: User, slug: string) {
  const bill = await db.bill.findUnique({ where: { slug }, include: { clauses: { orderBy: { order: "asc" } } } });
  if (!bill || bill.track !== "gazetted") throw new DomainError("Bill not found.", "not_found");
  ensure(await canManageThemes(user, bill.id), "Only moderators, the bill's drafters and sponsors, and the Clerk's Office can review themes.");
  return bill;
}

/* ---------- the input ---------- */

interface RawItem extends ThemeInput { kind: "proposal" | "vote"; refId: string; personId: string; verified: boolean; at: Date }

/** People behind the items, each counted once. Only verified people count; what others wrote is still grouped and read. */
const countPeople = (items: RawItem[]) => new Set(items.filter((i) => i.verified).map((i) => i.personId)).size;

const PROPOSAL_LEAD: Record<string, string> = { keep: "Keep this clause as it is.", delete: "Delete this clause.", amend: "Amend this clause.", insert: "Add a new provision." };

/** Everything people said on one clause that may be grouped. Held, returned and removed proposals are left out. */
async function clauseInput(clauseId: string): Promise<RawItem[]> {
  const [proposals, votes] = await Promise.all([
    db.proposal.findMany({ where: { clauseId, moderation: "visible" }, select: { id: true, type: true, text: true, reason: true, supportCount: true, authorId: true, author: { select: { verifiedAt: true } }, createdAt: true }, orderBy: { createdAt: "asc" } }),
    db.clauseVote.findMany({ where: { clauseId, reason: { not: null }, user: { deletedAt: null, verifiedAt: { not: null } } }, select: { id: true, stance: true, reason: true, userId: true, updatedAt: true }, orderBy: { updatedAt: "asc" } }),
  ]);
  return [
    ...proposals.map((p): RawItem => ({
      id: `p:${p.id}`, kind: "proposal", refId: p.id, personId: p.authorId, verified: !!p.author.verifiedAt, at: p.createdAt, weight: p.supportCount, quotable: true,
      text: p.type === "reply" ? p.reason
        : `${PROPOSAL_LEAD[p.type] ?? ""} ${p.reason}${(p.type === "amend" || p.type === "insert") && p.text ? ` Suggested wording: "${clip(p.text, 300)}"` : ""}`.trim(),
    })),
    ...votes.map((v): RawItem => ({
      id: `v:${v.id}`, kind: "vote", refId: v.id, personId: v.userId, verified: true, at: v.updatedAt, weight: 0, quotable: false,
      text: `Votes ${v.stance} on this clause. ${v.reason}`,
    })),
  ];
}

/* ---------- reading ---------- */

/**
 * People and items in each theme now, not when it was grouped: input that was removed by a moderator,
 * a withdrawn vote, a cleared vote reason or a deleted account no longer counts. Seeded sample themes
 * have no items and keep their stored count. People are verified people only, so extra accounts cannot
 * push a theme over the publishing threshold.
 */
async function liveCounts(themes: Pick<Theme, "id" | "engine" | "count" | "items">[]) {
  const ids = themes.filter((t) => t.engine !== "seed").map((t) => t.id);
  const rows = ids.length ? await db.$queryRaw<{ themeId: string; people: number; items: number }[]>`
      SELECT ti."themeId" AS "themeId", COUNT(DISTINCT u.id) FILTER (WHERE u."verifiedAt" IS NOT NULL)::int AS people, COUNT(*)::int AS items
      FROM "ThemeItem" ti
      LEFT JOIN "Proposal" p ON ti.kind = 'proposal' AND p.id = ti."refId" AND p.moderation = 'visible'
      LEFT JOIN "ClauseVote" v ON ti.kind = 'vote' AND v.id = ti."refId" AND v.reason IS NOT NULL
      LEFT JOIN "User" u ON u.id = COALESCE(p."authorId", v."userId")
      WHERE ti."themeId" = ANY(${ids}) AND (p.id IS NOT NULL OR (v.id IS NOT NULL AND u."deletedAt" IS NULL AND u."verifiedAt" IS NOT NULL))
      GROUP BY ti."themeId"` : [];
  const m = new Map(rows.map((r) => [r.themeId, r]));
  return new Map(themes.map((t) => [t.id, t.engine === "seed" ? { people: t.count, items: t.items } : { people: m.get(t.id)?.people ?? 0, items: m.get(t.id)?.items ?? 0 }]));
}

/** For public event data: a theme's label is on the public record only if the theme is big enough to be shown. */
async function publicLabel(t: Theme) {
  return ((await liveCounts([t])).get(t.id)!.people >= MIN_GROUP) ? { label: t.label } : {};
}

/** Quotes for themes, read live so removed proposals and deleted votes drop out. */
async function quotesFor(themes: Pick<Theme, "id">[], withVoteReasons: boolean) {
  const items = themes.length ? await db.themeItem.findMany({ where: { themeId: { in: themes.map((t) => t.id) }, quote: true } }) : [];
  const pIds = items.filter((i) => i.kind === "proposal").map((i) => i.refId);
  const vIds = withVoteReasons ? items.filter((i) => i.kind === "vote").map((i) => i.refId) : [];
  const [ps, vs] = await Promise.all([
    pIds.length ? db.proposal.findMany({ where: { id: { in: pIds }, moderation: "visible" }, select: { id: true, reason: true, type: true } }) : [],
    vIds.length ? db.clauseVote.findMany({ where: { id: { in: vIds }, reason: { not: null }, user: { deletedAt: null, verifiedAt: { not: null } } }, select: { id: true, reason: true, stance: true } }) : [],
  ]);
  const pm = new Map(ps.map((p) => [p.id, p]));
  const vm = new Map(vs.map((v) => [v.id, v]));
  const out = new Map<string, { text: string; kind: "proposal" | "reply" | "vote"; stance?: string }[]>();
  for (const i of items) {
    const q = i.kind === "proposal" ? (pm.get(i.refId) && { text: clip(pm.get(i.refId)!.reason), kind: pm.get(i.refId)!.type === "reply" ? "reply" as const : "proposal" as const })
      : vm.get(i.refId) && { text: clip(vm.get(i.refId)!.reason!), kind: "vote" as const, stance: vm.get(i.refId)!.stance };
    if (!q) continue;
    out.set(i.themeId, [...(out.get(i.themeId) ?? []), q]);
  }
  return out;
}

export interface PublicTheme { id: string; label: string; summary: string; people: number; grouping: Grouping; edited: boolean; quotes: string[] }
export interface PublicClauseThemes { themes: PublicTheme[]; smaller: number }

/**
 * Published themes for the public reader, the MP report and the dashboard. Themes with fewer than
 * MIN_GROUP people are left out (only how many were left out is given), and quotes come only from
 * published proposals and replies.
 */
export async function publishedThemes(billId?: string) {
  const found = await db.theme.findMany({ where: { ...(billId ? { billId } : {}), status: "published" }, orderBy: { order: "asc" }, include: { clause: { select: { key: true, num: true, heading: true } } } });
  const live = await liveCounts(found);
  const rows = found.map((t) => ({ ...t, count: live.get(t.id)!.people })).sort((a, b) => b.count - a.count);
  const big = rows.filter((t) => t.count >= MIN_GROUP);
  const quotes = await quotesFor(big, false);
  const pub = (t: (typeof rows)[number]): PublicTheme => ({
    id: t.id, label: t.label, summary: t.summary, people: t.count, grouping: groupingOf(t.engine), edited: !!t.editedById,
    quotes: (quotes.get(t.id) ?? []).filter((q) => q.kind !== "vote").map((q) => q.text).slice(0, 3),
  });
  const byClause = new Map<string, PublicClauseThemes>();
  for (const t of rows) {
    if (!t.clause) continue;
    const e = byClause.get(t.clause.key) ?? { themes: [], smaller: 0 };
    if (t.count >= MIN_GROUP) e.themes.push(pub(t)); else e.smaller++;
    byClause.set(t.clause.key, e);
  }
  return {
    byClause,
    /** Across the bill, largest first, for the dashboard and the report's overview. */
    top: big.map((t) => ({ ...pub(t), billId: t.billId, clause: t.clause ? { key: t.clause.key, num: t.clause.num, heading: t.clause.heading } : null })),
  };
}

/** Everything the theme review page needs. */
export async function themeWorkspace(user: User, slug: string) {
  const bill = await loadForManaging(user, slug);
  const [themes, readReasons] = await Promise.all([
    db.theme.findMany({ where: { billId: bill.id, clauseId: { not: null } }, orderBy: [{ count: "desc" }, { order: "asc" }], include: { editedBy: { select: { fullName: true } }, reviewedBy: { select: { fullName: true } } } }),
    canReadVoteReasons(user, bill.id),
  ]);
  const [quotes, live] = await Promise.all([quotesFor(themes, readReasons), liveCounts(themes)]);
  const clauses = await Promise.all(bill.clauses.map(async (c) => {
    const items = await clauseInput(c.id);
    const ts = themes.filter((t) => t.clauseId === c.id);
    const groupedAt = ts.length ? new Date(Math.min(...ts.map((t) => t.createdAt.getTime()))) : null;
    return {
      key: c.key, num: c.num, part: c.part, heading: c.heading,
      input: items.length, people: countPeople(items),
      voteReasons: items.filter((i) => i.kind === "vote").length,
      groupedAt: groupedAt?.toISOString() ?? null,
      newSince: groupedAt ? items.filter((i) => i.at > groupedAt).length : items.length,
      themes: ts.map((t) => ({
        id: t.id, label: t.label, summary: t.summary, people: live.get(t.id)!.people, items: live.get(t.id)!.items, status: t.status as ThemeStatus, engine: t.engine, model: t.model,
        edited: !!t.editedById, editedBy: t.editedBy?.fullName ?? null, reviewedBy: t.reviewedBy?.fullName ?? null, reviewedAt: t.reviewedAt?.toISOString() ?? null,
        publicOk: live.get(t.id)!.people >= MIN_GROUP, quotes: quotes.get(t.id) ?? [],
      })),
    };
  }));
  return {
    slug: bill.slug, title: bill.title, aiAvailable: aiThemesAvailable(), model: OPENAI_MODEL, minGroup: MIN_GROUP, minItems: MIN_ITEMS,
    readsVoteReasons: readReasons, clauses,
  };
}
export type ThemeWorkspace = Awaited<ReturnType<typeof themeWorkspace>>;

/* ---------- grouping ---------- */

export type GroupScope = "stale" | { clause: string };

/**
 * Group input into draft themes. "stale" does every clause with enough input that has never been grouped
 * or has new input since; a single clause is regrouped on request. Regrouping replaces that clause's
 * themes (renamed and published ones included) with new drafts, which need checking again.
 */
export async function groupThemes(user: User, slug: string, scope: GroupScope, grouper: Grouper | null = null) {
  const bill = await loadForManaging(user, slug);
  let engine: "openai" | "keywords" = "keywords";
  if (!grouper) {
    if (aiThemesAvailable()) { engine = "openai"; grouper = (await import("../ai/themes")).groupWithOpenAI; }
    else grouper = async (_ctx, items) => groupByKeywords(items);
  } else engine = "openai";
  const model = engine === "openai" ? OPENAI_MODEL : null;

  const targets = scope === "stale" ? bill.clauses : bill.clauses.filter((c) => c.key === scope.clause);
  if (scope !== "stale" && !targets.length) throw new DomainError("Clause not found.", "not_found");

  const work: { clause: (typeof bill.clauses)[number]; items: RawItem[]; before: Theme[]; snapshotAt: Date }[] = [];
  for (const c of targets) {
    // Themes are stamped with this time, not when they are saved, so input that arrives while the AI runs counts as new.
    const snapshotAt = new Date();
    const [items, before] = await Promise.all([clauseInput(c.id), db.theme.findMany({ where: { clauseId: c.id } })]);
    if (items.length < MIN_ITEMS) {
      if (scope !== "stale") throw new DomainError(`Clause ${c.num} has ${items.length} piece${items.length === 1 ? "" : "s"} of input. Grouping starts at ${MIN_ITEMS}.`);
      continue;
    }
    if (scope === "stale" && before.length) {
      const groupedAt = Math.min(...before.map((t) => t.createdAt.getTime()));
      if (!items.some((i) => i.at.getTime() > groupedAt)) continue;
    }
    work.push({ clause: c, items, before, snapshotAt });
  }

  let grouped = 0, themesMade = 0, skipped = 0;
  for (let i = 0; i < work.length; i += 2) {
    const results = await Promise.all(work.slice(i, i + 2).map(async (w) => {
      try {
        return { w, themes: await grouper!({ billTitle: bill.title, num: w.clause.num, heading: w.clause.heading, text: w.clause.text }, w.items) };
      } catch (e) {
        if (e instanceof OpenAIRefusalError) throw new DomainError(e.message);
        console.error("Theme grouping failed", e);
        throw new DomainError("The AI could not group the comments just now. Try again in a few minutes.");
      }
    }));
    for (const { w, themes } of results) {
      const byId = new Map(w.items.map((it) => [it.id, it]));
      const ok = await db.$transaction(async (tx) => {
        // The AI call can take a while. If someone changed this clause's themes meanwhile, keep theirs.
        const now = await tx.theme.findMany({ where: { clauseId: w.clause.id }, select: { id: true, updatedAt: true } });
        const same = now.length === w.before.length && now.every((t) => w.before.some((b) => b.id === t.id && b.updatedAt.getTime() === t.updatedAt.getTime()));
        if (!same) return false;
        await tx.theme.deleteMany({ where: { clauseId: w.clause.id } });
        let order = 0;
        for (const t of themes) {
          const members = [...new Set(t.itemIds)].map((id) => byId.get(id)).filter((x): x is RawItem => !!x);
          if (!members.length) continue;
          const quotes = new Set(t.quoteIds);
          await tx.theme.create({
            data: {
              billId: bill.id, clauseId: w.clause.id, label: clip(t.label, THEME_LIMITS.labelMax), summary: clip(t.summary, THEME_LIMITS.summaryMax),
              count: countPeople(members), items: members.length, status: "draft", engine, model, order: order++, createdAt: w.snapshotAt,
              members: { create: members.map((m) => ({ kind: m.kind, refId: m.refId, quote: quotes.has(m.id) })) },
            },
          });
        }
        await audit(user.id, "theme.group", `bill:${bill.slug}`, { billId: bill.id, clause: w.clause.key, themes: order, engine, model }, tx);
        themesMade += order;
        return true;
      }, { timeout: 30_000 });
      if (ok) grouped++; else skipped++;
    }
  }
  return { clauses: grouped, themes: themesMade, skipped, engine };
}

/* ---------- review ---------- */

async function loadTheme(user: User, slug: string, themeId: string) {
  const bill = await loadForManaging(user, slug);
  const theme = await db.theme.findFirst({ where: { id: themeId, billId: bill.id, clauseId: { not: null } }, include: { clause: { select: { key: true } } } });
  if (!theme) throw new DomainError("Theme not found.", "not_found");
  return { bill, theme };
}

/** Rename a theme or rewrite its summary. Publishing it too is optional. */
export async function editTheme(user: User, slug: string, themeId: string, input: { label: string; summary: string }, publish = false) {
  const { bill, theme } = await loadTheme(user, slug, themeId);
  const label = normaliseSpace(input.label ?? "");
  const summary = normaliseSpace(input.summary ?? "");
  if (label.length < THEME_LIMITS.labelMin) throw new DomainError("Give the theme a short name.");
  if (label.length > THEME_LIMITS.labelMax) throw new DomainError(`Keep the name under ${THEME_LIMITS.labelMax} characters.`);
  if (summary.length > THEME_LIMITS.summaryMax) throw new DomainError(`Keep the summary under ${THEME_LIMITS.summaryMax} characters.`);
  const edited = label !== theme.label || summary !== theme.summary;
  const now = new Date();
  return db.$transaction(async (tx) => {
    const t = await tx.theme.update({
      where: { id: theme.id },
      data: { label, summary, ...(edited ? { editedById: user.id } : {}), ...(publish ? { status: "published", reviewedById: user.id, reviewedAt: now } : {}) },
    });
    if (edited) await audit(user.id, "theme.edit", `bill:${bill.slug}`, { billId: bill.id, clause: theme.clause!.key, label }, tx);
    if (publish) await audit(user.id, "theme.publish", `bill:${bill.slug}`, { billId: bill.id, clause: theme.clause!.key, ...(await publicLabel({ ...theme, label })), count: 1 }, tx);
    return t;
  });
}

/** Publish, take back to draft, or hide a theme (e.g. one that merely repeats another, or "Other comments"). */
export async function setThemeStatus(user: User, slug: string, themeId: string, status: ThemeStatus) {
  if (!["draft", "published", "hidden"].includes(status)) throw new DomainError("Unknown status.");
  const { bill, theme } = await loadTheme(user, slug, themeId);
  if (theme.status === status) return theme;
  return db.$transaction(async (tx) => {
    const t = await tx.theme.update({ where: { id: theme.id }, data: { status, reviewedById: user.id, reviewedAt: new Date() } });
    const action = status === "published" ? "theme.publish" : theme.status === "published" ? "theme.unpublish" : "theme.hide";
    // theme.publish and theme.unpublish are public: name the theme only if it is big enough to be shown.
    await audit(user.id, action, `bill:${bill.slug}`, { billId: bill.id, clause: theme.clause!.key, ...(await publicLabel(theme)), ...(status === "published" ? { count: 1 } : {}) }, tx);
    return t;
  });
}

/** Publish every draft theme on a clause at once, after checking them. */
export async function publishClauseThemes(user: User, slug: string, clauseKey: string) {
  const bill = await loadForManaging(user, slug);
  const clause = bill.clauses.find((c) => c.key === clauseKey);
  if (!clause) throw new DomainError("Clause not found.", "not_found");
  return db.$transaction(async (tx) => {
    const r = await tx.theme.updateMany({ where: { clauseId: clause.id, status: "draft" }, data: { status: "published", reviewedById: user.id, reviewedAt: new Date() } });
    if (r.count) await audit(user.id, "theme.publish", `bill:${bill.slug}`, { billId: bill.id, clause: clause.key, count: r.count }, tx);
    return r.count;
  });
}

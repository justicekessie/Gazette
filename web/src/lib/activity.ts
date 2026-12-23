import { db } from "./db";
import { activityRange, addDays, parseDay, type DayCounts } from "./activity-grid";

/**
 * A person's public contribution activity, by day.
 *
 * Counts only what anyone can already see on the platform, on bills before the House (Track B):
 *  - proposals that are published (moderation "visible"; held, returned and removed ones are left out),
 *  - endorsements (supports) of other people's published proposals (an author's own support is automatic),
 *  - change requests the committee has decided, which appear in the bill's public decisions and versions.
 * Drafts (Track A), follows, reports, appeals and moderation work are never counted. Only per-day totals
 * leave the server, never the items themselves.
 */
export async function publicActivity(userId: string, year: number | null, today = new Date()) {
  const { from, to } = activityRange(year, today);
  const start = parseDay(from);
  const end = parseDay(addDays(to, 1));
  const rows = await db.$queryRaw<{ day: string; kind: number; n: bigint }[]>`
    SELECT to_char(p."createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, 0 AS kind, COUNT(*) AS n
      FROM "Proposal" p JOIN "Bill" b ON b.id = p."billId"
     WHERE p."authorId" = ${userId} AND p.moderation = 'visible' AND b.track = 'gazetted'
       AND p."createdAt" >= ${start} AND p."createdAt" < ${end}
     GROUP BY 1
    UNION ALL
    SELECT to_char(s."createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 1, COUNT(*)
      FROM "Support" s JOIN "Proposal" p ON p.id = s."proposalId" JOIN "Bill" b ON b.id = p."billId"
     WHERE s."userId" = ${userId} AND p."authorId" <> s."userId" AND p.moderation = 'visible' AND b.track = 'gazetted'
       AND s."createdAt" >= ${start} AND s."createdAt" < ${end}
     GROUP BY 1
    UNION ALL
    SELECT to_char(c."createdAt" AT TIME ZONE 'UTC', 'YYYY-MM-DD'), 2, COUNT(*)
      FROM "ChangeRequest" c JOIN "Bill" b ON b.id = c."billId"
     WHERE c."authorId" = ${userId} AND c.status IN ('merged', 'rejected') AND b.track = 'gazetted'
       AND c."createdAt" >= ${start} AND c."createdAt" < ${end}
     GROUP BY 1`;
  const days: Record<string, DayCounts> = {};
  for (const r of rows) (days[r.day] ??= [0, 0, 0])[Number(r.kind)] += Number(r.n);
  return { from, to, days };
}

/** Public profile header. Honours the person's display choice; returns no identifiers beyond what publicName shows. */
export async function publicProfile(id: string) {
  return db.user.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, displayMode: true, fullName: true, region: true, title: true, organisation: true, role: true, createdAt: true, verifiedAt: true, profilePublic: true },
  });
}

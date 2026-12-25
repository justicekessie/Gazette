/**
 * Clause fingerprints: one bar per clause, used to draw a bill at a glance.
 * Height is how many people took part on the clause (votes and proposals);
 * colour is where the clause stands.
 */
import { db } from "./db";

export type ClauseStatus = "settled" | "debated" | "amended" | "conflict";
export type FingerprintBar = { key: string; num: number; heading: string; n: number; status: ClauseStatus };

export const STATUS_LABEL: Record<ClauseStatus, string> = {
  settled: "No changes proposed",
  debated: "Being debated",
  amended: "Amended",
  conflict: "May conflict",
};

/** Decide a clause's status from counts. Exported for tests. */
export function clauseStatus(c: { amended: boolean; openRequests: number; conflictFlag: boolean; underReview: number }): ClauseStatus {
  if (c.conflictFlag || c.openRequests >= 2) return "conflict";
  if (c.openRequests > 0 || c.underReview > 0) return "debated";
  if (c.amended) return "amended";
  return "settled";
}

export async function fingerprints(billIds: string[]): Promise<Map<string, FingerprintBar[]>> {
  const out = new Map<string, FingerprintBar[]>();
  if (!billIds.length) return out;
  const [clauses, votes, proposals, review, requests] = await Promise.all([
    db.clause.findMany({ where: { billId: { in: billIds } }, orderBy: { order: "asc" }, select: { id: true, billId: true, key: true, num: true, heading: true, text: true, gazettedText: true } }),
    db.clauseVote.groupBy({ by: ["clauseId"], where: { billId: { in: billIds }, user: { verifiedAt: { not: null } } }, _count: { _all: true } }),
    db.proposal.groupBy({ by: ["clauseId"], where: { billId: { in: billIds }, parentId: null, moderation: "visible" }, _count: { _all: true } }),
    db.proposal.groupBy({ by: ["clauseId"], where: { billId: { in: billIds }, parentId: null, moderation: "visible", status: "under_review" }, _count: { _all: true } }),
    db.changeRequest.findMany({ where: { billId: { in: billIds }, status: "open" }, select: { clauseId: true, checkRun: { select: { results: true } } } }),
  ]);
  const count = (rows: { clauseId: string; _count: { _all: number } }[]) => new Map(rows.map((r) => [r.clauseId, r._count._all]));
  const v = count(votes), p = count(proposals), r = count(review);
  const open = new Map<string, number>(), flagged = new Set<string>();
  for (const cr of requests) {
    open.set(cr.clauseId, (open.get(cr.clauseId) ?? 0) + 1);
    if (cr.checkRun && /"level"\s*:\s*"conflict"/.test(cr.checkRun.results)) flagged.add(cr.clauseId);
  }
  for (const c of clauses) {
    const list = out.get(c.billId) ?? [];
    list.push({
      key: c.key, num: c.num, heading: c.heading,
      n: (v.get(c.id) ?? 0) + (p.get(c.id) ?? 0),
      status: clauseStatus({ amended: c.gazettedText != null && c.gazettedText !== c.text, openRequests: open.get(c.id) ?? 0, conflictFlag: flagged.has(c.id), underReview: r.get(c.id) ?? 0 }),
    });
    out.set(c.billId, list);
  }
  return out;
}

export async function fingerprint(billId: string): Promise<FingerprintBar[]> {
  return (await fingerprints([billId])).get(billId) ?? [];
}

import { CATEGORY_SEVERITY, CLAIM_MINUTES } from "./domain";
import { similarity } from "./text";

/** What the priority score needs to know about an item in the moderation queue. */
export interface PriorityInput {
  createdAt: Date;
  categories: string[];
  reporters: number;
  inputClosesAt: Date | null;
  escalated: boolean;
}

const HOUR = 3_600_000;

/**
 * A simple, explainable score: the worst category flagged, how many different people reported it,
 * how long it has waited, and whether the bill's input window is about to close (an author whose
 * proposal is held when the window shuts loses their say). Escalated items go to the top.
 */
export function priorityScore(i: PriorityInput, now = new Date()): number {
  const severity = Math.max(0, ...i.categories.map((c) => CATEGORY_SEVERITY[c] ?? 10));
  const reports = Math.min(50, 10 * i.reporters);
  const age = Math.min(48, Math.floor((now.getTime() - i.createdAt.getTime()) / HOUR));
  const closing = i.inputClosesAt && i.inputClosesAt > now && i.inputClosesAt.getTime() - now.getTime() < 48 * HOUR ? 30 : 0;
  return severity + reports + age + closing + (i.escalated ? 100 : 0);
}

/** Age marker shown in the queue: amber after 12 hours, red after a day. */
export function ageLevel(createdAt: Date, now = new Date()): "ok" | "amber" | "red" {
  const h = (now.getTime() - createdAt.getTime()) / HOUR;
  return h > 24 ? "red" : h > 12 ? "amber" : "ok";
}

/** True when at least three reports arrived within one hour: often a sign of a coordinated campaign. */
export function reportBurst(times: Date[], size = 3, windowMinutes = 60): boolean {
  const t = times.map((d) => d.getTime()).sort((a, b) => a - b);
  for (let i = 0; i + size - 1 < t.length; i++) if (t[i + size - 1] - t[i] <= windowMinutes * 60_000) return true;
  return false;
}

/**
 * Groups near-identical items (same clause, almost the same words) so a moderator can decide a
 * copy-and-paste flood in one go. Returns a cluster id per item id; items on their own get none.
 */
export function duplicateClusters(items: { id: string; clauseId: string; text: string }[], threshold = 0.9): Map<string, string> {
  const parent = new Map(items.map((i) => [i.id, i.id]));
  const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
  for (let a = 0; a < items.length; a++)
    for (let b = a + 1; b < items.length; b++)
      if (items[a].clauseId === items[b].clauseId && similarity(items[a].text, items[b].text) >= threshold) parent.set(find(items[b].id), find(items[a].id));
  const size = new Map<string, number>();
  items.forEach((i) => size.set(find(i.id), (size.get(find(i.id)) ?? 0) + 1));
  const out = new Map<string, string>();
  items.forEach((i) => { const r = find(i.id); if ((size.get(r) ?? 0) > 1) out.set(i.id, r); });
  return out;
}

export function claimActive(claimedAt: Date | null, now = new Date()): boolean {
  return !!claimedAt && now.getTime() - claimedAt.getTime() < CLAIM_MINUTES * 60_000;
}

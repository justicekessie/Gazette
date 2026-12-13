/** Pure helpers for the contribution heatmap. Dates are UTC calendar days ("YYYY-MM-DD"); Ghana keeps UTC all year. */

export const ACTIVITY_KINDS = ["proposals", "endorsements", "changeRequests"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
export const ACTIVITY_LABEL: Record<ActivityKind, [string, string]> = {
  proposals: ["proposal", "proposals"],
  endorsements: ["endorsement", "endorsements"],
  changeRequests: ["change request", "change requests"],
};
/** Counts per kind for one day, in ACTIVITY_KINDS order. */
export type DayCounts = [number, number, number];

const DAY = 86_400_000;
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
export const parseDay = (s: string) => new Date(`${s}T00:00:00Z`);
export const addDays = (s: string, n: number) => isoDay(new Date(parseDay(s).getTime() + n * DAY));

/** The window shown: a calendar year, or the last year ending today (as the default view). */
export function activityRange(year: number | null, today = new Date()): { from: string; to: string } {
  const t = isoDay(today);
  if (year === null) return { from: addDays(t, -364), to: t };
  const end = `${year}-12-31`;
  return { from: `${year}-01-01`, to: end < t ? end : t };
}

/** Weeks (columns, Sunday first) covering the range. Days outside it are null. */
export function weekColumns(from: string, to: string): (string | null)[][] {
  const start = addDays(from, -parseDay(from).getUTCDay());
  const cols: (string | null)[][] = [];
  for (let d = start; d <= to; ) {
    const col: (string | null)[] = [];
    for (let i = 0; i < 7; i++, d = addDays(d, 1)) col.push(d >= from && d <= to ? d : null);
    cols.push(col);
  }
  return cols;
}

/** Thresholds for levels 1-4, from the quartiles of the active days, so one busy day doesn't wash the rest out. */
export function levelThresholds(totals: number[]): [number, number, number] {
  const active = totals.filter((n) => n > 0).sort((a, b) => a - b);
  if (!active.length) return [1, 1, 1];
  const q = (p: number) => active[Math.min(active.length - 1, Math.floor(p * active.length))];
  const t2 = Math.max(2, q(0.5)), t3 = Math.max(t2 + 1, q(0.75)), t4 = Math.max(t3 + 1, q(0.9));
  return [t2, t3, t4];
}
export function levelOf(n: number, [t2, t3, t4]: [number, number, number]): 0 | 1 | 2 | 3 | 4 {
  if (n <= 0) return 0;
  if (n >= t4) return 4;
  if (n >= t3) return 3;
  if (n >= t2) return 2;
  return 1;
}

export const total = (c: DayCounts | undefined) => (c ? c[0] + c[1] + c[2] : 0);

/** "2 proposals, 1 endorsement" */
export function describeCounts(c: DayCounts | undefined): string {
  if (!c || !total(c)) return "";
  return ACTIVITY_KINDS.map((k, i) => (c[i] ? `${c[i]} ${ACTIVITY_LABEL[k][c[i] === 1 ? 0 : 1]}` : "")).filter(Boolean).join(", ");
}

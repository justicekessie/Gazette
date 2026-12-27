/**
 * Rules for a bill's public input window, shared by the Clerk's calendar (which greys out dates that break
 * them) and the server (which refuses them). Dates are calendar days, as "YYYY-MM-DD".
 */
export const WINDOW_MIN_DAYS = 7;
/** A bill the Speaker certifies urgent may be read sooner, so its window may be shorter. */
export const WINDOW_MIN_DAYS_URGENT = 3;
export const WINDOW_MAX_DAYS = 90;

const DAY = 86_400_000;
export const ymd = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => ymd(new Date(Date.parse(`${s}T00:00:00Z`) + n * DAY));
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

export interface WindowContext {
  /** The Gazette date: input cannot open before the public can read the bill. */
  gazettedAt: string | null;
  /** First reading, if set: input must close by then, because the House takes the bill from that day. */
  firstReadingAt?: string | null;
  urgent?: boolean;
  /** The window already saved, if any. Once it has opened, its start is fixed. */
  currentOpens?: string | null;
  /** Today. Live windows cannot be set in the past; a bill's earlier record can (intake). */
  today?: string | null;
}

export interface WindowLimits {
  openFrom: string | null; openTo: string | null; openFixed: string | null;
  minDays: number; maxDays: number; closeBy: string | null; closeFrom: string | null;
}

export function windowLimits(c: WindowContext): WindowLimits {
  const minDays = c.urgent ? WINDOW_MIN_DAYS_URGENT : WINDOW_MIN_DAYS;
  const openFixed = c.today && c.currentOpens && c.currentOpens <= c.today ? c.currentOpens : null;
  const floors = [c.gazettedAt, c.today].filter(Boolean) as string[];
  const openFrom = openFixed ?? (floors.length ? floors.sort().at(-1)! : null);
  const closeBy = c.firstReadingAt ?? null;
  const openTo = openFixed ?? (closeBy ? addDays(closeBy, -minDays) : null);
  const closeFrom = c.today ? addDays(c.today, 1) : null;
  return { openFrom, openTo, openFixed, minDays, maxDays: WINDOW_MAX_DAYS, closeBy, closeFrom };
}

/** The earliest and latest closing dates allowed for a given opening date. */
export function closeRange(opens: string, l: WindowLimits) {
  let from = addDays(opens, l.minDays), to = addDays(opens, l.maxDays);
  if (l.closeFrom && l.closeFrom > from) from = l.closeFrom;
  if (l.closeBy && l.closeBy < to) to = l.closeBy;
  return { from, to };
}

const nice = (s: string) => new Date(`${s}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/** Returns what is wrong with a window, in words the Clerk can act on, or null when it is sound. */
export function windowProblem(opens: string, closes: string, c: WindowContext): string | null {
  const l = windowLimits(c);
  if (l.openFixed && opens !== l.openFixed) return `Public input opened on ${nice(l.openFixed)}. The start of an open window cannot change; you can move its end.`;
  if (c.gazettedAt && opens < c.gazettedAt) return "Public input cannot open before the bill is gazetted.";
  if (!l.openFixed && c.today && opens < c.today) return "Public input cannot open in the past.";
  if (closes <= opens) return "The window must end after it starts.";
  const len = daysBetween(opens, closes);
  if (len < l.minDays) return c.urgent ? `Even for an urgent bill, give the public at least ${l.minDays} days.` : `Give the public at least ${l.minDays} days to read and respond (or ${WINDOW_MIN_DAYS_URGENT} if the Speaker certifies the bill urgent).`;
  if (len > l.maxDays) return `A window can last at most ${l.maxDays} days.`;
  if (l.closeFrom && closes < l.closeFrom) return "The window cannot close today or in the past.";
  if (l.closeBy && closes > l.closeBy) return `Public input must close by the first reading on ${nice(l.closeBy)}.`;
  return null;
}

/** Labels for how themes were made. Shared by server and client; no I/O. */

/** How a theme was made: grouped by AI, grouped automatically by keyword, or neither (sample data). */
export type Grouping = "ai" | "auto" | null;
export const groupingOf = (engine: string): Grouping => (engine === "openai" ? "ai" : engine === "keywords" ? "auto" : null);
/** The label shown next to published themes, e.g. "grouped by AI, checked by people". */
export function groupingNote(ts: { grouping: Grouping }[]) {
  if (ts.some((t) => t.grouping === "ai")) return "grouped by AI, checked by people";
  if (ts.some((t) => t.grouping === "auto")) return "grouped automatically, checked by people";
  return "";
}

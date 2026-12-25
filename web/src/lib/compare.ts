/** Pure helpers for the Compare page: align two versions, and find related existing law. */
import { dayPeriods } from "./ai/rules";
import { similarity } from "./text";

export type SnapClause = { key: string; num: number; heading: string; text: string };
export type Mark = "same" | "changed" | "added" | "removed";
export type Row = { key: string; num: number; heading: string; from: string | null; to: string | null; mark: Mark };

/** Line up two snapshots clause by clause, in the order of the newer one, removed clauses last. */
export function alignVersions(from: SnapClause[], to: SnapClause[]): Row[] {
  const old = new Map(from.map((c) => [c.key, c]));
  const rows: Row[] = to.map((c) => {
    const o = old.get(c.key);
    return { key: c.key, num: c.num, heading: c.heading, from: o?.text ?? null, to: c.text, mark: !o ? "added" : norm(o.text) === norm(c.text) ? "same" : "changed" };
  });
  const kept = new Set(to.map((c) => c.key));
  for (const c of from) if (!kept.has(c.key)) rows.push({ key: c.key, num: c.num, heading: c.heading, from: c.text, to: null, mark: "removed" });
  return rows;
}
const norm = (s: string) => s.replace(/\s+/g, " ").trim();

export function countMarks(rows: Row[]) {
  return { changed: rows.filter((r) => r.mark === "changed").length, added: rows.filter((r) => r.mark === "added").length, removed: rows.filter((r) => r.mark === "removed").length };
}

/** Group runs of unchanged clauses so the table stays short: "1–4 unchanged". */
export function collapseSame(rows: Row[]): (Row | { same: Row[] })[] {
  const out: (Row | { same: Row[] })[] = [];
  for (const r of rows) {
    const last = out[out.length - 1];
    if (r.mark === "same" && last && "same" in last) last.same.push(r);
    else out.push(r.mark === "same" ? { same: [r] } : r);
  }
  return out;
}

export type Ref = { citation: string; title: string; text: string; isSample: boolean };
export type LawMatch = { clause: SnapClause; ref: Ref; score: number; ours: number[]; theirs: number[]; differs: boolean };

/** For each clause, the most similar provision in the reference library, if any is close enough. */
export function relatedLaw(clauses: SnapClause[], refs: Ref[], threshold = 0.08): LawMatch[] {
  const out: LawMatch[] = [];
  for (const clause of clauses) {
    let best: { ref: Ref; score: number } | null = null;
    for (const ref of refs) {
      const score = similarity(clause.text, ref.text);
      if (score >= threshold && (!best || score > best.score)) best = { ref, score };
    }
    if (!best) continue;
    const ours = dayPeriods(clause.text), theirs = dayPeriods(best.ref.text);
    out.push({ clause, ref: best.ref, score: best.score, ours, theirs, differs: ours.length > 0 && theirs.length > 0 && !theirs.some((d) => ours.includes(d)) });
  }
  return out;
}

/** Split text so time periods ("thirty days", "14 days") can be highlighted. */
export function periodParts(text: string): { text: string; period: boolean }[] {
  const parts: { text: string; period: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(/\b(?:[a-z]+(?:-[a-z]+)?|\d+)\s+(?:working\s+)?days?\b/gi)) {
    if (!dayPeriods(m[0]).length) continue;
    if (m.index! > last) parts.push({ text: text.slice(last, m.index), period: false });
    parts.push({ text: m[0], period: true });
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), period: false });
  return parts;
}

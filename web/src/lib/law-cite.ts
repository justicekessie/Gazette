/**
 * Find citations of the Constitution in a piece of text, so they can be shown as links:
 * "article 108 of the Constitution", "articles 106 and 108 of this Constitution", "article 19(2)(a) of the Constitution".
 * Browser-safe: no database.
 */
export type CiteSegment = { text: string; article?: string };

const RE = /\b(articles?)\s+(\d{1,3}(?:\s*\(\d+\))?(?:\s*\([a-z]{1,4}\))*(?:\s*(?:,|and|or|to)\s*\d{1,3}(?:\s*\(\d+\))?(?:\s*\([a-z]{1,4}\))*)*)\s+of\s+(this|the)\s+Constitution\b/gi;

/**
 * Split text into plain runs and article numbers to link. With `inside` (reading the Constitution itself),
 * "of this Constitution" counts; in a bill only "of the Constitution" does.
 */
export function constitutionCitations(text: string, opts: { inside?: boolean } = {}): CiteSegment[] {
  const out: CiteSegment[] = [];
  let last = 0;
  for (const m of text.matchAll(RE)) {
    if (!opts.inside && m[3].toLowerCase() === "this") continue;
    const start = m.index!;
    const nums = m[2];
    const numsAt = start + m[0].indexOf(nums, m[1].length);
    if (numsAt > last) out.push({ text: text.slice(last, numsAt) });
    // Link each article number; clause and paragraph brackets stay as plain text beside it.
    let i = 0;
    for (const n of nums.matchAll(/\(\d+\)|\([a-z]{1,4}\)|\d{1,3}/g)) {
      if (n.index! > i) out.push({ text: nums.slice(i, n.index!) });
      out.push(n[0].startsWith("(") ? { text: n[0] } : { text: n[0], article: n[0] });
      i = n.index! + n[0].length;
    }
    if (i < nums.length) out.push({ text: nums.slice(i) });
    last = numsAt + nums.length;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  // Join adjacent plain runs.
  return out.reduce<CiteSegment[]>((a, s) => {
    const p = a[a.length - 1];
    if (p && !p.article && !s.article) p.text += s.text; else a.push({ ...s });
    return a;
  }, []);
}

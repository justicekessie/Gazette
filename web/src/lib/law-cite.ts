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

export type LawSegment = { text: string; href?: string; title?: string };
const SEC_RE = /\b(sections?)\s+(\d{1,3}(?:\s*\(\d+\))?(?:\s*\([a-z]{1,4}\))*(?:\s*(?:,|and|or|to)\s*\d{1,3}(?:\s*\(\d+\))?(?:\s*\([a-z]{1,4}\))*)*)\s+of\s+the\s+([A-Z][^()]{2,90}?,\s*\d{4})\s*\(Act\s+(\d{2,4})\)/g;
const ACT_RE = /\(Act\s+(\d{2,4})\)/g;

/**
 * Citations of the Constitution and of Acts in the library, as links. `acts` maps an Act's number to its slug,
 * for Acts that are published; `constitution` is the Constitution's page, or null when it is not published.
 */
export function lawCitations(text: string, opts: { inside?: boolean; constitution?: string | null; acts?: Record<string, string> } = {}): LawSegment[] {
  // Mark every span to link, then cut the text at the marks.
  const marks: { at: number; end: number; href: string; title: string }[] = [];
  if (opts.constitution !== null) {
    let pos = 0;
    for (const seg of constitutionCitations(text, { inside: opts.inside })) {
      if (seg.article) marks.push({ at: pos, end: pos + seg.text.length, href: `${opts.inside ? "" : opts.constitution ?? "/law/constitution"}#art_${seg.article}`, title: `Article ${seg.article} of the Constitution` });
      pos += seg.text.length;
    }
  }
  const acts = opts.acts ?? {};
  for (const m of text.matchAll(SEC_RE)) {
    const slug = acts[m[4]];
    if (!slug) continue;
    const numsAt = m.index! + m[0].indexOf(m[2], m[1].length);
    for (const n of m[2].matchAll(/\(\d+\)|\([a-z]{1,4}\)|\d{1,3}/g)) {
      if (n[0].startsWith("(")) continue;
      marks.push({ at: numsAt + n.index!, end: numsAt + n.index! + n[0].length, href: `/law/${slug}#sec_${n[0]}`, title: `Section ${n[0]} of Act ${m[4]}` });
    }
  }
  for (const m of text.matchAll(ACT_RE)) {
    const slug = acts[m[1]];
    if (slug) marks.push({ at: m.index! + 1, end: m.index! + m[0].length - 1, href: `/law/${slug}`, title: `Act ${m[1]} in the law library` });
  }
  marks.sort((a, b) => a.at - b.at);
  const out: LawSegment[] = [];
  let last = 0;
  for (const k of marks) {
    if (k.at < last) continue;
    if (k.at > last) out.push({ text: text.slice(last, k.at) });
    out.push({ text: text.slice(k.at, k.end), href: k.href, title: k.title });
    last = k.end;
  }
  if (last < text.length) out.push({ text: text.slice(last) });
  return out;
}

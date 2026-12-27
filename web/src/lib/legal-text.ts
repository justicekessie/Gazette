/**
 * Reading the structure of legal text, without AI: subsections (1), paragraphs (a), subparagraphs (i),
 * the numbering of each level, cross-references to sections, and defined terms.
 * Pure functions, safe in the browser.
 */
export type Level = 0 | 1 | 2 | 3;
export type Piece = { level: Level; label: string; text: string };

const ROMAN = ["i", "ii", "iii", "iv", "v", "vi", "vii", "viii", "ix", "x", "xi", "xii", "xiii", "xiv", "xv"];
const LETTERS = "abcdefghijklmnopqrstuvwxyz".split("");

const REF_WORD = /\b(?:sub)?(?:sections?|paragraphs?|clauses?|regulations?|articles?)\s*$/i;

/**
 * Markers that start a new piece. A subsection marker (1) starts the text or follows a sentence or
 * line break; a paragraph marker (a) or (iv) may follow any word ("if it (a) identifies"). Either is a
 * cross-reference, not a new piece, when it follows a word like "subsection" or "paragraph".
 */
function markers(text: string) {
  const out: { at: number; end: number; label: string }[] = [];
  for (const m of text.matchAll(/\((\d{1,3}|[a-z]{1,2}|[ivx]{1,5})\)\s+/g)) {
    const at = m.index!, before = text.slice(0, at);
    if (REF_WORD.test(before)) continue;
    const digit = /^\d+$/.test(m[1]);
    if (digit ? !(at === 0 || /(?:[.;:—–]\s+|\n\s*|^\s*)$/.test(before)) : !(at === 0 || /\s$/.test(before))) continue;
    out.push({ at, end: at + m[0].length, label: m[1] });
  }
  return out;
}

function levelOf(label: string, prev: Level): Level {
  if (/^\d+$/.test(label)) return 1;
  // "i", "v" and "x" are both letters and Roman numerals: after a paragraph, read them as subparagraphs.
  if (/^[ivx]+$/.test(label) && (label.length > 1 || prev >= 2)) return 3;
  return 2;
}

export function parseStructure(text: string): Piece[] {
  const out: Piece[] = [];
  let prev: Level = 0;
  const marks = markers(text);
  if (!marks.length) return text.trim() ? [{ level: 0, label: "", text: text.trim() }] : [];
  const lead = text.slice(0, marks[0].at).trim();
  if (lead) out.push({ level: 0, label: "", text: lead });
  marks.forEach((k, i) => {
    const level = levelOf(k.label, prev);
    prev = level;
    out.push({ level, label: k.label, text: text.slice(k.end, marks[i + 1]?.at ?? text.length).trim() });
  });
  return out;
}

/** Gaps or repeats in the numbering of each level, e.g. "(1), (3)" or "(a), (c)". */
export function numberingIssues(pieces: Piece[]): string[] {
  const issues: string[] = [];
  const expect = (level: Level, i: number) => (level === 1 ? String(i + 1) : level === 2 ? LETTERS[i] : ROMAN[i]);
  const counters: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
  for (const p of pieces) {
    if (p.level === 0) continue;
    if (p.level === 1) { counters[2] = 0; counters[3] = 0; }
    if (p.level === 2) counters[3] = 0;
    const want = expect(p.level, counters[p.level]);
    if (p.label !== want) issues.push(`(${p.label}) should be (${want})`);
    counters[p.level]++;
  }
  return issues;
}

/** References to sections of this bill: "section 4", "sections 2 and 3", "subsection (2)" is ignored. */
export function crossReferences(text: string, known: number[]): { num: number; ok: boolean }[] {
  const out: { num: number; ok: boolean }[] = [];
  for (const m of text.matchAll(/\bsections?\s+(\d+)(?:\s*(?:,|and|or|to)\s*(\d+))*/gi))
    for (const n of m[0].match(/\d+/g) ?? []) out.push({ num: Number(n), ok: known.includes(Number(n)) });
  return out.filter((r, i) => out.findIndex((x) => x.num === r.num) === i);
}

/** Terms the text defines: “term” means … or “term” includes … */
export function definedTerms(text: string): string[] {
  return [...new Set([...text.matchAll(/[“"]([^”"]{2,60})[”"]\s+(?:means|includes|has the meaning)/g)].map((m) => m[1]))];
}

/** Next marker to insert at a level, given the text so far. */
export function nextMarker(text: string, level: 1 | 2 | 3): string {
  const pieces = parseStructure(text);
  let n = 0;
  for (let i = pieces.length - 1; i >= 0; i--) {
    const p = pieces[i];
    if (p.level === level) n++;
    else if (p.level < level && p.level !== 0) break;
  }
  return level === 1 ? `(${n + 1})` : level === 2 ? `(${LETTERS[n] ?? "a"})` : `(${ROMAN[n] ?? "i"})`;
}

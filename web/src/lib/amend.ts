/**
 * Drafting an amendment to existing law: from a provision in the library and what should change, the amending
 * clause in the usual form ("Section 18 of the ... Act, 2019 (Act 989) is amended by the substitution for
 * subsection (1) of ..."), and the provision before and after, for tracked changes. Browser-safe.
 */
export type AmendBlock = { level: number; label: string | null; text: string };
export type AmendKind = "substitute" | "words" | "insert" | "repeal";
export interface AmendWork { kind: string; title: string; citation: string }
export interface AmendProvision { kind: string; num: string | null; heading: string | null; blocks: AmendBlock[] }
export interface AmendSpec {
  kind: AmendKind;
  /** The subsection (or clause) to change, by its label; null for the whole provision. */
  target: string | null;
  /** New wording, for a substitution or an insertion. */
  text?: string;
  /** For "words": the words to change, and what replaces them (empty to delete them). */
  find?: string;
  replace?: string;
}

const q = (s: string) => `“${s}”`;
const isConst = (w: AmendWork) => w.kind === "constitution";
/** "article" or "section". */
export const unitOf = (w: AmendWork) => (isConst(w) ? "article" : "section");
/** What a numbered part of the provision is called: clause (1) of an article, subsection (1) of a section. */
export const partOf = (w: AmendWork) => (isConst(w) ? "clause" : "subsection");
/** "the Right to Information Act, 2019 (Act 989)" or "the Constitution". */
const lawName = (w: AmendWork) => (isConst(w) ? "the Constitution" : `the ${w.title}`);
const shortRef = (w: AmendWork) => (isConst(w) ? "the Constitution" : w.citation);

/** The provision's text, one line per block, with its labels: what a reader would see. */
export function provisionText(blocks: AmendBlock[]) {
  return blocks.map((b) => `${"  ".repeat(Math.max(0, b.level - 1))}${b.label ? `(${b.label}) ` : ""}${b.text}`).join("\n");
}

/** Labels of the provision's numbered parts (subsections or clauses), the units an amendment can target. */
export const targets = (p: AmendProvision) => p.blocks.filter((b) => b.label && b.level === 1 && /^\d/.test(b.label)).map((b) => b.label!);

/** The range of blocks a target covers: its own block and everything nested under it. */
function span(blocks: AmendBlock[], label: string) {
  const i = blocks.findIndex((b) => b.label === label && b.level === 1);
  if (i < 0) return null;
  let j = i + 1;
  while (j < blocks.length && !(blocks[j].level <= 1 && blocks[j].label)) j++;
  return [i, j] as const;
}

/** Turn plain new wording into blocks, recognising (a), (b) and (i) markers at line starts. */
function blocksFrom(text: string, baseLevel: number, label: string | null): AmendBlock[] {
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);
  const out: AmendBlock[] = [];
  lines.forEach((l, i) => {
    const m = l.match(/^\(([a-z]{1,2}|[ivx]{1,5})\)\s+(.*)$/);
    if (i === 0) out.push({ level: baseLevel, label, text: label && l.startsWith(`(${label})`) ? l.replace(`(${label})`, "").trim() : l });
    else if (m) out.push({ level: baseLevel + (/^[ivx]+$/.test(m[1]) && out.some((b) => /^[a-z]$/.test(b.label ?? "")) ? 2 : 1), label: m[1], text: m[2] });
    else out.push({ level: baseLevel, label: null, text: l });
  });
  return out;
}

/** The label given to a new subsection inserted after another: (3) → (3A), (3A) → (3B). */
export function insertedLabel(after: string, existing: string[]) {
  const m = after.match(/^(\d+)([A-Z]?)$/);
  if (!m) return `${after}A`;
  let letter = m[2] ? String.fromCharCode(m[2].charCodeAt(0) + 1) : "A";
  while (existing.includes(`${m[1]}${letter}`)) letter = String.fromCharCode(letter.charCodeAt(0) + 1);
  return `${m[1]}${letter}`;
}

export interface Drafted { heading: string; clause: string; before: string; after: string; error: string | null }

export function draftAmendment(work: AmendWork, p: AmendProvision, spec: AmendSpec): Drafted {
  const unit = unitOf(work), part = partOf(work), num = p.num ?? "";
  const Cite = `${unit[0].toUpperCase()}${unit.slice(1)} ${num} of ${lawName(work)}`;
  const before = provisionText(p.blocks);
  const fail = (error: string): Drafted => ({ heading: "", clause: "", before, after: before, error });
  const heading = `${spec.kind === "repeal" && !spec.target ? "Repeal" : "Amendment"} of ${unit} ${num} of ${shortRef(work)}`;
  const where = spec.target ? span(p.blocks, spec.target) : ([0, p.blocks.length] as const);
  if (spec.target && !where) return fail(`${part[0].toUpperCase()}${part.slice(1)} (${spec.target}) is not in this ${unit}.`);
  const [a, b] = where!;
  const newText = (spec.text ?? "").replace(/\r/g, "").trim();
  let blocks = p.blocks.map((x) => ({ ...x }));
  let clause = "";

  if (spec.kind === "repeal") {
    if (spec.target) { blocks.splice(a, b - a); clause = `${Cite} is amended by the repeal of ${part} (${spec.target}).`; }
    else { blocks = []; clause = `${Cite} is repealed.`; }
  } else if (spec.kind === "substitute") {
    if (newText.length < 5) return fail("Write the new wording.");
    if (spec.target) {
      const nb = blocksFrom(newText, 1, spec.target);
      blocks.splice(a, b - a, ...nb);
      clause = `${Cite} is amended by the substitution for ${part} (${spec.target}) of\n\n${q(provisionText(nb))}`;
    } else {
      const nb = blocksFrom(newText, p.blocks.some((x) => x.label && x.level === 1) ? 1 : 0, null);
      blocks = nb.map((x, i) => (i === 0 && /^\(\d+[A-Z]?\)/.test(newText) ? { ...x, label: newText.match(/^\((\d+[A-Z]?)\)/)![1], text: x.text.replace(/^\(\d+[A-Z]?\)\s*/, "") } : x));
      const head = p.heading ? `${p.heading}\n` : "";
      clause = `${lawName(work)[0].toUpperCase()}${lawName(work).slice(1)} is amended by the substitution for ${unit} ${num} of\n\n${q(`${head}${num}. ${provisionText(blocks)}`)}`;
    }
  } else if (spec.kind === "words") {
    const find = (spec.find ?? "").trim(), repl = (spec.replace ?? "").trim();
    if (!find) return fail("Say which words to change.");
    const scope = blocks.slice(a, b);
    const hits = scope.filter((x) => x.text.includes(find)).length;
    if (!hits) return fail(`“${find}” does not appear in ${spec.target ? `${part} (${spec.target})` : `this ${unit}`}.`);
    for (let i = a; i < b; i++) blocks[i] = { ...blocks[i], text: blocks[i].text.split(find).join(repl) };
    const inPart = spec.target ? ` in ${part} (${spec.target})` : "";
    clause = repl
      ? `${Cite} is amended${inPart} by the substitution for ${q(find)} of ${q(repl)}.`
      : `${Cite} is amended${inPart} by the deletion of ${q(find)}.`;
  } else if (spec.kind === "insert") {
    if (!spec.target) return fail(`Choose the ${part} the new one follows.`);
    if (newText.length < 5) return fail(`Write the new ${part}.`);
    const label = insertedLabel(spec.target, targets(p));
    const nb = blocksFrom(newText, 1, label);
    blocks.splice(b, 0, ...nb);
    clause = `${Cite} is amended by the insertion after ${part} (${spec.target}) of\n\n${q(provisionText(nb))}`;
  }
  return { heading, clause, before, after: provisionText(blocks), error: null };
}

/** A short title for a bill amending this law: "Right to Information (Amendment) Bill, 2027". */
export function amendingBillTitle(work: AmendWork, year = new Date().getFullYear()) {
  if (isConst(work)) return `Constitution of the Republic of Ghana (Amendment) Bill, ${year}`;
  const base = work.title.replace(/\s*\(Act \d+\)$/, "").replace(/,\s*\d{4}$/, "").replace(/\s+Act$/, "");
  return `${base} (Amendment) Bill, ${year}`;
}

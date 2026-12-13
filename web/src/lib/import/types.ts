/**
 * Bill import: shared types and pure helpers, safe for the browser. A file is read on the server,
 * turned into this structure (by OpenAI when configured, by the rule-based splitter otherwise),
 * shown to a person to check and correct, and only then saved.
 */
import { normaliseSpace, similarity } from "../text";

export const IMPORT_EXTENSIONS = [".pdf", ".docx", ".md", ".markdown", ".txt"] as const;
/** Vercel refuses request bodies over 4.5 MB, so keep uploads under that. */
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;

export interface ImportedClause {
  part: string;
  heading: string;
  text: string;
  /** False when the clause text could not be found word for word in the file: check it closely. */
  verbatim: boolean;
}

/** An existing bill the upload looks like, so it can be imported as a new version of it. */
export interface ImportMatch {
  slug: string;
  title: string;
  track: string;
  currentVersion: string;
  /** 0 to 1: how sure we are it is the same bill. */
  score: number;
  changes: VersionChanges;
}

export interface ParsedImport {
  /** "openai" when the LLM structured the file, "rules" when the rule-based splitter did. */
  engine: "openai" | "rules";
  model: string | null;
  fileName: string;
  fileKind: string;
  title: string;
  summary: string;
  sponsor: string;
  /** e.g. "As gazetted", "As amended by the Committee", "Draft 3", from the document itself. */
  versionLabel: string;
  noticeNumber: string;
  /** ISO date found on the document (Gazette or document date), or "". */
  documentDate: string;
  clauses: ImportedClause[];
  /** Plain-language notes for the reviewer, e.g. pages that could not be read. */
  warnings: string[];
  matches: ImportMatch[];
}

export interface ClauseLike { key?: string; num?: number; part: string; heading: string; text: string }

export interface ClausePairing {
  /** Index into the existing clauses, or null for a new clause. */
  from: number | null;
  /** Index into the incoming clauses, or null for a clause the new version leaves out. */
  to: number | null;
  status: "same" | "changed" | "added" | "removed";
}

export interface VersionChanges { same: number; changed: number; added: number; removed: number; pairs: ClausePairing[] }

/** A clause left out of a later version stays on the record with this text. */
export const omittedText = (version: string) => `[Omitted in version ${version}]`;
export const isOmitted = (text: string) => /^\[Omitted in version [\d.]+\]$/.test(text);

const norm = (s: string) => normaliseSpace(s).toLowerCase();

/**
 * Pairs the clauses of an incoming version with the existing ones: first by identical heading,
 * then by similar heading or text, keeping order. Renumbering alone does not count as a change.
 */
export function compareVersions(existing: ClauseLike[], incoming: ClauseLike[]): VersionChanges {
  const used = new Set<number>();
  const target: (number | null)[] = incoming.map(() => null);
  incoming.forEach((c, j) => {
    const i = existing.findIndex((e, k) => !used.has(k) && norm(e.heading) === norm(c.heading) && norm(c.heading) !== "");
    if (i >= 0) { used.add(i); target[j] = i; }
  });
  incoming.forEach((c, j) => {
    if (target[j] !== null) return;
    let best = -1, bestScore = 0;
    existing.forEach((e, k) => {
      if (used.has(k)) return;
      const s = Math.max(similarity(e.heading, c.heading), similarity(e.text, c.text));
      if (s > bestScore) { best = k; bestScore = s; }
    });
    if (best >= 0 && bestScore >= 0.45) { used.add(best); target[j] = best; }
  });

  const pairs: ClausePairing[] = incoming.map((c, j) => {
    const i = target[j];
    if (i === null) return { from: null, to: j, status: "added" };
    const e = existing[i];
    const same = norm(e.text) === norm(c.text) && norm(e.heading) === norm(c.heading);
    return { from: i, to: j, status: same ? "same" : "changed" };
  });
  existing.forEach((_, i) => { if (!used.has(i)) pairs.push({ from: i, to: null, status: "removed" }); });
  const count = (s: ClausePairing["status"]) => pairs.filter((p) => p.status === s).length;
  return { same: count("same"), changed: count("changed"), added: count("added"), removed: count("removed"), pairs };
}

/** Comparable form for the word-for-word check: letters and digits only, lower case. */
function squash(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

/**
 * True when the clause text appears in the source document, ignoring spacing, punctuation, line
 * breaks and hyphenation. The LLM is told to copy text exactly; this catches it when it does not.
 */
export function foundInSource(text: string, source: string): boolean {
  const t = squash(text);
  if (!t) return false;
  const s = squash(source);
  if (s.includes(t)) return true;
  // Long clauses can be interrupted in the file by page headers or margin notes: accept the clause
  // when every 60-character stretch of it appears in the source.
  if (t.length < 120) return false;
  for (let i = 0; i < t.length; i += 60) if (!s.includes(t.slice(i, i + 60))) return false;
  return true;
}

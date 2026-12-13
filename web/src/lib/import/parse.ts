import "server-only";
import type { User } from "@prisma/client";
import OpenAI from "openai";
import { db } from "../db";
import { DomainError } from "../errors";
import { parseBillText } from "../billtext";
import { normaliseSpace, similarity } from "../text";
import { canRecordHouseSteps, isMP } from "../permissions";
import { OPENAI_MAX_CHARS, OPENAI_MODEL, OpenAIRefusalError, openaiConfigured, structureWithOpenAI, type BillStructure } from "../ai/openai";
import { extractText } from "./extract";
import { compareVersions, foundInSource, isOmitted, type ImportMatch, type ParsedImport } from "./types";

/** Who can upload: the Clerk (gazetted bills) and verified MPs (their drafts). */
export async function canImport(u: User | null | undefined) {
  return !!u && (canRecordHouseSteps(u) || (await isMP(u)));
}

/** Bills this person could add a new version to: every gazetted bill for the Clerk, their own drafts for an MP. */
async function versionCandidates(u: User) {
  const where = canRecordHouseSteps(u)
    ? { track: "gazetted" }
    : { track: "draft", sponsorships: { some: { userId: u.id, acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null } } };
  return db.bill.findMany({
    where,
    select: { slug: true, title: true, track: true, currentVersion: true, clauses: { orderBy: { order: "asc" }, select: { part: true, heading: true, text: true } } },
  });
}

const titleKey = (t: string) => t.toLowerCase().replace(/\b(the|bill|act|draft)\b|,?\s*\d{4}/g, " ");

export async function findMatches(u: User, title: string, clauses: { part: string; heading: string; text: string }[]): Promise<ImportMatch[]> {
  const out: ImportMatch[] = [];
  for (const b of await versionCandidates(u)) {
    const changes = compareVersions(b.clauses.filter((c) => !isOmitted(c.text)), clauses);
    const paired = changes.same + changes.changed;
    const overlap = paired / Math.max(b.clauses.length, clauses.length, 1);
    const t = title ? similarity(titleKey(b.title), titleKey(title)) : 0;
    const exactTitle = !!title && normaliseSpace(titleKey(b.title)) === normaliseSpace(titleKey(title));
    const score = Math.min(1, exactTitle ? 0.6 + 0.4 * overlap : 0.45 * t + 0.55 * overlap);
    if (score >= 0.35) out.push({ slug: b.slug, title: b.title, track: b.track, currentVersion: b.currentVersion, score: Math.round(score * 100) / 100, changes });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 3);
}

function fromStructure(s: BillStructure) {
  return s.parts.flatMap((p) => p.clauses.map((c) => ({ part: normaliseSpace(p.title) || "Part I", heading: normaliseSpace(c.heading), text: normaliseSpace(c.text) })));
}

/** First line that looks like a bill title, for the rule-based fallback. */
function guessTitle(text: string) {
  const line = text.split(/\n/).map((l) => l.replace(/^#+\s*/, "").trim()).find((l) => /\b(bill|act)\b/i.test(l) && l.length < 160);
  return line ? normaliseSpace(line) : "";
}

/**
 * Reads an uploaded file into a bill structure for a person to check. Nothing is saved here.
 * With OPENAI_API_KEY set, OpenAI structures the text; without it, or if the call fails, the
 * rule-based splitter does, and the reviewer is told.
 */
export async function parseUpload(u: User, file: { name: string; bytes: Uint8Array }, opts: { useAI?: boolean } = {}): Promise<ParsedImport> {
  if (!(await canImport(u))) throw new DomainError("Only the Clerk and verified MPs can import bills from files.", "forbidden");
  const extracted = await extractText(file.name, file.bytes);
  const warnings = [...extracted.warnings];
  const scanned = extracted.kind === "pdf" && normaliseSpace(extracted.text).length < 200;
  const useAI = opts.useAI ?? openaiConfigured();

  let engine: ParsedImport["engine"] = "rules";
  let s: BillStructure | null = null;
  if (useAI) {
    if (extracted.text.length > OPENAI_MAX_CHARS) warnings.push("The file is too long for the AI to read in one go, so the rule-based splitter was used.");
    else {
      try {
        s = await structureWithOpenAI({ fileName: file.name, text: extracted.text, pdf: scanned ? file.bytes : undefined });
        engine = "openai";
      } catch (e) {
        if (!(e instanceof OpenAIRefusalError) && !(e instanceof OpenAI.APIError)) console.error("OpenAI import failed", e);
        warnings.push(e instanceof OpenAIRefusalError ? e.message + " The rule-based splitter was used instead." : "The AI service could not read the file just now, so the rule-based splitter was used. You can try again later.");
      }
    }
  } else {
    warnings.push("AI reading is not set up, so clauses were split by rules. Check headings and Part titles carefully.");
  }
  if (!s && scanned) throw new DomainError("This PDF has no readable text (it may be a scan). Upload a Word or text version, or set up AI reading to read scanned pages.");

  const clauses = s ? fromStructure(s) : parseBillText(extracted.text).map((c) => ({ part: c.part, heading: c.heading, text: c.text }));
  // A scanned PDF has no text to check against; everything read from it must be checked by eye.
  const reviewed = clauses.filter((c) => c.heading || c.text).map((c) => ({ ...c, verbatim: !scanned && foundInSource(c.text, extracted.text) }));
  const notExact = reviewed.filter((c) => !c.verbatim).length;
  if (scanned) warnings.push("Read from scanned pages: compare every clause with the printed bill.");
  else if (notExact) warnings.push(`${notExact} clause${notExact > 1 ? "s" : ""} could not be matched word for word with the file. They are marked below: check them against the original.`);
  if (!reviewed.length) warnings.push("No numbered clauses were found. Check the file, or add clauses by hand.");

  const title = normaliseSpace(s?.title ?? "") || guessTitle(extracted.text);
  const iso = s?.documentDate && /^\d{4}-\d{2}-\d{2}$/.test(s.documentDate) && !Number.isNaN(new Date(s.documentDate).getTime()) ? s.documentDate : "";
  return {
    engine, model: engine === "openai" ? OPENAI_MODEL : null,
    fileName: file.name, fileKind: extracted.kind,
    title, summary: normaliseSpace(s?.summary ?? ""), sponsor: normaliseSpace(s?.sponsor ?? ""),
    versionLabel: normaliseSpace(s?.versionLabel ?? ""), noticeNumber: normaliseSpace(s?.noticeNumber ?? ""), documentDate: iso,
    clauses: reviewed,
    warnings: [...warnings, ...(s?.warnings ?? []).map(normaliseSpace).filter(Boolean)],
    matches: await findMatches(u, title, reviewed),
  };
}

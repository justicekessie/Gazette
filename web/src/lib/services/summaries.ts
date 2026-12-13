import type { Clause, PlainSummary, User } from "@prisma/client";
import { db, type Tx } from "../db";
import { DomainError } from "../errors";
import { sha256 } from "../crypto";
import { canEditSummaries, canSeeBill, ensure } from "../permissions";
import { normaliseSpace } from "../text";
import { openaiConfigured, OPENAI_MODEL, OpenAIRefusalError } from "../ai/openai";
import { audit } from "./audit";

/**
 * Plain-language summaries: unofficial, for citizens, shown beside the legal text.
 *
 * - An AI (OpenAI, when OPENAI_API_KEY is set) or a person drafts a summary. Drafts are never public.
 * - A sponsor of the bill or the Clerk's Office approves it; only approved summaries are published.
 * - Each summary records a hash of the text it describes. When an amendment changes the clause, the
 *   summary is shown as written for an earlier wording until someone checks it again.
 */

export const SUMMARY_LIMITS = { min: 20, clauseMax: 1200, billMax: 3000 } as const;

/** Target of a summary: null for the whole bill, or a clause key. */
export type SummaryTarget = string | null;

export const clauseSourceHash = (text: string) => sha256(text);
/** The whole-bill summary describes every clause, so any change to any clause makes it out of date. */
export const billSourceHash = (clauses: Pick<Clause, "key" | "heading" | "text">[]) =>
  sha256(clauses.map((c) => `${c.key}\u0000${c.heading}\u0000${c.text}`).join("\u0001"));

export function aiSummariesAvailable() {
  return openaiConfigured();
}

async function loadBill(slug: string) {
  const bill = await db.bill.findUnique({
    where: { slug },
    include: { clauses: { orderBy: { order: "asc" }, include: { plainSummary: true } }, plainSummaries: { where: { clauseId: null } } },
  });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  return bill;
}
type LoadedBill = Awaited<ReturnType<typeof loadBill>>;

async function loadForEditing(user: User, slug: string) {
  const bill = await loadBill(slug);
  ensure(await canEditSummaries(user, bill.id), "Only the bill's sponsors and the Clerk's Office can check plain-language summaries.");
  return bill;
}

function resolveTarget(bill: LoadedBill, target: SummaryTarget) {
  if (target === null) return { clause: null, existing: bill.plainSummaries[0] ?? null, hash: billSourceHash(bill.clauses), label: "whole bill" };
  const clause = bill.clauses.find((c) => c.key === target);
  if (!clause) throw new DomainError("Clause not found.", "not_found");
  return { clause, existing: clause.plainSummary, hash: clauseSourceHash(clause.text), label: `clause ${clause.num}` };
}

function cleanText(raw: string, target: SummaryTarget) {
  const text = raw.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  const max = target === null ? SUMMARY_LIMITS.billMax : SUMMARY_LIMITS.clauseMax;
  if (text.length < SUMMARY_LIMITS.min) throw new DomainError("Write at least a full sentence.");
  if (text.length > max) throw new DomainError(`Keep it under ${max} characters. Plain-language summaries should be short.`);
  return text;
}

/* ---------- reading ---------- */

const summaryState = (s: PlainSummary | null, currentHash: string) => s && ({
  text: s.text, status: s.status as "draft" | "approved", engine: s.engine, model: s.model,
  stale: s.sourceHash !== currentHash, updatedAt: s.updatedAt.toISOString(), approvedAt: s.approvedAt?.toISOString() ?? null,
});

/** Approved summaries for the public reader and the MP report. Drafts are left out. */
export function publishedSummaries(bill: { clauses: (Pick<Clause, "key" | "heading" | "text"> & { plainSummary: PlainSummary | null })[]; plainSummaries: PlainSummary[] }) {
  const pub = (s: PlainSummary | null | undefined, hash: string) => (s && s.status === "approved" ? { text: s.text, stale: s.sourceHash !== hash, engine: s.engine } : null);
  return {
    bill: pub(bill.plainSummaries.find((s) => !s.clauseId), billSourceHash(bill.clauses)),
    clauses: new Map(bill.clauses.map((c) => [c.key, pub(c.plainSummary, clauseSourceHash(c.text))])),
  };
}
export type PublishedSummary = NonNullable<ReturnType<typeof publishedSummaries>["bill"]>;

/** Everything the summaries workspace needs, for someone allowed to edit them. */
export async function summaryWorkspace(user: User, slug: string) {
  const bill = await loadForEditing(user, slug);
  return {
    slug: bill.slug, title: bill.title, track: bill.track, version: bill.currentVersion, aiAvailable: aiSummariesAvailable(), model: OPENAI_MODEL,
    bill: summaryState(bill.plainSummaries[0] ?? null, billSourceHash(bill.clauses)),
    clauses: bill.clauses.map((c) => ({ key: c.key, num: c.num, part: c.part, heading: c.heading, text: c.text, summary: summaryState(c.plainSummary, clauseSourceHash(c.text)) })),
  };
}
export type SummaryWorkspace = Awaited<ReturnType<typeof summaryWorkspace>>;

/** For the public reader: may this person open the summaries workspace? */
export async function canEditSummariesFor(user: User | null, billSlug: string) {
  if (!user) return false;
  const bill = await db.bill.findUnique({ where: { slug: billSlug }, select: { id: true, track: true, visibility: true } });
  return !!bill && (await canSeeBill(user, bill)) && (await canEditSummaries(user, bill.id));
}

/* ---------- AI drafting ---------- */

export type DraftScope = "missing" | "bill" | { clause: string };

/**
 * Ask the AI for drafts. "missing" fills every clause without a summary and every out-of-date one, and the
 * whole-bill overview if it is missing or out of date; it never replaces an approved, current summary.
 * Asking for one clause or the bill replaces that summary with a new draft, which then needs approval again.
 */
export async function draftSummariesWithAI(
  user: User, slug: string, scope: DraftScope,
  ai: { clauses: (title: string, c: { key: string; num: number; heading: string; text: string }[]) => Promise<Map<string, string>>; bill: (title: string, c: { key: string; num: number; heading: string; text: string }[]) => Promise<string> } | null = null,
) {
  const bill = await loadForEditing(user, slug);
  if (!ai) {
    if (!aiSummariesAvailable()) throw new DomainError("AI drafting is not set up on this server (OPENAI_API_KEY). You can still write summaries by hand.");
    const m = await import("../ai/summaries");
    ai = { clauses: m.summariseClauses, bill: m.summariseBill };
  }
  const billHash = billSourceHash(bill.clauses);
  const billSummary = bill.plainSummaries[0] ?? null;
  const needs = (s: PlainSummary | null, hash: string) => !s || s.sourceHash !== hash;

  let clauses: typeof bill.clauses = [];
  let doBill = false;
  if (scope === "missing") {
    clauses = bill.clauses.filter((c) => needs(c.plainSummary, clauseSourceHash(c.text)));
    doBill = needs(billSummary, billHash);
  } else if (scope === "bill") doBill = true;
  else {
    const c = bill.clauses.find((x) => x.key === scope.clause);
    if (!c) throw new DomainError("Clause not found.", "not_found");
    clauses = [c];
  }
  if (!clauses.length && !doBill) return { clauses: 0, bill: false };

  let drafts: Map<string, string>, overview: string | null;
  try {
    const input = (cs: typeof bill.clauses) => cs.map((c) => ({ key: c.key, num: c.num, heading: c.heading, text: c.text }));
    [drafts, overview] = await Promise.all([
      clauses.length ? ai.clauses(bill.title, input(clauses)) : Promise.resolve(new Map<string, string>()),
      doBill ? ai.bill(bill.title, input(bill.clauses)) : Promise.resolve(null),
    ]);
  } catch (e) {
    if (e instanceof OpenAIRefusalError) throw new DomainError(e.message);
    console.error("AI summaries failed", e);
    throw new DomainError("The AI could not draft summaries just now. Try again, or write them by hand.");
  }

  const max = (t: string, n: number) => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
  const model = OPENAI_MODEL;
  let written = 0;
  let overviewWritten = false;
  // The AI calls can take a while. Write each draft only if nobody saved that summary in the meantime
  // (same updatedAt, or still absent), so a person's newer edit or approval is never overwritten.
  const put = async (tx: Tx, existing: PlainSummary | null, clauseId: string | null, data: Record<string, unknown> & { text: string }) => {
    if (existing) return (await tx.plainSummary.updateMany({ where: { id: existing.id, updatedAt: existing.updatedAt }, data })).count > 0;
    return (await tx.plainSummary.createMany({ data: [{ billId: bill.id, clauseId, status: "draft", engine: "openai", sourceHash: "", ...data }], skipDuplicates: true })).count > 0;
  };
  await db.$transaction(async (tx) => {
    for (const c of clauses) {
      const text = drafts.get(c.key);
      if (!text) continue;
      const data = { text: max(text, SUMMARY_LIMITS.clauseMax), status: "draft", engine: "openai", model, sourceHash: clauseSourceHash(c.text), editedById: user.id, approvedById: null, approvedAt: null };
      if (await put(tx, c.plainSummary, c.id, data)) written++;
    }
    if (overview) {
      const data = { text: max(overview, SUMMARY_LIMITS.billMax), status: "draft", engine: "openai", model, sourceHash: billHash, editedById: user.id, approvedById: null, approvedAt: null };
      overviewWritten = await put(tx, billSummary, null, data);
    }
    await audit(user.id, "summary.ai_draft", `bill:${bill.slug}`, { billId: bill.id, clauses: written, overview: overviewWritten, model }, tx);
  });
  return { clauses: written, bill: overviewWritten };
}

/* ---------- editing and approval ---------- */

/** Save a person's wording. Saving with approve publishes it at once; otherwise it is a draft. */
export async function saveSummary(user: User, slug: string, target: SummaryTarget, rawText: string, approve: boolean) {
  const bill = await loadForEditing(user, slug);
  const t = resolveTarget(bill, target);
  const text = cleanText(rawText, target);
  const edited = !t.existing || normaliseSpace(t.existing.text) !== normaliseSpace(text);
  const now = new Date();
  const data = {
    text, sourceHash: t.hash, editedById: user.id,
    // A person's edit makes it their wording; an untouched AI draft keeps its engine so readers know.
    engine: edited ? "human" : t.existing!.engine, model: edited ? null : t.existing!.model,
    status: approve ? "approved" : "draft", approvedById: approve ? user.id : null, approvedAt: approve ? now : null,
  };
  return db.$transaction(async (tx) => {
    const s = t.existing
      ? await tx.plainSummary.update({ where: { id: t.existing.id }, data })
      : await tx.plainSummary.create({ data: { billId: bill.id, clauseId: t.clause?.id ?? null, ...data } });
    if (edited) await audit(user.id, "summary.edit", `bill:${bill.slug}`, { billId: bill.id, clause: target ?? "bill" }, tx);
    if (approve) await audit(user.id, "summary.approve", `bill:${bill.slug}`, { billId: bill.id, clause: target ?? "bill", engine: s.engine }, tx);
    return s;
  });
}

/** Approve the saved wording as it is (also confirms an out-of-date summary still fits the new text). */
export async function approveSummary(user: User, slug: string, target: SummaryTarget) {
  const bill = await loadForEditing(user, slug);
  const t = resolveTarget(bill, target);
  if (!t.existing) throw new DomainError(`There is no summary of the ${t.label} to approve yet.`);
  return db.$transaction(async (tx) => {
    const s = await tx.plainSummary.update({ where: { id: t.existing!.id }, data: { status: "approved", sourceHash: t.hash, approvedById: user.id, approvedAt: new Date() } });
    await audit(user.id, "summary.approve", `bill:${bill.slug}`, { billId: bill.id, clause: target ?? "bill", engine: s.engine }, tx);
    return s;
  });
}

/** Take a published summary down (back to draft), e.g. when it turns out to be wrong. */
export async function unpublishSummary(user: User, slug: string, target: SummaryTarget) {
  const bill = await loadForEditing(user, slug);
  const t = resolveTarget(bill, target);
  if (!t.existing || t.existing.status !== "approved") throw new DomainError("That summary is not published.");
  return db.$transaction(async (tx) => {
    const s = await tx.plainSummary.update({ where: { id: t.existing!.id }, data: { status: "draft", approvedById: null, approvedAt: null } });
    await audit(user.id, "summary.unpublish", `bill:${bill.slug}`, { billId: bill.id, clause: target ?? "bill" }, tx);
    return s;
  });
}

/**
 * The law library: the Constitution and Acts, imported from a cited source, checked by a librarian against the
 * official print, then published. Corrections are recorded and shown. Nothing reaches the public unreviewed.
 */
import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { ensure } from "../permissions";
import { normaliseSpace } from "../text";
import { audit } from "./audit";
import { createHash } from "node:crypto";

export type LawBlock = { level: number; label: string | null; text: string };
export type LawDoc = {
  work: { slug: string; kind: string; title: string; shortTitle: string; citation: string; frbr: string };
  version: { asAtLabel: string; sourceName: string; sourceUrl: string; sourceSha256: string; sourceNote?: string; reviewNotes?: ReviewNote[] };
  provisions: { order: number; eid: string; kind: string; num?: string | null; heading?: string | null; parent?: string | null; blocks: LawBlock[]; text: string; history?: LawHistory[] | string[] }[];
};

/** The Office of the Clerk keeps the library; administrators can too. */
export const canKeepLibrary = (u: { role: string } | null | undefined) => !!u && (u.role === "clerk" || u.role === "admin");

/** Load a law from a data file as a version waiting for review. Importing the same source twice does nothing. */
export async function importLaw(doc: LawDoc, by?: User | null) {
  if (by) ensure(canKeepLibrary(by), "Only the Office of the Clerk keeps the law library.");
  if (!doc.provisions.length) throw new DomainError("The file has no provisions.");
  const work = await db.lawWork.upsert({
    where: { slug: doc.work.slug },
    create: { ...doc.work },
    update: { title: doc.work.title, shortTitle: doc.work.shortTitle, citation: doc.work.citation },
  });
  const contentSha256 = createHash("sha256").update(JSON.stringify([doc.provisions, doc.version.sourceNote ?? "", doc.version.reviewNotes ?? []])).digest("hex");
  const existing = await db.lawVersion.findUnique({ where: { workId_sourceSha256: { workId: work.id, sourceSha256: doc.version.sourceSha256 } }, include: { _count: { select: { corrections: true } } } });
  if (existing) {
    // Same source, better parse: refresh a version nobody has published or corrected yet. Otherwise leave it.
    if (existing.contentSha256 !== contentSha256 && existing.status === "pending" && existing._count.corrections === 0) {
      await db.$transaction(async (tx) => {
        await tx.lawProvision.deleteMany({ where: { versionId: existing.id } });
        await tx.lawProvision.createMany({ data: doc.provisions.map((p) => ({ versionId: existing.id, order: p.order, eid: p.eid, kind: p.kind, num: p.num ?? null, heading: p.heading ?? null, parentEid: p.parent ?? null, blocks: JSON.stringify(p.blocks), text: p.text, history: historyOf(p.history) })) });
        await tx.lawVersion.update({ where: { id: existing.id }, data: { contentSha256, sourceNote: doc.version.sourceNote ?? "", reviewNotes: JSON.stringify(doc.version.reviewNotes ?? []), asAtLabel: doc.version.asAtLabel, sourceName: doc.version.sourceName, sourceUrl: doc.version.sourceUrl } });
      }, { timeout: 60_000 });
      return { created: false, refreshed: true, versionId: existing.id, slug: work.slug };
    }
    return { created: false, refreshed: false, versionId: existing.id, slug: work.slug };
  }
  const version = await db.$transaction(async (tx) => {
    const v = await tx.lawVersion.create({
      data: { workId: work.id, contentSha256, reviewNotes: JSON.stringify(doc.version.reviewNotes ?? []), asAtLabel: doc.version.asAtLabel, sourceName: doc.version.sourceName, sourceUrl: doc.version.sourceUrl, sourceSha256: doc.version.sourceSha256, sourceNote: doc.version.sourceNote ?? "", importedById: by?.id ?? null },
    });
    await tx.lawProvision.createMany({
      data: doc.provisions.map((p) => ({ versionId: v.id, order: p.order, eid: p.eid, kind: p.kind, num: p.num ?? null, heading: p.heading ?? null, parentEid: p.parent ?? null, blocks: JSON.stringify(p.blocks), text: p.text, history: historyOf(p.history) })),
    });
    return v;
  }, { timeout: 60_000 });
  if (by) await audit(by.id, "law.import", `law:${work.slug}`, { label: `${work.title}, ${doc.version.asAtLabel}` });
  return { created: true, versionId: version.id, slug: work.slug };
}

/** A librarian confirms the text matches the official print, and it goes public. The previous published text is withdrawn. */
export async function publishLawVersion(u: User, versionId: string, note: string) {
  ensure(canKeepLibrary(u), "Only the Office of the Clerk can publish law.");
  const v = await db.lawVersion.findUnique({ where: { id: versionId }, include: { work: true } });
  if (!v) throw new DomainError("Version not found.", "not_found");
  if (v.status === "published") throw new DomainError("This text is already published.", "conflict");
  const n = normaliseSpace(note);
  if (n.length < 15) throw new DomainError("Say what you checked the text against, e.g. the official print and its edition.");
  await db.$transaction(async (tx) => {
    await tx.lawVersion.updateMany({ where: { workId: v.workId, status: "published" }, data: { status: "withdrawn" } });
    await tx.lawVersion.update({ where: { id: v.id }, data: { status: "published", reviewedById: u.id, reviewedByName: u.fullName ?? "Office of the Clerk", reviewedAt: new Date(), reviewNote: n } });
    await audit(u.id, "law.publish", `law:${v.work.slug}`, { label: `${v.work.title}, ${v.asAtLabel}` }, tx);
  });
}

/** Correct one block of text against the official print. The correction stays on the record. */
export async function correctLawText(u: User, input: { versionId: string; eid: string; blockIndex: number; text: string; note: string }) {
  ensure(canKeepLibrary(u), "Only the Office of the Clerk can correct the library.");
  const p = await db.lawProvision.findUnique({ where: { versionId_eid: { versionId: input.versionId, eid: input.eid } }, include: { version: { include: { work: true } } } });
  if (!p) throw new DomainError("Provision not found.", "not_found");
  if (p.version.status === "withdrawn") throw new DomainError("This text has been replaced. Correct the current one.", "conflict");
  const blocks = JSON.parse(p.blocks) as LawBlock[];
  // blockIndex -1 is the heading; others are the blocks of text.
  const heading = input.blockIndex === -1;
  const b = heading ? { text: p.heading ?? "" } : blocks[input.blockIndex];
  if (!b || (heading && !p.heading)) throw new DomainError("That part of the text was not found.", "not_found");
  const after = normaliseSpace(input.text), note = normaliseSpace(input.note);
  if (!after) throw new DomainError("The corrected text is empty.");
  if (after === b.text) throw new DomainError("Nothing has changed.");
  if (note.length < 10) throw new DomainError("Say what the correction is based on, e.g. the page of the official print.");
  const before = b.text;
  if (!heading) blocks[input.blockIndex] = { ...blocks[input.blockIndex], text: after };
  await db.$transaction(async (tx) => {
    await tx.lawProvision.update({ where: { id: p.id }, data: heading ? { heading: after } : { blocks: JSON.stringify(blocks), text: blocks.map((x) => x.text).join(" ") } });
    await tx.lawCorrection.create({ data: { versionId: input.versionId, eid: input.eid, blockIndex: input.blockIndex, before, after, note, byId: u.id, byName: u.fullName ?? "Office of the Clerk" } });
    await audit(u.id, "law.correct", `law:${p.version.work.slug}`, { label: `${p.kind} ${p.num ?? ""}`.trim() }, tx);
  });
}

/* ---------- reading ---------- */

export async function libraryIndex(opts: { withPending?: boolean } = {}) {
  const works = await db.lawWork.findMany({ orderBy: [{ kind: "asc" }, { title: "asc" }], include: { versions: { orderBy: { importedAt: "desc" }, select: { id: true, status: true, asAtLabel: true, reviewedAt: true, importedAt: true, _count: { select: { provisions: true, corrections: true } } } } } });
  // The Constitution first, then Acts by title.
  works.sort((a, b) => (a.kind === "constitution" ? 0 : 1) - (b.kind === "constitution" ? 0 : 1) || a.title.localeCompare(b.title));
  return works
    .map((w) => ({ slug: w.slug, kind: w.kind, title: w.title, citation: w.citation, published: w.versions.find((v) => v.status === "published") ?? null, pending: w.versions.find((v) => v.status === "pending") ?? null }))
    .filter((w) => w.published || (opts.withPending && w.pending));
}

/** A law as the public reads it (the published text), or, for a librarian, the text waiting for review. */
export async function lawText(slug: string, opts: { preview?: boolean } = {}) {
  const work = await db.lawWork.findUnique({ where: { slug } });
  if (!work) return null;
  const published = await db.lawVersion.findFirst({ where: { workId: work.id, status: "published" } });
  const pending = opts.preview ? await db.lawVersion.findFirst({ where: { workId: work.id, status: "pending" }, orderBy: { importedAt: "desc" } }) : null;
  const version = pending ?? published;
  if (!version) return null;
  const [rows, corrections] = await Promise.all([
    db.lawProvision.findMany({ where: { versionId: version.id }, orderBy: { order: "asc" } }),
    db.lawCorrection.findMany({ where: { versionId: version.id }, orderBy: { createdAt: "asc" } }),
  ]);
  return {
    work: { slug: work.slug, kind: work.kind, title: work.title, shortTitle: work.shortTitle, citation: work.citation, frbr: work.frbr },
    version: { id: version.id, status: version.status, asAtLabel: version.asAtLabel, sourceName: version.sourceName, sourceUrl: version.sourceUrl, sourceSha256: version.sourceSha256, sourceNote: version.sourceNote, reviewNotes: JSON.parse(version.reviewNotes) as ReviewNote[], importedAt: version.importedAt.toISOString(), reviewedByName: version.reviewedByName, reviewedAt: version.reviewedAt?.toISOString() ?? null, reviewNote: version.reviewNote },
    hasPublished: !!published,
    provisions: rows.map((p) => ({ eid: p.eid, kind: p.kind, num: p.num, heading: p.heading, parent: p.parentEid, blocks: JSON.parse(p.blocks) as LawBlock[], history: JSON.parse(p.history) as LawHistory[] })),
    corrections: corrections.map((c) => ({ eid: c.eid, blockIndex: c.blockIndex, before: c.before, after: c.after, note: c.note, by: c.byName, at: c.createdAt.toISOString() })),
  };
}
export type LawHistory = { text: string; page?: boolean };
const historyOf = (h?: LawHistory[] | string[]) => JSON.stringify((h ?? []).map((x) => (typeof x === "string" ? { text: x, page: false } : x)));
export type ReviewNote = { section: number | string | null; text: string };
export type LawText = NonNullable<Awaited<ReturnType<typeof lawText>>>;

/** Search a law's published text (or the text under review, for a librarian). */
export async function searchLaw(slug: string, q: string, opts: { preview?: boolean } = {}) {
  const term = normaliseSpace(q).slice(0, 100);
  if (term.length < 2) return [];
  const work = await db.lawWork.findUnique({ where: { slug } });
  if (!work) return [];
  const v = (opts.preview ? await db.lawVersion.findFirst({ where: { workId: work.id, status: "pending" }, orderBy: { importedAt: "desc" } }) : null)
    ?? await db.lawVersion.findFirst({ where: { workId: work.id, status: "published" } });
  if (!v) return [];
  const rows = await db.lawProvision.findMany({
    where: { versionId: v.id, kind: { in: ["article", "section", "preamble", "longtitle"] }, OR: [{ text: { contains: term, mode: "insensitive" } }, { heading: { contains: term, mode: "insensitive" } }] },
    orderBy: { order: "asc" }, take: 60, select: { eid: true, kind: true, num: true, heading: true, text: true },
  });
  return rows.map((r) => {
    const i = r.text.toLowerCase().indexOf(term.toLowerCase());
    const s = Math.max(0, i - 70);
    return { eid: r.eid, kind: r.kind, num: r.num, heading: r.heading, excerpt: i < 0 ? null : { before: (s ? "…" : "") + r.text.slice(s, i), hit: r.text.slice(i, i + term.length), after: r.text.slice(i + term.length, i + term.length + 110) + "…" } };
  });
}

/** The Constitution's articles, for citing from the editors. Published text only. */
export async function constitutionArticles() {
  const work = await db.lawWork.findUnique({ where: { slug: "constitution" } });
  const v = work ? await db.lawVersion.findFirst({ where: { workId: work.id, status: "published" } }) : null;
  if (!v) return [];
  const rows = await db.lawProvision.findMany({ where: { versionId: v.id, kind: "article" }, orderBy: { order: "asc" }, select: { num: true, heading: true } });
  return rows.map((r) => ({ num: r.num ?? "", heading: r.heading ?? "" }));
}

/** Published Acts by number ("843" → its slug), for linking citations such as "section 18 of … (Act 989)". */
export async function publishedActs(): Promise<Record<string, string>> {
  const works = await db.lawWork.findMany({ where: { kind: "act", versions: { some: { status: "published" } } }, select: { slug: true, citation: true } });
  return Object.fromEntries(works.map((w) => [w.citation.replace(/^Act\s*/, ""), w.slug]));
}

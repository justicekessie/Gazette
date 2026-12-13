import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { LIMITS, publicName } from "../domain";
import { canRecordHouseSteps, canStartDraft, ensure } from "../permissions";
import { normaliseSpace } from "../text";
import { compareVersions, isOmitted, omittedText } from "../import/types";
import { audit } from "./audit";
import { followersOf, notify } from "./notifications";
import { slugFor } from "./clerk";
import { nextVersion, recordVersion } from "./versions";

export interface ImportClauseInput { part: string; heading: string; text: string }

const CLAUSE_MAX = 20_000;

function cleanClauses(input: ImportClauseInput[]) {
  const clauses = input
    .map((c) => ({ part: normaliseSpace(c.part ?? "") || "Part I", heading: normaliseSpace(c.heading ?? "").slice(0, 200), text: normaliseSpace(c.text ?? "") }))
    .filter((c) => c.heading || c.text);
  if (!clauses.length) throw new DomainError("Add the bill's clauses before saving.");
  const bad = clauses.findIndex((c) => !c.heading || c.text.length < 5);
  if (bad >= 0) throw new DomainError(`Clause ${bad + 1} needs a heading and its text.`);
  const long = clauses.findIndex((c) => c.text.length > CLAUSE_MAX);
  if (long >= 0) throw new DomainError(`Clause ${long + 1} is too long. Check that it holds only one clause.`);
  return clauses;
}

async function uniqueSlug(title: string) {
  const slug = slugFor(title);
  return (await db.bill.findUnique({ where: { slug } })) ? `${slug}-${new Date().getFullYear()}-${Math.random().toString(36).slice(2, 6)}` : slug;
}

export interface DraftImportInput { title: string; summary: string; clauses: ImportClauseInput[]; fileName?: string }

/** A verified MP starts a private Track A draft from an uploaded file. They become its lead sponsor. */
export async function importDraftBill(mp: User, input: DraftImportInput) {
  ensure(await canStartDraft(mp), "Only verified MPs can start a draft bill.");
  const title = normaliseSpace(input.title ?? "");
  if (title.length < 5) throw new DomainError("The bill's title is required.");
  const summary = normaliseSpace(input.summary ?? "");
  if (summary.length < 10) throw new DomainError("Add a short summary of what the bill does.");
  const clauses = cleanClauses(input.clauses);
  const slug = await uniqueSlug(title);
  const now = new Date();
  return db.$transaction(async (tx) => {
    const bill = await tx.bill.create({
      data: {
        slug, title: title.slice(0, 200), summary: summary.slice(0, 600), sponsor: publicName(mp), committee: "",
        track: "draft", billType: "private_member", visibility: "private", stage: "drafting", currentVersion: "0.1",
        clauses: { create: clauses.map((c, i) => ({ key: `s${i + 1}`, num: i + 1, part: c.part, heading: c.heading, text: c.text, order: i })) },
      },
    });
    await recordVersion(tx, bill, "0.1", "import");
    await tx.sponsorship.create({ data: { billId: bill.id, userId: mp.id, role: "lead", acceptedAt: now } });
    await tx.stageEvent.create({ data: { billId: bill.id, stage: "drafting", occurredAt: now, recordedById: mp.id, note: input.fileName ? `Imported from ${normaliseSpace(input.fileName).slice(0, 120)}` : null } });
    await audit(mp.id, "bill.import_draft", `bill:${bill.id}`, { slug, clauses: clauses.length, file: input.fileName ?? null }, tx);
    return bill;
  });
}

export interface VersionImportInput {
  billSlug: string;
  clauses: ImportClauseInput[];
  /** Shown on the version history, e.g. "As amended at the Consideration Stage". */
  label: string;
  /** Public reason. Required for gazetted bills, where this bypasses the change-request flow. */
  reason?: string;
  fileName?: string;
}

/**
 * Replaces a bill's working text with an uploaded version and records it as the next version.
 * The Clerk can do this for a gazetted bill (its gazetted text never changes); accepted sponsors
 * for their own draft. Clauses are paired by heading and text, so they keep their history.
 */
export async function importBillVersion(user: User, input: VersionImportInput) {
  const bill = await db.bill.findUnique({ where: { slug: input.billSlug }, include: { clauses: { orderBy: { order: "asc" } } } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  if (bill.track === "gazetted") ensure(canRecordHouseSteps(user), "Only the Clerk can record a new version of a gazetted bill.");
  else {
    const s = await db.sponsorship.findFirst({ where: { billId: bill.id, userId: user.id, acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null } });
    ensure(!!s, "Only the bill's sponsors can import a new version of this draft.");
  }
  const clauses = cleanClauses(input.clauses);
  const label = normaliseSpace(input.label ?? "").slice(0, 120);
  if (label.length < 3) throw new DomainError("Say which version this is, e.g. “As amended by the Committee”.");
  const reason = normaliseSpace(input.reason ?? "");
  if (bill.track === "gazetted" && reason.length < LIMITS.reasonMin) throw new DomainError("Give a public reason for recording this version.");

  const live = bill.clauses.filter((c) => !isOmitted(c.text));
  const omitted = bill.clauses.filter((c) => isOmitted(c.text));
  const changes = compareVersions(live, clauses);
  if (!changes.changed && !changes.added && !changes.removed && live.every((c, i) => c.part === clauses[i]?.part))
    throw new DomainError("This file matches the current text exactly. There is no new version to record.", "conflict");

  const version = nextVersion(bill.currentVersion);
  let nextKey = Math.max(0, ...bill.clauses.map((c) => Number(c.key.replace(/\D/g, "")) || 0)) + 1;

  return db.$transaction(async (tx) => {
    for (const p of changes.pairs) {
      if (p.to === null) continue;
      const c = clauses[p.to];
      const data = { num: p.to + 1, order: p.to, part: c.part, heading: c.heading, text: c.text };
      if (p.from !== null) await tx.clause.update({ where: { id: live[p.from].id }, data });
      else await tx.clause.create({ data: { billId: bill.id, key: `s${nextKey++}`, ...data } });
    }
    let tail = clauses.length;
    // Clauses omitted from earlier versions stay at the end of the bill, in their old order.
    for (const old of omitted) await tx.clause.update({ where: { id: old.id }, data: { order: tail, num: ++tail } });
    for (const p of changes.pairs) {
      if (p.to !== null || p.from === null) continue;
      const old = live[p.from];
      const [props, crs, decisions] = await Promise.all([
        tx.proposal.count({ where: { clauseId: old.id } }), tx.changeRequest.count({ where: { clauseId: old.id } }), tx.decision.count({ where: { clauseId: old.id } }),
      ]);
      // A clause with public history, or gazetted text, is kept on the record and marked omitted.
      if (bill.track === "draft" && !props && !crs && !decisions) await tx.clause.delete({ where: { id: old.id } });
      else await tx.clause.update({ where: { id: old.id }, data: { text: omittedText(version), order: tail, num: ++tail } });
    }
    await tx.bill.update({ where: { id: bill.id }, data: { currentVersion: version } });
    const v = await recordVersion(tx, bill, version, `import: ${label}`);
    const summary = `${changes.changed} changed, ${changes.added} added, ${changes.removed} removed`;
    if (bill.track === "gazetted") {
      await notify(tx, (await followersOf(tx, bill.id)).filter((id) => id !== user.id), { type: "bill_updated", link: `/bills/${bill.slug}?tab=versions`, title: `${bill.title} updated to v${version}`, body: `${label}. ${reason}` });
    }
    await audit(user.id, "bill.import_version", `bill:${bill.id}`, { version, label, reason: reason || null, file: input.fileName ?? null, changed: changes.changed, added: changes.added, removed: changes.removed }, tx);
    return { slug: bill.slug, version: v.number, summary };
  });
}

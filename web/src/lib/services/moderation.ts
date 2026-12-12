import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { CATEGORY_LABEL, LIMITS, REPORT_CATEGORIES, type ReportCategory } from "../domain";
import { canModerate, ensure } from "../permissions";
import { normaliseSpace } from "../text";
import { audit } from "./audit";
import { notify, usersWithRole } from "./notifications";

function checkCategory(c: string): ReportCategory {
  if (!REPORT_CATEGORIES.includes(c as ReportCategory)) throw new DomainError("Choose a reason.");
  return c as ReportCategory;
}

/** Anyone signed in may report a proposal they did not write. Reported items stay visible until reviewed. */
export async function reportProposal(user: User, proposalId: string, category: string, note?: string) {
  const cat = checkCategory(category);
  const p = await db.proposal.findUnique({ where: { id: proposalId } });
  if (!p || p.moderation === "removed") throw new DomainError("Proposal not found.", "not_found");
  if (p.authorId === user.id) throw new DomainError("You cannot report your own proposal.");
  const existing = await db.report.findUnique({ where: { proposalId_reporterId: { proposalId, reporterId: user.id } } });
  if (existing) throw new DomainError("You have already reported this proposal. A moderator will review it.", "conflict");
  const clean = note ? normaliseSpace(note).slice(0, 500) : null;
  await db.report.create({ data: { proposalId, reporterId: user.id, category: cat, note: clean || null } });
  await audit(user.id, "proposal.report", `proposal:${proposalId}`, { category: cat });
}

export type ModerationAction = "publish" | "remove";

export async function moderateProposal(mod: User, proposalId: string, action: ModerationAction, category?: string, reason?: string) {
  ensure(canModerate(mod), "Only moderators can do that.");
  const p = await db.proposal.findUnique({ where: { id: proposalId }, include: { bill: true } });
  if (!p) throw new DomainError("Proposal not found.", "not_found");
  if (p.authorId === mod.id) throw new DomainError("You cannot moderate your own proposal.");
  const now = new Date();
  const link = `/bills/${p.bill.slug}?clause=${(await db.clause.findUniqueOrThrow({ where: { id: p.clauseId } })).key}`;

  if (action === "publish") {
    if (p.moderation === "removed") throw new DomainError("Removed proposals can only be restored through an appeal.", "conflict");
    await db.$transaction(async (tx) => {
      await tx.proposal.update({ where: { id: p.id }, data: { moderation: "visible", moderatedAt: now, moderatedById: mod.id } });
      await tx.report.updateMany({ where: { proposalId: p.id, resolvedAt: null }, data: { resolvedAt: now } });
      if (p.moderation === "held")
        await notify(tx, [p.authorId], { type: "moderation", link, title: "Your proposal is now public", body: `A moderator reviewed your proposal on ${p.bill.title} and published it.` });
      await audit(mod.id, "moderation.publish", `proposal:${p.id}`, { was: p.moderation }, tx);
    });
    return;
  }

  const cat = checkCategory(category ?? "");
  const r = normaliseSpace(reason ?? "");
  if (r.length < LIMITS.reasonMin) throw new DomainError("Give the author a reason (at least 10 characters).");
  if (p.moderation === "removed") throw new DomainError("This proposal has already been removed.", "conflict");
  await db.$transaction(async (tx) => {
    await tx.proposal.update({ where: { id: p.id }, data: { moderation: "removed", moderationCategory: cat, moderationReason: r, moderatedAt: now, moderatedById: mod.id } });
    await tx.report.updateMany({ where: { proposalId: p.id, resolvedAt: null }, data: { resolvedAt: now } });
    await notify(tx, [p.authorId], {
      type: "moderation", link,
      title: "Your proposal was removed",
      body: `${CATEGORY_LABEL[cat]}: ${r} You can appeal once; a different moderator will review it.`,
    });
    await audit(mod.id, "moderation.remove", `proposal:${p.id}`, { category: cat }, tx);
  });
}

export async function appealRemoval(user: User, proposalId: string, text: string) {
  const p = await db.proposal.findUnique({ where: { id: proposalId }, include: { appeal: true, bill: true } });
  if (!p || p.authorId !== user.id) throw new DomainError("Proposal not found.", "not_found");
  if (p.moderation !== "removed") throw new DomainError("Only removed proposals can be appealed.");
  if (p.appeal) throw new DomainError("You have already appealed this decision.", "conflict");
  const t = normaliseSpace(text);
  if (t.length < LIMITS.reasonMin) throw new DomainError("Explain why the removal was wrong (at least 10 characters).");
  await db.$transaction(async (tx) => {
    await tx.appeal.create({ data: { proposalId: p.id, authorId: user.id, text: t.slice(0, LIMITS.reasonMax) } });
    const mods = (await usersWithRole(tx, ["moderator", "admin"])).filter((id) => id !== p.moderatedById);
    await notify(tx, mods, { type: "appeal_opened", link: "/moderation?tab=appeals", title: "New appeal to review", body: `An author appealed a removal on ${p.bill.title}.` });
    await audit(user.id, "moderation.appeal", `proposal:${p.id}`, {}, tx);
  });
}

export async function decideAppeal(mod: User, appealId: string, outcome: "upheld" | "overturned", reason: string) {
  ensure(canModerate(mod), "Only moderators can do that.");
  const a = await db.appeal.findUnique({ where: { id: appealId }, include: { proposal: { include: { bill: true, clause: true } } } });
  if (!a) throw new DomainError("Appeal not found.", "not_found");
  if (a.status !== "open") throw new DomainError("This appeal has already been decided.", "conflict");
  if (a.proposal.moderatedById === mod.id) throw new DomainError("A different moderator must review this appeal.");
  const r = normaliseSpace(reason);
  if (r.length < LIMITS.reasonMin) throw new DomainError("Give the author a reason (at least 10 characters).");
  const now = new Date();
  await db.$transaction(async (tx) => {
    await tx.appeal.update({ where: { id: a.id }, data: { status: outcome, decisionReason: r, decidedById: mod.id, decidedAt: now } });
    if (outcome === "overturned")
      await tx.proposal.update({ where: { id: a.proposalId }, data: { moderation: "visible", moderatedAt: now, moderatedById: mod.id } });
    await notify(tx, [a.authorId], {
      type: "appeal_decided", link: `/bills/${a.proposal.bill.slug}?clause=${a.proposal.clause.key}`,
      title: outcome === "overturned" ? "Appeal successful: your proposal is restored" : "Appeal decided: removal upheld",
      body: r,
    });
    await audit(mod.id, `moderation.appeal_${outcome}`, `appeal:${a.id}`, {}, tx);
  });
}

/** Public transparency figures for a bill. */
export async function moderationStats(billId: string) {
  const [held, removed, restored] = await Promise.all([
    db.proposal.count({ where: { billId, moderation: "held" } }),
    db.proposal.count({ where: { billId, moderation: "removed" } }),
    db.appeal.count({ where: { status: "overturned", proposal: { billId } } }),
  ]);
  return { held, removed, restored };
}

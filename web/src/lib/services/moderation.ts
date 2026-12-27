import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { BULK_MAX, CATEGORY_LABEL, LIMITS, REPORT_CATEGORIES, type ReportCategory } from "../domain";
import { canModerate, canPropose, ensure } from "../permissions";
import { claimActive } from "../moderation-priority";
import { screenProposal } from "../ai/screening";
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

export type ModerationAction = "publish" | "remove" | "return";

/** Fields that clear once an item is decided: nobody holds it and it is no longer escalated. */
const settled = { claimedById: null, claimedAt: null, escalatedAt: null, escalationNote: null, escalatedById: null };

async function loadForDecision(mod: User, proposalId: string) {
  ensure(canModerate(mod), "Only moderators can do that.");
  const p = await db.proposal.findUnique({ where: { id: proposalId }, include: { bill: true, clause: true, claimedBy: true } });
  if (!p) throw new DomainError("Proposal not found.", "not_found");
  if (p.authorId === mod.id) throw new DomainError("You cannot moderate your own proposal.");
  if (p.escalatedAt && mod.role !== "admin") throw new DomainError("This item was escalated, so an admin decides it.", "forbidden");
  if (p.claimedById && p.claimedById !== mod.id && claimActive(p.claimedAt))
    throw new DomainError(`${p.claimedBy?.fullName ?? "Another moderator"} is reviewing this item.`, "conflict");
  return p;
}

/**
 * Publish (or keep up), remove, or return to the author to fix. A return hides the proposal from
 * everyone but its author, who can edit it and send it back; nothing a person wrote is ever edited
 * by a moderator.
 */
export async function moderateProposal(mod: User, proposalId: string, action: ModerationAction, category?: string, reason?: string) {
  const p = await loadForDecision(mod, proposalId);
  const now = new Date();
  const link = `/bills/${p.bill.slug}?clause=${p.clause.key}`;
  // Only act on the state we read, so two moderators cannot both decide the same item.
  const guard = { id: p.id, moderation: p.moderation };

  if (action === "publish") {
    if (p.moderation === "removed") throw new DomainError("Removed proposals can only be restored through an appeal.", "conflict");
    if (p.moderation === "returned") throw new DomainError("This proposal is with its author to fix.", "conflict");
    await db.$transaction(async (tx) => {
      const r = await tx.proposal.updateMany({ where: guard, data: { moderation: "visible", moderatedAt: now, moderatedById: mod.id, ...settled } });
      if (r.count !== 1) throw new DomainError("Someone else has just decided this item.", "conflict");
      await tx.report.updateMany({ where: { proposalId: p.id, resolvedAt: null }, data: { resolvedAt: now } });
      if (p.moderation === "held")
        await notify(tx, [p.authorId], { type: "moderation", link, title: "Your proposal is now public", body: `A moderator reviewed your proposal on ${p.bill.title} and published it.` });
      await audit(mod.id, "moderation.publish", `proposal:${p.id}`, { was: p.moderation, escalated: !!p.escalatedAt }, tx);
    });
    return;
  }

  const cat = checkCategory(category ?? "");
  const r = normaliseSpace(reason ?? "");
  if (r.length < LIMITS.reasonMin) throw new DomainError("Give the author a reason (at least 10 characters).");
  if (p.moderation === "removed") throw new DomainError("This proposal has already been removed.", "conflict");

  if (action === "return") {
    if (p.moderation === "returned") throw new DomainError("This proposal is already with its author.", "conflict");
    await db.$transaction(async (tx) => {
      const u = await tx.proposal.updateMany({ where: guard, data: { moderation: "returned", moderationCategory: cat, moderationReason: r.slice(0, LIMITS.reasonMax), moderatedAt: now, moderatedById: mod.id, ...settled } });
      if (u.count !== 1) throw new DomainError("Someone else has just decided this item.", "conflict");
      await tx.report.updateMany({ where: { proposalId: p.id, resolvedAt: null }, data: { resolvedAt: now } });
      await notify(tx, [p.authorId], {
        type: "moderation", link,
        title: "Please fix your proposal",
        body: `${CATEGORY_LABEL[cat]}: ${r} Edit it and send it back; only you can see it until then.`,
      });
      await audit(mod.id, "moderation.return", `proposal:${p.id}`, { category: cat, was: p.moderation }, tx);
    });
    return;
  }

  await db.$transaction(async (tx) => {
    const u = await tx.proposal.updateMany({ where: guard, data: { moderation: "removed", moderationCategory: cat, moderationReason: r.slice(0, LIMITS.reasonMax), moderatedAt: now, moderatedById: mod.id, ...settled } });
    if (u.count !== 1) throw new DomainError("Someone else has just decided this item.", "conflict");
    await tx.report.updateMany({ where: { proposalId: p.id, resolvedAt: null }, data: { resolvedAt: now } });
    await notify(tx, [p.authorId], {
      type: "moderation", link,
      title: "Your proposal was removed",
      body: `${CATEGORY_LABEL[cat]}: ${r} You can appeal once; a different moderator will review it.`,
    });
    await audit(mod.id, "moderation.remove", `proposal:${p.id}`, { category: cat, escalated: !!p.escalatedAt }, tx);
  });
}

/** Decide many items the same way. Each one is checked on its own; failures are reported, not hidden. */
export async function bulkModerate(mod: User, ids: string[], action: ModerationAction, category?: string, reason?: string) {
  ensure(canModerate(mod), "Only moderators can do that.");
  const unique = [...new Set(ids)];
  if (!unique.length) throw new DomainError("Select at least one item.");
  if (unique.length > BULK_MAX) throw new DomainError(`Decide at most ${BULK_MAX} items at a time.`);
  const done: string[] = [];
  const failed: { id: string; error: string }[] = [];
  for (const id of unique) {
    try { await moderateProposal(mod, id, action, category, reason); done.push(id); }
    catch (e) { failed.push({ id, error: e instanceof DomainError ? e.message : "Something went wrong." }); }
  }
  if (done.length) await audit(mod.id, "moderation.bulk", `proposals:${done.length}`, { action, ids: done });
  return { done, failed };
}

/** Take an item so other moderators know you are on it. A lapsed claim can be taken over. */
export async function claimProposal(mod: User, proposalId: string) {
  ensure(canModerate(mod), "Only moderators can do that.");
  const p = await db.proposal.findUnique({ where: { id: proposalId }, include: { claimedBy: true } });
  if (!p) throw new DomainError("Proposal not found.", "not_found");
  if (p.authorId === mod.id) throw new DomainError("You cannot moderate your own proposal.");
  if (p.claimedById && p.claimedById !== mod.id && claimActive(p.claimedAt))
    throw new DomainError(`${p.claimedBy?.fullName ?? "Another moderator"} is reviewing this item.`, "conflict");
  const r = await db.proposal.updateMany({
    where: { id: p.id, claimedById: p.claimedById, claimedAt: p.claimedAt },
    data: { claimedById: mod.id, claimedAt: new Date() },
  });
  if (r.count !== 1) throw new DomainError("Someone else has just claimed this item.", "conflict");
}

export async function releaseClaim(mod: User, proposalId: string) {
  ensure(canModerate(mod), "Only moderators can do that.");
  await db.proposal.updateMany({ where: { id: proposalId, claimedById: mod.id }, data: { claimedById: null, claimedAt: null } });
}

/**
 * Hand a hard case to an admin: legal risk, a public figure, or a call the moderator should not
 * make alone. The item stays where it is (held items stay hidden, reported items stay up).
 */
export async function escalateProposal(mod: User, proposalId: string, note: string) {
  const p = await loadForDecision(mod, proposalId);
  if (p.escalatedAt) throw new DomainError("This item has already been escalated.", "conflict");
  if (p.moderation === "removed" || p.moderation === "returned") throw new DomainError("Only items waiting for a decision can be escalated.");
  const n = normaliseSpace(note);
  if (n.length < LIMITS.reasonMin) throw new DomainError("Say why this needs an admin (at least 10 characters).");
  await db.$transaction(async (tx) => {
    await tx.proposal.update({ where: { id: p.id }, data: { escalatedAt: new Date(), escalationNote: n.slice(0, LIMITS.reasonMax), escalatedById: mod.id, claimedById: null, claimedAt: null } });
    const admins = (await usersWithRole(tx, ["admin"])).filter((id) => id !== p.authorId);
    await notify(tx, admins, { type: "moderation", link: "/moderation?filter=escalated", title: "A moderation case needs an admin", body: `${mod.fullName ?? "A moderator"} escalated a proposal on ${p.bill.title}: ${n}` });
    await audit(mod.id, "moderation.escalate", `proposal:${p.id}`, {}, tx);
  });
}

/**
 * The author fixes a returned proposal and sends it back. It is screened again and goes back to the
 * queue as held, so a moderator sees the new wording before anyone else does.
 */
export async function resubmitProposal(user: User, proposalId: string, input: { text?: string; reason: string }, opts: { useAI?: boolean } = {}) {
  const p = await db.proposal.findUnique({ where: { id: proposalId }, include: { bill: true, clause: true } });
  if (!p || p.authorId !== user.id) throw new DomainError("Proposal not found.", "not_found");
  if (p.moderation !== "returned") throw new DomainError("Only proposals sent back to you can be resubmitted.", "conflict");
  ensure(canPropose(user, p.bill), "Public input is closed for this bill.");
  if (p.resubmissions >= 3) throw new DomainError("You have resubmitted this proposal three times. Please write a new one instead.");
  const reason = normaliseSpace(input.reason ?? "");
  const isReply = p.type === "reply";
  if (reason.length < (isReply ? LIMITS.replyMin : LIMITS.reasonMin)) throw new DomainError(isReply ? "Write your reply first." : "Please add a short reason (at least 10 characters).");
  if (reason.length > (isReply ? LIMITS.replyMax : LIMITS.reasonMax)) throw new DomainError(isReply ? "Please keep replies under 1,000 characters." : "Please keep the reason under 1,500 characters.");
  let text = normaliseSpace(input.text ?? "");
  if (p.type === "keep" || p.type === "delete" || isReply) text = "";
  if ((p.type === "amend" || p.type === "insert") && text.length < 10) throw new DomainError("Write the wording you suggest.");
  if (text.length > LIMITS.textMax) throw new DomainError("Suggested wording is too long.");
  if (text === p.text && reason === p.reason) throw new DomainError("Change your proposal before sending it back.");
  const flags = await screenProposal({ billTitle: p.bill.title, clauseHeading: p.clause.heading, text: `${text}\n${reason}` }, opts);
  await db.$transaction(async (tx) => {
    const r = await tx.proposal.updateMany({
      where: { id: p.id, moderation: "returned" },
      data: { text, reason, moderation: "held", screenFlags: JSON.stringify(flags), resubmissions: { increment: 1 }, claimedById: null, claimedAt: null },
    });
    if (r.count !== 1) throw new DomainError("This proposal has changed. Reload and try again.", "conflict");
    await audit(user.id, "proposal.resubmit", `proposal:${p.id}`, { flags: flags.length }, tx);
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

const DECISIONS = ["moderation.publish", "moderation.remove", "moderation.return"];

/** Who decided what in the last 30 days, and how often a removal was overturned on appeal. */
export async function moderationTeam(days = 30) {
  const since = new Date(Date.now() - days * 86_400_000);
  const [events, appeals, open] = await Promise.all([
    db.auditEvent.findMany({ where: { action: { in: [...DECISIONS, "moderation.escalate"] }, createdAt: { gte: since } }, include: { actor: true } }),
    db.appeal.findMany({ where: { status: { in: ["upheld", "overturned"] }, decidedAt: { gte: since } } }),
    db.proposal.findMany({ where: { claimedById: { not: null } }, select: { claimedById: true, claimedAt: true } }),
  ]);
  // The moderator who removed each appealed proposal, from the audit trail (the proposal row keeps only the latest decider).
  const removals = appeals.length
    ? await db.auditEvent.findMany({ where: { action: "moderation.remove", target: { in: appeals.map((a) => `proposal:${a.proposalId}`) } }, orderBy: { createdAt: "asc" } })
    : [];
  const remover = new Map(removals.map((e) => [e.target, e.actorId]));
  type Row = { id: string; name: string; published: number; removed: number; returned: number; escalated: number; appealed: number; overturned: number; claimed: number };
  const rows = new Map<string, Row>();
  const row = (id: string, name: string) => rows.get(id) ?? rows.set(id, { id, name, published: 0, removed: 0, returned: 0, escalated: 0, appealed: 0, overturned: 0, claimed: 0 }).get(id)!;
  for (const e of events) {
    if (!e.actorId) continue;
    const r = row(e.actorId, e.actor?.fullName ?? "Moderator");
    if (e.action === "moderation.publish") r.published++;
    else if (e.action === "moderation.remove") r.removed++;
    else if (e.action === "moderation.return") r.returned++;
    else r.escalated++;
  }
  for (const a of appeals) {
    const id = remover.get(`proposal:${a.proposalId}`);
    if (!id || !rows.has(id)) continue;
    rows.get(id)!.appealed++;
    if (a.status === "overturned") rows.get(id)!.overturned++;
  }
  for (const c of open) if (c.claimedById && claimActive(c.claimedAt) && rows.has(c.claimedById)) rows.get(c.claimedById)!.claimed++;
  return [...rows.values()].map((r) => ({ ...r, decisions: r.published + r.removed + r.returned })).sort((a, b) => b.decisions - a.decisions);
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Parse "YYYY-MM" into the first instant of that month (UTC), or the current month. */
export function monthStart(month?: string): Date {
  const m = month && /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  const now = new Date();
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, 1)) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/**
 * The public monthly transparency report: how much was screened, reported and decided, why things
 * were removed, and how appeals went. It names no one, neither authors nor moderators.
 */
export async function transparencyReport(month?: string) {
  const from = monthStart(month);
  const to = new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + 1, 1));
  const inMonth = { gte: from, lt: to };
  const [submitted, creates, reports, events, appealsFiled, appealsDecided] = await Promise.all([
    db.proposal.count({ where: { createdAt: inMonth } }),
    db.auditEvent.findMany({ where: { action: "proposal.create", createdAt: inMonth }, select: { data: true } }),
    db.report.findMany({ where: { createdAt: inMonth }, select: { category: true } }),
    db.auditEvent.findMany({ where: { action: { in: [...DECISIONS, "moderation.escalate", "proposal.resubmit"] }, createdAt: inMonth } }),
    db.appeal.count({ where: { createdAt: inMonth } }),
    db.appeal.findMany({ where: { decidedAt: inMonth }, select: { status: true } }),
  ]);
  const held = creates.filter((c) => { try { return JSON.parse(c.data).held === true; } catch { return false; } }).length;
  const count = (a: string) => events.filter((e) => e.action === a).length;
  const byCategory = (a: string) => {
    const out: Record<string, number> = {};
    for (const e of events.filter((x) => x.action === a)) {
      let c = "other";
      try { c = JSON.parse(e.data).category ?? "other"; } catch { /* keep "other" */ }
      out[c] = (out[c] ?? 0) + 1;
    }
    return out;
  };
  const reportsByCategory: Record<string, number> = {};
  for (const r of reports) reportsByCategory[r.category] = (reportsByCategory[r.category] ?? 0) + 1;
  // Time from submission to the first decision, for proposals decided this month.
  const decided = events.filter((e) => DECISIONS.includes(e.action));
  const ids = [...new Set(decided.map((e) => e.target.replace("proposal:", "")))];
  const created = new Map((await db.proposal.findMany({ where: { id: { in: ids } }, select: { id: true, createdAt: true } })).map((p) => [p.id, p.createdAt]));
  const first = new Map<string, Date>();
  for (const e of decided) { const id = e.target.replace("proposal:", ""); if (!first.has(id) || e.createdAt < first.get(id)!) first.set(id, e.createdAt); }
  const hours = [...first].filter(([id]) => created.has(id)).map(([id, at]) => (at.getTime() - created.get(id)!.getTime()) / 3_600_000);
  const med = median(hours);
  return {
    month: `${from.getUTCFullYear()}-${String(from.getUTCMonth() + 1).padStart(2, "0")}`,
    submitted, held, reports: reports.length, reportsByCategory,
    published: count("moderation.publish"), removed: count("moderation.remove"), returned: count("moderation.return"),
    escalated: count("moderation.escalate"), resubmitted: count("proposal.resubmit"),
    removedByCategory: byCategory("moderation.remove"), returnedByCategory: byCategory("moderation.return"),
    appealsFiled, upheld: appealsDecided.filter((a) => a.status === "upheld").length, overturned: appealsDecided.filter((a) => a.status === "overturned").length,
    medianHoursToDecision: med === null ? null : Math.round(med * 10) / 10,
    takedowns: await (await import("./governance")).takedownCounts(from, to),
  };
}
export type TransparencyReport = Awaited<ReturnType<typeof transparencyReport>>;

import type { User } from "@prisma/client";
import { db, type Tx } from "../db";
import { DomainError } from "../errors";
import { LIMITS, PROPOSAL_TYPES, REPLY_MAX_DEPTH, REPLY_TYPE, type ProposalType } from "../domain";
import { canPropose, inputOpen, isOfficial, isVerified, ensure, VERIFY_FIRST } from "../permissions";
import { normaliseSpace } from "../text";
import { audit } from "./audit";
import { assertOpen } from "./settings";
import { followBill, notify } from "./notifications";
import { screenProposal } from "../ai/screening";

/**
 * Whether this person's support counts, read under a lock so it cannot change (see linkVerifiedIdentity)
 * before the transaction ends. Proposal.supportCount counts supporters with a verified identity only.
 */
async function supportCounts(tx: Tx, userId: string) {
  const [u] = await tx.$queryRaw<{ verified: boolean }[]>`SELECT "verifiedAt" IS NOT NULL AS verified FROM "User" WHERE id = ${userId} FOR SHARE`;
  return !!u?.verified;
}

export interface NewProposal { billSlug: string; clauseKey: string; type: string; text?: string; reason: string }

export async function createProposal(user: User, input: NewProposal, opts: { useAI?: boolean } = {}) {
  await assertOpen();
  const bill = await db.bill.findUnique({ where: { slug: input.billSlug } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  ensure(!isOfficial(user), "Officials cannot submit proposals in an official capacity.");
  ensure(canPropose(user, bill), "Public input is closed for this bill.");
  const clause = await db.clause.findUnique({ where: { billId_key: { billId: bill.id, key: input.clauseKey } } });
  if (!clause) throw new DomainError("Clause not found.", "not_found");

  if (!PROPOSAL_TYPES.includes(input.type as ProposalType)) throw new DomainError("Choose keep, amend, delete or insert.");
  const type = input.type as ProposalType;
  const reason = normaliseSpace(input.reason ?? "");
  if (reason.length < LIMITS.reasonMin) throw new DomainError("Please add a short reason (at least 10 characters).");
  if (reason.length > LIMITS.reasonMax) throw new DomainError("Please keep the reason under 1,500 characters.");
  let text = normaliseSpace(input.text ?? "");
  if (type === "keep" || type === "delete") text = "";
  if ((type === "amend" || type === "insert") && text.length < 10) throw new DomainError("Write the wording you suggest.");
  if (type === "amend" && text === normaliseSpace(clause.text)) throw new DomainError("Change the wording, or choose “Keep”.");
  if (text.length > LIMITS.textMax) throw new DomainError("Suggested wording is too long.");

  const since = new Date(Date.now() - 24 * 3600_000);
  const recent = await db.proposal.count({ where: { authorId: user.id, billId: bill.id, parentId: null, createdAt: { gt: since } } });
  if (recent >= LIMITS.proposalsPerBillPerDay) throw new DomainError("You have reached today’s limit of proposals for this bill.", "rate_limited");

  // Automatic screening: anything flagged is held for a moderator, never removed automatically.
  const flags = await screenProposal({ billTitle: bill.title, clauseHeading: clause.heading, text: `${text}\n${reason}` }, opts);

  return db.$transaction(async (tx) => {
    const counts = await supportCounts(tx, user.id);
    const p = await tx.proposal.create({
      data: {
        billId: bill.id, clauseId: clause.id, authorId: user.id, type, text, reason, supportCount: counts ? 1 : 0,
        // Sensitive mode: every proposal on the bill waits for a moderator.
        moderation: flags.length || bill.sensitiveMode ? "held" : "visible", screenFlags: JSON.stringify(bill.sensitiveMode && !flags.length ? [{ category: "other", reason: "Sensitive mode: every proposal on this bill is checked before it appears." }] : flags),
      },
    });
    await tx.support.create({ data: { proposalId: p.id, userId: user.id } });
    await followBill(tx, user.id, bill.id);
    await audit(user.id, "proposal.create", `proposal:${p.id}`, { bill: bill.slug, clause: clause.key, type, held: flags.length > 0 }, tx);
    return p;
  });
}

/** Toggle support. One verified person, one voice: only verified people can add support. Returns the new state and count. */
export async function toggleSupport(user: User, proposalId: string) {
  await assertOpen();
  const p = await db.proposal.findUnique({ where: { id: proposalId }, include: { bill: true } });
  if (!p || p.moderation !== "visible") throw new DomainError("Proposal not found.", "not_found");
  ensure(!isOfficial(user), "Officials cannot add support in an official capacity.");
  ensure(inputOpen(p.bill), "Public input is closed for this bill.");
  return db.$transaction(async (tx) => {
    const counts = await supportCounts(tx, user.id);
    const existing = await tx.support.findUnique({ where: { proposalId_userId: { proposalId, userId: user.id } } });
    if (existing) {
      await tx.support.delete({ where: { proposalId_userId: { proposalId, userId: user.id } } });
      const r = await tx.proposal.update({ where: { id: proposalId }, data: { supportCount: { decrement: counts ? 1 : 0 } } });
      return { supported: false, count: r.supportCount };
    }
    ensure(counts && isVerified(user), VERIFY_FIRST);
    await tx.support.create({ data: { proposalId, userId: user.id } });
    const r = await tx.proposal.update({ where: { id: proposalId }, data: { supportCount: { increment: 1 } } });
    return { supported: true, count: r.supportCount };
  });
}

/**
 * Reply to a proposal or to another reply. Replies are proposals of type "reply" in a thread, so they
 * go through the same screening, moderation, reports, appeals and upvotes as proposals do.
 */
export async function createReply(user: User, input: { proposalId: string; text: string }, opts: { useAI?: boolean } = {}) {
  await assertOpen();
  const parent = await db.proposal.findUnique({ where: { id: input.proposalId }, include: { bill: true, clause: true } });
  if (!parent || parent.moderation !== "visible") throw new DomainError("Proposal not found.", "not_found");
  ensure(!isOfficial(user), "Officials cannot take part in discussions in an official capacity.");
  ensure(canPropose(user, parent.bill), "Public input is closed for this bill.");

  // Depth of the parent below the proposal that starts the thread.
  let depth = 0;
  for (let id = parent.parentId; id; depth++) {
    if (depth >= REPLY_MAX_DEPTH) break;
    id = (await db.proposal.findUnique({ where: { id }, select: { parentId: true } }))?.parentId ?? null;
  }
  if (depth + 1 > REPLY_MAX_DEPTH) throw new DomainError("This thread is as deep as it goes. Reply further up instead.");

  const text = normaliseSpace(input.text ?? "");
  if (text.length < LIMITS.replyMin) throw new DomainError("Write your reply first.");
  if (text.length > LIMITS.replyMax) throw new DomainError("Please keep replies under 1,000 characters.");

  const since = new Date(Date.now() - 24 * 3600_000);
  const recent = await db.proposal.count({ where: { authorId: user.id, billId: parent.billId, parentId: { not: null }, createdAt: { gt: since } } });
  if (recent >= LIMITS.repliesPerBillPerDay) throw new DomainError("You have reached today’s limit of replies on this bill.", "rate_limited");

  const flags = await screenProposal({ billTitle: parent.bill.title, clauseHeading: parent.clause.heading, text }, opts);
  return db.$transaction(async (tx) => {
    const counts = await supportCounts(tx, user.id);
    const r = await tx.proposal.create({
      data: {
        billId: parent.billId, clauseId: parent.clauseId, parentId: parent.id, authorId: user.id, type: REPLY_TYPE, text: "", reason: text,
        supportCount: counts ? 1 : 0, moderation: flags.length || parent.bill.sensitiveMode ? "held" : "visible", screenFlags: JSON.stringify(parent.bill.sensitiveMode && !flags.length ? [{ category: "other", reason: "Sensitive mode: every reply on this bill is checked before it appears." }] : flags),
      },
    });
    await tx.support.create({ data: { proposalId: r.id, userId: user.id } });
    if (!flags.length && !parent.bill.sensitiveMode && parent.authorId !== user.id)
      await notify(tx, [parent.authorId], {
        type: "reply", link: `/bills/${parent.bill.slug}?clause=${parent.clause.key}`,
        title: parent.parentId ? "New reply in your discussion" : "New reply to your proposal",
        body: `Someone replied on ${parent.bill.title}, section ${parent.clause.num}: “${text.slice(0, 120)}${text.length > 120 ? "…" : ""}”`,
      });
    await audit(user.id, "proposal.reply", `proposal:${r.id}`, { bill: parent.bill.slug, clause: parent.clause.key, held: flags.length > 0 }, tx);
    return r;
  });
}

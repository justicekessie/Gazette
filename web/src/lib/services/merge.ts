import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { DECISION_OUTCOMES, type DecisionOutcome, LIMITS } from "../domain";
import { canMerge, ensure } from "../permissions";
import { normaliseSpace } from "../text";
import { audit } from "./audit";
import { followersOf, notifyTiered } from "./notifications";
import { nextVersion, recordVersion } from "./versions";

export interface DecisionInput { crCode: string; outcome: string; reason: string; finalText?: string }

export async function decideChangeRequest(user: User, input: DecisionInput) {
  ensure(canMerge(user), "Only the Merge Panel can decide change requests.");
  if (!DECISION_OUTCOMES.includes(input.outcome as DecisionOutcome)) throw new DomainError("Choose a decision.");
  const outcome = input.outcome as DecisionOutcome;
  const reason = normaliseSpace(input.reason);
  if (reason.length < LIMITS.reasonMin) throw new DomainError("A public reason is required for every decision.");

  return db.$transaction(async (tx) => {
    const cr = await tx.changeRequest.findUnique({ where: { code: input.crCode }, include: { bill: true, clause: true, links: { include: { proposal: true } } } });
    if (!cr) throw new DomainError("Change request not found.", "not_found");
    if (cr.status !== "open") throw new DomainError("This change request has already been decided.", "conflict");
    ensure(cr.authorId !== user.id, "You cannot decide a change request you wrote.");
    if (outcome !== "not_adopted" && normaliseSpace(cr.clause.text) !== normaliseSpace(cr.oldText))
      throw new DomainError("The clause has changed since this request was opened. Ask the drafter to update it.", "conflict");

    const now = new Date();
    let version = cr.bill.currentVersion;

    if (outcome === "not_adopted") {
      await tx.changeRequest.update({ where: { id: cr.id }, data: { status: "rejected", decidedAt: now } });
      for (const l of cr.links)
        await tx.proposal.update({ where: { id: l.proposalId }, data: { status: "not_adopted", reply: reason } });
    } else {
      const finalText = normaliseSpace(outcome === "adopted_with_edits" ? input.finalText ?? "" : cr.newText);
      if (finalText.length < 15) throw new DomainError("Enter the final wording.");
      version = nextVersion(cr.bill.currentVersion);
      await tx.clause.update({ where: { id: cr.clauseId }, data: { text: finalText } });
      await tx.bill.update({ where: { id: cr.billId }, data: { currentVersion: version } });
      await tx.changeRequest.update({ where: { id: cr.id }, data: { status: "merged", decidedAt: now, newText: finalText } });
      await recordVersion(tx, cr.bill, version, cr.code, { clauseKey: cr.clause.key, oldText: cr.clause.text, newText: finalText });
      for (const l of cr.links) {
        const p = l.proposal;
        const fully = (p.type === "amend" || p.type === "insert") && normaliseSpace(p.text) === finalText;
        await tx.proposal.update({ where: { id: p.id }, data: { status: fully ? "adopted" : "partly_adopted", reply: reason } });
      }
    }

    const decision = await tx.decision.create({
      data: { billId: cr.billId, clauseId: cr.clauseId, targetType: "change_request", targetRef: cr.code, outcome, reason, decidedById: user.id, version },
    });

    const link = `/bills/${cr.bill.slug}?clause=${cr.clause.key}`;
    const label = outcome === "not_adopted" ? "not adopted" : outcome === "adopted_with_edits" ? "adopted with edits" : "adopted";
    const proposalIds = cr.links.map((l) => l.proposalId);
    const supporters = (await tx.support.findMany({ where: { proposalId: { in: proposalIds } }, select: { userId: true } })).map((s) => s.userId);
    await notifyTiered(tx, [
      { userIds: [cr.authorId], notice: { type: "cr_decided", link: `/merge?cr=${cr.code}`, title: `${cr.code} ${label}`, body: reason } },
      { userIds: cr.links.map((l) => l.proposal.authorId), notice: { type: "proposal_decided", link, title: `Decision on your proposal: ${label}`, body: reason } },
      { userIds: supporters, notice: { type: "proposal_decided", link, title: `Decision on a proposal you supported: ${label}`, body: reason } },
      ...(outcome === "not_adopted" ? [] : [{ userIds: await followersOf(tx, cr.billId), notice: { type: "bill_updated", link: `/bills/${cr.bill.slug}?tab=versions`, title: `${cr.bill.title} updated to v${version}`, body: `Section ${cr.clause.num} (${cr.clause.heading}) was amended.` } }]),
    ], [user.id]);
    await audit(user.id, "change_request.decide", `cr:${cr.code}`, { outcome, version }, tx);
    return { decision, version, supporters: cr.links.reduce((s, l) => s + l.proposal.supportCount, 0) };
  });
}

/** Respond to a citizen proposal directly (e.g. out of scope), without a change request. */
export async function respondToProposal(user: User, proposalId: string, outcome: "not_adopted", reason: string) {
  ensure(canMerge(user), "Only the Merge Panel can respond to proposals.");
  const r = normaliseSpace(reason);
  if (r.length < LIMITS.reasonMin) throw new DomainError("A public reason is required.");
  return db.$transaction(async (tx) => {
    const p = await tx.proposal.findUnique({ where: { id: proposalId }, include: { bill: true } });
    if (!p) throw new DomainError("Proposal not found.", "not_found");
    if (p.bill.track === "draft") throw new DomainError("A draft's sponsors answer its consultation, not the Merge Panel.", "forbidden");
    if (p.status !== "under_review") throw new DomainError("This proposal already has a decision.", "conflict");
    await tx.proposal.update({ where: { id: p.id }, data: { status: outcome, reply: r } });
    await tx.decision.create({ data: { billId: p.billId, clauseId: p.clauseId, targetType: "proposal", targetRef: p.id, outcome, reason: r, decidedById: user.id, version: p.bill.currentVersion } });
    const clause = await tx.clause.findUniqueOrThrow({ where: { id: p.clauseId } });
    const link = `/bills/${p.bill.slug}?clause=${clause.key}`;
    const supporters = (await tx.support.findMany({ where: { proposalId: p.id }, select: { userId: true } })).map((s) => s.userId);
    await notifyTiered(tx, [
      { userIds: [p.authorId], notice: { type: "proposal_decided", link, title: "Decision on your proposal: not adopted", body: r } },
      { userIds: supporters, notice: { type: "proposal_decided", link, title: "Decision on a proposal you supported: not adopted", body: r } },
    ], [user.id]);
    await audit(user.id, "proposal.respond", `proposal:${p.id}`, { outcome }, tx);
  });
}

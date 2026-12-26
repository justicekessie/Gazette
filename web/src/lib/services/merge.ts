import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { DECISION_OUTCOMES, type DecisionOutcome, LIMITS } from "../domain";
import { amendmentsScope, canDecideAmendment, ensure } from "../permissions";
import { normaliseSpace } from "../text";
import { audit } from "./audit";
import { followersOf, notifyTiered } from "./notifications";
import { nextVersion, recordVersion } from "./versions";

/** sittingDate: YYYY-MM-DD of the committee sitting that took the decision (defaults to today). */
export interface DecisionInput { crCode: string; outcome: string; reason: string; finalText?: string; sittingDate?: string }

function parseSitting(v: string | undefined, now: Date) {
  if (!v) return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) throw new DomainError("Enter the date of the committee sitting.");
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new DomainError("Enter the date of the committee sitting.");
  if (d.getTime() > now.getTime()) throw new DomainError("The sitting date can't be in the future.");
  return d;
}

export async function decideChangeRequest(user: User, input: DecisionInput) {
  const scope = await amendmentsScope(user);
  ensure(scope === "all" || scope.length > 0, "Only the committee chair, or the Clerk on the committee's decision, can decide amendments.");
  if (!DECISION_OUTCOMES.includes(input.outcome as DecisionOutcome)) throw new DomainError("Choose a decision.");
  const outcome = input.outcome as DecisionOutcome;
  const reason = normaliseSpace(input.reason);
  if (reason.length < LIMITS.reasonMin) throw new DomainError("A public reason is required for every decision.");

  return db.$transaction(async (tx) => {
    const cr = await tx.changeRequest.findUnique({ where: { code: input.crCode }, include: { bill: true, clause: true, links: { include: { proposal: true } } } });
    if (!cr) throw new DomainError("Change request not found.", "not_found");
    if (cr.status !== "open") throw new DomainError("This change request has already been decided.", "conflict");
    ensure(await canDecideAmendment(user, cr.bill), "Only the chair of the committee this bill is before, or the Clerk, can decide this amendment.");
    ensure(cr.authorId !== user.id, "You cannot decide a change request you wrote.");
    if (outcome !== "not_adopted" && normaliseSpace(cr.clause.text) !== normaliseSpace(cr.oldText))
      throw new DomainError("The clause has changed since this request was opened. Ask the drafter to update it.", "conflict");

    const now = new Date();
    const sitting = parseSitting(input.sittingDate, now);
    if (cr.bill.gazettedAt && sitting < new Date(Date.UTC(cr.bill.gazettedAt.getUTCFullYear(), cr.bill.gazettedAt.getUTCMonth(), cr.bill.gazettedAt.getUTCDate())))
      throw new DomainError("The sitting date can't be before the bill was gazetted.");
    const decidedAs = scope === "all" ? "clerk" : "chair";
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
        // An amendment is adopted in full when the clause now reads as proposed; an insertion, when the clause now contains it.
        const fully = (p.type === "amend" && normaliseSpace(p.text) === finalText) || (p.type === "insert" && !!p.text && finalText.includes(normaliseSpace(p.text)));
        await tx.proposal.update({ where: { id: p.id }, data: { status: fully ? "adopted" : "partly_adopted", reply: reason } });
      }
    }

    const decision = await tx.decision.create({
      data: { billId: cr.billId, clauseId: cr.clauseId, targetType: "change_request", targetRef: cr.code, outcome, reason, decidedById: user.id, decidedAs, sittingDate: sitting, version },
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
    await audit(user.id, "change_request.decide", `cr:${cr.code}`, { outcome, version, as: decidedAs, sitting: sitting.toISOString().slice(0, 10) }, tx);
    return { decision, version, supporters: cr.links.reduce((s, l) => s + l.proposal.supportCount, 0) };
  });
}

/** Respond to a citizen proposal directly (e.g. out of scope), without a change request. */
export async function respondToProposal(user: User, proposalId: string, outcome: "not_adopted", reason: string) {
  const scope = await amendmentsScope(user);
  ensure(scope === "all" || scope.length > 0, "Only the committee handling this bill can respond to proposals.");
  const r = normaliseSpace(reason);
  if (r.length < LIMITS.reasonMin) throw new DomainError("A public reason is required.");
  return db.$transaction(async (tx) => {
    const p = await tx.proposal.findUnique({ where: { id: proposalId }, include: { bill: true } });
    if (!p) throw new DomainError("Proposal not found.", "not_found");
    if (p.bill.track === "draft") throw new DomainError("A draft's sponsors answer its consultation, not the committee.", "forbidden");
    ensure(await canDecideAmendment(user, p.bill), "Only the committee this bill is before can respond to its proposals.");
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

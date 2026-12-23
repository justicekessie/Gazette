import { records } from "../records";
import type { User } from "@prisma/client";
import { db } from "../db";
import { DomainError } from "../errors";
import { LIMITS, type CheckFlag } from "../domain";
import { canDraft, ensure } from "../permissions";
import { sha256 } from "../crypto";
import { normaliseSpace } from "../text";
import { checkProposedText } from "../ai/checks";
import { audit } from "./audit";
import { notify, usersWithRole } from "./notifications";

async function loadForDrafting(user: User, billSlug: string, clauseKey: string) {
  const bill = await db.bill.findUnique({ where: { slug: billSlug }, include: { clauses: { orderBy: { order: "asc" } } } });
  if (!bill) throw new DomainError("Bill not found.", "not_found");
  ensure(await canDraft(user, bill.id), "You are not appointed to draft this bill.");
  const clause = bill.clauses.find((c) => c.key === clauseKey);
  if (!clause) throw new DomainError("Clause not found.", "not_found");
  return { bill, clause };
}

export async function runChecks(user: User, billSlug: string, clauseKey: string, rawText: string, opts: { useAI?: boolean } = {}) {
  const { bill } = await loadForDrafting(user, billSlug, clauseKey);
  const text = normaliseSpace(rawText);
  const reviewed = (await records()).acts;
  const references = reviewed.length ? reviewed.map((r,i)=>({...r,id:String(i),isSample:false})) : await db.referenceDoc.findMany({where: process.env.NODE_ENV==="production" && process.env.DEMO_MODE!=="true" ? {isSample:false} : {}});
  const outcome = await checkProposedText(
    { billTitle: bill.title, clauses: bill.clauses, clauseKey, newText: text, references },
    opts,
  );
  const run = await db.aICheckRun.create({
    data: { billId: bill.id, clauseKey, textHash: sha256(text), engine: outcome.engine, model: outcome.model, results: JSON.stringify(outcome.flags), authorId: user.id },
  });
  return { checkRunId: run.id, engine: outcome.engine, model: outcome.model, flags: outcome.flags as CheckFlag[] };
}

export interface NewChangeRequest { billSlug: string; clauseKey: string; newText: string; rationale: string; checkRunId: string; proposalIds: string[]; title?: string }

export async function openChangeRequest(user: User, input: NewChangeRequest) {
  const { bill, clause } = await loadForDrafting(user, input.billSlug, input.clauseKey);
  const text = normaliseSpace(input.newText);
  if (text === normaliseSpace(clause.text)) throw new DomainError("Make a change to the clause first.");
  if (text.length > LIMITS.textMax) throw new DomainError("Clause text is too long.");
  const rationale = normaliseSpace(input.rationale);
  if (rationale.length < LIMITS.rationaleMin) throw new DomainError("Add a rationale for the committee.");

  const run = await db.aICheckRun.findUnique({ where: { id: input.checkRunId } });
  if (!run || run.billId !== bill.id || run.clauseKey !== clause.key || run.textHash !== sha256(text))
    throw new DomainError("Run the AI checks on the final text before opening a change request.");

  const linked = await db.proposal.findMany({ where: { id: { in: input.proposalIds }, billId: bill.id, parentId: null } });
  if (linked.length !== new Set(input.proposalIds).size) throw new DomainError("Some linked proposals do not belong to this bill.");

  return db.$transaction(async (tx) => {
    const count = await tx.changeRequest.count();
    const code = `CR-${101 + count}`;
    const cr = await tx.changeRequest.create({
      data: {
        code, billId: bill.id, clauseId: clause.id, authorId: user.id, baseVersion: bill.currentVersion,
        title: normaliseSpace(input.title || `Amend section ${clause.num}: ${clause.heading}`),
        rationale, oldText: clause.text, newText: text, checkRunId: run.id,
        links: { create: linked.map((p) => ({ proposalId: p.id })) },
      },
    });
    for (const p of linked)
      if (p.status === "under_review") await tx.proposal.update({ where: { id: p.id }, data: { reply: `Linked to change request ${code}.` } });
    await notify(tx, (await usersWithRole(tx, ["clerk"])).filter((id) => id !== user.id), {
      type: "cr_opened", link: `/merge?cr=${code}`,
      title: `New change request ${code}`, body: `${bill.title}, section ${clause.num} (${clause.heading}) is waiting for review.`,
    });
    await notify(tx, linked.map((p) => p.authorId).filter((id) => id !== user.id), {
      type: "proposal_linked", link: `/bills/${bill.slug}?clause=${clause.key}`,
      title: "Your proposal is being drafted", body: `A drafter linked your proposal on ${bill.title} to change request ${code}.`,
    });
    await audit(user.id, "change_request.open", `cr:${code}`, { bill: bill.slug, clause: clause.key, linked: linked.length }, tx);
    return cr;
  });
}

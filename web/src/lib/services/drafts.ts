import type { Bill, User } from "@prisma/client";
import { db, type Tx } from "../db";
import { DomainError } from "../errors";
import { LIMITS, MEMBER_ROLES, VISIBILITIES, publicName, type MemberRole, type Visibility } from "../domain";
import { ensure, isMP, isOfficial } from "../permissions";
import { normaliseSpace } from "../text";
import { isOmitted, omittedText } from "../import/types";
import { audit } from "./audit";
import { followersOf, notify } from "./notifications";
import { importDraftBill } from "./imports";
import { nextVersion, recordVersion } from "./versions";

/** Stages in which a draft's text can still change. A filed Gazettement Request freezes it. */
const EDITABLE = ["drafting", "consultation", "readiness"];
const DAY = 86_400_000;

export type DraftRole = "lead" | "co" | "contributor" | "reviewer";

/** Someone's current role on a draft, or null. Pending invitations do not count. */
export async function draftRole(userId: string | null | undefined, billId: string, tx: Tx = db): Promise<DraftRole | null> {
  if (!userId) return null;
  const s = await tx.sponsorship.findFirst({ where: { billId, userId, acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null } });
  if (s) return s.role === "lead" ? "lead" : "co";
  const m = await tx.billMember.findFirst({ where: { billId, userId, acceptedAt: { not: null }, revokedAt: null }, include: { bill: { select: { visibility: true } } } });
  // "Private" means sponsors only: members keep their place but lose access until the lead opens the draft to them.
  return m && m.bill.visibility !== "private" ? (m.role as DraftRole) : null;
}

const isSponsor = (r: DraftRole | null) => r === "lead" || r === "co";

async function loadDraft(slug: string, tx: Tx = db) {
  const bill = await tx.bill.findUnique({ where: { slug } });
  if (!bill || bill.track !== "draft") throw new DomainError("Draft not found.", "not_found");
  return bill;
}

async function asSponsor(user: User, slug: string, tx: Tx = db, opts: { lead?: boolean; editable?: boolean } = {}) {
  const bill = await loadDraft(slug, tx);
  const role = await draftRole(user.id, bill.id, tx);
  ensure(opts.lead ? role === "lead" : isSponsor(role), opts.lead ? "Only the lead sponsor can do that." : "Only the draft's sponsors can do that.");
  if (opts.editable && !EDITABLE.includes(bill.stage)) throw new DomainError("The text is frozen while a Gazettement Request is open. Withdraw it to make changes.", "conflict");
  return { bill, role: role! };
}

async function sponsorIds(tx: Tx, billId: string) {
  return (await tx.sponsorship.findMany({ where: { billId, userId: { not: null }, acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null }, select: { userId: true } })).map((s) => s.userId!);
}

const link = (slug: string, tab = "") => `/drafts/${slug}${tab ? `?tab=${tab}` : ""}`;

/* ---------- starting a draft ---------- */

/** A verified MP starts a blank draft. It goes through the same path as an imported draft. */
export async function startDraft(mp: User, input: { title: string; summary: string }) {
  const title = normaliseSpace(input.title ?? "");
  const short = title.replace(/,?\s*\d{4}$/, "").replace(/\bBill\b/, "Act");
  return importDraftBill(mp, {
    title, summary: input.summary,
    clauses: [{ part: "Part I", heading: "Short title", text: `This Act may be cited as the ${short || "Act"}.` }],
  });
}

/* ---------- sponsors ---------- */

export async function inviteCoSponsor(lead: User, slug: string, userId: string) {
  const { bill } = await asSponsor(lead, slug, db, { lead: true });
  const target = await db.user.findUnique({ where: { id: userId } });
  if (!target || !(await isMP(target))) throw new DomainError("Only verified MPs can co-sponsor a bill.");
  if (target.id === lead.id) throw new DomainError("You are already the lead sponsor.");
  const existing = await db.sponsorship.findUnique({ where: { billId_userId: { billId: bill.id, userId } } });
  if (existing && existing.acceptedAt && !existing.withdrawnAt && !existing.declinedAt) throw new DomainError("That MP already co-sponsors this draft.", "conflict");
  if (existing && !existing.acceptedAt && !existing.declinedAt && !existing.withdrawnAt) throw new DomainError("That MP already has an invitation.", "conflict");
  if (await db.billMember.findFirst({ where: { billId: bill.id, userId, revokedAt: null } })) throw new DomainError("That person is already a member of the workspace. Remove them first.", "conflict");
  await db.$transaction(async (tx) => {
    if (existing) await tx.sponsorship.update({ where: { id: existing.id }, data: { role: "co", invitedById: lead.id, acceptedAt: null, declinedAt: null, withdrawnAt: null } });
    else await tx.sponsorship.create({ data: { billId: bill.id, userId, role: "co", invitedById: lead.id } });
    await notify(tx, [userId], { type: "invitation", link: "/drafts", title: "Invitation to co-sponsor a bill", body: `${publicName(lead)} invites you to co-sponsor ${bill.title}. A co-sponsor puts their name to the bill.` });
    await audit(lead.id, "draft.invite_sponsor", `bill:${bill.id}`, { userId }, tx);
  });
}

export async function respondToSponsorship(user: User, slug: string, accept: boolean) {
  const bill = await loadDraft(slug);
  const s = await db.sponsorship.findUnique({ where: { billId_userId: { billId: bill.id, userId: user.id } } });
  if (!s || s.acceptedAt || s.declinedAt || s.withdrawnAt) throw new DomainError("No open invitation.", "not_found");
  if (accept && !(await isMP(user))) throw new DomainError("Only verified MPs can co-sponsor a bill.");
  await db.$transaction(async (tx) => {
    await tx.sponsorship.update({ where: { id: s.id }, data: accept ? { acceptedAt: new Date() } : { declinedAt: new Date() } });
    if (s.invitedById) await notify(tx, [s.invitedById], { type: "invitation", link: link(slug, "people"), title: accept ? "Co-sponsor accepted" : "Co-sponsor declined", body: `${publicName(user)} ${accept ? "is now a co-sponsor of" : "declined to co-sponsor"} ${bill.title}.` });
    await audit(user.id, accept ? "draft.accept_sponsor" : "draft.decline_sponsor", `bill:${bill.id}`, {}, tx);
  });
}

export async function withdrawSponsorship(user: User, slug: string) {
  const bill = await loadDraft(slug);
  const s = await db.sponsorship.findUnique({ where: { billId_userId: { billId: bill.id, userId: user.id } } });
  if (!s || !s.acceptedAt || s.withdrawnAt) throw new DomainError("You do not sponsor this draft.", "not_found");
  if (s.role === "lead") throw new DomainError("The lead sponsor cannot withdraw.");
  await db.$transaction(async (tx) => {
    await tx.sponsorship.update({ where: { id: s.id }, data: { withdrawnAt: new Date() } });
    await notify(tx, (await sponsorIds(tx, bill.id)).filter((id) => id !== user.id), { type: "invitation", link: link(slug, "people"), title: "A co-sponsor withdrew", body: `${publicName(user)} is no longer a co-sponsor of ${bill.title}.` });
    await audit(user.id, "draft.withdraw_sponsor", `bill:${bill.id}`, {}, tx);
  });
}

/* ---------- workspace members ---------- */

export async function inviteMember(sponsor: User, slug: string, userId: string, role: string) {
  const { bill } = await asSponsor(sponsor, slug);
  if (!MEMBER_ROLES.includes(role as MemberRole)) throw new DomainError("Choose contributor or reviewer.");
  if (bill.visibility === "private") throw new DomainError("This draft is private to its sponsors. Change its visibility to “Invited” before inviting contributors or reviewers.", "conflict");
  const target = await db.user.findUnique({ where: { id: userId }, include: { affiliations: { where: { verifiedAt: { not: null }, revokedAt: null } } } });
  if (!target) throw new DomainError("Person not found.", "not_found");
  ensure(!isOfficial(target), "Officials stay neutral and cannot join a draft's workspace.");
  if (role === "contributor" && !target.affiliations.some((a) => a.kind === "cso" || a.kind === "expert" || a.kind === "mp"))
    throw new DomainError("Contributors must be verified CSOs, experts or MPs. Invite others as reviewers.");
  if (await draftRole(userId, bill.id)) throw new DomainError("That person is already in this workspace.", "conflict");
  await db.$transaction(async (tx) => {
    await tx.billMember.upsert({
      where: { billId_userId: { billId: bill.id, userId } },
      create: { billId: bill.id, userId, role, invitedById: sponsor.id },
      update: { role, invitedById: sponsor.id, acceptedAt: null, revokedAt: null, interest: null },
    });
    await notify(tx, [userId], { type: "invitation", link: "/drafts", title: `Invitation to ${role === "contributor" ? "help draft" : "review"} a bill`, body: `${publicName(sponsor)} invites you to the workspace for ${bill.title}. You will be asked to declare any interest.` });
    await audit(sponsor.id, "draft.invite_member", `bill:${bill.id}`, { userId, role }, tx);
  });
}

/** Accepting requires a declared interest, shown to everyone in the workspace (and publicly once consulted). */
export async function respondToMembership(user: User, slug: string, accept: boolean, interest?: string) {
  const bill = await loadDraft(slug);
  const m = await db.billMember.findUnique({ where: { billId_userId: { billId: bill.id, userId: user.id } } });
  if (!m || m.acceptedAt || m.revokedAt) throw new DomainError("No open invitation.", "not_found");
  const i = normaliseSpace(interest ?? "");
  if (accept && i.length < 5) throw new DomainError("Declare your interest, for example “Represents the miners’ association” or “No interest to declare”.");
  await db.$transaction(async (tx) => {
    if (accept) await tx.billMember.update({ where: { id: m.id }, data: { acceptedAt: new Date(), interest: i.slice(0, 300) } });
    else await tx.billMember.update({ where: { id: m.id }, data: { revokedAt: new Date() } });
    await notify(tx, [m.invitedById], { type: "invitation", link: link(slug, "people"), title: accept ? "Invitation accepted" : "Invitation declined", body: `${publicName(user)} ${accept ? `joined the workspace for ${bill.title}. Declared interest: ${i}` : `declined to join ${bill.title}.`}` });
    await audit(user.id, accept ? "draft.accept_member" : "draft.decline_member", `bill:${bill.id}`, {}, tx);
  });
}

export async function removeMember(sponsor: User, slug: string, memberId: string) {
  const { bill } = await asSponsor(sponsor, slug);
  const m = await db.billMember.findUnique({ where: { id: memberId } });
  if (!m || m.billId !== bill.id || m.revokedAt) throw new DomainError("Member not found.", "not_found");
  await db.$transaction(async (tx) => {
    await tx.billMember.update({ where: { id: m.id }, data: { revokedAt: new Date() } });
    await audit(sponsor.id, "draft.remove_member", `bill:${bill.id}`, { userId: m.userId }, tx);
  });
}

/** The lead sponsor decides who can read the draft. Leadership cannot change this. */
export async function setVisibility(lead: User, slug: string, visibility: string) {
  const { bill } = await asSponsor(lead, slug, db, { lead: true });
  if (!VISIBILITIES.includes(visibility as Visibility)) throw new DomainError("Choose private, invited or public.");
  if (bill.stage === "consultation" && visibility !== "public" && bill.inputClosesAt && bill.inputClosesAt > new Date())
    throw new DomainError("Close the public consultation before making the draft non-public.", "conflict");
  await db.$transaction(async (tx) => {
    await tx.bill.update({ where: { id: bill.id }, data: { visibility } });
    await audit(lead.id, "draft.visibility", `bill:${bill.id}`, { visibility }, tx);
  });
}

/* ---------- the text ---------- */

interface ClauseFields { part?: string; heading?: string; text?: string }

function cleanFields(f: ClauseFields, needAll: boolean) {
  const part = normaliseSpace(f.part ?? "").slice(0, 120);
  const heading = normaliseSpace(f.heading ?? "").slice(0, 200);
  const text = (f.text ?? "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
  if (needAll && (!heading || text.length < 5)) throw new DomainError("A clause needs a heading and its text.");
  if (text.length > LIMITS.textMax * 5) throw new DomainError("This clause is too long. Split it into several clauses.");
  return { part, heading, text };
}

/** Renumber live clauses 1..n in order, and keep omitted ones at the end. */
async function renumber(tx: Tx, billId: string) {
  const clauses = await tx.clause.findMany({ where: { billId }, orderBy: [{ order: "asc" }, { num: "asc" }] });
  const live = clauses.filter((c) => !isOmitted(c.text));
  const gone = clauses.filter((c) => isOmitted(c.text));
  let i = 0;
  for (const c of [...live, ...gone]) {
    if (c.order !== i || c.num !== i + 1) await tx.clause.update({ where: { id: c.id }, data: { order: i, num: i + 1 } });
    i++;
  }
}

/** A key never used before on this draft, so suggestions and comments on a deleted clause never land on a new one. */
async function nextKey(tx: Tx, billId: string) {
  const [clauses, suggestions, comments, versions] = await Promise.all([
    tx.clause.findMany({ where: { billId }, select: { key: true } }),
    tx.draftSuggestion.findMany({ where: { billId, clauseKey: { not: null } }, select: { clauseKey: true } }),
    tx.draftComment.findMany({ where: { billId, clauseKey: { not: null } }, select: { clauseKey: true } }),
    tx.billVersion.findMany({ where: { billId }, select: { snapshot: true } }),
  ]);
  const keys = [...clauses.map((c) => c.key), ...suggestions.map((x) => x.clauseKey!), ...comments.map((x) => x.clauseKey!)];
  for (const v of versions) for (const m of v.snapshot.matchAll(/"key"\s*:\s*"(s\d+)"/g)) keys.push(m[1]);
  return `s${Math.max(0, ...keys.map((k) => Number(k.replace(/\D/g, "")) || 0)) + 1}`;
}

async function applyEdit(tx: Tx, bill: Bill, kind: string, clauseKey: string | null, f: ClauseFields) {
  if (kind === "insert") {
    const c = cleanFields(f, true);
    const after = clauseKey ? await tx.clause.findUnique({ where: { billId_key: { billId: bill.id, key: clauseKey } } }) : null;
    if (clauseKey && !after) throw new DomainError("Clause not found.", "not_found");
    const position = after ? after.order + 1 : 0;
    await tx.clause.updateMany({ where: { billId: bill.id, order: { gte: position } }, data: { order: { increment: 1 } } });
    const prevPart = after?.part ?? "Part I";
    const key = await nextKey(tx, bill.id);
    await tx.clause.create({ data: { billId: bill.id, key, num: position + 1, order: position, part: c.part || prevPart, heading: c.heading, text: c.text } });
    await renumber(tx, bill.id);
    return key;
  }
  const clause = clauseKey ? await tx.clause.findUnique({ where: { billId_key: { billId: bill.id, key: clauseKey } } }) : null;
  if (!clause || isOmitted(clause.text)) throw new DomainError("Clause not found.", "not_found");
  if (kind === "delete") {
    const live = await tx.clause.count({ where: { billId: bill.id, NOT: { text: { startsWith: "[Omitted in version" } } } });
    if (live <= 1) throw new DomainError("A bill needs at least one clause.");
    // A clause people have commented on publicly stays on the record, marked omitted.
    const used = (await tx.proposal.count({ where: { clauseId: clause.id } })) + (await tx.clauseVote.count({ where: { clauseId: clause.id } }));
    if (used) await tx.clause.update({ where: { id: clause.id }, data: { text: omittedText(nextVersion(bill.currentVersion)), order: 9999 } });
    else await tx.clause.delete({ where: { id: clause.id } });
    // Open suggestions on a removed clause can no longer apply.
    await tx.draftSuggestion.updateMany({ where: { billId: bill.id, clauseKey: clause.key, status: "open", kind: { not: "insert" } }, data: { status: "rejected", reason: "The clause was removed from the draft.", decidedAt: new Date() } });
    await renumber(tx, bill.id);
    return clause.key;
  }
  const c = cleanFields({ part: f.part ?? clause.part, heading: f.heading ?? clause.heading, text: f.text ?? clause.text }, true);
  if (c.part === clause.part && c.heading === clause.heading && c.text === clause.text) throw new DomainError("Nothing changed.", "conflict");
  await tx.clause.update({ where: { id: clause.id }, data: c });
  return clause.key;
}

/** Sponsors edit the working text directly: change, add, remove or move a clause. */
export async function editDraftClause(sponsor: User, slug: string, input: { kind: "amend" | "insert" | "delete"; clauseKey: string | null } & ClauseFields) {
  const { bill } = await asSponsor(sponsor, slug, db, { editable: true });
  if (!["amend", "insert", "delete"].includes(input.kind)) throw new DomainError("Unknown change.");
  return db.$transaction(async (tx) => {
    const key = await applyEdit(tx, bill, input.kind, input.clauseKey, input);
    await audit(sponsor.id, `draft.clause_${input.kind}`, `bill:${bill.id}`, { clause: key }, tx);
    return key;
  });
}

export async function moveDraftClause(sponsor: User, slug: string, clauseKey: string, direction: "up" | "down") {
  const { bill } = await asSponsor(sponsor, slug, db, { editable: true });
  await db.$transaction(async (tx) => {
    const live = (await tx.clause.findMany({ where: { billId: bill.id }, orderBy: { order: "asc" } })).filter((c) => !isOmitted(c.text));
    const i = live.findIndex((c) => c.key === clauseKey);
    if (i < 0) throw new DomainError("Clause not found.", "not_found");
    const j = direction === "up" ? i - 1 : i + 1;
    if (j < 0 || j >= live.length) return;
    await tx.clause.update({ where: { id: live[i].id }, data: { order: live[j].order } });
    await tx.clause.update({ where: { id: live[j].id }, data: { order: live[i].order } });
    await renumber(tx, bill.id);
    await audit(sponsor.id, "draft.clause_move", `bill:${bill.id}`, { clause: clauseKey, direction }, tx);
  });
}

/** Save the working text as the next numbered version, with a label for the history. */
export async function saveDraftVersion(sponsor: User, slug: string, label: string) {
  const { bill } = await asSponsor(sponsor, slug, db, { editable: true });
  const l = normaliseSpace(label ?? "").slice(0, 120);
  if (l.length < 3) throw new DomainError("Give this version a short label, e.g. “After the CSO round”.");
  return db.$transaction(async (tx) => {
    const last = await tx.billVersion.findFirst({ where: { billId: bill.id }, orderBy: { createdAt: "desc" } });
    const now = JSON.stringify((await tx.clause.findMany({ where: { billId: bill.id }, orderBy: { order: "asc" }, select: { key: true, num: true, part: true, heading: true, text: true } })));
    if (last && last.snapshot === now) throw new DomainError("Nothing has changed since the last saved version.", "conflict");
    const number = nextVersion(bill.currentVersion);
    await tx.bill.update({ where: { id: bill.id }, data: { currentVersion: number } });
    await recordVersion(tx, bill, number, `draft: ${l}`);
    await audit(sponsor.id, "draft.save_version", `bill:${bill.id}`, { version: number, label: l }, tx);
    return number;
  });
}

/* ---------- suggestions and comments ---------- */

export async function suggestChange(user: User, slug: string, input: { kind: string; clauseKey: string | null; part?: string; heading?: string; text?: string; note: string }) {
  const bill = await loadDraft(slug);
  const role = await draftRole(user.id, bill.id);
  ensure(role !== null && role !== "reviewer", "Only sponsors and contributors can suggest changes. Reviewers can comment.");
  if (!EDITABLE.includes(bill.stage)) throw new DomainError("The text is frozen while a Gazettement Request is open.", "conflict");
  if (!["amend", "insert", "delete"].includes(input.kind)) throw new DomainError("Choose amend, insert or delete.");
  const note = normaliseSpace(input.note ?? "");
  if (note.length < LIMITS.reasonMin) throw new DomainError("Explain the change (at least 10 characters).");
  const f = input.kind === "delete" ? { part: "", heading: "", text: "" } : cleanFields(input, input.kind === "insert");
  if (input.kind === "amend" && f.text.length < 5) throw new DomainError("Write the wording you suggest.");
  if (input.clauseKey && !(await db.clause.findUnique({ where: { billId_key: { billId: bill.id, key: input.clauseKey } } }))) throw new DomainError("Clause not found.", "not_found");
  if (input.kind !== "insert" && !input.clauseKey) throw new DomainError("Choose the clause.");
  return db.$transaction(async (tx) => {
    const s = await tx.draftSuggestion.create({ data: { billId: bill.id, clauseKey: input.clauseKey, kind: input.kind, part: f.part || null, heading: f.heading || null, text: f.text, note: note.slice(0, LIMITS.reasonMax), authorId: user.id } });
    await notify(tx, (await sponsorIds(tx, bill.id)).filter((id) => id !== user.id), { type: "draft_suggestion", link: link(slug, "text"), title: `New suggestion on ${bill.title}`, body: `${publicName(user)}: ${note.slice(0, 140)}` });
    await audit(user.id, "draft.suggest", `bill:${bill.id}`, { suggestion: s.id, kind: input.kind }, tx);
    return s;
  });
}

export async function decideSuggestion(sponsor: User, suggestionId: string, accept: boolean, reason?: string) {
  const s = await db.draftSuggestion.findUnique({ where: { id: suggestionId }, include: { bill: true } });
  if (!s) throw new DomainError("Suggestion not found.", "not_found");
  const { bill } = await asSponsor(sponsor, s.bill.slug, db, { editable: true });
  if (s.status !== "open") throw new DomainError("This suggestion has already been decided.", "conflict");
  const r = normaliseSpace(reason ?? "");
  if (!accept && r.length < LIMITS.reasonMin) throw new DomainError("Tell the author why (at least 10 characters).");
  await db.$transaction(async (tx) => {
    const u = await tx.draftSuggestion.updateMany({ where: { id: s.id, status: "open" }, data: { status: accept ? "accepted" : "rejected", reason: r || null, decidedById: sponsor.id, decidedAt: new Date() } });
    if (u.count !== 1) throw new DomainError("This suggestion has already been decided.", "conflict");
    if (accept) await applyEdit(tx, bill, s.kind, s.clauseKey, { part: s.part ?? undefined, heading: s.heading ?? undefined, text: s.kind === "amend" ? s.text : s.text });
    if (s.authorId !== sponsor.id)
      await notify(tx, [s.authorId], { type: "draft_suggestion", link: link(bill.slug, "text"), title: accept ? "Your suggestion was accepted" : "Your suggestion was not taken up", body: accept ? `It is now in the working text of ${bill.title}.` : r });
    await audit(sponsor.id, accept ? "draft.accept_suggestion" : "draft.reject_suggestion", `bill:${bill.id}`, { suggestion: s.id }, tx);
  });
}

export async function withdrawSuggestion(user: User, suggestionId: string) {
  const r = await db.draftSuggestion.updateMany({ where: { id: suggestionId, authorId: user.id, status: "open" }, data: { status: "withdrawn" } });
  if (r.count !== 1) throw new DomainError("Suggestion not found.", "not_found");
}

export async function addDraftComment(user: User, slug: string, input: { clauseKey?: string | null; suggestionId?: string | null; body: string }) {
  const bill = await loadDraft(slug);
  ensure((await draftRole(user.id, bill.id)) !== null, "Only people in this workspace can comment here.");
  const body = normaliseSpace(input.body ?? "");
  if (body.length < 2) throw new DomainError("Write a comment.");
  return db.$transaction(async (tx) => {
    const c = await tx.draftComment.create({ data: { billId: bill.id, clauseKey: input.clauseKey || null, suggestionId: input.suggestionId || null, authorId: user.id, body: body.slice(0, LIMITS.reasonMax) } });
    await audit(user.id, "draft.comment", `bill:${bill.id}`, { comment: c.id }, tx);
    return c;
  });
}

export async function resolveDraftComment(user: User, commentId: string) {
  const c = await db.draftComment.findUnique({ where: { id: commentId }, include: { bill: true } });
  if (!c) throw new DomainError("Comment not found.", "not_found");
  ensure(c.authorId === user.id || isSponsor(await draftRole(user.id, c.billId)), "Only the author or a sponsor can resolve a comment.");
  await db.draftComment.update({ where: { id: c.id }, data: { resolvedAt: c.resolvedAt ? null : new Date() } });
}

/* ---------- the pack: memorandum, fiscal impact, legal opinion ---------- */

export const MEMO_PARTS = [
  ["policy", "Policy and principles of the Bill"],
  ["defects", "Defects in the existing law"],
  ["remedy", "The remedy the Bill provides"],
  ["need", "Why the Bill is needed now"],
] as const;
export type Memorandum = Partial<Record<(typeof MEMO_PARTS)[number][0], string>>;

export function readMemorandum(raw: string): Memorandum {
  try { const m = JSON.parse(raw); return typeof m === "object" && m ? m : {}; } catch { return {}; }
}

export async function updateDraftPack(sponsor: User, slug: string, input: { memorandum?: Memorandum; fiscalImpact?: string; legalOpinion?: string; legalOpinionUrl?: string; consultationReport?: string }) {
  const { bill } = await asSponsor(sponsor, slug, db, { editable: true });
  const clip = (s: string | undefined, n = 8000) => (s ?? "").replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);
  const data: Partial<Bill> = {};
  if (input.memorandum) {
    const m: Memorandum = {};
    for (const [k] of MEMO_PARTS) m[k] = clip(input.memorandum[k]);
    data.memorandum = JSON.stringify(m);
  }
  if (input.fiscalImpact !== undefined) data.fiscalImpact = clip(input.fiscalImpact);
  if (input.legalOpinion !== undefined) data.legalOpinion = clip(input.legalOpinion, 20000);
  if (input.legalOpinionUrl !== undefined) {
    const u = input.legalOpinionUrl.trim();
    if (u && !/^https:\/\/\S+$/.test(u)) throw new DomainError("The legal opinion link must start with https://.");
    data.legalOpinionUrl = u || null;
  }
  if (input.consultationReport !== undefined) data.consultationReport = clip(input.consultationReport, 12000);
  await db.$transaction(async (tx) => {
    await tx.bill.update({ where: { id: bill.id }, data });
    await audit(sponsor.id, "draft.update_pack", `bill:${bill.id}`, { fields: Object.keys(data) }, tx);
  });
}

/* ---------- stages and public consultation ---------- */

function parseDay(s: string, what: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((s ?? "").trim());
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  if (!d || isNaN(d.getTime())) throw new DomainError(`${what} must be a date (YYYY-MM-DD).`);
  return d;
}

/**
 * The lead sponsor opens the draft to every verified citizen for a set window. The draft becomes
 * public, and citizens propose, support and vote exactly as on a gazetted bill.
 */
export async function openConsultation(lead: User, slug: string, opens: string, closes: string) {
  const { bill } = await asSponsor(lead, slug, db, { lead: true, editable: true });
  const o = parseDay(opens, "The opening date");
  const c = new Date(parseDay(closes, "The closing date").getTime() + DAY - 1000);
  const today = new Date(); today.setUTCHours(0, 0, 0, 0);
  if (o < today) throw new DomainError("The consultation cannot open in the past.");
  if (c.getTime() - o.getTime() < 7 * DAY) throw new DomainError("Give citizens at least a week.");
  if (c.getTime() - o.getTime() > 90 * DAY) throw new DomainError("A consultation can run for at most 90 days.");
  await db.$transaction(async (tx) => {
    await tx.bill.update({ where: { id: bill.id }, data: { stage: "consultation", visibility: "public", inputOpensAt: o, inputClosesAt: c } });
    await tx.stageEvent.create({ data: { billId: bill.id, stage: "consultation", occurredAt: new Date(), recordedById: lead.id, note: `Open ${opens} to ${closes}` } });
    const others = [...(await sponsorIds(tx, bill.id)), ...(await tx.billMember.findMany({ where: { billId: bill.id, acceptedAt: { not: null }, revokedAt: null } })).map((m) => m.userId)].filter((id) => id !== lead.id);
    await notify(tx, others, { type: "stage", link: `/bills/${slug}`, title: `${bill.title} is open for public consultation`, body: `Citizens can read and propose changes until ${closes}.` });
    await audit(lead.id, "draft.open_consultation", `bill:${bill.id}`, { opens, closes }, tx);
  });
}

export async function closeConsultation(lead: User, slug: string) {
  const { bill } = await asSponsor(lead, slug, db, { lead: true });
  if (bill.stage !== "consultation" || !bill.inputClosesAt || bill.inputClosesAt <= new Date()) throw new DomainError("The consultation is not open.", "conflict");
  await db.$transaction(async (tx) => {
    await tx.bill.update({ where: { id: bill.id }, data: { inputClosesAt: new Date() } });
    await notify(tx, (await followersOf(tx, bill.id)).filter((id) => id !== lead.id), { type: "stage", link: `/bills/${slug}`, title: `Consultation on ${bill.title} has closed`, body: "The sponsors will publish what they heard and what they changed." });
    await audit(lead.id, "draft.close_consultation", `bill:${bill.id}`, {}, tx);
  });
}

/** Move between Drafting and Readiness review. Consultation is entered by opening one. */
export async function setDraftStage(lead: User, slug: string, stage: "drafting" | "readiness") {
  const { bill } = await asSponsor(lead, slug, db, { lead: true, editable: true });
  if (!["drafting", "readiness"].includes(stage)) throw new DomainError("Unknown stage.");
  if (bill.stage === stage) return;
  if (bill.stage === "consultation" && bill.inputClosesAt && bill.inputClosesAt > new Date()) throw new DomainError("Close the consultation first.", "conflict");
  await db.$transaction(async (tx) => {
    await tx.bill.update({ where: { id: bill.id }, data: { stage } });
    await tx.stageEvent.create({ data: { billId: bill.id, stage, occurredAt: new Date(), recordedById: lead.id } });
    await audit(lead.id, "draft.stage", `bill:${bill.id}`, { stage }, tx);
  });
}

/** Sponsors answer each consultation proposal, which builds the "what we heard" record. */
export async function respondToConsultation(sponsor: User, proposalId: string, outcome: "adopted" | "partly_adopted" | "not_adopted", reason: string) {
  const p = await db.proposal.findUnique({ where: { id: proposalId }, include: { bill: true, clause: true } });
  if (!p || p.bill.track !== "draft" || p.parentId) throw new DomainError("Proposal not found.", "not_found");
  await asSponsor(sponsor, p.bill.slug);
  if (!["adopted", "partly_adopted", "not_adopted"].includes(outcome)) throw new DomainError("Choose an outcome.");
  const r = normaliseSpace(reason ?? "");
  if (r.length < LIMITS.reasonMin) throw new DomainError("A public reason is required (at least 10 characters).");
  if (p.status !== "under_review") throw new DomainError("This proposal already has a response.", "conflict");
  await db.$transaction(async (tx) => {
    await tx.proposal.update({ where: { id: p.id }, data: { status: outcome, reply: r } });
    const supporters = (await tx.support.findMany({ where: { proposalId: p.id }, select: { userId: true } })).map((s) => s.userId);
    await notify(tx, supporters, { type: "decision", link: `/bills/${p.bill.slug}?clause=${p.clause.key}`, title: "The sponsors responded to a proposal you support", body: r });
    await audit(sponsor.id, "draft.respond_proposal", `proposal:${p.id}`, { outcome }, tx);
  });
}

/* ---------- reading ---------- */

/** Drafts on someone's desk: ones they sponsor or belong to, plus open invitations. */
export async function myDrafts(user: User) {
  const [sponsorships, memberships] = await Promise.all([
    db.sponsorship.findMany({ where: { userId: user.id, declinedAt: null, withdrawnAt: null, bill: { track: "draft" } }, include: { bill: true, invitedBy: true }, orderBy: { createdAt: "desc" } }),
    db.billMember.findMany({ where: { userId: user.id, revokedAt: null, bill: { track: "draft" } }, include: { bill: true, invitedBy: true }, orderBy: { createdAt: "desc" } }),
  ]);
  const row = (b: Bill, role: string, pending: boolean, by: User | null) => ({ slug: b.slug, title: b.title, stage: b.stage, visibility: b.visibility, version: b.currentVersion, role, pending, invitedBy: by ? publicName(by) : null });
  return [
    ...sponsorships.map((s) => row(s.bill, s.role, !s.acceptedAt, s.invitedBy)),
    ...memberships.map((m) => row(m.bill, m.role, !m.acceptedAt, m.invitedBy)),
  ];
}

/** Everything the workspace screen needs, for someone with a role on the draft (or a pending invitation). */
export async function draftWorkspace(user: User, slug: string) {
  const bill = await db.bill.findUnique({
    where: { slug },
    include: {
      clauses: { orderBy: { order: "asc" } },
      versions: { orderBy: { createdAt: "desc" }, select: { number: true, source: true, createdAt: true, hash: true } },
      sponsorships: { where: { declinedAt: null, withdrawnAt: null }, include: { user: { include: { affiliations: { where: { kind: "mp", verifiedAt: { not: null }, revokedAt: null } } } } }, orderBy: { createdAt: "asc" } },
      members: { where: { revokedAt: null }, include: { user: true }, orderBy: { createdAt: "asc" } },
      draftSuggestions: { where: { OR: [{ status: "open" }, { decidedAt: { gt: new Date(Date.now() - 30 * DAY) } }] }, include: { author: true }, orderBy: { createdAt: "desc" } },
      draftComments: { include: { author: true }, orderBy: { createdAt: "asc" } },
      proposals: { where: { parentId: null, moderation: "visible" }, include: { clause: true }, orderBy: { supportCount: "desc" } },
    },
  });
  if (!bill || bill.track !== "draft") return null;
  const role = await draftRole(user.id, bill.id);
  const invited: "sponsor" | "member" | null = bill.sponsorships.some((s) => s.userId === user.id && !s.acceptedAt) ? "sponsor"
    : bill.members.some((m) => m.userId === user.id && !m.acceptedAt) ? "member" : null;
  if (!role && !invited) return null;
  // A private draft is for its sponsors: a pending member invitation is answered from the Drafts page, without the text.
  if (!role && invited === "member" && bill.visibility === "private") return null;
  const iso = (d: Date | null | undefined) => d?.toISOString() ?? null;
  const byClause = new Map<string, { proposals: number; supporters: number; types: Record<string, number> }>();
  for (const p of bill.proposals) {
    const e = byClause.get(p.clause.key) ?? { proposals: 0, supporters: 0, types: {} };
    e.proposals++; e.supporters += p.supportCount; e.types[p.type] = (e.types[p.type] ?? 0) + 1;
    byClause.set(p.clause.key, e);
  }
  const now = new Date();
  return {
    role, invited,
    slug: bill.slug, title: bill.title, summary: bill.summary, stage: bill.stage, visibility: bill.visibility, version: bill.currentVersion,
    editable: EDITABLE.includes(bill.stage),
    consultation: {
      opensAt: iso(bill.inputOpensAt), closesAt: iso(bill.inputClosesAt),
      open: bill.stage === "consultation" && !!bill.inputOpensAt && !!bill.inputClosesAt && bill.inputOpensAt <= now && bill.inputClosesAt > now,
      scheduled: bill.stage === "consultation" && !!bill.inputOpensAt && bill.inputOpensAt > now,
      held: !!bill.inputOpensAt,
      byClause: Object.fromEntries(byClause),
      proposals: bill.proposals.map((p) => ({ id: p.id, clauseKey: p.clause.key, clauseNum: p.clause.num, type: p.type, text: p.text, reason: p.reason, supportCount: p.supportCount, status: p.status, reply: p.reply })),
      report: bill.consultationReport,
    },
    clauses: bill.clauses.map((c) => ({ key: c.key, num: c.num, part: c.part, heading: c.heading, text: c.text, omitted: isOmitted(c.text) })),
    sponsors: bill.sponsorships.map((s) => ({
      id: s.id, userId: s.userId, name: s.name ?? s.user?.fullName ?? (s.user ? publicName(s.user) : "Sponsor"), role: s.role, accepted: !!s.acceptedAt,
      constituency: s.user?.affiliations[0]?.detail ?? null, caucus: s.user?.affiliations[0]?.extra ?? null,
    })),
    members: bill.members.map((m) => ({ id: m.id, userId: m.userId, name: publicName(m.user), role: m.role, accepted: !!m.acceptedAt, interest: m.interest })),
    suggestions: bill.draftSuggestions.map((s) => ({
      id: s.id, clauseKey: s.clauseKey, kind: s.kind, part: s.part, heading: s.heading, text: s.text, note: s.note, status: s.status, reason: s.reason,
      author: publicName(s.author), mine: s.authorId === user.id, createdAt: s.createdAt.toISOString(),
    })),
    comments: bill.draftComments.map((c) => ({ id: c.id, clauseKey: c.clauseKey, suggestionId: c.suggestionId, body: c.body, resolved: !!c.resolvedAt, author: publicName(c.author), mine: c.authorId === user.id, createdAt: c.createdAt.toISOString() })),
    pack: { memorandum: readMemorandum(bill.memorandum), fiscalImpact: bill.fiscalImpact, legalOpinion: bill.legalOpinion, legalOpinionUrl: bill.legalOpinionUrl },
    versions: bill.versions.map((v) => ({ number: v.number, label: v.source.replace(/^(draft|import): ?/, "") || v.source, createdAt: v.createdAt.toISOString(), hash: v.hash.slice(0, 10) })),
  };
}
export type DraftWorkspace = NonNullable<Awaited<ReturnType<typeof draftWorkspace>>>;

/**
 * People a sponsor can invite: verified MPs, CSOs and experts, found by name. Ordinary citizens are
 * never searchable by name; they take part through public consultation instead.
 */
export async function findCollaborators(user: User, slug: string, q: string) {
  await asSponsor(user, slug);
  const term = normaliseSpace(q ?? "");
  if (term.length < 2) return [];
  const users = await db.user.findMany({
    where: { fullName: { contains: term, mode: "insensitive" }, deletedAt: null, affiliations: { some: { kind: { in: ["mp", "cso", "expert"] }, verifiedAt: { not: null }, revokedAt: null } } },
    include: { affiliations: { where: { kind: { in: ["mp", "cso", "expert"] }, verifiedAt: { not: null }, revokedAt: null } } },
    take: 10, orderBy: { fullName: "asc" },
  });
  return users.filter((u) => u.id !== user.id).map((u) => ({
    id: u.id, name: u.fullName!, isMP: u.affiliations.some((a) => a.kind === "mp"),
    label: u.affiliations.map((a) => (a.kind === "mp" ? `MP for ${a.detail}${a.extra ? ` (${a.extra})` : ""}` : a.kind === "cso" ? a.detail : `Expert: ${a.detail}`)).join(" · "),
  }));
}

/** Add a clause at the end of a draft bill: used to put an amendment drafted in the law library into a bill. */
export async function appendDraftClause(sponsor: User, slug: string, input: { heading: string; text: string }) {
  const { bill } = await asSponsor(sponsor, slug, db, { editable: true });
  return db.$transaction(async (tx) => {
    const last = await tx.clause.findFirst({ where: { billId: bill.id, NOT: { text: { startsWith: "[Omitted in version" } } }, orderBy: { order: "desc" } });
    const key = await applyEdit(tx, bill, "insert", last?.key ?? null, { part: last?.part ?? "Part I", heading: input.heading, text: input.text });
    await audit(sponsor.id, "draft.clause_insert", `bill:${bill.id}`, { clause: key }, tx);
    return key;
  });
}

/** The draft bills this person can add a clause to: sponsors only, and only while the text is editable. */
export async function editableDrafts(user: User) {
  const rows = await db.sponsorship.findMany({ where: { userId: user.id, acceptedAt: { not: null }, declinedAt: null, withdrawnAt: null, bill: { track: "draft", stage: { in: EDITABLE } } }, include: { bill: { select: { slug: true, title: true } } }, orderBy: { createdAt: "desc" } });
  return rows.map((r) => ({ slug: r.bill.slug, title: r.bill.title }));
}

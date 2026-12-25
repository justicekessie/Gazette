import type { User } from "@prisma/client";
import { db, type Tx } from "../db";
import { DomainError } from "../errors";
import { GAZETTE_NOTICE_DAYS, LIMITS, publicName } from "../domain";
import { canDecideGazettement, canRecordHouseSteps, ensure } from "../permissions";
import { normaliseSpace } from "../text";
import { isOmitted } from "../import/types";
import { audit } from "./audit";
import { followersOf, notify, usersWithRole } from "./notifications";
import { draftRole, MEMO_PARTS, readMemorandum } from "./drafts";
import { recordVersion } from "./versions";

const DAY = 86_400_000;

/* ---------- Article 108 screen ---------- */

export interface Article108Flag { clauseKey: string; num: number; heading: string; level: "conflict" | "warning"; reason: string; match: string }

const RULES: { level: "conflict" | "warning"; re: RegExp; reason: string }[] = [
  { level: "conflict", re: /\b(impose[sd]?|levy|levies|charge[sd]?)\b[^.]{0,60}\b(tax|taxes|levy|levies|duty|duties|excise|tariff)\b/i, reason: "Appears to impose or alter a tax or levy (Article 108(a)(i))." },
  { level: "conflict", re: /\b(tax|taxes|levy|levies|excise|tariff)\b[^.]{0,40}\b(shall be|is) (paid|payable|imposed|charged|levied)\b/i, reason: "Appears to impose or alter a tax or levy (Article 108(a)(i))." },
  { level: "conflict", re: /\bconsolidated fund\b/i, reason: "Mentions the Consolidated Fund: a charge on it, or a withdrawal from it, is barred (Article 108(a)(ii)–(iii))." },
  { level: "conflict", re: /\b(charged? (on|upon)|paid out of|withdraw\w*[^.]{0,30}from)\b[^.]{0,40}\b(public funds?|consolidated|contingency fund)\b/i, reason: "Appears to charge or withdraw public money (Article 108(a)(ii)–(iii))." },
  { level: "conflict", re: /\b(remit|waive|forgive|write off|cancel)\w*\b[^.]{0,50}\b(debt|tax|loan|amount due) (owed|due|payable)? ?(to|by) (the )?(government|state|republic)\b/i, reason: "Appears to remit a debt or tax due to the Government (Article 108(a)(iv))." },
  { level: "warning", re: /\b(government|state|ministry|district assembly|metropolitan assembly|municipal assembly|public institution)\b[^.]{0,80}\bshall\b[^.]{0,30}\b(pay|fund|finance|establish|maintain|provide|grant|compensate|subsidi[sz]e)\b/i, reason: "Places a duty on a public body that may need public money. Check the fiscal impact analysis covers it." },
  { level: "warning", re: /\b(grant|subsid(y|ies)|allowance|stipend|compensation|free of charge)\b/i, reason: "Mentions a payment or a free service. Check who bears the cost." },
];

/** A quick rules-based screen of a draft's live clauses. It flags; the Speaker decides. */
export function article108Screen(clauses: { key: string; num: number; heading: string; text: string }[]): Article108Flag[] {
  const out: Article108Flag[] = [];
  for (const c of clauses) {
    if (isOmitted(c.text)) continue;
    const seen = new Set<string>();
    for (const r of RULES) {
      const m = r.re.exec(c.text);
      if (!m || seen.has(r.reason)) continue;
      // A conflict on a clause outranks a warning with the same text.
      seen.add(r.reason);
      out.push({ clauseKey: c.key, num: c.num, heading: c.heading, level: r.level, reason: r.reason, match: m[0].slice(0, 120) });
    }
  }
  return out;
}

/* ---------- readiness ---------- */

export interface ReadinessItem { key: string; label: string; done: boolean; detail?: string }

async function workingTextSaved(tx: Tx, billId: string) {
  const last = await tx.billVersion.findFirst({ where: { billId }, orderBy: { createdAt: "desc" } });
  const now = JSON.stringify(await tx.clause.findMany({ where: { billId }, orderBy: { order: "asc" }, select: { key: true, num: true, part: true, heading: true, text: true } }));
  return !!last && last.snapshot === now;
}

/** The checklist that ends in the Request Gazettement button. */
export async function readiness(slug: string, tx: Tx = db) {
  const bill = await tx.bill.findUnique({
    where: { slug },
    include: { sponsorships: { where: { acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null }, include: { user: true } }, clauses: { orderBy: { order: "asc" } } },
  });
  if (!bill || bill.track !== "draft") throw new DomainError("Draft not found.", "not_found");
  const memo = readMemorandum(bill.memorandum);
  const missingMemo = MEMO_PARTS.filter(([k]) => (memo[k] ?? "").trim().length < 20).map(([, l]) => l);
  const saved = await workingTextSaved(tx, bill.id);
  const coSponsors = bill.sponsorships.filter((s) => s.role === "co" && s.userId);
  const unsigned = coSponsors.filter((s) => s.signedOffVersion !== bill.currentVersion);
  const openSuggestions = await tx.draftSuggestion.count({ where: { billId: bill.id, status: "open" } });
  const now = new Date();
  const consultationHeld = !!bill.inputOpensAt;
  const consultationOpen = bill.stage === "consultation" && !!bill.inputClosesAt && bill.inputClosesAt > now;
  const unanswered = consultationHeld ? await tx.proposal.count({ where: { billId: bill.id, parentId: null, moderation: "visible", status: "under_review" } }) : 0;
  const items: ReadinessItem[] = [
    { key: "stage", label: "The lead sponsor has moved the draft to readiness review", done: bill.stage === "readiness" || bill.stage === "gazettement_requested" },
    { key: "memorandum", label: "Explanatory memorandum complete (Article 106(2)(a))", done: !missingMemo.length, detail: missingMemo.length ? `Still to write: ${missingMemo.join("; ")}.` : undefined },
    { key: "fiscal", label: "Fiscal impact analysis written", done: bill.fiscalImpact.trim().length >= 40 },
    { key: "opinion", label: "Draftsperson’s legal opinion attached", done: bill.legalOpinion.trim().length >= 40 || !!bill.legalOpinionUrl },
    { key: "suggestions", label: "No open suggestions", done: openSuggestions === 0, detail: openSuggestions ? `${openSuggestions} still to decide.` : undefined },
    { key: "saved", label: "The final text is saved as a version", done: saved, detail: saved ? `v${bill.currentVersion}` : "Save the working text as a version on the Text tab." },
    {
      key: "signoff", label: "Every co-sponsor has signed off this version", done: saved && unsigned.length === 0,
      detail: !coSponsors.length ? "No co-sponsors." : unsigned.length ? `Waiting for ${unsigned.map((s) => s.user?.fullName ?? "a co-sponsor").join(", ")}.` : undefined,
    },
    {
      key: "consultation", label: "Public consultation closed and answered", done: !consultationOpen && (!consultationHeld || (unanswered === 0 && bill.consultationReport.trim().length >= 40)),
      detail: !consultationHeld ? "No public consultation was held. The Speaker will see that." : consultationOpen ? "The consultation is still open." : unanswered ? `${unanswered} proposals still need a response.` : bill.consultationReport.trim().length < 40 ? "Write the “what we heard” report." : undefined,
    },
  ];
  const clauses = bill.clauses.map((c) => ({ key: c.key, num: c.num, heading: c.heading, text: c.text }));
  return { bill, items, ready: items.every((i) => i.done), screen: article108Screen(clauses) };
}

/** A co-sponsor signs off the current saved version as the final text. */
export async function signOff(user: User, slug: string) {
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill || bill.track !== "draft") throw new DomainError("Draft not found.", "not_found");
  const role = await draftRole(user.id, bill.id);
  ensure(role === "co" || role === "lead", "Only sponsors sign off the text.");
  if (!(await workingTextSaved(db, bill.id))) throw new DomainError("The working text has unsaved changes. Ask the lead sponsor to save a version first.", "conflict");
  await db.$transaction(async (tx) => {
    await tx.sponsorship.update({ where: { billId_userId: { billId: bill.id, userId: user.id } }, data: { signedOffVersion: bill.currentVersion, signedOffAt: new Date() } });
    await audit(user.id, "draft.sign_off", `bill:${bill.id}`, { version: bill.currentVersion }, tx);
  });
}

/* ---------- the request ---------- */

async function sponsorUserIds(tx: Tx, billId: string) {
  return (await tx.sponsorship.findMany({ where: { billId, userId: { not: null }, acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null } })).map((s) => s.userId!);
}

async function openRequest(tx: Tx, billId: string) {
  return tx.gazettementRequest.findFirst({ where: { billId, status: { in: ["submitted", "approved"] } }, orderBy: { createdAt: "desc" } });
}

/** The lead sponsor asks the Speaker to approve the draft for gazettement. The text freezes. */
export async function requestGazettement(lead: User, slug: string) {
  const r = await readiness(slug);
  ensure((await draftRole(lead.id, r.bill.id)) === "lead", "Only the lead sponsor files the request.");
  if (!r.ready) throw new DomainError(`Not ready yet: ${r.items.filter((i) => !i.done).map((i) => i.label).join("; ")}.`);
  if (await openRequest(db, r.bill.id)) throw new DomainError("A request is already open.", "conflict");
  const now = new Date();
  return db.$transaction(async (tx) => {
    const req = await tx.gazettementRequest.create({ data: { billId: r.bill.id, requestedById: lead.id, frozenVersion: r.bill.currentVersion, article108Flags: JSON.stringify(r.screen) } });
    await tx.sponsorship.update({ where: { billId_userId: { billId: r.bill.id, userId: lead.id } }, data: { signedOffVersion: r.bill.currentVersion, signedOffAt: now } });
    await tx.bill.update({ where: { id: r.bill.id }, data: { stage: "gazettement_requested" } });
    await tx.stageEvent.create({ data: { billId: r.bill.id, stage: "gazettement_requested", occurredAt: now, recordedById: lead.id, note: `Version ${r.bill.currentVersion} frozen` } });
    const officials = await usersWithRole(tx, ["clerk", "speaker"]);
    await notify(tx, officials, { type: "gazettement", link: "/clerk?tab=gazettement", title: "New Gazettement Request", body: `${publicName(lead)} asks for ${r.bill.title} (v${r.bill.currentVersion}) to be gazetted. The Clerk checks the pack first.` });
    await notify(tx, (await sponsorUserIds(tx, r.bill.id)).filter((id) => id !== lead.id), { type: "gazettement", link: `/drafts/${slug}?tab=readiness`, title: "Gazettement requested", body: `The text of ${r.bill.title} is frozen at v${r.bill.currentVersion} while the Speaker considers it.` });
    await audit(lead.id, "gazettement.request", `bill:${r.bill.id}`, { version: r.bill.currentVersion, flags: r.screen.length }, tx);
    return req;
  });
}

export async function withdrawGazettement(lead: User, slug: string) {
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill || bill.track !== "draft") throw new DomainError("Draft not found.", "not_found");
  ensure((await draftRole(lead.id, bill.id)) === "lead", "Only the lead sponsor can withdraw the request.");
  const req = await db.gazettementRequest.findFirst({ where: { billId: bill.id, status: "submitted" } });
  if (!req) throw new DomainError("There is no open request to withdraw. An approved request can only be completed by the Clerk.", "conflict");
  await db.$transaction(async (tx) => {
    await tx.gazettementRequest.update({ where: { id: req.id }, data: { status: "withdrawn" } });
    await tx.bill.update({ where: { id: bill.id }, data: { stage: "readiness" } });
    await tx.stageEvent.create({ data: { billId: bill.id, stage: "readiness", occurredAt: new Date(), recordedById: lead.id, note: "Gazettement Request withdrawn" } });
    await audit(lead.id, "gazettement.withdraw", `bill:${bill.id}`, {}, tx);
  });
}

async function loadRequest(id: string) {
  const req = await db.gazettementRequest.findUnique({ where: { id }, include: { bill: true } });
  if (!req) throw new DomainError("Request not found.", "not_found");
  return req;
}

/** Back to the sponsors: the text unfreezes and the draft returns to readiness review. */
async function returnToSponsors(tx: Tx, req: { id: string; billId: string }, stage: "readiness" | "drafting", by: User, title: string, body: string, slug: string) {
  await tx.bill.update({ where: { id: req.billId }, data: { stage } });
  await tx.stageEvent.create({ data: { billId: req.billId, stage, occurredAt: new Date(), recordedById: by.id, note: title } });
  await notify(tx, await sponsorUserIds(tx, req.billId), { type: "gazettement", link: `/drafts/${slug}?tab=readiness`, title, body });
}

/**
 * The Clerk checks the pack is complete. An incomplete pack goes back to the sponsors with a note;
 * a complete one is routed to the Committee on Private Members' Bills.
 */
export async function checkRequest(clerk: User, id: string, complete: boolean, note: string) {
  ensure(canRecordHouseSteps(clerk), "Only the Clerk checks Gazettement Requests.");
  const req = await loadRequest(id);
  if (req.status !== "submitted" || req.clerkCheckedAt) throw new DomainError("This request has already been checked.", "conflict");
  const n = normaliseSpace(note ?? "");
  if (!complete && n.length < LIMITS.reasonMin) throw new DomainError("Say what is missing (at least 10 characters).");
  await db.$transaction(async (tx) => {
    if (complete) {
      await tx.gazettementRequest.update({ where: { id }, data: { clerkCheckedAt: new Date(), clerkCheckedById: clerk.id, clerkNote: n || null } });
      await notify(tx, await sponsorUserIds(tx, req.billId), { type: "gazettement", link: `/drafts/${req.bill.slug}?tab=readiness`, title: "Pack complete", body: `The Clerk has checked the pack for ${req.bill.title} and referred it to the Committee on Private Members' Bills.` });
    } else {
      await tx.gazettementRequest.update({ where: { id }, data: { status: "returned", clerkCheckedAt: new Date(), clerkCheckedById: clerk.id, clerkNote: n } });
      await returnToSponsors(tx, req, "readiness", clerk, "Gazettement Request returned by the Clerk", n, req.bill.slug);
    }
    await audit(clerk.id, complete ? "gazettement.check" : "gazettement.return", `bill:${req.billId}`, { status: complete ? "complete" : "incomplete" }, tx);
  });
}

/** The Clerk records the advice of the Committee on Private Members' Bills. */
export async function recordCommitteeAdvice(clerk: User, id: string, advice: string) {
  ensure(canRecordHouseSteps(clerk), "Only the Clerk records the committee's advice.");
  const req = await loadRequest(id);
  if (req.status !== "submitted" || !req.clerkCheckedAt) throw new DomainError("Check the pack is complete first.", "conflict");
  const a = normaliseSpace(advice ?? "");
  if (a.length < LIMITS.reasonMin) throw new DomainError("Record the committee's advice (at least 10 characters).");
  await db.$transaction(async (tx) => {
    await tx.gazettementRequest.update({ where: { id }, data: { committeeAdvice: a.slice(0, LIMITS.reasonMax) } });
    await notify(tx, await usersWithRole(tx, ["speaker"]), { type: "gazettement", link: "/speaker", title: "A Gazettement Request is ready for your decision", body: `${req.bill.title}: the committee's advice is recorded.` });
    await audit(clerk.id, "gazettement.advice", `bill:${req.billId}`, {}, tx);
  });
}

/**
 * The Speaker approves, returns with comments, or declines, and records an Article 108
 * determination with every decision. A bill that offends Article 108 cannot be approved.
 */
export async function decideGazettement(speaker: User, id: string, input: { decision: "approve" | "return" | "decline"; article108Clear: boolean; article108View: string; reason: string }) {
  ensure(canDecideGazettement(speaker), "Only the Speaker decides Gazettement Requests.");
  const req = await loadRequest(id);
  if (req.status !== "submitted") throw new DomainError("This request has already been decided.", "conflict");
  if (!req.clerkCheckedAt || !req.committeeAdvice) throw new DomainError("Wait for the Clerk to check the pack and record the committee's advice.", "conflict");
  if (!["approve", "return", "decline"].includes(input.decision)) throw new DomainError("Choose approve, return or decline.");
  const view = normaliseSpace(input.article108View ?? "");
  const reason = normaliseSpace(input.reason ?? "");
  if (view.length < LIMITS.reasonMin) throw new DomainError("Record the Article 108 determination with a short reason.");
  if (reason.length < LIMITS.reasonMin) throw new DomainError("Give the sponsors a reason (at least 10 characters).");
  if (input.decision === "approve" && !input.article108Clear) throw new DomainError("A bill that imposes a tax or charges public funds cannot be approved as a private member's bill (Article 108).");
  const status = input.decision === "approve" ? "approved" : input.decision === "return" ? "returned" : "declined";
  await db.$transaction(async (tx) => {
    const u = await tx.gazettementRequest.updateMany({
      where: { id, status: "submitted" },
      data: { status, article108Clear: input.article108Clear, article108View: view.slice(0, LIMITS.reasonMax), decisionReason: reason.slice(0, LIMITS.reasonMax), decidedById: speaker.id, decidedAt: new Date() },
    });
    if (u.count !== 1) throw new DomainError("This request has already been decided.", "conflict");
    if (status === "approved") {
      await notify(tx, await sponsorUserIds(tx, req.billId), { type: "gazettement", link: `/drafts/${req.bill.slug}?tab=readiness`, title: "The Speaker approved your bill for gazettement", body: `${req.bill.title} goes to the Clerk for publication in the Gazette. ${reason}` });
      await notify(tx, await usersWithRole(tx, ["clerk"]), { type: "gazettement", link: "/clerk?tab=gazettement", title: "Approved for gazettement", body: `Send ${req.bill.title} (v${req.frozenVersion}) for publication, then record the notice.` });
    } else {
      await returnToSponsors(tx, req, status === "returned" ? "readiness" : "drafting", speaker,
        status === "returned" ? "The Speaker returned your request with comments" : "The Speaker declined your request", reason, req.bill.slug);
    }
    await audit(speaker.id, "gazettement.decide", `bill:${req.billId}`, { outcome: status, version: req.frozenVersion }, tx);
  });
}

/**
 * Once the Gazette is out, the Clerk records the notice. This is the only step that moves a draft
 * to Track B: the frozen text becomes version 1.0 "As gazetted".
 */
export async function recordGazettement(clerk: User, id: string, input: { number: string; publishedAt: string; documentUrl?: string; inputOpensAt?: string; inputClosesAt?: string }) {
  ensure(canRecordHouseSteps(clerk), "Only the Clerk records a Gazette notice.");
  const req = await loadRequest(id);
  if (req.status !== "approved") throw new DomainError("Only approved requests can be recorded as gazetted.", "conflict");
  const number = normaliseSpace(input.number ?? "").slice(0, 100);
  if (!number) throw new DomainError("The Gazette notice number is required.");
  const day = (s: string | undefined, label: string) => {
    if (!s) return null;
    const d = new Date(s);
    if (isNaN(d.getTime())) throw new DomainError(`${label} is not a valid date.`);
    return d;
  };
  const publishedAt = day(input.publishedAt, "The Gazette date");
  if (!publishedAt) throw new DomainError("The Gazette date is required.");
  if (publishedAt.toISOString().slice(0, 10) > new Date().toISOString().slice(0, 10)) throw new DomainError("Record the notice once the Gazette is published.");
  if (publishedAt.toISOString().slice(0, 10) < req.decidedAt!.toISOString().slice(0, 10)) throw new DomainError("The Gazette cannot predate the Speaker's approval.");
  const documentUrl = normaliseSpace(input.documentUrl ?? "") || null;
  if (documentUrl && !/^https:\/\//.test(documentUrl)) throw new DomainError("The document link must start with https://.");
  const opens = day(input.inputOpensAt, "The input window's start");
  const closes = day(input.inputClosesAt, "The input window's end");
  if (!!opens !== !!closes) throw new DomainError("Give both dates of the public input window, or neither.");
  if (opens && closes && closes <= opens) throw new DomainError("The public input window must end after it starts.");
  if (opens && opens < publishedAt) throw new DomainError("Public input cannot open before the bill is gazetted.");
  const now = new Date();
  const openNow = !!opens && !!closes && opens <= now && now < closes;
  const bill = req.bill;
  return db.$transaction(async (tx) => {
    // The text must still be exactly the version the Speaker approved.
    const last = await tx.billVersion.findFirst({ where: { billId: bill.id }, orderBy: { createdAt: "desc" } });
    if (bill.currentVersion !== req.frozenVersion || !last || last.number !== req.frozenVersion) throw new DomainError("The draft's text no longer matches the approved version.", "conflict");
    const clauses = await tx.clause.findMany({ where: { billId: bill.id }, orderBy: { order: "asc" } });
    // Clauses dropped while drafting are not part of the gazetted bill; any with consultation history stay on the record at the end.
    for (const c of clauses.filter((x) => isOmitted(x.text))) {
      const used = (await tx.proposal.count({ where: { clauseId: c.id } })) + (await tx.clauseVote.count({ where: { clauseId: c.id } }));
      if (!used) await tx.clause.delete({ where: { id: c.id } });
    }
    for (const c of clauses.filter((x) => !isOmitted(x.text))) await tx.clause.update({ where: { id: c.id }, data: { gazettedText: c.text } });
    await tx.bill.update({
      where: { id: bill.id },
      data: {
        track: "gazetted", visibility: "public", stage: openNow ? "public_input" : "gazetted", currentVersion: "1.0",
        gazettedAt: publishedAt, firstReadingAt: null, inputOpensAt: opens, inputClosesAt: closes,
        sponsor: (await tx.sponsorship.findMany({ where: { billId: bill.id, role: "lead", acceptedAt: { not: null } }, include: { user: true } })).map((s) => s.name ?? s.user?.fullName ?? bill.sponsor)[0] ?? bill.sponsor,
      },
    });
    await recordVersion(tx, bill, "1.0", "gazette");
    await tx.gazetteNotice.create({ data: { billId: bill.id, number, publishedAt, documentUrl, recordedById: clerk.id } });
    await tx.gazettementRequest.update({ where: { id }, data: { status: "published" } });
    await tx.stageEvent.create({ data: { billId: bill.id, stage: "gazetted", occurredAt: publishedAt, reference: number, recordedById: clerk.id } });
    if (openNow) await tx.stageEvent.create({ data: { billId: bill.id, stage: "public_input", occurredAt: opens!, recordedById: clerk.id } });
    const sponsors = await sponsorUserIds(tx, bill.id);
    await notify(tx, sponsors, { type: "gazettement", link: `/bills/${bill.slug}`, title: `${bill.title} is gazetted`, body: `Gazette notice ${number}. It is now before Parliament; first reading can be from ${new Date(publishedAt.getTime() + (bill.urgent ? 0 : GAZETTE_NOTICE_DAYS) * DAY).toISOString().slice(0, 10)}.` });
    await notify(tx, (await followersOf(tx, bill.id)).filter((u) => !sponsors.includes(u)), { type: "stage", link: `/bills/${bill.slug}`, title: `${bill.title} has been gazetted`, body: `The draft you followed is now before Parliament (Gazette notice ${number}).` });
    await audit(clerk.id, "gazette.notice", `bill:${bill.id}`, { notice: number, version: "1.0", from: req.frozenVersion }, tx);
    return { slug: bill.slug };
  });
}

/* ---------- the Speaker's other tools ---------- */

/** Certify a gazetted bill as urgent (Standing Order 160), which lifts the 14-day wait before first reading. */
export async function certifyUrgency(speaker: User, slug: string, urgent: boolean, reason: string) {
  ensure(canDecideGazettement(speaker), "Only the Speaker certifies urgency.");
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill || bill.track !== "gazetted") throw new DomainError("Bill not found.", "not_found");
  if (bill.firstReadingAt || !["gazetted", "public_input"].includes(bill.stage)) throw new DomainError("Urgency only matters before first reading.", "conflict");
  const r = normaliseSpace(reason ?? "");
  if (urgent && r.length < LIMITS.reasonMin) throw new DomainError("Give the reason for urgency (at least 10 characters).");
  await db.$transaction(async (tx) => {
    await tx.bill.update({ where: { id: bill.id }, data: { urgent } });
    await notify(tx, await usersWithRole(tx, ["clerk"]), { type: "stage", link: "/clerk", title: urgent ? "Bill certified urgent" : "Urgency withdrawn", body: `${bill.title}${urgent ? `: ${r}` : ""}` });
    await audit(speaker.id, "bill.urgency", `bill:${bill.id}`, { status: urgent ? "urgent" : "not urgent" }, tx);
  });
}

/** Choose the committee a gazetted bill is referred to at first reading. */
export async function referBill(speaker: User, slug: string, committee: string) {
  ensure(canDecideGazettement(speaker), "Only the Speaker refers bills to committee.");
  const bill = await db.bill.findUnique({ where: { slug } });
  if (!bill || bill.track !== "gazetted") throw new DomainError("Bill not found.", "not_found");
  const c = normaliseSpace(committee ?? "").slice(0, 150);
  if (c.length < 5) throw new DomainError("Name the committee.");
  await db.$transaction(async (tx) => {
    await tx.bill.update({ where: { id: bill.id }, data: { committee: c } });
    await notify(tx, await usersWithRole(tx, ["clerk"]), { type: "stage", link: "/clerk", title: "Committee referral", body: `${bill.title} is referred to the ${c}.` });
    await audit(speaker.id, "bill.referral", `bill:${bill.id}`, { to: c }, tx);
  });
}

/* ---------- reading ---------- */

/** Requests for the Clerk's gazettement desk and the Speaker's Desk, newest first. */
export async function gazettementQueue() {
  const reqs = await db.gazettementRequest.findMany({
    where: { status: { in: ["submitted", "approved"] } },
    include: {
      requestedBy: true, decidedBy: true,
      bill: { include: { clauses: { orderBy: { order: "asc" } }, sponsorships: { where: { acceptedAt: { not: null }, withdrawnAt: null, declinedAt: null }, include: { user: { include: { affiliations: { where: { kind: "mp", verifiedAt: { not: null }, revokedAt: null } } } } } } } },
    },
    orderBy: { createdAt: "asc" },
  });
  const recent = await db.gazettementRequest.findMany({ where: { status: { in: ["returned", "declined", "published", "withdrawn"] } }, include: { bill: true }, orderBy: { createdAt: "desc" }, take: 20 });
  const proposals = reqs.length ? await db.proposal.groupBy({ by: ["billId"], where: { billId: { in: reqs.map((r) => r.billId) }, parentId: null, moderation: "visible" }, _count: { _all: true } }) : [];
  const pcount = new Map(proposals.map((p) => [p.billId, p._count._all]));
  return {
    open: reqs.map((r) => ({
      id: r.id, status: r.status, createdAt: r.createdAt.toISOString(), frozenVersion: r.frozenVersion,
      clerkCheckedAt: r.clerkCheckedAt?.toISOString() ?? null, clerkNote: r.clerkNote, committeeAdvice: r.committeeAdvice,
      decidedAt: r.decidedAt?.toISOString() ?? null, decisionReason: r.decisionReason, article108View: r.article108View, article108Clear: r.article108Clear, decidedBy: r.decidedBy?.fullName ?? null,
      flags: JSON.parse(r.article108Flags) as Article108Flag[],
      bill: {
        slug: r.bill.slug, title: r.bill.title, summary: r.bill.summary, urgent: r.bill.urgent,
        memorandum: readMemorandum(r.bill.memorandum), fiscalImpact: r.bill.fiscalImpact, legalOpinion: r.bill.legalOpinion, legalOpinionUrl: r.bill.legalOpinionUrl,
        consultationReport: r.bill.consultationReport, consultationHeld: !!r.bill.inputOpensAt, proposals: pcount.get(r.billId) ?? 0,
        clauses: r.bill.clauses.filter((c) => !isOmitted(c.text)).map((c) => ({ key: c.key, num: c.num, part: c.part, heading: c.heading, text: c.text })),
        sponsors: r.bill.sponsorships.map((s) => ({ name: s.name ?? s.user?.fullName ?? "Sponsor", role: s.role, constituency: s.user?.affiliations[0]?.detail ?? null, caucus: s.user?.affiliations[0]?.extra ?? null, signedOff: s.signedOffVersion === r.frozenVersion })),
      },
    })),
    recent: recent.map((r) => ({ id: r.id, status: r.status, title: r.bill.title, slug: r.bill.slug, track: r.bill.track, createdAt: r.createdAt.toISOString(), reason: r.decisionReason ?? r.clerkNote })),
  };
}
export type GazettementQueue = Awaited<ReturnType<typeof gazettementQueue>>;

/** The readiness tab of a draft's workspace: the checklist, the screen and the request history. */
export async function readinessView(slug: string) {
  const r = await readiness(slug);
  const requests = await db.gazettementRequest.findMany({ where: { billId: r.bill.id }, orderBy: { createdAt: "desc" } });
  return {
    items: r.items, ready: r.ready, screen: r.screen, version: r.bill.currentVersion,
    sponsors: r.bill.sponsorships.map((s) => ({ name: s.name ?? s.user?.fullName ?? "Sponsor", role: s.role, userId: s.userId, signedOffVersion: s.signedOffVersion })),
    requests: requests.map((q) => ({
      id: q.id, status: q.status, frozenVersion: q.frozenVersion, createdAt: q.createdAt.toISOString(),
      clerkCheckedAt: q.clerkCheckedAt?.toISOString() ?? null, clerkNote: q.clerkNote, committeeAdvice: q.committeeAdvice,
      decidedAt: q.decidedAt?.toISOString() ?? null, decisionReason: q.decisionReason, article108View: q.article108View,
    })),
  };
}
export type ReadinessView = Awaited<ReturnType<typeof readinessView>>;

/** The Speaker's Desk: requests to decide, bills awaiting first reading, and both pipelines at a glance. */
export async function speakerDesk() {
  const [queue, early, house, drafts] = await Promise.all([
    gazettementQueue(),
    db.bill.findMany({ where: { track: "gazetted", stage: { in: ["gazetted", "public_input"] } }, orderBy: { gazettedAt: "asc" }, select: { slug: true, title: true, stage: true, urgent: true, committee: true, gazettedAt: true, billType: true, firstReadingAt: true, inputClosesAt: true } }),
    db.bill.groupBy({ by: ["stage"], where: { track: "gazetted" }, _count: { _all: true } }),
    // Drafts are counted by stage only: their text stays with their sponsors.
    db.bill.groupBy({ by: ["stage"], where: { track: "draft" }, _count: { _all: true } }),
  ]);
  return {
    queue,
    early: early.map((b) => ({ ...b, gazettedAt: b.gazettedAt?.toISOString() ?? null, firstReadingAt: b.firstReadingAt?.toISOString() ?? null, inputClosesAt: b.inputClosesAt?.toISOString() ?? null, earliestFirstReading: b.gazettedAt ? new Date(b.gazettedAt.getTime() + (b.urgent ? 0 : GAZETTE_NOTICE_DAYS) * DAY).toISOString() : null })),
    pipeline: {
      house: Object.fromEntries(house.map((h) => [h.stage, h._count._all])) as Record<string, number>,
      drafts: Object.fromEntries(drafts.map((h) => [h.stage, h._count._all])) as Record<string, number>,
    },
  };
}
export type SpeakerDesk = Awaited<ReturnType<typeof speakerDesk>>;
